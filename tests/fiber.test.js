const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const memory = new Map();
const context = vm.createContext({
  console, structuredClone,
  localStorage: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key)
  }
});
const sources = ["products", "recipes", "store", "nutrition", "menuUi"]
  .map(name => fs.readFileSync(path.join(__dirname, "..", "js", name + ".js"), "utf8")).join("\n");
vm.runInContext(sources + `
  let recipes = DEFAULT_RECIPES;
  this.api = { calcRecipe, calcMenu, isValidProduct, BUILTIN_PRODUCTS, DEFAULT_RECIPES };
  this.setRecipes = value => { recipes = value; };
  this.setCustomProducts = value => { customProducts = value; PRODUCTS = buildProducts(); };
`, context);
const { calcRecipe, calcMenu, isValidProduct, BUILTIN_PRODUCTS, DEFAULT_RECIPES } = context.api;
const ingredient = (product, amount, unit = "г", extra = {}) => ({ product, amount, unit, ...extra });
const recipe = (id, ingredients, extra = {}) => ({ id, method: "boil", servings: "2", ingredients, ...extra });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test("Пищевые волокна относятся к чистому весу и сохраняются в расчётной закладке", () => {
  const dish = recipe("lentils", [ingredient("Чечевица красная (сухая)", 100, "г", { waste: 20 }), ingredient("Вода", 200, "мл")]);
  const { rows, total } = calcRecipe({ ...dish, yieldGrams: 250 });
  near(rows[0].fiber, 10.8);
  near(rows[0].cooked.fiber, 10.8);
  near(total.fiber, 10.8);
  near(total.per100g.fiber, 4.32);
  near(total.perServing.fiber, 5.4);
  assert.equal(total.fiberComplete, true);
  near(calcRecipe({ ...dish, servings: "1,5" }).total.perServing.fiber, 7.2);
});

test("Нулевые волокна по вкусу не блокируют отдельный расчёт; неизвестные не становятся нулём", () => {
  const measured = [ingredient("Яблоко", 100)];
  const withOil = calcRecipe(recipe("oil", [...measured, ingredient("Растительное масло", 0, "по вкусу")])).total;
  assert.equal(withOil.complete, false);
  assert.equal(withOil.fiberComplete, true);
  near(withOil.fiber, 2.4);
  const partial = calcRecipe(recipe("partial", [...measured, ingredient("Перец чёрный молотый", 0, "по вкусу")])).total;
  assert.equal(partial.fiber, null);
  near(partial.fiberKnown, 2.4);
  assert.deepEqual([...partial.fiberMissing], ["Перец чёрный молотый"]);
  const infusion = calcRecipe(recipe("infusion", measured, { nutritionReview: { status: "needs-review" } })).total;
  assert.equal(infusion.fiber, null);
  assert.equal(infusion.fiberKnown, null);
});

test("Меню масштабирует дробные порции и явно хранит неполный итог", () => {
  const apple = recipe("apple", [ingredient("Яблоко", 100)]);
  const lentils = recipe("lentils", [ingredient("Чечевица красная (сухая)", 100)]);
  const infusion = recipe("infusion", [ingredient("Яблоко", 100)], { nutritionReview: { status: "needs-review" } });
  context.setRecipes([apple, lentils, infusion]);
  const plan = [{ recipeId: "apple", servings: 1.5 }, { recipeId: "lentils", servings: 0.5 }];
  near(calcMenu(plan).day.fiber, 4.5);
  const incomplete = calcMenu([...plan, { recipeId: "infusion", servings: 1 }]).day;
  assert.equal(incomplete.fiber, null);
  assert.equal(incomplete.fiberComplete, false);
  near(incomplete.fiberKnown, 4.5);
  context.setRecipes(DEFAULT_RECIPES);
});

test("Опубликованное значение исходного блюда не переносится на изменённый рецепт", () => {
  const pear = DEFAULT_RECIPES.find(r => r.id === "child-baked-pear-apple-oats-vkusvill-v1");
  const result = calcRecipe(pear).total;
  assert.equal(result.fiberComplete, true);
  near(result.per100g.fiber, 6);
  near(result.perServing.fiber, 6 * result.yieldGrams / 200);
  const changed = structuredClone(pear);
  changed.ingredients.find(i => i.product === "Сироп топинамбура").amount = 1;
  assert.equal(calcRecipe(changed).total.fiber, null);
  const custom = { ...BUILTIN_PRODUCTS.find(p => p.name === "Груша"), fiber: null };
  context.setCustomProducts([custom]);
  assert.equal(calcRecipe(pear).total.fiber, null);
  context.setCustomProducts([]);
});

test("Справочник сохраняет источник каждого значения, старые личные продукты остаются совместимы", () => {
  assert.ok(BUILTIN_PRODUCTS.every(p => p.fiberSource && (p.fiber === null || Number.isFinite(p.fiber))));
  assert.deepEqual(BUILTIN_PRODUCTS.filter(p => p.fiber === null).map(p => p.name).join(", "), "Сироп топинамбура");
  const custom = { name: "Свой продукт", kcal: 100, protein: 1, fat: 2, carbs: 10 };
  assert.equal(isValidProduct(custom), true);
  assert.equal(isValidProduct({ ...custom, fiber: 0, fiberSource: "Этикетка" }), true);
  assert.equal(isValidProduct({ ...custom, fiber: null }), true);
  assert.equal(isValidProduct({ ...custom, fiber: -1 }), false);
  assert.equal(isValidProduct({ ...custom, fiber: 101 }), false);
  context.setCustomProducts([custom]);
  assert.equal(calcRecipe(recipe("custom", [ingredient(custom.name, 100)])).total.fiber, null);
  context.setCustomProducts([{ ...custom, fiber: 2, fiberSource: "Этикетка" }]);
  near(calcRecipe(recipe("custom", [ingredient(custom.name, 100)])).total.fiber, 2);
  context.setCustomProducts([]);
});
