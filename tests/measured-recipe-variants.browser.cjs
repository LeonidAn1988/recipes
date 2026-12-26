// Проверка измеряемых вариантов и сохранения готовки в изолированной книге.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const engine = process.env.RECIPES_BROWSER || 'chromium';
const project = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:8899';
const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
const cases = [
  {
    originalId: 'seed-32', variantId: 'seed-32-measured-v1',
    edits: [['Куриное бедро во фритюре в панировке (без кожи)', 700], ['Растительное масло', 65]],
    plannedServings: 3, actualServings: 4, actualYield: 1400,
    originalWarning: /пропорций сырой панировки/i
  },
  {
    originalId: 'child-baked-pear-apple-oats-vkusvill-v1', variantId: 'child-baked-pear-apple-oats-maple-v1',
    edits: [['Овсяные хлопья', 20], ['Кленовый сироп', 15]],
    plannedServings: 1, actualServings: 2, actualYield: 330,
    originalWarning: /сиропа топинамбура.*пищевых волокон/i
  }
];

const near = (left, right, label) => assert.ok(Number.isFinite(left) && Number.isFinite(right) &&
  Math.abs(left - right) <= 1e-8 * Math.max(1, Math.abs(right)), `${label}: ${left} != ${right}`);

async function openLocalPage(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width <= 760,
    hasTouch: width <= 760, serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'ru-RU' });
  const errors = [], dialogs = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin !== origin || !/^(?:index\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.(?:jpg|jpeg|png|webp))$/.test(file)) return route.abort();
    const local = path.join(project, file);
    return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
  });
  await page.goto(origin);
  await page.locator('.recipe-item').first().waitFor({ state: 'attached' });
  return { page, errors, dialogs };
}

async function displayedNutrition(table) {
  const rows = await table.locator('tbody tr').evaluateAll(items => items.map(row =>
    [...row.cells].slice(1).map(cell => cell.textContent)));
  return [0, 1, 2].map(index => rows.map(row => row[index]));
}

async function check(browser, width, scenario) {
  const { page, errors, dialogs } = await openLocalPage(browser, width);
  const get = selector => page.locator(selector);
  const { originalId, variantId, edits, plannedServings, actualServings, actualYield, originalWarning } = scenario;
  const ids = { originalId, variantId };
  try {
    const original = await page.evaluate(id => {
      const recipe = recipes.find(item => item.id === id);
      if (!recipe) throw Error(`Нет исходной карточки ${id}`);
      selectedId = id;
      render();
      openMobileDetail();
      return structuredClone(recipe);
    }, originalId);
    assert.equal(await get('#detailTitle').textContent(), original.title);
    assert.match(await get('#recipeNotice').textContent(), originalWarning);
    const link = get('#recipeCalculationVariant');
    assert.match(await link.textContent(), /^Открыть вариант с /);
    await link.click();
    assert.equal(await page.evaluate(() => selectedId), variantId);
    const variant = await page.evaluate(id => structuredClone(recipes.find(item => item.id === id)), variantId);
    assert.equal(await get('#detailTitle').textContent(), variant.title);
    assert.equal(await link.textContent(), 'Открыть исходный рецепт');
    await link.click();
    assert.equal(await page.evaluate(() => selectedId), originalId);
    assert.equal(await get('#detailTitle').textContent(), original.title);
    await link.click();
    assert.equal(await page.evaluate(() => selectedId), variantId);
    if (process.env.RECIPES_VARIANT_SCREENSHOTS && engine === 'chromium') {
      await link.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(process.env.RECIPES_VARIANT_SCREENSHOTS, `${variantId}-${width}.png`) });
    }

    const expected = await page.evaluate(({ variantId, plannedServings, actualServings, actualYield, edits }) => {
      const recipe = recipes.find(item => item.id === variantId);
      const planned = scaleRecipe(recipe, plannedServings / parseServings(recipe.servings));
      const changed = { ...planned, yieldGrams: null, ingredients: planned.ingredients.map(ingredient => {
        const edit = edits.find(([product]) => product === ingredient.product);
        return edit ? { ...ingredient, amount: edit[1] } : ingredient;
      }) };
      const display = total => [total, total.perServing, total.per100g].map(values =>
        ['kcal', 'protein', 'fat', 'carbs', 'fiber'].map(key => key === 'kcal' ? String(Math.round(values[key])) :
          key === 'fiber' ? fiberText(values[key]) : fmt(values[key])));
      const initial = calcRecipe(planned).total;
      const live = calcRecipe(changed).total;
      const final = calcRecipe({ ...changed, servings: actualServings, yieldGrams: actualYield }).total;
      if (!saveMenuItems([{ recipeId: variantId, servings: plannedServings }])) throw Error('Не удалось создать меню.');
      setView('menu');
      return { initial: display(initial), live: display(live), final: display(final), total: final,
        complete: [initial, live, final].every(total => total.complete && total.fiberComplete) };
    }, scenario);
    assert.equal(expected.complete, true);
    await get(`[data-menu-recipe-id="${variantId}"]`).click();
    await get('#cookBtn').click();
    await get('[data-tab=ings]').click();
    await get('.cook-nutrition-live > summary').click();
    const liveTable = get('.cook-nutrition-live table');
    assert.deepEqual(await displayedNutrition(liveTable), expected.initial);
    for (const [product, amount] of edits) {
      await page.getByRole('button', { name: `Изменить ${product}`, exact: true }).click();
      await get('#cookIngredientAmount').fill(String(amount));
      await get('#cookIngredientEditor button[type=submit]').click();
      await get('#cookIngredientEditor').waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => {
        const total = cookNutritionData(cook.recipe, cook.state.session);
        return total.complete && total.fiberComplete;
      }), true);
    }
    assert.deepEqual(await displayedNutrition(liveTable), expected.live);
    assert.notEqual(expected.live[0][0], expected.initial[0][0]);
    assert.match(await get('.cook-nutrition-live > summary').textContent(), /волокна/);
    assert.equal(await liveTable.getByText('—', { exact: true }).count(), 0);

    await get('[data-tab=steps]').click();
    const remaining = await page.evaluate(() => cook.recipe.steps.length - cook.step);
    for (let step = 0; step < remaining; step++) await get('[data-cook=next]').click();
    await get('#cookActualServings').fill(String(actualServings));
    await get('#cookActualYield').fill(String(actualYield));
    assert.deepEqual(await displayedNutrition(get('#cookActualNutrition table')), expected.final);
    await page.getByLabel(/Меню на день/).check();
    await get('#cookNote').fill('Личная заметка о готовке');
    await get('[data-cook=save-result]').click();
    await get('#cookMode').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !reconcileTimer && !ignorePops && historyDepth === overlayDepth);

    const result = () => page.evaluate(({ originalId, variantId }) => {
      const diary = cookLog(variantId)[0];
      const row = loadMenu().find(item => item.recipeId === variantId);
      return { diary, row, day: calcMenu(loadMenu()).day, originalDiary: cookLog(originalId),
        original: recipes.find(item => item.id === originalId), variant: recipes.find(item => item.id === variantId) };
    }, ids);
    const verify = saved => {
      assert.equal(saved.diary.note, 'Личная заметка о готовке');
      const actual = saved.diary.actualNutrition;
      assert.equal(actual.servings, actualServings);
      assert.equal(actual.yieldGrams, actualYield);
      assert.equal(actual.nutrition.complete, true);
      assert.equal(actual.nutrition.fiberComplete, true);
      assert.deepEqual(saved.row.actual, actual);
      assert.equal(saved.row.servings, plannedServings);
      assert.deepEqual(saved.originalDiary, []);
      assert.deepEqual(saved.original, original);
      assert.deepEqual(saved.variant, variant);
      for (const [product, amount] of edits) {
        assert.equal(saved.diary.ingredients.find(item => item.product === product).amount, amount);
      }
      for (const key of metrics) {
        near(actual.total[key], expected.total[key], `Дневник, вся закладка ${key}`);
        near(actual.total.per100g[key], expected.total.per100g[key], `Дневник, на 100 г ${key}`);
        near(actual.nutrition[key], expected.total.perServing[key], `Дневник, на порцию ${key}`);
        near(saved.day[key], expected.total.perServing[key] * plannedServings, `Меню дня ${key}`);
      }
    };
    const saved = await result();
    verify(saved);
    await page.evaluate(() => setView('menu'));
    await get('#menuItemsBody').getByText(/По фактической готовке/).waitFor();
    await page.reload();
    await page.waitForFunction(id => typeof recipes !== 'undefined' && recipes.some(recipe => recipe.id === id), variantId);
    verify(await result());
    assert.deepEqual(errors, []);
    assert.deepEqual(dialogs, []);
    console.log('OK', engine, width, variantId, 'переходы, фактическое КБЖУ и клетчатка, дневник, меню и повторная загрузка');
  } finally { await page.close(); }
}

(async () => {
  const browser = await playwright[engine].launch();
  try {
    for (const width of [390, 1280]) {
      for (const scenario of cases) await check(browser, width, scenario);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
