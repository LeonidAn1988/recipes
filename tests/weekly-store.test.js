// Изолированная модель localStorage и GitHub Gist. Реальная книга и сеть не используются.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../js/weeklyPlannerStore.js'), 'utf8');
const cookingSource = ['products', 'recipes', 'store', 'nutrition', 'weeklyPlanner'].map(name =>
  fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')).join('\n');
const json = value => JSON.parse(JSON.stringify(value));
const iso = '2026-12-25T10:00:00.000Z';
const date = '2026-12-28';
const plan = (id = 'week') => ({ version: 1, id, startDate: date, createdAt: iso, updatedAt: iso,
  status: 'approved', participants: [{ id: 'm', name: 'Участник' }], seed: 1, shoppingDays: [0],
  slots: [{ id: 'slot', date, meal: 'dinner', participantIds: ['m'], locked: false, unresolved: [], entries: [
    { id: 'entry', batchId: 'batch', portions: { m: 1 }, locked: false, manual: false, reasons: ['LOCAL-MEDICAL-ANSWER'] }
  ] }], batches: [{ id: 'batch', recipeId: 'recipe', recipeTitle: 'Рецепт', cookDate: date, baseServings: 2, servings: 1,
    status: 'planned', snapshot: { ingredients: [{ name: 'Рис', amount: 20, unit: 'г', category: 'Крупы' }],
      nutrition: { kcal: 200, protein: 10, fat: 5, carbs: 20, fiber: null, complete: true, fiberComplete: false, known: { fiber: 1 } }, baseServings: 2 } }],
  issues: [{ message: 'LOCAL-MEDICAL-ISSUE' }] });
const stock = (id, amount = 100) => ({ id, product: 'Рис', amount, unit: 'г', updatedAt: iso });
const price = id => ({ id, product: 'Рис', amount: 1000, unit: 'г', price: 250, date, updatedAt: iso });
function cloud({ weakEtag = false } = {}) {
  const files = { 'recipes-book.json': { content: '{"legacy":true}' }, 'other.json': { content: '{"unchanged":1}' } };
  const requests = [];
  let revision = 0;
  const g = {
    files, requests, public: false,
    async fetch(url, options = {}) {
      assert.equal(url, 'https://api.github.com/gists/family-test');
      assert.equal(options.headers.Authorization, 'Bearer SYNTHETIC');
      if (options.method === 'PATCH') {
        const body = JSON.parse(options.body);
        requests.push(body);
        assert.deepEqual(Object.keys(body), ['files']);
        assert.deepEqual(Object.keys(body.files), ['weekly-plans.json']);
        if (weakEtag && options.headers['If-Match'] !== undefined) return { ok: false, status: 400 };
        if (!weakEtag && options.headers['If-Match'] !== `rev-${revision}`) return { ok: false, status: 412 };
        Object.assign(files, body.files);
        revision++;
      }
      return { ok: true, status: 200, json: async () => ({ public: g.public, files: json(files) }), headers: { get: key => key === 'etag' ? (weakEtag ? `W/"rev-${revision}"` : `rev-${revision}`) : null } };
    },
    weekly: () => JSON.parse(files['weekly-plans.json'].content),
    replaceWeekly(value) { files['weekly-plans.json'] = { content: JSON.stringify(value) }; revision++; }
  };
  return g;
}
function device(g, withCooking = false) {
  const values = new Map();
  let fail = null;
  const context = vm.createContext({
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem(key, value) { if (key === fail) throw Error('QuotaExceededError'); values.set(key, value); },
      removeItem: key => values.delete(key)
    }, setTimeout() { return 1; }, clearTimeout() {}, fetch: g ? g.fetch : () => { throw Error('network denied'); }
  });
  vm.runInContext((withCooking ? cookingSource + '\n' : '') + source + '\nthis.store = weeklyStore;' +
    (withCooking ? '\nthis.engine = weeklyPlanner; this.actual = cookActualSnapshot;' : ''), context);
  return { store: context.store, engine: context.engine, actual: context.actual, values, failAt: key => { fail = key; }, connect() {
    values.set('recipes.sync.token', 'SYNTHETIC'); values.set('recipes.sync.gistId', 'family-test');
    assert.equal(context.store.setSyncEnabled(true).ok, true);
  } };
}
function successful(value) { assert.equal(value.ok, true, value.error || JSON.stringify(value)); }

test('фактическая готовка сохраняется адресно в черновике и утверждённой неделе, экспорт сохраняет состав и расчёт', () => {
  const { store, engine, actual, values, failAt } = device(null, true);
  const original = { id: 'recipe', title: 'Рецепт', servings: 2, ingredients: [{ product: 'Яблоко', amount: 200, unit: 'г' }] };
  const cooked = actual(original, { id: 'cook', actualServings: 3, ingredients: [{ product: 'Морковь', amount: 280, unit: 'г' }] });
  cooked.note = 'PRIVATE-COOK-NOTE';
  const first = plan('week'), other = plan('other');
  const draft = plan('draft');
  draft.status = 'draft';
  successful(store.savePlan(first));
  successful(store.savePlan(other));
  successful(store.savePrivate({ answers: { medical: 'PRIVATE-ANSWER' }, draft }));
  const draftTarget = engine.cookTarget(draft, draft.batches[0]);
  const target = engine.cookTarget(first, first.batches[0]);
  const before = values.get(store.keys.shared);
  failAt(store.keys.shared);
  assert.equal(store.attachCookResult(target, cooked).ok, false);
  assert.equal(values.get(store.keys.shared), before);
  failAt(null);
  successful(store.attachCookResult(draftTarget, cooked));
  assert.equal(store.getPrivate().draft.batches[0].actual.cookId, 'cook');
  assert.equal(store.getPrivate().answers.medical, 'PRIVATE-ANSWER');
  assert.equal(store.getState().plans[0].batches[0].actual, undefined);
  successful(store.attachCookResult(target, cooked));
  assert.equal(store.getState().activeId, 'other');
  assert.equal(store.getState().plans[1].batches[0].actual, undefined);
  assert.equal(store.getState().plans[0].batches[0].actual.cookId, 'cook');
  assert.equal(store.getState().plans[0].batches[0].actual.note, undefined);
  assert.equal(store.attachCookResult(target, cooked).unchanged, true);
  const portable = store.exportData();
  assert.equal(portable.shared.plans[0].batches[0].actual.total.fiber, cooked.total.fiber);
  assert.equal(JSON.stringify(portable).includes('PRIVATE-COOK-NOTE'), false);
  assert.equal(JSON.stringify(portable).includes('PRIVATE-ANSWER'), false);
  const otherDevice = device(null, true);
  successful(otherDevice.store.importData(portable));
  assert.equal(otherDevice.store.getState().plans[0].batches[0].actual.total.fiber, cooked.total.fiber);
  assert.equal(otherDevice.store.getPrivate().draft, null);
});

test('две разные фактические готовки одной партии требуют выбора целого снимка', () => {
  const { store, engine, actual } = device(null, true);
  const original = { id: 'recipe', title: 'Рецепт', servings: 2, ingredients: [{ product: 'Яблоко', amount: 200, unit: 'г' }] };
  const first = plan();
  successful(store.savePlan(first));
  const target = engine.cookTarget(first, first.batches[0]);
  const cookedA = actual(original, { id: 'cook-a', actualServings: 3, ingredients: [{ product: 'Морковь', amount: 280, unit: 'г' }] });
  const cookedB = actual(original, { id: 'cook-b', actualServings: 5, ingredients: [{ product: 'Яблоко', amount: 440, unit: 'г' }] });
  successful(store.attachCookResult(target, cookedA));
  const remote = device(null, true);
  successful(remote.store.savePlan(first));
  successful(remote.store.attachCookResult(target, cookedB));
  const result = store.importData(remote.store.exportData());
  assert.equal(result.ok, false);
  const batchConflict = result.conflicts.find(conflict => conflict.path.includes('batches'));
  assert.ok(batchConflict);
  assert.equal(batchConflict.local.actual.cookId, 'cook-a');
  assert.equal(batchConflict.remote.actual.cookId, 'cook-b');
  successful(store.resolveConflict(batchConflict.id, 'remote'));
  const saved = store.getState().plans[0].batches[0];
  assert.equal(saved.actual.cookId, 'cook-b');
  assert.equal(saved.actualServings, 5);
  assert.equal(saved.actual.total.fiber, cookedB.total.fiber);
});

test('локальные разделы, неизменность старой книги, экспорт без медицинских данных и откат', () => {
  const { store, values, failAt } = device();
  values.set('recipes.data', '[{"id":"own"}]');
  successful(store.savePrivate({ answers: { medical: 'PRIVATE-ANSWER' }, step: 2, draft: { status: 'draft' } }));
  successful(store.savePlan(plan()));
  successful(store.update({ stock: [stock('rice')], feedback: { recipe: { rating: 5, updatedAt: iso } } }));
  const before = values.get(store.keys.shared);
  failAt(store.keys.shared);
  assert.equal(store.deletePlan('week').ok, false);
  assert.equal(values.get(store.keys.shared), before);
  failAt(null);
  successful(store.deletePlan('week'));
  assert.equal(store.getState().plans.length, 0);
  successful(store.undo());
  assert.equal(store.getState().plans.length, 1);
  assert.equal(store.getState().activeId, 'week');
  const pub = JSON.stringify(store.exportData());
  assert.ok(!pub.includes('PRIVATE-ANSWER') && !pub.includes('LOCAL-MEDICAL'));
  assert.ok(pub.includes('Крупы'));
  const full = store.exportData({ includePrivate: true });
  assert.equal(full.private.answers.medical, 'PRIVATE-ANSWER');
  assert.equal(full.shared.plans[0].slots[0].entries[0].reasons[0], 'LOCAL-MEDICAL-ANSWER');
  assert.equal(values.get('recipes.data'), '[{"id":"own"}]');
});

test('импорт сохраняет независимые записи, конфликты требуют выбора, старый файл не воскрешает удалённый план', () => {
  const a = device().store, b = device().store;
  successful(a.savePlan(plan('one')));
  successful(b.savePlan(plan('two')));
  successful(b.importData(a.exportData()));
  assert.deepEqual(json(b.getState().plans.map(p => p.id)).sort(), ['one', 'two']);
  const old = b.exportData();
  successful(b.deletePlan('one'));
  const conflict = b.importData(old);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflicts.length, 1);
  assert.equal(b.getState().plans.length, 1);
  successful(b.resolveConflict(conflict.conflicts[0].id, 'local'));
  assert.equal(b.getState().plans.length, 1);
  assert.equal(b.importData(a.exportData()).ok, false); // повторный импорт не воскрешает удалённый план
  assert.equal(b.getState().plans.length, 1);
});

test('полная копия с личными ответами импортируется атомарно и проверяется до записи', () => {
  const a = device().store, other = device(), b = other.store;
  successful(a.savePlan(plan()));
  successful(a.savePrivate({ answers: { private: 'локально' }, draft: { id: 'draft' } }));
  const backup = a.exportData({ includePrivate: true });
  other.failAt(b.keys.private);
  const failed = b.importData(backup);
  assert.equal(failed.ok, false);
  assert.equal(other.values.has(b.keys.shared), false);
  assert.equal(other.values.has(b.keys.private), false);
  other.failAt(null);
  successful(b.importData(backup));
  assert.equal(b.getPrivate().answers.private, 'локально');
  assert.equal(b.getState().plans[0].id, 'week');
  const before = other.values.get(b.keys.shared);
  const broken = json(backup); delete broken.shared.plans;
  assert.equal(b.importData(broken).ok, false);
  assert.equal(other.values.get(b.keys.shared), before);
  assert.throws(() => b.validateTransferSection(b.keys.shared, broken.shared));
  const separate = device().store;
  successful(separate.savePlan(plan('independent')));
  const combined = b.mergeTransferSection(b.keys.shared, b.getState(), separate.getState());
  assert.equal(combined.conflicts.length, 0);
  assert.equal(combined.value.plans.length, 2);
});

test('opt-in и совместная синхронизация, независимые правки двух устройств объединяются', async () => {
  const g = cloud(), a = device(g), b = device(g);
  successful(a.store.savePlan(plan()));
  successful(a.store.savePrivate({ answers: { condition: 'PRIVATE-ANSWER' } }));
  assert.equal((await a.store.sync()).ok, false);
  assert.equal(g.requests.length, 0);
  a.connect(); b.connect();
  successful(await a.store.sync());
  successful(await b.store.sync());
  assert.equal(b.store.getState().activeId, 'week');
  assert.equal(b.store.getPrivate().answers, null);
  assert.equal(a.store.getState().plans[0].slots[0].entries[0].reasons[0], 'LOCAL-MEDICAL-ANSWER');
  assert.equal(b.store.getState().plans[0].batches[0].snapshot.ingredients[0].category, 'Крупы');
  const p = b.store.getState().plans[0]; p.slots[0].entries[0].portions.m = 2;
  successful(a.store.update({ stock: [stock('rice')] }));
  successful(b.store.savePlan(p));
  successful(await a.store.sync());
  successful(await b.store.sync());
  successful(await a.store.sync());
  assert.equal(a.store.getState().plans[0].slots[0].entries[0].portions.m, 2);
  assert.equal(b.store.getState().stock[0].id, 'rice');
  assert.ok(!JSON.stringify(g.requests).includes('PRIVATE-ANSWER') && !JSON.stringify(g.requests).includes('LOCAL-MEDICAL'));
  assert.equal(g.files['recipes-book.json'].content, '{"legacy":true}');
  assert.equal(g.files['other.json'].content, '{"unchanged":1}');
});

test('конфликт одной позиции не скрывается; выбор сохраняется и отправляется', async () => {
  const g = cloud(), a = device(g), b = device(g);
  a.connect(); b.connect(); successful(a.store.savePlan(plan()));
  successful(await a.store.sync()); successful(await b.store.sync());
  for (const [d, size] of [[a, 2], [b, 3]]) {
    const p = d.store.getState().plans[0]; p.slots[0].entries[0].portions.m = size; successful(d.store.savePlan(p));
  }
  successful(await a.store.sync());
  const conflict = await b.store.sync();
  assert.equal(conflict.ok, false);
  assert.equal(b.store.getState().plans[0].slots[0].entries[0].portions.m, 3);
  assert.equal(b.store.getStatus().state, 'conflict');
  assert.equal(conflict.conflicts.length, 1);
  successful(b.store.resolveConflict(conflict.conflicts[0].id, 'local'));
  successful(await b.store.sync()); successful(await a.store.sync());
  assert.equal(a.store.getState().plans[0].slots[0].entries[0].portions.m, 3);
});

test('перезаписанная параллельная отправка восстанавливается по записи доставки', async () => {
  const g = cloud(), a = device(g);
  a.connect(); successful(a.store.savePlan(plan())); successful(await a.store.sync());
  const base = g.weekly();
  successful(a.store.update({ stock: [stock('rice')] })); successful(await a.store.sync());
  // Другой клиент сформировал PATCH на основе base до нашей отправки.
  base.revision = 'r-concurrent'; base.receipts.other = base.revision; base.shared.prices = [price('price')];
  g.replaceWeekly(base);
  successful(await a.store.sync());
  assert.equal(a.store.getState().stock[0].id, 'rice');
  assert.equal(a.store.getState().prices[0].id, 'price');
  assert.equal(g.weekly().shared.stock[0].id, 'rice');
  assert.equal(g.weekly().shared.prices[0].id, 'price');
});

test('публичный Gist и повреждённая или неполная облачная копия не меняют локальные планы', async () => {
  const g = cloud(), a = device(g);
  a.connect(); successful(a.store.savePlan(plan()));
  const saved = a.values.get(a.store.keys.shared);
  g.public = true;
  assert.equal((await a.store.sync()).ok, false);
  assert.equal(g.requests.length, 0);
  g.public = false;
  g.replaceWeekly({ format: 'recipes-weekly-planner-sync', version: 1, revision: 'broken', receipts: {}, shared: { version: 1 } });
  assert.equal((await a.store.sync()).ok, false);
  assert.equal(a.values.get(a.store.keys.shared), saved);
});

test('независимое изменение двух приёмов общей партии пересчитывает её порции', async () => {
  const g = cloud(), a = device(g), b = device(g);
  a.connect(); b.connect();
  const p = plan();
  p.slots.push({ ...json(p.slots[0]), id: 'later', date: '2026-12-29', entries: [{ ...json(p.slots[0].entries[0]), id: 'later-entry' }] });
  successful(a.store.savePlan(p));
  assert.equal(a.store.getState().plans[0].batches[0].servings, 2);
  successful(await a.store.sync()); successful(await b.store.sync());
  const first = a.store.getState().plans[0], second = b.store.getState().plans[0];
  first.slots[0].entries[0].portions.m = 2;
  second.slots[1].entries[0].portions.m = 3;
  successful(a.store.savePlan(first)); successful(b.store.savePlan(second));
  successful(await a.store.sync()); successful(await b.store.sync()); successful(await a.store.sync());
  assert.equal(a.store.getState().plans[0].batches[0].servings, 5);
  assert.equal(b.store.getState().plans[0].batches[0].servings, 5);
});

test('независимые изменения готовой партии требуют выбора, если совмещённого запаса недостаточно', async () => {
  const g = cloud(), a = device(g), b = device(g);
  a.connect(); b.connect();
  const p = plan();
  p.slots.push({ ...json(p.slots[0]), id: 'later', date: '2026-12-29', entries: [{ ...json(p.slots[0].entries[0]), id: 'later-entry' }] });
  Object.assign(p.batches[0], { status: 'cooked', actualServings: 3, availableUntil: '2026-12-29' });
  successful(a.store.savePlan(p)); successful(await a.store.sync()); successful(await b.store.sync());
  const first = a.store.getState().plans[0], second = b.store.getState().plans[0];
  first.slots[0].entries[0].portions.m = 2;
  second.slots[1].entries[0].portions.m = 2;
  successful(a.store.savePlan(first)); successful(b.store.savePlan(second));
  successful(await a.store.sync());
  const result = await b.store.sync();
  assert.equal(result.ok, false);
  assert.ok(result.conflicts.some(conflict => conflict.id === '["plans","week"]'));
  assert.equal(b.store.getState().plans[0].batches[0].servings, 3);
});

test('устаревший редактор не затирает более свежий план, даже если изменился только состав', () => {
  const store = device().store;
  successful(store.savePlan(plan(), { expectedRevision: null }));
  const previous = store.getState().plans[0];
  const base = store.revision(previous);
  const current = json(previous);
  current.slots[0].entries[0].portions.m = 2;
  const saved = store.savePlan(current, { expectedRevision: base });
  successful(saved);
  assert.notEqual(store.revision(saved.plan), base);
  previous.slots[0].entries[0].portions.m = 3;
  const stale = store.savePlan(previous, { expectedRevision: base });
  assert.equal(stale.ok, false);
  assert.equal(store.getState().plans[0].batches[0].servings, 2);
});

test('в облаке сохраняется нейтральная метка проверки, но не личные причины', async () => {
  const g = cloud(), a = device(g), b = device(g);
  a.connect(); b.connect();
  const p = plan();
  p.slots[0].unresolved = [{ participantId: 'm', reason: 'PRIVATE-REASON' }];
  successful(a.store.savePlan(p)); successful(await a.store.sync()); successful(await b.store.sync());
  const result = b.store.getState().plans[0];
  assert.equal(result.needsReview, true);
  assert.equal(result.slots[0].needsReview, true);
  assert.deepEqual(json(result.slots[0].unresolved), []);
  assert.ok(!JSON.stringify(g.requests).includes('PRIVATE-REASON'));
});


test('слабый ETag GitHub не отправляется в If-Match, запись и слияние работают', async () => {
  const g = cloud({ weakEtag: true }), a = device(g), b = device(g);
  a.connect(); b.connect();
  successful(a.store.savePlan(plan())); successful(await a.store.sync()); successful(await b.store.sync());
  const edited = a.store.getState().plans[0]; edited.slots[0].entries[0].portions.m = 2;
  successful(a.store.savePlan(edited)); successful(b.store.update({ stock: [stock('rice')] }));
  successful(await a.store.sync()); successful(await b.store.sync()); successful(await a.store.sync());
  assert.equal(g.weekly().shared.plans[0].batches[0].servings, 2);
  assert.equal(g.weekly().shared.stock[0].id, 'rice');
  assert.equal(g.files['recipes-book.json'].content, '{"legacy":true}');
});
