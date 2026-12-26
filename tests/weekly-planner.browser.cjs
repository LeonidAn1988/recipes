// Изолированный браузер: ни обращения к настоящему облаку, ни записи в личную книгу.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const project = path.resolve(__dirname, '..');
const origin = process.env.RECIPES_TEST_ORIGIN || 'http://127.0.0.1:8899';
const localFixture = !process.env.RECIPES_TEST_ORIGIN;
const fixtureFile = process.env.RECIPES_WEEKLY_BACKUP;
const fixture = fixtureFile ? JSON.parse(fs.readFileSync(fixtureFile, 'utf8')).data : {
  'recipes.data': [{ id: 'my-weekly-fixture', title: 'Семейный рецепт', category: 'Обед', ingredients: [], steps: [] }],
  'recipes.seeded': [],
  'recipes.menu': [{ recipeId: 'my-weekly-fixture', servings: 2 }, { recipeId: 'seed-1', servings: 1.75 }],
  'recipes.products': [],
  'recipes.profiles': { members: [{ id: 'fixture-member', name: 'Проверка' }], favorites: { 'fixture-member': ['my-weekly-fixture'] }, notes: { 'fixture-member': { 'my-weekly-fixture': 'Личная заметка' } } },
  'recipes.planner': { pantry: ['Лук'], templates: [], checked: {} },
  'recipes.tinctures': { recipes: [], bottles: [] },
  'recipes.canning': { batches: [], settings: {} },
  'recipes.tombstones': {}
};

(async () => {
  const args = process.env.RECIPES_TEST_RESOLVER ? [`--host-resolver-rules=${process.env.RECIPES_TEST_RESOLVER}`] : [];
  const browser = await playwright.chromium.launch({ args });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!localFixture) return route.continue();
      const file = url.pathname.slice(1) || 'index.html';
      if (!/^(?:index\.html|transfer\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.(?:jpg|jpeg|png|webp)|manifest\.webmanifest|icons\/\w+\.png)$/.test(file)) return route.abort();
      const local = path.join(project, file);
      return fs.existsSync(local) ? route.fulfill({ path: local }) : route.abort();
    });
    await context.addInitScript(data => {
      if (location.origin === 'null' || localStorage.getItem('weekly-test-initialized')) return;
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
      localStorage.setItem('weekly-test-initialized', '1');
    }, fixture);
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.locator('#tabBar [data-tab-view="menu"]').waitFor();
    const initial = await page.evaluate(keys => ({
      ids: recipes.map(r => r.id), starter: DEFAULT_RECIPES.length, profiles: loadProfiles().members.length,
      data: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]))
    }), Object.keys(fixture));
    assert.equal(initial.starter, 200);
    assert.ok(fixture['recipes.data'].every(recipe => initial.ids.includes(recipe.id)), 'existing recipes retained');
    assert.equal(initial.profiles, fixture['recipes.profiles'].members.length);
    await page.locator('#tabBar [data-tab-view="menu"]').click();
    await page.locator('#startWeeklyMenuBtn').click();
    const root = page.locator('#weeklyPlannerRoot');
    await root.getByRole('heading', { name: 'Составить меню', exact: true }).waitFor();
    const members = root.locator('[data-family]');
    if (await members.count() && !await members.first().isChecked()) await members.first().check();
    await root.locator('[data-action="next-step"]').click();
    await root.locator(`textarea[data-path='["participants",0,"excludeProducts"]']`).fill('лук');
    await root.locator('[data-action="next-step"]').click();
    await root.getByText('Шаг 3 из 5', { exact: false }).waitFor();
    await page.reload();
    // The existing application remembers the section within this tab. The weekly mode is
    // selected explicitly, then the private questionnaire must resume at the same step.
    await page.locator('#menuModeWeek').click();
    await root.getByText('Шаг 3 из 5', { exact: false }).waitFor();
    await root.locator('[data-action="next-step"]').click();
    await root.locator('[data-action="next-step"]').click();
    await root.locator(`[data-path='["requirementsConfirmed"]']`).check();
    const started = Date.now();
    await root.locator('[data-action="generate"]').click();
    await root.locator('[data-action="review-plan"]').waitFor({ timeout: 15000 });
    const generationMs = Date.now() - started;
    const draft = await page.evaluate(() => weeklyStore.getPrivate().draft);
    assert.ok(draft && draft.slots.length && draft.batches.length, 'generated real draft');
    assert.equal(new Set(draft.slots.map(slot => slot.date)).size, 7);
    assert.ok(draft.slots.some(slot => slot.entries.length));
    assert.equal(await page.evaluate(() => weeklyStore.getState().plans.length), 0);
    const firstSlot = draft.slots.find(slot => slot.entries.length);
    const firstEntry = firstSlot.entries[0];
    const batch = draft.batches.find(candidate => candidate.id === firstEntry.batchId);
    const memberId = Object.keys(firstEntry.portions)[0];
    // Устаревший сохранённый расчёт можно явно обновить, не меняя блюда и порции.
    await page.evaluate(batchId => {
      const local = weeklyStore.getPrivate();
      const target = local.draft.batches.find(candidate => candidate.id === batchId);
      target.snapshot.nutrition.fiber = 99;
      target.snapshot.nutrition.known.fiber = 99;
      if (!weeklyStore.savePrivate({ draft: local.draft }).ok) throw Error('cannot save test stale draft');
    }, batch.id);
    await page.reload();
    await page.locator('#menuModeWeek').click();
    await root.locator('[data-action="refresh-batches"]').click();
    const refreshed = await page.evaluate(() => weeklyStore.getPrivate().draft);
    assert.deepEqual(refreshed.slots.map(slot => slot.entries.map(entry => entry.portions)), draft.slots.map(slot => slot.entries.map(entry => entry.portions)), 'refresh retains planned portions');
    assert.equal(refreshed.batches.find(candidate => candidate.id === batch.id).snapshot.nutrition.fiber, batch.snapshot.nutrition.fiber);

    const dayIndex = Math.round((Date.parse(firstSlot.date) - Date.parse(draft.startDate)) / 86400000);
    await root.locator('[data-day-picker]').selectOption(String(dayIndex));
    const edit = root.locator(`[data-action="entry-edit"][data-type="portions"][data-entry=${JSON.stringify(firstEntry.id)}]`);
    await edit.locator('xpath=ancestor::details').first().locator('summary').click();
    await edit.click();
    const changedPortion = firstEntry.portions[memberId] + 0.625;
    await root.locator(`[data-form="entry-portions"] input[name=${JSON.stringify('portion:' + memberId)}]`).fill(String(changedPortion));
    await root.locator('[data-form="entry-portions"] button[type="submit"]').click();
    const portionCheck = await page.evaluate(({ slotId, entryId, batchId, memberId, date }) => {
      const plan = weeklyStore.getPrivate().draft;
      const summary = weeklyPlanner.summarize(plan);
      const totals = summary.days.find(day => day.date === date).peopleById[memberId].totals;
      const weekly = summary.participants[memberId].weekly;
      return { plan, value: plan.slots.find(slot => slot.id === slotId).entries.find(entry => entry.id === entryId).portions[memberId],
        servings: plan.batches.find(batch => batch.id === batchId).servings, totals, weekly };
    }, { slotId: firstSlot.id, entryId: firstEntry.id, batchId: batch.id, memberId, date: firstSlot.date });
    assert.equal(portionCheck.value, changedPortion);
    assert.ok(Math.abs(portionCheck.servings - batch.servings - 0.625) < 1e-8);
    const beforeTotals = await page.evaluate(({ plan, date, memberId }) => {
      const summary = weeklyPlanner.summarize(plan);
      return { day: summary.days.find(day => day.date === date).peopleById[memberId].totals, week: summary.participants[memberId].weekly };
    }, { plan: refreshed, date: firstSlot.date, memberId });
    for (const metric of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
      if (beforeTotals.day[metric] === null || batch.snapshot.nutrition[metric] === null) continue;
      const delta = 0.625 * batch.snapshot.nutrition[metric];
      assert.ok(Math.abs(portionCheck.totals[metric] - beforeTotals.day[metric] - delta) < 1e-8, metric);
      if (beforeTotals.week[metric] !== null) assert.ok(Math.abs(portionCheck.weekly[metric] - beforeTotals.week[metric] - delta) < 1e-8, metric);
    }
    await root.locator('[data-action="tab"][data-tab="cooking"]').click();
    await root.locator(`[data-action="view-recipe"][data-batch=${JSON.stringify(batch.id)}]`).click();
    await page.waitForFunction(({ recipeId, servings }) => selectedId === recipeId && yieldState.recipeId === recipeId && yieldState.base === 'servings' && Math.abs(Number(yieldState.amount) - servings) < 1e-8,
      { recipeId: batch.recipeId, servings: portionCheck.servings });
    const draftCookTarget = await page.evaluate(recipeId => activeCookTarget(recipeId), batch.recipeId);
    assert.equal(draftCookTarget.scope, 'draft');
    assert.equal(draftCookTarget.batchId, batch.id);
    assert.equal(await page.locator('#yieldDetails').evaluate(node => node.open), true, 'cooking from weekly batch opens exact portions');
    await page.locator('#backToListBtn').click();
    await page.locator('#tabBar [data-tab-view="menu"]').click();
    await root.locator('[data-action="review-plan"]').click();
    const reviewConfirmation = root.locator('[data-approve-incomplete]');
    if (await reviewConfirmation.count()) await reviewConfirmation.check();
    await root.locator('[data-action="approve"]').click();
    await page.waitForFunction(() => weeklyStore.getState().plans.length === 1);
    const approved = await page.evaluate(() => weeklyStore.getState().plans[0]);
    assert.equal(approved.status, 'approved');
    assert.ok(approved.participants.every(member => Object.keys(member).every(key => ['id', 'name'].includes(key))), 'private questionnaires not in shared participants');
    await page.locator('#menuModeToday').click();
    assert.ok(await page.locator('#manualMenuRoot').isVisible());
    assert.ok(await page.locator('#todayWeeklyMenu').isVisible());
    await page.locator('#todayWeeklyMenu button').click();
    assert.ok(await root.isVisible());
    await page.locator('#tabBar [data-tab-view="recipes"]').click();
    await page.locator('#homeModes [data-home="today"]').click();
    const weeklyTile = page.locator('#homeToday [data-weekly-batch]').first();
    await weeklyTile.waitFor();
    const weeklyTarget = await weeklyTile.evaluate(tile => {
      const batch = weeklyTodayData().plan.batches.find(item => item.id === tile.dataset.weeklyBatch);
      return { recipeId: batch.recipeId, servings: batch.servings, batchId: batch.id };
    });
    await weeklyTile.click();
    await page.waitForFunction(({ recipeId, servings }) => selectedId === recipeId && yieldState.recipeId === recipeId && yieldState.base === 'servings' && Math.abs(Number(yieldState.amount) - servings) < 1e-8, weeklyTarget);
    const homeCookTarget = await page.evaluate(recipeId => activeCookTarget(recipeId), weeklyTarget.recipeId);
    assert.equal(homeCookTarget.scope, 'approved');
    assert.equal(homeCookTarget.batchId, weeklyTarget.batchId);
    await page.locator('#backToListBtn').click();
    const manualTarget = await page.evaluate(() => {
      const item = menuItems.find(item => parseServings(recipes.find(recipe => recipe.id === item.recipeId)?.servings) > 0);
      return item ? { recipeId: item.recipeId, servings: item.servings } : null;
    });
    if (manualTarget) {
      await page.locator(`#homeToday [data-dish=${JSON.stringify(manualTarget.recipeId)}]:not([data-weekly-batch])`).click();
      await page.waitForFunction(({ recipeId, servings }) => selectedId === recipeId && yieldState.recipeId === recipeId && yieldState.base === 'servings' && Math.abs(Number(yieldState.amount) - servings) < 1e-8, manualTarget);
      assert.equal(await page.evaluate(recipeId => activeCookTarget(recipeId)?.kind, manualTarget.recipeId), 'day');
      await page.locator('#backToListBtn').click();
    }
    await page.locator('#tabBar [data-tab-view="menu"]').click();
    const before = await page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(fixture));
    assert.deepEqual(before, initial.data, 'old user storage remains byte-identical after planning');
    const attachment = await page.evaluate(target => {
      const recipe = recipes.find(item => item.id === target.recipeId);
      const targetBatch = weeklyStore.getState().plans.find(item => item.id === target.planId).batches.find(batch => batch.id === target.batchId);
      const actual = cookActualSnapshot(recipe, { id: 'browser-week-cook', actualServings: targetBatch.servings,
        ingredients: [{ product: 'Морковь', amount: 350, unit: 'г', waste: 0 }] });
      const result = weeklyPlannerUi.attachCookResult(target, actual);
      if (!result.ok) throw Error(result.error);
      const batch = result.plan.batches.find(item => item.id === target.batchId);
      return { status: batch.status, actual: batch.actual, nutrition: weeklyPlanner.batchNutrition(batch),
        oldSnapshot: targetBatch.snapshot, plannedSnapshot: batch.snapshot, stored: weeklyStore.getState().plans.find(item => item.id === target.planId).batches.find(item => item.id === target.batchId).actual };
    }, homeCookTarget);
    assert.equal(attachment.status, 'cooked');
    assert.deepEqual(attachment.oldSnapshot, attachment.plannedSnapshot);
    assert.equal(attachment.actual.total.fiber, attachment.stored.total.fiber);
    assert.equal(attachment.nutrition.fiber, attachment.actual.nutrition.fiber);
    await page.locator('#menuModeWeek').click();
    await root.locator('[data-action="tab"][data-tab="nutrition"]').click();
    await root.getByText('Для партий с записью готовки', { exact: false }).waitFor();
    await root.locator('[data-action="tab"][data-tab="cooking"]').click();
    await root.getByText('Фактический состав и КБЖУ', { exact: true }).waitFor();
    const overflow = async () => page.evaluate(() => {
      const root = document.querySelector('#weeklyPlannerRoot');
      return { root: root.scrollWidth - root.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
    });
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
      const delta = await overflow();
      assert.ok(delta.root <= 2 && delta.page <= 2, `layout ${viewport.width}: ${JSON.stringify(delta)}`);
    }
    assert.deepEqual(errors, [], 'no browser exceptions');
    console.log(JSON.stringify({ recipes: initial.ids.length, profiles: initial.profiles, slots: draft.slots.length, batches: draft.batches.length, generationMs, legacyKeys: Object.keys(initial.data).length }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
