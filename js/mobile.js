// Мобильный каркас (экраны ≤ 760 px): нижняя панель вкладок, рецепт как
// отдельный экран с «Назад», лист фильтров, меню «⋯» у рецепта.
// На компьютере всё это скрыто стилями и не мешает.

const MOBILE_MAX_WIDTH = 760;
const MOBILE_QUERY = window.matchMedia(`screen and (max-width: ${MOBILE_MAX_WIDTH}px)`);
let listScrollY = 0;
let openedRecipeId = null; // Только явный выбор, без восстановления из sessionStorage.
let detailAnchor = null;
let recipeMenuOrigin = null;

function setRecipeMenuOrigin(origin) {
  recipeMenuOrigin = origin;
  const back = el("backToMenuBtn");
  back.classList.toggle("hidden", !origin);
  back.closest(".mobile-back").classList.toggle("from-menu", Boolean(origin));
  el("backToListBtn").classList.toggle("hidden", Boolean(origin));
}

// --- История переходов ---
// Каждое окно, лист, режим готовки и экран рецепта — отдельный шаг в истории
// браузера. Кнопка «Назад» телефона закрывает верхний из них, а не уводит
// со страницы. Закрытие кнопкой в интерфейсе убирает свой шаг из истории.
// Окна открываются и закрываются вперемешку («Ещё» → «Настройки»), а
// history.back() асинхронный. Поэтому не двигаем историю сразу: считаем
// открытые слои и свои шаги в истории и сверяем их одним отложенным вызовом.
let ignorePops = 0;
let closingFromPop = false;
let overlayDepth = 0;   // открыто слоёв (окна, лист фильтров, режим готовки)
let historyDepth = 0;   // наших шагов { overlay } в истории
let reconcileTimer = null;

function overlayOpened() {
  overlayDepth++;
  scheduleHistorySync();
}

function overlayClosed() {
  overlayDepth = Math.max(0, overlayDepth - 1);
  if (!closingFromPop) scheduleHistorySync();
}

function scheduleHistorySync() {
  if (reconcileTimer) return;
  reconcileTimer = setTimeout(syncOverlayHistory, 0);
}

function syncOverlayHistory() {
  reconcileTimer = null;
  while (historyDepth < overlayDepth) {
    history.pushState({ overlay: true }, "");
    historyDepth++;
  }
  if (historyDepth > overlayDepth) {
    const extra = historyDepth - overlayDepth;
    historyDepth = overlayDepth;
    ignorePops++;
    history.go(-extra);
  }
  showRotatedRecipe();
}

function onPopState() {
  if (ignorePops > 0) {
    ignorePops--;
    if (!ignorePops && typeof JournalNav!=="undefined") JournalNav.finishOverlay();
    showRotatedRecipe();
    return;
  }
  // Браузер уже ушёл на шаг назад: если это был шаг слоя — закрываем верхний слой.
  if (historyDepth > 0) {
    historyDepth--;
    closingFromPop = true;
    try {
      const modals = visibleModals();
      if (modals.length) {
        closeModal(modals[modals.length - 1]);
      } else if (document.body.classList.contains("filters-open")) {
        setFiltersOpen(false);
      } else if (typeof cook !== "undefined" && cook) {
        closeCookMode();
      }
    } finally {
      closingFromPop = false;
    }
    // Окно отказалось закрываться (несохранённые правки) — вернём шаг.
    // Закрытие окна фиксируется наблюдателем асинхронно, поэтому сверяем позже.
    setTimeout(scheduleHistorySync, 30);
    return;
  }
  if (typeof JournalNav !== "undefined" && JournalNav.pop()) return;
  if (document.body.classList.contains("mobile-detail")) closeMobileDetail();
}

// Уход с экрана рецепта не через «Назад» (например, другая вкладка) —
// убираем его шаг из истории, чтобы «Назад» не упирался в пустой шаг.
function leaveMobileDetail(restoreList = false) {
  if (recipeMenuOrigin) {
    if (activeView === "menu") restoreMenuDish(recipeMenuOrigin);
    setRecipeMenuOrigin(null);
  }
  openedRecipeId = null;
  detailAnchor = null;
  if (!document.body.classList.contains("mobile-detail")) return;
  if (restoreList) closeMobileDetail();
  else document.body.classList.remove("mobile-detail");
  if (history.state && history.state.recipeDetail) {
    ignorePops++;
    history.back();
  }
}

function isMobile() {
  return MOBILE_QUERY.matches;
}

// Если хватает высоты, показываем и соседние поля того же ингредиента.
// Прокручиваем только открытую форму и только когда клавиатура или фокус
// изменились. Обычную прокрутку пальцем оставляем пользователю.
function revealEditingField(field) {
  if (field !== document.activeElement) return;
  if (field.id === "cookNote") {
    field.scrollIntoView({ block: "nearest" });
    return;
  }
  if (field === el("productSearch")) return revealProductResults();
  const form = field.closest(".modal-content");
  if (!form || !form.getClientRects().length) return;
  const frame = form.getBoundingClientRect();
  const buttons = form.querySelector(".modal-actions");
  const inset = frame.height < 130 ? 3 : 8;
  const top = frame.top + inset;
  const fixed=buttons && ["sticky","fixed"].includes(getComputedStyle(buttons).position);
  const bottom = Math.min(frame.bottom, fixed?buttons.getBoundingClientRect().top:frame.bottom) - inset;
  if (field.id === "photoAmount" && document.body.classList.contains("kb-open")) {
    const inputTop = field.getBoundingClientRect().top;
    form.scrollTop += Math.round(inputTop - frame.top - 3);
    return;
  }
  const row = field.closest("#formIngredients tr, #tnIngredients tr, .portion-line")?.getBoundingClientRect();
  const label=field.closest("#bottleForm label,#tinctureForm label,#batchLogForm label")?.getBoundingClientRect();
  const bounds=field.getBoundingClientRect();
  const error=field.journalErrorId && el(field.journalErrorId)?.getBoundingClientRect();
  const pair=error?{top:bounds.top,bottom:error.bottom,height:error.bottom-bounds.top}:null;
  const target=[row,label,pair,bounds].find(r=>r && r.height<=bottom-top)||bounds;
  if (target.height > bottom - top) return;
  if (target.bottom > bottom) form.scrollTop += Math.ceil(target.bottom - bottom);
  else if (target.top < top) form.scrollTop -= Math.ceil(top - target.top);
}

function watchBottomTabs(){
  const tabs=el("tabBar");
  if(!tabs)return;
  const captions=[...tabs.querySelectorAll("button > span")];
  const update=()=>{
    if(!tabs.offsetWidth)return;
    const style=getComputedStyle(tabs);
    const free=tabs.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    const need=captions.reduce((width,label)=>width+Math.max(46,Math.ceil(label.getBoundingClientRect().width)+8),0);
    tabs.classList.toggle("two-lines",need>free);
    const next=tabs.offsetHeight+"px";
    if(document.documentElement.style.getPropertyValue("--tabs-height")!==next)
      document.documentElement.style.setProperty("--tabs-height",next);
  };
  if("ResizeObserver" in window){
    let pending=false;
    const observer=new ResizeObserver(()=>{
      if(pending)return;
      pending=true;
      requestAnimationFrame(()=>{pending=false;update();});
    });
    [tabs,...captions].forEach(n=>observer.observe(n));
  }
  window.addEventListener("resize",update);
  update();
}
function initMobile() {
  watchBottomTabs();
  // Позицию списка возвращаем сами. Иначе после закрытия окна браузер
  // может прокрутить уже другой раздел к старой позиции рецепта.
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  // После перезагрузки шаги истории от прошлой страницы уже не наши.
  if (history.state && (history.state.recipeDetail || history.state.overlay)) history.replaceState(null, "");
  historyDepth = 0;
  overlayDepth = 0;
  window.addEventListener("popstate", onPopState);

  // В Huawei Browser клавиатура уменьшает и innerHeight, и visualViewport.
  // При повороте с открытой клавиатурой высота меняется несколько раз.
  // Например, 55 → 320 → 108. Первая высота ещё не означает полный экран.
  const viewport = window.visualViewport;
  const touch = window.matchMedia("(pointer: coarse)");
  let baseWidth = window.innerWidth;
  let baseHeight = window.innerHeight;
  let previousSize = null;
  let blurTimer;
  let editingField = null;
  let editingHeight = 0;
  const syncKeyboard = () => {
    const active = document.activeElement;
    const editing = active?.matches("textarea, input:not([type=checkbox],[type=radio],[type=file],[type=button],[type=submit],[type=range],[type=date])") && !active.readOnly;
    const body = document.body;
    const wasOpen = body.classList.contains("kb-open");
    const resized = Math.abs(baseWidth - window.innerWidth) > 2;
    if (resized) {
      const previous = previousSize;
      previousSize = { width: baseWidth, height: baseHeight };
      baseWidth = window.innerWidth;
      baseHeight = window.innerHeight;
      if (editing && wasOpen && touch.matches) {
        if (previous && Math.abs(previous.width - baseWidth) <= 2) {
          baseHeight = Math.max(baseHeight, previous.height);
        } else if (Math.abs(screen.width - baseWidth) < 64 && screen.height - baseHeight > 160) {
          // При первом повороте браузер может пропустить полную высоту.
          // Учитываем место для адресной строки и системных панелей.
          baseHeight = screen.height - 60;
        }
      }
    } else if (editing || wasOpen) {
      baseHeight = Math.max(baseHeight, window.innerHeight);
    } else {
      baseHeight = window.innerHeight;
    }
    const height = viewport?.height || window.innerHeight;
    const covered = window.innerHeight - height > 100;
    const shrunk = touch.matches && baseHeight - height > 100;
    const open = Boolean((editing || (blurTimer && wasOpen)) && (!viewport || Math.abs(viewport.scale - 1) < 0.02) &&
      (covered || shrunk));
    if (!open && !editing) baseHeight = window.innerHeight;
    const compact = open && height < 240;
    const alignSearch = active === el("searchInput") && (resized || (open && editingHeight !== height));
    document.body.classList.toggle("kb-open", open);
    body.classList.toggle("kb-compact", compact);
    if (open) {
      body.style.setProperty("--visible-height", height + "px");
      body.style.setProperty("--visible-top", (viewport?.offsetTop || 0) + "px");
      if (editing && (editingField !== active || editingHeight !== height)) {
        editingField = active;
        editingHeight = height;
        requestAnimationFrame(() => revealEditingField(active));
      }
    } else {
      editingField = null;
      document.body.style.removeProperty("--visible-height");
      document.body.style.removeProperty("--visible-top");
      // При закрытии клавиатуры снова закрепляется панель сохранения,
      // а длинные названия меняют высоту строк выше вопроса об остатке.
      if (wasOpen && active?.matches("#partReview strong")) {
        requestAnimationFrame(() => {
          if (active === document.activeElement) active.closest("#partReview")?.scrollIntoView({ block:"start" });
        });
      }
    }
    // Браузер может сам сдвинуть поле под закреплённую шапку при повороте.
    // Выравниваем только после смены размера, сохраняя прокрутку пальцем.
    if (alignSearch) requestAnimationFrame(() => {
      if (active === document.activeElement) showFirstRecipeResult();
    });
  };
  viewport?.addEventListener("resize", syncKeyboard);
  viewport?.addEventListener("scroll", syncKeyboard);
  window.addEventListener("resize", syncKeyboard);
  // При смене ориентации поле получает фокус до того, как браузер закончит
  // подгонять высоту диалога. Повторно проверяем только изменение размеров.
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(changes => {
      const field=document.activeElement;
      if(!field?.matches("textarea,input,select") || !changes.some(({target})=>target.contains(field)))return;
      requestAnimationFrame(()=>revealEditingField(field));
    });
    for(const modal of document.querySelectorAll("#batchModal, #tinctureModal, #bottleModal")){
      const content=modal.querySelector(".modal-content");
      if(content)observer.observe(content);
    }
  }
  document.addEventListener("focusin", () => {
    if (document.activeElement?.matches("textarea, input")) {
      clearTimeout(blurTimer);
      blurTimer = null;
    }
    syncKeyboard();
  });
  document.addEventListener("focusout", () => {
    // Между касанием результата и click не сдвигаем список под пальцем.
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => { blurTimer = null; syncKeyboard(); }, 320);
  });
  // При вводе граммов над строкой меняется сводка шага. Если текст
  // перенёсся, поправляем позицию один раз после пересчёта размеров.
  el("formSteps").addEventListener("input", ({ target }) => {
    if (target.matches(".portion-value") && document.body.classList.contains("kb-compact")) {
      requestAnimationFrame(() => revealEditingField(target));
    }
  });
  const actions = el("recipeDetailActions");
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (isMobile() && actions.offsetHeight && !actions.classList.contains("more-open")) {
        document.body.style.setProperty("--actions-h", actions.offsetHeight + "px");
      }
    }).observe(actions);
  }

  // Калькулятор выхода: на компьютере раскрыт, как раньше; на телефоне свёрнут.
  el("yieldDetails").open = !isMobile();
  // В двух колонках ввод нового запроса возвращает пользователя к списку.
  el("searchInput").addEventListener("input", () => {
    if (!isMobile()) leaveMobileDetail();
  });

  // Нижняя панель вкладок.
  el("tabBar").addEventListener("click", e => {
    const btn = e.target.closest("[data-tab-view]");
    if (!btn) return;
    if (btn.dataset.tabView === "more") {
      updateMoreSyncLabel();
      openModal(el("moreModal"));
      return;
    }
    if (btn.dataset.tabView === "recipes" && activeView === "recipes" && document.body.classList.contains("mobile-detail")) {
      if (history.state && history.state.recipeDetail) history.back();
      else closeMobileDetail();
      return;
    }
    const wasActive=activeView===btn.dataset.tabView;
    setView(btn.dataset.tabView);
    if(wasActive)window.scrollTo(0,0);
  });

  el("moreModal").addEventListener("click", e => {
    const item = e.target.closest("[data-more]");
    if (e.target.hasAttribute("data-close-more")) return closeModal(el("moreModal"), true);
    if (!item) return;
    closeModal(el("moreModal"), true);
    if (item.dataset.more === "products") { setView("products"); window.scrollTo(0, 0); }
    else if (item.dataset.more === "settings") openSettings();
    else if (item.dataset.more === "sync") handleSyncClick();
  });

  // При выборе тега карточка открывает отфильтрованный каталог,
  // даже когда к рецепту пришли из меню.
  const backFromDetail = () => {
    if (history.state && history.state.recipeDetail) history.back();
    else closeMobileDetail();
  };
  el("backToMenuBtn").addEventListener("click", backFromDetail);
  el("backToListBtn").addEventListener("click", () => {
    if (recipeMenuOrigin) setRecipeMenuOrigin(null);
    backFromDetail();
  });

  // Лист фильтров.
  el("filtersBtn").addEventListener("click", () => setFiltersOpen(el("filtersBtn").getAttribute("aria-expanded") !== "true"));
  el("filtersDoneBtn").addEventListener("click", () => setFiltersOpen(false));
  el("filtersBackdrop").addEventListener("click", () => setFiltersOpen(false));
  el("filtersResetBtn").addEventListener("click", () => {
    resetRecipeFilters();
    setFiltersOpen(false);
  });
  document.addEventListener("keydown", e => {
    if (e.defaultPrevented || visibleModals().length || document.body.classList.contains("cook-open")) return;
    if (e.key === "Tab" && document.body.classList.contains("filters-open")) {
      const panel = el("filtersPanel");
      const focusable = [...panel.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter(node => node.getClientRects().length && !node.inert);
      if (focusable.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
          e.preventDefault(); first.focus();
        }
      }
      return;
    }
    if (e.key !== "Escape") return;
    if (el("filtersBtn").getAttribute("aria-expanded") === "true") setFiltersOpen(false);
    const actionsBar = document.querySelector("#recipeDetail .detail-actions");
    if (actionsBar.classList.contains("more-open")) {
      actionsBar.classList.remove("more-open");
      el("moreActionsBtn").setAttribute("aria-expanded", "false");
      el("moreActionsBtn").focus();
    }
  });

  // Меню «⋯» у рецепта: редкие действия (в меню, печать, изменить, удалить).
  el("moreActionsBtn").addEventListener("click", e => {
    e.stopPropagation();
    const open = !actions.classList.contains("more-open");
    actions.classList.toggle("more-open", open);
    el("moreActionsBtn").setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", e => {
    if (actions.classList.contains("more-open") && !e.target.closest(".detail-actions")) {
      actions.classList.remove("more-open");
      el("moreActionsBtn").setAttribute("aria-expanded", "false");
    }
  });
  actions.addEventListener("click", e => {
    if (e.target.closest("button") && e.target.closest("button") !== el("moreActionsBtn")) {
      actions.classList.remove("more-open");
      el("moreActionsBtn").setAttribute("aria-expanded", "false");
    }
  });

  // Полная таблица КБЖУ по продуктам — по кнопке (на телефоне — список).
  el("ingFullBtn").addEventListener("click", () => {
    const section = el("ingredientsSection");
    const full = !section.classList.contains("full");
    section.classList.toggle("full", full);
    el("ingFullBtn").setAttribute("aria-pressed", String(full));
    el("ingFullBtn").textContent = full ? "Коротко" : "КБЖУ по продуктам";
  });

  // В одной колонке прокручивается окно, в двух — только правая колонка.
  // К моменту смены media query браузер уже мог обнулить прежнюю прокрутку.
  const content = document.querySelector(".content");
  const rememberPosition = event => {
    // В WebKit scroll прежнего контейнера приходит до обновления matches.
    const narrow = window.innerWidth <= MOBILE_MAX_WIDTH;
    if (!openedRecipeId || (event.currentTarget === window) !== narrow || overlayDepth) return;
    if (!(narrow ? window.scrollY : content.scrollTop)) {
      detailAnchor = null;
      return;
    }
    const frame = content.getBoundingClientRect();
    const top = narrow ? 0 : frame.top;
    const bottom = narrow ? window.innerHeight : frame.bottom;
    const y = (top + bottom) / 2;
    const amount = el("yieldAmount").getBoundingClientRect();
    detailAnchor = amount.height && amount.top <= y && y <= amount.bottom ? el("yieldAmount")
      : document.elementFromPoint(frame.left + frame.width / 2, y)?.closest(".step-item, tr, summary, p, label, h3, img");
  };
  window.addEventListener("scroll", rememberPosition, { passive: true });
  content.addEventListener("scroll", rememberPosition, { passive: true });

  MOBILE_QUERY.addEventListener("change", () => {
    if (el("filtersBtn").getAttribute("aria-expanded") === "true") setFiltersOpen(false);
    actions.classList.remove("more-open");
    el("moreActionsBtn").setAttribute("aria-expanded", "false");
    syncKeyboard();
    if (!openedRecipeId) {
      el("yieldDetails").open = !isMobile();
      el("nutritionDetails").open = !isMobile();
      return;
    }
    if (!isMobile() || document.body.classList.contains("mobile-detail")) restoreDetailPosition();
    else showRotatedRecipe();
  });
}

function restoreDetailPosition() {
  // Пока идёт ввод, браузер сам старается показать поле. По окончании
  // ввода возвращаем в центр видимый шаг или строку рецепта.
  const anchor = document.activeElement === el("yieldAmount") ? document.activeElement : detailAnchor;
  if (anchor && el("recipeDetail").contains(anchor)) anchor.scrollIntoView({ block: "center" });
  else if (isMobile()) window.scrollTo(0, 0);
  else document.querySelector(".content").scrollTop = 0;
}

// Если рецепт выбран в двух колонках, добавляем шаг только при переходе
// к одной колонке. Открытое окно должно остаться верхним шагом до закрытия.
function showRotatedRecipe() {
  if (!isMobile() || !openedRecipeId || openedRecipeId !== selectedId ||
      document.body.classList.contains("mobile-detail") || overlayDepth || historyDepth ||
      ignorePops || visibleModals().length || document.body.classList.contains("cook-open")) return;
  history.pushState({ recipeDetail: selectedId }, "");
  document.body.classList.add("mobile-detail");
  restoreDetailPosition();
}

function openMobileDetail(menuOrigin = null) {
  if (!selectedId) return;
  if (recipeMenuOrigin && recipeMenuOrigin.id !== selectedId) leaveMobileDetail();
  if (menuOrigin) setRecipeMenuOrigin(menuOrigin);
  openedRecipeId = selectedId;
  detailAnchor = null;
  // При переходе из меню в каталоге тоже нужен один шаг истории.
  if (!isMobile() && !recipeMenuOrigin) {
    listScrollY = null;
    if (history.state?.recipeDetail) history.replaceState({ recipeDetail: selectedId }, "");
    return;
  }
  if (!document.body.classList.contains("mobile-detail")) {
    listScrollY = window.scrollY;
    // Сохранение нового рецепта заменяет редактор карточкой. Если просто
    // добавить шаг, отложенный history.go при закрытии формы уберёт карточку.
    if (historyDepth > 0 && history.state?.overlay && !visibleModals().length) {
      historyDepth--;
      history.replaceState({ recipeDetail: selectedId }, "");
    } else history.pushState({ recipeDetail: selectedId }, "");
  }
  document.body.classList.add("mobile-detail");
  window.scrollTo(0, 0);
  // Фокус — на название рецепта: диктор узнаёт о смене экрана.
  const title = el("detailTitle");
  title.tabIndex = -1;
  setTimeout(() => {
    if (activeView === "recipes" && openedRecipeId === selectedId) title.focus({ preventScroll: true });
  }, 0);
}

function closeMobileDetail() {
  if (!document.body.classList.contains("mobile-detail")) return;
  if (recipeMenuOrigin) {
    setView("menu");
    return;
  }
  openedRecipeId = null;
  detailAnchor = null;
  document.body.classList.remove("mobile-detail");
  const y = listScrollY;
  requestAnimationFrame(() => {
    const item = document.querySelector(`.recipe-item[data-recipe-id="${CSS.escape(String(selectedId))}"]`);
    if (y === null && item) item.scrollIntoView({ block: "center" });
    else window.scrollTo(0, y || 0);
    if (item) item.focus({ preventScroll: true });
  });
}

function setFiltersOpen(open, returnFocus = true) {
  const was = document.body.classList.contains("filters-open");
  const sidebar = el("filtersPanel").closest(".sidebar");
  sidebar.classList.toggle("filters-expanded", open && !isMobile());
  if (!isMobile() && !was) {
    // Кнопка закреплена и может быть нажата далеко от начала списка.
    sidebar.scrollTop = 0;
    el("filtersBtn").setAttribute("aria-expanded", String(open));
    if (!open && returnFocus) el("filtersBtn").focus({ preventScroll: true });
    return;
  }
  document.body.classList.toggle("filters-open", open);
  if (open && !was) overlayOpened();
  if (!open && was) overlayClosed();
  const panel = el("filtersPanel");
  if (open) {
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
  } else {
    panel.removeAttribute("role");
    panel.removeAttribute("aria-modal");
  }
  // Пока лист открыт, остальное недоступно для Tab и диктора.
  [document.querySelector(".app-header"), el("tabBar"), el("recipeList"), document.querySelector(".recipe-search"), el("activeFilters"), el("addRecipeBtn"), el("timerBar")]
    .forEach(n => { if (n) n.inert = open; });
  el("filtersBtn").setAttribute("aria-expanded", String(open));
  if (open) {
    panel.scrollTop = 0;
    setTimeout(() => { if (document.body.classList.contains("filters-open")) el("filtersDoneBtn").focus({ preventScroll: true }); }, 0);
  } else if (returnFocus && isMobile()) {
    if (was && sidebar.classList.contains("has-query")) showFirstRecipeResult();
    el("filtersBtn").focus({ preventScroll: true });
  }
}

function updateMoreSyncLabel() {
  const labels = { off: "Облако: включить сохранение", ok: "Облако: сохранено", pending: "Облако: сохраняю…", error: "Облако: ошибка — повторить" };
  el("moreSyncLabel").textContent = labels[syncState] || "Облако";
}

// Таблицы на телефоне превращаются в карточки: подписи колонок из шапки
// таблицы попадают в data-label ячеек (CSS показывает их перед значением).
function labelTableCells(table) {
  if (!table) return;
  const heads = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
  table.querySelectorAll("tbody tr").forEach(tr => {
    [...tr.children].forEach((td, i) => {
      if (heads[i] !== undefined) td.dataset.label = heads[i];
    });
  });
}
