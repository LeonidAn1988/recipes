// Каркас приложения: общее состояние, переключение разделов, выгрузка и
// загрузка книги, общие помощники. Сами разделы живут в recipesUi.js,
// productsUi.js и menuUi.js.

let recipes = loadRecipes();
let selectedId = null;
let activeView = "recipes";

function el(id) {
  return document.getElementById(id);
}

// Округляет до знака после запятой и убирает бессмысленный «.0».
function fmt(n, digits = 1) {
  if (n === null || n === undefined) return "—";
  return Number(n).toFixed(digits).replace(/\.0$/, "");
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
    window.scrollTo(0, 0);
    if (name === "recipes") document.querySelector(".content").scrollTop = 0;
  }
}

function render() {
  renderDatalists();
  if (activeView !== "menu") updateMenuBadge();
  VIEWS[activeView]();
}

function renderDatalists() {
  fillDatalist("productsList", PRODUCTS.map(p => p.name).sort((a, b) => a.localeCompare(b, "ru")));
  fillDatalist("productCategoriesList", PRODUCT_CATEGORIES);
  fillDatalist("recipeCategoriesList", [...new Set(recipes.map(r => r.category))].sort((a, b) => a.localeCompare(b, "ru")));
}

function fillDatalist(id, values) {
  const list = el(id);
  list.innerHTML = "";
  values.forEach(v => {
    const opt = document.createElement("option");
    opt.value = v;
    list.appendChild(opt);
  });
}

// --- Экспорт / импорт ---

function handleExport() {
  downloadJson(buildExport(recipes), exportFilename());
}

// Escape, жест и нажатие по фону всегда отменяют выбор. При повторном
// вопросе не добавляем шаг в истории браузера.
function showBookChoice(title, message, choices) {
  const modal = el("bookChoiceModal");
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

    const revision = Object.values(STORAGE_KEYS).map(key => [key, localStorage.getItem(key)]);
    const current = readJson(STORAGE_KEYS.recipes, recipes);
    const count = imported.customProducts.length;
    const products = count ? ` и ${count} ${plural(count, "свой продукт", "своих продукта", "своих продуктов")}` : "";
    const summary = `В файле ${recipeWord(imported.recipes.length)}${products}. В книге сейчас ${recipeWord(current.length)}.`;

    function apply(mode) {
      // Пока читали предупреждение, могла прийти новая версия из облака.
      closeModal(el("bookChoiceModal"));
      if (revision.some(([key, value]) => localStorage.getItem(key) !== value)) {
        alert("Книга изменилась в другом окне или на другом устройстве. Загрузите файл ещё раз. Импорт отменён.");
        return;
      }
      const next = applyImport(current, imported, mode);
      if (!next) return;
      recipes = next;
      if (mode === "replace") selectedId = null;
      menuItems = loadMenu();
      updateProfileChip();
      renderMemberList();
      render();
      alert(mode === "merge" ? `Добавлено ${recipeWord(recipes.length - current.length)}.` : "Книга заменена.");
    }

    function replace() {
      const menu = imported.menu ? "Меню восстановится из файла." : "В файле нет меню. Текущее меню очистится.";
      showBookChoice("Заменить книгу целиком?",
        `Файл заменит ваши рецепты, продукты и другие разделы, которые в нём есть. ${menu} ` +
        "Чтобы сохранить копию, нажмите «Отмена», затем «Экспорт в файл».",
        [
          { label: "Отмена", style: "secondary" },
          { label: "Да, заменить книгу", style: "danger", run: () => apply("replace") }
        ]);
    }

    showBookChoice("Как загрузить книгу?", summary + " При добавлении ваши рецепты сохранятся.", [
      { label: "Добавить к моей книге", style: "primary", run: () => apply("merge") },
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
