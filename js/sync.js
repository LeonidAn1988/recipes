// Облачное сохранение книги в секретный GitHub Gist.
//
// Каждое устройство держит свою копию в localStorage, а Gist служит общей
// точкой: после любой правки книга целиком уходит в облако, при запуске и при
// возврате в приложение подтягивается более свежая версия. Для журналов
// запоминаем общую базу и при пересечении правок просим выбрать версию.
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
  receipt: "recipes.sync.receipt",
  journals: "recipes.sync.journalBase.v1"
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
let syncCheckedAt = 0;
let syncRenderDue = false;
let syncReadDue = false;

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
  requireReadableBook();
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
  if (gist?.public === true) throw new Error("Эта книга общедоступна. Синхронизация остановлена.");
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
  let match=null;
  for (let page = 1; page <= 10; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    for (const hit of list.filter(g => g.files && g.files[GIST_FILE])) {
      if (hit.public===true) throw new Error("Обнаружена общедоступная книга. Проверьте настройки доступа на GitHub.");
      if (match && match!==hit.id) throw new Error("В аккаунте несколько книг с одинаковым именем. Уточните, какая из них нужна. Данные не изменены.");
      match=hit.id;
    }
    if (list.length < 100) return match;
  }
  throw new Error("Не удалось проверить весь список книг. Повторите подключение позже.");
}

// --- Отправка и получение ---

// Пока человек вводит текст или готовит по шагам, фоновые проверки облака
// не трогают страницу (кроме первой загрузки и явных отправок).
function syncBusy() {
  const a = document.activeElement;
  const typing = a && (/^(input|textarea|select)$/i.test(a.tagName)) && a.type !== "checkbox";
  const cooking = typeof cook !== "undefined" && cook;
  const modal = typeof visibleModals==="function" && visibleModals().length;
  return Boolean(typing || cooking || modal);
}

function writeBookData(data, updatedAt, baseAt, dirty, forgetReceipt = false, journalBase) {
  requireReadableBook();
  const changes = {
    [SYNC_KEYS.updatedAt]: updatedAt,
    [SYNC_KEYS.baseAt]: baseAt,
    [SYNC_KEYS.dirty]: dirty ? "1" : null
  };
  if (forgetReceipt) changes[SYNC_KEYS.receipt] = null;
  if (journalBase!==undefined) changes[SYNC_KEYS.journals] = journalBase;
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
  return SYNCED_KEYS.some(k => !journalKeys.includes(k) && !sameSyncValue(merged[k], original[k])) ? merged : null;
}

const journalKeys = [STORAGE_KEYS.tinctures,STORAGE_KEYS.canning];
const journalSlice = data => Object.fromEntries(journalKeys.map(k=>[k,data?.[k]??null]));
// Не дублируем остальную книгу и фотографии. Вторая точка сравнения нужна
// при двух PATCH из одной базы, когда подтверждённая отправка затёрта.
function journalCheckpoint(gistId,at,data,prior) {
  const current=journalSlice(data);
  const before=prior && journalSlice(prior);
  const previous=before && !sameSyncValue(current,before) ? before : undefined;
  return JSON.stringify({gistId,at,current,previous});
}

let journalConflict=null;
const journalDecisions=new Map();
function chooseJournalVersion(part) {
  const signature=JSON.stringify([localStorage.getItem(SYNC_KEYS.gistId),part.type,part.row.id,part.key,part.local,part.cloud]);
  const answer=journalDecisions.get(signature);
  if (answer) return part[answer];
  journalConflict={...part,signature};
  throw new Error("В журнале две версии записи. Откройте «Облако» и выберите нужную. Обе версии сохранены.");
}

function journalCheck(data) {
  validateBook({tinctures:data[STORAGE_KEYS.tinctures],canning:data[STORAGE_KEYS.canning]});
}

// Сверка с облаком:
// • облако не менялось с нашей последней синхронизации — отправляем свои правки;
// • облако менялось, своих правок нет — забираем облачную книгу;
// • менялось и то и другое — сливаем по записям (merge.js) и отправляем итог.
async function syncWithCloud({ force = false } = {}) {
  if (!syncConfigured()) return;
  if (!force && syncBusy()) { syncReadDue=true; return; }
  syncReadDue=false;
  const gistId = localStorage.getItem(SYNC_KEYS.gistId);
  const token = localStorage.getItem(SYNC_KEYS.token);
  const connected = () => gistId === localStorage.getItem(SYNC_KEYS.gistId) &&
    token === localStorage.getItem(SYNC_KEYS.token);
  if (localStorage.getItem(SYNC_KEYS.dirty)) setSyncState("pending");
  const base = localStorage.getItem(SYNC_KEYS.baseAt);
  try {
    requireReadableBook();
    const book = await readGistBook(await gh("/gists/" + gistId));
    requireReadableBook();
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
    const meta=readJson(SYNC_KEYS.journals,null);
    const checkpoint=meta?.gistId===gistId && meta.at===base ? meta : null;
    const conflict = Boolean(receipt && book.receipts && book.receipts[receipt.writer] !== receipt.id);
    const oldWriter = receipt && !book.receipts && checkpoint?.previous;
    // У разных устройств может совпасть миллисекунда сохранения.
    const journalChanged=checkpoint && !sameSyncValue(checkpoint.current,journalSlice(book.data));
    if (book.updatedAt !== base || conflict || !checkpoint || journalConflict || journalChanged) {
      const local=snapshot().data;
      journalCheck(local);
      const merged = dirty ? mergeBooks(local, book.data)
        : conflict ? recoverConcurrentUpload(book.data) : null;
      const ancestor = (conflict || oldWriter) && checkpoint?.previous ? checkpoint.previous :
        checkpoint?.current || (!conflict && base===book.updatedAt ? book.data : null);
      const result=merged || {...book.data};
      mergeJournalSections(result,local,book.data,ancestor,chooseJournalVersion,sameSyncValue);
      journalCheck(result);
      dirty=Boolean(merged) || journalKeys.some(k=>!sameSyncValue(result[k]??null,book.data[k]??null)) ||
        !sameSyncValue(result[STORAGE_KEYS.tombstones]||{},book.data[STORAGE_KEYS.tombstones]||{});
      const anchor=journalCheckpoint(gistId,book.updatedAt,book.data);
      if (dirty || book.updatedAt!==base || conflict || journalConflict || journalChanged) {
        writeBookData(result,dirty ? nextLocalVersion(book.updatedAt) : book.updatedAt,
          book.updatedAt,dirty,conflict || !book.receipts || !receipt,anchor);
        refreshAfterSync();
      } else {
        localStorage.setItem(SYNC_KEYS.journals,anchor);
      }
      journalConflict=null;
      journalDecisions.clear();
    }
    if (dirty) {
      const snap = snapshot();
      journalCheck(snap.data);
      const writer = receipt?.writer || newId("device");
      const id = newId("upload");
      snap.receipts = { ...book.receipts, [writer]: id };
      await gh("/gists/" + gistId, {
        method: "PATCH",
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(snap) } } })
      });
      if (connected()) acknowledgeUpload(snap, { gistId, writer, id },book.data);
    } else {
      syncCheckedAt=Date.now();
      setSyncState(localStorage.getItem(SYNC_KEYS.dirty) ? "pending" : "ok");
    }
  } catch (e) {
    if (!connected()) return;
    console.warn("Облачное сохранение:", e.message);
    setSyncState("error",e.name==="TypeError" ? "Не удалось связаться с облаком. Записи остались на устройстве." : e.message);
  }
}

// PATCH или создание Gist подтверждают ровно ту версию, которую отправили.
// Сохранение формы во время запроса требует ещё одной отправки.
function acknowledgeUpload(snap, receipt, prior) {
  const changed = localStorage.getItem(SYNC_KEYS.updatedAt) !== snap.updatedAt;
  writeStorageBatch({
    [SYNC_KEYS.baseAt]: snap.updatedAt,
    [SYNC_KEYS.receipt]: receipt ? JSON.stringify(receipt) : null,
    [SYNC_KEYS.journals]: journalCheckpoint(localStorage.getItem(SYNC_KEYS.gistId),snap.updatedAt,snap.data,prior),
    [SYNC_KEYS.dirty]: changed ? "1" : null
  });
  if (changed) noteLocalChange();
  else {
    clearTimeout(pushTimer);
    pushTimer = null;
    syncCheckedAt=Date.now();
    setSyncState("ok");
    // Успех PATCH ещё не гарантирует, что другая одновременная отправка
    // не заняла его место. Сверяем именно последнюю отправку журнала.
    if (receipt && prior && !sameSyncValue(journalSlice(prior),journalSlice(snap.data))) {
      setTimeout(()=>{
        if (document.visibilityState==="visible" && navigator.onLine!==false &&
            !syncRunning && !localStorage.getItem(SYNC_KEYS.dirty) &&
            readJson(SYNC_KEYS.receipt,null)?.id===receipt.id) pullFromCloud();
      },3500);
    }
  }
}

// Данные в памяти страницы обновляем всегда (иначе следующее сохранение
// формы записало бы устаревший список поверх слитого), а перерисовку —
// только когда человек не вводит текст.
function refreshAfterSync() {
  syncRenderDue=syncBusy();
  if (syncRenderDue && typeof activeView!=="undefined" && activeView==="canning" &&
      typeof resetCanningCheck==="function" && document.getElementById("cannerChecked") &&
      canningBefore!==canningConfig(canningSettings())) resetCanningCheck();
  if (typeof reloadAppState === "function") reloadAppState({ render: !syncRenderDue });
  else location.reload();
}

function finishDeferredSync() {
  if (syncBusy()) return;
  if (syncRenderDue) refreshAfterSync();
  if (syncReadDue && syncConfigured()) pullFromCloud();
}

function syncJournalView() {
  return typeof activeView!=="undefined" && (activeView==="canning" || activeView==="tinctures");
}

function checkJournalOnOpen() {
  if (syncConfigured() && syncJournalView() && !syncRunning && Date.now()-syncCheckedAt>15000) pullFromCloud();
}

// --- Подключение ---

// Окно подключения: ссылка на создание токена — обычная ссылка, по которой
// нажимает сам пользователь, иначе Safari блокирует открытие как всплывающее окно.
function openSyncModal() {
  document.getElementById("syncToken").value = "";
  document.getElementById("syncModal").classList.remove("hidden");
}

function closeSyncModal() {
  document.getElementById("syncToken").value = "";
  document.getElementById("syncModal").classList.add("hidden");
}

async function connectCloud(token) {
  setSyncState("pending");
  try {
    requireReadableBook();
    localStorage.setItem(SYNC_KEYS.token, token);
    const existing = await findExistingGist();
    const previous=readJson(SYNC_KEYS.journals,null);
    if (existing) {
      const sameBook=previous?.gistId===existing;
      const hasData=localStorage.getItem(SYNC_KEYS.dirty) || journalKeys.some(k=>localStorage.getItem(k));
      if (!sameBook && hasData && !confirm("На устройстве есть свои данные. Подключить эту книгу и объединить записи? Синхронизация охватывает всю книгу, включая оба журнала. Перед объединением можно отменить подключение и сделать экспорт.")) {
        localStorage.removeItem(SYNC_KEYS.token);
        setSyncState("off");
        return;
      }
      localStorage.setItem(SYNC_KEYS.gistId, existing);
      if (!sameBook) {
        localStorage.removeItem(SYNC_KEYS.baseAt);
        localStorage.removeItem(SYNC_KEYS.receipt);
        if (hasData) localStorage.setItem(SYNC_KEYS.dirty,"1");
      }
      closeSyncModal();
      // Первое скачивание — всегда, даже если фокус остался в поле токена.
      await pullFromCloud({ force: true });
      return;
    }
    if ((previous || localStorage.getItem(SYNC_KEYS.dirty) || journalKeys.some(k=>localStorage.getItem(k))) &&
        !confirm("В этом аккаунте книга не найдена. Создать новую облачную копию всей местной книги? Если ожидали увидеть существующую, отмените подключение и проверьте аккаунт.")) {
      localStorage.removeItem(SYNC_KEYS.token);
      setSyncState("off");
      return;
    }
    if (!localStorage.getItem(SYNC_KEYS.updatedAt)) {
      localStorage.setItem(SYNC_KEYS.updatedAt, new Date().toISOString());
    }
    const snap = snapshot();
    journalCheck(snap.data);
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
    alert("Книга сохранена в облаке. На другом устройстве подключите тот же аккаунт GitHub. Сравните номера книги и число записей.");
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

function journalVersionText(data) {
  if (!data) return "Запись удалена";
  const names={
    notes:"Заметка", note:"Примечание", title:"Название", label:"Партия", date:"Дата", startDate:"Заложена",
    strained:"Процежена", strainedOn:"Дата процеживания", finished:"Выпита", finishedOn:"Дата окончания",
    base:"Основа", baseVolume:"Основы, мл", baseAbv:"Крепость основы, %", ingredients:"Состав", sugar:"Сахар, г",
    abv:"Крепость, %", volume:"Объём, мл", finalVolume:"Выход, мл", infuseDays:"Дней настаивания", restDays:"Дней отдыха",
    model:"Аппарат", product:"Продукт", jar:"Банка", temp:"Температура, °C", minutes:"Минут", jarLabel:"Тара", mode:"Режим",
    jars:"Банок", left:"Осталось", perJar:"На банку, г", rawKg:"Всего, кг", capacity:"За загрузку", elevation:"Высота, м",
    lids:"Крышки", gauge:"Манометр", canner:"Тип", productId:"Продукт", jarId:"Банка", steps:"Как готовить", video:"Видео",
    tinctureBasis:"Исходная закладка", amount:"Количество", name:"Продукт", unit:"Единица", jarStandard:"Стандарт банки"
  };
  function format(v) {
    if (v==null || v==="") return "нет";
    if (typeof v==="boolean") return v?"да":"нет";
    if (Array.isArray(v)) return v.map(format).join(", ") || "нет";
    if (typeof v==="object") return Object.entries(v).filter(([k])=>!["stockRevision","stockChanges","id","restoredFrom","updatedAt"].includes(k))
      .map(([k,item])=>{
        if(k==="statusHistory") return "Изменений статуса — "+(item?.length || 0);
        if(k==="jarId" && typeof CANNING_JARS!=="undefined") item=CANNING_JARS.find(j=>j.id===item)?.label||item;
        if(k==="productId" && typeof CANNING_PRODUCTS!=="undefined") item=CANNING_PRODUCTS.find(p=>p.id===item)?.label||item;
        if(k==="lids" && typeof LID_TYPES!=="undefined") item=LID_TYPES[item]||item;
        if(k==="canner" && typeof CANNER_TYPES!=="undefined") item=CANNER_TYPES[item]||item;
        return (names[k]||k)+" — "+format(item);
      }).join("\n") || "Не указано";
    return String(v);
  }
  return format(data);
}

function showJournalConflict(part) {
  const title={bottles:"Бутылка",recipes:"Рецепт настойки",batches:"Партия",makerModes:"Режим",settings:"Настройки автоклава"}[part.type];
  const label=part.row.title||part.row.label||part.row.product||part.row.date;
  const heading=title+(label?" «"+label+"»":"");
  const hint=part.key==="left"?"Проверьте фактический остаток банок. ":"";
  const select=side=>async()=>{
    closeModal(el("bookChoiceModal"));
    if (part===journalConflict) journalDecisions.set(part.signature,side);
    setSyncState("pending");
    await pushToCloud();
    if (journalConflict && journalConflict!==part && !visibleModals().length) showJournalConflict(journalConflict);
  };
  const button=(value,side,label)=>({
    label:value?label:"Подтвердить удаление", style:value?"secondary":"danger",run:select(side)
  });
  showBookChoice(heading,hint+"Данные изменились на обоих устройствах. Выберите вариант для общей книги. До выбора обмен приостановлен.",[
    {label:"Решить позже",style:"secondary"},
    button(part.local,"local","Оставить с этого устройства"),
    button(part.cloud,"cloud","Взять из облака")
  ]);
  const message=el("bookChoiceMessage");
  for (const [label,record] of [["На этом устройстве",part.local],["В облаке",part.cloud]]) {
    const box=document.createElement("span"),heading=document.createElement("strong");
    box.className="journal-version";
    heading.textContent=label;
    box.append(heading,document.createTextNode(journalVersionText(record)));
    message.appendChild(box);
  }
}

function handleSyncClick() {
  if (!syncConfigured()) return openSyncModal();
  if (journalConflict) return showJournalConflict(journalConflict);
  const t=loadSection("tinctures"), c=loadSection("canning");
  const number=localStorage.getItem(SYNC_KEYS.gistId).slice(-6).toUpperCase();
  const status=syncState==="error" ? el("syncBtn").title :
    syncState==="pending"?"Идёт обмен данными.":syncCheckedAt?
      "Последняя проверка в "+new Date(syncCheckedAt).toLocaleTimeString("ru-RU")+".":"Облако подключено.";
  const summary="На устройстве сохранено бутылок — "+(t.bottles?.length||0)+", рецептов настоек — "+(t.recipes?.length||0)+
    ", партий — "+(c.batches?.length||0)+", режимов — "+(c.settings?.makerModes?.length||0)+".";
  const close=()=>closeModal(el("bookChoiceModal"));
  showBookChoice("Общая книга · "+number,status+" "+summary+" Сравните номер книги на телефоне и компьютере. Обмен охватывает всю книгу.",[
    {label:"Синхронизировать сейчас",style:"primary",run:async()=>{
      close();setSyncState("pending");await pushToCloud();
      if (journalConflict && !visibleModals().length) showJournalConflict(journalConflict);
    }},
    {label:"Закрыть",style:"secondary"},
    {label:"Отключить на этом устройстве",style:"secondary",run:()=>{
      const note=localStorage.getItem(SYNC_KEYS.dirty)?"Есть неотправленные изменения. Они останутся только на этом устройстве. ":"";
      if (!confirm(note+"Отключить облако? Книга на устройстве сохранится.")) return;
      localStorage.removeItem(SYNC_KEYS.token);
      localStorage.removeItem(SYNC_KEYS.gistId);
      syncCheckedAt=0;journalDecisions.clear();journalConflict=null;
      close();setSyncState("off");
    }}
  ]);
}

function displayJournalStatus() {
  const offline=typeof navigator!=="undefined" && navigator.onLine===false;
  const saved=syncCheckedAt ? "Сверено в "+new Date(syncCheckedAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}) : "Облако подключено";
  const label=syncState==="off" ? "Только на устройстве · Подключить облако" :
    journalConflict?"Две версии записи · Сравнить":offline?"Нет сети · Сохранено на устройстве":
    syncState==="error"?"Ошибка обмена · Проверить":syncState==="pending"?"Синхронизация…":saved+" · Облако";
  for(const id of ["tnCloud","canCloud"]) {
    const link=document.getElementById(id);
    if (!link) continue;
    link.textContent=label;
    link.dataset.state=journalConflict?"error":syncState;
  }
}

function setSyncState(state, message) {
  syncState = state;
  displayJournalStatus();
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
  for (const id of ["tnCloud","canCloud"]) document.getElementById(id)?.addEventListener("click",handleSyncClick);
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
  // При постоянном открытии журналов забираем новые записи и повторяем
  // прерванные отправки. Не заменяем текст в открытой форме.
  setInterval(() => {
    if (!syncConfigured() || document.visibilityState!=="visible" || navigator.onLine===false || syncRunning) return;
    if (syncJournalView() || (typeof activeView!=="undefined" && activeView==="menu")) pullFromCloud();
  },45000);
  document.addEventListener("focusout",()=>{
    if (syncRenderDue || syncReadDue) setTimeout(finishDeferredSync,100);
  });
  window.addEventListener("offline",displayJournalStatus);
  window.addEventListener("online", () => {
    displayJournalStatus();
    if (localStorage.getItem(SYNC_KEYS.dirty)) pushToCloud();
    else if (syncConfigured()) pullFromCloud();
  });
}

document.addEventListener("DOMContentLoaded", initSync);
