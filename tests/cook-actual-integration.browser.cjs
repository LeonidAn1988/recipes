// Изолированная локальная книга: семейное облако и внешняя сеть недоступны.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const engine = process.env.RECIPES_BROWSER || 'chromium';
const root = path.join(__dirname, '..');
const origin = 'http://127.0.0.1:8899';
const recipeId = 'child-cod-yogurt-meatballs-gastronom-v1';
const privateNote = 'LOCAL-ONLY-COOK-TEST';
const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
const near = (left, right, label) => assert.ok(Number.isFinite(left) && Number.isFinite(right) &&
  Math.abs(left - right) <= 1e-8 * Math.max(1, Math.abs(right)), `${label}: ${left} != ${right}`);

async function check(browser, width) {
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
    const local = path.join(root, file);
    return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
  });
  const get = selector => page.locator(selector);
  const edit = async (product, amount) => {
    await page.getByRole('button', { name: `Изменить ${product}`, exact: true }).click();
    await get('#cookIngredientAmount').fill(String(amount));
    await get('#cookIngredientEditor button[type=submit]').click();
    await get('#cookIngredientEditor').waitFor({ state: 'detached' });
  };
  try {
    await page.goto(origin);
    await get('.recipe-item').first().waitFor({ state: 'attached' });
    const expected = await page.evaluate(id => {
      const recipe = recipes.find(item => item.id === id);
      if (!saveMenuItems([{ recipeId: id, servings: 3 }])) throw Error('Не удалось создать тестовое меню дня.');
      const date = localMenuDate();
      const input = { startDate: date, participants: [{ id: 'm', name: 'Участник', portions: 1.5, meals: ['lunch'] }],
        meals: ['lunch'], seed: 42, preferences: { batchCooking: true, batchDays: 1, batchMeals: ['lunch'] } };
      let plan = weeklyPlanner.generate(input, []);
      plan = weeklyPlanner.addEntry(plan, plan.slots[0].id, id, { m: 1.5 }, input, [recipe]);
      plan = weeklyPlanner.addEntry(plan, plan.slots[1].id, id, { m: 1.5 }, input, [recipe]);
      if (plan.batches.length !== 1 || plan.batches[0].servings !== 3) throw Error('Нужна одна общая партия на два дня.');
      const saved = weeklyStore.savePlan({ ...plan, status: 'approved' });
      if (!saved.ok) throw Error(saved.error);
      const original = structuredClone(recipe);
      const scaled = scaleRecipe(original, 0.5);
      const display = total => [total, total.perServing, total.per100g].map(values =>
        ['kcal', 'protein', 'fat', 'carbs', 'fiber'].map(key => key === 'kcal' ? String(Math.round(values[key])) :
          key === 'fiber' ? fiberText(values[key]) : fmt(values[key])));
      const before = calcRecipe(scaled).total;
      const changed = { ...scaled, yieldGrams: null, ingredients: scaled.ingredients.map(item =>
        item.product === 'Масло сливочное' ? { ...item, amount: 20 } : item.product === 'Петрушка' ? { ...item, amount: 15 } : item) };
      const live = calcRecipe(changed).total;
      const final = calcRecipe({ ...changed, servings: 4, yieldGrams: 620 }).total;
      setView('menu');
      return { initial: display(before), live: display(live), final: display(final), total: final,
        original, planId: saved.plan.id, batchId: saved.plan.batches[0].id };
    }, recipeId);
    const table = () => get('.cook-nutrition-live table tbody tr');
    const columns = async rows => {
      const values = await rows.evaluateAll(items => items.map(row => [...row.cells].slice(1).map(cell => cell.textContent)));
      return [0, 1, 2].map(index => values.map(row => row[index]));
    };
    await get(`[data-menu-recipe-id="${recipeId}"]`).click();
    await get('#cookBtn').click();
    assert.deepEqual(await page.evaluate(() => cook.state.session.ingredients.map(item => item.amount)),
      [400, 7.5, 3, 40, 1.25, 7.5, 150, 17.5, 0]);
    await get('[data-tab=ings]').click();
    await get('.cook-nutrition-live > summary').click();
    assert.deepEqual(await columns(table()), expected.initial);
    await edit('Масло сливочное', 20);
    const butter = await columns(table());
    assert.notEqual(butter[0][0], expected.initial[0][0], 'Калорийность сразу изменилась после правки масла');
    assert.notEqual(butter[0][2], expected.initial[0][2], 'Жиры сразу изменились после правки масла');
    await edit('Петрушка', 15);
    assert.deepEqual(await columns(table()), expected.live);
    assert.notEqual(expected.live[0][4], expected.initial[0][4], 'Изменилась клетчатка');
    await get('[data-tab=steps]').click();
    const remaining = await page.evaluate(() => cook.recipe.steps.length - cook.step);
    for (let step = 0; step < remaining; step++) await get('[data-cook=next]').click();
    await get('#cookActualServings').fill('4');
    await get('#cookActualYield').fill('620');
    assert.deepEqual(await columns(get('#cookActualNutrition table tbody tr')), expected.final);
    await page.getByLabel(/Меню на день/).check();
    await page.getByLabel(/Неделя .*порц\. по плану/).check();
    await get('#cookNote').fill(privateNote);
    await get('[data-cook=save-result]').click();
    await get('#cookMode').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !reconcileTimer && !ignorePops && historyDepth === overlayDepth);

    const result = () => page.evaluate(({ id, planId, batchId }) => {
      const diary = cookLog(id)[0];
      const daily = calcMenu(loadMenu());
      const row = loadMenu().find(item => item.recipeId === id);
      const plan = weeklyStore.getState().plans.find(item => item.id === planId);
      const batch = plan.batches.find(item => item.id === batchId);
      const summary = weeklyPlanner.summarize(plan);
      return { diary, row, daily: daily.day, batch, first: summary.days[0].peopleById.m.totals,
        second: summary.days[1].peopleById.m.totals, week: summary.participants.m.weekly,
        original: recipes.find(item => item.id === id),
        shared: { book: buildExport(recipes), weekly: weeklyStore.exportData() } };
    }, { id: recipeId, planId: expected.planId, batchId: expected.batchId });
    const verify = saved => {
      assert.equal(saved.diary.note, privateNote);
      assert.equal(saved.diary.actualNutrition.nutrition.complete, true);
      assert.equal(saved.diary.actualNutrition.nutrition.fiberComplete, true);
      assert.equal(saved.diary.actualNutrition.servings, 4);
      assert.equal(saved.diary.actualNutrition.yieldGrams, 620);
      assert.equal(saved.row.servings, 3);
      assert.equal(saved.batch.servings, 3);
      assert.equal(saved.batch.actualServings, 4);
      assert.equal(saved.batch.confirmedStorage, false);
      assert.equal(saved.batch.actual.cookId, saved.diary.id);
      assert.deepEqual(saved.row.actual, saved.diary.actualNutrition);
      assert.deepEqual(saved.batch.actual, saved.diary.actualNutrition);
      assert.deepEqual(saved.original, expected.original);
      assert.equal(JSON.stringify(saved.shared).includes(privateNote), false);
      assert.equal(JSON.stringify(saved.row.actual).includes(privateNote), false);
      assert.equal(JSON.stringify(saved.batch.actual).includes(privateNote), false);
      for (const key of metrics) {
        near(saved.diary.actualNutrition.total[key], expected.total[key], `Дневник, вся закладка ${key}`);
        near(saved.diary.actualNutrition.total.per100g[key], expected.total.per100g[key], `Дневник, на 100 г ${key}`);
        near(saved.diary.actualNutrition.nutrition[key], expected.total.perServing[key], `Дневник, порция ${key}`);
        near(saved.daily[key], expected.total.perServing[key] * 3, `Меню дня ${key}`);
        near(saved.first[key], expected.total.perServing[key] * 1.5, `Первый день недели ${key}`);
        near(saved.second[key], expected.total.perServing[key] * 1.5, `Второй день недели ${key}`);
        near(saved.week[key], expected.total.perServing[key] * 3, `Неделя ${key}`);
      }
    };
    const saved = await result();
    verify(saved);
    await page.evaluate(() => setView('menu'));
    await get('#menuItemsBody').getByText(/По фактической готовке/).waitFor();
    await page.reload();
    await page.waitForFunction(id => typeof recipes !== 'undefined' && recipes.some(recipe => recipe.id === id), recipeId);
    const restored = await result();
    verify(restored);
    assert.deepEqual(restored.diary.actualNutrition, saved.diary.actualNutrition);
    assert.deepEqual(errors, []);
    assert.deepEqual(dialogs, []);
    console.log('OK', engine, width, 'изменение продуктов, дневник, день, 2 дня недели и повторная загрузка',
      JSON.stringify(Object.fromEntries(metrics.map(key => [key, expected.total[key]]))));
  } finally { await page.close(); }
}

(async () => {
  const browser = await playwright[engine].launch();
  try { for (const width of [390, 1280]) await check(browser, width); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
