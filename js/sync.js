// Облачное сохранение книги в секретный GitHub Gist.
//
// Каждое устройство держит свою копию в localStorage, а Gist служит общей
// точкой: после любой правки книга целиком уходит в облако, при запуске и при
// возврате в приложение подтягивается более свежая версия. Конфликты решаются
// по времени последней правки — для одного владельца этого достаточно.
//
// Токен (classic, только право gist) вводит сам пользователь один раз на
// каждом устройстве; хранится он в localStorage этого устройства.

const SYNC_KEYS = {
  token: "recipes.sync.token",
  gistId: "recipes.sync.gistId",
  updatedAt: "recipes.updatedAt",
  dirty: "recipes.sync.dirty",
  // Версия облака (её updatedAt), с которой это устройство синхронизировалось
  // последний раз. Если в облаке уже другая — сначала сливаем, потом пишем.
  baseAt: "recipes.sync.baseAt",
  receipt: "recipes.sync.receipt"
};

// Ключи, которые составляют книгу и уезжают в облако.
// Профиль устройства («кто я») и тема оформления — личные, в облако не идут.
const SYNCED_KEYS = [
  STORAGE_KEYS.recipes, STORAGE_KEYS.products, STORAGE_KEYS.menu, STORAGE_KEYS.seeded,
  STORAGE_KEYS.tinctures, STORAGE_KEYS.canning, STORAGE_KEYS.profiles, STORAGE_KEYS.planner,
  STORAGE_KEYS.tombstones
];

const GIST_FILE = "recipes-book.json";
const GIST_DESCRIPTION = "Книга рецептов — облачное сохранение";

let pushTimer = null;
let syncState = "off"; // off | ok | pending | error

function syncConfigured() {
  return Boolean(localStorage.getItem(SYNC_KEYS.token) && localStorage.getItem(SYNC_KEYS.gistId));
}

// Начальное заполнение не делает новое устройство источником правок.
// У двух сохранений за одну миллисекунду тоже должны быть разные версии.
function nextLocalVersion(remoteVersion) {
  const previous = Date.parse(localStorage.getItem(SYNC_KEYS.updatedAt));
  const remote = Date.parse(remoteVersion);
  return new Date(Math.max(Date.now(), (previous || 0) + 1, (remote || 0) + 1)).toISOString();
}

function localSyncChanges() {
  if (document.readyState === "loading") return null;
  return { [SYNC_KEYS.updatedAt]: nextLocalVersion(), [SYNC_KEYS.dirty]: "1" };
}

function noteLocalChange() {
  if (!syncConfigured()) return;
  if (syncState !== "pending") setSyncState("pending");
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushToCloud, 1500);
}

// --- GitHub API ---

async function gh(path, options = {}) {
  const res = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + localStorage.getItem(SYNC_KEYS.token),
      ...(options.body ? { "Content-Type": "application/json" } : {})
    },
    cache: "no-store"
  });
  if (res.status === 401) throw new Error("GitHub отклонил токен — возможно, он отозван или истёк.");
  if (!res.ok) throw new Error("GitHub ответил ошибкой " + res.status + ".");
  return res.json();
}

function snapshot() {
  const data = {};
  SYNCED_KEYS.forEach(k => { data[k] = JSON.parse(localStorage.getItem(k) || "null"); });
  if (Array.isArray(data[STORAGE_KEYS.recipes])) {
    data[STORAGE_KEYS.recipes].forEach(r => {
      normalizeLegacyRecipe(r);
      delete r.sourceText;
    });
  }
  return {
    format: EXPORT_FORMAT + "-sync",
    updatedAt: localStorage.getItem(SYNC_KEYS.updatedAt) || new Date().toISOString(),
    data
  };
}

async function readGistBook(gist) {
  const file = gist.files && gist.files[GIST_FILE];
  if (!file) throw new Error("В облаке отсутствует файл книги.");
  let text = file.content;
  if (file.truncated) {
    const response = await fetch(file.raw_url, { cache: "no-store" });
    if (!response.ok) throw new Error("Не удалось прочитать полную книгу из облака.");
    text = await response.text();
  }
  let book;
  try {
    book = JSON.parse(text);
  } catch {
    throw new Error("Повреждён файл книги в облаке. Синхронизация остановлена.");
  }
  const data = book?.data;
  // Старые форматы содержали первые 4, 7 или 8 ключей. Отсутствие
  // раздела из середины списка означает неполную копию.
  const keyCount = bookObject(data) ? SYNCED_KEYS.filter(k => Object.hasOwn(data, k)).length : 0;
  if (book?.format !== EXPORT_FORMAT + "-sync" || !bookString(book.updatedAt) ||
      !Number.isFinite(Date.parse(book.updatedAt)) || !bookObject(data) ||
      (book.receipts != null && !bookMap(book.receipts, bookId)) ||
      ![4, 7, 8, SYNCED_KEYS.length].includes(keyCount) ||
      !SYNCED_KEYS.slice(0, keyCount).every(k => Object.hasOwn(data, k)) ||
      (data[STORAGE_KEYS.seeded] != null && !bookList(data[STORAGE_KEYS.seeded], bookId)) ||
      (data[STORAGE_KEYS.tombstones] != null && !bookObject(data[STORAGE_KEYS.tombstones]))) {
    throw new Error("Не удалось проверить полноту облачной книги. Синхронизация остановлена.");
  }
  const sections = Object.fromEntries(Object.entries(STORAGE_KEYS).map(([name, k]) => [name, data[k]]));
  if (Array.isArray(sections.recipes)) sections.recipes.forEach(normalizeLegacyRecipe);
  validateBook({ ...sections, customProducts: sections.products });
  return book;
}

async function findExistingGist() {
  for (let page = 1; page <= 10; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    const hit = list.find(g => g.files && g.files[GIST_FILE]);
    if (hit) return hit.id;
    if (list.length < 100) return null;
  }
  return null;
}

// --- Отправка и получение ---

// Пока человек вводит текст или готовит по шагам, фоновые проверки облака
// не трогают страницу (кроме первой загрузки и явных отправок).
function syncBusy() {
  const a = document.activeElement;
  const typing = a && (/^(input|textarea|select)$/i.test(a.tagName)) && a.type !== "checkbox";
  const cooking = typeof cook !== "undefined" && cook;
  return Boolean(typing || cooking);
}

function writeBookData(data, updatedAt, baseAt, dirty, forgetReceipt = false) {
  const changes = {
    [SYNC_KEYS.updatedAt]: updatedAt,
    [SYNC_KEYS.baseAt]: baseAt,
    [SYNC_KEYS.dirty]: dirty ? "1" : null
  };
  if (forgetReceipt) changes[SYNC_KEYS.receipt] = null;
  SYNCED_KEYS.forEach(k => {
    // Старое облако не знает новых разделов, их локальные данные сохраняем.
    if (Object.hasOwn(data, k)) changes[k] = data[k] === null ? null : JSON.stringify(data[k]);
  });
  writeStorageBatch(changes, SYNC_KEYS.updatedAt);
}

let syncRunning = null;
let syncAgain = false;

// Если таймер отправки сработал, пока сеть ещё занята, сохраняем запрос
// на повторную сверку. Вторая операция не пересекается с первой.
function runSync(options) {
  if (syncRunning) {
    if (options.force) syncAgain = true;
    return syncRunning;
  }
  syncRunning = syncWithCloud(options).finally(() => {
    syncRunning = null;
    if (syncAgain) {
      syncAgain = false;
      return pushToCloud();
    }
  });
  return syncRunning;
}

function pushToCloud() {
  clearTimeout(pushTimer);
  pushTimer = null;
  return runSync({ force: true });
}

function pullFromCloud(options = {}) {
  return runSync(options);
}

// После объединения порядок полей объекта может измениться. Сравнение
// по структуре не создаёт вторую строковую копию книги с фотографиями.
function sameSyncValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && sameSyncValue(a[k], b[k]));
}

// Два устройства могут получить одну версию до двух успешных PATCH.
// В снимке оставляем лишь последнюю отметку каждого отправителя, без
// содержимого правок. При следующем GET отсутствие подтверждённой отметки
// позволяет заметить затёртый PATCH, даже если время обеих отправок совпало.
// Старая книга без таких отметок сама по себе не доказывает конфликт.
function recoverConcurrentUpload(remote) {
  const merged = mergeBooks(remote, snapshot().data);
  // Слияние заполняет пустые разделы. Сравниваем в той же форме, чтобы
  // удаление на другом устройстве или пустой раздел не вызвали новый PATCH.
  const original = mergeBooks(remote, remote);
  return SYNCED_KEYS.some(k => !sameSyncValue(merged[k], original[k])) ? merged : null;
}

// Сверка с облаком:
// • облако не менялось с нашей последней синхронизации — отправляем свои правки;
// • облако менялось, своих правок нет — забираем облачную книгу;
// • менялось и то и другое — сливаем по записям (merge.js) и отправляем итог.
async function syncWithCloud({ force = false } = {}) {
  if (!syncConfigured()) return;
  if (!force && syncBusy()) return;
  const gistId = localStorage.getItem(SYNC_KEYS.gistId);
  const token = localStorage.getItem(SYNC_KEYS.token);
  const connected = () => gistId === localStorage.getItem(SYNC_KEYS.gistId) &&
    token === localStorage.getItem(SYNC_KEYS.token);
  if (localStorage.getItem(SYNC_KEYS.dirty)) setSyncState("pending");
  const base = localStorage.getItem(SYNC_KEYS.baseAt);
  try {
    const book = await readGistBook(await gh("/gists/" + gistId));
    if (!connected()) return;
    if (localStorage.getItem(SYNC_KEYS.baseAt) !== base) {
      // Другая вкладка уже обновила книгу, ответ мог устареть.
      syncAgain = true;
      return;
    }

    // Читаем только ПОСЛЕ ответа. Пока шёл GET, пользователь мог внести
    // первую правку на этом устройстве.
    let dirty = Boolean(localStorage.getItem(SYNC_KEYS.dirty));
    const saved = readJson(SYNC_KEYS.receipt, null);
    const receipt = saved?.gistId === gistId ? saved : null;
    const conflict = Boolean(receipt && book.receipts && book.receipts[receipt.writer] !== receipt.id);
    if (book.updatedAt !== base || conflict) {
      const merged = dirty ? mergeBooks(snapshot().data, book.data)
        : conflict ? recoverConcurrentUpload(book.data) : null;
      dirty = Boolean(merged);
      writeBookData(merged || book.data, dirty ? nextLocalVersion(book.updatedAt) : book.updatedAt,
        book.updatedAt, dirty, !dirty && (conflict || !book.receipts || !receipt));
      refreshAfterSync();
    }
    if (dirty) {
      const snap = snapshot();
      const writer = receipt?.writer || newId("device");
      const id = newId("upload");
      snap.receipts = { ...book.receipts, [writer]: id };
      await gh("/gists/" + gistId, {
        method: "PATCH",
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(snap) } } })
      });
      if (connected()) acknowledgeUpload(snap, { gistId, writer, id });
    } else {
      setSyncState(localStorage.getItem(SYNC_KEYS.dirty) ? "pending" : "ok");
    }
  } catch (e) {
    if (!connected()) return;
    console.warn("Облачное сохранение:", e);
    setSyncState("error", e.message);
  }
}

// PATCH или создание Gist подтверждают ровно ту версию, которую отправили.
// Сохранение формы во время запроса требует ещё одной отправки.
function acknowledgeUpload(snap, receipt) {
  const changed = localStorage.getItem(SYNC_KEYS.updatedAt) !== snap.updatedAt;
  writeStorageBatch({
    [SYNC_KEYS.baseAt]: snap.updatedAt,
    [SYNC_KEYS.receipt]: receipt ? JSON.stringify(receipt) : null,
    [SYNC_KEYS.dirty]: changed ? "1" : null
  });
  if (changed) noteLocalChange();
  else {
    clearTimeout(pushTimer);
    pushTimer = null;
    setSyncState("ok");
  }
}

// Данные в памяти страницы обновляем всегда (иначе следующее сохранение
// формы записало бы устаревший список поверх слитого), а перерисовку —
// только когда человек не вводит текст.
function refreshAfterSync() {
  if (typeof reloadAppState === "function") reloadAppState({ render: !syncBusy() });
  else location.reload();
}

// --- Подключение ---

// Окно подключения: ссылка на создание токена — обычная ссылка, по которой
// нажимает сам пользователь, иначе Safari блокирует открытие как всплывающее окно.
function openSyncModal() {
  document.getElementById("syncToken").value = "";
  document.getElementById("syncModal").classList.remove("hidden");
}

function closeSyncModal() {
  document.getElementById("syncModal").classList.add("hidden");
}

async function connectCloud(token) {
  setSyncState("pending");
  try {
    localStorage.setItem(SYNC_KEYS.token, token);
    const existing = await findExistingGist();
    if (existing) {
      localStorage.setItem(SYNC_KEYS.gistId, existing);
      localStorage.removeItem(SYNC_KEYS.baseAt);
      closeSyncModal();
      // Первое скачивание — всегда, даже если фокус остался в поле токена.
      await pullFromCloud({ force: true });
      return;
    }
    if (!localStorage.getItem(SYNC_KEYS.updatedAt)) {
      localStorage.setItem(SYNC_KEYS.updatedAt, new Date().toISOString());
    }
    const snap = snapshot();
    const gist = await gh("/gists", {
      method: "POST",
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: { [GIST_FILE]: { content: JSON.stringify(snap) } }
      })
    });
    localStorage.setItem(SYNC_KEYS.gistId, gist.id);
    acknowledgeUpload(snap);
    closeSyncModal();
    alert("Готово: книга сохранена в облаке. На другом устройстве нажмите «Облако» и вставьте тот же токен.");
  } catch (e) {
    localStorage.removeItem(SYNC_KEYS.token);
    localStorage.removeItem(SYNC_KEYS.gistId);
    setSyncState("off");
    alert("Не удалось подключить облако.\n\n" + e.message);
  }
}

async function handleSyncSubmit(e) {
  e.preventDefault();
  const token = document.getElementById("syncToken").value.trim();
  if (!token) return;
  const btn = document.getElementById("submitSyncBtn");
  btn.disabled = true;
  btn.textContent = "Подключаю…";
  await connectCloud(token);
  btn.disabled = false;
  btn.textContent = "Подключить";
}

function handleSyncClick() {
  if (!syncConfigured()) {
    openSyncModal();
    return;
  }
  if (syncState === "error" && confirm(document.getElementById("syncBtn").title + "\n\nПовторить синхронизацию?")) {
    pushToCloud();
    return;
  }
  if (confirm("Облачное сохранение включено. Отключить его на этом устройстве?\n\nКнига в облаке и на устройстве останется.")) {
    localStorage.removeItem(SYNC_KEYS.token);
    localStorage.removeItem(SYNC_KEYS.gistId);
    setSyncState("off");
  }
}

function setSyncState(state, message) {
  syncState = state;
  const btn = document.getElementById("syncBtn");
  if (!btn) return;
  const labels = { off: "Облако: выкл", ok: "Сохранено", pending: "Сохраняю…", error: "Ошибка" };
  // Значок и подпись раздельно: на телефоне остаётся только значок с точкой-статусом.
  btn.innerHTML = `<span class="sync-icon" aria-hidden="true">☁</span><span class="btn-label">${labels[state]}</span>`;
  btn.dataset.state = state;
  btn.setAttribute("aria-label", "Облако: " + labels[state].toLowerCase());
  btn.title = message || (state === "off" ? "Включить сохранение книги в облако" : "Книга синхронизируется с облаком");
  btn.classList.toggle("sync-error", state === "error");
}

function initSync() {
  document.getElementById("syncBtn").addEventListener("click", handleSyncClick);
  document.getElementById("syncForm").addEventListener("submit", handleSyncSubmit);
  document.getElementById("cancelSyncBtn").addEventListener("click", closeSyncModal);

  setSyncState(syncConfigured() ? "pending" : "off");

  // Браузер может стереть данные сайта; просим оставить их.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Соседняя вкладка может изменить книгу и без облака. Перечитываем
  // сохранённую версию, чтобы при добавлении не затереть её старым списком.
  window.addEventListener("storage", event => {
    if (event.storageArea !== localStorage) return;
    if (event.key === SYNC_KEYS.updatedAt) refreshAfterSync();
    if (event.key === SYNC_KEYS.dirty || event.key === SYNC_KEYS.gistId) {
      setSyncState(!syncConfigured() ? "off" : localStorage.getItem(SYNC_KEYS.dirty) ? "pending" : "ok");
    }
  });

  // Первое скачивание при запуске — всегда.
  pullFromCloud({ force: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pullFromCloud();
    else if (localStorage.getItem(SYNC_KEYS.dirty)) pushToCloud();
  });
  // Пока открыт список покупок, раз в 45 секунд сверяемся с облаком: отметки
  // «куплено» других членов семьи появляются почти сразу.
  setInterval(() => {
    if (syncConfigured() && document.visibilityState === "visible" && typeof activeView !== "undefined" &&
        activeView === "menu" && !localStorage.getItem(SYNC_KEYS.dirty)) pullFromCloud();
  }, 45000);
  window.addEventListener("online", () => {
    if (localStorage.getItem(SYNC_KEYS.dirty)) pushToCloud();
  });
}

document.addEventListener("DOMContentLoaded", initSync);
