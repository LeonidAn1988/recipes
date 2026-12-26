// Раздел «Меню»: набор блюд с нужным числом порций, сводные БЖУ и пищевые
// волокна за день и список покупок.
//
// Рецепт пересчитывается пропорционально: коэффициент = сколько порций нужно
// делить на то, сколько порций указано в рецепте. Ингредиенты суммируются
// в граммах по названию продукта, а показываются в привычной мере —
// штуках, литрах, килограммах (см. formatQuantity в nutrition.js).

let menuItems = loadMenu();
let menuMode = "today";
let weeklyUiReady = false;
const WEEKLY_MEALS = { breakfast: "Завтрак", lunch: "Обед", dinner: "Ужин", snack: "Перекус" };

function weeklyUiAction(action) {
  try {
    if (!weeklyUiReady) throw new Error("Планировщик не загрузился");
    action();
  } catch (error) {
    const root = el("weeklyPlannerRoot");
    root.hidden = false;
    const message = document.createElement("p");
    message.setAttribute("role", "alert");
    message.textContent = "Недельный планировщик недоступен. Его данные сохранены. Попробуйте обновить книгу либо вернитесь к ручному меню.";
    root.replaceChildren(message);
    console.error("Не удалось открыть недельное меню", error);
  }
}

function setMenuMode(mode) {
  menuMode = mode === "week" ? "week" : "today";
  try { sessionStorage.setItem("recipes.menuMode", menuMode); } catch {}
  const week = menuMode === "week";
  el("menuModeToday").setAttribute("aria-pressed", String(!week));
  el("menuModeWeek").setAttribute("aria-pressed", String(week));
  el("view-menu").classList.toggle("weekly-menu-mode", week);
  el("manualMenuRoot").classList.toggle("hidden", week);
  el("startWeeklyMenuBtn").classList.toggle("hidden", week);
  if (week) weeklyUiAction(() => weeklyPlannerUi.show());
  else el("weeklyPlannerRoot").hidden = true;
  if (activeView === "menu" && !week) renderMenuView();
}

function openMenuMode(mode) {
  setMenuMode(mode);
  if (activeView !== "menu") setView("menu");
}

function localMenuDate() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function weeklyTodayData() {
  try {
    const { plans, activeId } = weeklyStore.getState();
    const date = localMenuDate();
    const includesToday = p => p.status === "approved" && p.slots.some(slot => slot.date === date);
    const plan = plans.find(p => p.id === activeId && includesToday(p));
    if (!plan) return null;
    const batches = new Map(plan.batches.map(batch => [batch.id, batch]));
    const slots = plan.slots.filter(slot => slot.date === date).map(slot => ({
      ...slot, entries: slot.entries.flatMap(entry => {
        const batch = batches.get(entry.batchId);
        return batch ? [{ ...entry, batch }] : [];
      })
    }));
    return { plan, slots };
  } catch { return null; }
}

function renderTodayWeeklyMenu() {
  const root = el("todayWeeklyMenu");
  const today = weeklyTodayData();
  root.classList.toggle("hidden", !today);
  if (!today) return;
  const heading = document.createElement("h3");
  heading.textContent = "Сегодня по недельному плану";
  const list = document.createElement("ul");
  const names = new Map(today.plan.participants.map(person => [person.id, person.name]));
  for (const slot of today.slots) {
    for (const entry of slot.entries) {
      const row = document.createElement("li");
      const portions = Object.entries(entry.portions).filter(([, amount]) => amount > 0)
        .map(([id, amount]) => `${names.get(id) || "Участник"} · ${menuPortions(amount)}`).join(", ");
      row.textContent = `${WEEKLY_MEALS[slot.meal] || slot.meal}: ${entry.batch.recipeTitle}${portions ? ` — ${portions}` : ""}`;
      list.append(row);
    }
  }
  if (!list.childElementCount) {
    const row = document.createElement("li");
    row.textContent = "На сегодня блюда не запланированы.";
    list.append(row);
  }
  const open = document.createElement("button");
  open.type = "button";
  open.className = "btn btn-secondary";
  open.textContent = "Открыть меню недели";
  open.addEventListener("click", () => openMenuMode("week"));
  root.replaceChildren(heading, list, open);
}

function initMenuUi() {
  try {
    weeklyPlannerUi.init();
    weeklyUiReady = true;
  } catch (error) {
    console.error("Не удалось запустить недельное меню", error);
  }
  try {
    if (sessionStorage.getItem("recipes.menuMode") === "week") setMenuMode("week");
  } catch {}
  el("menuModeToday").addEventListener("click", () => setMenuMode("today"));
  el("menuModeWeek").addEventListener("click", () => setMenuMode("week"));
  el("startWeeklyMenuBtn").addEventListener("click", () => {
    setMenuMode("week");
    weeklyUiAction(() => weeklyPlannerUi.start());
  });
  window.addEventListener("weekly-store-change", () => {
    if (activeView === "recipes" && el("recipeHome").dataset.mode === "today" && !el("homeToday").hidden) renderRecipeList();
    if (activeView === "menu" && menuMode === "today") renderTodayWeeklyMenu();
  });
  const more = document.createElement("button");
  more.id = "addMoreToMenuBtn";
  more.type = "button";
  more.className = "btn btn-secondary hidden";
  more.addEventListener("click", () => {
    const recipe = recipes.find(r => r.id === selectedId);
    if (recipe) addRecipeToMenu(recipe.id, recipeMenuServings(recipe));
  });
  el("addToMenuBtn").after(more);

  el("menuAddBtn").addEventListener("click", () => {
    const id = el("menuRecipeSelect").value;
    if (id) addRecipeToMenu(id);
  });

  el("printMenuBtn").addEventListener("click", () => window.print());

  el("clearMenuBtn").addEventListener("click", () => {
    menuItems = loadMenu();
    if (menuItems.length === 0) return;
    if (!confirm("Очистить меню? Отметки «куплено» тоже снимутся.")) return;
    const planner = loadSection("planner");
    planner.checked = {};
    if (saveMenuItems([], planner)) renderMenuView();
  });

  el("resetShoppingBtn").addEventListener("click", () => {
    const planner = loadSection("planner");
    if (!Object.keys(planner.checked).length) return;
    if (!confirm("Снять все отметки «куплено»?")) return;
    planner.checked = {};
    if (saveSection("planner", planner)) renderMenuView();
  });

  el("templateForm").addEventListener("submit", e => {
    e.preventDefault();
    const name = el("templateName").value.trim();
    if (!name) return el("templateName").focus();
    menuItems = loadMenu();
    if (!menuItems.length) {
      alert("Меню пустое — сначала добавьте блюда.");
      return;
    }
    const planner = loadSection("planner");
    planner.templates.push({ id: newId("tpl"), name, items: menuItems.map(({ recipeId, servings }) => ({ recipeId, servings })) });
    if (!saveSection("planner", planner)) return;
    el("templateName").value = "";
    renderTemplates();
  });
  el("templateList").addEventListener("click", onTemplateAction);
}

// В старой книге true означало «куплено» без веса. У новых отметок храним
// купленный вес до очистки, чтобы перепроверить его и после синхронизации.
function purchaseCovers(saved, entry) {
  if (!entry || !saved) return false;
  if (saved === true) return true;
  return Number.isFinite(saved.grams) && entry.grams <= saved.grams * (1 + 1e-12) &&
    (!entry.byTaste || saved.byTaste === true) &&
    (!entry.unmeasured.length || JSON.stringify(saved.unmeasured) === JSON.stringify(entry.unmeasured));
}

function saveMenuItems(next, planner, options) {
  if (!planner) {
    const current = loadSection("planner");
    const checked = Object.keys(current.checked);
    if (checked.length) {
      const byName = items => new Map(calcMenu(items).shopping.map(entry => [entry.name, entry]));
      const before = byName(menuItems);
      const after = byName(next);
      for (const name of checked) {
        const saved = current.checked[name] === true ? before.get(name) : current.checked[name];
        if (purchaseCovers(saved, before.get(name)) && purchaseCovers(saved, after.get(name))) continue;
        delete current.checked[name];
        planner = current;
      }
    }
  }
  if (!saveMenu(next, planner, options)) return false;
  menuItems = loadMenu();
  return true;
}

function dailyMenuActual(item) {
  const actual = item?.actual;
  return actual && actual.recipeId === item.recipeId && actual.servings > 0 &&
    validCookActual(actual) ? actual : null;
}

function dailyCookExpected(item) {
  return {
    entryId: item.entryId || null,
    servings: item.servings,
    updatedAt: item.updatedAt || null,
    actualUpdatedAt: item.actualUpdatedAt || null,
    actualCookId: item.actual?.cookId || null
  };
}

function dailyCookTarget(recipeId, { allowCreate = false } = {}) {
  if (!recipes.some(recipe => recipe.id === recipeId)) return null;
  const item = loadMenu().find(item => item.recipeId === recipeId);
  if (item) return { kind: "day", recipeId, date: localMenuDate(), expected: dailyCookExpected(item) };
  return allowCreate ? { kind: "day", recipeId, date: localMenuDate(), create: true, expected: null } : null;
}

// Привязка результата не меняет выбранное в меню число порций и не
// восстанавливает удалённую или заново добавленную строку.
function attachDailyCookActual(target, actual) {
  const snapshot = publicCookActual(actual);
  if (!snapshot || target?.kind !== "day" || target.recipeId !== snapshot.recipeId) {
    return { ok: false, error: "Не удалось связать готовку с меню дня." };
  }
  if (!(snapshot.servings > 0)) return { ok: false, error: "Укажите число фактически приготовленных порций." };
  const liveRecipes = readJson(STORAGE_KEYS.recipes, recipes);
  if (!Array.isArray(liveRecipes) || !liveRecipes.some(recipe => recipe.id === target.recipeId)) {
    return { ok: false, error: "Этот рецепт больше недоступен в семейной книге." };
  }
  if (target.date !== localMenuDate()) {
    return { ok: false, error: "Дата меню дня изменилась. Выберите актуальное меню в дневнике." };
  }
  const current = loadMenu();
  const item = current.find(row => row.recipeId === target.recipeId);
  if (item && JSON.stringify(publicCookActual(item.actual)) === JSON.stringify(snapshot) &&
      (target.create || (item.entryId || null) === target.expected?.entryId)) return { ok: true };
  if (target.create ? Boolean(item) : !item ||
    JSON.stringify(dailyCookExpected(item)) !== JSON.stringify(target.expected)) {
    return { ok: false, error: "Меню дня изменилось. Выберите актуальное блюдо в дневнике." };
  }
  const next = target.create
    ? [...current, { recipeId: snapshot.recipeId, servings: snapshot.servings, actual: snapshot }]
    : current.map(row => row === item ? { ...row, actual: snapshot } : row);
  menuItems = current;
  if (!saveMenuItems(next)) return { ok: false, error: "Не удалось сохранить фактический состав в меню дня." };
  if (typeof activeView !== "undefined") {
    if (activeView === "menu" && menuMode === "today") renderMenuView();
    else {
      updateMenuBadge();
      if (activeView === "recipes" && selectedId === target.recipeId) renderRecipeMenuAction(target.recipeId);
    }
  }
  return { ok: true };
}

function addMenuItems(items) {
  menuItems = loadMenu();
  const next = menuItems.map(i => ({ ...i }));
  for (const { recipeId, servings } of items) {
    const existing = next.find(i => i.recipeId === recipeId);
    if (existing) existing.servings += servings;
    else next.push({ recipeId, servings });
  }
  return saveMenuItems(next);
}

function addRecipeToMenu(recipeId, servings) {
  const recipe = recipes.find(r => r.id === recipeId);
  if (!recipe) return false;
  if (servings === undefined) servings = parseServings(recipe.servings) || 1;
  if (!Number.isFinite(servings) || servings <= 0) return false;
  if (!addMenuItems([{ recipeId, servings }])) return false;
  if (activeView === "menu") renderMenuView();
  else {
    updateMenuBadge();
    if (activeView === "recipes" && selectedId === recipeId) renderRecipeMenuAction(recipeId);
  }
  announce(`В меню добавлено блюдо «${recipe.title}». Порций добавлено ${formatPortionCount(servings)}.`);
  return true;
}

function menuPortions(count, adding = false) {
  const unit = Number.isInteger(count) ? plural(count, adding ? "порцию" : "порция", "порции", "порций") : "порции";
  return `${formatPortionCount(count)} ${unit}`;
}

// Действия из карточки добавляют текущую пересчитанную закладку.
// Без активного пересчёта по-прежнему добавляется исходная закладка.
function recipeMenuServings(recipe, factor = activeYieldFactor(recipe)) {
  const servings = parseServings(recipe.servings) || 1;
  return factor === null ? servings : servings * factor;
}

function renderRecipeMenuAction(recipeId) {
  const recipe = recipes.find(r => r.id === recipeId);
  if (!recipe) return;
  const item = menuItems.find(i => i.recipeId === recipeId);
  const button = el("addToMenuBtn");
  const more = el("addMoreToMenuBtn");
  button.classList.toggle("in-menu", Boolean(item));
  more.classList.toggle("hidden", !item);
  const factor = activeYieldFactor(recipe);
  const servings = recipeMenuServings(recipe, factor);
  button.textContent = item ? `В меню ${menuPortions(item.servings)} · Открыть`
    : factor !== null ? `В меню ${menuPortions(servings, true)}` : "В меню";
  if (item) more.textContent = `Добавить ещё ${menuPortions(servings, true)}`;
}

function openOrAddRecipeMenu() {
  const recipe = recipes.find(r => r.id === selectedId);
  if (!recipe) return;
  if (!menuItems.some(item => item.recipeId === selectedId)) {
    return addRecipeToMenu(recipe.id, recipeMenuServings(recipe));
  }
  openMenuMode("today");
  el("menuRecipeSelect").value = selectedId;
  el("menuRecipeSelect").focus({ preventScroll: true });
}

function updateMenuBadge() {
  const btn = el("appNav").querySelector('[data-view="menu"]');
  const count = menuItems.filter(i => recipes.some(r => r.id === i.recipeId)).length;
  const tab = el("tabBar").querySelector('[data-tab-view="menu"] span');
  tab.textContent = count > 0 ? `Меню ${count}` : "Меню";
  btn.textContent = "Меню";
  if (count > 0) {
    const badge = document.createElement("span");
    badge.className = "nav-badge";
    badge.textContent = count;
    btn.append(" ", badge);
  }
}

// Собирает расчёт по всему меню: строки блюд, итоги дня и список покупок.
function calcMenu(planned = menuItems) {
  const items = [];
  const day = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, fiberKnown: 0, fiberComplete: true, gl: 0, glKnown: 0, complete: true };
  const knownNutrition = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  let hasKnownNutrition = false;
  let carbsWithGi = 0;
  let giWeightedSum = 0;
  const shopping = new Map();

  planned.forEach(item => {
    const recipe = recipes.find(r => r.id === item.recipeId);
    if (!recipe) return;

    const actual = dailyMenuActual(item);
    const { rows, total } = actual ? { rows: actual.ingredients, total: actual.total } : calcRecipe(recipe);
    const base = actual?.servings || parseServings(recipe.servings) || 1;
    const factor = item.servings / base;

    const fiber = total.fiber === null || !(factor > 0) ? null : total.fiber * factor;
    const fiberKnown = total.fiberKnown === null || !(factor > 0) ? null : total.fiberKnown * factor;
    const scaled = {
      complete: total.complete,
      kcal: Number.isFinite(total.kcal) ? total.kcal * factor : 0,
      protein: Number.isFinite(total.protein) ? total.protein * factor : 0,
      fat: Number.isFinite(total.fat) ? total.fat * factor : 0,
      carbs: Number.isFinite(total.carbs) ? total.carbs * factor : 0,
      fiber: Number.isFinite(fiber) ? fiber : null,
      fiberKnown: Number.isFinite(fiberKnown) ? fiberKnown : null,
      gl: total.gl === null ? null : total.gl * factor,
      glKnown: total.glKnown === null ? null : total.glKnown * factor,
      gi: total.gi
    };
    const calculatedKnown = actual
      ? Object.keys(knownNutrition).every(key => Number.isFinite(actual.nutrition.known[key]))
      : total.hasMeasuredIngredients && recipe.nutritionReview?.status !== "needs-review";
    if (calculatedKnown) {
      scaled.knownNutrition = actual
        ? Object.fromEntries(Object.keys(knownNutrition).map(key => [key, actual.nutrition.known[key] * item.servings]))
        : { kcal: scaled.kcal, protein: scaled.protein, fat: scaled.fat, carbs: scaled.carbs };
      for (const key of Object.keys(knownNutrition)) knownNutrition[key] += scaled.knownNutrition[key];
      hasKnownNutrition = true;
    }
    if (!total.complete) day.complete = false;

    day.kcal += scaled.kcal;
    day.protein += scaled.protein;
    day.fat += scaled.fat;
    day.carbs += scaled.carbs;
    if (scaled.fiber === null) day.fiber = null;
    if (day.fiber !== null) day.fiber += scaled.fiber;
    if (scaled.fiberKnown !== null) day.fiberKnown += scaled.fiberKnown;
    if (scaled.gl === null && scaled.carbs > 0) day.gl = null;
    if (day.gl !== null && scaled.gl !== null) day.gl += scaled.gl;
    if (scaled.glKnown !== null) day.glKnown += scaled.glKnown;

    const recipeCarbsWithGi = total.carbs * total.giCoverage * factor;
    if (total.gi !== null && recipeCarbsWithGi > 0) {
      carbsWithGi += recipeCarbsWithGi;
      giWeightedSum += total.gi * recipeCarbsWithGi;
    }

    (actual?.ingredients || recipe.ingredients || []).forEach((ing, i) => {
      const key = ing.product;
      const product = findProduct(key);
      const entry = shopping.get(key) || {
        name: key,
        product,
        grams: 0,
        netGrams: 0,
        byTaste: false,
        unmeasured: []
      };
      // Покупать нужно с запасом на очистку: в рецепте чистый вес.
      const grams = rows[i].grams * factor;
      if (grams > 0) {
        entry.netGrams += grams;
        entry.grams += actual && Number.isFinite(ing.grossGrams)
          ? ing.grossGrams * factor : grossFromNet(grams, ingredientWaste(ing, product));
      } else if (ing.unit === "по вкусу") {
        entry.byTaste = true;
      } else {
        entry.unmeasured.push(ing.amount > 0 && ing.unit
          ? `${formatAmount(ing.amount * factor)} ${ing.unit}`
          : "количество не указано");
      }
      shopping.set(key, entry);
    });

    items.push({ item, recipe, scaled, actual });
    if (actual) day.hasActual = true;
  });

  day.gi = carbsWithGi > 0 ? giWeightedSum / carbsWithGi : null;
  day.giCoverage = day.carbs > 0 ? carbsWithGi / day.carbs : 0;
  if (day.carbs > 0 && carbsWithGi === 0) day.glKnown = null;
  day.fiberComplete = Number.isFinite(day.fiber);
  day.knownNutrition = hasKnownNutrition ? knownNutrition : null;
  if (!day.fiberComplete) day.fiber = null;
  if (!Number.isFinite(day.fiberKnown)) day.fiberKnown = null;

  return { items, day, shopping: [...shopping.values()] };
}

function renderMenuView() {
  updateMenuBadge();
  if (menuMode === "week") {
    weeklyUiAction(() => weeklyPlannerUi.render());
    return;
  }
  renderTodayWeeklyMenu();
  fillMenuRecipeSelect();

  const { items, day, shopping } = calcMenu();

  el("menuEmpty").classList.toggle("hidden", items.length > 0);
  el("menuBody").classList.toggle("hidden", items.length === 0);
  renderTemplates();
  if (items.length === 0) return;

  renderMenuItems(items, day);
  labelTableCells(el("menuItemsBody").closest("table"));
  renderMenuSummary(day);
  renderShoppingList(shopping);
}

function fillMenuRecipeSelect() {
  const select = el("menuRecipeSelect");
  const current = select.value;
  select.innerHTML = "";

  [...recipes]
    .sort((a, b) => a.category.localeCompare(b.category, "ru") || a.title.localeCompare(b.title, "ru"))
    .forEach(r => {
      const opt = document.createElement("option");
      opt.value = r.id;
      opt.textContent = `${r.title} · ${r.category}`;
      select.appendChild(opt);
    });

  if ([...select.options].some(o => o.value === current)) select.value = current;
  el("menuAddBtn").disabled = !select.options.length;
}

// Таблица перерисовывается при каждом открытии раздела. Восстанавливаем
// место по блюду, а не по старому DOM-узлу или номеру строки.
function restoreMenuDish(origin) {
  requestAnimationFrame(() => {
    if (activeView !== "menu") return;
    const dish = el("menuItemsBody").querySelector(`[data-menu-recipe-id="${CSS.escape(String(origin.id))}"]`);
    if (!dish?.getClientRects().length) {
      el("menuRecipeSelect").focus({ preventScroll: true });
      return;
    }
    const rect = dish.getBoundingClientRect();
    const top = isMobile() ? document.querySelector(".app-header").getBoundingClientRect().bottom : 0;
    const bottom = Math.min(window.innerHeight, ...[el("tabBar"), el("timerBar")]
      .filter(node => node?.getClientRects().length).map(node => node.getBoundingClientRect().top));
    const y = Math.max(top, Math.min(origin.top, bottom - rect.height));
    window.scrollBy(0, rect.top - y);
    dish.focus({ preventScroll: true });
  });
}

function renderMenuItems(items, day) {
  const tbody = el("menuItemsBody");
  tbody.innerHTML = "";

  items.forEach(({ item, recipe, scaled, actual }) => {
    const titleBtn = document.createElement("button");
    titleBtn.type = "button";
    titleBtn.className = "link-btn";
    titleBtn.dataset.menuRecipeId = recipe.id;
    titleBtn.textContent = recipe.title;
    titleBtn.title = "Открыть рецепт";
    titleBtn.addEventListener("click", () => {
      const origin = { id: recipe.id, top: titleBtn.getBoundingClientRect().top };
      selectedId = recipe.id;
      setView("recipes");
      openMobileDetail(origin);
      const current = dailyCookTarget(recipe.id);
      setRecipeScaleForServings(recipe.id, current?.expected.servings || item.servings, current);
    });
    const title = document.createElement("div");
    title.append(titleBtn);
    const actualNote = document.createElement("div");
    actualNote.className = "hint";
    const updateActualNote = current => {
      const saved = dailyMenuActual(current);
      actualNote.textContent = saved
        ? `По фактической готовке · приготовлено ${menuPortions(saved.servings)}`
          + (saved.servings < current.servings - 1e-8 ? `, в меню ${menuPortions(current.servings)}` : "")
        : current?.actual ? "Фактический состав требует проверки" : "";
    };
    if (item.actual) {
      updateActualNote(item);
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "link-btn";
      reset.textContent = "Вернуть расчёт по рецепту";
      reset.addEventListener("click", () => {
        if (!confirm("Вернуть расчёт по рецепту? Запись в дневнике готовки сохранится.")) return;
        const latest = menuItems = loadMenu();
        const current = latest.find(row => row.recipeId === recipe.id);
        if (!current || (current.entryId || null) !== (item.entryId || null) ||
            current.actual?.cookId !== item.actual?.cookId) return renderMenuView();
        const next = latest.map(row => {
          if (row !== current) return row;
          const restored = { ...row };
          delete restored.actual;
          return restored;
        });
        if (saveMenuItems(next)) renderMenuView();
      });
      title.append(actualNote, reset);
      if (actual) titleBtn.title = "Открыть рецепт для новой готовки";
    }

    const servingsInput = document.createElement("input");
    servingsInput.type = "number";
    servingsInput.min = "0";
    servingsInput.step = "any";
    servingsInput.inputMode = "decimal";
    servingsInput.setAttribute("aria-label", `Количество порций для «${recipe.title}»`);
    servingsInput.value = item.servings;
    servingsInput.className = "servings-input";
    servingsInput.addEventListener("change", () => {
      const value = Number(servingsInput.value);
      menuItems = loadMenu();
      const current = menuItems.find(i => i.recipeId === recipe.id);
      if (!current || (current.entryId || null) !== (item.entryId || null)) return renderMenuView();
      if (!Number.isFinite(value) || value <= 0) {
        servingsInput.value = current.servings;
        announce("Число порций должно быть больше нуля. Сохранено прежнее значение.");
        return;
      }
      const next = menuItems.map(i => i === current ? { ...i, servings: value } : i);
      if (!saveMenuItems(next)) {
        servingsInput.value = current.servings;
        return;
      }
      // change срабатывает на mousedown соседнего поля или кнопки.
      // Если заменить строку целиком, click потеряется вместе с фокусом.
      const result = calcMenu();
      const updated = result.items.find(i => i.recipe.id === recipe.id);
      const row = servingsInput.closest("tr");
      menuNutrients(updated.scaled).forEach(({ text }, i) => { row.cells[i + 2].textContent = text; });
      if (current.actual?.cookId !== item.actual?.cookId) return renderMenuView();
      updateActualNote(updated.item);
      renderMenuFoot(result.day);
      renderMenuSummary(result.day);
      renderShoppingList(result.shopping, { amountsOnly: true });
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-icon";
    removeBtn.textContent = "✕";
    removeBtn.title = "Убрать из меню";
    removeBtn.setAttribute("aria-label", `Убрать «${recipe.title}» из меню`);
    removeBtn.addEventListener("click", () => {
      menuItems = loadMenu();
      const current = menuItems.find(i => i.recipeId === recipe.id);
      if (!current || (current.entryId || null) !== (item.entryId || null)) return renderMenuView();
      const next = menuItems.filter(i => i.recipeId !== recipe.id);
      if (saveMenuItems(next)) renderMenuView();
    });

    tbody.appendChild(buildRow([
      { node: title },
      { node: servingsInput, cls: "num" },
      ...menuNutrients(scaled),
      { node: removeBtn, cls: "actions" }
    ]));
  });

  renderMenuFoot(day);
}

function menuNutrients(values) {
  const macros = values.complete ? values : values.knownNutrition;
  const cells = (macros ? [Math.round(macros.kcal), fmt(macros.protein), fmt(macros.fat), fmt(macros.carbs)] : ["—", "—", "—", "—"])
    .map(text => ({ text: !values.complete && macros ? `Учтено ${text}` : text, cls: "num" }));
  const fiber = !Number.isFinite(values.fiber) && values.fiberKnown > 0
    ? `Учтено ${fiberText(values.fiberKnown)}` : fiberText(values.fiber);
  const gl = values.gl === null && Number.isFinite(values.glKnown) ? `Учтено ${fmt(values.glKnown)}` : fmt(values.gl);
  cells.push({ text: fiber, cls: "num" }, { text: values.complete ? gl : "—", cls: "num" });
  return cells;
}

function renderMenuFoot(day) {
  el("menuItemsFoot").replaceChildren(buildRow([
    { text: day.complete ? "Итого" : "Итого (неполный состав)" },
    { text: "" },
    ...menuNutrients(day),
    { text: "" }
  ]));
}

function renderMenuSummary(day) {
  const wrap = el("menuSummary");
  wrap.innerHTML = "";
  const actualNote = () => {
    if (!day.hasActual) return;
    const note = document.createElement("p");
    note.className = "hint nutrition-note";
    note.textContent = "Для блюд с сохранённой готовкой учтён фактический состав на порцию. Количество порций берётся из меню.";
    wrap.appendChild(note);
  };
  if (!day.complete) {
    wrap.appendChild(nutritionCard(day.knownNutrition ? "Учтено за день" : "Всего за день",
      { ...day, ...day.knownNutrition }, { fiberOnly: !day.knownNutrition }));
    const note = document.createElement("p");
    note.className = "hint nutrition-note";
    note.textContent = (day.knownNutrition ? "КБЖУ учтены только по известным ингредиентам и проверенной закладке. В неполных строках показана учтённая часть. " : "КБЖУ меню не рассчитаны. ") +
      "У одного или нескольких рецептов неполный состав или требуется проверка готового блюда. ГИ меню недоступен." +
      (!day.fiberComplete ? " Пищевые волокна учтены только по блюдам и ингредиентам с доступными данными." : "");
    wrap.appendChild(note);
    actualNote();
    return;
  }
  wrap.appendChild(nutritionCard("Всего за день", day));

  const dayGi = day.gi === null ? null : Math.round(day.gi);
  const giCat = giCategory(dayGi);
  const giCard = document.createElement("div");
  giCard.className = "nutrition-card";
  giCard.innerHTML = `
    <div class="nutrition-card-title">Средний ГИ рациона</div>
    <div class="glycemic-value level-${giCat.level}"></div>
    <div class="glycemic-note"></div>
  `;
  giCard.querySelector(".glycemic-value").textContent = dayGi === null ? "—" : dayGi;
  giCard.querySelector(".glycemic-note").textContent = dayGi !== null && day.giCoverage < 1 - 1e-8
    ? `${giCat.label} · учтено ${Math.floor(day.giCoverage * 100)}% углеводов` : giCat.label;
  wrap.appendChild(giCard);

  const glCard = document.createElement("div");
  glCard.className = "nutrition-card";
  glCard.innerHTML = `
    <div class="nutrition-card-title">Гликемическая нагрузка за день</div>
    <div class="glycemic-value"></div>
    <div class="glycemic-note"></div>
  `;
  glCard.querySelector(".glycemic-value").textContent = fmt(day.gl ?? day.glKnown);
  glCard.querySelector(".glycemic-note").textContent = day.gl !== null ? "сумма по блюдам меню"
    : Number.isFinite(day.glKnown) ? `учтена часть нагрузки (${Math.floor(day.giCoverage * 100)}% углеводов)` : "недостаточно данных по ГИ";
  wrap.appendChild(glCard);

  if (!day.fiberComplete) {
    const note = document.createElement("p");
    note.className = "hint nutrition-note";
    note.textContent = "Итог пищевых волокон неполный: проверьте данные о волокнах и количествах ингредиентов в блюдах меню.";
    wrap.appendChild(note);
  }
  actualNote();
}

// Отделы магазина в порядке обхода: категории продуктов сводятся к отделам.
const STORE_DEPARTMENTS = [
  { name: "Овощи и фрукты", categories: ["Овощи и грибы", "Фрукты и ягоды"] },
  { name: "Мясо, птица, рыба", categories: ["Мясо, птица, рыба"] },
  { name: "Молочное и яйца", categories: ["Молочные и яйца"] },
  { name: "Хлеб и бакалея", categories: ["Крупы и мучное", "Бобовые", "Орехи и семена"] },
  { name: "Сладкое", categories: ["Сахар и сладости"] },
  { name: "Масла, соусы, специи", categories: ["Масла, соусы и специи"] },
  { name: "Напитки", categories: ["Напитки"] }
];
const OTHER_DEPARTMENT = "Прочее";

function departmentOf(product) {
  if (!product) return OTHER_DEPARTMENT;
  const dep = STORE_DEPARTMENTS.find(d => d.categories.includes(product.category));
  return dep ? dep.name : OTHER_DEPARTMENT;
}

function renderShoppingAmount(amount, entry) {
  const parts = entry.grams > 0 ? [formatQuantity(entry.product, entry.grams)] : [];
  amount.removeAttribute("title");
  if (entry.grams - entry.netGrams > 0.5) {
    amount.title = `С запасом на очистку. Чистого веса нужно ${formatQuantity(entry.product, entry.netGrams)}.`;
    parts[0] += " *";
  }
  parts.push(...entry.unmeasured);
  if (entry.byTaste) parts.push("по вкусу");
  amount.textContent = parts.join(" + ");
}

function renderShoppingList(shopping, { amountsOnly = false } = {}) {
  const wrap = el("shoppingList");
  const planner = loadSection("planner");
  const pantry = new Set(planner.pantry || []);
  const bought = entry => Object.hasOwn(planner.checked, entry.name) &&
    purchaseCovers(planner.checked[entry.name], entry);
  // Воду покупать не нужно — в список её не выводим.
  const toBuy = shopping.filter(e => !pantry.has(e.name) && !/^вода$/i.test(e.name));

  const unknown = toBuy.filter(e => !e.product).length;
  el("shoppingHint").textContent = !toBuy.length ? "Покупать ничего не нужно."
    : unknown > 0 ? `В базе нет ${unknown} ${plural(unknown, "продукта", "продуктов", "продуктов")}. Проверьте количества и единицы измерения.`
    : "Количества суммированы по всем блюдам меню и пересчитаны под указанное число порций.";
  if (toBuy.some(e => e.grams - e.netGrams > 0.5)) {
    el("shoppingHint").textContent += " * — вес до очистки: с запасом на отходы (картофель, морковь, рыба и т. п.).";
  }

  // При смене порций оставляем галочки и кнопки под пальцем на месте.
  if (amountsOnly) {
    const amounts = new Map([...wrap.querySelectorAll(".shopping-amount")].map(node => [node.dataset.name, node]));
    if (toBuy.length === amounts.size && toBuy.every(e => amounts.has(e.name))) {
      toBuy.forEach(e => {
        const amount = amounts.get(e.name);
        renderShoppingAmount(amount, e);
        const li = amount.closest("li");
        const checked = bought(e);
        li.querySelector("input").checked = checked;
        li.classList.toggle("bought", checked);
      });
      return;
    }
  }
  wrap.innerHTML = "";
  const groups = new Map();
  toBuy.forEach(entry => {
    const dep = departmentOf(entry.product);
    if (!groups.has(dep)) groups.set(dep, []);
    groups.get(dep).push(entry);
  });
  const order = [...STORE_DEPARTMENTS.map(d => d.name), OTHER_DEPARTMENT];

  [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).forEach(([dep, entries]) => {
    const group = document.createElement("div");
    group.className = "shopping-group";
    const heading = document.createElement("h4");
    heading.textContent = dep;
    group.appendChild(heading);

    const ul = document.createElement("ul");
    // Купленное — вниз группы, чтобы перед глазами было то, что осталось.
    entries.sort((a, b) => (bought(a) - bought(b)) || a.name.localeCompare(b.name, "ru"))
      .forEach(entry => {
        const li = document.createElement("li");
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = bought(entry);
        checkbox.addEventListener("change", () => {
          // На месте, без перерисовки: строка не уезжает из-под пальца.
          if (!setShoppingChecked(entry.name, checkbox.checked)) checkbox.checked = !checkbox.checked;
          li.classList.toggle("bought", checkbox.checked);
        });

        const name = document.createElement("span");
        name.className = "shopping-name";
        name.textContent = entry.name;

        const amount = document.createElement("span");
        amount.className = "shopping-amount";
        amount.dataset.name = entry.name;
        renderShoppingAmount(amount, entry);
        label.append(checkbox, name, amount);

        const home = document.createElement("button");
        home.type = "button";
        home.className = "btn-icon pantry-btn";
        home.textContent = "🏠";
        home.title = "Есть дома — убрать из списка";
        home.setAttribute("aria-label", `${entry.name}: есть дома, не покупать`);
        home.addEventListener("click", () => togglePantry(entry.name, true));

        li.append(label, home);
        if (checkbox.checked) li.classList.add("bought");
        ul.appendChild(li);
      });
    group.appendChild(ul);
    wrap.appendChild(group);
  });

  renderPantry(shopping, pantry);
}

function renderPantry(shopping, pantry) {
  const block = el("pantryBlock");
  const list = el("pantryList");
  list.innerHTML = "";
  const inMenu = shopping.filter(e => pantry.has(e.name)).map(e => e.name);
  const other = [...pantry].filter(n => !inMenu.includes(n));
  el("pantrySummary").textContent = `Есть дома (${pantry.size})` + (inMenu.length ? ` — в этом меню не покупать: ${inMenu.length}` : "");
  block.classList.toggle("hidden", pantry.size === 0);
  [...inMenu, ...other].forEach(name => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (inMenu.includes(name) ? " active" : "");
    chip.textContent = name + " ✕";
    chip.title = "Закончилось — вернуть в список покупок";
    chip.setAttribute("aria-label", `${name}: закончилось, вернуть в список`);
    chip.addEventListener("click", () => togglePantry(name, false));
    list.appendChild(chip);
  });
}

function setShoppingChecked(name, checked) {
  const planner = loadSection("planner");
  if (checked) {
    // После изменения порций строка остаётся в DOM, а её прежний вес уже устарел.
    const entry = calcMenu().shopping.find(item => item.name === name);
    if (!entry) return false;
    const { grams, byTaste, unmeasured } = entry;
    planner.checked = { ...planner.checked, [name]: { grams, byTaste, unmeasured } };
  } else delete planner.checked[name];
  return saveSection("planner", planner);
}

function togglePantry(name, add) {
  const planner = loadSection("planner");
  const set = new Set(planner.pantry || []);
  if (add) set.add(name);
  else set.delete(name);
  planner.pantry = [...set].sort((a, b) => a.localeCompare(b, "ru"));
  delete planner.checked[name];
  if (saveSection("planner", planner)) renderMenuView();
}

// --- Шаблоны меню ---

function renderTemplates() {
  const list = el("templateList");
  const { templates } = loadSection("planner");
  list.innerHTML = templates.length ? templates.map(t => {
    const names = t.items.map(i => (recipes.find(r => r.id === i.recipeId) || {}).title).filter(Boolean);
    return `<li class="bottle">
      <div class="bottle-main">
        <span class="bottle-title">${esc(t.name)}</span>
        <div class="bottle-facts">${esc(names.join(", ") || "рецепты удалены")}</div>
      </div>
      <div class="bottle-actions">
        <button type="button" class="btn btn-secondary btn-small" data-tpl="load" data-id="${esc(t.id)}">Заменить меню</button>
        <button type="button" class="btn btn-secondary btn-small" data-tpl="add" data-id="${esc(t.id)}">Добавить к меню</button>
        <button type="button" class="btn-icon" data-tpl="del" data-id="${esc(t.id)}" aria-label="Удалить шаблон «${esc(t.name)}»">✕</button>
      </div>
    </li>`;
  }).join("") : `<li class="hint">Шаблонов пока нет.</li>`;
}

function onTemplateAction(e) {
  const btn = e.target.closest("[data-tpl]");
  if (!btn) return;
  const planner = loadSection("planner");
  const t = planner.templates.find(x => x.id === btn.dataset.id);
  if (!t) return;
  const valid = t.items.filter(i => recipes.some(r => r.id === i.recipeId))
    .map(({ recipeId, servings }) => ({ recipeId, servings }));
  if (btn.dataset.tpl === "del") {
    if (!confirm(`Удалить шаблон «${t.name}»?`)) return;
    planner.templates = planner.templates.filter(x => x.id !== t.id);
    if (!saveSection("planner", planner)) return;
  } else if (!valid.length) {
    alert(`Все рецепты шаблона «${t.name}» удалены из книги — загружать нечего.`);
    return;
  } else if (btn.dataset.tpl === "load") {
    if (menuItems.length && !confirm(`Заменить текущее меню шаблоном «${t.name}»?`)) return;
    planner.checked = {};
    if (!saveMenuItems(valid, planner, { replace: true })) return;
    if (valid.length < t.items.length) alert(`Пропущено удалённых рецептов: ${t.items.length - valid.length}.`);
  } else {
    if (!addMenuItems(valid)) return;
  }
  renderMenuView();
}
