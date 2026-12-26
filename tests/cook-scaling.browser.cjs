// Проверка пересчёта готовки на изолированной копии книги; сеть заблокирована.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const engine = process.env.RECIPES_BROWSER || 'chromium';
const project = path.resolve(__dirname, '..');
const codId = 'child-cod-yogurt-meatballs-gastronom-v1';

async function openLocalPage(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 1000,
    isMobile: width < 1000, locale: 'ru-RU', reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const origin = 'http://127.0.0.1:8899';
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin !== origin || !/^(?:index\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.(?:jpg|jpeg|png|webp))$/.test(file)) return route.abort();
    const local = path.join(project, file);
    return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
  });
  await page.goto(origin);
  await page.locator('.recipe-item').first().waitFor({ state: 'attached' });
  return { page, errors };
}

async function selectRecipe(page, id) {
  await page.evaluate(id => { selectedId = id; render(); openMobileDetail(); }, id);
  if (!await page.locator('#yieldDetails').evaluate(node => node.open)) {
    await page.locator('#yieldDetails > summary').click();
  }
}

async function setCod(page, grams) {
  if (!await page.locator('#yieldDetails').evaluate(node => node.open)) {
    await page.locator('#yieldDetails > summary').click();
  }
  await page.selectOption('#yieldBase', '0');
  await page.selectOption('#yieldUnit', '1');
  await page.check('[name=yieldState][value=net]');
  await page.fill('#yieldAmount', String(grams));
  assert.equal(await page.evaluate(() => activeYieldFactor(yieldRecipe())), grams / 800);
}

const act = (page, name) => page.locator(`[data-cook="${name}"]`).first().click();
const tab = (page, name) => page.locator(`[data-tab="${name}"]`).click();
const amount = (page, product) => page.locator('.cook-ings li').filter({
  has: page.locator(`[data-ing="${product}"]`)
}).locator('.cook-ing-amount').innerText();

async function closeDone(page) {
  await page.locator('#cookMode').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !reconcileTimer && !ignorePops && historyDepth === overlayDepth);
}

async function finish(page) {
  const remaining = await page.evaluate(() => cook.recipe.steps.length - cook.step);
  for (let i = 0; i < remaining; i++) await act(page, 'next');
  await page.locator('[data-cook="save-result"]').click();
  await closeDone(page);
}

async function codScenario(browser, width, height) {
  const { page, errors } = await openLocalPage(browser, width, height);
  try {
    await selectRecipe(page, codId);
    await setCod(page, 400);
    // Именно основной «Готовить» (как при реальном приготовлении), а не прямая команда JS.
    await page.locator('#cookBtn').click();
    assert.deepEqual(await page.evaluate(() => cook.recipe.ingredients.map(i => i.amount)),
      [400, 7.5, 3, 40, 1.25, 7.5, 150, 17.5, 0]);
    assert.equal(await page.evaluate(() => parseServings(cook.recipe.servings)), 3);
    assert.match(await amount(page, 'Йогурт натуральный'), /150\s*мл/);
    await act(page, 'next');
    assert.match(await amount(page, 'Треска'), /400\s*г/);
    assert.match(await amount(page, 'Цедра лимона'), /3\s*г/);
    await tab(page, 'list');
    await page.locator('.cook-plan-products > summary').click();
    assert.match(await amount(page, 'Треска'), /400\s*г/);
    await tab(page, 'ings');
    assert.match(await amount(page, 'Масло сливочное'), /40\s*г/);
    assert.equal(await page.locator('[data-cook=publish]').count(), 0, 'масштаб не считается правкой основной карточки');
    await tab(page, 'steps');
    await act(page, 'close');
    await closeDone(page);

    // Новый ввод в калькуляторе не затирает уже начатую готовку.
    await setCod(page, 600);
    await page.locator('#yieldCookBtn').click();
    assert.equal(await page.evaluate(() => cook.recipe.ingredients[0].amount), 400);
    assert.equal(await page.evaluate(() => cook.step), 1);
    assert.match(await page.locator('.cook-batch-hint').innerText(), /сохранённая готовка/);
    await finish(page);
    assert.deepEqual(await page.evaluate(id => {
      const entry = cookLog(id)[0];
      const book = recipes.find(r => r.id === id);
      return [entry.ingredients[0].amount, entry.plannedServings, entry.scaleFactor, entry.base[0].amount,
        book.ingredients[0].amount, book.servings];
    }, codId), [400, 3, .5, 800, 800, '6 порций']);

    // После завершения обычное «Готовить снова» использует актуальный калькулятор.
    await page.locator('#cookBtn').click();
    assert.equal(await page.evaluate(() => cook.recipe.ingredients[0].amount), 600);
    assert.equal(await page.evaluate(() => parseServings(cook.recipe.servings)), 4.5);
    await finish(page);
    const first = await page.evaluate(id => cookLog(id)[1].id, codId);
    await page.locator('.cook-log > summary').click();
    await page.locator('.cook-log .cook-entry').nth(1).locator('summary').first().click();
    await page.locator(`[data-repeat="${first}"]`).click();
    assert.equal(await page.evaluate(() => cook.recipe.ingredients[0].amount), 400,
      'явный повтор из дневника берёт состав этой готовки');
    await act(page, 'close');
    await closeDone(page);
    assert.deepEqual(errors, []);
    console.log('OK', engine, width, height, '400 г трески во всех представлениях, продолжение, новая и повторная готовка');
  } finally { await page.close(); }
}

async function allocatedScenario(browser) {
  const { page, errors } = await openLocalPage(browser, 390, 844);
  const confirms = [];
  page.on('dialog', async dialog => { confirms.push(dialog.message()); await dialog.accept(); });
  try {
    const id = 'test-scaled-cook-parts';
    await page.evaluate(id => {
      const recipe = { id, title: 'Проверка распределённых количеств', category: 'Выпечка', servings: '4 порции',
        yieldGrams: 250, method: 'bake', ingredients: [
          { product: 'Мука пшеничная', amount: 60, unit: 'г', sourceAmount: 'около 60', stepAmounts: [
            { stepId: 'dough', amount: 20 }, { stepId: 'coating', amount: 40 }] },
          { product: 'Вода', amount: 150, unit: 'мл', sourceAmount: '150' },
          { product: 'Соль', amount: 0, unit: 'по вкусу' }
        ], steps: [{ text: 'Добавить муку, воду и соль.', portionId: 'dough' },
          { text: 'Обвалять в муке.', portionId: 'coating' }] };
      const next = [...recipes, recipe];
      if (!saveRecipes(next)) throw new Error('test fixture save failed');
      recipes = next;
    }, id);
    await selectRecipe(page, id);
    await page.selectOption('#yieldBase', 'servings');
    await page.fill('#yieldAmount', '2');
    await page.locator('#yieldCookBtn').click();
    assert.match(await amount(page, 'Мука пшеничная'), /^10\s*г/);
    assert.equal(await page.evaluate(() => cook.recipe.yieldGrams), 125);
    assert.equal(await page.evaluate(() => cook.recipe.ingredients[0].amount), 30);
    assert.equal(await page.evaluate(() => cook.recipe.ingredients[0].sourceAmount), undefined);
    await act(page, 'next');
    assert.match(await amount(page, 'Мука пшеничная'), /^20\s*г/);
    await act(page, 'prev');
    await page.locator('[data-cook=edit][data-index="0"]').click();
    await page.fill('#cookIngredientAmount', '12');
    await page.locator('#cookIngredientEditor button[type=submit]').click();
    await page.locator('#cookIngredientEditor').waitFor({ state: 'detached' });
    assert.match(await amount(page, 'Мука пшеничная'), /^12\s*г/);
    await tab(page, 'ings');
    assert.match(await amount(page, 'Мука пшеничная'), /^32\s*г/);
    await act(page, 'publish');
    const result = await page.evaluate(id => {
      const book = recipes.find(r => r.id === id);
      return { servings: book.servings, flour: book.ingredients[0], water: book.ingredients[1],
        current: cook.recipe.ingredients[0].amount, history: book.ingredientVersions.length,
        old: book.ingredientVersions[0].ingredients[0].amount, yieldGrams: book.yieldGrams };
    }, id);
    assert.equal(result.servings, '4 порции');
    assert.equal(result.flour.amount, 64);
    assert.deepEqual(result.flour.stepAmounts.map(part => part.amount), [24, 40]);
    assert.equal(result.water.amount, 150);
    assert.equal(result.water.sourceAmount, '150');
    assert.equal(result.current, 32);
    assert.equal(result.history, 2);
    assert.equal(result.old, 60);
    assert.equal(result.yieldGrams, null);
    assert.match(confirms.at(-1), /пересчитаны на исходный объём/);
    await tab(page, 'steps');
    await finish(page);
    assert.deepEqual(await page.evaluate(id => {
      const entry = cookLog(id)[0];
      return [entry.ingredients[0].amount, entry.planned[0].amount, entry.base[0].amount, entry.plannedServings];
    }, id), [32, 30, 60, 2]);
    // Масштаб, план и фактические количества переживают экспорт и импорт дневника.
    const saved = await page.evaluate(id => cookLog(id)[0], id);
    await page.evaluate(() => openSettings());
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#cookBackupSave').click()]);
    const backup = fs.readFileSync(await download.path(), 'utf8');
    await download.delete();
    assert.deepEqual(JSON.parse(backup).logs.find(log => log.id === id).entries[0], saved);
    await page.evaluate(id => localStorage.removeItem(cookLogKey(id)), id);
    await page.setInputFiles('#cookBackupFile', { name: 'diary.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    await page.waitForFunction(id => cookLog(id).length === 1, id);
    assert.deepEqual(await page.evaluate(id => cookLog(id)[0], id), saved);
    assert.deepEqual(errors, []);
    console.log('OK', engine, 'масштаб и распределение по шагам, правка в готовке, нормализация при публикации');
  } finally { await page.close(); }
}

(async () => {
  const browser = await playwright[engine].launch();
  try {
    await codScenario(browser, 1280, 800);
    await codScenario(browser, 390, 844);
    await allocatedScenario(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
