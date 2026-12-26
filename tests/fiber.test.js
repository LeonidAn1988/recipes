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
  this.api = { calcRecipe, calcMenu, isValidProduct, findProduct, BUILTIN_PRODUCTS, DEFAULT_RECIPES };
  this.setRecipes = value => { recipes = value; };
  this.setCustomProducts = value => { customProducts = value; PRODUCTS = buildProducts(); };
`, context);
const { calcRecipe, calcMenu, isValidProduct, findProduct, BUILTIN_PRODUCTS, DEFAULT_RECIPES } = context.api;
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
  assert.equal(withOil.per100g.fiber, null);
  const withIce = calcRecipe(recipe("water", [...measured, ingredient("Вода", 2, "кубик")])).total;
  near(withIce.fiber, 2.4);
  assert.equal(withIce.per100g.fiber, null);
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

test("Однозначные бытовые названия сопоставляются с продуктом, личное имя имеет приоритет", () => {
  for (const [name, canonical] of [["Яблоки", "Яблоко"], ["Геркулес", "Овсяные хлопья"], ["Мука", "Мука пшеничная в/с"],
    ["Рыба (ка амбала)", "Камбала"], ["  МОРКОВЬ ", "Морковь"]]) {
    assert.equal(findProduct(name)?.name, canonical);
    near(calcRecipe(recipe("alias", [ingredient(name, 100)])).total.fiber,
      calcRecipe(recipe("canonical", [ingredient(canonical, 100)])).total.fiber);
  }
  assert.equal(findProduct("Непонятная рыба"), undefined);
  context.setCustomProducts([{ name: "Геркулес", kcal: 200, protein: 10, fat: 5, carbs: 20, fiber: 5 }]);
  assert.equal(findProduct("Геркулес").custom, true);
  near(calcRecipe(recipe("custom alias", [ingredient("Геркулес", 100)])).total.fiber, 5);
  context.setCustomProducts([]);
});

test("Неполный дневной расчёт учитывает только известные продукты, а процеживаемый настой хранит состав закладки отдельно", () => {
  const fruit = recipe("fruit", [ingredient("Яблоко", 100)]);
  const partial = recipe("partial", [ingredient("Яблоко", 100), ingredient("Неизвестный продукт", 100)]);
  const infusion = recipe("infusion", [ingredient("Яблоко", 100), ingredient("Вода", 200)], { nutritionReview: { status: "needs-review" } });
  const raw = calcRecipe(infusion).total;
  assert.equal(raw.fiber, null);
  near(raw.raw.fiber, 2.4);
  context.setRecipes([fruit, partial, infusion]);
  const day = calcMenu([{ recipeId: fruit.id, servings: 1 }, { recipeId: partial.id, servings: 1 }, { recipeId: infusion.id, servings: 1 }]).day;
  assert.equal(day.complete, false);
  near(day.knownNutrition.kcal, calcRecipe(fruit).total.perServing.kcal + calcRecipe(partial).total.perServing.kcal);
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

test("Опубликованные волокна на порцию сохраняются при неполном справочнике", () => {
  const dish = recipe("published-serving", [ingredient("Яблоко", 100), ingredient("Продукт без массы", 1, "чашка")], {
    steps: [{ text: "Приготовить" }],
    fiberReference: { perServing: 3, servings: 2, source: "https://example.test/recipe" }
  });
  DEFAULT_RECIPES.push(dish);
  try {
    const result = calcRecipe(dish).total;
    assert.equal(result.complete, false);
    near(result.fiber, 6);
    near(result.perServing.fiber, 3);
    assert.equal(result.per100g.fiber, null);
    near(calcRecipe({ ...dish, yieldGrams: 250 }).total.per100g.fiber, 2.4);
    near(calcRecipe({ ...dish, servings: "4" }).total.perServing.fiber, 1.5);
    context.setRecipes([dish]);
    near(calcMenu([{ recipeId: dish.id, servings: 1.5 }]).day.fiber, 4.5);
    assert.equal(calcRecipe({ ...dish, steps: [{ text: "Изменено" }] }).total.fiber, null);
  } finally {
    DEFAULT_RECIPES.pop();
    context.setRecipes(DEFAULT_RECIPES);
  }
});

test("Справочник сохраняет источник каждого значения, старые личные продукты остаются совместимы", () => {
  assert.ok(BUILTIN_PRODUCTS.every(p => p.fiberSource && (p.fiber === null || Number.isFinite(p.fiber))));
  assert.deepEqual([...BUILTIN_PRODUCTS.filter(p => p.fiber === null).map(p => p.name)].sort(),
    ["Сироп топинамбура"]);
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
