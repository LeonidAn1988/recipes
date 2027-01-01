// Недельное меню хранится отдельно от старой книги, включая отдельный файл Gist.
const weeklyStore = (() => {
  const SHARED = "recipes.weekly.shared.v1";
  const PRIVATE = "recipes.weekly.private.v1";
  const META = "recipes.sync.weekly.v1";
  const FILE = "weekly-plans.json";
  const FORMAT = "recipes-weekly-planner";
  const forbidden = new Set(["__proto__", "prototype", "constructor"]);
  const sections = new Set(["plans", "stock", "prices", "slots", "batches", "entries", "participants"]);
  const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const id = value => typeof value === "string" && value.length > 0 && !forbidden.has(value);
  const number = value => typeof value === "number" && Number.isFinite(value);
  const date = value => typeof value === "string" && Number.isFinite(Date.parse(value));
  const day = value => date(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value).toISOString().slice(0, 10) === value;
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const now = () => new Date().toISOString();
  const empty = () => ({ version: 1, plans: [], activeId: null, stock: [], prices: [], feedback: {}, bought: {}, tombstones: {} });
  const emptyPrivate = () => ({ version: 1, answers: null, draft: null, preferences: {} });
  const emptyMeta = () => ({ enabled: false });
  const prefer = (value, alternative) => value === undefined ? alternative : value;
  const same = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
  };
  function requireValue(condition, section) {
    if (!condition) throw Error("Проверьте данные недельного меню: " + section + ". Исходная копия сохранена.");
  }
  function safe(value, depth = 0) {
    requireValue(depth < 100, "глубина структуры");
    if (value === null || typeof value === "string" || typeof value === "boolean" || number(value)) return;
    requireValue(value && typeof value === "object", "тип поля");
    for (const [k, item] of Object.entries(value)) {
      requireValue(!forbidden.has(k), "имя поля");
      safe(item, depth + 1);
    }
  }
  function rows(value, section) {
    requireValue(Array.isArray(value) && value.every(row => object(row) && id(row.id)) &&
      new Set(value.map(row => row.id)).size === value.length, section);
    return value;
  }
  function portionTotals(plan) {
    const totals = new Map();
    requireValue(Array.isArray(plan.slots), "расписание");
    for (const slot of plan.slots) {
      requireValue(Array.isArray(slot.entries), "блюда");
      for (const entry of slot.entries) {
        requireValue(object(entry.portions) && Object.values(entry.portions).every(amount => number(amount) && amount >= 0), "порции");
        totals.set(entry.batchId, (totals.get(entry.batchId) || 0) + Object.values(entry.portions).reduce((sum, amount) => sum + amount, 0));
      }
    }
    return totals;
  }
  function recountPlan(plan) {
    const totals = portionTotals(plan);
    requireValue(Array.isArray(plan.batches), "партии готовки");
    for (const batch of plan.batches) batch.servings = totals.get(batch.id) || 0;
    return plan;
  }
  function cookedShortage(plan, batchId) {
    const batch = plan?.batches.find(item => item.id === batchId);
    if (!batch || batch.status !== "cooked") return { portions: 0, days: 0 };
    const dates = plan.slots.filter(slot => slot.entries.some(entry => entry.batchId === batchId)).map(slot => Date.parse(slot.date));
    const lastUse = dates.length ? Math.max(...dates) : Date.parse(batch.cookDate);
    return {
      portions: Math.max(0, batch.servings - (batch.actualServings ?? 0)),
      days: Math.max(0, (lastUse - Date.parse(batch.availableUntil || batch.cookDate)) / 86400000)
    };
  }
  function validateBatchActual(batch) {
    if (batch.actual == null) return;
    requireValue(batch.status === "cooked" && typeof validCookActual === "function" &&
      validCookActual(batch.actual) && batch.actual.recipeId === batch.recipeId &&
      number(batch.actualServings) && batch.actualServings >= 0, "фактический состав партии");
  }
  function validatePlan(p) {
    requireValue(object(p) && p.version === 1 && id(p.id) && day(p.startDate) && date(p.createdAt) && date(p.updatedAt) &&
      ["approved", "archived"].includes(p.status), "утверждённый план");
    const participants = rows(p.participants, "участники плана");
    requireValue(participants.every(m => typeof m.name === "string"), "имена участников");
    const memberIds = new Set(participants.map(m => m.id));
    const batches = rows(p.batches, "партии готовки");
    const batchById = new Map(batches.map(b => [b.id, b]));
    const totals = portionTotals(p);
    for (const b of batches) {
      requireValue(id(b.recipeId) && typeof b.recipeTitle === "string" && day(b.cookDate) && number(b.baseServings) &&
        (b.instanceId == null || id(b.instanceId)) &&
        b.baseServings > 0 && number(b.servings) && b.servings >= 0 && Math.abs(b.servings - (totals.get(b.id) || 0)) <= 1e-8 &&
        object(b.snapshot) && ["planned", "cooked"].includes(b.status) &&
        (b.actualServings == null || number(b.actualServings) && b.actualServings >= 0) &&
        (b.availableUntil == null || day(b.availableUntil)), "партия готовки");
      requireValue(Array.isArray(b.snapshot.ingredients) && b.snapshot.ingredients.every(i =>
        object(i) && (i.discardedGrams == null || number(i.discardedGrams) && i.discardedGrams >= 0 &&
          number(i.grams) && i.grams > 0 && i.discardedGrams <= i.grams * (1 + 32 * Number.EPSILON))) && object(b.snapshot.nutrition), "снимок рецепта");
      validateBatchActual(b);
    }
    const slots = rows(p.slots, "расписание");
    const start = Date.parse(p.startDate);
    requireValue(new Set(slots.map(slot => `${slot.date}|${slot.meal}`)).size === slots.length, "уникальность приёма пищи");
    for (const slot of slots) {
      requireValue(day(slot.date) && Date.parse(slot.date) >= start && Date.parse(slot.date) < start + 7 * 86400000 &&
        ["breakfast", "lunch", "dinner", "snack"].includes(slot.meal) && Array.isArray(slot.participantIds) &&
        new Set(slot.participantIds).size === slot.participantIds.length && slot.participantIds.every(member => memberIds.has(member)), "приём пищи");
      for (const e of rows(slot.entries, "блюда")) {
        const batch = batchById.get(e.batchId);
        requireValue(batch && batch.cookDate <= slot.date && object(e.portions) && Object.entries(e.portions).every(([member, amount]) =>
          slot.participantIds.includes(member) && number(amount) && amount >= 0), "порции и связь с партией");
      }
    }
    return p;
  }
  function validateState(value) {
    safe(value);
    requireValue(object(value) && value.version === 1 && Object.keys(empty()).every(key => Object.hasOwn(value, key)), "версия и полнота хранилища");
    const state = { ...empty(), ...value };
    const plans = rows(state.plans, "недельные планы");
    plans.forEach(validatePlan);
    requireValue(state.activeId == null || plans.some(p => p.id === state.activeId), "активная неделя");
    for (const row of rows(state.stock, "запасы")) {
      requireValue(id(row.product) && id(row.unit) && number(row.amount) && row.amount >= 0, "запас продукта");
    }
    for (const row of rows(state.prices, "цены")) {
      requireValue(id(row.product) && id(row.unit) && number(row.amount) && row.amount > 0 && number(row.price) && row.price >= 0, "цена упаковки");
    }
    requireValue(object(state.feedback) && object(state.bought) && object(state.tombstones) &&
      Object.values(state.tombstones).every(date), "закупки, оценки или метки удаления");
    for (const key of Object.keys(state.tombstones)) {
      let path;
      try { path = JSON.parse(key); } catch { path = null; }
      requireValue(Array.isArray(path) && path.length >= 2 && path.length % 2 === 0 && path.every((part, i) =>
        i % 2 ? id(part) : sections.has(part) || ["feedback", "bought"].includes(part)), "метка удаления");
    }
    for (const v of Object.values(state.feedback)) {
      requireValue(object(v) && number(v.rating) && v.rating >= 1 && v.rating <= 5, "оценка блюда");
    }
    for (const v of Object.values(state.bought)) {
      requireValue(typeof v === "boolean" || object(v) && number(v.amount) && v.amount >= 0 && id(v.unit), "отметка покупки");
    }
    return state;
  }
  function validatePrivate(value) {
    safe(value);
    requireValue(object(value) && value.version === 1 && (value.answers == null || object(value.answers)) &&
      (value.draft == null || object(value.draft)) && (value.preferences == null || object(value.preferences)), "личные настройки");
    if (Array.isArray(value.draft?.batches)) value.draft.batches.forEach(validateBatchActual);
    return { ...emptyPrivate(), ...value };
  }
  function read(key, fallback, validate = value => value) {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback() : validate(JSON.parse(raw));
  }
  function getState() { return read(SHARED, empty, validateState); }
  function getPrivate() { return read(PRIVATE, emptyPrivate, validatePrivate); }
  function getMeta() { return read(META, emptyMeta); }
  function notify() {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("weekly-store-change"));
  }
  function result(action) {
    try { return { ok: true, ...action() }; }
    catch (error) { return { ok: false, error: error.message || String(error) }; }
  }
  // При изменении двух локальных разделов откатываем уже выполненную запись при сбое.
  function write(values, expected = {}) {
    const applied = [];
    try {
      for (const [key, value] of Object.entries(values)) {
        const before = localStorage.getItem(key);
        if (Object.hasOwn(expected, key) && before !== expected[key]) throw Error("Данные изменились в другой вкладке. Повторите действие.");
        const encoded = value === null ? null : JSON.stringify(value);
        if (before === encoded) continue;
        if (encoded === null) localStorage.removeItem(key); else localStorage.setItem(key, encoded);
        applied.push({ key, before, encoded });
      }
    } catch (error) {
      for (const { key, before, encoded } of applied.reverse()) {
        if (localStorage.getItem(key) !== encoded) continue;
        if (before === null) localStorage.removeItem(key); else localStorage.setItem(key, before);
      }
      throw error;
    }
  }
  const scalar = value => value === null || typeof value === "string" || typeof value === "boolean" || number(value);
  const scalars = (source, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(source, k) && scalar(source[k])).map(k => [k, source[k]]));
  const strings = value => Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
  function publicSnapshot(snapshot) {
    const metrics = ["kcal", "protein", "fat", "carbs", "fiber"];
    return {
      ...scalars(snapshot, ["baseServings", "measuredPerServingGrams", "activeMinutes", "totalMinutes", "family"]),
      mealTypes: strings(snapshot.mealTypes), devices: strings(snapshot.devices),
      ingredients: snapshot.ingredients.map(i => scalars(i, ["category", "name", "product", "amount", "unit", "grams", "grossGrams", "discardedGrams", "known", "byTaste"])),
      nutrition: { ...scalars(snapshot.nutrition, [...metrics, "complete", "fiberComplete"]),
        ...(object(snapshot.nutrition.known) ? { known: scalars(snapshot.nutrition.known, metrics) } : {}) }
    };
  }
  function publicPlan(p) {
    const slots = p.slots.map(slot => ({ ...scalars(slot, ["id", "date", "meal", "locked"]), participantIds: slot.participantIds, unresolved: [],
      needsReview: Boolean(slot.needsReview || slot.unresolved?.length || slot.participantIds.some(member => !slot.entries.some(entry => entry.portions[member] > 0))),
      entries: slot.entries.map(e => ({ ...scalars(e, ["id", "batchId", "locked", "manual"]), portions: e.portions, reasons: [] })) }));
    return {
      ...scalars(p, ["version", "id", "startDate", "createdAt", "updatedAt", "status", "seed"]),
      needsReview: Boolean(p.needsReview || p.issues?.length || slots.some(slot => slot.needsReview)),
      ...(Array.isArray(p.shoppingDays) ? { shoppingDays: p.shoppingDays.filter(day => Number.isInteger(day) && day >= 0 && day < 7) } : {}), issues: [],
      participants: p.participants.map(m => scalars(m, ["id", "name"])),
      slots,
      batches: p.batches.map(b => ({ ...scalars(b, ["id", "instanceId", "recipeId", "recipeTitle", "cookDate", "baseServings", "servings", "status", "actualServings", "availableUntil", "confirmedStorage"]),
        snapshot: publicSnapshot(b.snapshot), ...(b.actual == null ? {} : { actual: publicCookActual(b.actual) }) }))
    };
  }
  // Токен ревизии учитывает содержимое плана. При слиянии чужих изменений
  // updatedAt может совпасть с прежней локальной датой, даже когда данные изменились.
  function revision(plan) {
    if (!plan) return null;
    function ordered(value) {
      if (Array.isArray(value)) return value.map(ordered);
      if (!object(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
    }
    const text = JSON.stringify(ordered(publicPlan(plan)));
    let hash = 14695981039346656037n;
    for (let i = 0; i < text.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 1099511628211n);
    return `${text.length}:${hash.toString(16)}`;
  }
  function publicState(state) {
    return { version: 1, plans: state.plans.map(publicPlan), activeId: null,
      stock: state.stock.map(row => scalars(row, ["id", "product", "amount", "unit", "expiresAt", "expiresOn", "verifiedAt", "updatedAt"])),
      prices: state.prices.map(row => scalars(row, ["id", "product", "amount", "unit", "price", "store", "date", "asOf", "validUntil", "updatedAt"])),
      feedback: Object.fromEntries(Object.entries(state.feedback).map(([k, v]) => [k, scalars(v, ["rating", "updatedAt"])])),
      bought: Object.fromEntries(Object.entries(state.bought).map(([k, v]) => [k, object(v) ? scalars(v, ["amount", "unit", "updatedAt"]) : v])),
      tombstones: state.tombstones };
  }
  function retainLocal(publicValue, currentPublic, currentValue) {
    if (same(publicValue, currentPublic) && currentValue !== undefined) return copy(currentValue);
    if (!publicValue || !currentPublic || !currentValue || typeof publicValue !== "object") return copy(publicValue);
    if (Array.isArray(publicValue)) {
      if (!publicValue.every(row => object(row) && id(row.id)) || !Array.isArray(currentPublic)) return copy(publicValue);
      const publicById = new Map(currentPublic.map(row => [row.id, row]));
      const localById = new Map(currentValue.map(row => [row.id, row]));
      return publicValue.map(row => retainLocal(row, publicById.get(row.id), localById.get(row.id)));
    }
    if (!object(currentPublic) || !object(currentValue)) return copy(publicValue);
    return Object.fromEntries(Object.entries(publicValue).map(([k, v]) => [k, retainLocal(v, currentPublic[k], currentValue[k])]));
  }
  function chooseActive(state, ...candidates) {
    state.activeId = candidates.find(candidate => state.plans.some(p => p.id === candidate)) || null;
    return state;
  }
  function recordPaths(state) {
    const paths = new Set();
    function walk(value, path) {
      if (!object(value)) return;
      for (const [key, child] of Object.entries(value)) {
        if (sections.has(key) && Array.isArray(child)) {
          for (const row of child) {
            const next = [...path, key, row.id];
            paths.add(JSON.stringify(next));
            walk(row, next);
          }
        } else if (["feedback", "bought"].includes(key) && object(child)) {
          for (const item of Object.keys(child)) paths.add(JSON.stringify([...path, key, item]));
        }
      }
    }
    walk(state, []);
    return paths;
  }
  function withTombstones(before, after) {
    const next = recordPaths(after);
    const tombstones = { ...after.tombstones };
    for (const key of recordPaths(before)) if (!next.has(key)) tombstones[key] = now();
    for (const key of next) delete tombstones[key];
    return { ...after, tombstones };
  }
  let previousAction = null;
  let timer = null;
  let syncRunning = null;
  let runtimeState = "idle";
  let message = "";
  const credentials = () => ({ gistId: localStorage.getItem("recipes.sync.gistId"), token: localStorage.getItem("recipes.sync.token") });
  const configured = () => Boolean(credentials().token && credentials().gistId);
  function schedule() {
    if (!getMeta().enabled || !configured() || typeof setTimeout === "undefined") return;
    clearTimeout(timer);
    timer = setTimeout(() => sync(), 1500);
  }
  function saveShared(change) {
    return result(() => {
      const raw = localStorage.getItem(SHARED);
      const before = getState();
      const state = validateState(withTombstones(before, change(copy(before))));
      if (same(before, state)) return {};
      write({ [SHARED]: state }, { [SHARED]: raw });
      previousAction = { raw, after: JSON.stringify(state), before };
      notify();
      schedule();
      return {};
    });
  }
  function savePrivate(patch) {
    return result(() => {
      requireValue(object(patch), "личные настройки");
      const raw = localStorage.getItem(PRIVATE);
      const value = validatePrivate(copy({ ...getPrivate(), ...patch, version: 1 }));
      write({ [PRIVATE]: value }, { [PRIVATE]: raw });
      notify();
      return {};
    });
  }
  function savePlan(plan, { activate = true, expectedUpdatedAt, expectedRevision } = {}) {
    let saved;
    const outcome = saveShared(state => {
      const i = state.plans.findIndex(p => p.id === plan.id);
      const current = i === -1 ? null : state.plans[i];
      requireValue(expectedRevision === undefined || revision(current) === expectedRevision, "план изменился на другом устройстве; откройте актуальную версию");
      requireValue(expectedUpdatedAt === undefined || (current?.updatedAt || null) === expectedUpdatedAt, "план изменился на другом устройстве; откройте актуальную версию");
      const updatedAt = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString();
      saved = validatePlan(recountPlan({ ...copy(plan), updatedAt }));
      if (i === -1) state.plans.push(saved); else state.plans[i] = saved;
      if (activate) state.activeId = saved.id;
      return state;
    });
    return outcome.ok ? { ...outcome, plan: copy(saved) } : outcome;
  }
  function attachCookResult(target, actual, { answers = null, recipes = null, context = {} } = {}) {
    const outcome = result(() => {
      const snapshot = publicCookActual(actual);
      requireValue(snapshot && target?.kind === "week", "фактический состав и выбранная неделя");
      if (target.scope === "draft") {
        const raw = localStorage.getItem(PRIVATE);
        const privateValue = getPrivate();
        const record = weeklyPlanner.recordCookActual(privateValue.draft, target, snapshot, answers, recipes, context);
        if (record.unchanged) return record;
        const value = validatePrivate({ ...privateValue, draft: record.plan });
        write({ [PRIVATE]: value }, { [PRIVATE]: raw });
        notify();
        return { plan: copy(record.plan) };
      }
      const current = getState().plans.find(plan => plan.id === target.planId);
      const record = weeklyPlanner.recordCookActual(current, target, snapshot, answers, recipes, context);
      if (record.unchanged) return record;
      return savePlan(record.plan, { activate: false, expectedRevision: revision(current) });
    });
    return outcome;
  }
  function deletePlan(planId) { return saveShared(state => chooseActive({ ...state, plans: state.plans.filter(p => p.id !== planId) }, state.activeId)); }
  function setActive(planId) { return saveShared(state => ({ ...state, activeId: planId })); }
  function update(patch) {
    return saveShared(state => {
      requireValue(object(patch) && Object.keys(patch).every(k => ["stock", "prices", "feedback", "bought"].includes(k)), "раздел обновления");
      return { ...state, ...patch };
    });
  }
  function undo() {
    return result(() => {
      requireValue(previousAction && localStorage.getItem(SHARED) === previousAction.after, "последняя правка уже изменилась");
      const state = validateState(withTombstones(getState(), previousAction.before));
      write({ [SHARED]: state }, { [SHARED]: previousAction.after });
      previousAction = null;
      notify();
      schedule();
      return {};
    });
  }
  function mergeValues(left, right, base, context, path = []) {
    if (same(left, right)) return copy(left);
    if (context.hasBase) {
      if (same(left, base)) return copy(right);
      if (same(right, base)) return copy(left);
    } else {
      const marker = JSON.stringify(path);
      if (left === undefined && !context.leftTombstones?.[marker]) return copy(right);
      if (right === undefined && !context.rightTombstones?.[marker]) return copy(left);
    }
    const field = path[path.length - 1];
    if (field === "actual" || (path[path.length - 2] === "batches" && object(left) && object(right) &&
        left.actual && right.actual && !same(left.actual, right.actual))) return conflict(left, right, context, path);
    if (field === "updatedAt" && date(left) && date(right)) return Date.parse(left) >= Date.parse(right) ? left : right;
    if (sections.has(field) && Array.isArray(left) && Array.isArray(right) && (!context.hasBase || Array.isArray(base) || base === undefined)) {
      const l = new Map(left.map(row => [row.id, row]));
      const r = new Map(right.map(row => [row.id, row]));
      const b = new Map((base || []).map(row => [row.id, row]));
      return [...new Set([...l.keys(), ...r.keys()])].map(key => mergeValues(l.get(key), r.get(key), b.get(key), context, [...path, key])).filter(row => row !== undefined);
    }
    if (object(left) && object(right) && (!context.hasBase || object(base) || base === undefined)) {
      const out = {};
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        const value = mergeValues(left[key], right[key], base?.[key], context, [...path, key]);
        if (value !== undefined) out[key] = value;
      }
      return out;
    }
    return conflict(left, right, context, path);
  }
  function conflict(left, right, context, path) {
    const id = JSON.stringify(path);
    const choice = context.choices[id];
    if (choice === "remote") return copy(right);
    if (choice === "local") return copy(left);
    context.conflicts.push({ id, path: path.join(" / "), local: copy(left) ?? null, remote: copy(right) ?? null });
    return copy(left);
  }
  function mergeStates(left, right, base = null, choices = {}) {
    const context = { hasBase: base !== null, leftTombstones: left.tombstones, rightTombstones: right.tombstones, choices, conflicts: [] };
    const omitMetadata = state => ({ ...state, activeId: null, tombstones: {} });
    const state = mergeValues(omitMetadata(left), omitMetadata(right), base === null ? undefined : omitMetadata(base), context);
    const markers = { ...left.tombstones };
    for (const [key, value] of Object.entries(right.tombstones)) {
      if (!markers[key] || Date.parse(value) > Date.parse(markers[key])) markers[key] = value;
    }
    state.tombstones = markers;
    // Независимое редактирование партии и её распределения иногда создаёт
    // несовместимые ссылки. В этом случае пользователь выбирает целый план.
    for (let i = 0; i < state.plans.length; i++) {
      const plan = state.plans[i];
      const l = left.plans.find(p => p.id === plan.id);
      const r = right.plans.find(p => p.id === plan.id);
      try {
        validatePlan(recountPlan(plan));
        // Порции партии — производное от распределения в расписании. Две
        // независимые правки разных приёмов объединяются без ложного конфликта.
        context.conflicts = context.conflicts.filter(c => {
          const path = JSON.parse(c.id);
          return !(path[0] === "plans" && path[1] === plan.id && path[2] === "batches" && path[4] === "servings");
        });
        for (const batch of plan.batches) {
          const merged = cookedShortage(plan, batch.id);
          const a = cookedShortage(l, batch.id);
          const b = cookedShortage(r, batch.id);
          requireValue(merged.portions <= Math.max(a.portions, b.portions) + 1e-8 && merged.days <= Math.max(a.days, b.days), "конфликт остатка готового блюда");
        }
      } catch {
        const path = ["plans", plan.id];
        context.conflicts = context.conflicts.filter(c => !c.id.startsWith(JSON.stringify(path).slice(0, -1) + ","));
        const replacement = conflict(l, r, context, path);
        if (replacement === undefined) { state.plans.splice(i, 1); i--; } else state.plans[i] = replacement;
      }
    }
    // Если целая неделя уже была выбрана при конфликте связанных записей,
    // не пытаемся смешивать её дочерние элементы при разрешении остальных.
    for (const [key, choice] of Object.entries(choices)) {
      const path = JSON.parse(key);
      if (path.length !== 2 || path[0] !== "plans") continue;
      const original = (choice === "local" ? left : right).plans.find(p => p.id === path[1]);
      const i = state.plans.findIndex(p => p.id === path[1]);
      if (i >= 0 && original) state.plans[i] = original;
      else if (i >= 0) state.plans.splice(i, 1);
      else if (original) state.plans.push(original);
      context.conflicts = context.conflicts.filter(c => c.id !== key && !c.id.startsWith(key.slice(0, -1) + ","));
    }
    for (const key of recordPaths(state)) delete state.tombstones[key];
    return { state: validateState(chooseActive(state, left.activeId, right.activeId)), conflicts: context.conflicts };
  }
  function mergePrivate(left, right, choices = {}) {
    const context = { hasBase: false, choices, conflicts: [] };
    const value = mergeValues(left, right, undefined, context, ["private"]);
    return { privateValue: validatePrivate(value), conflicts: context.conflicts };
  }
  function exportData({ includePrivate = false } = {}) {
    const state = getState();
    return { format: FORMAT, version: 1, exportedAt: now(),
      shared: includePrivate ? state : { ...publicState(state), activeId: state.activeId },
      ...(includePrivate ? { private: getPrivate() } : {}) };
  }
  function inspectData(value) {
    requireValue(object(value) && value.format === FORMAT && value.version === 1 && date(value.exportedAt), "формат файла");
    return { shared: validateState(value.shared), privateValue: value.private === undefined ? null : validatePrivate(value.private) };
  }
  function reconcile(operation, choices) {
    const local = operation.local;
    const remote = operation.remote;
    const cloud = operation.kind === "sync";
    const publicOnly = cloud || operation.publicOnly;
    const left = publicOnly ? publicState(local) : local;
    const right = operation.publicOnly ? publicState(remote) : remote;
    const merged = mergeStates(left, right, operation.base, choices);
    if (publicOnly) {
      const recent = cloud ? merged.state.plans.filter(p => p.status === "approved").sort((a, b) => b.startDate.localeCompare(a.startDate)).map(p => p.id) : [];
      merged.state = validateState(chooseActive(retainLocal(merged.state, left, local), local.activeId, remote.activeId, ...recent));
    }
    if (operation.incomingPrivate) {
      if (operation.localPrivateRaw === null) merged.privateValue = operation.incomingPrivate;
      else {
        const pm = mergePrivate(operation.localPrivate, operation.incomingPrivate, choices);
        merged.privateValue = pm.privateValue;
        merged.conflicts.push(...pm.conflicts);
      }
    }
    return merged;
  }
  function operationFor(kind, remote, base = null, incomingPrivate = null) {
    const localRaw = localStorage.getItem(SHARED);
    const localPrivateRaw = incomingPrivate ? localStorage.getItem(PRIVATE) : null;
    return { kind, local: localRaw === null ? empty() : validateState(JSON.parse(localRaw)), localRaw, remote, base, incomingPrivate,
      ...(incomingPrivate ? { localPrivate: localPrivateRaw === null ? emptyPrivate() : validatePrivate(JSON.parse(localPrivateRaw)), localPrivateRaw } : {}) };
  }
  let pending = null;
  function finishMerge(operation, merged, meta) {
    const values = { [SHARED]: merged.state };
    const expected = { [SHARED]: operation.localRaw };
    if (merged.privateValue) {
      values[PRIVATE] = merged.privateValue;
      expected[PRIVATE] = operation.localPrivateRaw;
    }
    if (meta) values[META] = meta;
    write(values, expected);
    if (operation.kind === "import" && !same(operation.local, merged.state)) {
      previousAction = { raw: operation.localRaw, after: JSON.stringify(merged.state), before: operation.local };
    }
    pending = null;
    notify();
  }
  function holdConflict(operation, merged, choices = {}) {
    const conflictState = { operation, choices, conflicts: merged.conflicts };
    write({ [META]: { ...getMeta(), pending: conflictState } });
    pending = conflictState;
    runtimeState = "conflict";
    message = "Найдены различающиеся записи. Выберите сохранённые значения.";
    notify();
    return { ok: false, conflicts: copy(merged.conflicts) };
  }
  function currentPending() { return pending || getMeta().pending || null; }
  // Подготовка без записи. Главная книга и неделя попадут в один пакет
  // localStorage, но разные ключи и разные каналы синхронизации сохраняются.
  function stageBookRestore(data, ids) {
    if (currentPending()) throw Error("Сначала разрешите расхождения в разделе «Неделя».");
    const incoming = inspectData(copy(data));
    const remap = object => {
      if (!object || typeof object !== "object") return;
      if (ids.has(object.recipeId)) object.recipeId = ids.get(object.recipeId);
      for (const value of Object.values(object)) remap(value);
    };
    remap(incoming.shared);
    remap(incoming.privateValue);
    if (ids.size) incoming.shared.feedback = Object.fromEntries(
      Object.entries(incoming.shared.feedback).map(([id, value]) => [ids.get(id) || id, value]));
    const op = operationFor("import", incoming.shared, null, incoming.privateValue);
    op.publicOnly = incoming.privateValue === null;
    const merged = reconcile(op, {});
    if (merged.conflicts.length) throw Error("У недельного плана есть другая версия. Сверьте её в «Неделе» или загрузите книгу без недельных планов.");
    return { [SHARED]: JSON.stringify(merged.state),
      ...(merged.privateValue ? { [PRIVATE]: JSON.stringify(merged.privateValue) } : {}) };
  }
  function bookRestored() {
    previousAction = null;
    notify();
    try { schedule(); } catch { /* План сохранён локально. */ }
  }
  function importData(data, { includePrivate = true } = {}) {
    return result(() => {
      const incoming = inspectData(typeof data === "string" ? JSON.parse(data) : data);
      const operation = operationFor("import", incoming.shared, null, includePrivate ? incoming.privateValue : null);
      operation.publicOnly = !includePrivate || incoming.privateValue === null;
      const merged = reconcile(operation, {});
      if (merged.conflicts.length) return holdConflict(operation, merged);
      const meta = { ...getMeta() }; delete meta.pending;
      finishMerge(operation, merged, meta);
      schedule();
      return {};
    });
  }
  function resolveConflict(conflictId, choice) {
    return result(() => {
      requireValue(["local", "remote"].includes(choice), "выбор версии");
      const selected = currentPending();
      requireValue(selected && selected.conflicts.some(c => c.id === conflictId), "конфликт");
      let operation = selected.operation;
      if (localStorage.getItem(SHARED) !== operation.localRaw ||
        (operation.incomingPrivate && localStorage.getItem(PRIVATE) !== operation.localPrivateRaw)) {
        const fresh = operationFor(operation.kind, operation.remote, operation.base, operation.incomingPrivate);
        fresh.gistId = operation.gistId;
        fresh.publicOnly = operation.publicOnly;
        const retry = reconcile(fresh, {});
        if (retry.conflicts.length) return holdConflict(fresh, retry);
        operation = fresh;
      }
      const choices = { ...selected.choices, [conflictId]: choice };
      const merged = reconcile(operation, choices);
      if (merged.conflicts.length) return holdConflict(operation, merged, choices);
      const meta = { ...getMeta() }; delete meta.pending;
      if (operation.kind === "sync") {
        meta.gistId = operation.gistId;
        meta.base = operation.remote;
        delete meta.receipt;
      }
      finishMerge(operation, merged, meta);
      runtimeState = "idle";
      message = "";
      notify();
      schedule();
      return {};
    });
  }
  function getStatus() {
    const meta = getMeta();
    const conflict = currentPending();
    const enabled = Boolean(meta.enabled);
    let state = runtimeState;
    if (conflict) state = "conflict";
    else if (!enabled) state = "off";
    else if (!configured()) state = "error";
    else if (runtimeState !== "syncing" && runtimeState !== "error" &&
      (meta.gistId !== credentials().gistId || !same(publicState(getState()), meta.base))) state = "pending";
    return { enabled, configured: configured(), state, conflicts: copy(conflict?.conflicts || []),
      message: conflict ? "Найдены различающиеся записи." : enabled && !configured() ? "Сначала подключите семейное облако книги." : message };
  }
  function setSyncEnabled(enabled) {
    return result(() => {
      requireValue(typeof enabled === "boolean", "разрешение синхронизации");
      write({ [META]: { ...getMeta(), enabled } });
      if (!enabled) clearTimeout(timer);
      runtimeState = enabled ? "idle" : "off";
      message = "";
      notify();
      if (enabled) schedule();
      return {};
    });
  }
  const unique = () => typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  async function github(connection, options) {
    const url = "https://api.github.com/gists/" + encodeURIComponent(connection.gistId);
    const response = await fetch(url, { ...options, cache: "no-store", headers: {
      Accept: "application/vnd.github+json", Authorization: "Bearer " + connection.token,
      ...(options?.body ? { "Content-Type": "application/json" } : {}), ...options?.headers
    } });
    if (!response.ok) {
      const error = Error("Семейное облако ответило ошибкой " + response.status + ".");
      error.status = response.status;
      throw error;
    }
    return { gist: await response.json(), etag: response.headers?.get("etag") || null };
  }
  async function readRemote(connection) {
    const { gist, etag } = await github(connection);
    if (gist?.public !== false || !gist.files || !gist.files["recipes-book.json"]) throw Error("Синхронизация требует существующий семейный Gist с ограниченным доступом.");
    const file = gist.files[FILE];
    if (!file) return { state: empty(), revision: null, receipts: {}, etag };
    let content = file.content;
    if (file.truncated) {
      const rawUrl = new URL(file.raw_url);
      if (rawUrl.protocol !== "https:" || rawUrl.hostname !== "gist.githubusercontent.com") throw Error("Неверный адрес файла облака.");
      const response = await fetch(rawUrl.href, { cache: "no-store", credentials: "omit" });
      if (!response.ok) throw Error("Не удалось прочитать полный недельный план.");
      content = await response.text();
    }
    const data = JSON.parse(content);
    requireValue(object(data) && data.format === FORMAT + "-sync" && data.version === 1 && id(data.revision) &&
      object(data.receipts) && Object.values(data.receipts).every(id), "формат облачного файла");
    safe(data.receipts);
    return { state: validateState(publicState(validateState(data.shared))), revision: data.revision, receipts: data.receipts, etag };
  }
  function connected(connection) { return getMeta().enabled && same(credentials(), connection); }
  async function doSync() {
    const connection = credentials();
    if (!getMeta().enabled || !configured()) return { ok: false, error: "Подключите семейное облако и разрешите синхронизацию недели." };
    if (currentPending()) return { ok: false, conflicts: copy(currentPending().conflicts) };
    runtimeState = "syncing"; message = ""; notify();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await readRemote(connection);
        if (!connected(connection)) throw Error("Подключение семейного облака изменилось.");
        const meta = getMeta();
        if (currentPending()) return { ok: false, conflicts: copy(currentPending().conflicts) };
        const matching = meta.gistId === connection.gistId;
        const receipt = matching ? meta.receipt : null;
        const lost = receipt && remote.receipts[receipt.writer] !== receipt.id;
        // Повторно объединяем параллельно перезаписанную отправку с её
        // исходной версией. Метки receipt переходят с каждой новой ревизией.
        const base = lost ? receipt.previousBase : matching ? meta.base || null : null;
        const operation = operationFor("sync", remote.state, base);
        operation.gistId = connection.gistId;
        const merged = reconcile(operation, {});
        if (merged.conflicts.length) return holdConflict(operation, merged);
        const candidate = publicState(merged.state);
        const nextMeta = { ...meta, gistId: connection.gistId, base: remote.state };
        delete nextMeta.pending;
        if (lost || !matching) delete nextMeta.receipt;
        // Сначала локально сохраняем объединённый план. Даже при сетевой
        // ошибке не придётся терять уже полученные изменения.
        finishMerge(operation, merged, nextMeta);
        if (same(candidate, remote.state)) {
          runtimeState = "ok"; message = "Недельный план синхронизирован."; notify();
          return { ok: true };
        }
        const latest = await readRemote(connection);
        if (!connected(connection)) throw Error("Подключение семейного облака изменилось.");
        if (latest.revision !== remote.revision || !same(latest.state, remote.state) || !same(candidate, publicState(getState()))) continue;
        const writer = nextMeta.writer || unique();
        const revision = unique();
        const receiptMeta = { ...nextMeta, writer, receipt: { writer, id: revision, previousBase: remote.state } };
        write({ [META]: receiptMeta });
        const content = JSON.stringify({ format: FORMAT + "-sync", version: 1, revision,
          receipts: { ...latest.receipts, [writer]: revision }, shared: candidate });
        // PATCH только одного файла: старая книга и прочие файлы Gist остаются
        // вне запроса. GitHub возвращает слабый ETag W/…, который нельзя применять
        // в If-Match. Для него остаются проверка ревизии и контроль доставки.
        const strongEtag = latest.etag && !latest.etag.startsWith("W/") ? latest.etag : null;
        try {
          await github(connection, { method: "PATCH", body: JSON.stringify({ files: { [FILE]: { content } } }),
            ...(strongEtag ? { headers: { "If-Match": strongEtag } } : {}) });
        } catch (error) {
          if (error.status === 409 || error.status === 412) continue;
          throw error;
        }
        if (!connected(connection)) throw Error("Подключение семейного облака изменилось.");
        const confirmed = await readRemote(connection);
        if (confirmed.receipts[writer] !== revision) continue;
        const currentMeta = getMeta();
        if (!connected(connection)) throw Error("Подключение семейного облака изменилось.");
        write({ [META]: { ...currentMeta, base: candidate } });
        if (!same(candidate, publicState(getState())) || confirmed.revision !== revision) continue;
        runtimeState = "ok"; message = "Недельный план синхронизирован."; notify();
        return { ok: true };
      }
      throw Error("Облако изменяется на другом устройстве. Повторите синхронизацию.");
    } catch (error) {
      runtimeState = "error"; message = error.message || String(error); notify();
      return { ok: false, error: message };
    }
  }
  function sync() {
    if (syncRunning) return syncRunning;
    clearTimeout(timer);
    const localLock = typeof navigator !== "undefined" && navigator.locks;
    syncRunning = (localLock ? localLock.request("recipes-weekly-sync", doSync) : doSync()).finally(() => { syncRunning = null; });
    return syncRunning;
  }
  function validateTransferSection(key, value) {
    return key === SHARED ? validateState(value) : validatePrivate(value);
  }
  function mergeTransferSection(key, local, incoming) {
    if (local === undefined) return { value: incoming, conflicts: [] };
    const merged = key === SHARED ? mergeStates(validateState(local), validateState(incoming)) : mergePrivate(validatePrivate(local), validatePrivate(incoming));
    return { value: merged.state || merged.privateValue, conflicts: merged.conflicts };
  }
  if (typeof window !== "undefined") {
    const refresh = () => { try { schedule(); } catch { /* Повреждённая копия остаётся доступной для восстановления. */ } };
    window.addEventListener("storage", event => {
      if ([SHARED, PRIVATE, META, "recipes.sync.token", "recipes.sync.gistId"].includes(event.key)) {
        pending = null;
        previousAction = null;
        notify();
        if (["recipes.sync.token", "recipes.sync.gistId"].includes(event.key)) refresh();
      }
    });
    window.addEventListener("online", refresh);
    window.addEventListener("pageshow", refresh);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refresh();
    });
  }
  return { getState, getPrivate, getStatus, inspectData, stageBookRestore, bookRestored, revision, savePrivate, savePlan, attachCookResult, deletePlan, setActive, update, undo, exportData, importData,
    sync, setSyncEnabled, resolveConflict, keys: { shared: SHARED, private: PRIVATE }, validateTransferSection, mergeTransferSection };
})();
