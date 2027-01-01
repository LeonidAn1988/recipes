// Три представления одной готовки. Вкладка меняет только способ просмотра.
// Экран не гаснет (Screen Wake Lock API), шаги листаются свайпом, кнопками,
// стрелками и голосом (js/voice.js). Отметки ингредиентов и шагов и текущий шаг запоминаются для
// каждого рецепта на этом устройстве — уйти и вернуться можно без потерь.

const COOK_KEY = "recipes.cook";
let cook = null;
let wakeLock = null;
let cookOpener = null;

// Старые отметки без профиля остаются доступны. Новые сеансы разделены по участникам.
function cookOwner() {
  return cook ? cook.owner : currentMemberId();
}

function cookStorageKey() {
  const owner = cookOwner();
  return owner ? COOK_KEY + "." + owner : COOK_KEY;
}

function cookStates() {
  try {
    const data = JSON.parse(localStorage.getItem(cookStorageKey()) || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}

function cookState(recipeId) {
  const s = cookStates()[recipeId] || {};
  const isStep = n => Number.isSafeInteger(n) && n >= 0;
  return {
    ings: Array.isArray(s.ings) ? s.ings.filter(x => typeof x === "string") : [],
    steps: Array.isArray(s.steps) ? s.steps.filter(isStep) : [],
    step: isStep(s.step) ? s.step : 0,
    finished: Boolean(s.finished),
    revision: s.revision,
    session: validCookSession(s.session) ? s.session : null
  };
}

function saveCookState(recipeId, state, extra = {}) {
  const all = cookStates();
  if (cook && all[recipeId]?.revision !== cook.state.revision) {
    if (!cook.stale) alert("Готовку уже изменили в другой вкладке. Закройте этот экран и откройте рецепт заново.");
    cook.stale = true;
    return false;
  }
  state.revision = newId("change");
  all[recipeId] = { ...state, updated: Date.now() };
  try {
    writeStorageBatch({ [cookStorageKey()]: JSON.stringify(all), ...extra });
    return true;
  } catch {
    alert("Не удалось сохранить готовку. Освободите место в браузере и попробуйте ещё раз.");
    return false;
  }
}

// Изменяем экран только после успешной записи.
function commitCook(state) {
  state.session.view = cook.tab;
  if (!saveCookState(cook.recipe.id, state)) return false;
  cook.state = state;
  cook.step = state.step;
  cook.recipe.ingredients = state.session.ingredients;
  if (state.session.scaleFactor) {
    cook.recipe.yieldGrams = cookPlannedYield(state.session);
  }
  return true;
}

function pruneCookStates() {
  const all = cookStates();
  let changed = false;
  Object.keys(all).forEach(id => {
    if (!recipes.some(r => r.id === id)) { delete all[id]; changed = true; }
  });
  if (changed) try { localStorage.setItem(cookStorageKey(), JSON.stringify(all)); } catch {}
}

function initCookMode() {
  pruneCookStates();
  document.body.insertAdjacentHTML("beforeend", `
<div id="cookMode" class="cook hidden" role="dialog" aria-modal="true" aria-labelledby="cookTitle">
  <header class="cook-head">
    <button type="button" class="btn-icon cook-close" data-cook="close" aria-label="Выйти из режима готовки">✕</button>
    <div class="cook-title-wrap">
      <h2 id="cookTitle"></h2>
      <span class="cook-wake" id="cookWake"></span>
    </div>
    <button type="button" class="btn-icon cook-voice-btn hidden" id="cookVoiceBtn" data-cook="voice" aria-pressed="false" aria-label="Включить голосовое управление">🎙</button>
    <button type="button" class="btn btn-secondary cook-size" data-cook="size" aria-pressed="false" aria-label="Крупный текст">А+</button>
    <div id="cookWatch" class="cook-watch">
      <div><span id="cookTimeLabel">Всего</span> <b id="cookTotal">00:00</b></div>
      <div id="cookStepWatch"><span id="cookStepLabel">Шаг</span> <b id="cookElapsed">00:00</b></div>
      <button type="button" class="btn btn-secondary cook-pause" data-cook="pause">Пауза</button>
      <button type="button" class="btn btn-secondary cook-finish" data-cook="finish" aria-label="Завершить готовку">Завершить готовку</button>
    </div>
  </header>
  <div class="cook-voice hidden" id="cookVoice" aria-live="polite"></div>
  <div class="cook-tabs" role="group" aria-label="Вид рецепта">
    <button type="button" data-cook="tab" data-tab="steps" aria-controls="cookBody">По шагам</button>
    <button type="button" data-cook="tab" data-tab="list" aria-controls="cookBody">Весь рецепт</button>
    <button type="button" data-cook="tab" data-tab="ings" aria-controls="cookBody">На столе</button>
  </div>
  <main class="cook-body" id="cookBody"></main>
  <footer class="cook-nav" id="cookNav">
    <button type="button" class="btn btn-secondary cook-prev" data-cook="prev">← Назад</button>
    <span class="cook-progress" id="cookProgress"></span>
    <button type="button" class="btn btn-primary cook-next" data-cook="next">Далее →</button>
  </footer>
</div>`);
  const root = el("cookMode");
  // Высота меняется при переносе кнопок и переходе к оценке результата.
  const syncNavHeight = () => document.body.style.setProperty("--cook-nav-h", el("cookNav").offsetHeight + "px");
  if ("ResizeObserver" in window) new ResizeObserver(syncNavHeight).observe(el("cookNav"));
  else window.addEventListener("resize", syncNavHeight);
  root.addEventListener("click", onCookClick);
  root.addEventListener("change", onCookChange);
  root.addEventListener("toggle", e => {
    if (cook && e.target.matches(".cook-plan-products") && e.target.isConnected) cook.showProducts = e.target.open;
    if (cook && e.target.matches(".cook-nutrition-live") && e.target.isConnected) cook.showNutrition = e.target.open;
  }, true);
  initCookJournal();
  document.addEventListener("keydown", e => {
    if (!cook || e.defaultPrevented || el("cookIngredientEditor")?.open) return;
    if (e.key === "Escape") { e.preventDefault(); closeCookMode(); }
    else if (cook.review) return;
    else if (e.key === "ArrowRight" && cook.tab === "steps" && !isTyping(e) && !onLastStep()) cookGo(1);
    else if (e.key === "ArrowLeft" && cook.tab === "steps" && !isTyping(e)) cookGo(-1);
  });
  // Свайп влево/вправо по области шага.
  let startX = null;
  let startY = null;
  el("cookBody").addEventListener("pointerdown", e => { startX = e.clientX; startY = e.clientY; });
  el("cookBody").addEventListener("pointerup", e => {
    if (startX === null || !cook || cook.review || cook.tab !== "steps") return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    startX = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      // На последнем шаге свайп не завершает готовку — только кнопка.
      if (dx < 0 && onLastStep()) return;
      cookGo(dx < 0 ? 1 : -1);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (cook && document.visibilityState === "visible") { requestWakeLock(); resumeVoice(); }
  });
  // Кнопка микрофона — только там, где браузер умеет распознавать речь.
  el("cookVoiceBtn").classList.toggle("hidden", !voiceSupported());
}

function onLastStep() {
  return cook && cook.step >= (cook.recipe.steps || []).length - 1;
}

function isTyping(e) {
  return /input|textarea|select/i.test(e.target.tagName);
}

function openCookMode(recipe, previousResult = null, repeat = null) {
  if (cook) return;
  const state = cookState(recipe.id);
  if (repeat && !state.finished && (state.session || state.steps.length || state.ings.length)) {
    alert("Сначала завершите начатую готовку. Её можно продолжить из карточки рецепта.");
    return;
  }
  if (!previousResult && state.finished) {
    Object.assign(state, { step: 0, finished: false, steps: [], ings: [], session: null });
  }
  const requestedFactor = typeof activeYieldFactor === "function" ? activeYieldFactor(recipe) : null;
  if (!previousResult) {
    if (!state.session) {
      const portions = parseServings(recipe.servings);
      const repeatedPortions = repeat?.actualNutrition?.servings || repeat?.actualServings || repeat?.plannedServings;
      const factor = repeat ? (repeatedPortions && portions ? repeatedPortions / portions
        : repeat.scaleFactor || 1) : requestedFactor || 1;
      const target = !repeat && typeof activeCookTarget === "function" ? activeCookTarget(recipe.id) : null;
      const planned=!repeat && typeof personalYield==="function"?personalYield(recipe):recipe;
      state.session = startCookSession(planned, factor, target);
    }
    const run = state.session;
    if (repeat) {
      run.ingredients = structuredClone(repeat.ingredients);
    }
    if (run.autoResume && !run.reviewAt) {
      run.since = Date.now();
      delete run.autoResume;
    }
    state.step = Math.min(state.step, run.spent.length - 1);
    if (!saveCookState(recipe.id, state)) return;
  }
  const run = state.session;
  const steps = previousResult ? [] : run.steps.map((step, i) => ({
    ...step, image: step.text === recipe.steps?.[i]?.text ? recipe.steps[i].image : ""
  }));
  const view = ["list", "ings"].includes(run?.view) ? run.view : "steps";
  const batch = previousResult || run;
  cook = {
    owner: currentMemberId(), state, step: state.step, tab: steps.length ? view : "ings",
    recipe: { ...recipe, steps, ingredients: batch.ingredients,
      ...(batch.scaleFactor ? { servings: batch.plannedServings || recipe.servings,
        yieldGrams: cookPlannedYield(batch) } : {}) },
    review: previousResult || (run.reviewAt ? cookResult(state) : null),
    editingResult: Boolean(previousResult),
    lastNote: (repeat || cookLog(recipe.id)[0])?.note,
    savedBatch: !previousResult && !repeat && requestedFactor !== null &&
      requestedFactor !== (run.scaleFactor || 1)
  };
  // При повторе исходная кнопка исчезнет из дневника до завершения готовки.
  // В WebKit касание может вообще не перевести фокус с body на кнопку.
  cookOpener = repeat ? null : document.activeElement;
  setCookSize(readJson(cookSizeKey(), false) === true);
  el("cookTitle").textContent = recipe.title;
  el("cookMode").classList.remove("hidden");
  document.body.classList.add("cook-open");
  // Страница под режимом недоступна для Tab и диктора (плашка таймеров — да).
  [...document.body.children].forEach(n => {
    if (n.id !== "cookMode" && n.id !== "timerBar" && n.id !== "liveAnnouncer") n.inert = true;
  });
  requestWakeLock();
  if (typeof overlayOpened === "function") overlayOpened();
  renderCook();
  cook.tick = setInterval(updateCookWatch, 500);
  setTimeout(() => { if (cook && !cook.review) el("cookMode").querySelector(".cook-close").focus(); }, 0);
}

function cookPlannedYield(run) {
  const yieldGrams = Number(run.baseYield) * run.scaleFactor;
  return yieldGrams > 0 && Number.isFinite(yieldGrams) &&
    sameCookIngredients(run.planned, run.ingredients) ? yieldGrams : null;
}

function cookBatchHint() {
  const run = cook.state.session;
  if (!run?.scaleFactor && !cook.savedBatch) return "";
  const label = cookPlanLabel(run) || "Закладка по исходному рецепту";
  const note = cook.savedBatch ? "Продолжается сохранённая готовка. " : "";
  const amounts = run?.scaleFactor
    ? " Количество продуктов указано в пересчитанном списке; в тексте инструкции могут встречаться исходные значения."
    : " Количество продуктов указано в списке.";
  return `<p class="hint cook-batch-hint">${note}${esc(label)}.${amounts}</p>`;
}

function earlyCookReview() {
  return cook && cook.review && !cook.editingResult && !onLastStep();
}

function closeCookMode(saveResult = false) {
  if (!cook) return;
  if (el("cookIngredientEditor")?.open) {
    el("cookIngredientEditor").dispatchEvent(new Event("cancel", { cancelable: true }));
    return;
  }
  const saved = Boolean(cook.review && !cook.stale);
  const photoEntry = saved && el("cookAddPhoto")?.checked ? cook.review.id : null;
  if (cook.stale) {
    if (!confirm("Закрыть без сохранения изменений из этой вкладки? В другой вкладке уже есть более свежая запись.")) return;
  } else if (cook.review) {
    // При быстром завершении крестик, Esc и «Назад» возвращают к готовке.
    if (!saveResult && earlyCookReview()) return resumeFromReview();
    if (!saveCookResult()) return;
  } else {
    const state = settleCookTime();
    state.session.autoResume = cook.state.session.since != null;
    if (!commitCook(state)) return;
  }
  const menuNotice = cook.menuNotice;
  clearInterval(cook.tick);
  el("cookMode").classList.add("hidden");
  document.body.classList.remove("cook-open");
  [...document.body.children].forEach(n => { n.inert = false; });
  releaseWakeLock();
  stopVoice(true);
  cook = null;
  if (typeof overlayClosed === "function") overlayClosed();
  if (typeof renderRecipesView === "function" && activeView === "recipes") renderRecipesView();
  const photo = photoEntry && typeof cookPhotos !== "undefined" && cookPhotos.reveal(photoEntry);
  const returnToHistory = saved || !cookOpener;
  const opener = cookOpener?.isConnected && cookOpener !== document.body ? cookOpener : el("cookBtn");
  const target = photo || (returnToHistory ? el("cookHistory").querySelector("summary") || opener : opener);
  if (target && document.contains(target)) {
    target.focus({ preventScroll: true });
    if (returnToHistory) target.scrollIntoView({ block: "center" });
  }
  if (saved) announce(menuNotice || "Результат сохранён в дневнике готовки.");
}

async function requestWakeLock() {
  const label = el("cookWake");
  if (!("wakeLock" in navigator)) {
    label.textContent = "Экран может погаснуть";
    return;
  }
  if (wakeLock && !wakeLock.released) return;
  const session = cook;
  try {
    const lock = await navigator.wakeLock.request("screen");
    // Режим могли закрыть, пока ждали разрешения, — тогда сразу отпускаем.
    if (!cook || session !== cook || (wakeLock && !wakeLock.released)) { lock.release().catch(() => {}); return; }
    wakeLock = lock;
    label.textContent = "☀ экран не погаснет";
    lock.addEventListener("release", () => {
      if (lock !== wakeLock) return;
      wakeLock = null;
      if (cook) label.textContent = "Экран может погаснуть";
    });
  } catch {
    if (session === cook && !wakeLock) label.textContent = "Экран может погаснуть";
  }
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  el("cookWake").textContent = "";
}

function ingredientLabel(ing) {
  if (ing.unit === "по вкусу") return "по вкусу";
  if (ing.sourceAmount) return [ing.sourceAmount, ing.unit].filter(Boolean).join(" ");
  if (!(Number(ing.amount) > 0) || !ing.unit) return "не указано";
  return `${formatAmount(Number(ing.amount))} ${ing.unit}`;
}

// Сахар для теста и для начинки нужно уметь отметить отдельно.
// Сохраняем старые ключи для одиночных продуктов и первой строки дублей.
function cookIngredientKeys(ingredients) {
  const seen = new Map();
  return ingredients.map(({ product }) => {
    const index = seen.get(product) || 0;
    seen.set(product, index + 1);
    return index ? JSON.stringify([product, index]) : product;
  });
}

function cookSizeKey() {
  return "recipes.cookLarge." + (cookOwner() || "guest");
}

function setCookSize(large) {
  const root = el("cookMode");
  root.classList.toggle("cook-large", large);
  const button = root.querySelector(".cook-size");
  button.textContent = large ? "А−" : "А+";
  button.title = large ? "Обычный размер текста" : "Увеличить текст";
  button.setAttribute("aria-pressed", String(large));
}

// Распознаём упоминания один раз, включая повторные применения одного продукта.
function cookProducts(steps, ingredients) {
  const keys = cookIngredientKeys(ingredients);
  const uses = steps.map(s => stepIngredientIndices(s, ingredients));
  const now = uses[cook.step] || [];
  const table = cook.tab === "ings";
  const { state } = cook;
  const row = i => {
    const ing = ingredients[i];
    const checked = table ? state.ings.includes(keys[i]) : state.session.used[cook.step]?.includes(i);
    const needed = table && now.includes(i);
    const shown = table ? ing : ingredientAt(ing, steps[cook.step]);
    const repeated = !table && shown === ing && uses.some((list, j) => j !== cook.step && list.includes(i));
    const total = repeated && ing.unit !== "по вкусу" ? "<small>на весь рецепт</small>" : "";
    const gross = ing.discardedGrams != null ? ingredientGrossEdibleGrams(ing) : null;
    const discarded = gross != null && validIngredientDiscard(ing)
      ? `<small class="cook-ing-discard">В блюде всего ${esc(formatAmount(Math.max(0, gross - ing.discardedGrams)))} г</small>` : "";
    return `<li${needed ? ' class="cook-needed"' : ""}>
      <label class="cook-check${checked ? " checked" : ""}">
        <input type="checkbox" data-ing="${esc(keys[i])}" data-row="${i}"${checked ? " checked" : ""}>
        <span class="cook-ing-name">${esc(ing.product)}${needed ? '<small>Сейчас</small>' : ""}${discarded}</span>
        <span class="cook-ing-amount">${esc(ingredientLabel(shown))}${total}</span>
      </label>
      <button type="button" class="cook-edit" data-cook="edit" data-index="${i}" aria-label="Изменить ${esc(ing.product)}" title="Изменить продукт или количество">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg>
      </button></li>`;
  };
  const list = table ? [...now, ...ingredients.map((_, i) => i).filter(i => !now.includes(i))] : now;
  const rows = `<ul class="cook-ings">${list.map(row).join("")}</ul>`;
  const add = '<button type="button" class="cook-link" data-cook="add">+ Добавить продукт</button>';
  if (table) {
    return `<section class="cook-prep">
      <h3>Продукты под рукой</h3>
      ${cookBatchHint()}
      ${cookLiveNutrition()}
      <p class="hint">Отметьте, что подготовили.${steps.length ? " Галочки на шагах отдельные." : ""}</p>
      ${rows}${add}
      <p class="hint">Нажмите на карандаш, чтобы изменить продукт или количество.</p>
      ${cookChangePanel(state.session)}
      <div class="cook-tools">
        <button type="button" class="btn btn-secondary" data-cook="reset">Снять отметки</button>
      </div>
    </section>`;
  }
  if (cook.tab === "list") {
    return `${cookBatchHint()}${cookLiveNutrition()}<details class="cook-plan-products" ${cook.showProducts ? "open" : ""}>
      <summary>Продукты шага${now.length ? ` (${now.length})` : ""}</summary>${rows}${add}</details>`;
  }
  return `${cookBatchHint()}${cookLiveNutrition()}${now.length ? `<div class="cook-needs"><div class="cook-needs-title">На этом шаге</div>${rows}</div>` : ""}${add}`;
}

function cookTimerButton(step) {
  const minutes = stepMinutes(step);
  if (!minutes) return "";
  return `<button type="button" class="btn btn-secondary cook-timer" data-cook="timer" data-minutes="${minutes}">Таймер на ${formatAmount(minutes)} мин</button>`;
}

// Время работы над блюдом и обратный отсчёт до сигнала независимы.
function cookRestControls(step) {
  if (step.kind !== "rest") return "";
  const paused = cook.state.session.since == null;
  return `<div class="cook-rest">
    <button type="button" class="btn btn-secondary cook-pause" data-cook="rest-pause">${paused ? "Продолжить готовку" : "Пауза готовки"}</button>
    ${cookTimerButton(step)}
    <span class="hint">${stepMinutes(step) ? "Пауза останавливает время готовки. Таймер работает отдельно." : "Время на паузе не входит в длительность готовки."}</span>
  </div>`;
}

function cookTimerId() {
  return cook.state.session.id + ":" + cook.step;
}

// Один таймер для кнопки конкретного шага. Голосовые таймеры с произвольным
// временем остаются независимыми, как и таймеры для других шагов.
function updateCookTimerButton() {
  if (!cook || cook.review) return;
  const button = el("cookBody").querySelector('[data-cook="timer"]');
  if (!button) return;
  const timer = timers.find(t => t.cookStep === cookTimerId());
  button.textContent = timer ? (timer.done ? "Выключить сигнал" : timer.pausedLeft != null ? "Продолжить таймер" : "Показать таймер")
    : `Таймер на ${formatAmount(Number(button.dataset.minutes))} мин`;
}

function useCookTimer() {
  const key = cookTimerId();
  const existing = timers.find(t => t.cookStep === key);
  if (!existing) {
    const minutes = stepMinutes(cook.recipe.steps[cook.step]);
    return startTimer(`${cook.recipe.title}, шаг ${cook.step + 1}`, minutes, key);
  }
  const action = existing.done ? "close" : existing.pausedLeft != null ? "resume" : "pause";
  const button = el("timerBar").querySelector(`[data-id="${existing.id}"][data-timer="${action}"]`);
  if (action !== "pause") button?.click();
  else {
    button?.focus();
    button?.scrollIntoView({ block: "nearest" });
    announce(`До сигнала ${clock(timerLeft(existing))}`);
  }
}

function cookPlanCount() {
  const count = cook.recipe.steps.filter((_, i) => cook.state.steps.includes(i)).length;
  return `Выполнено ${count} из ${cook.recipe.steps.length}`;
}

function cookPlan(steps, products) {
  return `<div class="cook-plan-head">
      <h3>План готовки</h3><span id="cookCount" role="status">${cookPlanCount()}</span>
    </div>
    <ol class="cook-plan">${steps.map((step, i) => {
      const current = i === cook.step;
      const done = cook.state.steps.includes(i);
      const line = stepMetaLine(step);
      return `<li data-plan-step="${i}" ${current ? 'aria-current="step" tabindex="-1"' : ""}>
        <div class="cook-plan-top">
          <label><input type="checkbox" aria-label="Шаг ${i + 1} выполнен" data-plan-done="${i}" ${done ? "checked" : ""}>Шаг ${i + 1}</label>
          ${current ? '<strong>Сейчас</strong>' :
            `<button type="button" data-cook="jump" data-index="${i}" class="cook-link">Перейти к шагу ${i + 1}</button>`}
        </div>
        <p>${esc(step.text)}</p>
        ${line ? `<p class="cook-meta">${esc(line)}</p>` : ""}
        ${current ? `<div class="cook-plan-actions">${cookRestControls(step) || cookTimerButton(step)}${products}</div>` : ""}
      </li>`;
    }).join("")}</ol>`;
}

function cookInstruction(steps, products) {
  const { step: index, state, tab, lastNote } = cook;
  const step = steps[index];
  const table = tab === "ings";
  const done = state.steps.includes(index);
  const icon = stepIcon(step);
  const line = stepMetaLine(step);
  const image = step.image ? `<img class="cook-image" src="${esc(step.image)}" alt="">` : "";
  const heading = `Шаг ${index + 1} из ${steps.length}${step.parallel && index > 0 ? ` · одновременно с шагом ${index}` : ""}`;
  const instruction = `<article class="cook-step${done ? " cook-step-done" : ""}">
    <div class="cook-step-top">
      ${icon ? `<span class="cook-icon" aria-hidden="true">${icon}</span>` : ""}
      <div><div class="cook-step-num">${heading}</div>
        ${step.kind ? `<span class="step-kind step-kind-${esc(step.kind)}">${esc(labelOf(STEP_KINDS, step.kind))}</span>` : ""}
      </div>
    </div>
    <p class="cook-text">${esc(step.text)}</p>
    ${index === 0 && lastNote ? `<details class="cook-reminder"><summary>Заметка с прошлой готовки</summary><p class="cook-memo">${esc(lastNote)}</p></details>` : ""}
    ${line ? `<p class="cook-meta">${esc(line)}</p>` : ""}
    ${cookRestControls(step)}
    ${table ? "" : products}
    <div class="cook-actions">
      ${step.kind === "rest" ? "" : cookTimerButton(step)}
      ${table ? "" : `<label class="checkbox-label cook-done"><input type="checkbox" data-stepdone${done ? " checked" : ""}> Шаг выполнен</label>`}
    </div>
    ${image}
    ${!table && steps[index + 1] ? `<details class="cook-look"><summary>Посмотреть следующий шаг</summary><p>${esc(steps[index + 1].text)}</p></details>` : ""}
  </article>`;
  return table ? `<div class="cook-table">${instruction}${products}</div>` : instruction;
}

function showCurrentPlanStep() {
  const body = el("cookBody");
  const current = body.querySelector('[data-plan-step][aria-current]');
  if (!current) return;
  const offset = current.getBoundingClientRect().top - body.getBoundingClientRect().top;
  body.scrollTop = cook.step ? body.scrollTop + offset - 8 : 0;
}

function renderCook() {
  if (!cook) return;
  const { recipe, tab, state } = cook;
  const steps = recipe.steps;
  const review = Boolean(cook.review);
  const root = el("cookMode");
  root.classList.toggle("cook-review", review);
  root.dataset.view = review ? "review" : tab;
  const early = earlyCookReview();
  root.querySelector(".cook-close").setAttribute("aria-label", early ? "Вернуться к готовке" : "Выйти из режима готовки");
  el("cookWatch").classList.toggle("hidden", review);
  // На последнем шаге уже есть «Завершить» в нижней панели.
  root.querySelector('[data-cook="finish"]').classList.toggle("hidden", steps.length > 0 && onLastStep());
  root.querySelector(".cook-tabs").classList.toggle("hidden", review || !steps.length);
  el("cookNav").querySelector(".cook-tools")?.remove();
  el("cookNav").classList.toggle("hidden", !early && (review || !steps.length));
  if (review) return renderCookResult();
  updateCookWatch();
  root.querySelectorAll(".cook-tabs [data-tab]").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === tab);
    b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
  });
  const body = el("cookBody");
  const products = cookProducts(steps, recipe.ingredients);
  body.innerHTML = !steps.length ? products : tab === "list" ? cookPlan(steps, products) : cookInstruction(steps, products);
  body.scrollTop = 0;
  if (!steps.length) return;
  updateCookTimerButton();
  const plan = tab === "list";
  const prev = el("cookNav").querySelector(".cook-prev");
  prev.disabled = !plan && cook.step === 0;
  prev.textContent = plan ? `Открыть шаг ${cook.step + 1}` : "← Назад";
  const next = el("cookNav").querySelector(".cook-next");
  next.textContent = onLastStep() ? "Завершить" : plan ? `Шаг ${cook.step + 1} готов` : "Готово →";
  const progress = el("cookProgress");
  progress.classList.toggle("hidden", plan);
  progress.innerHTML = plan ? "" : steps.map((_, i) =>
    `<span class="cook-dot${i === cook.step ? " current" : ""}${state.steps.includes(i) ? " done" : ""}"></span>`).join("");
  progress.setAttribute("aria-label", `Шаг ${cook.step + 1} из ${steps.length}`);
  if (plan) showCurrentPlanStep();
}

// Только явное «Готово» ставит галочку. Стрелки, свайп и голос переключают этап.
function cookGo(dir, complete = false) {
  if (!cook || cook.review) return;
  if (dir > 0 && onLastStep()) {
    if (complete) startCookReview();
    return;
  }
  const target = Math.max(0, cook.step + dir);
  if (!Number.isInteger(target) || target >= cook.recipe.steps.length || target === cook.step) return;
  const state = settleCookTime();
  if (complete && !state.steps.includes(cook.step)) state.steps.push(cook.step);
  state.step = target;
  if (cook.state.session.since != null) state.session.since = state.session.stoppedAt;
  if (!commitCook(state)) return;
  renderCook();
  announce(`Шаг ${cook.step + 1} из ${cook.recipe.steps.length}`);
}

function onCookClick(e) {
  const btn = e.target.closest("[data-cook]");
  if (!btn || !cook) return;
  switch (btn.dataset.cook) {
    case "close": return closeCookMode();
    case "save-result": return closeCookMode(true);
    case "back-to-cook": return resumeFromReview();
    case "voice": return voice.on ? stopVoice() : startVoice();
    case "size": {
      const large = btn.getAttribute("aria-pressed") !== "true";
      setCookSize(large);
      try { localStorage.setItem(cookSizeKey(), JSON.stringify(large)); } catch {}
      if (cook.tab === "list") showCurrentPlanStep();
      return;
    }
    case "prev":
      if (cook.tab === "list") {
        return el("cookMode").querySelector('[data-tab="steps"]').click();
      }
      return cookGo(-1);
    case "jump":
      cookGo(Number(btn.dataset.index) - cook.step);
      el("cookBody").querySelector("[aria-current]")?.focus({ preventScroll: true });
      return;
    case "next": return cookGo(1, true);
    case "finish": return startCookReview();
    case "rest-pause":
    case "pause": return toggleCookWatch();
    case "edit": return openCookIngredientEditor(Number(btn.dataset.index));
    case "add": return openCookIngredientEditor(null);
    case "publish": return publishCookIngredients(btn);
    case "tab":
      cook.tab = btn.dataset.tab;
      renderCook();
      el("cookMode").querySelector(".cook-tabs .active").focus({ preventScroll: true });
      return;
    case "timer": return useCookTimer();
    case "reset": {
      if (!confirm("Снять все галочки? Время и изменения продуктов сохранятся.")) return;
      const state = structuredClone(cook.state);
      state.steps = [];
      state.ings = [];
      state.session.used = {};
      if (commitCook(state)) renderCook();
      return;
    }
  }
}

function onCookChange(e) {
  if (!cook || cook.review) return;
  const state = structuredClone(cook.state);
  const toggle = (list, key) => e.target.checked ? [...new Set([...list, key])] : list.filter(x => x !== key);
  if (e.target.dataset.ing !== undefined) {
    if (cook.tab === "ings") state.ings = toggle(state.ings, e.target.dataset.ing);
    else state.session.used[cook.step] = toggle(state.session.used[cook.step] || [], Number(e.target.dataset.row));
    if (!commitCook(state)) { e.target.checked = !e.target.checked; return; }
    e.target.closest(".cook-check").classList.toggle("checked", e.target.checked);
  } else if (e.target.hasAttribute("data-plan-done")) {
    const index = Number(e.target.dataset.planDone);
    state.steps = toggle(state.steps, index);
    if (!commitCook(state)) { e.target.checked = !e.target.checked; return; }
    el("cookCount").textContent = cookPlanCount();
  } else if (e.target.hasAttribute("data-stepdone")) {
    state.steps = toggle(state.steps, cook.step);
    if (!commitCook(state)) { e.target.checked = !e.target.checked; return; }
    el("cookBody").querySelector(".cook-step").classList.toggle("cook-step-done", e.target.checked);
    el("cookProgress").children[cook.step]?.classList.toggle("done", e.target.checked);
  }
}
