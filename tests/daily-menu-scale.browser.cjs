// Изолированная локальная книга, без доступа к семейному облаку.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require(process.env.RECIPES_PLAYWRIGHT || "playwright");
const engine = process.env.RECIPES_BROWSER || "chromium";
const project = path.resolve(__dirname, "..");
const origin = "http://127.0.0.1:8899";
const recipeId = "child-cod-yogurt-meatballs-gastronom-v1";

async function check(browser, width) {
  const phone = width <= 760;
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, serviceWorkers: "block"
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || "index.html";
    if (url.origin !== origin || !/^(?:index\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.(?:jpg|jpeg|png|webp))$/.test(file)) return route.abort();
    const local = path.join(project, file);
    return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
  });
  try {
    await page.goto(origin);
    await page.locator(".recipe-item").first().waitFor({ state: "attached" });
    await page.evaluate(id => {
      selectedId = id;
      render();
      openMobileDetail();
      el("yieldDetails").open = true;
    }, recipeId);
    const count = async () => page.evaluate(id => loadMenu().find(item => item.recipeId === id)?.servings || 0, recipeId);
    const checkTotals = async expected => {
      const result = await page.evaluate(({ id, portions }) => {
        const recipe = recipes.find(r => r.id === id);
        const base = calcRecipe(recipe).total;
        const { day, shopping } = calcMenu();
        const same = (left, right) => Math.abs(left - right) < 1e-8 * Math.max(1, right);
        return {
          nutrients: ["kcal", "protein", "fat", "carbs", "fiber"].every(key =>
            same(day[key], base.perServing[key] * portions)),
          cod: shopping.find(entry => entry.name === "Треска").netGrams
        };
      }, { id: recipeId, portions: expected });
      assert.equal(result.nutrients, true, "КБЖУ и клетчатка соответствуют порциям меню");
      assert.ok(Math.abs(result.cod - 800 / 6 * expected) < 1e-8, "Вес трески соответствует порциям");
    };
    const actions = async () => {
      if (phone) await page.locator("#moreActionsBtn").click();
    };

    await page.locator("#yieldBase").selectOption("0");
    await page.locator("#yieldUnit").selectOption("1");
    await page.locator("#yieldAmount").fill("400");
    assert.equal(await page.locator("#yieldToMenuBtn").getAttribute("data-servings"), "3");
    const cards = page.locator("#yieldNutritionSummary .nutrition-card");
    assert.equal(await cards.count(), 3);
    const expectedCards = await page.evaluate(id => {
      const recipe = recipes.find(item => item.id === id);
      const total = calcRecipe(scaleRecipe(recipe, 0.5)).total;
      return [total, total.perServing, total.per100g].map(item =>
        [`${Math.round(item.kcal)} ккал`, `${fiberText(item.fiber)} г`]);
    }, recipeId);
    for (let index = 0; index < expectedCards.length; index++) {
      assert.equal(await cards.nth(index).locator(".nutrition-kcal").textContent(), expectedCards[index][0]);
      assert.equal(await cards.nth(index).locator(".nutrition-fiber b").textContent(), expectedCards[index][1]);
    }
    assert.equal(await page.locator("#yieldTable tr").filter({ hasText: "Оливковое масло" }).locator("td").nth(1).textContent(), "17,5 мл");
    await actions();
    assert.match(await page.locator("#addToMenuBtn").textContent(), /3 порции/);
    await page.locator("#addToMenuBtn").click();
    assert.equal(await count(), 3);
    await checkTotals(3);

    // У уже добавленного блюда «Добавить ещё» использует новое количество.
    await page.locator("#yieldAmount").fill("200");
    await actions();
    await page.locator("#addMoreToMenuBtn").click();
    assert.equal(await count(), 4.5);
    await checkTotals(4.5);

    // Нижняя кнопка калькулятора и главные действия должны совпадать.
    await page.locator("#yieldAmount").fill("100");
    await page.locator("#yieldToMenuBtn").click();
    assert.equal(await count(), 5.25);
    await checkTotals(5.25);

    await actions();
    await page.locator("#addToMenuBtn").click();
    const portions = page.locator(".servings-input");
    assert.equal(await portions.inputValue(), "5.25");
    await portions.fill("1.5");
    await portions.blur();
    assert.equal(await count(), 1.5);
    await checkTotals(1.5);
    const amounts = await page.locator("#menuItemsBody td").allTextContents();
    assert.equal(amounts.slice(2, 7).some(value => value.trim() === "—"), false);
    assert.equal(await page.locator("#menuItemsFoot td").nth(2).textContent(),
      await page.locator("#menuItemsBody td").nth(2).textContent());

    // После изменения порций строка дневного меню должна открывать эту
    // закладку, даже если в карточке раньше считали по другому количеству.
    await page.locator(`[data-menu-recipe-id="${recipeId}"]`).click();
    assert.equal(await page.locator("#yieldBase").inputValue(), "servings");
    assert.equal(await page.locator("#yieldAmount").inputValue(), "1.5");
    assert.equal(await page.locator("#yieldToMenuBtn").getAttribute("data-servings"), "1.5");
    await page.locator("#yieldCookBtn").click();
    await page.locator("#cookMode").waitFor();
    assert.equal(await page.evaluate(() => cook.recipe.ingredients.find(i => i.product === "Треска").amount), 200);
    assert.deepEqual(errors, []);
    console.log("OK", engine, width, "400 г трески, добавление, дробные порции, дневные итоги и запуск готовки из меню");
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await playwright[engine].launch();
  try {
    for (const width of [390, 1280]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
