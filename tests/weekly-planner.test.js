const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const context = vm.createContext({ console, structuredClone, localStorage: {
  getItem: () => null, setItem() {}, removeItem() {}
} });
vm.runInContext(['products', 'recipes', 'store', 'nutrition', 'weeklyPlanner'].map(name =>
  fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8')).join('\n') +
  '\nthis.engine = weeklyPlanner; this.recipes = DEFAULT_RECIPES; this.calculate = calcRecipe; this.scale = scaleRecipe; this.cookActual = cookActualSnapshot; this.reportion = reportionCookActual;', context);
const { engine, recipes, calculate, scale, cookActual, reportion } = context;
const plain = data => JSON.parse(JSON.stringify(data));
const date = '2026-12-28';
const ingredient = (product, amount = 100, unit = 'г', extra = {}) => ({ product, amount, unit, ...extra });
const recipe = (id, ingredients = [ingredient('Яблоко')], extra = {}) => ({ id, title: id, servings: '2', category: 'Завтраки', method: 'raw', ingredients, ...extra });
const member = (id = 'a', extra = {}) => ({ id, name: id, portions: 1, meals: ['breakfast'], ...extra });
const answers = (participants = [member()], preferences = {}, extra = {}) => ({ startDate: date, participants, meals: ['breakfast'], preferences, seed: 42, ...extra });
const first = plan => plan.slots[0];
const selected = plan => plan.slots.map(slot => slot.entries.map(entry => plan.batches.find(batch => batch.id === entry.batchId)?.recipeId));
const near = (left, right) => assert.ok(Math.abs(left - right) < 1e-8, `${left} != ${right}`);

function oneDay(input) {
  return { ...input, attendance: Object.fromEntries(Array.from({ length: 6 }, (_, index) => {
    const day = new Date(Date.parse(date) + (index + 1) * 86400000).toISOString().slice(0, 10);
    return [`${day}|breakfast`, []];
  })) };
}

test('Фактический состав общей партии меняет все показатели по дням и неделе, не затрагивая другие партии', () => {
  const original = recipe('apple', [ingredient('Яблоко', 200, 'г', { waste: 0 })]);
  const input = answers([member('a'), member('b')], { batchCooking: true, batchDays: 1, batchMeals: ['breakfast'] });
  let plan = engine.generate(input, []);
  plan = engine.addEntry(plan, plan.slots[0].id, original.id, { a: 1, b: 0.5 }, input, [original]);
  plan = engine.addEntry(plan, plan.slots[1].id, original.id, { a: 0.75 }, input, [original]);
  plan = engine.addEntry(plan, plan.slots[2].id, original.id, { a: 1 }, input, [original]);
  const [shared, other] = plan.batches;
  const actual = cookActual(original, { id: 'cook', plannedServings: shared.servings, actualServings: 4,
    actualYieldGrams: 420, ingredients: [ingredient('Морковь', 450, 'г', { waste: 0 })] });
  const target = engine.cookTarget(plan, shared);
  const result = engine.recordCookActual(plan, target, actual, input, [original]).plan;
  assert.equal(plan.batches[0].actual, undefined);
  assert.deepEqual(plain(result.batches[0].snapshot), plain(shared.snapshot));
  assert.deepEqual(plain(result.batches[1]), plain(other));
  assert.equal(result.batches[0].confirmedStorage, false);
  assert.equal(result.batches[0].actualServings, 4);
  const summary = engine.summarize(result);
  for (const metric of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
    const per = actual.nutrition[metric];
    near(summary.days[0].peopleById.a.totals[metric], per);
    near(summary.days[0].peopleById.b.totals[metric], per * 0.5);
    near(summary.days[1].peopleById.a.totals[metric], per * 0.75);
    near(summary.days[2].peopleById.a.totals[metric], other.snapshot.nutrition[metric]);
    near(summary.participants.a.weekly[metric], per * 1.75 + other.snapshot.nutrition[metric]);
    near(summary.participants.b.weekly[metric], per * 0.5);
  }
  assert.equal(engine.recordCookActual(result, target, actual).unchanged, true);
  assert.throws(() => engine.recordCookActual(result, target, { ...actual, cookId: 'other' }), /другая готовка/);
  const changed = plain(result);
  changed.batches[0].actualServings = 2.5;
  near(engine.summarize(changed).days[0].peopleById.a.totals.fiber, actual.total.fiber / 2.5);
  assert.equal(changed.batches[0].actual.servings, 4);
  changed.batches[0].confirmedStorage = true;
  changed.batches[0].availableUntil = changed.slots[1].date;
  const correction = reportion(actual, 5, 400);
  assert.throws(() => engine.recordCookActual(changed, target, correction), /Партия изменилась/);
  const corrected = engine.recordCookActual(changed, engine.cookTarget(changed, changed.batches[0], actual.cookId),
    correction, input, [original]).plan;
  assert.equal(corrected.batches[0].actualServings, 5);
  assert.equal(corrected.batches[0].confirmedStorage, true);
  near(engine.summarize(corrected).days[0].peopleById.a.totals.fiber, actual.total.fiber / 5);
  assert.ok(engine.regenerate(input, [original], { previousPlan: result }).batches.some(b => b.actual?.cookId === 'cook'));
  assert.equal(summary.shopping.some(row => row.name === 'Морковь'), false);
});

test('Фактическая замена проверяется на исключения, неизвестное не подменяется планом', () => {
  const original = recipe('apple', [ingredient('Яблоко', 200, 'г', { waste: 0 })]);
  const input = oneDay(answers([member('a', { excludeProducts: ['Морковь'] })]));
  const plan = engine.generate(input, [original]);
  const actual = cookActual(original, { id: 'cook', actualServings: 1,
    ingredients: [ingredient('Морковь'), ingredient('Неизвестный состав')] });
  const result = engine.recordCookActual(plan, engine.cookTarget(plan, plan.batches[0]), actual, input, [original]).plan;
  assert.ok(result.issues.some(issue => issue.code === 'forbiddenAssignment' && issue.blocking));
  const totals = engine.summarize(result).days[0].peopleById.a.totals;
  assert.equal(totals.kcal, null);
  assert.equal(totals.fiber, null);
  near(totals.known.kcal, actual.nutrition.known.kcal);
  near(totals.known.fiber, actual.nutrition.known.fiber);
});

test('Удаление и создание одноимённой партии аннулирует прежнюю точку привязки', () => {
  const original = recipe('apple');
  const input = oneDay(answers());
  const old = engine.generate(input, [original]);
  const target = engine.cookTarget(old, old.batches[0]);
  const removed = engine.removeEntry(old, old.slots[0].id, old.slots[0].entries[0].id, input, [original]);
  const added = engine.addEntry(removed, old.slots[0].id, original.id, { a: 1 }, input, [original]);
  const actual = cookActual(original, { id: 'cook', actualServings: 1, ingredients: [ingredient('Яблоко')] });
  assert.equal(old.batches[0].id, added.batches[0].id);
  assert.throws(() => engine.recordCookActual(added, target, actual), /Партия изменилась/);
});

test('Каталог использует проверенный расчёт и сохраняет независимую полноту волокон', () => {
  const items = engine.catalog([recipe('apple'), recipe('oil', [ingredient('Яблоко'), ingredient('Растительное масло', 0, 'по вкусу')]), recipe('unknown', [ingredient('Неизвестный состав')]), recipe('no-servings', [ingredient('Яблоко')], { servings: '' })]);
  near(items[0].nutrition.fiber, 1.2);
  assert.equal(items[0].nutrition.complete, true);
  assert.equal(items[1].nutrition.kcal, null);
  near(items[1].nutrition.fiber, 1.2);
  assert.equal(items[2].nutrition.fiber, null);
  assert.equal(items[2].nutrition.known.kcal, null);
  assert.equal(items[3].baseServings, null);
  assert.equal(engine.catalog(recipes).length, recipes.length);
});

test('Для каждого встроенного рецепта недельный каталог сохраняет КБЖУ и волокна при пропорциональном пересчёте', () => {
  const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
  const items = engine.catalog(recipes);
  assert.equal(items.length, recipes.length);
  const scaledItems = engine.catalog(recipes.map(item => scale(item, 1.375)));
  for (const [index, item] of items.entries()) {
    const total = calculate(item.recipe).total;
    const scaled = scaledItems[index];
    assert.ok(item.nutrition.complete && item.nutrition.fiberComplete, item.title);
    for (const metric of metrics) {
      near(item.nutrition[metric], total.perServing[metric]);
      near(scaled.nutrition[metric], item.nutrition[metric]);
    }
    near(scaled.baseServings, item.baseServings * 1.375);
    for (const [ingredientIndex, ingredient] of item.ingredients.entries()) {
      if (ingredient.byTaste) continue;
      near(scaled.ingredients[ingredientIndex].grams, ingredient.grams * 1.375);
      near(scaled.ingredients[ingredientIndex].grossGrams, ingredient.grossGrams * 1.375);
    }
  }
});

test('Все допустимые рецепты при добавлении, дробных порциях и общей партии правильно суммируют день, неделю и покупки', () => {
  const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
  let tested = 0;
  for (const item of engine.catalog(recipes)) {
    const meal = item.mealTypes[0];
    if (!meal) continue;
    const input = answers([member('a', { meals: [meal] }), member('b', { meals: [meal] })], { batchCooking: true, batchDays: 1, batchMeals: [meal] }, { meals: [meal] });
    if (!engine.eligibility(input, [item.recipe])[0].meals[meal]) continue;
    let plan = engine.generate(input, []);
    plan = engine.addEntry(plan, plan.slots[0].id, item.id, { a: 0.75, b: 1.25 }, input, [item.recipe]);
    assert.ok(plan, item.title);
    plan = engine.addEntry(plan, plan.slots[1].id, item.id, { a: 1.5 }, input, [item.recipe]);
    assert.ok(plan, item.title);
    assert.equal(plan.batches.length, 1, item.title);
    near(plan.batches[0].servings, 3.5);
    const saved = plain(plan);
    plan = engine.setPortions(plan, plan.slots[0].id, plan.slots[0].entries[0].id, { a: 0.25, b: 0.5 }, input, [item.recipe]);
    assert.ok(plan, item.title);
    near(plan.batches[0].servings, 2.25);
    near(saved.batches[0].servings, 3.5);
    const summary = engine.summarize(plan);
    for (const metric of metrics) {
      near(summary.days[0].peopleById.a.totals[metric], item.nutrition[metric] * 0.25);
      near(summary.days[0].peopleById.b.totals[metric], item.nutrition[metric] * 0.5);
      near(summary.days[1].peopleById.a.totals[metric], item.nutrition[metric] * 1.5);
      near(summary.participants.a.weekly[metric], item.nutrition[metric] * 1.75);
      near(summary.participants.b.weekly[metric], item.nutrition[metric] * 0.5);
    }
    const expected = new Map();
    for (const ingredient of item.ingredients) {
      if (ingredient.byTaste || /^вода$/i.test(ingredient.name)) continue;
      if (!(ingredient.grossGrams > 0)) continue;
      expected.set(ingredient.name, (expected.get(ingredient.name) || 0) + ingredient.grossGrams * 2.25 / item.baseServings);
    }
    for (const [name, grams] of expected) near(summary.shopping.find(row => row.name === name).requiredGrams, grams);
    tested++;
  }
  assert.ok(tested >= 180, `Проверено допустимых блюд: ${tested}`);
});

test('Новая порция не использует устаревшую закладку и пищевую ценность, обновление сохраняет исторические партии', () => {
  const original = recipe('x', [ingredient('Яблоко', 200, 'г', { waste: 0 })]);
  const changed = recipe('x', [ingredient('Яблоко', 300, 'г', { waste: 0 })], { servings: 3 });
  const input = oneDay(answers());
  const initial = engine.generate(input, [original]);
  // Имитируем смену справочного БЖУ/волокон без изменения измеренных ингредиентов.
  const old = plain(initial);
  old.batches[0].snapshot.nutrition.fiber = 99;
  old.batches[0].snapshot.nutrition.known.fiber = 99;
  assert.equal(engine.staleBatches(old, [original]).length, 1);
  assert.ok(engine.check(old, input, [original]).issues.some(issue => issue.code === 'nutritionChanged' && issue.blocking));
  assert.equal(engine.setPortions(old, first(old).id, first(old).entries[0].id, { a: 2 }, input, [original]), null);
  const added = engine.addEntry(old, first(old).id, original.id, { a: 0.5 }, input, [original]);
  assert.equal(added.batches.length, 2);
  near(added.batches.find(batch => batch.id !== old.batches[0].id).snapshot.nutrition.fiber, 2.4);
  near(engine.summarize(added).days[0].peopleById.a.totals.fiber, 100.2);
  const refreshed = engine.refreshPlannedBatches(old, input, [changed]);
  assert.equal(refreshed.batches[0].baseServings, 3);
  near(engine.summarize(refreshed).days[0].peopleById.a.totals.fiber, 2.4);
  near(engine.summarize(refreshed).shopping[0].requiredGrams, 100);
  near(old.batches[0].snapshot.nutrition.fiber, 99);
  assert.equal(engine.staleBatches(refreshed, [changed]).length, 0);
  const historic = plain(old);
  historic.batches[0].status = 'cooked';
  historic.batches[0].actualServings = 2;
  historic.batches[0].confirmedStorage = true;
  historic.batches[0].availableUntil = date;
  assert.equal(engine.refreshPlannedBatches(historic, input, [original]), null);
  near(engine.summarize(historic).days[0].peopleById.a.totals.fiber, 99);

  const mixedInput = answers();
  const mixed = plain(engine.generate(mixedInput, [original]));
  const cooked = mixed.batches[0];
  cooked.status = 'cooked';
  cooked.actualServings = 2;
  cooked.confirmedStorage = true;
  cooked.availableUntil = date;
  cooked.snapshot.nutrition.fiber = 98;
  mixed.batches[1].snapshot.nutrition.fiber = 99;
  const savedCooked = plain(cooked);
  const mixedRefresh = engine.refreshPlannedBatches(mixed, mixedInput, [original]);
  assert.deepEqual(plain(mixedRefresh.batches[0]), savedCooked);
  near(mixedRefresh.batches[1].snapshot.nutrition.fiber, 2.4);
});

test('Личные рецепты с килограммами и литрами используют одинаковый вес в расчёте и покупках, неизвестные не становятся нулём', () => {
  const custom = recipe('custom', [ingredient('Яблоко', 0.5, 'кг', { waste: 0 }), ingredient('Молоко 2.5%', 0.2, 'л')]);
  const item = engine.catalog([custom])[0];
  const total = calculate(custom).total;
  assert.equal(total.complete, true);
  for (const [index, ingredient] of item.ingredients.entries()) near(ingredient.grams, calculate(custom).rows[index].grams);
  const input = oneDay(answers());
  const plan = engine.generate(input, [custom]);
  const summary = engine.summarize(plan);
  near(summary.shopping.find(row => row.name === 'Яблоко').requiredGrams, 250);
  near(summary.participants.a.weekly.kcal, total.perServing.kcal);
  const unknown = engine.generate(input, [recipe('unknown', [ingredient('Неизвестный состав')])]);
  const missing = engine.summarize(unknown).participants.a.weekly;
  assert.equal(missing.kcal, null);
  assert.equal(missing.known.kcal, null);
  assert.equal(engine.summarize(unknown).participants.a.average.known.kcal, null);
});

test('Участники получают общую партию и индивидуальные порции, отсутствие учитывается', () => {
  const input = oneDay(answers([member('a'), member('b', { portions: 0.5 })]));
  const plan = engine.generate(input, [recipe('shared')]);
  assert.equal(first(plan).entries.length, 1);
  assert.deepEqual(plain(first(plan).entries[0].portions), { a: 1, b: 0.5 });
  near(plan.batches[0].servings, 1.5);
  const summary = engine.summarize(plan);
  near(summary.days[0].peopleById.a.totals.fiber, 1.2);
  near(summary.days[0].peopleById.b.totals.fiber, 0.6);
  assert.equal(summary.days[1].peopleById.b.scheduled, 0);
  assert.equal(summary.shopping.length, 1);
  assert.equal(summary.issues, undefined);
});

test('Фильтры медицинских тегов, составных продуктов и аллергенов не ослабляются', () => {
  const choices = [recipe('unmatched', [ingredient('Яблоко')], { tags: ['крона: ремиссия'] }),
    recipe('known-allergen', [ingredient('Яйцо куриное', 1, 'шт')], { tags: ['крона', 'крона: ремиссия'] }),
    recipe('unknown-product', [ingredient('Соус неизвестный')], { tags: ['крона', 'крона: ремиссия'] }),
    recipe('allowed', [ingredient('Яблоко')], { tags: ['крона', 'крона: ремиссия'] })];
  const input = oneDay(answers([member('a', { requireTags: ['крона', 'крона: ремиссия'], allergens: ['яйца'], confirmedRecipeIds: ['known-allergen', 'allowed'], confirmedRecipeFingerprints: { 'known-allergen': engine.confirmationFingerprint(choices[1], member('a', { requireTags: ['крона', 'крона: ремиссия'], allergens: ['яйца'] })), allowed: engine.confirmationFingerprint(choices[3], member('a', { requireTags: ['крона', 'крона: ремиссия'], allergens: ['яйца'] })) } })]));
  const plan = engine.generate(input, choices);
  assert.deepEqual(plain(selected(plan)[0]), ['allowed']);
  const strict = oneDay(answers([member('a', { requireTags: ['крона'], medicalStrict: true })]));
  assert.equal(first(engine.generate(strict, choices)).entries.length, 0);
  const scheme = oneDay(answers([member('a', { requireTags: ['крона: ibd-aid i'] })]));
  assert.equal(first(engine.generate(scheme, [recipe('treatment', [ingredient('Яблоко')], { tags: ['крона: ibd-aid i'] })])).entries.length, 0);
});

test('Строгий предел волокон, повторы и время не превращают неизвестное в ноль', () => {
  const choices = [recipe('a'), recipe('b', [ingredient('Неизвестный состав')]), recipe('c', [ingredient('Яблоко', 300)], { activeMinutes: 10, time: '20–25 мин' })];
  const input = answers([member('a', { targets: { fiber: { min: 0, max: 1.5, strict: true } } })], { maxRepeats: 1, repeatStrict: true });
  const plan = engine.generate(input, choices);
  assert.equal(plan.batches.length, 1);
  assert.equal(plan.batches[0].recipeId, 'a');
  assert.ok(plan.issues.length >= 6);
  const timed = engine.generate(oneDay(answers([member()], { activeMinutes: 5, timeStrict: true })), choices);
  assert.equal(first(timed).entries.length, 0);
});

test('Регенерация сохраняет закреплённые блюда, а одинаковый seed даёт одинаковые блюда', () => {
  const choices = [recipe('x'), recipe('y'), recipe('z')];
  const input = answers();
  const base = engine.generate(input, choices);
  assert.deepEqual(plain(selected(base)), plain(selected(engine.generate(input, choices))));
  base.slots[0].entries[0].locked = true;
  const snapshot = plain(base.batches.find(batch => batch.id === base.slots[0].entries[0].batchId).snapshot);
  const result = engine.regenerate({ ...input, seed: 100 }, choices, { previousPlan: base });
  assert.deepEqual(plain(result.slots[0].entries[0]), plain(base.slots[0].entries[0]));
  assert.deepEqual(plain(result.batches.find(batch => batch.id === result.slots[0].entries[0].batchId).snapshot), snapshot);
  assert.equal(engine.replace(result, result.slots[0].id, result.slots[0].entries[0].id, 'z', input, choices), null);
});

test('Партия на два дня считается один раз; запас в граммах и цены с датой уменьшают покупку', () => {
  const item = recipe('apple', [ingredient('Яблоко', 200, 'г', { waste: 0 })]);
  const input = answers([member()], { batchCooking: true, batchDays: 1 });
  const plan = engine.generate(input, [item]);
  assert.equal(plan.batches.length, 4);
  assert.equal(plan.batches[0].servings, 2);
  const summary = engine.summarize(plan, { pantry: ['Яблоко'], stock: [{ product: 'Яблоко', amount: 150, unit: 'г', expiresOn: date }], prices: [{ product: 'Яблоко', price: 90, amount: 500, unit: 'г', date: '2026-12-27' }] });
  near(summary.shopping[0].requiredGrams, 700);
  near(summary.shopping[0].stockGrams, 150);
  near(summary.shopping[0].buyGrams, 550);
  assert.equal(summary.cost.complete, true);
  near(summary.cost.total, 180);
  near(summary.participants.a.weekly.fiber, 16.8);
  const legacyOnly = engine.summarize(plan, { pantry: ['Яблоко'] });
  near(legacyOnly.shopping[0].buyGrams, 700);
  assert.equal(legacyOnly.shopping[0].status, 'check');
});

test('Строгий бюджет требует известной датированной цены; неизвестное даёт нерешённую позицию', () => {
  const choices = [recipe('x', [ingredient('Яблоко', 200, 'г', { waste: 0 })])];
  const input = oneDay(answers([member()], { budget: 50, budgetStrict: true }));
  assert.equal(first(engine.generate(input, choices)).entries.length, 0);
  const cheap = { prices: [{ product: 'Яблоко', price: 30, packageAmount: 100, packageUnit: 'г', date }] };
  assert.equal(first(engine.generate(input, choices, cheap)).entries.length, 1);
  const expired = { prices: [{ ...cheap.prices[0], validUntil: '2026-12-27' }] };
  assert.equal(first(engine.generate(input, choices, expired)).entries.length, 0);
});

test('Замена и изменение порций пересчитывают партии и не меняют первоначальный план', () => {
  const choices = [recipe('x'), recipe('y')];
  const input = oneDay(answers());
  const plan = engine.generate(input, choices);
  const saved = plain(plan);
  const slot = first(plan), entry = slot.entries[0];
  const options = engine.alternatives(plan, slot.id, entry.id, input, choices);
  assert.equal(options.length, 1);
  const changed = engine.replace(plan, slot.id, entry.id, options[0].id, input, choices);
  assert.ok(changed);
  const portioned = engine.setPortions(changed, slot.id, changed.slots[0].entries[0].id, { a: 0.5 }, input, choices);
  assert.equal(portioned.batches[0].servings, 0.5);
  assert.deepEqual(plain(plan), saved);
});


test('Подтверждение состава теряет силу после изменения ингредиента, старый ID не подтверждает аллергены', () => {
  const original = recipe('x', [ingredient('Яблоко')]);
  const base = member('a', { allergens: ['арахис'], confirmedRecipeIds: ['x'] });
  assert.equal(first(engine.generate(oneDay(answers([base])), [original])).entries.length, 0);
  const verified = { ...base, confirmedRecipeFingerprints: { x: engine.confirmationFingerprint(original, base) } };
  const input = oneDay(answers([verified]));
  assert.equal(first(engine.generate(input, [original])).entries.length, 1);
  const changed = { ...original, ingredients: [ingredient('Яблоко', 150)] };
  assert.notEqual(engine.fingerprint(original), engine.fingerprint(changed));
  assert.equal(first(engine.generate(input, [changed])).entries.length, 0);
  const changedRequirements = oneDay(answers([{ ...verified, allergens: ['арахис', 'кунжут'] }]));
  assert.equal(first(engine.generate(changedRequirements, [original])).entries.length, 0);
});

test('При частичном охвате дня итоговая цель не помечается выполненной', () => {
  const input = oneDay(answers([member('a', { targets: { fiber: { min: 0, max: 2 } } })]));
  const plan = engine.generate(input, [recipe('x')]);
  const summary = engine.summarize(plan, { answers: input });
  assert.equal(summary.days[0].people[0].targets.fiber.status, 'partial');
  const excessive = engine.summarize(plan, { answers: { ...input, participants: [member('a', { targets: { fiber: { max: 1 } } })] } });
  assert.equal(excessive.days[0].people[0].targets.fiber.status, 'above');
});


test('Закрепления вне новой недели, удалённых участников и приёмов не создают недопустимое расписание', () => {
  const choices = [recipe('x')];
  const base = engine.generate(answers([member('a'), member('b')]), choices);
  base.slots[0].locked = true; base.slots[1].locked = true;
  const previous = plain(base);
  const newInput = answers([member('a')], {}, { startDate: '2026-12-29' });
  const updated = engine.regenerate(newInput, choices, { previousPlan: base });
  assert.notEqual(updated.id, base.id);
  assert.equal(updated.slots.length, 7);
  assert.equal(updated.slots[0].date, '2026-12-29');
  assert.deepEqual(plain(updated.slots[0].entries[0].portions), { a: 1 });
  assert.equal(updated.slots[0].entries[0].locked, true);
  assert.ok(updated.issues.some(issue => issue.code === 'incompatibleLock'));
  assert.ok(updated.needsReview);
  assert.deepEqual(plain(updated.participants.map(member => member.id)), ['a']);
  assert.deepEqual(plain(base), previous);
});

test('Готовая партия без явного подтверждения хранения не переиспользуется и блокирует утверждение при закреплении', () => {
  const choices = [recipe('x')];
  const input = oneDay(answers([member()], { batchCooking: true }));
  const base = engine.generate(input, choices);
  base.batches[0].status = 'cooked';
  base.batches[0].actualServings = 3;
  base.batches[0].availableUntil = date;
  const checked = engine.check(base, input, choices);
  assert.ok(checked.issues.some(issue => issue.code === 'unsafeCookedBatch' && issue.blocking));
  const replan = engine.regenerate(input, choices, { previousPlan: base });
  const current = replan.batches.find(batch => batch.id === first(replan).entries[0].batchId);
  assert.equal(current.status, 'planned');
  base.batches[0].confirmedStorage = true;
  const reused = engine.regenerate(input, choices, { previousPlan: base });
  assert.equal(reused.batches.find(batch => batch.id === first(reused).entries[0].batchId).status, 'cooked');
});

test('Исключение нескольких слов действует внутри названия продукта; известный максимум блокирует', () => {
  const choices = [recipe('x', [ingredient('Несолёное сливочное масло')])];
  const input = oneDay(answers([member('a', { excludeProducts: ['сливочное масло'], confirmedRecipeIds: ['x'] })]));
  assert.equal(first(engine.generate(input, choices)).entries.length, 0);
  const apple = [recipe('apple')];
  const base = engine.generate(oneDay(answers()), apple);
  const withStrict = oneDay(answers([member('a', { targets: { fiber: { max: 1, strict: true } } })]));
  const checked = engine.check(base, withStrict, apple);
  assert.ok(checked.issues.some(issue => issue.code === 'nutritionMaximum' && issue.blocking));
  assert.ok(checked.slots[0].needsReview);
});


test('Вес готовой порции использует только измеренный выход, ручное количество имеет приоритет', () => {
  const measured = recipe('first', [ingredient('Яблоко')], { yieldGrams: 200 });
  const bigger = recipe('second', [ingredient('Яблоко')], { yieldGrams: 400 });
  const unknown = recipe('estimated');
  const person = member('a', { weightGrams: 125 });
  const input = oneDay(answers([person]));
  near(engine.portionFor(person, measured), 1.25);
  near(engine.portionFor(person, engine.catalog([bigger])[0]), 0.625);
  assert.equal(engine.portionFor(person, unknown), null);
  const unresolved = engine.generate(input, [unknown]);
  assert.equal(first(unresolved).entries.length, 0);
  assert.match(first(unresolved).unresolved[0].reason, /подтверждённого выхода/);
  const initial = engine.generate(input, [measured]);
  const slot = first(initial), entry = slot.entries[0];
  near(entry.portions.a, 1.25);
  near(engine.summarize(initial).days[0].peopleById.a.totals.fiber, 1.5);
  const changed = engine.replace(initial, slot.id, entry.id, bigger.id, input, [measured, bigger, unknown]);
  assert.ok(changed);
  near(first(changed).entries[0].portions.a, 0.625);
  const explicit = engine.setPortions(initial, slot.id, entry.id, { a: 0.8 }, input, [measured]);
  const manual = engine.replace(explicit, slot.id, entry.id, unknown.id, input, [measured, bigger, unknown]);
  assert.ok(manual);
  near(first(manual).entries[0].portions.a, 0.8);
  const autoAdd = engine.addEntry(unresolved, first(unresolved).id, measured.id, null, input, [measured, unknown]);
  assert.ok(autoAdd);
  near(first(autoAdd).entries[0].portions.a, 1.25);
});
