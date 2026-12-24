// Изолированные старый и новый origins; личная книга и внешняя сеть недоступны.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const playwright = require(process.env.RECIPES_PLAYWRIGHT || 'playwright');
const project = path.resolve(__dirname, '..');
const oldUrl = 'http://127.0.0.1:8897/recipes/transfer.html';
const newUrl = 'http://127.0.0.1:8898/transfer.html';
const browserName = process.env.RECIPES_BROWSER || 'chromium';

(async () => {
  const browser = await playwright[browserName].launch();
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (!['http://127.0.0.1:8897', 'http://127.0.0.1:8898'].includes(url.origin)) return route.abort();
      const file = url.pathname.replace(/^\/(recipes\/)?/, '') || 'index.html';
      if (!/^(?:index\.html|transfer\.html|css\/\w+\.css|js\/\w+\.js|img\/[\w/-]+\.jpg)$/.test(file)) return route.abort();
      const local = path.join(project, file);
      if (!fs.existsSync(local)) return route.abort();
      return route.fulfill({ path: local });
    });
    const old = await context.newPage();
    old.on('pageerror', e => errors.push(e.message));
    await old.goto(oldUrl);
    await old.evaluate(async () => {
      const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
      const own = { id: 'my-recipe', title: 'Семейный рецепт', category: 'Обед', ingredients: [], steps: [] };
      const modifiedStarter = { ...structuredClone(DEFAULT_RECIPES[1]), title: 'Семейная версия встроенного рецепта' };
      save('recipes.data', [own, modifiedStarter]);
      // Старый список содержит удалённую ранее стартовую карточку. Новый адрес не должен её вернуть.
      save('recipes.seeded', [DEFAULT_RECIPES[0].id, modifiedStarter.id]);
      save('recipes.tombstones', { [DEFAULT_RECIPES[0].id]: '2026-01-03T00:00:00.000Z', 'product:Сахар пудра': '2026-01-03T00:00:00.000Z' });
      save('recipes.products', [{ name: 'Личный продукт', kcal: 10, protein: 1, fat: 1, carbs: 1 }]);
      save('recipes.menu', [{ recipeId: own.id, servings: 1 }]);
      save('recipes.profiles', { members: [{ id: 'm-test', name: 'Семья' }], favorites: { 'm-test': [own.id] }, notes: { 'm-test': { [own.id]: 'Моя заметка' } } });
      save('recipes.planner', { pantry: ['Лук'], templates: [], checked: {} });
      save('recipes.canning', { batches: [], settings: { volume: 22 } });
      save('recipes.tinctures', { recipes: [], bottles: [] });
      save('recipes.cookLog.' + JSON.stringify(['m-test', own.id]), [{ id: 'cook-1', at: 12345, localPhotoId: 'local-photo-1', note: 'Результат' }]);
      save('recipes.cook.m-test', { [own.id]: { step: 2, revision: 'change-1' } });
      save('recipes.trash.v1', [{ id: 'bin-1', recipe: { id: 'deleted', title: 'Удалённый' } }]);
      save('recipes.reviewDraft.v1.m-test', { title: 'Черновик' });
      save('recipes.timers', [{ id: 'tm-one', endsAt: 123456, total: 40 }]);
      save('recipes.cookLarge.m-test', true);
      localStorage.setItem('recipes.profile', 'm-test');
      localStorage.setItem('recipes.theme', 'notebook');
      localStorage.setItem('recipes.home.m-test', 'today');
      localStorage.setItem('recipes.sync.token', 'TOP-SECRET-TEST');
      localStorage.setItem('recipes.sync.gistId', 'SECRET-GIST-TEST');
      localStorage.setItem('recipes.sync.dirty', '1');
      sessionStorage.setItem('recipes.selected', own.id);
      sessionStorage.setItem('recipes.newDraft.v1.m-test', JSON.stringify({ title: 'Сессионный черновик' }));
      sessionStorage.setItem('recipes.timers.pending', JSON.stringify({ base: [], next: [] }));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('recipes-cook-photos:/recipes/', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('photos');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('photos', 'readwrite');
        tx.objectStore('photos').put({ revision: 'photo-1', data: new Uint8Array([0xff, 0xd8, 0x11, 0xff, 0xd9]).buffer }, JSON.stringify(['m-test', 'cook-1', 12345, 'local-photo-1']));
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      db.close();
    });
    const file = await old.evaluate(() => deviceTransfer.snapshot());
    assert.equal(file.photos.length, 1);
    assert.equal(file.photos[0].data, '/9gR/9k=');
    assert.ok(!JSON.stringify(file).includes('TOP-SECRET-TEST') && !JSON.stringify(file).includes('SECRET-GIST-TEST'));
    assert.equal(file.pendingCloud, true);
    assert.equal(await old.evaluate(() => deviceTransfer.snapshot().then(s => s.storage['recipes.data'])), file.storage['recipes.data']);
    const target = await context.newPage();
    target.on('pageerror', e => errors.push(e.message));
    // Установленная PWA сначала запускает саму книгу и открывает перенос из настроек.
    await target.goto(new URL('./', newUrl).href);
    await target.locator('#settingsBtn').click();
    await target.getByRole('link', { name: 'Перенос на другой адрес' }).click();
    await target.waitForURL(newUrl);
    const firstLaunch = await target.evaluate(() => deviceTransfer.snapshot());
    assert.deepEqual(Object.keys(firstLaunch.storage), ['recipes.seeded']);
    assert.deepEqual(Object.keys(firstLaunch.session), ['recipes.view']);
    // Используем настоящий путь пользователя: скачать файл, открыть новый адрес, выбрать и восстановить.
    const [download] = await Promise.all([old.waitForEvent('download'), old.locator('#transferExport').click()]);
    const savedFile = await download.path();
    const savedData = JSON.parse(fs.readFileSync(savedFile, 'utf8'));
    assert.deepEqual(savedData.storage, file.storage);
    await target.locator('#transferFile').setInputFiles(savedFile);
    await target.locator('#transferPreview').filter({ hasText: 'Файл проверен' }).waitFor();
    assert.equal(await target.locator('#transferConfirmWrap').isVisible(), false);
    await target.locator('#transferImport').click();
    await target.locator('#transferImportStatus').filter({ hasText: 'Данные восстановлены' }).waitFor();
    const first = await target.evaluate(() => deviceTransfer.snapshot());
    assert.deepEqual(first.storage, file.storage);
    for (const [key, value] of Object.entries(file.session)) assert.equal(first.session[key], value);
    assert.deepEqual(first.photos, file.photos);
    assert.equal(await target.evaluate(() => localStorage.getItem('recipes.sync.token')), null);
    assert.equal(await target.evaluate(() => localStorage.getItem('recipes.sync.dirty')), '1');
    const recovered = await target.evaluate(() => loadRecipes().map(r => r.id));
    assert.ok(recovered.includes('my-recipe'));
    assert.equal(await target.evaluate(() => loadRecipes().find(r => r.id === DEFAULT_RECIPES[1].id).title), 'Семейная версия встроенного рецепта');
    assert.equal(recovered.length, await target.evaluate(() => DEFAULT_RECIPES.length));
    const repeated = await target.evaluate(async file => {
      const prepared = deviceTransfer.plan(file, await deviceTransfer.snapshot());
      return prepared.conflicts;
    }, file);
    assert.deepEqual(repeated, []);
    // Два разных варианта одной записи нельзя затереть, но новые отдельные данные можно объединить.
    const conflict = structuredClone(file);
    conflict.storage['recipes.data'] = JSON.stringify([{ ...JSON.parse(file.storage['recipes.data'])[0], title: 'Другая правка' }]);
    const changed = await target.evaluate(async file => {
      const prepared = deviceTransfer.plan(file, await deviceTransfer.snapshot());
      return prepared.conflicts;
    }, conflict);
    assert.ok(changed.includes('recipes.data'));
    const additions = structuredClone(file);
    const rows = JSON.parse(additions.storage['recipes.data']);
    rows.push({ id: 'my-other', title: 'Дополнительный рецепт', category: 'Обед', ingredients: [], steps: [] });
    additions.storage['recipes.data'] = JSON.stringify(rows);
    const second = await target.evaluate(async file => deviceTransfer.apply(deviceTransfer.plan(file, await deviceTransfer.snapshot())), additions);
    assert.ok(JSON.parse(second.storage['recipes.data']).some(r => r.id === 'my-other'));
    assert.ok(JSON.parse(second.storage['recipes.data']).some(r => r.id === 'my-recipe'));
    // Ошибка localStorage в середине транзакции не оставляет ни новых фото, ни новых рецептов.
    const failing = structuredClone(second);
    const rows3 = JSON.parse(failing.storage['recipes.data']);
    rows3.push({ id: 'must-rollback', title: 'Не должен сохраниться', category: 'Тест', ingredients: [], steps: [] });
    failing.storage['recipes.data'] = JSON.stringify(rows3);
    failing.storage['recipes.products'] = JSON.stringify([...JSON.parse(failing.storage['recipes.products']), { name: 'Дополнение', kcal: 20, protein: 1, fat: 1, carbs: 1 }]);
    failing.photos.push({ key: JSON.stringify(['m-test', 'cook-2', 12346, 'local-photo-2']), revision: 'photo-2', data: '/9gR/9k=' });
    const abort = await target.evaluate(async file => {
      const initial = await deviceTransfer.snapshot();
      const prepared = deviceTransfer.plan(file, initial);
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'recipes.products') throw Error('Нет места');
        return original.call(this, key, value);
      };
      let failed = false;
      try { await deviceTransfer.apply(prepared); } catch { failed = true; }
      finally { Storage.prototype.setItem = original; }
      const final = await deviceTransfer.snapshot();
      return {failed, sameStorage: JSON.stringify(initial.storage) === JSON.stringify(final.storage), samePhotos: JSON.stringify(initial.photos) === JSON.stringify(final.photos)};
    }, failing);
    assert.deepEqual(abort, { failed: true, sameStorage: true, samePhotos: true });
    assert.deepEqual(errors, []);
    console.log('OK: полная копия, личные данные и фотографии, 2 origin, новые стартовые, конфликт редакций, откат при нехватке места');

    // Настоящий service worker должен предварительно загрузить страницу переноса.
    const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
    const server = http.createServer((request, response) => {
      const file = new URL(request.url, 'http://localhost').pathname.replace(/^\//, '') || 'index.html';
      if (!/^(?:index\.html|transfer\.html|sw\.js|manifest\.webmanifest|(?:css|js|img|icons)\/[\w./-]+)$/.test(file)) { response.writeHead(404).end(); return; }
      const local = path.join(project, file);
      if (!fs.existsSync(local) || !fs.statSync(local).isFile()) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': types[path.extname(local)] || 'application/octet-stream' });
      fs.createReadStream(local).pipe(response);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const offlineContext = await browser.newContext();
      const offline = await offlineContext.newPage();
      const base = `http://127.0.0.1:${server.address().port}/`;
      await offline.goto(base);
      await offline.evaluate(() => navigator.serviceWorker.ready);
      await offline.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await offlineContext.setOffline(true);
      await offline.goto(base + 'transfer.html');
      const noProfile = await offline.evaluate(() => deviceTransfer.snapshot());
      assert.equal(noProfile.storage['recipes.profile'], undefined);
      assert.equal(noProfile.photos.length, 0);
      const [offlineDownload] = await Promise.all([offline.waitForEvent('download'), offline.locator('#transferExport').click()]);
      assert.equal(JSON.parse(fs.readFileSync(await offlineDownload.path(), 'utf8')).format, 'recipes-device-transfer');
      await offlineContext.close();
      console.log('OK: после установки PWA полная копия без профиля и без сети');
    } finally { await new Promise(resolve => server.close(resolve)); }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
