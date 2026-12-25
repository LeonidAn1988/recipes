// Проверка переноса недельного меню между двумя изолированными origins.
// Разрешены только статические файлы проекта, внешняя сеть заблокирована.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const origins = ['http://127.0.0.1:8897', 'http://127.0.0.1:8898'];
const root = path.join(__dirname, '..');
(async () => {
  const browser = await playwright[process.env.RECIPES_BROWSER || 'chromium'].launch();
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1);
      if (!origins.includes(url.origin) || !/^(?:transfer\.html|css\/\w+\.css|js\/\w+\.js)$/.test(file) || !fs.existsSync(path.join(root, file))) return route.abort();
      return route.fulfill({ path: path.join(root, file) });
    });
    const [old, target] = await Promise.all(origins.map(async origin => {
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + '/transfer.html');
      return page;
    }));
    const before = await old.evaluate(async () => {
      const date = '2026-12-28', at = '2026-12-25T10:00:00.000Z';
      const saved = weeklyStore.savePlan({ version: 1, id: 'family-week', startDate: date, createdAt: at, updatedAt: at,
        status: 'approved', participants: [{ id: 'm', name: 'Участник' }], slots: [{ id: 'slot', date, meal: 'dinner', participantIds: ['m'], entries: [] }], batches: [], seed: 1 });
      if (!saved.ok) throw Error(saved.error);
      const settings = weeklyStore.savePrivate({ answers: { medical: 'PRIVATE-TRANSFER-TEST' }, draft: { id: 'unfinished' }, step: 2 });
      if (!settings.ok) throw Error(settings.error);
      localStorage.setItem('recipes.sync.token', 'SYNTHETIC-TOKEN');
      localStorage.setItem('recipes.sync.gistId', 'SYNTHETIC-GIST');
      weeklyStore.setSyncEnabled(true);
      return deviceTransfer.snapshot();
    });
    assert.equal(before.unknownCount, 0);
    assert.ok(!JSON.stringify(before).includes('SYNTHETIC-'));
    assert.ok(JSON.stringify(before).includes('PRIVATE-TRANSFER-TEST'));
    const after = await target.evaluate(async file => {
      const prepared = deviceTransfer.plan(file, await deviceTransfer.snapshot());
      if (prepared.conflicts.length) throw Error(prepared.conflicts.join(', '));
      return deviceTransfer.apply(prepared);
    }, before);
    assert.deepEqual(after.storage, before.storage);
    assert.equal(await target.evaluate(() => weeklyStore.getState().activeId), 'family-week');
    assert.equal(await target.evaluate(() => weeklyStore.getPrivate().draft.id), 'unfinished');
    assert.equal(await target.evaluate(() => weeklyStore.getStatus().enabled), false);
    const divergent = structuredClone(before);
    divergent.storage['recipes.weekly.private.v1'] = JSON.stringify({ ...JSON.parse(divergent.storage['recipes.weekly.private.v1']), answers: { medical: 'ANOTHER-VALUE' } });
    const conflict = await target.evaluate(async file => deviceTransfer.plan(file, await deviceTransfer.snapshot()).conflicts, divergent);
    assert.ok(conflict.some(c => c.startsWith('recipes.weekly.private.v1')));
    const oldFormat = structuredClone(before);
    delete oldFormat.storage['recipes.weekly.shared.v1']; delete oldFormat.storage['recipes.weekly.private.v1'];
    const unchanged = await target.evaluate(async file => deviceTransfer.plan(file, await deviceTransfer.snapshot()), oldFormat);
    assert.deepEqual(unchanged.conflicts, []);
    assert.equal(unchanged.storage['recipes.weekly.shared.v1'], before.storage['recipes.weekly.shared.v1']);
    assert.equal(unchanged.storage['recipes.weekly.private.v1'], before.storage['recipes.weekly.private.v1']);
    assert.deepEqual(errors, []);
    console.log('Перенос недельных меню и личных ответов между origins проверен. Старый формат совместим.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
