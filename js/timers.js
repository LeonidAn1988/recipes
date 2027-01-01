// Кухонные таймеры: запускаются из шага рецепта, идут параллельно, видны
// плашкой внизу экрана. Храним время окончания. Если постоянная запись
// недоступна, пробуем сохранить изменения в пределах этой вкладки.
//
// Когда приложение свёрнуто или телефон заблокирован, помогают системные
// уведомления: при уходе с экрана показываем, во сколько таймер закончится,
// а по окончании — уведомление со звуком. Свёрнутую страницу браузер
// притормаживает (Chrome на Android — до проверки раз в минуту, через
// несколько минут может заморозить; iPhone — уведомления только у приложения,
// добавленного на экран «Домой»), поэтому время окончания на экране
// блокировки — главная гарантия, а сигнал может прийти с опозданием.

const TIMERS_KEY = "recipes.timers";
const TIMERS_RECOVERY_KEY = "recipes.timers.pending";
const TIMERS_TAB_ONLY = "Сохранено только во вкладке.";
let timers = [];
let timerTick = null;
let audioCtx = null;
let timerBase = [];
let timerWarning = "";
let timerReadFailed = false;
let timerPending = "";

function validTimers(list) {
  const seen = new Set();
  return list.filter(t => {
    if (!t || typeof t.id !== "string" || !/^tm-[\w-]+$/.test(t.id) || seen.has(t.id) ||
        typeof t.label !== "string" || !Number.isSafeInteger(t.endsAt) ||
        !Number.isSafeInteger(t.total) || t.total <= 0 ||
        (t.done != null && typeof t.done !== "boolean") ||
        (t.pausedLeft !== null && !(Number.isFinite(t.pausedLeft) && t.pausedLeft >= 0))) return false;
    seen.add(t.id);
    return true;
  });
}

function readTimers() {
  let raw;
  try { raw = localStorage.getItem(TIMERS_KEY); }
  catch { timerReadFailed = true; return null; }
  timerReadFailed = false;
  if (raw === null) return [];
  let saved;
  try { saved = JSON.parse(raw); } catch { saved = null; }
  const rows = Array.isArray(saved) ? validTimers(saved) : [];
  if (!Array.isArray(saved) || rows.length !== saved.length) {
    timerWarning = "Таймеры повреждены. Проверьте время.";
  }
  return rows;
}

// Учитываем изменения другой вкладки, даже если событие storage ещё в очереди.
// Отсутствие прежде известного таймера означает его отмену. Время последнего
// звука не меняет срок и не должно мешать восстановить паузу.
function mergeTimerChanges(saved) {
  const base = new Map(timerBase.map(t => [t.id, t]));
  const next = new Map(timers.map(t => [t.id, t]));
  const result = new Map(saved.map(t => [t.id, t]));
  const same = (a, b) => a === b || (a && b && a.endsAt === b.endsAt &&
    a.pausedLeft === b.pausedLeft && a.total === b.total && !!a.done === !!b.done);
  for (const id of new Set([...base.keys(), ...next.keys()])) {
    const old = base.get(id), edit = next.get(id), current = result.get(id);
    if (same(old, edit) || same(edit, current)) continue;
    if (!same(old, current)) {
      timerWarning = "Таймер изменён в другой вкладке. Проверьте время.";
    } else if (edit) result.set(id, edit);
    else result.delete(id);
  }
  timers = [...result.values()];
}

function loadTimers() {
  if (timerPending) return saveTimers();
  const saved = readTimers();
  if (saved === null) return;
  timerBase = saved;
  timers = saved.map(t => ({ ...t }));
}

function restoreTimerChanges() {
  let raw;
  try { raw = sessionStorage.getItem(TIMERS_RECOVERY_KEY); } catch { return; }
  if (raw === null) return;
  try {
    const { base, next } = JSON.parse(raw);
    if (validTimers(base).length !== base.length || validTimers(next).length !== next.length) throw Error();
    timerBase = base;
    timers = next;
    timerPending = TIMERS_TAB_ONLY;
  } catch {
    timerWarning = "Не удалось восстановить изменения. Проверьте таймеры.";
    try { sessionStorage.removeItem(TIMERS_RECOVERY_KEY); } catch {}
  }
}

function saveTimers() {
  const saved = readTimers();
  if (saved !== null) {
    mergeTimerChanges(saved);
    timerBase = saved.map(t => ({ ...t }));
    try {
      // Удалить последний таймер обычно можно даже при исчерпанной квоте.
      if (!timers.length) localStorage.removeItem(TIMERS_KEY);
      else localStorage.setItem(TIMERS_KEY, JSON.stringify(timers));
      timerBase = timers.map(t => ({ ...t }));
      if (timerPending) {
        try { sessionStorage.removeItem(TIMERS_RECOVERY_KEY); } catch {}
      }
      timerPending = "";
      return;
    } catch { /* Сохраняем ещё не записанные изменения ниже. */ }
  }
  try {
    sessionStorage.setItem(TIMERS_RECOVERY_KEY, JSON.stringify({ base: timerBase, next: timers }));
    timerPending = TIMERS_TAB_ONLY;
  } catch {
    try { sessionStorage.removeItem(TIMERS_RECOVERY_KEY); } catch {}
    timerPending = "Не сохранено. Не обновляйте страницу.";
  }
}

function initTimers() {
  restoreTimerChanges();
  loadTimers();
  const bar = document.createElement("div");
  bar.id = "timerBar";
  bar.className = "timer-bar hidden";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Таймеры");
  bar.addEventListener("click", onTimerBarClick);
  document.body.appendChild(bar);
  if ("ResizeObserver" in window) new ResizeObserver(() => syncTimerHeight(bar)).observe(bar);
  else window.addEventListener("resize", () => syncTimerHeight(bar));
  // Звук в браузере разрешён только после действия пользователя — готовим
  // аудио при первом касании, чтобы сигнал сработал, даже если экран не трогали.
  document.addEventListener("pointerdown", unlockAudio, { once: true });
  renderTimers();
  if (timers.length) startTicking();
  // Сначала проверяем, не изменили ли время на другом экране, затем звоним.
  function refreshTimers() {
    loadTimers();
    renderTimers();
    tickTimers();
    if (timers.length) startTicking();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      closeNotifications();
      refreshTimers();
    } else {
      if (timerPending) saveTimers();
      notifyRunning();
    }
  });
  window.addEventListener("pageshow", e => { if (e.persisted) refreshTimers(); });
  window.addEventListener("pagehide", () => { if (timerPending) saveTimers(); });
  if ("serviceWorker" in navigator) watchBookUpdate().catch(() => {});
  // Таймеры, запущенные в другой вкладке, подхватываем.
  window.addEventListener("storage", e => {
    if (e.key === TIMERS_KEY || e.key === null) refreshTimers();
  });
}

async function watchBookUpdate() {
  const service = navigator.serviceWorker;
  const previous = service.controller;
  const registration = await service.register("sw.js", { updateViaCache:"none" });
  const banner = document.getElementById("bookUpdate");
  if (!banner) return;
  const announceUpdate = () => {
    if (registration.waiting && registration.active || previous && previous !== service.controller) {
      banner.hidden = false;
    }
  };
  const observeInstall = () => {
    registration.installing?.addEventListener("statechange", announceUpdate);
    announceUpdate();
  };
  observeInstall();
  registration.addEventListener("updatefound", observeInstall);
  service.addEventListener("controllerchange", announceUpdate);
  let checked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    announceUpdate();
    if (!navigator.onLine || Date.now() - checked < 15 * 60 * 1000) return;
    checked = Date.now();
    registration.update().catch(() => {});
  });
}

function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch {}
}

// label — что готовится («Шаг 2: тушить»), minutes — длительность.
function startTimer(label, minutes, cookStep) {
  const ms = Math.round(Number(minutes) * 60000);
  if (!(ms > 0) || !Number.isSafeInteger(Date.now() + ms)) return false;
  unlockAudio();
  askNotifyPermission();
  timers.push({ id: newId("tm"), label, cookStep, total: ms, endsAt: Date.now() + ms, pausedLeft: null, done: false });
  saveTimers();
  renderTimers();
  startTicking();
  announce(`Таймер на ${formatAmount(minutes)} мин запущен`);
  return true;
}

function startTicking() {
  if (timerTick) return;
  timerTick = setInterval(tickTimers, 1000);
}

// Раз в секунду: обновляем цифры, а сработавшие таймеры звенят каждые
// 8 секунд, пока их не выключат — одиночный сигнал на кухне легко пропустить.
function tickTimers() {
  const now = Date.now();
  // В фоне тик может прийти раньше события storage об отмене или паузе.
  const due = timers.some(t => !t.done && t.pausedLeft === null && now >= t.endsAt);
  if (due) loadTimers();
  let completed = false;
  timers.forEach(t => {
    if (!t.done && t.pausedLeft === null && now >= t.endsAt) {
      t.done = true;
      t.lastRing = 0;
      completed = true;
      announce(`Готово: ${t.label}`);
      notifyDone(t);
    }
    if (t.done && now - (t.lastRing || 0) >= 8000) {
      t.lastRing = now;
      ring();
    }
  });
  if (due) {
    if (completed) saveTimers();
    renderTimers();
  } else {
    updateTimerClocks();
  }
  if (!timers.length) {
    clearInterval(timerTick);
    timerTick = null;
  }
}

function ring() {
  try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch {}
  try {
    unlockAudio();
    if (audioCtx) {
      // Три коротких сигнала по 0,25 с.
      [0, 0.45, 0.9].forEach(offset => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, audioCtx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.4, audioCtx.currentTime + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + offset + 0.25);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(audioCtx.currentTime + offset);
        osc.stop(audioCtx.currentTime + offset + 0.3);
      });
    }
  } catch {}
}

function timerLeft(t) {
  if (t.done) return 0;
  return t.pausedLeft !== null ? t.pausedLeft : Math.max(0, t.endsAt - Date.now());
}

function clock(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return (h ? h + ":" : "") + mm + ":" + String(sec).padStart(2, "0");
}

// Перестраиваем плашку только при добавлении, удалении или смене состояния
// таймера: так не слетает фокус с кнопок и не теряются нажатия.
function renderTimers() {
  const bar = el("timerBar");
  if (!bar) return;
  const warning = timerPending || (timerReadFailed ? "Не удалось прочитать таймеры." : timerWarning);
  bar.classList.toggle("hidden", timers.length === 0 && !warning);
  bar.classList.toggle("timer-ringing", timers.some(t => t.done));
  const focused = document.activeElement && bar.contains(document.activeElement)
    ? { id: document.activeElement.dataset.id, act: document.activeElement.dataset.timer } : null;
  const notice = warning ? `<div class="timer-warning">
    <span role="alert">${warning}</span>
    <button type="button" class="btn btn-secondary" data-timer="retry">${timerPending || timerReadFailed ? "Повторить" : "Понятно"}</button>
  </div>` : "";
  bar.innerHTML = notice + timers.map(t => `
    <div class="timer${t.done ? " timer-done" : ""}" data-timer-id="${t.id}">
      <span class="timer-clock">${t.done ? "Готово!" : clock(timerLeft(t))}</span>
      <span class="timer-label">${esc(t.label)}</span>
      ${t.done ? "" : `<button type="button" class="btn-icon timer-btn" data-timer="${t.pausedLeft !== null ? "resume" : "pause"}" data-id="${t.id}" aria-label="${t.pausedLeft !== null ? "Продолжить" : "Пауза"}: ${esc(t.label)}">${t.pausedLeft !== null ? "▶" : "⏸"}</button>
      <button type="button" class="btn-icon timer-btn" data-timer="plus" data-id="${t.id}" aria-label="Добавить минуту: ${esc(t.label)}">+1</button>`}
      <button type="button" class="btn-icon timer-btn" data-timer="close" data-id="${t.id}" aria-label="${t.done ? "Выключить" : "Отменить"}: ${esc(t.label)}">✕</button>
    </div>`).join("");
  if (focused) {
    const again = !focused.id ? bar.querySelector("[data-timer]") :
      bar.querySelector(`[data-id="${focused.id}"][data-timer="${focused.act}"]`) || bar.querySelector(`[data-id="${focused.id}"]`);
    if (again) again.focus();
  }
  // Высота плашки — чтобы низ страницы и режима готовки не прятался под ней.
  syncTimerHeight(bar);
  if (typeof updateCookTimerButton === "function") updateCookTimerButton();
}

function syncTimerHeight(bar) {
  document.body.style.setProperty("--timers-h", bar.offsetHeight ? bar.offsetHeight + 16 + "px" : "0px");
}

function updateTimerClocks() {
  const bar = el("timerBar");
  if (!bar) return;
  timers.forEach(t => {
    const clockEl = bar.querySelector(`[data-timer-id="${t.id}"] .timer-clock`);
    if (clockEl && !t.done) clockEl.textContent = clock(timerLeft(t));
  });
}

function onTimerBarClick(e) {
  const btn = e.target.closest("[data-timer]");
  if (!btn) return;
  if (btn.dataset.timer === "retry") {
    if (timerPending || timerReadFailed) {
      loadTimers();
      if (timers.length) startTicking();
      if (!timerPending && !timerReadFailed) announce("Таймеры обновлены");
    } else timerWarning = "";
    renderTimers();
    return;
  }
  const t = timers.find(x => x.id === btn.dataset.id);
  if (!t) return;
  switch (btn.dataset.timer) {
    case "pause": t.pausedLeft = timerLeft(t); break;
    case "resume": t.endsAt = Date.now() + t.pausedLeft; t.pausedLeft = null; break;
    case "plus":
      t.total += 60000;
      if (t.pausedLeft !== null) t.pausedLeft += 60000;
      else t.endsAt += 60000;
      break;
    case "close": timers = timers.filter(x => x.id !== t.id); closeNotifications(t.id); break;
  }
  saveTimers();
  renderTimers();
}

// --- Системные уведомления ---

// Разрешение спрашиваем при первом запуске таймера — в ответ на нажатие,
// иначе браузер не покажет запрос. Отказ браузер запоминает сам.
async function askNotifyPermission() {
  try {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    if (await Notification.requestPermission() === "granted") announce("Уведомления таймеров включены");
  } catch { /* Отказ в уведомлениях не должен прерывать сам отсчёт. */ }
}

async function showNotice(title, options) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const reg = "serviceWorker" in navigator && await navigator.serviceWorker.getRegistration();
    const opts = { lang: "ru", icon: "icons/icon-192.png", badge: "icons/icon-192.png", ...options };
    if (reg) await reg.showNotification(title, opts);
    else new Notification(title, opts);
  } catch {}
}

// Тихое уведомление при уходе с экрана: что идёт и во сколько закончится.
function notifyRunning() {
  const running = timers.filter(t => !t.done && t.pausedLeft === null).sort((a, b) => a.endsAt - b.endsAt);
  if (!running.length) return;
  const at = ms => new Date(ms).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  showNotice(running.length === 1 ? "Идёт таймер" : `Идут таймеры: ${running.length}`, {
    body: running.map(t => `${t.label} — готово в ${at(t.endsAt)}`).join("\n"),
    tag: "timers-running",
    silent: true
  });
}

function notifyDone(t) {
  if (document.visibilityState === "visible") return;
  showNotice(`Готово: ${t.label}`, {
    body: `Таймер на ${formatAmount(t.total / 60000)} мин закончился`,
    tag: "timer-" + t.id,
    renotify: true,
    requireInteraction: true,
    vibrate: [400, 200, 400, 200, 400]
  });
  // Сводку «идёт таймер» обновляем: этот уже не идёт.
  closeNotifications("running").then(notifyRunning);
}

// Закрывает уведомления таймеров: все, одного таймера или сводку «идёт».
async function closeNotifications(which) {
  try {
    const reg = "serviceWorker" in navigator && await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const list = await reg.getNotifications();
    list.forEach(n => {
      if (!which ? /^timer/.test(n.tag) : which === "running" ? n.tag === "timers-running" : n.tag === "timer-" + which) n.close();
    });
  } catch {}
}
