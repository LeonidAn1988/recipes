const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const nutrients = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
const factors = [0.125, 0.25, 0.5, 1, 4 / 3, 2, 3.75];
function near(actual, expected, message) {
  assert.ok(Number.isFinite(actual), message);
  assert.ok(Math.abs(actual - expected) < 1e-8 * Math.max(1, Math.abs(expected)), `${message}: ${actual} != ${expected}`);
}
function openBook(data = {}) {
  const memory = new Map(Object.entries(data).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
  const context = vm.createContext({ console, structuredClone, localStorage: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key)
  } });
  vm.runInContext(['products', 'recipes', 'store', 'nutrition', 'yieldUi'].map(name =>
    fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')
  ).join('\n') + `
    this.api = { recipes: loadRecipes(), calcRecipe, scaleRecipe, yieldProducts, activeYieldFactor, formatPortionCount,
      findProduct, toGrams, setYieldState: state => { yieldState = state; } };
  `, context);
  return context.api;
}
function auditScales(api) {
  const { recipes, calcRecipe, scaleRecipe, yieldProducts, activeYieldFactor, setYieldState } = api;
  let ingredientBases = 0;
  for (const recipe of recipes) {
    const original = JSON.stringify(recipe);
    const calculation = calcRecipe(recipe);
    const { rows, total } = calculation;
    assert.ok(total.complete && total.fiberComplete && total.servings > 0, recipe.id);
    for (const factor of factors) {
      const label = `${recipe.id}, коэффициент ${factor}`;
      setYieldState({ recipeId: recipe.id, base: 'servings', amount: String(total.servings * factor), unit: '1000', mode: 'gross' });
      near(activeYieldFactor(recipe, calculation), factor, label);
      const scaled = scaleRecipe(recipe, factor);
      const result = calcRecipe(scaled);
      assert.equal(result.total.complete, true, label);
      assert.equal(result.total.fiberComplete, true, label);
      near(result.total.servings, total.servings * factor, `${label}: порции`);
      near(result.total.yieldGrams, total.yieldGrams * factor, `${label}: выход`);
      for (const key of nutrients) {
        near(result.total[key], total[key] * factor, `${label}: ${key}, всего`);
        near(result.total.perServing[key], total.perServing[key], `${label}: ${key}, порция`);
        near(result.total.per100g[key], total.per100g[key], `${label}: ${key}, 100г`);
      }
      const portionsOnly = calcRecipe({ ...recipe, servings: total.servings * factor }).total;
      for (const key of nutrients) {
        near(portionsOnly[key], total[key], `${label}: исходная закладка, ${key}`);
        near(portionsOnly.perServing[key], total.perServing[key] / factor, `${label}: изменено число порций, ${key}`);
        near(portionsOnly.per100g[key], total.per100g[key], `${label}: без изменения закладки, ${key}/100г`);
      }
      for (let i = 0; i < rows.length; i++) {
        near(result.rows[i].grams, rows[i].grams * factor, `${label}: ингредиент ${i}`);
        const parts = recipe.ingredients[i].stepAmounts || [];
        for (let j = 0; j < parts.length; j++) {
          const expected = recipe.ingredients[i].unit === 'по вкусу' ? parts[j].amount : parts[j].amount * factor;
          near(scaled.ingredients[i].stepAmounts[j].amount, expected, `${label}: ингредиент ${i}, шаг ${j}`);
        }
      }
    }
    for (const base of yieldProducts(recipe, rows)) {
      ingredientBases++;
      for (const mode of ['net', 'gross']) {
        const weight = mode === 'net' ? base.grams : base.gross;
        for (const unit of [1, 1000]) {
          setYieldState({ recipeId: recipe.id, base: base.key, amount: String(weight * 0.4 / unit), unit: String(unit), mode });
          near(activeYieldFactor(recipe, calculation), 0.4, `${recipe.id}: ${base.name}, ${mode}, ${unit}`);
        }
      }
    }
    assert.equal(JSON.stringify(recipe), original, `${recipe.id}: исходный рецепт не изменяется`);
  }
  return { recipes: recipes.length, portionScales: recipes.length * factors.length, ingredientScales: ingredientBases * 4 };
}

test('В каждой стартовой карточке пропорционально меняются общие КБЖУ, клетчатка, выход и количества на шагах', () => {
  const counts = auditScales(openBook());
  assert.equal(counts.recipes, 202);
  console.log('Проверено', counts);
});

test('Треска 400 г — половина исходной закладки, включая все ингредиенты', () => {
  const api = openBook();
  const recipe = api.recipes.find(item => item.id === 'child-cod-yogurt-meatballs-gastronom-v1');
  const base = api.yieldProducts(recipe, api.calcRecipe(recipe).rows).find(item => item.name === 'Треска');
  api.setYieldState({ recipeId: recipe.id, base: base.key, amount: '400', unit: '1', mode: 'net' });
  const factor = api.activeYieldFactor(recipe);
  assert.equal(factor, 0.5);
  const scaled = api.scaleRecipe(recipe, factor);
  assert.equal(scaled.servings, 3);
  assert.equal(scaled.ingredients.find(item => item.product === 'Треска').amount, 400);
  assert.equal(scaled.ingredients.find(item => item.product === 'Петрушка').amount, 7.5);
  assert.equal(scaled.ingredients.find(item => item.product === 'Цедра лимона').amount, 3);
  assert.equal(scaled.ingredients.find(item => item.product === 'Масло сливочное').amount, 40);
  for (const key of nutrients) near(api.calcRecipe(scaled).total[key], api.calcRecipe(recipe).total[key] / 2, key);
  for (const state of [
    { recipeId: 'other', base: base.key, amount: '400', unit: '1', mode: 'net' },
    { recipeId: recipe.id, base: base.key, amount: '', unit: '1', mode: 'net' },
    { recipeId: recipe.id, base: base.key, amount: '-1', unit: '1', mode: 'net' }
  ]) {
    api.setYieldState(state);
    assert.equal(api.activeYieldFactor(recipe), null);
  }
});

test('Килограммы, литры и старые числовые обозначения пересчитываются без округления', () => {
  const api = openBook();
  assert.equal(api.toGrams(0.4, 'кг', api.findProduct('Треска')), 400);
  assert.equal(api.toGrams(0.5, 'л', api.findProduct('Растительное масло')), 460);
  const recipe = { servings: '2', yieldGrams: 600, ingredients: [
    { product: 'Треска', amount: '0.4', unit: 'кг', sourceAmount: '400 г', stepAmounts: [{ stepId: 'step-a', amount: 0.1 }, { stepId: 'step-b', amount: 0.3 }] }
  ] };
  const scaled = api.scaleRecipe(recipe, 0.5);
  assert.equal(scaled.ingredients[0].amount, 0.2);
  assert.equal(scaled.ingredients[0].sourceAmount, undefined);
  assert.equal(scaled.ingredients[0].stepAmounts[1].amount, 0.15);
  assert.equal(scaled.yieldGrams, 300);
  assert.equal(scaled.servings, 1);
  assert.equal(recipe.ingredients[0].amount, '0.4');
  assert.equal(api.formatPortionCount(0.625), '0,625');
});

test('Пропорциональный пересчёт сохраняет выход при граничном соотношении крупы и воды', () => {
  const api = openBook();
  const recipe = { servings: '1', method: 'boil', ingredients: [
    { product: 'Чечевица красная (сухая)', amount: 3, unit: 'г' },
    { product: 'Вода', amount: 4.5, unit: 'г' }
  ] };
  assert.ok(api.findProduct(recipe.ingredients[0].product));
  const original = api.calcRecipe(recipe).total;
  const scaled = api.calcRecipe(api.scaleRecipe(recipe, 0.1)).total;
  near(scaled.yieldGrams, original.yieldGrams * 0.1, 'выход');
  near(scaled.per100g.kcal, original.per100g.kcal, 'калорийность на 100 г');
});

const backupPath = process.env.RECIPES_SCALING_BACKUP;
if (backupPath) test('Пересчёт проверен на всех рецептах в локальной копии семейной книги', () => {
  const counts = auditScales(openBook(JSON.parse(fs.readFileSync(backupPath, 'utf8')).data));
  console.log('Проверено в семейной книге', counts);
});
