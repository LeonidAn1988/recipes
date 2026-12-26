const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const memory = new Map();
const context = vm.createContext({ console, structuredClone, localStorage: {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: key => memory.delete(key)
} });
vm.runInContext(['products', 'recipes', 'store', 'nutrition', 'menuUi'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')
).join('\n') + `
  let recipes = DEFAULT_RECIPES;
  this.api = { CHILD_FISH_RECIPES, DEFAULT_RECIPES, calcRecipe, calcMenu, loadRecipes };
`, context);
const { CHILD_FISH_RECIPES, DEFAULT_RECIPES, calcRecipe, calcMenu, loadRecipes } = context.api;
const copy = value => JSON.parse(JSON.stringify(value));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('Все восемь рыбных карточек имеют источник, полностью взвешиваемые ингредиенты и расчёт клетчатки', () => {
  assert.equal(CHILD_FISH_RECIPES.length, 8);
  assert.equal(new Set(CHILD_FISH_RECIPES.map(recipe => recipe.id)).size, 8);
  for (const recipe of CHILD_FISH_RECIPES) {
    assert.ok(recipe.tags.includes('детское меню'), recipe.title);
    assert.ok(recipe.source.length && recipe.source.every(source => new URL(source.url).protocol === 'https:'), recipe.title);
    const { rows, total } = calcRecipe(recipe);
    assert.ok(rows.every(row => row.known && row.grams > 0), recipe.title);
    assert.equal(total.complete, true, recipe.title);
    assert.equal(total.fiberComplete, true, recipe.title);
    for (const value of [total.kcal, total.protein, total.fat, total.carbs, total.fiber]) assert.ok(Number.isFinite(value) && value >= 0, recipe.title);
    assert.ok(total.servings > 0 && total.yieldGrams > 0, recipe.title);
    near(total.per100g.fiber, total.fiber * 100 / total.yieldGrams);
    near(total.perServing.fiber, total.fiber / total.servings);
    near(total.fiber, rows.reduce((sum, row) => sum + row.fiber, 0));

    const doubled = copy(recipe);
    doubled.ingredients.forEach(ingredient => { ingredient.amount *= 2; });
    doubled.servings = String(total.servings * 2);
    if (doubled.yieldGrams) doubled.yieldGrams *= 2;
    const result = calcRecipe(doubled).total;
    for (const nutrient of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
      near(result[nutrient], total[nutrient] * 2);
      near(result.perServing[nutrient], total.perServing[nutrient]);
    }
  }
  const menu = CHILD_FISH_RECIPES.map(recipe => ({ recipeId: recipe.id, servings: 0.5 }));
  near(calcMenu(menu).day.fiber, CHILD_FISH_RECIPES.reduce((sum, recipe) => sum + calcRecipe(recipe).total.perServing.fiber / 2, 0));
});

test('Миграция добавляет новые рыбные карточки один раз, сохраняя пользовательские данные и удаления', () => {
  const ids = new Set(CHILD_FISH_RECIPES.map(recipe => recipe.id));
  const old = copy(DEFAULT_RECIPES.filter(recipe => !ids.has(recipe.id)));
  const oldIds = old.map(recipe => recipe.id);
  const removed = old.pop();
  old[0].notes = 'Личные заметки';
  old[0].ingredients[0].amount += 1;
  const familyRecipe = { id: 'my-fish-test', title: 'Семейный рецепт', category: 'Вторые блюда', ingredients: [], steps: [], tags: [], method: 'bake', notes: 'Пользовательская запись' };
  const protectedKeys = {
    'recipes.tombstones': { [removed.id]: '2026-01-01T00:00:00Z' },
    'recipes.profiles': { members: [{ id: 'family', name: 'Профиль' }], favorites: { family: [old[0].id] } },
    'recipes.products': [{ name: 'Свой продукт', kcal: 100, protein: 1, fat: 2, carbs: 10 }],
    'recipes.menu': [{ recipeId: familyRecipe.id, servings: 1 }],
    'recipes.planner': { checked: { example: true }, pantry: [], templates: [] },
  };
  memory.clear();
  memory.set('recipes.data', JSON.stringify([...old, familyRecipe]));
  memory.set('recipes.seeded', JSON.stringify(oldIds));
  for (const [key, value] of Object.entries(protectedKeys)) memory.set(key, JSON.stringify(value));

  const migrated = copy(loadRecipes());
  assert.equal(migrated.length, old.length + 1 + 8);
  assert.deepEqual(migrated.find(recipe => recipe.id === old[0].id), old[0]);
  assert.deepEqual(migrated.find(recipe => recipe.id === familyRecipe.id), familyRecipe);
  assert.ok(!migrated.some(recipe => recipe.id === removed.id));
  for (const id of ids) assert.equal(migrated.filter(recipe => recipe.id === id).length, 1);
  for (const [key, value] of Object.entries(protectedKeys)) assert.equal(memory.get(key), JSON.stringify(value), key);
  assert.deepEqual(copy(loadRecipes()), migrated);
});
