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
vm.runInContext(['products', 'recipes', 'store', 'nutrition'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')
).join('\n') + `
  this.api = { BUILTIN_PRODUCTS, DEFAULT_RECIPES, STARTER_RECIPE_PREVIOUS, loadRecipes, calcRecipe, findProduct, toGrams };
`, context);
const { BUILTIN_PRODUCTS, DEFAULT_RECIPES, STARTER_RECIPE_PREVIOUS, loadRecipes, calcRecipe, findProduct, toGrams } = context.api;
const copy = value => JSON.parse(JSON.stringify(value));

test('Стартовые карточки используют только продукты из справочника и имеют рассчитанную закладку', () => {
  assert.equal(new Set(BUILTIN_PRODUCTS.map(product => product.name)).size, BUILTIN_PRODUCTS.length);
  for (const recipe of DEFAULT_RECIPES) {
    const { rows, total } = calcRecipe(recipe);
    assert.ok(rows.every(row => row.known), `${recipe.id}: неизвестный продукт`);
    assert.ok(total.hasMeasuredIngredients, recipe.id);
    assert.ok(total.servings > 0, `${recipe.id}: нет порций`);
    assert.ok(total.raw.kcal >= 0 && total.yieldGrams > 0, recipe.id);
    assert.equal(total.complete, true, `${recipe.id}: ${total.missing.map(ingredient => ingredient.product).join(', ')}`);
    if (total.complete) {
      assert.equal(total.fiberComplete, true, recipe.id);
      for (const part of [total, total.perServing, total.per100g]) {
        for (const nutrient of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) assert.ok(Number.isFinite(part[nutrient]), `${recipe.id}: ${nutrient}`);
      }
    }
  }
  assert.ok(Math.abs(toGrams(100, 'мл', findProduct('Геркулес')) - 34.24) < 0.02);
  const wholeChicken = DEFAULT_RECIPES.find(recipe => recipe.id === 'crohn-university-9ae8a7d469149a-v1');
  assert.equal(wholeChicken.ingredients.find(ingredient => ingredient.product === 'Курица целая').amount, 966);
  const cauliflowerSoup = DEFAULT_RECIPES.find(recipe => recipe.id === 'crohn-university-240d39c1984e92-v1');
  assert.equal(cauliflowerSoup.ingredients.find(ingredient => ingredient.product === 'Крем из кешью без масла').amount, 128);
});

test('Готовая курица учитывает панировку и масло по USDA один раз, отдельно от вафель', () => {
  const seed = DEFAULT_RECIPES.find(recipe => recipe.id === 'seed-32');
  const { total } = calcRecipe(seed);
  const waffles = calcRecipe({ ingredients: seed.ingredients.slice(13), method: 'bake', servings: seed.servings }).total;
  const expectedChickenGrams = 1200 * 0.63 / 0.88 / 0.78;
  assert.ok(Math.abs(total.preparedComponent.grams - expectedChickenGrams) < 0.01);
  assert.ok(Math.abs(total.kcal - (waffles.kcal + expectedChickenGrams * 2.31)) < 0.01);
  assert.ok(Math.abs(total.fiber - (waffles.fiber + expectedChickenGrams * 0.002)) < 0.01);
  assert.equal(total.perServing.kcal, total.kcal / 6);
  const doubled = calcRecipe({ ...seed, ingredients: seed.ingredients.map(ingredient =>
    ({ ...ingredient, amount: ingredient.amount * 2 })) }).total;
  assert.ok(Math.abs(doubled.kcal - total.kcal * 2) < 0.01);
  const changedMethod = calcRecipe({ ...seed, method: 'bake' }).total;
  assert.equal(changedMethod.complete, false);
  assert.equal(changedMethod.referenceInvalid, true);
  const changedCoating = calcRecipe({ ...seed, ingredients: seed.ingredients.map((ingredient, index) =>
    index === 3 ? { ...ingredient, amount: 1 } : ingredient) }).total;
  assert.equal(changedCoating.complete, false);
  assert.equal(changedCoating.referenceInvalid, true);
  assert.equal(changedCoating.glKnown, null);
  assert.equal(changedCoating.gi, null);
});

test('Напитки рассчитываются по отмеренному соку или всей съедаемой закладке', () => {
  for (const id of ['drink-berry-infusion-v1', 'drink-light-compote-v1']) {
    const seed = DEFAULT_RECIPES.find(recipe => recipe.id === id);
    const { total } = calcRecipe(seed);
    assert.equal(total.allIngredientsIncluded, true);
    for (const key of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
      assert.equal(total[key], total.raw[key], `${id}: ${key}`);
    }
    assert.ok(total.yieldGrams < total.raw.grams);
  }
  const cranberry = DEFAULT_RECIPES.find(recipe => recipe.id === 'drink-cranberry-mors-v1');
  const lemon = DEFAULT_RECIPES.find(recipe => recipe.id === 'drink-water-citrus-family-v1');
  assert.equal(cranberry.ingredients[0].product, 'Клюквенный сок без сахара');
  assert.equal(lemon.ingredients[1].product, 'Лимонный сок');
  for (const seed of [cranberry, lemon]) {
    const { total } = calcRecipe(seed);
    assert.equal(total.kcal, total.raw.kcal);
    assert.equal(total.yieldGrams, total.raw.grams);
  }
});

test('Обновление напитков и курицы из обеих прежних версий сохраняет личные заметки', () => {
  memory.clear();
  for (const id of ['seed-32', 'drink-water-citrus-family-v1', 'drink-berry-infusion-v1', 'drink-light-compote-v1', 'drink-cranberry-mors-v1']) {
    const seed = DEFAULT_RECIPES.find(recipe => recipe.id === id);
    const versions = STARTER_RECIPE_PREVIOUS[id];
    for (const previous of versions) {
      const old = copy({ ...seed, ...previous });
      memory.set('recipes.seeded', JSON.stringify(DEFAULT_RECIPES.map(recipe => recipe.id)));
      memory.set('recipes.data', JSON.stringify([{ ...old, notes: 'Личные заметки' }]));
      const migrated = copy(loadRecipes().find(recipe => recipe.id === id));
      assert.deepEqual(migrated.ingredients, copy(seed.ingredients), id);
      assert.deepEqual(migrated.steps, copy(seed.steps), id);
      assert.equal(migrated.notes, 'Личные заметки', id);
      assert.equal(calcRecipe(migrated).total.complete, true, id);
    }
  }
});

test('Перевод старых бытовых мер обновляет исходную карточку, сохраняя личные правки и данные', () => {
  const id = 'crohn-clinical-27035b22181078-v1';
  const seed = DEFAULT_RECIPES.find(recipe => recipe.id === id);
  const previous = STARTER_RECIPE_PREVIOUS[id];
  assert.ok(previous && seed);
  const original = copy({ ...seed, ...previous });
  const familyRecipe = { id: 'my-oats', title: 'Семейный рецепт', category: 'Завтраки', servings: '2', ingredients: [{ product: 'Геркулес', amount: 100, unit: 'мл' }], steps: [], method: 'boil', tags: [] };
  const protectedKeys = {
    'recipes.profiles': { members: [{ id: 'test', name: 'Профиль' }], favorites: { test: [id] } },
    'recipes.menu': [{ recipeId: familyRecipe.id, servings: 1 }],
    'recipes.products': [],
    'recipes.planner': { checked: {}, pantry: [], templates: [] },
  };
  memory.clear();
  memory.set('recipes.seeded', JSON.stringify(DEFAULT_RECIPES.map(recipe => recipe.id)));
  memory.set('recipes.data', JSON.stringify([original, familyRecipe]));
  for (const [key, value] of Object.entries(protectedKeys)) memory.set(key, JSON.stringify(value));
  const migrated = copy(loadRecipes());
  assert.deepEqual(migrated.find(recipe => recipe.id === id).ingredients, copy(seed.ingredients));
  assert.deepEqual(migrated.find(recipe => recipe.id === familyRecipe.id), familyRecipe);
  assert.equal(calcRecipe(migrated.find(recipe => recipe.id === familyRecipe.id)).total.complete, true);
  for (const [key, value] of Object.entries(protectedKeys)) assert.equal(memory.get(key), JSON.stringify(value));
  assert.deepEqual(copy(loadRecipes()), migrated);

  const edited = copy(original);
  edited.ingredients[0].amount += 1;
  edited.notes = 'Семейные заметки';
  memory.set('recipes.data', JSON.stringify([edited, familyRecipe]));
  const retained = copy(loadRecipes().find(recipe => recipe.id === id));
  assert.deepEqual(retained.ingredients, edited.ingredients);
  assert.equal(retained.notes, edited.notes);
});
