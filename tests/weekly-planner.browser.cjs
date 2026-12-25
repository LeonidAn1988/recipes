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
  'recipes.menu': [{ recipeId: 'my-weekly-fixture', servings: 2 }],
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
    assert.equal(initial.starter, 192);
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
    const before = await page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(fixture));
    assert.deepEqual(before, initial.data, 'old user storage remains byte-identical after planning');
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
