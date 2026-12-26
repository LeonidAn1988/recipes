const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const recipeId = 'daily-actual-meal';
const recipe = { id: recipeId, title: 'Яблоко и овсяные хлопья', category: 'Каши', servings: '4', method: 'raw',
  ingredients: [{ product: 'Яблоко', amount: 400, unit: 'г', waste: 0 }, { product: 'Овсяные хлопья', amount: 80, unit: 'г' }],
  steps: [{ text: 'Перемешать яблоко и овсяные хлопья.' }] };
const initial = { 'recipes.data': [recipe], 'recipes.menu': [{ recipeId, servings: 3 }] };
const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
const plain = value => JSON.parse(JSON.stringify(value));
const near = (a, b, label) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b)), `${label}: ${a} != ${b}`);
function openBook(data = initial) {
  const memory = new Map(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const errors = [];
  const context = vm.createContext({ console, structuredClone, alert: message => errors.push(message), localStorage: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key)
  } });
  vm.runInContext(['products', 'recipes', 'store', 'nutrition', 'merge', 'menuUi'].map(name =>
    fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')
  ).join('\n') + `
    let recipes = readJson(STORAGE_KEYS.recipes, []);
    this.api = { loadMenu, saveMenu, saveMenuItems, calcMenu, calcRecipe, calculateCookNutrition,
      cookActualSnapshot, reportionCookActual, publicCookActual, dailyCookTarget, attachDailyCookActual, mergeBooks, buildExport,
      validateBook, importSections, setRecipe: recipe => { recipes = [recipe]; },
      setProduct: product => { PRODUCTS = PRODUCTS.map(p => p.name === product.name ? { ...p, ...product } : p); },
      changeMenu: items => { menuItems = loadMenu(); return saveMenuItems(items); } };
  `, context);
  return { ...context.api, errors, data: () => Object.fromEntries([...memory].map(([key, value]) => [key, JSON.parse(value)])) };
}
function snapshot(api, id = 'cook-1', options = {}) {
  const run = { id, base: recipe.ingredients, baseServings: 4, plannedServings: 4, actualServings: 2,
    actualYieldGrams: 350, ingredients: [
      { product: 'Яблоко', amount: 300, unit: 'г', waste: 0 }, { product: 'Овсяные хлопья', amount: 100, unit: 'г' }
    ], ...options };
  return plain(api.cookActualSnapshot(recipe, run));
}
function checkedTarget(api) {
  const target = plain(api.dailyCookTarget(recipeId));
  assert.equal(target.kind, 'day');
  assert.equal(target.recipeId, recipeId);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(target.date));
  return target;
}
function assertMenuNutrition(api, actual, servings) {
  const { day, items, shopping } = plain(api.calcMenu(api.loadMenu()));
  assert.equal(items.length, 1);
  assert.equal(day.complete, actual.total.complete);
  assert.equal(day.fiberComplete, actual.total.fiberComplete);
  assert.equal(day.hasActual, true);
  for (const key of metrics) near(day[key], actual.nutrition[key] * servings, key);
  for (const source of actual.ingredients) {
    const item = shopping.find(row => row.name === source.product);
    assert.ok(item);
    near(item.netGrams, source.grams / actual.servings * servings, `${source.product}: net`);
    near(item.grams, source.grossGrams / actual.servings * servings, `${source.product}: gross`);
  }
}

test('Меню дня сохраняет фактическую закладку и считает выбранные порции по ней', () => {
  const api = openBook();
  const target = checkedTarget(api);
  assert.equal(target.expected.servings, 3);
  const actual = snapshot(api);
  const plan = plain(api.calcMenu(api.loadMenu()).day);
  const privateFields = { ...actual, note: 'Личная заметка', photo: 'фото', health: 'не переносить',
    ingredients: actual.ingredients.map(i => ({ ...i, owner: 'user-id' })) };
  assert.equal(api.attachDailyCookActual(target, privateFields).ok, true);
  const [saved] = plain(api.loadMenu());
  assert.equal(saved.servings, 3);
  assert.equal(saved.actual.servings, 2);
  assert.equal(saved.actual.note, undefined);
  assert.equal(saved.actual.photo, undefined);
  assert.equal(saved.actual.health, undefined);
  assert.equal(saved.actual.ingredients[0].owner, undefined);
  assert.ok(saved.updatedAt && saved.actualUpdatedAt);
  assert.notEqual(api.calcMenu(api.loadMenu()).day.fiber, plan.fiber);
  assertMenuNutrition(api, saved.actual, 3);
  const same = plain(api.loadMenu());
  assert.equal(api.attachDailyCookActual(target, actual).ok, true);
  assert.deepEqual(plain(api.loadMenu()), same, 'Повторное сохранение того же результата не меняет строку');
  // История готовки остаётся фактической при последующей правке рецепта и справочника.
  api.setRecipe({ ...recipe, ingredients: [{ product: 'Яблоко', amount: 999, unit: 'г' }] });
  api.setProduct({ name: 'Яблоко', kcal: 111, waste: 50, fiber: 20 });
  assertMenuNutrition(api, saved.actual, 3);
  assert.equal(api.changeMenu([{ ...saved, servings: 1.5 }]), true);
  assertMenuNutrition(api, saved.actual, 1.5);
  // Позднее уточнение порций в той же записи дневника можно привязать
  // заново, но старый выбранный вариант не перезаписывает свежий.
  const updated = plain(api.reportionCookActual(saved.actual, 4, 380));
  assert.equal(api.attachDailyCookActual(target, updated).ok, false);
  assert.equal(api.attachDailyCookActual(checkedTarget(api), updated).ok, true);
  assertMenuNutrition(api, updated, 1.5);
  assert.deepEqual(api.errors, []);
});

test('Фактическая готовка не подменяет строку, изменённую, удалённую или заново добавленную после запуска', () => {
  const api = openBook();
  const target = checkedTarget(api);
  assert.equal(api.changeMenu([{ recipeId, servings: 2.5 }]), true);
  assert.equal(api.attachDailyCookActual(target, snapshot(api)).ok, false);
  const currentTarget = checkedTarget(api);
  assert.equal(api.attachDailyCookActual(currentTarget, snapshot(api)).ok, true);
  const replacing = checkedTarget(api);
  assert.equal(api.attachDailyCookActual(replacing, snapshot(api, 'cook-2')).ok, true);
  assert.equal(api.loadMenu()[0].actual.cookId, 'cook-2');
  assert.equal(api.loadMenu()[0].servings, 2.5);
  const stale = checkedTarget(api);
  assert.equal(api.changeMenu([]), true);
  assert.equal(api.attachDailyCookActual(stale, snapshot(api, 'cook-3')).ok, false);
  assert.equal(api.changeMenu([{ recipeId, servings: 2.5 }]), true);
  assert.ok(api.loadMenu()[0].entryId);
  assert.equal(api.attachDailyCookActual(stale, snapshot(api, 'cook-3')).ok, false);
  assert.equal(api.loadMenu()[0].actual, undefined);
  assert.equal(api.attachDailyCookActual({ ...checkedTarget(api), date: '2000-01-01' }, snapshot(api, 'cook-3')).ok, false);
});

test('Отдельное добавление фактической готовки в меню дня требует явного выбора', () => {
  const api = openBook({ ...initial, 'recipes.menu': [] });
  assert.equal(api.dailyCookTarget(recipeId), null);
  const target = plain(api.dailyCookTarget(recipeId, { allowCreate: true }));
  assert.equal(target.create, true);
  const actual = snapshot(api);
  assert.equal(api.attachDailyCookActual(target, actual).ok, true);
  assert.equal(api.loadMenu()[0].servings, 2);
  assert.equal(api.attachDailyCookActual(target, actual).ok, true);
  assert.equal(api.loadMenu().length, 1);
  assertMenuNutrition(api, actual, 2);
  assert.equal(api.attachDailyCookActual(target, snapshot(api, 'cook-2')).ok, false);
  const noServingsRecipe = { ...recipe, servings: '' };
  const noServings = plain(api.cookActualSnapshot(noServingsRecipe, { id: 'cook-3', ingredients: recipe.ingredients }));
  assert.equal(noServings.servings, null);
  assert.equal(api.attachDailyCookActual(checkedTarget(api), noServings).ok, false);
});

test('Неполный фактический состав сохраняет известную часть, не подставляя нули вместо неизвестных волокон', () => {
  const api = openBook();
  const actual = snapshot(api, 'unknown', { ingredients: [
    { product: 'Яблоко', amount: 200, unit: 'г' }, { product: 'Неизвестный новый продукт', amount: 100, unit: 'г' }
  ] });
  assert.equal(actual.total.complete, false);
  assert.equal(actual.total.fiberComplete, false);
  assert.equal(actual.nutrition.fiber, null);
  assert.equal(api.attachDailyCookActual(checkedTarget(api), actual).ok, true);
  const { day, items, shopping } = plain(api.calcMenu(api.loadMenu()));
  assert.equal(day.complete, false);
  assert.equal(day.fiberComplete, false);
  assert.equal(day.fiber, null);
  near(day.fiberKnown, actual.nutrition.known.fiber * 3, 'известная клетчатка');
  near(day.knownNutrition.kcal, actual.nutrition.known.kcal * 3, 'известная калорийность');
  assert.equal(items[0].scaled.complete, false);
  assert.ok(shopping.some(row => row.name === 'Неизвестный новый продукт'));
});

test('Облачное слияние сохраняет независимые правки порций и фактического состава', () => {
  const base = openBook({ ...initial, 'recipes.menu': [] });
  assert.equal(base.changeMenu([{ recipeId, servings: 3 }]), true);
  const state = base.data();
  const left = openBook(state), right = openBook(state);
  const actual = snapshot(left);
  assert.equal(left.attachDailyCookActual(checkedTarget(left), actual).ok, true);
  assert.equal(right.changeMenu([{ ...plain(right.loadMenu()[0]), servings: 1.75 }]), true);
  const merge = (a, b) => plain(left.mergeBooks(a.data(), b.data())['recipes.menu']);
  const result = merge(left, right);
  assert.deepEqual(result, merge(right, left));
  assert.equal(result[0].servings, 1.75);
  assert.equal(result[0].actual.cookId, actual.cookId);
  assert.ok(result[0].actualUpdatedAt && result[0].servingsUpdatedAt);
  // Сброс фактической закладки тоже передаётся, старая копия её не воскрешает.
  const reset = openBook({ ...state, 'recipes.menu': result });
  const row = { ...plain(reset.loadMenu()[0]) };
  delete row.actual;
  assert.equal(reset.changeMenu([row]), true);
  assert.equal(merge(reset, left)[0].actual, undefined);
  // При удалении и повторном добавлении создаётся новый id строки.
  const recreated = openBook({ ...state, 'recipes.menu': result });
  assert.equal(recreated.changeMenu([]), true);
  assert.equal(recreated.changeMenu([{ recipeId, servings: 1 }]), true);
  const latest = merge(recreated, left);
  assert.notEqual(latest[0].entryId, result[0].entryId);
  assert.equal(latest[0].actual, undefined);
  assert.equal(latest[0].servings, 1);
  // Даже если устройство сохранило готовку со старыми данными позднее
  // удаления/повторного добавления, прежняя строка не восстанавливается.
  const removed = openBook(state);
  assert.equal(removed.changeMenu([]), true);
  const staleLater = left.data();
  const later = new Date(Date.parse(removed.data()['recipes.tombstones']['menu:' + recipeId]) + 50000).toISOString();
  staleLater['recipes.menu'][0].updatedAt = later;
  staleLater['recipes.menu'][0].actualUpdatedAt = later;
  assert.deepEqual(plain(left.mergeBooks(removed.data(), staleLater)['recipes.menu']), []);
  const recreatedData = recreated.data();
  const newer = plain(left.mergeBooks(recreatedData, staleLater)['recipes.menu']);
  assert.equal(newer[0].entryId, recreatedData['recipes.menu'][0].entryId);
  assert.equal(newer[0].actual, undefined);
});

test('Проверка и импорт общей книги сохраняют обезличенный снимок и связь рецепта', () => {
  const api = openBook();
  const actual = snapshot(api);
  const row = { recipeId, servings: 3, actual: { ...actual, privateNote: 'личное' } };
  const data = { menu: [row] };
  api.validateBook(data);
  assert.deepEqual(plain(data.menu[0].actual), actual);
  assert.throws(() => api.validateBook({ menu: [{ ...row, actual: { ...actual, recipeId: 'other' } }] }), /Меню/);
  assert.throws(() => api.validateBook({ menu: [{ ...row, actual: { ...actual, servings: 0 } }] }), /Меню/);
  assert.throws(() => api.validateBook({ menu: [{ ...row, actual: { ...actual, nutrition: {} } }] }), /Меню/);
  const changes = {};
  api.importSections(changes, { menu: [row] }, true, new Map([[recipeId, 'recipe-mapped']]));
  assert.equal(changes.menu[0].recipeId, 'recipe-mapped');
  assert.equal(changes.menu[0].actual.recipeId, 'recipe-mapped');
});
