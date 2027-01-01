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
  if (servings.menuDate) result.menuDate = servings.menuDate;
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
  const canningSettings = { ...rs, ...ls, makerModes: mgMergeList(ls.makerModes, rs.makerModes, mgById, dead) };
  // Старый выбор объёма не подтверждает стандарт Mason на другом устройстве.
  if (Object.hasOwn(ls, "jarId") && !Object.hasOwn(ls, "jarStandard")) delete canningSettings.jarStandard;
  out[MERGE_KEYS.canning] = {
    ...rc, ...lc,
    batches: mgMergeList(lc.batches, rc.batches, mgById, dead),
    settings: canningSettings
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

// Остаток, заданный вручную, и нажатие «взяли банку» — разные операции.
// Для кнопок запоминаем только идентификатор движения и его направление.
// Повторная доставка после потери связи не должна списать эту банку ещё раз.
function journalMove(batch, delta) {
  const prior = batch.stockChanges || {};
  batch.stockChanges = { ...prior, [newId("jar")]: delta };
  batch.left += delta;
}

function journalStock(base, local, remote) {
  if (!base || base.jars !== local.jars || base.jars !== remote.jars ||
      base.stockRevision !== local.stockRevision || base.stockRevision !== remote.stockRevision) return null;
  const old = base.stockChanges || {};
  const moves = { ...old };
  for (const side of [local, remote]) {
    const changes = side.stockChanges || {};
    if (Object.keys(old).some(id => changes[id] !== old[id])) return null;
    let left = base.left;
    for (const [id, delta] of Object.entries(changes)) {
      if ((delta !== 1 && delta !== -1) || (Object.hasOwn(moves,id) && moves[id] !== delta)) return null;
      if (!Object.hasOwn(old,id)) left += delta;
      moves[id] = delta;
    }
    if (left !== side.left) return null;
  }
  let left = base.left;
  for (const id of Object.keys(moves)) if (!Object.hasOwn(old,id)) left += moves[id];
  if (!Number.isSafeInteger(left) || left < 0 || left > base.jars) return null;
  return { ...base, left, stockChanges:moves };
}

// Три версии журналов. В отличие от остальных разделов, одна отметка
// или исправление текста не должны заменять всю карточку. Связанные поля
// сверяем вместе, например время и температуру одного режима.
// Отсутствие строки без явной метки удаления не удаляет её с другого устройства.
function mergeJournalSections(out, local, cloud, ancestor, choose, equal) {
  const {tinctures:tn,canning:cn,tombstones:deleted} = MERGE_KEYS;
  const tomb = { ...cloud[deleted], ...out[deleted] };
  const withoutTime = row => Object.fromEntries(Object.entries(row || {}).filter(([k])=>k!=="updatedAt"));
  const pick = (row, keys) => Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
  function combine(type, left, right, base, units) {
    const result = {};
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    keys.delete("updatedAt");
    function group(fields) {
      fields.forEach(k=>keys.delete(k));
      const a=pick(left,fields), b=pick(right,fields), prev=base && pick(base,fields);
      if (equal(a,b)) return b;
      // Старый клиент мог вообще не знать эти настройки. При намеренном
      // сбросе интерфейс записывает пустые строки, а не убирает ключи.
      if (type==="settings" && (!Object.keys(a).length || !Object.keys(b).length)) return {...a,...b};
      if (prev && equal(prev,a)) return b;
      if (prev && equal(prev,b)) return a;
      if (!prev && !Object.keys(a).length) return b;
      if (!prev && !Object.keys(b).length) return a;
      if (type==="batches" && fields.includes("left")) {
        const stock = journalStock(prev,a,b);
        if (stock) return stock;
      }
      return choose({type, key:fields[0], row:left, local:a, cloud:b});
    }
    for (const fields of units) Object.assign(result,group(fields));
    for (const key of keys) Object.assign(result,group([key]));
    const at = [left.updatedAt, right.updatedAt].filter(Boolean).sort().pop();
    if (at) result.updatedAt=at;
    return result;
  }

  function records(type, a, b, prev, units) {
    const map = list => new Map((list || []).map(x=>[x.id,x]));
    const l=map(a), r=map(b), base=map(prev);
    const rows=[];
    for (const id of new Set([...r.keys(), ...l.keys()])) {
      const left=l.get(id), right=r.get(id), before=base.get(id);
      let value;
      if (left && right) {
        value=equal(left,right) ? right : combine(type,left,right,before,units);
        if (equal(value,left)) value=left;
        else if (equal(value,right)) value=right;
      } else {
        const survivor=left||right;
        const removed=(left?cloud:local)[deleted]?.[id];
        value=survivor;
        if (removed && removed!==survivor.restoredFrom) {
          if (before && equal(withoutTime(before),withoutTime(survivor))) value=null;
          else {
            value=choose({type,key:"deleted",row:survivor,local:left||null,cloud:right||null});
            if (value) value={ ...value, restoredFrom:removed };
          }
        }
      }
      if (value) {
        rows.push(value);
        delete tomb[id];
      } else if (local[deleted]?.[id] || cloud[deleted]?.[id]) {
        tomb[id]=local[deleted]?.[id] || cloud[deleted]?.[id];
      }
    }
    return rows;
  }
  if (local[tn] || cloud[tn]) {
    const l=local[tn]||{}, r=cloud[tn]||{}, b=ancestor?.[tn];
    out[tn]={ ...l, ...r,
      recipes:records("recipes",l.recipes,r.recipes,b?.recipes,[["base","baseAbv","baseVolume","ingredients","sugar","sugarStage"],["infuseDays","infuseMinutes","infuseUnit"]]),
      bottles:records("bottles",l.bottles,r.bottles,b?.bottles,[
        ["startDate","startTime","strained","strainedOn","strainedTime","finished","finishedOn","finishedTime","statusHistory"],
        ["infuseDays","infuseUnit","infuseMinutes","strainAt"],
        ["volume","abv","volumeKind","recipeId","tinctureBasis","recipeSource","mixBasis","mixEstimate"]])
    };
  } else out[tn]=null;
  if (local[cn] || cloud[cn]) {
    const l=local[cn]||{}, r=cloud[cn]||{}, b=ancestor?.[cn];
    const {makerModes:lm,...ls}=l.settings||{}, {makerModes:rm,...rs}=r.settings||{};
    const settings=combine("settings",ls,rs,b?.settings,[
      ["model","canner","lids","gauge","elevation","capacity","equipmentRevision"],["productId","jarId","jarStandard","perJar","rawKg"]]);
    if (lm || rm) settings.makerModes=records("makerModes",lm,rm,b?.settings?.makerModes,[
      ["model","product","jar","temp","minutes","note","video"]]);
    out[cn]={...l,...r,settings,
      batches:records("batches",l.batches,r.batches,b?.batches,[
        ["left","jars","stockRevision","stockChanges"],
        ["model","label","jarLabel","mode","sourceType","productId","gauge","elevation"]])
    };
  } else out[cn]=null;
  if (Object.keys(tomb).length || out[deleted]) out[deleted]=tomb;
  return out;
}
