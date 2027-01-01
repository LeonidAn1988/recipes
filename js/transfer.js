// Полная локальная копия устройства. Страница не запускает приложение и облачную синхронизацию.
const deviceTransfer = (() => {
  const format = "recipes-device-transfer";
  const bookKeys = new Set(Object.values(STORAGE_KEYS));
  const weeklyKeys = new Set(typeof weeklyStore === "undefined" ? [] : Object.values(weeklyStore.keys));
  const plainKeys = new Set(["recipes.theme", "recipes.profile", "recipes.canning.safetyOpen"]);
  const jsonKeys = new Set(["recipes.cook", "recipes.cookware", "recipes.timers", "recipes.trash.v1"]);
  const drafts = /^recipes\.(?:new|review)Draft\.v1\.(.+)$/;
  const scopes = /^recipes\.(?:cook|cookware|cookLarge|home)\.(.+)$/;
  const cookware = key => key==="recipes.cookware" || key.startsWith("recipes.cookware.");
  const journalPrefix = "recipes.cookLog.";
  const sessionKeys = new Set(["recipes.selected", "recipes.view", "recipes.timers.pending"]);
  const photoDbName = "recipes-cook-photos:" + new URL(".", location.href).pathname;
  const forbidden = new Set(["__proto__", "prototype", "constructor"]);
  const date = value => typeof value === "string" && Number.isFinite(Date.parse(value));
  const same = (a, b) => {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
  };
  const fail = name => { throw new Error("Не удалось проверить раздел «" + name + "». Исходные данные сохранены."); };

  function allowed(key, session) {
    const draftOwner = drafts.exec(key)?.[1];
    if (session) return sessionKeys.has(key) || bookId(draftOwner);
    if (bookKeys.has(key) || weeklyKeys.has(key) || plainKeys.has(key) || jsonKeys.has(key) || bookId(scopes.exec(key)?.[1]) || bookId(draftOwner)) return true;
    if (!key.startsWith(journalPrefix)) return false;
    try {
      const ids = JSON.parse(key.slice(journalPrefix.length));
      return Array.isArray(ids) && ids.length === 2 && (ids[0] === null || bookId(ids[0])) && bookId(ids[1]) &&
        key === journalPrefix + JSON.stringify(ids);
    } catch { return false; }
  }
  function isPlain(key) {
    return plainKeys.has(key) || key === "recipes.selected" || key === "recipes.view" || key.startsWith("recipes.home.");
  }
  function assertSafe(value, depth = 0) {
    if (depth > 100) throw Error("Слишком глубокая структура файла.");
    if (value && typeof value === "object") {
      for (const [k, item] of Object.entries(value)) {
        if (forbidden.has(k)) throw Error("Некорректное поле в файле.");
        assertSafe(item, depth + 1);
      }
    }
  }
  function readStorage(storage, session = false) {
    const rows = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (allowed(key || "", session)) rows.push([key, storage.getItem(key)]);
    }
    return Object.fromEntries(rows.sort(([a], [b]) => a.localeCompare(b)));
  }
  function unrecognised(storage, session = false) {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(key => key?.startsWith("recipes.") &&
      !allowed(key, session) && !key.startsWith("recipes.sync.") && key !== "recipes.updatedAt");
  }
  function parseStorage(storage, session = false) {
    if (!bookObject(storage)) fail("хранилище");
    const data = Object.create(null);
    for (const [key, raw] of Object.entries(storage)) {
      if (!allowed(key, session) || typeof raw !== "string") fail("формат хранилища");
      try {
        const value = isPlain(key) ? raw : JSON.parse(raw);
        assertSafe(value);
        data[key] = value;
      } catch { fail(key); }
      if (bookKeys.has(key) || isPlain(key)) continue;
      if (weeklyKeys.has(key)) {
        try { weeklyStore.validateTransferSection(key, data[key]); }
        catch { fail(key); }
        continue;
      }
      const list = key === "recipes.trash.v1" || key === "recipes.timers" || key.startsWith("recipes.cookLog.");
      if (list && !bookRows(data[key])) fail(key);
      if (cookware(key) && !bookRows(data[key],v=>typeof v.name==="string" && v.name.trim() &&
          v.name.length<=60 && Number.isFinite(v.grams) && v.grams>0)) fail("посуда");
      if (key.startsWith("recipes.cookLarge.") && typeof data[key] !== "boolean") fail(key);
      if ((drafts.test(key) || key.startsWith("recipes.cook.") || key === "recipes.cook" || key === "recipes.timers.pending") && !bookObject(data[key])) fail(key);
    }
    if (!session) {
      const book = Object.fromEntries(Object.entries(STORAGE_KEYS).map(([name, key]) => [name, data[key]]));
      if (book.recipes != null && !Array.isArray(book.recipes)) fail("Рецепты");
      const normalized = structuredClone(book);
      if (Array.isArray(normalized.recipes)) normalized.recipes.forEach(normalizeLegacyRecipe);
      validateBook({ ...normalized, customProducts: normalized.products });
      if (book.seeded != null && (!bookList(book.seeded, bookId) || new Set(book.seeded).size !== book.seeded.length)) fail("стартовые рецепты");
      if (book.tombstones != null && (!bookObject(book.tombstones) || !Object.values(book.tombstones).every(date))) fail("метки удаления");
    }
    return data;
  }
  function encode(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return btoa(parts.join(""));
  }
  function decode(value) {
    if (typeof value !== "string" || !value || value.length % 4) fail("фотографии");
    try { return Uint8Array.from(atob(value), c => c.charCodeAt(0)).buffer; }
    catch { fail("фотографии"); }
  }
  function photoKey(key) {
    if (typeof key !== "string") return false;
    try {
      const ids = JSON.parse(key);
      return Array.isArray(ids) && ids.length === 4 && (ids[0] === null || bookId(ids[0])) &&
        bookId(ids[1]) && Number.isSafeInteger(ids[2]) && bookId(ids[3]) && key === JSON.stringify(ids);
    } catch { return false; }
  }
  function readPhotoRow(key, value) {
    if (!photoKey(key) || !bookId(value?.revision) || !(value.data instanceof ArrayBuffer) || !value.data.byteLength) fail("фотографии");
    return { key, revision: value.revision, data: encode(new Uint8Array(value.data)) };
  }
  function reviewPhotos(rows) {
    if (!Array.isArray(rows)) fail("фотографии");
    const keys = new Set();
    for (const row of rows) {
      if (!bookObject(row) || !photoKey(row.key) || keys.has(row.key) || !bookId(row.revision)) fail("фотографии");
      keys.add(row.key);
      decode(row.data);
    }
    return rows;
  }
  function openDb(create) {
    return new Promise((resolve, reject) => {
      let absent = false, blocked = false;
      const open = indexedDB.open(photoDbName, 1);
      open.onupgradeneeded = () => {
        if (create) open.result.createObjectStore("photos");
        else { absent = true; open.transaction.abort(); }
      };
      open.onerror = () => absent ? resolve(null) : reject(Error("Не удалось открыть хранилище фотографий."));
      open.onblocked = () => { blocked = true; reject(Error("Закройте остальные вкладки книги и повторите попытку.")); };
      open.onsuccess = () => blocked ? open.result.close() : resolve(open.result);
    });
  }
  function listPhotos(store, done, failed) {
    const rows = [];
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      try {
        const item = cursor.result;
        if (!item) return done(rows);
        rows.push(readPhotoRow(item.key, item.value));
        item.continue();
      } catch (error) { failed(error); }
    };
    cursor.onerror = () => failed(Error("Не удалось прочитать фотографии."));
  }
  async function getPhotos() {
    const db = await openDb(false);
    if (!db) return [];
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("photos", "readonly");
        let result;
        listPhotos(tx.objectStore("photos"), rows => { result = rows; }, reject);
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(Error("Чтение фотографий прервано."));
      });
    } finally { db.close(); }
  }
  async function snapshot() {
    const storage = readStorage(localStorage);
    const session = readStorage(sessionStorage, true);
    const photos = await getPhotos();
    if (!same(storage, readStorage(localStorage)) || !same(session, readStorage(sessionStorage, true))) {
      throw Error("Книга изменяется в другом окне. Закройте остальные окна и повторите скачивание.");
    }
    const unknown = [...unrecognised(localStorage), ...unrecognised(sessionStorage, true)];
    // Не включаем неизвестные ключи: в будущих версиях они могут содержать ключи доступа.
    return { format, version: 1, exportedAt: new Date().toISOString(), source: location.origin + new URL(".", location.href).pathname,
      hadCloud: Boolean(localStorage.getItem("recipes.sync.token")), pendingCloud: Boolean(localStorage.getItem("recipes.sync.dirty")), unknownCount: unknown.length, storage, session, photos };
  }
  function inspect(file) {
    if (!bookObject(file) || file.format !== format || file.version !== 1 || !date(file.exportedAt) || typeof file.source !== "string") {
      throw Error("Выберите файл, полученный кнопкой «Скачать полную копию».");
    }
    if (file.unknownCount != null && (!Number.isSafeInteger(file.unknownCount) || file.unknownCount < 0)) fail("неизвестные разделы");
    const storage = parseStorage(file.storage);
    const session = parseStorage(file.session, true);
    const photos = reviewPhotos(file.photos);
    return { storage, session, photos };
  }
  const sharedKeys = Object.values(STORAGE_KEYS);
  const idsFor = path => {
    if (cookware(path)) return "id";
    if (path === STORAGE_KEYS.products) return "name";
    if (path === STORAGE_KEYS.menu) return "recipeId";
    if ([STORAGE_KEYS.recipes, "recipes.trash.v1", "recipes.timers", "recipes.tinctures.recipes", "recipes.tinctures.bottles",
      "recipes.canning.batches", "recipes.canning.settings.makerModes", "recipes.profiles.members", "recipes.planner.templates"].includes(path) || path.startsWith("recipes.cookLog.")) return "id";
    return null;
  };
  const starterById = new Map(DEFAULT_RECIPES.map(r => [r.id, r]));
  function mergeValue(before, incoming, path, conflicts) {
    if (before === undefined) return incoming;
    if (incoming === undefined || same(before, incoming)) return before;
    if (weeklyKeys.has(path)) {
      const merged = weeklyStore.mergeTransferSection(path, before, incoming);
      for (const conflict of merged.conflicts) conflicts.add(path + ": " + conflict.path);
      return merged.value;
    }
    if (path === "recipes.tombstones" || path.endsWith(".itemUpdatedAt")) {
      const out = { ...before };
      for (const [key, value] of Object.entries(incoming)) {
        if (!date(value) || (out[key] !== undefined && !date(out[key]))) { conflicts.add(path); continue; }
        if (out[key] === undefined || Date.parse(value) > Date.parse(out[key])) out[key] = value;
      }
      return out;
    }
    const identity = idsFor(path);
    if (identity && Array.isArray(before) && Array.isArray(incoming)) {
      const out = new Map(before.map(row => [row[identity], row]));
      if (out.size !== before.length || out.has(undefined)) conflicts.add(path);
      const seen = new Set();
      for (const row of incoming) {
        const id = row?.[identity];
        if (id === undefined || seen.has(id)) { conflicts.add(path); continue; }
        seen.add(id);
        if (!out.has(id)) out.set(id, row);
        else {
          const original = out.get(id);
          if (same(original, row)) continue;
          if (path === STORAGE_KEYS.recipes && same(original, starterById.get(id))) out.set(id, row);
          else if (path === STORAGE_KEYS.recipes && same(row, starterById.get(id))) continue;
          else conflicts.add(path);
        }
      }
      return [...out.values()];
    }
    if (Array.isArray(before) && Array.isArray(incoming) && ([STORAGE_KEYS.seeded, "recipes.planner.pantry"].includes(path) ||
      path.startsWith("recipes.profiles.favorites."))) {
      return [...new Set([...before, ...incoming])];
    }
    if (bookObject(before) && bookObject(incoming) && (path === STORAGE_KEYS.tinctures || path === STORAGE_KEYS.canning ||
      path === "recipes.canning.settings" || path === STORAGE_KEYS.profiles || path.startsWith("recipes.profiles.notes") ||
      path === "recipes.profiles.favorites" || path === STORAGE_KEYS.planner || path === "recipes.planner.checked" ||
      path === "recipes.cook" || path.startsWith("recipes.cook."))) {
      const out = { ...before };
      for (const [key, value] of Object.entries(incoming)) out[key] = mergeValue(out[key], value, path + "." + key, conflicts);
      return out;
    }
    // Разные значения одной записи требуют решения пользователя. Даже метку удаления не скрываем.
    conflicts.add(path);
    return before;
  }
  function meaningful(storage, session, photos) {
    return Object.keys(storage).some(key => key !== STORAGE_KEYS.seeded &&
      !(key === "recipes.theme" && storage[key] === "modern")) ||
      Object.keys(session).some(key => key !== "recipes.selected" && key !== "recipes.view") || photos.length > 0;
  }
  function encodeStorage(data) {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, isPlain(key) ? value : JSON.stringify(value)]));
  }
  function plan(file, target) {
    const incoming = inspect(file);
    const current = inspect(target);
    const conflicts = new Set();
    if (file.unknownCount > 0) conflicts.add("неизвестные данные старого адреса");
    if (target.unknownCount > 0) conflicts.add("неизвестные данные этого адреса");
    const hasExisting = meaningful(current.storage, current.session, current.photos);
    const data = { ...current.storage };
    // Свежий запуск мог отметить все встроенные рецепты как добавленные, но не сохранить книгу.
    // В таком случае используем список старого устройства, чтобы новые рецепты не потерялись.
    if (incoming.storage[STORAGE_KEYS.recipes] != null && current.storage[STORAGE_KEYS.recipes] == null) {
      if (incoming.storage[STORAGE_KEYS.seeded] === undefined) delete data[STORAGE_KEYS.seeded];
      else data[STORAGE_KEYS.seeded] = incoming.storage[STORAGE_KEYS.seeded];
    }
    for (const [key, value] of Object.entries(incoming.storage)) {
      if (key === STORAGE_KEYS.seeded && incoming.storage[STORAGE_KEYS.recipes] == null && current.storage[STORAGE_KEYS.recipes] != null) continue;
      if (!hasExisting && key === "recipes.theme") data[key] = value;
      else data[key] = mergeValue(data[key], value, key, conflicts);
    }
    const tabs = { ...current.session };
    for (const [key, value] of Object.entries(incoming.session)) {
      if (!hasExisting && (key === "recipes.view" || key === "recipes.selected")) tabs[key] = value;
      else tabs[key] = mergeValue(tabs[key], value, key, conflicts);
    }
    for (const [key, value] of Object.entries(tabs)) {
      if (drafts.test(key) && data[key] !== undefined && !same(data[key], value)) conflicts.add(key);
    }
    const tombstones = data[STORAGE_KEYS.tombstones] || {};
    for (const [name, key] of Object.entries(STORAGE_KEYS)) {
      if (data[key] == null || name === "tombstones" || name === "seeded") continue;
      const section = data[key];
      if (recordIds(name, section, bookItems(name, section)).some(id => Object.hasOwn(tombstones, id))) conflicts.add("метки удаления и «" + name + "»");
    }
    const existing = new Map(current.photos.map(row => [row.key, row]));
    const fresh = [];
    for (const row of incoming.photos) {
      const prior = existing.get(row.key);
      if (!prior) fresh.push(row);
      else if (!same(prior, row)) conflicts.add("фотографии готовок");
    }
    const storage = encodeStorage(data);
    const session = encodeStorage(tabs);
    parseStorage(storage);
    parseStorage(session, true);
    const syncNeeded = sharedKeys.some(key => target.storage[key] !== storage[key]) ||
      (file.pendingCloud === true && !target.pendingCloud && sharedKeys.some(key => storage[key] !== undefined));
    return { target, storage, session, fresh, conflicts: [...conflicts], hasExisting, syncNeeded,
      changed: !same(target.storage, storage) || !same(target.session, session) || fresh.length > 0 || syncNeeded };
  }
  function applyStorage(storage, before, after, applied) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const old = before[key] ?? null;
      const value = after[key] ?? null;
      if (old === value) continue;
      // Без изменения исходной ревизии нельзя писать поверх другой вкладки.
      if (storage.getItem(key) !== old) throw Error("Данные изменились во время переноса.");
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      applied.push({ storage, key, old, value });
    }
  }
  function rollback(applied) {
    for (const { storage, key, old, value } of applied.reverse()) {
      // Если параллельно появился более свежий вариант, сохраняем его.
      if (storage.getItem(key) !== value) continue;
      if (old === null) storage.removeItem(key);
      else storage.setItem(key, old);
    }
  }
  async function apply(prepared) {
    if (prepared.conflicts.length) throw Error("Сначала разрешите конфликты.");
    const db = await openDb(true);
    const applied = [];
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("photos", "readwrite");
        const store = tx.objectStore("photos");
        let reason;
        const failWrite = error => { reason = error; tx.abort(); };
        tx.onabort = () => {
          try { rollback(applied); }
          catch { return reject(Error("Не удалось полностью отменить запись. Используйте сохранённые копии обоих адресов.")); }
          reject(reason || Error("Не удалось перенести фотографии. Освободите место и повторите попытку."));
        };
        tx.oncomplete = resolve;
        listPhotos(store, rows => {
          try {
            if (!same(prepared.target.storage, readStorage(localStorage)) || !same(prepared.target.session, readStorage(sessionStorage, true)) ||
              !same(prepared.target.photos, rows)) throw Error("Данные изменились. Выберите файл заново.");
            // Сначала проверяем возможность добавления снимков. Запись localStorage
            // происходит в том же активном IDB-транзакционном callback; при её сбое откатываем обе части.
            for (const row of prepared.fresh) store.add({ revision: row.revision, data: decode(row.data) }, row.key);
            applyStorage(localStorage, prepared.target.storage, prepared.storage, applied);
            applyStorage(sessionStorage, prepared.target.session, prepared.session, applied);
            if (prepared.syncNeeded) {
              const metadata = ["recipes.sync.baseAt", "recipes.sync.receipt", "recipes.sync.dirty", "recipes.updatedAt"];
              const before = Object.fromEntries(metadata.map(key => [key, localStorage.getItem(key)]));
              // При следующем подключении Gist объединит перенесённую книгу с облаком.
              applyStorage(localStorage, before, { "recipes.sync.dirty": "1", "recipes.updatedAt": new Date().toISOString() }, applied);
            }
          } catch (error) { failWrite(error); }
        }, failWrite);
      });
    } finally { db.close(); }
    const saved = await snapshot();
    if (!same(saved.storage, prepared.storage) || !same(saved.session, prepared.session) || !same(
      [...saved.photos].sort((a,b) => a.key.localeCompare(b.key)),
      [...prepared.target.photos, ...prepared.fresh].sort((a,b) => a.key.localeCompare(b.key)))) {
      throw Error("Данные изменились после записи. Сохраните обе копии и повторите проверку.");
    }
    return saved;
  }
  function conflictTitle(key) {
    const labels = {
      "recipes.data": "рецепты", "recipes.products": "продукты", "recipes.menu": "меню", "recipes.seeded": "стартовая книга",
      "recipes.tombstones": "метки удаления", "recipes.profiles": "профили и личные заметки", "recipes.planner": "покупки и шаблоны",
      "recipes.tinctures": "настойки", "recipes.canning": "автоклав", "recipes.cookLog": "дневник готовок",
      "recipes.cookware": "посуда",
      "recipes.cook": "текущая готовка", "recipes.cookLarge": "размер текста", "recipes.trash": "корзина",
      "recipes.reviewDraft": "черновик сверки", "recipes.newDraft": "черновик рецепта", "recipes.theme": "оформление",
      "recipes.profile": "выбранный профиль", "recipes.timers": "таймеры", "recipes.home": "главная страница",
      "recipes.view": "текущий раздел", "recipes.selected": "выбранный рецепт",
      "recipes.weekly.shared.v1": "недельные меню, запасы и закупки", "recipes.weekly.private.v1": "личные ответы и черновик недельного меню"
    };
    const mapped = Object.keys(labels).find(prefix => key === prefix || key.startsWith(prefix + ".") || key.startsWith(prefix + ": "));
    return mapped ? labels[mapped] + (key.startsWith(mapped + ": ") ? key.slice(mapped.length) : "") : key;
  }
  function summary(file) {
    const storage = parseStorage(file.storage);
    const diary = Object.entries(storage).filter(([key]) => key.startsWith("recipes.cookLog."));
    const n = data => Array.isArray(data) ? data.length : 0;
    return ["Сохранённых рецептов: " + n(storage[STORAGE_KEYS.recipes]) + " (встроенные добавятся при открытии книги)", "Личных продуктов: " + n(storage[STORAGE_KEYS.products]),
      "Профилей: " + n(storage[STORAGE_KEYS.profiles]?.members), "Записей дневника: " + diary.reduce((total, [, rows]) => total + n(rows), 0),
      "Фотографий готовок: " + file.photos.length, "Записей корзины: " + n(storage["recipes.trash.v1"]),
      "Черновиков: " + [...Object.keys(file.storage), ...Object.keys(file.session)].filter(key => drafts.test(key)).length,
      ...(storage["recipes.weekly.shared.v1"] ? ["Недельных меню: " + n(storage["recipes.weekly.shared.v1"].plans)] : []),
      ...(storage["recipes.weekly.private.v1"] ? ["Личные ответы и черновик недельного меню: включены в копию."] : []),
      ...(file.unknownCount ? ["Неизвестных разделов: " + file.unknownCount + ". Они не попали в копию, обратитесь за помощью до переноса."] : [])].join("\n");
  }
  return { snapshot, inspect, plan, apply, summary, conflictTitle };
})();

// Содержимое файла обрабатывается исключительно на странице. Оно не отправляется по сети.
(() => {
  const el = id => document.getElementById(id);
  const exporter = el("transferExport");
  const picker = el("transferFile");
  const importer = el("transferImport");
  const checked = el("transferConfirm");
  let prepared, busy = false;
  const refresh = () => { importer.disabled = busy || !prepared || prepared.conflicts.length > 0 || !prepared.changed || (prepared.hasExisting && !checked.checked); };
  el("transferHere").textContent = "Текущий адрес: " + location.origin + new URL(".", location.href).pathname;
  if (location.hostname === "recipes.leo-workbench.msk.ru") {
    el("transferOther").href = "https://leonidan1988.github.io/recipes/transfer.html";
    el("transferOther").textContent = "Перейти на старый адрес";
  }
  exporter.addEventListener("click", async () => {
    if (busy) return;
    busy = exporter.disabled = picker.disabled = true;
    refresh();
    const status = el("transferExportStatus");
    status.textContent = "Собираю записи и фотографии…";
    try {
      const file = await deviceTransfer.snapshot();
      const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "recipes-full-" + location.hostname + "-" + file.exportedAt.replace(/[:.]/g, "-") + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      status.textContent = "Копия подготовлена. Проверьте, что файл сохранился.\n" + deviceTransfer.summary(file);
    } catch (error) { status.textContent = error.message || "Не удалось скачать полную копию."; }
    finally { busy = exporter.disabled = picker.disabled = false; refresh(); }
  });
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    prepared = null;
    checked.checked = false;
    el("transferConfirmWrap").hidden = true;
    el("transferImportStatus").textContent = "";
    const preview = el("transferPreview");
    preview.textContent = file ? "Проверяю файл и текущую книгу…" : "";
    if (!file) return refresh();
    busy = exporter.disabled = picker.disabled = true;
    refresh();
    try {
      const incoming = JSON.parse(await file.text());
      deviceTransfer.inspect(incoming);
      prepared = deviceTransfer.plan(incoming, await deviceTransfer.snapshot());
      const info = deviceTransfer.summary(incoming);
      if (prepared.conflicts.length) preview.textContent = "Перенос остановлен: отличаются записи в разделах " + [...new Set(prepared.conflicts.map(deviceTransfer.conflictTitle))].join(", ") + ". Скачайте отдельные копии обоих адресов и сохраните их для сверки.\n\n" + info;
      else if (!prepared.changed) preview.textContent = "Все записи файла уже есть на этом адресе.\n" + info;
      else {
        preview.textContent = "Файл проверен. Новых фотографий: " + prepared.fresh.length + ". Действующие записи будут сохранены.\n" + info;
        el("transferConfirmWrap").hidden = !prepared.hasExisting;
      }
    } catch (error) { preview.textContent = error.message || "Не удалось проверить файл."; prepared = null; }
    finally { busy = exporter.disabled = picker.disabled = false; refresh(); }
  });
  checked.addEventListener("change", refresh);
  importer.addEventListener("click", async () => {
    if (importer.disabled || !prepared || busy) return;
    busy = exporter.disabled = picker.disabled = true;
    refresh();
    const status = el("transferImportStatus");
    status.textContent = "Восстанавливаю копию…";
    try {
      const restored = await deviceTransfer.apply(prepared);
      status.textContent = "Данные восстановлены и сверены с файлом. Откройте книгу и проверьте свои записи.\n" + deviceTransfer.summary(restored);
      prepared = null;
      el("transferConfirmWrap").hidden = true;
    } catch (error) { status.textContent = error.message || "Не удалось восстановить копию."; prepared = null; }
    finally { busy = exporter.disabled = picker.disabled = false; refresh(); }
  });
})();
