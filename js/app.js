// Каркас приложения: общее состояние, переключение разделов, выгрузка и
// загрузка книги, общие помощники. Сами разделы живут в recipesUi.js,
// productsUi.js и menuUi.js.

let recipes = loadRecipes();
let selectedId = null;
let activeView = "recipes";

function el(id) {
  return document.getElementById(id);
}

// В пищевой ценности различаем неизвестное, ноль и следовые количества.
// Например, 0.03 г показываем как «<0.1 г», а 0.4 ккал как «<1 ккал».
function fmt(n, digits = 1) {
  if (!Number.isFinite(n)) return "—";
  const step = 10 ** -digits;
  if (n > 0 && n < step) return "<" + step;
  return n.toFixed(digits).replace(/\.0$/, "");
}

function gramsText(grams) {
  return fmt(grams, grams < 10 ? 1 : 0);
}

// Русские числительные: 1 рецепт, 2 рецепта, 5 рецептов.
function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function recipeWord(n) {
  return `${n} ${plural(n, "рецепт", "рецепта", "рецептов")}`;
}

// В названиях продуктов встречается «рис (сырой)» и «гречка (сырая)».
// При поиске сыра не считаем такие пометки совпадением.
function productMatchIndex(name, q) {
  const text = norm(name);
  return q === "сыр" ? text.search(/сыр(?!(?:ой|ая|ое|ые|ого|ых|ую)(?:$|[^а-я]))/) : text.indexOf(q);
}

function highlightMatch(node, text, q, start = norm(text).indexOf(q)) {
  if (!q || start < 0) {
    node.append(text);
    return;
  }
  const mark = document.createElement("mark");
  mark.textContent = text.slice(start, start + q.length);
  node.append(text.slice(0, start), mark, text.slice(start + q.length));
}

// Строит строку таблицы из списка ячеек { text, cls }.
function buildRow(cells) {
  const tr = document.createElement("tr");
  cells.forEach(c => {
    const td = document.createElement("td");
    if (c.node) td.appendChild(c.node);
    else td.textContent = c.text;
    if (c.cls) td.className = c.cls;
    tr.appendChild(td);
  });
  return tr;
}

// --- Разделы ---

// Разделы и их отрисовка. Разделы настоек и автоклава живут в своих модулях.
const VIEWS = {
  recipes: () => renderRecipesView(),
  products: () => renderProductsView(),
  menu: () => renderMenuView(),
  tinctures: () => renderTincturesView(),
  canning: () => renderCanningView()
};

function setView(name) {
  if (!Object.hasOwn(VIEWS, name)) name = "recipes";
  const changed = name !== activeView;
  if (typeof JournalNav !== "undefined") JournalNav.leave(activeView, name);
  activeView = name;
  // Раздел и открытый рецепт переживают перезагрузку (например, когда из
  // облака пришла свежая книга) — в пределах вкладки браузера.
  try { sessionStorage.setItem("recipes.view", name); } catch {}
  Object.keys(VIEWS).forEach(v => {
    el("view-" + v).classList.toggle("hidden", v !== name);
  });
  el("appNav").querySelectorAll(".nav-btn").forEach(btn => {
    const active = btn.dataset.view === name;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-current", active ? "page" : "false");
  });
  // Нижняя панель вкладок (телефон): «Продукты» живут во вкладке «Ещё».
  document.querySelectorAll("#tabBar [data-tab-view]").forEach(btn => {
    const v = btn.dataset.tabView;
    const active = v === name || (v === "more" && name === "products");
    btn.classList.toggle("active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (typeof setFiltersOpen === "function" && document.body.classList.contains("filters-open")) setFiltersOpen(false);
  if (name !== "recipes" && typeof leaveMobileDetail === "function") leaveMobileDetail();
  const titles = { recipes: "Рецепты", products: "Продукты", menu: "Меню и покупки", tinctures: "Настойки", canning: "Автоклав" };
  const titleEl = document.getElementById("sectionTitle");
  if (titleEl) titleEl.textContent = titles[name] || "Рецепты";
  render();
  if (changed) {
    if (typeof checkJournalOnOpen==="function") checkJournalOnOpen();
    window.scrollTo(0, typeof JournalNav!=="undefined" ? JournalNav.returnPosition(name) : 0);
    if (name === "recipes") document.querySelector(".content").scrollTop = 0;
  }
}

function render() {
  renderDatalists();
  if (activeView !== "menu") updateMenuBadge();
  VIEWS[activeView]();
}

let listedProducts;
function renderDatalists() {
  if (listedProducts !== PRODUCTS) {
    fillDatalist("productsList", PRODUCTS.map(p => p.name).sort((a, b) => a.localeCompare(b, "ru")));
    fillDatalist("productCategoriesList", PRODUCT_CATEGORIES);
    listedProducts = PRODUCTS;
  }
  fillDatalist("recipeCategoriesList", recipeCatalog.categories(recipes));
}
function fillDatalist(id, values) {
  const list = el(id);
  const key = JSON.stringify(values);
  if (list._valuesKey === key) return;
  const options = document.createDocumentFragment();
  values.forEach(v => {
    const opt = document.createElement("option");
    opt.value = v;
    options.appendChild(opt);
  });
  list.replaceChildren(options);
  list._valuesKey = key;
}

// --- Экспорт / импорт ---

function renderBackupStatus(opening = false) {
  const issues = backupIssues();
  const bad = new Set(issues.map(i => i.name));
  const message = issues.map(i => i.label + " (" + i.issue + ")").join(", ");
  const banner = el("bookReadWarning");
  banner.hidden = !issues.length;
  banner.querySelector("span").textContent = issues.length ? "Не удалось прочитать разделы. " + message + "." : "";
  if (opening) {
    el("backupWeek").checked = true;
    el("backupPrivate").checked = false;
  }
  el("backupPrivate").disabled = !el("backupWeek").checked;
  if (el("backupPrivate").disabled) el("backupPrivate").checked = false;
  const fail = issues.some(i => i.name === "shared" ? el("backupWeek").checked :
    i.name === "private" ? el("backupPrivate").checked : true);
  el("exportBtn").disabled = fail;
  el("backupEmergency").hidden = !issues.length;
  el("backupProblems").hidden = !issues.length;
  el("backupProblems").textContent = issues.length ? "Не удалось прочитать. " + message +
    ". Сначала скачайте аварийную копию. В ней исходные строки только этих разделов, включая личные данные. Для проверки выберите прежний файл через «Импорт из файла»." : "";
  if (!opening && el("settingsModal").classList.contains("hidden")) return;
  const tn = loadSection("tinctures"), can = loadSection("canning"), profiles = loadSection("profiles"), planner = loadSection("planner");
  const count = (name, label, n) => label + " — " + (bad.has(name) ? "ошибка" : n);
  el("bookBackupCounts").textContent = "На этом устройстве · " + [
    count("recipes", "рецепты", readJson(STORAGE_KEYS.recipes, recipes).length),
    count("products", "свои продукты", readJson(STORAGE_KEYS.products, []).length),
    count("menu", "блюда дня", loadMenu().length),
    count("planner", "шаблоны", planner.templates.length),
    count("planner", "кладовая", planner.pantry.length),
    count("planner", "отметки покупок", Object.keys(planner.checked).length),
    count("tinctures", "свои настойки", tn.recipes.length),
    count("tinctures", "бутылки", tn.bottles.length),
    count("canning", "партии", can.batches.length),
    count("canning", "режимы", can.settings?.makerModes?.length || 0),
    count("profiles", "профили", profiles.members.length),
    count("profiles", "заметки", Object.values(profiles.notes || {}).reduce((n, items) => n + Object.keys(items).length, 0))
  ].join(", ") + ".";
  const week = !bad.has("shared") && typeof weeklyStore !== "undefined" ? weeklyStore.getState() : null;
  el("backupWeekLabel").textContent = "Включить планы недели (" + (week ? week.plans.length : "ошибка чтения") + "), запасы и цены";
}
function handleExport() {
  renderBackupStatus();
  if (el("exportBtn").disabled) return;
  try {
    const data = buildExport(readJson(STORAGE_KEYS.recipes, recipes), {
      includeWeek: el("backupWeek").checked, includePrivate: el("backupPrivate").checked
    });
    // Проверяем обратную загрузку до скачивания.
    parseImport(JSON.stringify(data));
    downloadJson(data, exportFilename());
  } catch (error) {
    alert("Не удалось создать полную копию. " + error.message);
  }
}
function initBackups() {
  el("bookReadHelp").onclick = () => {
    openSettings();
    el("backupEmergency").focus();
  };
  el("backupWeek").onchange = el("backupPrivate").onchange = () => renderBackupStatus();
  el("backupEmergency").onclick = () => {
    const issues = backupIssues();
    const sections = Object.fromEntries(issues.map(i => [i.key, localStorage.getItem(i.key)]));
    if (issues.length) downloadJson({ format: "recipes-recovery", version: 1, sections }, "emergency-" + exportFilename());
  };
  window.addEventListener("storage", event => {
    if (!event.key || [...Object.values(STORAGE_KEYS), ...Object.values(typeof weeklyStore === "undefined" ? {} : weeklyStore.keys)].includes(event.key)) renderBackupStatus();
  });
  renderBackupStatus();
}

// Escape, жест и нажатие по фону всегда отменяют выбор. При повторном
// вопросе не добавляем шаг в истории браузера.
function showBookChoice(title, message, choices) {
  const modal = el("bookChoiceModal");
  if (modal.parentNode === document.body && modal !== document.body.lastElementChild) document.body.appendChild(modal);
  el("bookChoiceTitle").textContent = title;
  el("bookChoiceMessage").textContent = message;
  el("bookChoiceActions").replaceChildren(...choices.map(({ label, style, run }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-" + style;
    button.textContent = label;
    button.addEventListener("click", run || (() => closeModal(modal)));
    return button;
  }));
  if (modal.classList.contains("hidden")) openModal(modal);
  else {
    const content = modal.querySelector(".modal-content");
    content.scrollTop = 0;
    content.focus({ preventScroll: true });
  }
}

let pendingBookFile;
function handleImportFile(file) {
  if (!file) return;
  pendingBookFile?.abort();
  const reader = pendingBookFile = new FileReader();
  reader.onloadend = () => { if (pendingBookFile === reader) pendingBookFile = null; };
  reader.onload = () => {
    if (visibleModals().at(-1) !== el("settingsModal")) return;
    let imported;
    try {
      imported = parseImport(String(reader.result));
    } catch (e) {
      alert("Не удалось загрузить книгу.\n\n" + e.message);
      return;
    }

    const damaged = backupIssues();
    if (damaged.length) {
      checkPreviousBook(imported, damaged);
      return;
    }
    const revision = [...Object.values(STORAGE_KEYS), ...Object.values(typeof weeklyStore === "undefined" ? {} : weeklyStore.keys)].map(key => [key, localStorage.getItem(key)]);
    const current = readJson(STORAGE_KEYS.recipes, recipes);
    const count = imported.customProducts.length;
    const products = count ? ` и ${count} ${plural(count, "свой продукт", "своих продукта", "своих продуктов")}` : "";
    const journalCounts = (tinctures, canning) => [
      ["рецептов настоек", tinctures?.recipes?.length || 0],
      ["бутылок", tinctures?.bottles?.length || 0],
      ["партий автоклава", canning?.batches?.length || 0],
      ["режимов автоклава", canning?.settings?.makerModes?.length || 0]
    ];
    const describe = rows => rows.filter(([, count]) => count > 0)
      .map(([name, count]) => name + " — " + count).join(", ");
    const journals = describe(journalCounts(imported.tinctures, imported.canning));
    const weekInfo = imported.weekly ? " Планов недели в файле — " + imported.weekly.shared.plans.length +
      ". Планы будут объединены. " + (imported.weekly.private ? "Есть личные ответы. Они останутся на этом устройстве. " : "") : "";
    const summary = weekInfo + `В файле ${recipeWord(imported.recipes.length)}${products}.` +
      (journals ? " В журналах файла " + journals + "." : "") + ` В книге сейчас ${recipeWord(current.length)}.`;
    const checkRevision = () => {
      if (revision.some(([key, value]) => localStorage.getItem(key) !== value)) {
        throw new Error("Книга изменилась в другом окне или на другом устройстве. Загрузите файл ещё раз.");
      }
    };

    function apply(mode) {
      // Пока читали предупреждение, могла прийти новая версия из облака.
      closeModal(el("bookChoiceModal"));
      const currentCounts = () => journalCounts(loadSection("tinctures"), loadSection("canning"));
      let next, before;
      try {
        checkRevision();
        if (journals && mode === "merge") before = currentCounts();
        next = applyImport(current, imported, mode, checkRevision);
      } catch (error) {
        alert("Импорт отменён. Книга не изменена.\n\n" + error.message);
        return;
      }
      if (!next) return;
      recipes = next;
      if (mode === "replace") selectedId = null;
      menuItems = loadMenu();
      updateProfileChip();
      renderMemberList();
      render();
      const added = before && describe(currentCounts().map(([name, count], i) => [name, count - before[i][1]]));
      alert(mode === "merge" ? `Добавлено ${recipeWord(recipes.length - current.length)}.` +
        (before ? added ? " В журналы добавлено " + added + "." : " В журналах новых записей нет." : "") : "Книга заменена.");
    }

    function replace() {
      const menu = imported.menu ? "Меню восстановится из файла." : "В файле нет меню. Сохраним список на устройстве.";
      const products = imported.providedSections.has("customProducts") ? "Свои продукты заменятся списком из файла." : "Свои продукты сохранятся.";
      showBookChoice("Заменить книгу целиком?",
        `Файл заменит ваши рецепты и разделы, которые в нём есть. ${products} ${menu} ` +
        "Чтобы сохранить копию, нажмите «Отмена», затем «Экспорт в файл».",
        [
          { label: "Отмена", style: "secondary" },
          { label: "Да, заменить книгу", style: "danger", run: () => apply("replace") }
        ]);
    }

    const settings = Object.keys(imported.canning?.settings || {}).some(k => k !== "makerModes");
    showBookChoice("Как загрузить книгу?", summary + " При добавлении ваши рецепты сохранятся." +
      (settings ? " При расхождении настроек автоклава сохранятся местные параметры." : ""), [
      { label: "Добавить к моей книге", style: "primary", run: () => apply("merge") },
      ...(imported.weekly ? [{ label: "Добавить без недели и личных ответов", style: "secondary", run: () => { delete imported.weekly; apply("merge"); } }] : []),
      { label: "Заменить книгу", style: "danger", run: replace },
      { label: "Отмена", style: "secondary" }
    ]);
  };
  reader.onerror = () => alert("Не удалось прочитать файл книги.");
  reader.readAsText(file);
}

// --- Запуск ---

function init() {
  // Маска «листается дальше» нужна, только пока справа есть скрытые вкладки.
  const nav = el("appNav");
  const syncNavMask = () => nav.classList.toggle("nav-at-end", nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 4);
  nav.addEventListener("scroll", syncNavMask, { passive: true });
  window.addEventListener("resize", syncNavMask);
  requestAnimationFrame(syncNavMask);

  el("appNav").addEventListener("click", e => {
    const btn = e.target.closest(".nav-btn");
    if (btn) setView(btn.dataset.view);
  });

  initBackups();
  el("exportBtn").addEventListener("click", handleExport);
  el("importBtn").addEventListener("click", () => el("importFile").click());
  el("importFile").addEventListener("change", e => {
    handleImportFile(e.target.files[0]);
    e.target.value = "";
  });

  document.addEventListener("keydown", onModalKeydown);

  initRecipesUi();
  initYieldUi();
  initProductsUi();
  initMenuUi();
  initProfilesUi();
  initTincturesUi();
  initCanningUi();
  journalDrafts.init();
  initTimers();
  initCookMode();
  initMobile();
  document.querySelectorAll(".modal").forEach(setupModal);

  try {
    const savedRecipe = sessionStorage.getItem("recipes.selected");
    if (savedRecipe && recipes.some(r => r.id === savedRecipe)) selectedId = savedRecipe;
    const savedView = sessionStorage.getItem("recipes.view");
    if (savedView && Object.hasOwn(VIEWS, savedView) && savedView !== "recipes") {
      setView(savedView);
      return;
    }
  } catch {}
  setView(activeView);
}

// --- Менеджер окон ---
//
// Все .modal — диалоги: role="dialog", фокус внутрь при открытии и обратно к
// кнопке-открывателю при закрытии, Tab не уходит под затемнение. Escape и клик
// по фону закрывают только верхнее окно, а если в форме есть несохранённые
// правки — сначала спрашивают. После сохранения подтверждение не нужно.
// Окна открываются и напрямую через classList (старый код) — это ловит
// MutationObserver.

const FOCUSABLE = 'a[href], summary, button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visibleModals() {
  return [...document.querySelectorAll(".modal:not(.hidden)")];
}

function setupModal(modal) {
  if (modal.dataset.managed) return;
  modal.dataset.managed = "1";
  const content = modal.querySelector(".modal-content");
  const title = content && content.querySelector("h2");
  if (content) {
    content.tabIndex = -1;
    content.setAttribute("role", "dialog");
    content.setAttribute("aria-modal", "true");
    if (title) {
      if (!title.id) title.id = modal.id + "Heading";
      content.setAttribute("aria-labelledby", title.id);
    }
  }
  modal.addEventListener("input", () => { modal.dataset.dirty = "1"; });
  modal.addEventListener("click", e => {
    if (e.target === modal) closeModal(modal);
  });
  let wasHidden = modal.classList.contains("hidden");
  new MutationObserver(() => {
    const hidden = modal.classList.contains("hidden");
    if (wasHidden && !hidden) {
      document.body.classList.add("modal-open");
      if (typeof overlayOpened === "function") overlayOpened();
      modal._opener = document.activeElement;
      content.scrollTop = 0;
      modal.dataset.dirty = "";
      // setTimeout, а не requestAnimationFrame: rAF не срабатывает в скрытой вкладке.
      setTimeout(() => {
        if (modal.classList.contains("hidden") || visibleModals().at(-1) !== modal) return;
        // Пользователь мог уже выбрать поле до отложенной установки фокуса.
        if (content.contains(document.activeElement)) return;
        // На телефоне при открытии не вызываем клавиатуру и не прокручиваем
        // длинную форму до первого поля мимо заголовка.
        const first = !isMobile() && !window.matchMedia("(pointer: coarse)").matches &&
          [...content.querySelectorAll(FOCUSABLE)].find(n => n.getClientRects().length);
        (first || content).focus({ preventScroll: true });
      }, 0);
    } else if (!wasHidden && hidden) {
      document.body.classList.toggle("modal-open", visibleModals().length > 0);
      if (typeof overlayClosed === "function") overlayClosed();
      if (modal.id === "settingsModal") pendingBookFile?.abort();
      if (modal.id === "recipeModal") delete el("recipeForm").openedRecipe;
      if (modal.id === "bookChoiceModal") {
        // Отпускаем обработчики вместе с разобранным файлом и снимком книги.
        el("bookChoiceActions").replaceChildren();
        const owner = visibleModals().at(-1);
        if (owner) {
          const target = owner.contains(modal._opener) ? modal._opener : owner.querySelector(".modal-content");
          target.focus({ preventScroll: true });
        }
      }
      if (!visibleModals().length && modal._opener?.isConnected) modal._opener.focus({ preventScroll: true });
      if (typeof finishDeferredSync==="function") setTimeout(finishDeferredSync,0);
    }
    wasHidden = hidden;
  }).observe(modal, { attributes: true, attributeFilter: ["class"] });
}

function openModal(modal) {
  setupModal(modal);
  modal.classList.remove("hidden");
}

// force — закрыть без вопроса (сохранили или нажали «Отмена»).
function closeModal(modal, force = false) {
  const form=modal.querySelector("form");
  const draft=form?.draftSession;
  if (!force && !modal.dataset.dirty && draft?.time && form.initialDraft===draft.time &&
      draft.owner===currentMemberId()) journalDrafts.forget(form);
  if (!force && draft?.time && modal.dataset.dirty && draft.owner === currentMemberId() &&
      journalDrafts.write(modal.querySelector("form"))) modal.dataset.dirty = "";
  if (!force && modal.dataset.dirty && modal.querySelector("form") &&
      !confirm("Закрыть без сохранения? Введённое пропадёт.")) return;
  modal.classList.add("hidden");
}

function onModalKeydown(e) {
  const open = visibleModals();
  if (!open.length) return;
  const top = open[open.length - 1];
  if (e.key === "Escape") {
    e.preventDefault();
    closeModal(top);
    return;
  }
  if (e.key !== "Tab") return;
  const items = [...top.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === top.querySelector(".modal-content"))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  } else if (!top.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  }
}

// Перечитывает книгу из хранилища после прихода свежей версии из облака —
// без перезагрузки страницы, чтобы не терять раздел, прокрутку и таймеры.
function reloadAppState({ render: doRender = true } = {}) {
  recipes = loadRecipes();
  menuItems = loadMenu();
  // Читаем без записи: запись пометила бы книгу изменённой и вернула её в облако.
  customProducts = readJson(STORAGE_KEYS.products, []);
  PRODUCTS = buildProducts();
  if (!recipes.some(r => r.id === selectedId)) selectedId = null;
  if (typeof updateProfileChip === "function") updateProfileChip();
  if (typeof initThemes === "function") initThemes();
  if (doRender) render();
}

function closeAnyModal() {
  visibleModals().forEach(m => closeModal(m, true));
}

document.addEventListener("DOMContentLoaded", init);

// Не заменяем исправные разделы во время восстановления и не трогаем
// настройки синхронизации, локальные черновики и ключи подключения.
function checkPreviousBook(imported, damaged) {
  const raw = {}, changes = {}, names = [];
  let hasMain=false, hasWeek=false;
  for (const issue of damaged) {
    const { name, key, label } = issue;
    const section=name==="products"?"customProducts":name;
    const part=name==="shared" || name==="private";
    if(!imported.providedSections?.has(part?"weekly":section))continue;
    const value=part ? imported.weekly?.[name] : imported[section];
    if (value == null || ["seeded", "tombstones"].includes(name)) continue;
    if(part)hasWeek=true;
    else hasMain=true;
    raw[key] = localStorage.getItem(key);
    changes[key] = JSON.stringify(value);
    names.push(label);
  }
  const action = () => {
    if (Object.keys(raw).some(k => localStorage.getItem(k) !== raw[k])) {
      alert("Данные изменились. Проверьте копию ещё раз.");
      return;
    }
    downloadJson({ format: "recipes-recovery", version: 1, sections: raw }, "emergency-" + exportFilename());
    if (!confirm("Убедитесь, что аварийная копия скачана. Заменить из файла только повреждённые разделы «" + names.join("», «") + "»? Общие разделы могут синхронизироваться после восстановления. Личные ответы недели останутся только на устройстве.")) return;
    try {
      if (Object.keys(raw).some(k => localStorage.getItem(k) !== raw[k])) throw Error("Данные изменились.");
      const sync = hasMain ? localSyncChanges() : {};
      writeStorageBatch({ ...changes, ...sync }, hasMain ? SYNC_KEYS.updatedAt : weeklyStore.keys.shared);
    } catch (error) { alert("Восстановление отменено. " + error.message); return; }
    if(hasMain)noteLocalChange();
    if(hasWeek)weeklyStore.bookRestored();
    closeModal(el("bookChoiceModal"));
    reloadAppState();
    renderBackupStatus();
  };
  showBookChoice("Проверка резервной копии",
    "Файл читается. " + recipeWord(imported.recipes.length) + ". " +
    (names.length ? "Можно восстановить только повреждённые разделы «" + names.join("», «") + "». Остальные данные останутся на устройстве." :
      "В этом файле нет подходящих разделов. Исходные данные не изменены."),
    [{ label: "Отмена", style: "secondary" }, ...(names.length ? [{ label: "Скачать аварийную копию и продолжить", style: "primary", run: action }] : [])]);
}
