// Слой хранения: рецепты, пользовательские продукты и меню в localStorage,
// плюс выгрузка/загрузка книги одним JSON-файлом.
//
// Ключи хранения разведены, чтобы правка продуктов не переписывала рецепты
// и наоборот. PRODUCTS собирается из встроенной базы и пользовательской:
// продукт с тем же именем перекрывает встроенный — так можно поправить
// значения под свою марку, не трогая код.

const STORAGE_KEYS = {
  recipes: "recipes.data",
  products: "recipes.products",
  menu: "recipes.menu",
  seeded: "recipes.seeded",
  tinctures: "recipes.tinctures",
  canning: "recipes.canning",
  profiles: "recipes.profiles",
  planner: "recipes.planner",
  tombstones: "recipes.tombstones"
};

// Разделы книги кроме рецептов: настойки, автоклав, профили семьи.
// Хранятся объектами целиком; значение по умолчанию — пустая структура.
const SECTION_DEFAULTS = {
  tinctures: () => ({ recipes: [], bottles: [] }),
  canning: () => ({ batches: [], settings: {} }),
  profiles: () => ({ members: [], favorites: {} }),
  // Список покупок и меню: отметки «куплено» (общие для семьи), кладовая
  // «есть дома» и сохранённые шаблоны меню.
  planner: () => ({ checked: {}, pantry: [], templates: [] })
};

function loadSection(name) {
  const stored = readJson(STORAGE_KEYS[name], null);
  const base = SECTION_DEFAULTS[name]();
  return stored && typeof stored === "object" && !Array.isArray(stored) ? { ...base, ...stored } : base;
}

function saveSection(name, data) {
  return saveBookChanges({ [name]: data });
}

// Уникальный id для записей журналов и профилей.
function newId(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

const EXPORT_FORMAT = "recipes-book";
const EXPORT_VERSION = 1;

// Отсутствующий ключ и повреждённая запись — разные состояния. Проверка
// формы не изменяет данные, а кэш привязан к фактической строке каждой секции.
const bookLabels = {
  recipes: "Рецепты", products: "Продукты", menu: "Меню дня", seeded: "История каталога",
  tinctures: "Настойки", canning: "Автоклав", profiles: "Профили и заметки",
  planner: "Покупки и шаблоны", tombstones: "История удалений"
};
const bookReadCache = new Map();
function inspectBookSection(name, raw, parsed) {
  const cached = bookReadCache.get(name);
  if (cached?.raw === raw) return cached.issue;
  let issue = "";
  if (raw !== null) {
    try {
      const value = parsed === undefined ? JSON.parse(raw) : parsed;
      if (value == null) throw new Error();
      if (name === "seeded") {
        if (!bookList(value, bookId)) throw new Error();
      } else if (name === "tombstones") {
        if (!bookObject(value) || Object.values(value).some(v => !bookString(v))) throw new Error();
      } else if (name === "recipes") {
        // Старые версии сохраняли только часть полей стандартной карточки.
        if (!bookRows(value, r => (bookString(r.title) ||
          (r.title === undefined && typeof DEFAULT_RECIPES !== "undefined" && DEFAULT_RECIPES.some(d => d.id === r.id))) &&
          (r.ingredients === undefined || bookList(r.ingredients, i => bookObject(i) && bookString(i.product))) &&
          (r.tags == null || bookList(r.tags, bookString)) &&
          (r.steps == null || bookList(r.steps, s => typeof s === "string" || bookObject(s) && typeof s.text === "string")))) throw new Error();
      } else {
        const input = ["menu","planner"].includes(name) && parsed !== undefined ? JSON.parse(raw) : value;
        validateBook({ [name === "products" ? "customProducts" : name]: input });
      }
    } catch (error) {
      issue = error.name === "SyntaxError" ? "нарушен формат JSON" : "неверная структура данных";
    }
  }
  bookReadCache.set(name, { raw, issue });
  return issue;
}
function bookReadIssues(names = Object.keys(STORAGE_KEYS)) {
  return names.flatMap(name => {
    const key = STORAGE_KEYS[name];
    let issue;
    try { issue = inspectBookSection(name, localStorage.getItem(key)); }
    catch { issue = "нет доступа к хранилищу"; }
    return issue ? [{ name, key, label: bookLabels[name], issue }] : [];
  });
}
function backupIssues() {
  const issues = bookReadIssues();
  if (typeof weeklyStore !== "undefined") {
    for (const [part, key] of Object.entries(weeklyStore.keys)) {
      try {
        const raw = localStorage.getItem(key);
        if (raw !== null) weeklyStore.validateTransferSection(key, JSON.parse(raw));
      } catch {
        issues.push({ name: part, key, label: part === "shared" ? "Планы недели" : "Личные ответы недели", issue: "ошибка чтения" });
      }
    }
  }
  return issues;
}
function requireReadableBook(names) {
  const issues = bookReadIssues(names);
  if (!issues.length) return;
  const error = new Error("Не удалось прочитать " + issues.map(i => "«" + i.label + "» (" + i.issue + ")").join(", ") +
    ". Скачайте аварийную копию в настройках. Повреждённые записи не заменены.");
  error.bookReadError = true;
  throw error;
}

// Собирает рабочий список продуктов: встроенные + пользовательские.
// При совпадении имени побеждает пользовательский.
function buildProducts() {
  const byName = new Map();
  BUILTIN_PRODUCTS.forEach(p => byName.set(p.name, { ...p, custom: false }));
  customProducts.forEach(p => byName.set(p.name, { ...p, custom: true }));
  return [...byName.values()];
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    const name = Object.keys(STORAGE_KEYS).find(k => STORAGE_KEYS[k] === key);
    if (name && inspectBookSection(name, raw, parsed)) return fallback;
    return parsed === null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

// У localStorage нет транзакций. Освобождаем место до роста других ключей.
// Если запись не удалась, возвращаем уже записанные ключи в обратном порядке.
// Метка версии служит сигналом для других вкладок и записывается последней.
function writeStorageBatch(changes, versionKey) {
  const batch = Object.entries(changes).map(([key, value]) => {
    const old = localStorage.getItem(key);
    return { key, old, value, growth: (value || "").length - (old || "").length };
  }).filter(item => item.old !== item.value)
    .sort((a, b) => (a.key === versionKey) - (b.key === versionKey) || a.growth - b.growth);
  const write = (key, value) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
  let done = 0;
  try {
    for (const { key, value } of batch) {
      write(key, value);
      done++;
    }
  } catch (error) {
    for (let i = done - 1; i >= 0; i--) write(batch[i].key, batch[i].old);
    throw error;
  }
}

// Одно сохранение включает все связанные записи, удаления и признак
// несинхронизированных изменений. В памяти меняем книгу лишь после записи.
function writeLocalData(changes, localOnly = {}) {
  try {
    requireReadableBook([...new Set([...Object.keys(changes), "tombstones"])]);
    const raw = {};
    for (const [name, value] of Object.entries(changes)) raw[STORAGE_KEYS[name]] = JSON.stringify(value);
    const sync = typeof localSyncChanges === "function" ? localSyncChanges() : null;
    // Корзина и личный дневник записываются с книгой, но не входят в её снимок.
    writeStorageBatch({ ...localOnly, ...raw, ...sync }, sync ? SYNC_KEYS.updatedAt : null);
    if (sync) noteLocalChange();
    return true;
  } catch (error) {
    if (error.bookReadError) {
      if (typeof renderBackupStatus === "function") renderBackupStatus();
      alert(error.message);
      return false;
    }
    alert(
      "Не удалось сохранить: превышен лимит хранилища браузера.\n\n" +
      "Больше всего места занимают фото, загруженные файлом — они хранятся целиком " +
      "внутри книги. Используйте ссылки на изображения вместо загрузки файлов, " +
      "а книгу выгрузите кнопкой «Экспорт», чтобы не потерять данные."
    );
    return false;
  }
}

// У заметок, избранного и покупок нет отдельной карточки с updatedAt.
// Отслеживаем правку конкретной записи, а не всего профиля или списка.
function bookItems(name, section) {
  const items = new Map();
  if (name === "planner") {
    for (const p of section.pantry || []) items.set("pantry:" + p, true);
    for (const [p, value] of Object.entries(section.checked || {})) items.set("checked:" + p, value);
  } else if (name === "profiles") {
    for (const [m, ids] of Object.entries(section.favorites || {})) {
      for (const id of ids) items.set("favorite:" + m + ":" + id, true);
    }
    for (const [m, notes] of Object.entries(section.notes || {})) {
      for (const [id, text] of Object.entries(notes)) items.set("note:" + m + ":" + id, text);
    }
  }
  return items;
}

// Для каждого изменённого раздела отслеживаем удаления. Повторное
// добавление блюда или продукта снимает прежнюю метку об удалении.
function recordIds(name, section, items) {
  switch (name) {
    case "products": return section.map(p => "product:" + p.name);
    case "menu": return section.map(i => "menu:" + i.recipeId);
    case "recipes": return section.map(r => r.id);
    case "tinctures": return [...(section.recipes || []), ...(section.bottles || [])].map(r => r.id);
    case "canning": return [...(section.batches || []), ...(section.settings?.makerModes || [])].map(r => r.id);
    case "planner": return [...(section.templates || []).map(t => t.id), ...items.keys()];
    case "profiles": return [...(section.members || []).map(m => m.id), ...items.keys()];
    default: return [];
  }
}

function saveBookChanges(changes, previousRecipes, { restore = false, localOnly } = {}) {
  const tombstones = readJson(STORAGE_KEYS.tombstones, {});
  const now = Date.now();
  // Сняли и сразу вернули галочку, в том числе в одну миллисекунду.
  const nextTime = before => new Date(Math.max(now, (Date.parse(before) || 0) + 1)).toISOString();
  let changed = false;
  for (const [name, value] of Object.entries(changes)) {
    const old = name === "recipes" && previousRecipes ? previousRecipes : readJson(STORAGE_KEYS[name], []);
    const before = bookItems(name, old);
    const after = bookItems(name, value);
    const ids = new Set(recordIds(name, value, after));
    for (const id of recordIds(name, old, before)) {
      if (!id || ids.has(id)) continue;
      const previous = name === "menu"
        ? old.find(item => "menu:" + item.recipeId === id)?.updatedAt
        : old.itemUpdatedAt?.[id];
      tombstones[id] = nextTime(previous);
      changed = true;
    }
    if (name === "profiles" || name === "planner") {
      const itemUpdatedAt = {};
      for (const [id, item] of after) {
        const previous = old.itemUpdatedAt?.[id];
        let time = previous;
        // Перенос копии на чистое устройство не делает старые данные новыми.
        if (restore && !before.has(id) && !tombstones[id]) time = value.itemUpdatedAt?.[id];
        else if (JSON.stringify(item) !== JSON.stringify(before.get(id))) time = nextTime(previous || tombstones[id]);
        if (time) itemUpdatedAt[id] = time;
      }
      const section = { ...value };
      if (Object.keys(itemUpdatedAt).length) section.itemUpdatedAt = itemUpdatedAt;
      else delete section.itemUpdatedAt;
      changes[name] = section;
    }
    for (const id of ids) {
      if (!Object.hasOwn(tombstones, id)) continue;
      delete tombstones[id];
      changed = true;
    }
  }
  if (changed) changes.tombstones = tombstones;
  if (!writeLocalData(changes, localOnly?.(tombstones))) return false;
  if (changes.products) {
    customProducts = changes.products;
    PRODUCTS = buildProducts();
  }
  return true;
}

// --- Рецепты ---

// Строки сравниваем по порядку, включая повторяющиеся продукты.
// Нулевые отходы — явная правка, пропущенные — значение из справочника.
function ingredientNumber(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) ? number : text;
}

function sameCookIngredients(left, right) {
  const text = value => String(value ?? "").trim();
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
    left.every((a, i) => {
      const b = right[i];
      return a && b && text(a.product) === text(b.product) && text(a.unit) === text(b.unit) &&
        ingredientNumber(a.amount) === ingredientNumber(b.amount) &&
        text(a.sourceAmount) === text(b.sourceAmount) &&
        ingredientNumber(a.waste) === ingredientNumber(b.waste) &&
        (a.discardedGrams ?? null) === (b.discardedGrams ?? null) &&
        JSON.stringify(a.stepAmounts) === JSON.stringify(b.stepAmounts);
    });
}

function sameIngredientVersion(a, b) {
  return sameCookIngredients(a.ingredients, b.ingredients) &&
    ingredientNumber(a.yieldGrams) === ingredientNumber(b.yieldGrams);
}

function ingredientSnapshot(recipe, id, time) {
  return {
    id, at: new Date(time).toISOString(),
    ingredients: structuredClone(recipe.ingredients),
    yieldGrams: ingredientNumber(recipe.yieldGrams)
  };
}

// Два устройства могут впервые изменить один и тот же исходный рецепт
// без истории. Идентификатор исходника общий в пределах рецепта.
function originalIngredientSnapshot(recipe, fallbackTime) {
  const before = Date.parse(recipe.updatedAt) || 0;
  return ingredientSnapshot(recipe, "base-" + before.toString(36), before || fallbackTime);
}

// История появляется только при первой правке состава или выхода блюда.
// Сохраняем ровно состав и выход, без фото, шагов и самой истории.
function withIngredientVersion(previousRecipe, nextRecipe) {
  const versions = [...(previousRecipe?.ingredientVersions || [])];
  if (previousRecipe && sameIngredientVersion(previousRecipe, nextRecipe)) {
    return versions.length ? {
      ...nextRecipe, ingredientVersions: versions, ingredientVersionId: previousRecipe.ingredientVersionId
    } : { ...nextRecipe };
  }
  const current = versions.find(v => v.id === previousRecipe?.ingredientVersionId);
  const last = versions.length ? Date.parse(versions.at(-1).at) : 0;
  const before = Date.parse(previousRecipe?.updatedAt) || 0;
  const requested = Date.parse(nextRecipe.updatedAt);
  const at = Math.max(requested > before ? requested : Date.now(), last + 1, before + 1);
  if (previousRecipe && (!current || !sameIngredientVersion(current, previousRecipe))) {
    versions.push(originalIngredientSnapshot(previousRecipe, at - 1));
    if (versions.length > 1) versions.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }
  const next = ingredientSnapshot(nextRecipe, newId("iv"), at);
  versions.push(next);
  return { ...nextRecipe, updatedAt: next.at, ingredientVersionId: next.id, ingredientVersions: versions };
}

// Старый импорт допускал рецепты без категории и шаги в виде строк.
// Меняем только что разобранную копию. Ссылки, id и неверные объекты
// оставляем как есть, чтобы при проверке книги не скрыть повреждения.
function normalizeLegacyRecipe(recipe) {
  if (!bookObject(recipe) || !bookString(recipe.title) || !Array.isArray(recipe.ingredients)) return false;
  let changed = false;
  if (recipe.category == null || (typeof recipe.category === "string" && !recipe.category.trim())) {
    recipe.category = "Без категории";
    changed = true;
  }
  if (Array.isArray(recipe.steps)) {
    recipe.steps.forEach((step, index) => {
      if (typeof step !== "string") return;
      recipe.steps[index] = { text: step };
      changed = true;
    });
  }
  return changed;
}

// При первом запуске отдаёт всю стартовую книгу. Если книга уже сохранена —
// доливает те стартовые рецепты, которые ещё ни разу в ней не появлялись
// (так новые рецепты из обновления доходят до сохранённой книги). Список
// «уже подсыпанных» id хранится отдельно, поэтому удалённый рецепт назад
// не возвращается.
function loadRecipes() {
  const stored = readJson(STORAGE_KEYS.recipes, null);
  if (bookReadIssues(["recipes", "seeded", "tombstones"]).length) return stored || [];
  // В старых книгах seeded иногда отсутствует или содержит не все id.
  // Явное удаление сохраняет силу даже при переезде на новое устройство.
  const deleted = readJson(STORAGE_KEYS.tombstones, {});
  const available = DEFAULT_RECIPES.filter(r => !Object.hasOwn(deleted, r.id));

  if (!Array.isArray(stored)) {
    const ids = DEFAULT_RECIPES.map(r => r.id);
    if (JSON.stringify(ids) !== localStorage.getItem(STORAGE_KEYS.seeded)) writeLocalData({ seeded: ids });
    return structuredClone(available);
  }

  // Теги и способ приготовления появились позже рецептов: стартовым рецептам
  // без них проставляем значения из стартового набора. Пустой массив тегов —
  // осознанно снятые теги, не трогаем.
  let tagsAdded = false;
  stored.forEach(r => {
    if (normalizeLegacyRecipe(r)) tagsAdded = true;
    const seed = DEFAULT_RECIPES.find(d => d.id === r.id);
    // Исправления применяем, пока исходные состав, шаги и порции сохранены.
    // Изменённую семьёй рецептуру сохраняем целиком, заметки — отдельно.
    const previous = [STARTER_RECIPE_PREVIOUS[r.id]].flat().filter(Boolean);
    if (seed && previous.length && !r.ingredientVersions?.length) {
      const applicable = previous.filter(version => ["ingredients", "steps", "servings"].every(field =>
        JSON.stringify(r[field]) === JSON.stringify(version[field])));
      const fields = new Set(applicable.flatMap(version => Object.keys(version)));
      for (const field of fields) {
        const unchanged = applicable.some(version => Object.hasOwn(version, field) &&
          JSON.stringify(r[field] ?? null) === JSON.stringify(version[field]));
        if (unchanged && JSON.stringify(r[field]) !== JSON.stringify(seed[field])) {
          r[field] = structuredClone(seed[field]);
          r.updatedAt = new Date().toISOString();
          tagsAdded = true;
        }
      }
    }
    if (Object.hasOwn(r, "sourceText")) {
      delete r.sourceText;
      tagsAdded = true;
    }
    if (r.tags === undefined && STARTER_TAGS[r.id]) {
      r.tags = [...STARTER_TAGS[r.id]];
      tagsAdded = true;
    }
    // Способ приготовления появился ещё позже — та же логика.
    if (r.method === undefined) {
      if (seed) {
        r.method = seed.method;
        tagsAdded = true;
      }
    }
    // Новые изображения стартовых рецептов также должны появиться у семьи,
    // даже если эта запись уже сохранена на устройстве. Не заменяем фото,
    // которое пользователь сам добавил или выбрал.
    if (seed?.image && !r.image) {
      r.image = seed.image;
      tagsAdded = true;
    }
  });

  const seeded = new Set(readJson(STORAGE_KEYS.seeded, []));
  const existing = new Set(stored.map(r => r.id));
  const fresh = available.filter(r => !seeded.has(r.id) && !existing.has(r.id));
  if (fresh.length === 0) {
    if (tagsAdded) writeLocalData({ recipes: stored });
    return stored;
  }

  const merged = [...stored, ...structuredClone(fresh)];
  writeLocalData({ recipes: merged, seeded: [...seeded, ...fresh.map(r => r.id)] });
  return merged;
}

function saveRecipes(list, { localOnly } = {}) {
  const previous = readJson(STORAGE_KEYS.recipes, DEFAULT_RECIPES);
  const keep = new Set(list.map(r => r.id));
  const removed = new Set(previous.map(r => r.id).filter(id => !keep.has(id)));
  const changes = { recipes: list };
  if (removed.size) {
    const menu = loadMenu();
    const planner = loadSection("planner");
    const profiles = loadSection("profiles");
    const inBook = i => !removed.has(i.recipeId);
    if (!menu.every(inBook)) {
      changes.menu = menu.filter(inBook);
      const byId = new Map(list.map(recipe => [recipe.id, recipe]));
      const needed = new Set(changes.menu.flatMap(item => {
        const ingredients = item.actual?.ingredients || byId.get(item.recipeId)?.ingredients || [];
        return ingredients.map(ingredient => ingredient.product);
      }));
      for (const product of Object.keys(planner.checked)) {
        if (needed.has(product)) continue;
        delete planner.checked[product];
        changes.planner = planner;
      }
    }
    for (const template of planner.templates) {
      if (template.items.every(inBook)) continue;
      template.items = template.items.filter(inBook);
      template.updatedAt = new Date().toISOString();
      changes.planner = planner;
    }
    for (const [member, ids] of Object.entries(profiles.favorites)) {
      if (!ids.some(id => removed.has(id))) continue;
      profiles.favorites[member] = ids.filter(id => !removed.has(id));
      changes.profiles = profiles;
    }
    for (const notes of Object.values(profiles.notes || {})) {
      for (const id of removed) {
        if (!Object.hasOwn(notes, id)) continue;
        delete notes[id];
        changes.profiles = profiles;
      }
    }
  }
  return saveBookChanges(changes, previous, { localOnly });
}

// --- Пользовательские продукты ---

function getCustomProducts() {
  return customProducts;
}

function upsertCustomProduct(product, originalName, recipesList, planner) {
  const list = readJson(STORAGE_KEYS.products, []).filter(p => p.name !== product.name && p.name !== originalName);
  list.push({ ...product, updatedAt: new Date().toISOString() });
  list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const changes = { products: list };
  if (recipesList) changes.recipes = recipesList;
  if (planner) changes.planner = planner;
  return saveBookChanges(changes);
}

function deleteCustomProduct(name) {
  return saveBookChanges({ products: readJson(STORAGE_KEYS.products, []).filter(p => p.name !== name) });
}

// --- Меню ---

function loadMenu() {
  const stored = readJson(STORAGE_KEYS.menu, null);
  return Array.isArray(stored) ? stored : [];
}

function saveMenu(items, planner, { replace = false } = {}) {
  const old = new Map(loadMenu().map(i => [i.recipeId, i]));
  const tombstones = readJson(STORAGE_KEYS.tombstones, {});
  const menu = items.map(item => {
    const previous = old.get(item.recipeId);
    const sameServings = previous?.servings === item.servings && (previous?.menuDate || null) === (item.menuDate || null);
    const sameActual = JSON.stringify(previous?.actual ?? null) === JSON.stringify(item.actual ?? null);
    if (previous && !replace && sameServings && sameActual) return previous;
    const updatedAt = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt) || 0) + 1,
      (Date.parse(tombstones["menu:" + item.recipeId]) || 0) + 1)).toISOString();
    const next = { ...item, updatedAt };
    if (previous && !replace) {
      // Два устройства могут независимо уточнить число порций и сохранить
      // фактический состав. Для этих правок нужны независимые метки.
      if (previous.entryId) next.entryId = previous.entryId;
      else delete next.entryId;
      next.entryCreatedAt = previous.entryCreatedAt || previous.updatedAt || new Date(0).toISOString();
      next.servingsUpdatedAt = sameServings
        ? previous.servingsUpdatedAt || previous.updatedAt || new Date(0).toISOString()
        : updatedAt;
      if (!sameActual) next.actualUpdatedAt = updatedAt;
      else if (previous.actualUpdatedAt) next.actualUpdatedAt = previous.actualUpdatedAt;
    } else {
      next.entryId = newId("day");
      if (typeof localMenuDate === "function" && (replace || !next.menuDate)) next.menuDate = localMenuDate();
      next.entryCreatedAt = updatedAt;
      next.servingsUpdatedAt = updatedAt;
      // В новый день или шаблон прежняя готовка не переносится.
      if (item.actual) next.actualUpdatedAt = updatedAt;
      else delete next.actualUpdatedAt;
    }
    if (!item.actual) delete next.actual;
    return next;
  });
  return saveBookChanges(planner ? { menu, planner } : { menu });
}

// --- Экспорт / импорт ---

function buildExport(recipesList, { includeWeek = false, includePrivate = false } = {}) {
  requireReadableBook();
  const safeRecipes = recipesList.map(r => {
    const { sourceText, ...recipe } = r;
    return recipe;
  });
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    recipes: safeRecipes,
    customProducts: readJson(STORAGE_KEYS.products, []),
    ...(includeWeek && typeof weeklyStore !== "undefined" ? { weekly: weeklyStore.exportData({ includePrivate }) } : {}),
    menu: loadMenu(),
    tinctures: loadSection("tinctures"),
    canning: loadSection("canning"),
    profiles: loadSection("profiles"),
    planner: loadSection("planner")
  };
}

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportFilename() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `recipes-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

// Один набор проверок для JSON и облака. Некорректный раздел отклоняем
// до первой записи, чтобы при замене не потерять часть книги молча.
const bookObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const bookString = v => typeof v === "string" && v.trim() !== "";
const bookId = id => bookString(id) && !(id in Object.prototype) && !/["'<>\s]/.test(id);
const bookList = (list, test) => Array.isArray(list) && list.every(test);
const bookRows = (list, test = () => true) =>
  bookList(list, r => bookObject(r) && bookId(r.id) && test(r)) &&
  new Set(list.map(r => r.id)).size === list.length;
const menuTime = value => value == null || typeof value === "string" &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const bookMenu = items => bookList(items, i => bookObject(i) && bookId(i.recipeId) &&
  Number.isFinite(i.servings) && i.servings > 0 && (i.entryId == null || bookId(i.entryId)) &&
  (i.menuDate == null || typeof i.menuDate === "string" && /^\d{4}-\d\d-\d\d$/.test(i.menuDate) &&
    Number.isFinite(Date.parse(i.menuDate)) && new Date(i.menuDate).toISOString().slice(0, 10) === i.menuDate) &&
  menuTime(i.entryCreatedAt) && menuTime(i.servingsUpdatedAt) && menuTime(i.actualUpdatedAt) &&
  (i.actual == null || typeof validCookActual === "function" && validCookActual(i.actual) &&
    i.actual.servings > 0 && i.actual.recipeId === i.recipeId)) && new Set(items.map(i => i.recipeId)).size === items.length;
const bookMap = (map, test) => bookObject(map) &&
  Object.entries(map).every(([id, value]) => bookId(id) && test(value));

// Отсутствие разметки сохраняет старое распознавание по тексту.
// Только текущий состав привязан к действующим шагам. В истории шаг мог исчезнуть.
function validStepAmounts(item, stepIds) {
  // Исторические и импортированные меры могут не совпадать с текущей базой.
  // Для них границы проверяются при расчёте по их продукту.
  if (item.discardedGrams != null && (!Number.isFinite(item.discardedGrams) || item.discardedGrams < 0 ||
      item.unit === "по вкусу" || !(item.amount > 0) ||
      (["г", "кг"].includes(item.unit) &&
       item.discardedGrams > Number(item.amount) * (item.unit === "кг" ? 1000 : 1) * (1 + 32 * Number.EPSILON)))) return false;
  if (item.stepAmounts == null) return true;
  const ids = new Set();
  const taste = item.unit === "по вкусу";
  let total = 0;
  if (!bookList(item.stepAmounts, part => {
    if (!bookObject(part) || !bookId(part.stepId) || ids.has(part.stepId) ||
        (stepIds && !stepIds.has(part.stepId)) ||
        !Number.isFinite(part.amount) || (taste ? part.amount !== 0 : part.amount <= 0)) return false;
    ids.add(part.stepId);
    total += part.amount;
    return true;
  })) return false;
  const max = Number(item.amount);
  return taste || !ids.size || (Number.isFinite(max) && total <= max * (1 + 32 * Number.EPSILON));
}

function validIngredientHistory(recipe) {
  const { ingredientVersions: versions, ingredientVersionId: id } = recipe;
  if (versions == null && id == null) return true;
  const optionalNumber = value => {
    if (value == null || value === "") return true;
    if (typeof value !== "string" && typeof value !== "number") return false;
    const number = ingredientNumber(value);
    return Number.isFinite(number) && number >= 0;
  };
  const validTime = at => {
    if (!bookString(at) || !Number.isFinite(Date.parse(at))) return false;
    const iso = new Date(at).toISOString();
    return at === iso || at === iso.replace(".000Z", "Z");
  };
  // В старых книгах встречаются продукты без точного количества или меры.
  const validRow = i => bookObject(i) && bookString(i.product) && optionalNumber(i.amount) &&
    (i.cookUses == null || bookList(i.cookUses, text => typeof text === "string")) &&
    validStepAmounts(i) && optionalNumber(i.waste) && (i.unit == null || typeof i.unit === "string") &&
    (i.sourceAmount == null || typeof i.sourceAmount === "string" || Number.isFinite(i.sourceAmount));
  return bookId(id) && bookRows(versions, v => validTime(v.at) &&
    optionalNumber(v.yieldGrams) && bookList(v.ingredients, validRow)) &&
    versions.some(v => v.id === id) &&
    versions.every((v, i) => !i || Date.parse(v.at) >= Date.parse(versions[i - 1].at));
}

// Отсутствующее число в публикации и опубликованный ноль различаются.
function validAuthorFacts(facts) {
  const keys = ["kcal","protein","fat","carbs","fiber"];
  return bookObject(facts) && ["serving","100g"].includes(facts.basis) &&
    ["available","total"].includes(facts.carbMode) && bookString(facts.source) &&
    facts.source.length <= 2048 &&
    keys.every(k => facts[k] == null || (Number.isFinite(facts[k]) && facts[k] >= 0)) &&
    keys.some(k => Number.isFinite(facts[k])) &&
    !(facts.carbMode === "total" && facts.carbs != null && facts.fiber > facts.carbs);
}

function isValidRecipe(r) {
  const steps = r.steps ?? [];
  if (!bookList(steps, step => bookObject(step) && typeof step.text === "string" &&
      (step.portionId == null || bookId(step.portionId)))) return false;
  const assigned = steps.map(step => step.portionId).filter(Boolean);
  const stepIds = new Set(assigned);
  if (stepIds.size !== assigned.length) return false;
  return bookString(r.title) && bookString(r.category) &&
    bookList(r.ingredients, i => bookObject(i) && bookString(i.product) && validStepAmounts(i, stepIds)) &&
    validIngredientHistory(r) && (r.authorFacts == null || validAuthorFacts(r.authorFacts)) &&
    (r.tags == null || bookList(r.tags, bookString)) &&
    (r.method == null || (typeof r.method === "string" && !(r.method in Object.prototype))) &&
    (r.video == null || typeof r.video === "string") &&
    (r.sourceNote == null || typeof r.sourceNote === "string") &&
    (!Array.isArray(r.source) || r.source.every(bookObject)) &&
    (r.nutritionReview?.notes == null || Array.isArray(r.nutritionReview.notes));
}

function isValidLabelInfo(info) {
  if (info == null) return true;
  return bookObject(info) && bookString(info.brand) && bookString(info.baseName) &&
    ["100g","100ml","portion"].includes(info.basis) &&
    Number.isFinite(info.grams) && info.grams > 0 &&
    (info.estimatedMass == null || typeof info.estimatedMass === "boolean") &&
    ["available","total"].includes(info.carbMode) && bookObject(info.declared) &&
    ["kcal","protein","fat","carbs","fiber"].every(k => k === "fiber" &&
      info.carbMode === "available" && info.declared[k] == null ||
      Number.isFinite(info.declared[k]) && info.declared[k] >= 0) &&
    (info.carbMode !== "total" || info.declared.carbs >= info.declared.fiber);
}

function isValidProduct(p) {
  return bookObject(p) && bookString(p.name) && isValidLabelInfo(p.labelInfo) &&
    (p.variantOf == null || bookString(p.variantOf)) &&
    (p.category == null || typeof p.category === "string") &&
    (p.fiber == null || (Number.isFinite(p.fiber) && p.fiber >= 0 && p.fiber <= 100)) &&
    (p.gi == null || (Number.isFinite(p.gi) && p.gi >= 0 && p.gi <= 150)) &&
    ["nutrition", "fiber", "gi", "unit", "waste"].every(field =>
      ["Source", "Note"].every(suffix => p[field + suffix] == null || typeof p[field + suffix] === "string")) &&
    ["kcal", "protein", "fat", "carbs"].every(k => Number.isFinite(p[k]));
}

function validateBook(data) {
  const check = (valid, name) => {
    if (!valid) throw new Error("Проверьте содержимое раздела «" + name + "» в книге.");
  };
  if (data.recipes != null) check(bookRows(data.recipes, isValidRecipe), "Рецепты");
  if (data.customProducts != null) {
    check(bookList(data.customProducts, isValidProduct) &&
      new Set(data.customProducts.map(p => p.name)).size === data.customProducts.length, "Продукты");
  }
  if (data.menu != null) {
    check(bookMenu(data.menu), "Меню");
    for (const item of data.menu) if (item.actual) item.actual = publicCookActual(item.actual);
  }
  for (const [name, defaults] of Object.entries(SECTION_DEFAULTS)) {
    if (data[name] == null) continue;
    check(bookObject(data[name]), name);
    const section = { ...defaults(), ...data[name] };
    if ((name === "profiles" || name === "planner") && section.itemUpdatedAt != null) {
      check(bookObject(section.itemUpdatedAt) && Object.values(section.itemUpdatedAt).every(at =>
        bookString(at) && at.length === 24 && Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at),
        name === "profiles" ? "Профили" : "Покупки и шаблоны");
    }
    if (name === "tinctures") {
      check(bookRows(section.recipes, r => r.ingredients == null || bookList(r.ingredients, bookObject)) &&
        bookRows(section.bottles, b => bookString(b.startDate)), "Настойки");
    } else if (name === "canning") {
      check(bookRows(section.batches, b => bookString(b.date)) && bookObject(section.settings) &&
        (section.settings.makerModes == null || bookRows(section.settings.makerModes)), "Автоклав");
    } else if (name === "profiles") {
      check(bookRows(section.members, m => bookString(m.name)) &&
        bookMap(section.favorites, ids => bookList(ids, bookId)) &&
        (section.notes == null || bookMap(section.notes, notes => bookMap(notes, text => typeof text === "string"))),
        "Профили");
    } else if (name === "planner") {
      check(bookList(section.pantry, bookString) && bookObject(section.checked) &&
        bookRows(section.templates, t => bookMenu(t.items)), "Покупки и шаблоны");
      for (const template of section.templates) {
        for (const item of template.items) if (item.actual) item.actual = publicCookActual(item.actual);
      }
    }
  }
}

function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Файл не является корректным JSON.");
  }
  // Старый формат — просто массив рецептов.
  if (Array.isArray(data)) data = { format: EXPORT_FORMAT, recipes: data };
  if (!data || data.format !== EXPORT_FORMAT) {
    throw new Error("Это не файл книги рецептов: в нём нет метки формата «" + EXPORT_FORMAT + "».");
  }
  if (data.version != null && data.version !== EXPORT_VERSION) {
    throw new Error("Эта версия файла книги пока не поддерживается.");
  }
  // У намеренно пустой резервной копии новой версии есть время экспорта
  // и все разделы. Пустой массив неизвестного происхождения не принимаем.
  const backup = data.version === EXPORT_VERSION && Number.isFinite(Date.parse(data.exportedAt)) &&
    Array.isArray(data.customProducts) && Array.isArray(data.menu) &&
    Object.keys(SECTION_DEFAULTS).every(name => bookObject(data[name]));
  if (!Array.isArray(data.recipes) || (!data.recipes.length && !backup)) {
    throw new Error("В файле нет рецептов.");
  }
  // В старых файлах не обязательны id и категория. Полный текст OCR
  // нужен только для сверки и не входит в семейную книгу.
  data.recipes = data.recipes.map(r => {
    if (!bookObject(r)) return r;
    const { sourceText, ...recipe } = r;
    if (!recipe.id) recipe.id = newId("r");
    if (Number.isSafeInteger(recipe.id)) recipe.id = String(recipe.id);
    normalizeLegacyRecipe(recipe);
    return recipe;
  });
  // В старой выгрузке одного списка рецептов могло не быть отдельных
  // разделов. Пустое значение по умолчанию не годится для восстановления.
  const present=Object.keys(data).filter(name=>data[name]!=null);
  Object.defineProperty(data,"providedSections",{value:new Set(present),enumerable:false});
  data.customProducts ??= [];
  validateBook(data);
  if (data.weekly !== undefined) {
    if (typeof weeklyStore === "undefined") throw Error("Для чтения недельного плана откройте основную книгу.");
    weeklyStore.inspectData(data.weekly);
  }
  return data;
}

// Сравниваем содержимое записи из JSON. Порядок полей и время сохранения
// самой карточки могут отличаться. Порядок строк и история отметок значимы.
function sameImportRecord(a, b, root = true) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((v, i) => sameImportRecord(v, b[i], false));
  }
  if (!bookObject(a) || !bookObject(b)) return false;
  const keys = row => Object.keys(row).filter(k => !(root && k === "updatedAt") && row[k] !== undefined);
  const fields = keys(a);
  return fields.length === keys(b).length &&
    fields.every(k => Object.hasOwn(b, k) && sameImportRecord(a[k], b[k], false));
}

// Сохраняем связи бутылок с рецептами. Две разные версии одного и того
// же журнала нельзя молча объединить или заменить по дате сохранения.
function mergeById(current = [], incoming = [], journal) {
  const rows = new Map(current.map(x => [x.id, x]));
  const result = [...current];
  for (const row of incoming) {
    if (!row?.id) continue;
    const saved = rows.get(row.id);
    if (!saved) result.push(row);
    else if (journal && !sameImportRecord(saved, row)) {
      const title = [saved.title, saved.label, saved.product, saved.date, saved.startDate, saved.id]
        .find(bookString).trim().slice(0, 100);
      throw new Error(journal + " «" + title + "» в книге и файле отличается. " +
        "Сохраните текущую книгу кнопкой «Экспорт в файл». " +
        "Сравните обе версии записи и перенесите нужные изменения вручную.");
    }
  }
  return result;
}

function importCanningSettings(current, incoming) {
  const extra = { ...incoming };
  if (Object.hasOwn(current, "jarId") && !Object.hasOwn(current, "jarStandard")) delete extra.jarStandard;
  // Не смешиваем параметры разных аппаратов и закладок. Явно очищенные
  // значения на устройстве также сохраняем. Режимы объединяем отдельно.
  for (const group of [
    ["model", "canner", "gauge", "lids", "elevation", "capacity"],
    ["productId", "jarId", "jarStandard", "perJar", "rawKg"]
  ]) {
    if (group.some(k => Object.hasOwn(current, k) && Object.hasOwn(extra, k) && current[k] !== extra[k])) {
      for (const k of group) delete extra[k];
    }
  }
  const settings = { ...extra, ...current };
  if (incoming.makerModes) {
    settings.makerModes = mergeById(current.makerModes ?? [], incoming.makerModes, "Режим автоклава");
  }
  return settings;
}

function importSections(changes, imported, replace, ids) {
  const mapId = id => ids.get(id) || id;
  const mapItems = items => items.map(i => {
    const recipeId = mapId(i.recipeId);
    return { ...i, recipeId, ...(i.actual ? { actual: { ...i.actual, recipeId } } : {}) };
  });
  if (replace && imported.menu) changes.menu = mapItems(imported.menu);
  else if (imported.menu) {
    const current = loadMenu();
    const used = new Set(current.map(i => i.recipeId));
    changes.menu = [...current];
    for (const item of mapItems(imported.menu)) {
      if (used.has(item.recipeId)) continue;
      used.add(item.recipeId);
      changes.menu.push(item);
    }
  }
  for (const [name, defaults] of Object.entries(SECTION_DEFAULTS)) {
    const inc = imported[name];
    if (!inc) continue;
    if (replace) {
      changes[name] = { ...defaults(), ...inc };
      continue;
    }
    const cur = loadSection(name);
    if (name === "tinctures") {
      cur.recipes = mergeById(cur.recipes, inc.recipes, "Рецепт настойки");
      cur.bottles = mergeById(cur.bottles, inc.bottles, "Запись о бутылке");
    } else if (name === "canning") {
      cur.batches = mergeById(cur.batches, inc.batches, "Запись о партии автоклава");
      if (inc.settings) cur.settings = importCanningSettings(cur.settings, inc.settings);
    } else if (name === "planner") {
      cur.templates = mergeById(cur.templates, (inc.templates || []).map(t => ({ ...t, items: mapItems(t.items) })));
      cur.pantry = [...new Set([...(cur.pantry || []), ...(inc.pantry || [])])];
      cur.checked = { ...inc.checked, ...cur.checked };
    } else {
      cur.members = mergeById(cur.members, inc.members);
      cur.notes = cur.notes || {};
      Object.entries(inc.notes || {}).forEach(([member, notes]) => {
        const mapped = Object.fromEntries(Object.entries(notes).map(([id, text]) => [mapId(id), text]));
        cur.notes[member] = { ...mapped, ...(cur.notes[member] || {}) };
      });
      Object.entries(inc.favorites || {}).forEach(([member, favorites]) => {
        cur.favorites[member] = [...new Set([...(cur.favorites[member] || []), ...favorites.map(mapId)])];
      });
    }
    changes[name] = cur;
  }
}

// При совпадении id у разных рецептов сохраняем оба и переносим связи
// с меню, заметками и избранным на новый id импортированного рецепта.
function applyImport(current, imported, mode, checkRevision) {
  const replace = mode === "replace";
  const list = replace ? [] : [...current];
  const byId = new Map(list.map(r => [r.id, r]));
  const ids = new Map();
  const key = value => String(value || "").normalize("NFKC").trim().toLocaleLowerCase("ru").replace(/\s+/g, " ");
  for (const { sourceText, ...r } of imported.recipes) {
    const previous = byId.get(r.id);
    if (previous && sameImportRecord(previous, r)) continue;
    // OCR-переразметка того же листа не создаёт вторую карточку.
    const duplicate = !replace && r.source && r.id?.startsWith("children-") && list.find(x =>
      x.source && x.id?.startsWith("children-") &&
      key(x.source.book) === key(r.source.book) &&
      String(x.source.page) === String(r.source.page) && key(x.title) === key(r.title));
    if (duplicate) {
      ids.set(r.id, duplicate.id);
      continue;
    }
    if (previous || !r.id) {
      const id = newId("r");
      ids.set(r.id, id);
      r.id = id;
    }
    byId.set(r.id, r);
    list.push(r);
  }

  const changes = { recipes: list };
  if (replace) {
    if (imported.providedSections?.has("customProducts") ?? Array.isArray(imported.customProducts)) {
      changes.products = imported.customProducts;
    }
  } else {
    const names = new Set(customProducts.map(p => p.name));
    const extra = imported.customProducts.filter(p => !names.has(p.name));
    if (extra.length) changes.products = [...customProducts, ...extra].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }
  importSections(changes, imported, replace, ids);
  const weekly = imported.weekly && weeklyStore.stageBookRestore(imported.weekly, ids);
  checkRevision?.();
  const saved = saveBookChanges(changes, current, { restore: replace, localOnly: weekly ? () => weekly : undefined });
  if (saved && weekly) weeklyStore.bookRestored();
  return saved ? list : null;
}

// Сначала определяем проверку структуры, затем читаем пользовательский справочник.
let customProducts = readJson(STORAGE_KEYS.products, []);
let PRODUCTS = buildProducts();
