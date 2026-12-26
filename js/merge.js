// Слияние двух версий книги (локальной и облачной) по записям.
//
// Раньше синхронизация работала по принципу «последний записавший прав»:
// устройство, которое не успело скачать облако, перезаписывало его своей
// почти пустой книгой — так 24.09.2026 пропали профиль и свой рецепт.
// Теперь при расхождении книги сливаются: записи с одинаковым id — берём
// более свежую по updatedAt, записи, которые есть только с одной стороны, —
// сохраняем. Удалённое помнится в «надгробиях» (recipes.tombstones) и при
// слиянии не воскресает.
//
// Чистые функции: вход — объекты data из snapshot() (ключ хранилища → значение).

const MERGE_KEYS = {
  recipes: "recipes.data", products: "recipes.products", menu: "recipes.menu", seeded: "recipes.seeded",
  tinctures: "recipes.tinctures", canning: "recipes.canning", profiles: "recipes.profiles",
  planner: "recipes.planner", tombstones: "recipes.tombstones"
};

const mgNewer = (a, b) => String((a && a.updatedAt) || "") >= String((b && b.updatedAt) || "") ? a : b;

// Список записей по ключу: объединение, при совпадении — более свежая.
// Порядок: сначала как в локальной версии, затем новое из облака.
function mgMergeList(local, remote, keyOf, dead, resolve = mgNewer) {
  const l = Array.isArray(local) ? local : [];
  const r = Array.isArray(remote) ? remote : [];
  const byKey = new Map(r.map(x => [keyOf(x), x]));
  const out = [];
  const seen = new Set();
  l.forEach(x => {
    const k = keyOf(x);
    if (dead.has(k) || seen.has(k)) return;
    seen.add(k);
    out.push(byKey.has(k) ? resolve(x, byKey.get(k)) : x);
  });
  r.forEach(x => {
    const k = keyOf(x);
    if (dead.has(k) || seen.has(k)) return;
    seen.add(k);
    out.push(x);
  });
  return out;
}

const mgById = x => x && x.id;
const mgUnion = (a, b) => [...new Set([...(a || []), ...(b || [])])];

// Побеждает одна карточка, а снимки состава сохраняются с обоих устройств.
// Номер версии в списке может меняться при слиянии, поэтому текущую
// определяем по id. При одновременной правке результат не зависит от стороны.
function mgMergeRecipe(a, b) {
  if (!a.ingredientVersions && !b.ingredientVersions) return mgNewer(a, b);
  const winner = a.updatedAt === b.updatedAt
    ? ((a.ingredientVersionId || "") >= (b.ingredientVersionId || "") ? a : b)
    : mgNewer(a, b);
  const versions = mgMergeList(a.ingredientVersions, b.ingredientVersions, mgById, new Set(),
    (x, y) => Date.parse(x.at) <= Date.parse(y.at) ? x : y);
  let id = winner.ingredientVersionId;
  // Старый клиент мог заменить состав, скопировав id предыдущей версии.
  const active = versions.find(v => v.id === id);
  if (!active || !sameIngredientVersion(active, winner)) {
    const same = versions.find(v => sameIngredientVersion(v, winner));
    if (same) id = same.id;
    else {
      const saved = originalIngredientSnapshot(winner, 0);
      id = saved.id;
      versions.push(saved);
    }
  }
  versions.sort((x, y) => Date.parse(x.at) - Date.parse(y.at) || (x.id < y.id ? -1 : 1));
  return { ...winner, ingredientVersionId: id, ingredientVersions: versions };
}

// Количество запланированных порций и фактическую готовку можно уточнить
// с разных устройств. Новая строка после удаления имеет иной entryId.
function mgMergeMenuItem(a, b) {
  const newer = (left, right, time) => time(left) > time(right) ? left
    : time(right) > time(left) ? right
    : JSON.stringify(left) >= JSON.stringify(right) ? left : right;
  const byTime = item => String(item.updatedAt || "");
  const base = newer(a, b, byTime);
  if ((a.entryId || null) !== (b.entryId || null)) {
    if (a.entryCreatedAt && b.entryCreatedAt && a.entryCreatedAt !== b.entryCreatedAt) {
      return newer(a, b, item => item.entryCreatedAt);
    }
    return base;
  }
  if (!a.servingsUpdatedAt && !b.servingsUpdatedAt && !a.actualUpdatedAt &&
      !b.actualUpdatedAt && !a.actual && !b.actual) return base;
  const servingsTime = item => item.servingsUpdatedAt || byTime(item);
  const actualTime = item => item.actualUpdatedAt || (item.actual ? byTime(item) : "");
  const servings = newer(a, b, servingsTime);
  const actual = newer(a, b, actualTime);
  const result = { ...base, servings: servings.servings };
  if (servingsTime(servings)) result.servingsUpdatedAt = servingsTime(servings);
  if (actualTime(actual)) result.actualUpdatedAt = actualTime(actual);
  else delete result.actualUpdatedAt;
  if (actual.actual) result.actual = actual.actual;
  else delete result.actual;
  return result;
}

// В старых книгах отметки и заметки хранятся без дат. Удаление
// уступает только явной более поздней правке этой же записи.
function mgSectionItems(local, remote, tomb, deletedRecipes) {
  const times = {};
  function choose(key, left, right) {
    const a = left === undefined ? "" : local.itemUpdatedAt?.[key] || "";
    const b = right === undefined ? "" : remote.itemUpdatedAt?.[key] || "";
    const at = a > b ? a : b;
    if (tomb[key] && at <= tomb[key]) return undefined;
    delete tomb[key];
    if (at) times[key] = at;
    if (left === undefined || a < b) return right;
    if (right === undefined || a > b || !at) return left;
    // При одновременной правке результат одинаков на обоих устройствах.
    return JSON.stringify(left) >= JSON.stringify(right) ? left : right;
  }
  function mergeSet(prefix, left, right) {
    const a = new Set(left), b = new Set(right);
    return mgUnion(right, left).filter(id => !deletedRecipes?.has(id) &&
      choose(prefix + id, a.has(id) || undefined, b.has(id) || undefined));
  }
  function mergeMap(prefix, left = {}, right = {}) {
    const pairs = [];
    for (const id of mgUnion(Object.keys(right), Object.keys(left))) {
      if (deletedRecipes?.has(id)) continue;
      const value = choose(prefix + id, Object.hasOwn(left, id) ? left[id] : undefined,
        Object.hasOwn(right, id) ? right[id] : undefined);
      if (value !== undefined) pairs.push([id, value]);
    }
    return Object.fromEntries(pairs);
  }
  function finish(data) {
    const section = { ...remote, ...local, ...data };
    if (Object.keys(times).length) section.itemUpdatedAt = times;
    else delete section.itemUpdatedAt;
    return section;
  }
  return { mergeSet, mergeMap, finish };
}

function mergeBooks(localData, remoteData) {
  const L = localData || {};
  const R = remoteData || {};
  const tomb = { ...R[MERGE_KEYS.tombstones] };
  for (const [id, at] of Object.entries(L[MERGE_KEYS.tombstones] || {})) {
    if (!tomb[id] || at > tomb[id]) tomb[id] = at;
  }
  // Меню и продукты повторно используют тот же ключ после удаления.
  // Старая метка другого устройства не должна отменить новое добавление.
  // Правка порций или готовки в удалённой строке не считается добавлением.
  for (const side of [L, R]) {
    for (const item of side[MERGE_KEYS.menu] || []) {
      const key = "menu:" + item.recipeId;
      if (tomb[key] && (item.entryCreatedAt || item.updatedAt) > tomb[key]) delete tomb[key];
    }
    for (const product of side[MERGE_KEYS.products] || []) {
      const key = "product:" + product.name;
      if (tomb[key] && product.updatedAt > tomb[key]) delete tomb[key];
    }
  }
  const dead = new Set(Object.keys(tomb));
  const out = { ...R, ...L };

  out[MERGE_KEYS.tombstones] = tomb;

  // Рецепты: если с одной стороны книга ещё не сохранялась (null — только
  // стартовые рецепты), берём другую сторону целиком.
  if (L[MERGE_KEYS.recipes] || R[MERGE_KEYS.recipes]) {
    out[MERGE_KEYS.recipes] = !L[MERGE_KEYS.recipes] ? (R[MERGE_KEYS.recipes] || []).filter(x => !dead.has(x.id))
      : !R[MERGE_KEYS.recipes] ? L[MERGE_KEYS.recipes].filter(x => !dead.has(x.id))
      : mgMergeList(L[MERGE_KEYS.recipes], R[MERGE_KEYS.recipes], mgById, dead, mgMergeRecipe);
  }
  out[MERGE_KEYS.products] = mgMergeList(L[MERGE_KEYS.products], R[MERGE_KEYS.products], x => "product:" + x.name, dead);
  out[MERGE_KEYS.seeded] = mgUnion(L[MERGE_KEYS.seeded], R[MERGE_KEYS.seeded]);
  // У блюда с двух устройств независимо сохраняем свежие порции и готовку.
  out[MERGE_KEYS.menu] = mgMergeList(L[MERGE_KEYS.menu], R[MERGE_KEYS.menu], x => "menu:" + x.recipeId, dead, mgMergeMenuItem)
    .filter(x => !dead.has(x.recipeId));

  const lt = L[MERGE_KEYS.tinctures] || {};
  const rt = R[MERGE_KEYS.tinctures] || {};
  out[MERGE_KEYS.tinctures] = {
    ...rt, ...lt,
    recipes: mgMergeList(lt.recipes, rt.recipes, mgById, dead),
    bottles: mgMergeList(lt.bottles, rt.bottles, mgById, dead)
  };

  const lc = L[MERGE_KEYS.canning] || {};
  const rc = R[MERGE_KEYS.canning] || {};
  const ls = lc.settings || {};
  const rs = rc.settings || {};
  out[MERGE_KEYS.canning] = {
    ...rc, ...lc,
    batches: mgMergeList(lc.batches, rc.batches, mgById, dead),
    settings: { ...rs, ...ls, makerModes: mgMergeList(ls.makerModes, rs.makerModes, mgById, dead) }
  };

  const lp = L[MERGE_KEYS.profiles] || {};
  const rp = R[MERGE_KEYS.profiles] || {};
  const members = mgMergeList(lp.members, rp.members, mgById, dead);
  const personal = mgSectionItems(lp, rp, tomb, dead);
  const favorites = {};
  const notes = {};
  members.forEach(m => {
    favorites[m.id] = personal.mergeSet("favorite:" + m.id + ":", lp.favorites?.[m.id], rp.favorites?.[m.id]);
    notes[m.id] = personal.mergeMap("note:" + m.id + ":", lp.notes?.[m.id], rp.notes?.[m.id]);
  });
  out[MERGE_KEYS.profiles] = personal.finish({ members, favorites, notes });

  const lpl = L[MERGE_KEYS.planner] || {};
  const rpl = R[MERGE_KEYS.planner] || {};
  const shopping = mgSectionItems(lpl, rpl, tomb);
  out[MERGE_KEYS.planner] = shopping.finish({
    checked: shopping.mergeMap("checked:", lpl.checked, rpl.checked),
    pantry: shopping.mergeSet("pantry:", lpl.pantry, rpl.pantry),
    templates: mgMergeList(lpl.templates, rpl.templates, mgById, dead)
      .map(t => ({ ...t, items: (t.items || []).filter(i => !dead.has(i.recipeId)) }))
  });
  return out;
}
