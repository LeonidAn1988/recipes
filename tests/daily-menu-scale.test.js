const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const nutritionKeys = ["kcal", "protein", "fat", "carbs", "fiber"];
const portionCounts = [0.25, 0.5, 1, 4 / 3, 2.75];
const near = (actual, expected, message) => {
  assert.ok(Number.isFinite(actual), message);
  assert.ok(Math.abs(actual - expected) < 1e-8 * Math.max(1, Math.abs(expected)),
    `${message}: ${actual} != ${expected}`);
};

function openBook(data = {}) {
  const memory = new Map(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const context = vm.createContext({ console, structuredClone, localStorage: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key)
  } });
  vm.runInContext(["products", "recipes", "store", "nutrition", "menuUi"].map(name =>
    fs.readFileSync(path.join(__dirname, "..", "js", name + ".js"), "utf8")
  ).join("\n") + `
    let recipes = loadRecipes();
    this.api = { recipes, calcMenu, calcRecipe, findProduct, ingredientWaste, grossFromNet };
  `, context);
  return context.api;
}

function auditDay(api) {
  const { recipes, calcMenu, calcRecipe, findProduct, ingredientWaste, grossFromNet } = api;
  const allMenu = [];
  const dayNutrition = Object.fromEntries(nutritionKeys.map(key => [key, 0]));
  const dayShopping = new Map();
  function addShopping(recipe, rows, factor, target) {
    recipe.ingredients.forEach((ingredient, i) => {
      const netGrams = rows[i].grams * factor;
      const entry = target.get(ingredient.product) || { netGrams: 0, grams: 0 };
      if (netGrams > 0) {
        entry.netGrams += netGrams;
        entry.grams += grossFromNet(netGrams, ingredientWaste(ingredient, findProduct(ingredient.product)));
      }
      target.set(ingredient.product, entry);
    });
  }
  function checkShopping(actual, expected, label) {
    assert.equal(actual.length, expected.size, label);
    for (const product of actual) {
      const reference = expected.get(product.name);
      assert.ok(reference, `${label}: ${product.name}`);
      near(product.netGrams, reference.netGrams, `${label}: ${product.name}, нетто`);
      near(product.grams, reference.grams, `${label}: ${product.name}, брутто`);
    }
  }

  recipes.forEach((recipe, index) => {
    const { rows, total } = calcRecipe(recipe);
    assert.ok(total.complete && total.fiberComplete && total.servings > 0, recipe.id);
    for (const servings of [...portionCounts, total.servings, total.servings * 3]) {
      const label = `${recipe.id}, ${servings} порций`;
      const factor = servings / total.servings;
      const result = calcMenu([{ recipeId: recipe.id, servings }]);
      assert.equal(result.items.length, 1, label);
      assert.equal(result.day.complete, true, label);
      assert.equal(result.day.fiberComplete, true, label);
      for (const key of nutritionKeys) {
        near(result.items[0].scaled[key], total.perServing[key] * servings, `${label}: строка ${key}`);
        near(result.day[key], total[key] * factor, `${label}: день ${key}`);
      }
      const expected = new Map();
      addShopping(recipe, rows, factor, expected);
      checkShopping(result.shopping, expected, label);
    }
    const servings = 0.25 + (index % 7) * 0.4;
    allMenu.push({ recipeId: recipe.id, servings });
    for (const key of nutritionKeys) dayNutrition[key] += total.perServing[key] * servings;
    addShopping(recipe, rows, servings / total.servings, dayShopping);
  });

  const { day, shopping } = calcMenu(allMenu);
  for (const key of nutritionKeys) near(day[key], dayNutrition[key], `Все блюда за день: ${key}`);
  checkShopping(shopping, dayShopping, "Список покупок для всех блюд");
}

test("Дневное меню пересчитывает пищевую ценность и продукты для всех штатных рецептов", () => {
  auditDay(openBook());
});

const backupPath = process.env.RECIPES_DAILY_BACKUP;
if (backupPath) test("Дневное меню пересчитывает все рецепты из локальной копии книги", () => {
  auditDay(openBook(JSON.parse(fs.readFileSync(backupPath, "utf8")).data));
});
