// Проверка живых подсказок в отдельной книге; реальные данные и сеть не используются.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const playwright = require(process.env.RECIPES_PLAYWRIGHT || "playwright");
const engine = process.env.RECIPES_BROWSER || "chromium";
const project = path.resolve(__dirname, "..");

async function openLocalPage(browser, options) {
  const page = await browser.newPage({ serviceWorkers: "block", ...options });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const origin = "http://127.0.0.1:8899";
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || "index.html";
    if (url.origin !== origin || !/^(?:index\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.(?:jpg|jpeg|png|webp))$/.test(file)) return route.abort();
    const local = path.join(project, file);
    return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
  });
  await page.goto(origin);
  await page.locator(".recipe-item").first().waitFor({ state: "attached" });
  return { page, errors };
}

const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function suggestionList(input, page) {
  return page.locator("#" + await input.getAttribute("aria-controls"));
}

async function checkMatches(input, list, page, query) {
  await input.fill(query);
  assert.equal(await input.getAttribute("aria-expanded"), "true");
  const options = await list.getByRole("option").allTextContents();
  assert.ok(options.length > 0 && options.length <= 10);
  assert.ok(await page.evaluate(({ options, query }) =>
    options.every(name => productMatchIndex(name, norm(query)) >= 0), { options, query }));
  return options;
}

async function clickFirst(list, page, touch) {
  const option = list.getByRole("option").first();
  const point = await option.evaluate(node => {
    const b = node.getBoundingClientRect();
    const x = b.left + b.width / 2;
    const y = b.top + 16;
    return { x, y, visible: node.contains(document.elementFromPoint(x, y)) };
  });
  assert.ok(point.visible, "Результат виден и не перекрыт другой частью формы");
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

async function checkEditor(browser, width, height, touch) {
  const { page, errors } = await openLocalPage(browser, {
    viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: "reduce", locale: "ru-RU"
  });
  try {
    // Введённое пользователем название появляется среди обычных продуктов.
    await page.evaluate(() => PRODUCTS.push({ name: "Морковь семейная", category: "Овощи" }));
    await page.locator("#addRecipeBtn").click();
    const input = page.locator(".ing-product").first();
    const list = await suggestionList(input, page);
    assert.equal(await input.getAttribute("role"), "combobox");
    assert.equal(await input.getAttribute("aria-autocomplete"), "list");
    const first = await checkMatches(input, list, page, "м");
    const second = await checkMatches(input, list, page, "мор");
    assert.notDeepEqual(first, second, "Список должен обновляться при вводе");
    assert.equal(second[0], "Морковь");
    assert.ok(second.includes("Морковь семейная"));
    const exact = await checkMatches(input, list, page, "Морковь");
    assert.ok(exact.length > 1 && exact[0] === "Морковь", "Точное название не скрывает другие подходящие варианты");
    const narrowed = await checkMatches(input, list, page, "морковь с");
    assert.ok(narrowed.includes("Морковь семейная") && narrowed.length < exact.length);
    await input.press("Backspace");
    assert.ok(await list.getByRole("option").count() > 1, "Удаление символа расширяет поиск");
    await checkMatches(input, list, page, "мор");

    if (touch) await clickFirst(list, page, true);
    else {
      await input.press("ArrowDown");
      const activeId = await input.getAttribute("aria-activedescendant");
      assert.equal(await page.locator("#" + activeId).innerText(), "Морковь");
      await input.press("Enter");
    }
    assert.equal(await input.inputValue(), "Морковь");
    assert.equal(await input.getAttribute("aria-expanded"), "false");
    assert.equal(await input.evaluate(node => node === document.activeElement), true, "Фокус остался в поле");
    await input.press("Tab");
    const amount = page.locator(".ing-amount").first();
    assert.equal(await amount.evaluate(node => node === document.activeElement), true);
    await amount.fill("125");
    await input.fill("Геркулес");
    assert.equal(await list.getByRole("option").first().innerText(), "Овсяные хлопья", "Точное бытовое название предлагает справочную запись");
    await input.press("ArrowDown");
    await input.press("Enter");
    assert.equal(await input.inputValue(), "Овсяные хлопья");
    await checkMatches(input, list, page, "яйц");
    await input.press("Escape");
    assert.equal(await page.locator("#recipeModal").isVisible(), true);
    assert.equal(await input.getAttribute("aria-expanded"), "false");
    await input.fill("Авторская смесь тестовая");
    assert.equal(await input.getAttribute("aria-expanded"), "false");
    await amount.focus();
    assert.equal(await input.inputValue(), "Авторская смесь тестовая");
    assert.equal(await amount.inputValue(), "125");

    await page.locator("#addIngredientBtn").click();
    const next = page.locator(".ing-product").nth(1);
    const nextList = await suggestionList(next, page);
    await checkMatches(next, nextList, page, "твор");
    assert.equal(await list.isVisible(), false);
    assert.equal(await input.inputValue(), "Авторская смесь тестовая");

    if (process.env.RECIPES_SUGGESTION_SHOTS) {
      await page.screenshot({ path: `${process.env.RECIPES_SUGGESTION_SHOTS}/suggestions-${engine}-${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log("OK", engine, width, height, "подсказки, ввод, выбор, Tab, новый продукт");
  } finally { await page.close(); }
}

async function checkCompact(browser) {
  const { page, errors } = await openLocalPage(browser, {
    viewport: { width: 795, height: 390 }, hasTouch: true, isMobile: true, reducedMotion: "reduce"
  });
  try {
    await page.locator("#addRecipeBtn").click();
    const input = page.locator(".ing-product").first();
    await input.tap();
    await page.setViewportSize({ width: 795, height: 108 });
    await settle(page);
    const list = await suggestionList(input, page);
    await checkMatches(input, list, page, "мор");
    await settle(page);
    await clickFirst(list, page, true);
    assert.equal(await input.inputValue(), "Морковь");
    assert.deepEqual(errors, []);
    console.log("OK", engine, "795×108, подсказка и выбор над клавиатурой");
  } finally { await page.close(); }
}

async function checkCooking(browser) {
  const { page, errors } = await openLocalPage(browser, { viewport: { width: 376, height: 739 }, hasTouch: true, isMobile: true });
  try {
    await page.locator(".recipe-item").first().click();
    await page.locator("#cookBtn").click();
    await page.locator('[data-tab="ings"]').click();
    await page.locator('[data-cook="add"]').click();
    const input = page.locator("#cookIngredientProduct");
    const list = await suggestionList(input, page);
    await checkMatches(input, list, page, "мор");
    await clickFirst(list, page, true);
    assert.equal(await input.inputValue(), "Морковь");
    await page.locator("#cookIngredientAmount").fill("50");
    await page.locator("#cookIngredientEditor button[type=submit]").click();
    await page.locator("#cookIngredientEditor").waitFor({ state: "detached" });
    assert.ok(await page.evaluate(() => cook.recipe.ingredients.some(i => i.product === "Морковь" && i.amount === 50)));
    assert.deepEqual(errors, []);
    console.log("OK", engine, "живые подсказки во время готовки");
  } finally { await page.close(); }
}

(async () => {
  const browser = await playwright[engine].launch();
  try {
    await checkEditor(browser, 1280, 800, false);
    await checkEditor(browser, 376, 739, true);
    await checkCompact(browser);
    await checkCooking(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
