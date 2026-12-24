const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const data = new Map();
const context = vm.createContext({ console, structuredClone, localStorage: {
  getItem: key => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: key => data.delete(key)
} });
vm.runInContext(['products', 'recipes', 'store', 'nutrition', 'menuUi'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')
).join('\n') + `
let recipes = DEFAULT_RECIPES;
this.api = { BUILTIN_PRODUCTS, DEFAULT_RECIPES, STARTER_RECIPE_PREVIOUS, loadRecipes, findProduct, calcRecipe, calcMenu, isValidProduct };
this.setRecipes = value => { recipes = value; };
`, context);
const { BUILTIN_PRODUCTS, DEFAULT_RECIPES, STARTER_RECIPE_PREVIOUS, loadRecipes, findProduct, calcRecipe, calcMenu, isValidProduct } = context.api;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const dish = (id, names) => ({ id, method: 'raw', servings: '2', ingredients: names.map(product => ({ product, amount: 100, unit: 'г' })) });

test('Каждая запись имеет проверяемые источники и физически возможный состав', () => {
  assert.equal(new Set(BUILTIN_PRODUCTS.map(p => p.name)).size, BUILTIN_PRODUCTS.length);
  for (const p of BUILTIN_PRODUCTS) {
    assert.ok(isValidProduct(p), p.name);
    for (const value of [p.kcal, p.protein, p.fat, p.carbs, p.fiber ?? 0]) assert.ok(Number.isFinite(value) && value >= 0, p.name);
    assert.ok(p.protein + p.fat + p.carbs + (p.fiber ?? 0) <= 100.5, p.name);
    for (const source of [p.nutritionSource, p.fiberSource]) {
      assert.ok(source && source.split('\n').every(link => new URL(link).protocol === 'https:'), p.name);
    }
    assert.ok(p.nutritionNote && p.giNote, p.name);
    if (p.gi !== null) assert.ok(Number.isFinite(p.gi) && p.gi >= 0 && p.giSource.startsWith('https://'), p.name);
  }
  assert.equal(findProduct('Чечевица красная (сухая)').carbs, 52.3);
  assert.equal(findProduct('Чечевица красная (сухая)').fiber, 10.8);
  assert.equal(findProduct('Тунец консервированный').units['банка'], 130);
  assert.equal(findProduct('Кукуруза консервированная').units['банка'], 280);
  assert.equal(findProduct('Горошек зелёный консервированный').units['банка'], 240);
});

test('Неизвестный ГИ не переносится из других продуктов в расчёт ГН блюда и меню', () => {
  const apple = findProduct('Яблоко');
  const onion = findProduct('Лук репчатый');
  assert.equal(onion.gi, null);
  const complete = dish('complete', ['Яблоко']);
  const partial = dish('partial', ['Яблоко', 'Лук репчатый']);
  const noCarbs = dish('no-carbs', ['Растительное масло']);
  const full = calcRecipe(complete).total;
  const result = calcRecipe(partial).total;
  close(full.gl, apple.gi * apple.carbs / 100);
  assert.equal(result.gl, null);
  close(result.glKnown, full.gl);
  close(result.perServing.glKnown, full.gl / 2);
  close(result.giCoverage, apple.carbs / (apple.carbs + onion.carbs));
  assert.equal(calcRecipe(noCarbs).total.gl, 0);
  context.setRecipes([complete, partial, noCarbs]);
  const menu = calcMenu([{ recipeId: 'complete', servings: 1 }, { recipeId: 'partial', servings: 1.5 }, { recipeId: 'no-carbs', servings: 1 }]);
  assert.equal(menu.day.gl, null);
  close(menu.day.glKnown, full.gl * 1.25);
  assert.ok(menu.day.giCoverage > 0 && menu.day.giCoverage < 1);
  assert.equal(calcMenu([{ recipeId: 'no-carbs', servings: 1 }]).day.gl, 0);
});

test('Уточнение формы ингредиента переносится только на исходную карточку', () => {
  const id = 'seed-25';
  const seed = DEFAULT_RECIPES.find(r => r.id === id);
  const original = { ...seed, ...STARTER_RECIPE_PREVIOUS[id], notes: 'Личные заметки' };
  data.set('recipes.data', JSON.stringify([original]));
  data.set('recipes.seeded', JSON.stringify(DEFAULT_RECIPES.map(r => r.id)));
  const updated = loadRecipes().find(r => r.id === id);
  assert.equal(updated.notes, 'Личные заметки');
  assert.ok(updated.ingredients.some(i => i.product === 'Лосось копчёный'));
  assert.ok(updated.ingredients.some(i => i.product === 'Мука гречневая'));
  const changed = structuredClone(original);
  changed.ingredients.find(i => i.product === 'Лосось').amount = 250;
  data.set('recipes.data', JSON.stringify([changed]));
  assert.equal(loadRecipes().find(r => r.id === id).ingredients.find(i => i.product === 'Лосось').amount, 250);
});

test('Запекание батата использует измерение для запечённого продукта', () => {
  const base = dish('sweet-potato', ['Батат']);
  assert.equal(calcRecipe({ ...base, method: 'boil' }).rows[0].gi, 46);
  assert.equal(calcRecipe({ ...base, method: 'bake' }).rows[0].gi, 88);
  assert.equal(isValidProduct({ name: 'Ошибочный продукт', kcal: 100, protein: 1, fat: 1, carbs: 10, gi: -1 }), false);
});
