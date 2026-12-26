// Раздел «Рецепты»: список с поиском и фильтрами, детальный просмотр
// с расчётом БЖУ/ГИ и форма добавления-редактирования.

let activeCategory = "all";
let activeTags = new Set();
let onlyFavorites = false;
let onlyMine = false;
let searchQuery = "";
let kcalMin = null;
let kcalMax = null;

// Быстрые диапазоны калорийности порции — чтобы на телефоне не набирать числа.
const KCAL_PRESETS = [
  { label: "до 300", min: null, max: 300 },
  { label: "300–500", min: 300, max: 500 },
  { label: "500+", min: 500, max: null }
];

function initRecipesUi() {
  recipeDraft.init();
  recipePhoto.init();
  const nutritionDetails = el("nutritionDetails");
  if (nutritionDetails) nutritionDetails.open = !window.matchMedia("(max-width: 760px)").matches;
  const search = el("searchInput");
  if ("ResizeObserver" in window) {
    const header = document.querySelector(".app-header");
    new ResizeObserver(() => {
      document.body.style.setProperty("--app-header-height", header.offsetHeight + "px");
    }).observe(header);
  }
  search.addEventListener("input", () => {
    searchQuery = search.value;
    if (el("filtersBtn").getAttribute("aria-expanded") === "true") setFiltersOpen(false, false);
    renderRecipeList();
    showFirstRecipeResult();
  });
  search.addEventListener("keydown", e => {
    if (e.isComposing || !searchQuery.trim()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      search.value = "";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (e.key !== "Enter" && e.key !== "ArrowDown") return;
    e.preventDefault();
    if (el("filtersBtn").getAttribute("aria-expanded") === "true") setFiltersOpen(false, false);
    const first = el("recipeList").firstElementChild;
    if (!first) return;
    showFirstRecipeResult();
    first.focus({ preventScroll: true });
    if (e.key === "Enter") first.click();
  });
  el("searchResetFilters").addEventListener("click", () => {
    resetRecipeFilters();
    showFirstRecipeResult();
    search.focus({ preventScroll: true });
  });

  ["kcalMin", "kcalMax"].forEach(id => el(id).addEventListener("input", () => {
    kcalMin = readKcal("kcalMin");
    kcalMax = readKcal("kcalMax");
    renderFiltersAndList();
  }));

  el("addRecipeBtn").addEventListener("click", () => openRecipeModal());
  el("addIngredientBtn").addEventListener("click", () => focusRecipeField(addIngredientRow()));
  el("addStepBtn").addEventListener("click", () => focusRecipeField(addStepRow()));
  el("cancelModalBtn").addEventListener("click", () => closeModal(el("recipeModal")));
  for (const id of ["detailImage", "formImagePreview"]) {
    const image = el(id);
    image.addEventListener("error", () => {
      if (image.complete && !image.naturalWidth) image.classList.add("hidden");
    });
  }
  el("formImage").addEventListener("input", syncImagePreview);
  el("formTags").addEventListener("input", renderTagSuggest);
  COOKING_METHODS.forEach(m => el("formMethod").appendChild(new Option(m.label, m.id)));
  el("methodFromSteps").addEventListener("click", () => {
    const method = cookingMethodFromSteps(collectSteps());
    if (method) {
      el("formMethod").value = method;
      el("formMethod").dispatchEvent(new Event("input", { bubbles: true }));
      el("methodHint").textContent = "Выбран способ «" + methodLabel(method) + "».";
    } else {
      el("methodHint").textContent = "В шагах ещё не указан способ. Выберите его здесь вручную.";
    }
  });
  el("formMethod").addEventListener("change", () => { el("methodHint").textContent = ""; });
  el("printRecipeBtn").addEventListener("click", () => window.print());
  // Сохраняем вместе с вводом, пока выбран именно этот рецепт и профиль.
  // Отправку в облако отдельно откладывает sync.js.
  el("memberNote").addEventListener("input", () => {
    const saved = saveMemberNote(selectedId, el("memberNote").value);
    el("memberNoteHint").textContent = saved ? "Сохранено на устройстве." : "Не удалось сохранить заметку. Скопируйте текст перед выходом.";
  });
  el("noteWhoBtn").addEventListener("click", () => {
    openSettings("Чтобы вести свои заметки, выберите, кто вы, или добавьте своё имя.");
  });
  el("cookBtn").addEventListener("click", () => {
    const recipe = recipes.find(r => r.id === selectedId);
    if (recipe) openCookMode(recipe);
  });
  el("detailSteps").addEventListener("click", e => {
    const btn = e.target.closest("[data-step-timer]");
    if (!btn) return;
    const recipe = recipes.find(r => r.id === selectedId);
    const i = Number(btn.dataset.stepTimer);
    if (recipe && recipe.steps[i]) startTimer(`${recipe.title}, шаг ${i + 1}`, stepMinutes(recipe.steps[i]));
  });
  el("favoriteBtn").addEventListener("click", () => {
    if (selectedId && toggleFavorite(selectedId)) {
      renderFiltersAndList();
      updateFavoriteButton(selectedId);
    }
  });
  el("addToMenuBtn").addEventListener("click", openOrAddRecipeMenu);

  el("formImageFile").addEventListener("change", e => {
    loadRecipePhoto(e.target, el("formImage"));
  });

  el("editRecipeBtn").addEventListener("click", () => {
    const recipe = recipes.find(r => r.id === selectedId);
    if (recipe) openRecipeModal(recipe);
  });

  el("deleteRecipeBtn").addEventListener("click", () => {
    const recipe = recipes.find(r => r.id === selectedId);
    if (!recipe) return;
    if (typeof recipeTrash === "undefined" || typeof recipeTrash.render !== "function") return alert("Корзина недоступна. Обновите страницу.");
    const next = recipeTrash.remove(recipe);
    if (!next) return;
    recipes = next;
    menuItems = loadMenu();
    selectedId = null;
    leaveMobileDetail(true);
    render();
  });

  const form = el("recipeForm");
  form.addEventListener("submit", handleRecipeSubmit);
  // Huawei Browser при потере фокуса может успеть прокрутить окно
  // между mousedown и click. Тогда касание попадает в саму форму.
  // Держим фокус до штатного submit, не перехватывая клавишу Enter.
  form.addEventListener("mousedown", event => {
    if (event.button === 0 && document.body.classList.contains("kb-compact") &&
        event.target.closest('.modal-actions button[type="submit"]') &&
        form.contains(document.activeElement) && document.activeElement.matches("textarea, input")) {
      event.preventDefault();
    }
  });
  form.addEventListener("input", e => {
    if (e.target.closest("#formIngredients")) recipeParts.refresh();
    if (e.target.matches(".step-text")) el("partReview")?.remove();
  });
  el("sortRange").addEventListener("click", () => {
    setKcalRange(kcalMax,kcalMin);
    el("kcalMin").focus();
  });
  // В WebKit focusout может прийти между нажатием и отпусканием мыши.
  // Если добавить подсказку сразу, кнопка «Добавить продукт» уйдёт из-под пальца.
  let pressing = false;
  let pendingCheck = null;
  form.addEventListener("pointerdown", () => { pressing = true; }, true);
  const release = () => {
    if (!pressing) return;
    pressing = false;
    const check = pendingCheck;
    pendingCheck = null;
    if (check) setTimeout(check, 0);
  };
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);
  form.addEventListener("focusout", e => {
    const field = e.target;
    if (!field.matches("input, textarea, select") || form.closest(".hidden")) return;
    const check = () => {
      if (form.closest(".hidden") || !field.isConnected) return;
      field.dataset.visited = "1";
      if (field.matches(".ing-product")) normalizeProductField(field);
      validateRecipeForm(false);
    };
    if (pressing) pendingCheck = check;
    else check();
  });
  form.addEventListener("input", e => {
    if (e.target.matches(".ing-amount") && /[а-яё]/i.test(e.target.value)) e.target.dataset.visited = "1";
    if (e.target.dataset.visited || e.target.hasAttribute("aria-invalid") ||
        form.dataset.submitted || !e.target.matches("input, textarea")) validateRecipeForm(false);
  });
  form.addEventListener("change", e => {
    if (e.target.matches("select, input[type=file]")) validateRecipeForm(false);
  });

}

// --- Список ---

function getCategories() {
  return [...new Set(recipes.map(r => r.category))].sort((a, b) => a.localeCompare(b, "ru"));
}

// Все теги книги с числом рецептов, самые частые — первыми.
function getAllTags() {
  const counts = new Map();
  recipes.forEach(r => (r.tags || []).forEach(t => counts.set(t, (counts.get(t) || 0) + 1)));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"))
    .map(([tag, count]) => ({ tag, count }));
}

// Разбирает строку «быстро, На пару,,сладкое» в чистый список без повторов.
function parseTags(text) {
  const seen = new Set();
  return text.split(",")
    .map(t => t.trim().toLowerCase().replace(/^#/, ""))
    .filter(t => t && !seen.has(t) && seen.add(t));
}

// Прокрутка списка не должна менять позицию в открытом справа рецепте.
function showFirstRecipeResult() {
  window.scrollTo(0, 0);
  el("recipeList").closest(".sidebar").scrollTop = 0;
}

// Сначала само блюдо, затем совпадения по составу и тегам.
// Внутри каждой группы сохраняем порядок книги.
function getRecipeMatches(q, tagsOnly) {
  const byKcal = kcalMin !== null || kcalMax !== null;
  const favorites = favoriteIds();
  const mine = currentMemberId();
  const requiredTags = [...activeTags];
  const matches = [];
  for (const recipe of recipes) {
    if (activeCategory !== "all" && recipe.category !== activeCategory) continue;
    if (byKcal && !kcalInRange(recipe)) continue;
    if (onlyFavorites && !favorites.has(recipe.id)) continue;
    if (onlyMine && (!mine || recipe.createdBy !== mine)) continue;
    const tags = recipe.tags || [];
    if (requiredTags.some(t => !tags.includes(t))) continue;
    const title = norm(recipe.title);
    if (!tagsOnly && title.includes(q)) {
      matches.push({ recipe, rank: title === q ? 0 : title.startsWith(q) ? 1 : 2 });
      continue;
    }
    const product = !tagsOnly && recipe.ingredients?.find(i => productMatchIndex(i.product, q) >= 0);
    if (product) {
      matches.push({ recipe, rank: 3, product: product.product });
      continue;
    }
    const tag = tags.find(t => norm(t).includes(q));
    if (tag) matches.push({ recipe, rank: 4, tag });
  }
  return q ? matches.sort((a, b) => a.rank - b.rank) : matches;
}

function readKcal(id) {
  const v = el(id).value.trim();
  return v === "" || isNaN(Number(v)) ? null : Number(v);
}

// Сравниваем с тем же округлённым числом, что видно в списке.
// Рецепт без числа порций калорийности на порцию не имеет — при включённом
// фильтре он не показывается.
function kcalInRange(recipe) {
  const total = calcRecipe(recipe).total;
  if (!total.complete) return false;
  const perServing = total.perServing;
  if (!perServing) return false;
  const kcal = Math.round(perServing.kcal);
  if (kcalMin !== null && kcal < kcalMin) return false;
  if (kcalMax !== null && kcal > kcalMax) return false;
  return true;
}

function setKcalRange(min, max) {
  kcalMin = min;
  kcalMax = max;
  el("kcalMin").value = min ?? "";
  el("kcalMax").value = max ?? "";
  renderFiltersAndList();
}

function renderKcalPresets() {
  const wrap = el("kcalPresets");
  wrap.innerHTML = "";
  KCAL_PRESETS.forEach(p => {
    const active = kcalMin === p.min && kcalMax === p.max;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip chip-tag" + (active ? " active" : "");
    chip.textContent = p.label;
    chip.addEventListener("click", () => active ? setKcalRange(null, null) : setKcalRange(p.min, p.max));
    wrap.appendChild(chip);
  });
  if (kcalMin !== null || kcalMax !== null) {
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "chip chip-reset";
    reset.textContent = "Любая";
    reset.addEventListener("click", () => setKcalRange(null, null));
    wrap.appendChild(reset);
  }
}

function toggleTagFilter(tag) {
  if (activeTags.has(tag)) activeTags.delete(tag);
  else activeTags.add(tag);
  renderFiltersAndList();
}

function renderTagFilters() {
  const wrap = el("tagFilters");
  wrap.innerHTML = "";
  const all = getAllTags();
  // Тег, который сняли со всех рецептов, не должен оставаться в фильтре.
  activeTags.forEach(t => { if (!all.some(x => x.tag === t)) activeTags.delete(t); });
  wrap.classList.toggle("hidden", all.length === 0);

  all.forEach(({ tag, count }) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip chip-tag" + (activeTags.has(tag) ? " active" : "");
    chip.textContent = "#" + tag;
    chip.title = `${recipeWord(count)} с тегом «${tag}»`;
    chip.addEventListener("click", () => toggleTagFilter(tag));
    wrap.appendChild(chip);
  });

  if (activeTags.size > 0) {
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "chip chip-reset";
    reset.textContent = "Сбросить теги";
    reset.addEventListener("click", () => {
      activeTags.clear();
      renderFiltersAndList();
    });
    wrap.appendChild(reset);
  }
}

function renderCategoryFilters() {
  const wrap = el("categoryFilters");
  wrap.innerHTML = "";

  // «★ Избранное» — личный список текущего члена семьи.
  const me = currentMember();
  if (!me) {
    onlyFavorites = false;
    onlyMine = false;
  }
  const fav = document.createElement("button");
  fav.type = "button";
  fav.className = "chip chip-fav" + (onlyFavorites ? " active" : "");
  fav.textContent = me ? `★ Избранное (${favoriteIds().size})` : "★ Избранное";
  fav.title = me ? `Избранное: ${me.name}` : "Выберите в настройках, кто вы, чтобы вести своё избранное";
  fav.addEventListener("click", () => {
    if (!currentMember()) {
      openSettings("Чтобы вести избранное, выберите, кто вы, или добавьте своё имя.");
      return;
    }
    onlyFavorites = !onlyFavorites;
    renderFiltersAndList();
  });
  wrap.appendChild(fav);
  wrap.appendChild(mineChip(onlyMine, value => {
    onlyMine = value;
    renderFiltersAndList();
  }));
  const categories = getCategories();
  if (!categories.includes(activeCategory)) activeCategory = "all";
  ["all", ...categories].forEach(cat => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (activeCategory === cat ? " active" : "");
    chip.textContent = cat === "all" ? "Все" : cat;
    chip.addEventListener("click", () => {
      activeCategory = cat;
      renderFiltersAndList();
    });
    wrap.appendChild(chip);
  });
}

function renderRecipeList() {
  const listEl = el("recipeList");
  listEl.innerHTML = "";

  const query = norm(searchQuery.trim());
  const q = query.replace(/^#/, "");
  const tagsOnly = query.startsWith("#");
  let filtered = getRecipeMatches(q, tagsOnly);
  if (typeof recipeHome !== "undefined" && typeof recipeHome.render === "function") filtered = recipeHome.render(filtered, query);
  const favorites = favoriteIds();
  const authors = new Map(loadProfiles().members.map(m => [m.id, m.name]));
  listEl.closest(".sidebar").classList.toggle("has-query", !!query);
  const status = el("recipeSearchStatus");
  const count = filtered.length;
  const reversed = kcalMin !== null && kcalMax !== null && kcalMin > kcalMax;
  el("rangeHelp").hidden = !reversed;
  el("rangeHelp").firstElementChild.textContent = reversed ? "Нижняя граница выше верхней." : "";
  el("recipeListEmpty").textContent = reversed ? "Проверьте границы в фильтре калорий." : "Ничего не найдено.";
  if (status.textContent !== (query ? recipeWord(count) : "")) {
    status.replaceChildren();
    if (query) {
      const word = document.createElement("span");
      word.textContent = " " + plural(count, "рецепт", "рецепта", "рецептов");
      status.append(String(count), word);
    }
  }
  el("searchResetFilters").classList.toggle("hidden", !query || !el("activeFilters").childElementCount);
  el("recipeListEmpty").classList.toggle("hidden", filtered.length > 0);

  filtered.forEach(({ recipe, product, tag }) => {
    const { total } = calcRecipe(recipe);
    const perServing = total.complete ? total.perServing : null;

    const li = document.createElement("li");
    li.className = "recipe-item" + (recipe.id === selectedId ? " selected" : "");
    if (recipe.id === selectedId) li.setAttribute("aria-current", "true");

    const title = document.createElement("div");
    title.className = "recipe-item-title";
    highlightMatch(title, recipe.title, tagsOnly ? "" : q);

    const meta = document.createElement("div");
    meta.className = "recipe-item-category";
    meta.textContent = perServing
      ? `${recipe.category} · ${Math.round(perServing.kcal)} ккал/порция`
      : recipe.category + (total.complete ? "" : " · расчёт неполный");

    const author = authors.get(recipe.createdBy);
    if (author) meta.textContent += ` · ${author}`;

    if (favorites.has(recipe.id)) {
      const star = document.createElement("span");
      star.className = "fav-mark";
      star.textContent = "★";
      star.setAttribute("aria-label", "в избранном");
      title.prepend(star, " ");
    }

    li.appendChild(title);
    if (product || tag) {
      const match = document.createElement("div");
      match.className = "recipe-item-match";
      if (product) {
        match.append("В составе — ");
        highlightMatch(match, product, q, productMatchIndex(product, q));
      } else {
        match.append("#");
        highlightMatch(match, tag, q);
      }
      li.appendChild(match);
    }
    li.appendChild(meta);
    // Пункт открывается и с клавиатуры (Enter / пробел).
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.dataset.recipeId = recipe.id;
    const open = () => {
      clearCookMenuTarget();
      selectedId = recipe.id;
      const previous = listEl.querySelector(".selected");
      previous?.classList.remove("selected");
      previous?.removeAttribute("aria-current");
      li.classList.add("selected");
      li.setAttribute("aria-current", "true");
      renderDetail();
      document.querySelector(".content").scrollTop = 0;
      openMobileDetail();
    };
    li.addEventListener("click", open);
    li.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
    if (typeof recipeHome !== "undefined" && typeof recipeHome.decorate === "function") recipeHome.decorate(li, recipe);
    listEl.appendChild(li);
  });
}

// --- Детальный просмотр ---

function renderNutrition(total, recipe = null) {
  const summaryEl = el("nutritionSummary");
  summaryEl.innerHTML = "";
  const reviewRequired = recipe?.nutritionReview?.status === "needs-review";
  const showPartial = !total.complete && !reviewRequired && total.hasMeasuredIngredients;
  const showDrinkInput = !total.complete && reviewRequired && recipe?.category === "Напитки" && total.hasMeasuredIngredients;
  const columns = [
    { key: "perServing", label: total.servings > 0 ? `На порцию (${total.servings} шт.)` : "На порцию", partialLabel: "Учтено на порцию" },
    { key: "per100g", label: recipe?.nutritionBasis === "raw-mix" ? "На 100 г сырой заготовки" : "На 100 г готового блюда", partialLabel: "Учтено на 100 г" },
    { key: "total", label: `Всё блюдо (${total.yieldMeasured ? "" : "≈ "}${Math.round(total.yieldGrams)} г)`, partialLabel: "Учтено во всём блюде" }
  ];
  columns.forEach(col => {
    const data = col.key === "total" ? total : total[col.key];
    if (!data) return;
    const showPartialMacros = showPartial && (col.key !== "per100g" || total.yieldMeasured);
    if (!total.complete && !showPartialMacros && !Number.isFinite(data.fiber) && !(data.fiberKnown > 0)) return;
    summaryEl.appendChild(nutritionCard(showPartialMacros ? col.partialLabel : col.label,
      data, { fiberOnly: !total.complete && !showPartialMacros }));
  });
  if (showDrinkInput) {
    const partialInput = total.missing.length > 0;
    if (total.servings > 0) {
      const inputPortion = Object.fromEntries(["kcal", "protein", "fat", "carbs", "fiber", "fiberKnown"].map(key =>
        [key, Number.isFinite(total.raw[key]) ? total.raw[key] / total.servings : null]));
      summaryEl.appendChild(nutritionCard(partialInput ? "Учтено в закладке на порцию" : "Закладка на порцию", inputPortion));
    }
    summaryEl.appendChild(nutritionCard(partialInput ? "Учтено в исходной закладке" : "Вся исходная закладка", total.raw));
  }

  if (!total.complete) {
    const note = document.createElement("p");
    note.className = "hint nutrition-note";
    note.setAttribute("role", "status");
    const missing = [...new Set(total.missing.map(ingredient => ingredient.product))];
    note.textContent = total.referenceInvalid
      ? "Состав, пропорции или способ приготовления курицы изменились. Для справочного расчёта готового компонента сохраняйте исходные пропорции."
      : reviewRequired
      ? (showDrinkInput ? "Показан состав исходных продуктов. " : "Расчёт готового блюда требует проверки. ") +
        (recipe.nutritionReview.notes || []).join(" ") + (missing.length ? ` Уточните продукт или количество: ${missing.join(", ")}.` : "")
      : (showPartial ? "Показана пищевая ценность только учтённых ингредиентов. " : "Расчёт КБЖУ недоступен. ") +
        (missing.length ? `Уточните продукт или количество: ${missing.join(", ")}. ` : "") +
        (showPartial && !total.yieldMeasured ? "Для расчёта на 100 г нужен полный состав или взвешенный выход." : "");
    summaryEl.appendChild(note);
    renderProductMatchesNote(summaryEl, recipe);
    renderFiberNote(summaryEl, total);
    el("giValue").textContent = "—";
    el("glValue").textContent = "—";
    el("giNote").textContent = "недостаточно данных";
    el("glNote").textContent = "недостаточно данных";
    return;
  }

  const note = document.createElement("p");
  note.className = "hint nutrition-note";
  const yieldText = total.yieldMeasured
    ? `Выход ${Math.round(total.yieldGrams)} г — по вашему взвешиванию.`
    : `Выход ≈ ${Math.round(total.yieldGrams)} г — оценка по способу приготовления; взвесьте готовое блюдо и укажите вес в рецепте, чтобы «на 100 г» было точным.`;
  note.textContent = total.preparedComponent
    ? `Жареная курица (≈ ${Math.round(total.preparedComponent.grams)} г) рассчитана по справочному составу USDA готового блюда с панировкой и маслом, вафли — по ингредиентам и выпечке. ${yieldText}`
    : total.allIngredientsIncluded
      ? `Пищевая ценность рассчитана по всей закладке: употребляются и жидкость, и твёрдые ингредиенты. ${yieldText}`
      : recipe?.nutritionBasis === "raw-mix"
    ? "КБЖУ показаны для сырой заготовки до варки. После приготовления изменится масса; точные значения на 100 г готового продукта можно получить, взвесив готовую партию."
    : total.method === "raw"
      ? `Без тепловой обработки. ${total.yieldMeasured ? yieldText : ""}`.trim()
    : `${methodLabel(total.method)}: учтены потери при тепловой обработке — ${Math.round(total.raw.kcal - total.kcal)} ккал на всё блюдо. ${yieldText}`;
  if (!total.servings) note.textContent += " Укажите число порций при редактировании рецепта, чтобы рассчитать пищевую ценность одной порции.";
  summaryEl.appendChild(note);
  renderProductMatchesNote(summaryEl, recipe);
  renderFiberNote(summaryEl, total);
  const giMethodNote = document.createElement("p");
  giMethodNote.className = "hint nutrition-note";
  giMethodNote.textContent = "ГИ и ГН — расчёт по справочным измерениям отдельных продуктов; фактический ГИ зависит от сорта и приготовления.";
  summaryEl.appendChild(giMethodNote);
  const variants = [...new Set((recipe?.ingredients || []).map(i => findProduct(i.product)).filter(p => p?.nutritionVariant).map(p => `${p.name} — ${p.nutritionVariant.toLowerCase()}`))];
  if (variants.length) {
    const variantNote = document.createElement("p");
    variantNote.className = "hint nutrition-note";
    variantNote.textContent = `Для расчёта использованы следующие виды продуктов: ${variants.join("; ")}.`;
    summaryEl.appendChild(variantNote);
  }

  // Категорию считаем по тому же числу, которое видит пользователь: иначе
  // на границе шкалы получается «10 — средняя» из-за скрытых десятых.
  const gi = total.gi === null ? null : Math.round(total.gi);
  const giCat = giCategory(gi);
  const giValueEl = el("giValue");
  giValueEl.textContent = gi === null ? "—" : gi;
  giValueEl.className = "glycemic-value level-" + giCat.level;

  const giNoteEl = el("giNote");
  if (gi === null) {
    giNoteEl.textContent = "нет продуктов с известным ГИ";
  } else {
    const coverage = Math.floor(total.giCoverage * 100);
    giNoteEl.textContent = total.giCoverage >= 1 - 1e-8
      ? giCat.label
      : `${giCat.label} · рассчитан по ${coverage}% углеводов`;
  }

  const rawGl = total.perServing ? total.perServing.gl : null;
  const glPerServing = rawGl === null ? null : Math.round(rawGl * 10) / 10;
  const glCat = glCategory(glPerServing);
  const glValueEl = el("glValue");
  const knownGl = total.perServing?.glKnown;
  glValueEl.textContent = glPerServing === null ? fmt(knownGl) : fmt(glPerServing);
  glValueEl.className = "glycemic-value level-" + glCat.level;
  el("glNote").textContent = glPerServing === null
    ? (total.servings > 0 ? (Number.isFinite(knownGl) ? `учтена часть нагрузки (${Math.floor(total.giCoverage * 100)}% углеводов)` : "нет данных по ГИ") : "укажите число порций")
    : glCat.label;
}

function renderProductMatchesNote(container, recipe) {
  const matches = [...new Set((recipe?.ingredients || []).map(ingredient => {
    const product = findProduct(ingredient.product);
    return product && product.name !== ingredient.product ? `${ingredient.product} — ${product.name}` : null;
  }).filter(Boolean))];
  if (!matches.length) return;
  const note = document.createElement("p");
  note.className = "hint nutrition-note";
  note.textContent = `Для расчёта сопоставлены названия продуктов: ${matches.join("; ")}.`;
  container.appendChild(note);
}

function fiberText(value) {
  if (!Number.isFinite(value)) return "—";
  return value > 0 && value < 0.1 ? "<0.1" : fmt(value);
}

function renderFiberNote(container, total) {
  const note = document.createElement("p");
  note.className = "hint nutrition-note";
  if (total.preparedComponent && total.fiberComplete) {
    note.textContent = "Пищевые волокна курицы в панировке взяты из справочника USDA для готового продукта, вафель — по их ингредиентам.";
  } else if (Number.isFinite(total.fiberReference?.perServing)) {
    note.textContent = `Пищевые волокна — ${fiberText(total.fiberReference.perServing)} г на исходную порцию по данным источника. ` +
      (total.complete || total.yieldMeasured
        ? "Значение на 100 г рассчитано по выходу блюда."
        : "Для значения на 100 г укажите взвешенный выход готового блюда.");
  } else if (total.fiberReference) {
    note.textContent = `Пищевые волокна — ${fiberText(total.fiberReference.per100g)} г на 100 г по опубликованным данным исходного рецепта. Порция и весь объём рассчитаны по выходу блюда.`;
  } else if (Number.isFinite(total.fiber)) {
    note.textContent = "Пищевые волокна — оценка по ингредиентам без отдельной поправки на тепловую обработку." +
      (total.complete || total.yieldMeasured ? "" : " Для расчёта на 100 г укажите взвешенный выход готового блюда.");
  } else {
    const missing = [...new Set(total.fiberMissing || [])];
    note.textContent = missing.length
      ? `${total.fiberKnown > 0 ? "Пищевые волокна учтены частично." : "Пищевые волокна не рассчитаны."} Проверьте данные или количество: ${missing.join(", ")}.`
      : "Пищевые волокна не рассчитаны: недостаточно данных о составе готового блюда.";
  }
  container.appendChild(note);
}

// Карточка пищевой ценности используется и в рецепте, и в итогах меню.
function nutritionCard(label, data, { fiberOnly = false } = {}) {
  const card = document.createElement("div");
  card.className = "nutrition-card";
  card.innerHTML = `
    <div class="nutrition-card-title"></div>
    <div class="nutrition-kcal"></div>
    <div class="macro-row">
      <span class="macro macro-p">Б <b></b></span>
      <span class="macro macro-f">Ж <b></b></span>
      <span class="macro macro-c">У <b></b></span>
    </div>
    <div class="nutrition-fiber"><span>Пищевые волокна</span><b></b></div>
  `;
  card.querySelector(".nutrition-card-title").textContent = label;
  card.querySelector(".nutrition-fiber b").textContent = Number.isFinite(data.fiber) ? `${fiberText(data.fiber)} г`
    : Number.isFinite(data.fiberKnown) && data.fiberKnown > 0 ? `Учтено ${fiberText(data.fiberKnown)} г` : "—";
  if (fiberOnly) {
    card.querySelector(".nutrition-kcal").remove();
    card.querySelector(".macro-row").remove();
    return card;
  }
  card.querySelector(".nutrition-kcal").textContent = `${Math.round(data.kcal)} ккал`;
  const macros = card.querySelectorAll(".macro b");
  macros[0].textContent = `${fmt(data.protein)} г`;
  macros[1].textContent = `${fmt(data.fat)} г`;
  macros[2].textContent = `${fmt(data.carbs)} г`;
  return card;
}

function renderIngredientsTable(recipe, rows, total) {
  const tbody = el("detailIngredients");
  const tfoot = el("detailIngredientsFoot");
  tbody.innerHTML = "";
  tfoot.innerHTML = "";

  recipe.ingredients.forEach((ing, i) => {
    const r = rows[i];
    const nutritionKnown = !total.missing.includes(ing);
    const tr = buildRow([
      { text: ing.product },
      { text: ing.sourceAmount || (ing.unit === "по вкусу" ? "" : ing.amount == null ? "не указано" : formatAmount(Number(ing.amount) || 0)), cls: "num" },
      { text: ing.unit },
      { text: r.grams ? Math.round(r.grams) : "—", cls: "num" },
      { text: nutritionKnown ? Math.round(r.kcal) : "—", cls: "num" },
      { text: nutritionKnown ? fmt(r.protein) : "—", cls: "num" },
      { text: nutritionKnown ? fmt(r.fat) : "—", cls: "num" },
      { text: nutritionKnown ? fmt(r.carbs) : "—", cls: "num" },
      { text: fiberText(r.fiber), cls: "num" },
      { text: r.gi ?? "—", cls: "num" }
    ]);
    if (!nutritionKnown) {
      tr.className = "row-unknown";
      tr.title = !r.known ? "Продукта нет в базе. Добавьте его в разделе «Продукты»." : "Для расчёта требуется количество в известной единице измерения.";
    }
    tbody.appendChild(tr);
  });

  if (!total.complete) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 10;
    td.textContent = "Неполный состав: значения в строках относятся только к известным ингредиентам. Итог КБЖУ не рассчитан.";
    tr.appendChild(td);
    tfoot.appendChild(tr);
    return;
  }

  const raw = total.raw;
  const cooked = total.method !== "raw";
  tfoot.appendChild(buildRow([
    { text: total.preparedComponent ? "Итого, исходная закладка" : recipe?.nutritionBasis === "raw-mix" ? "Итого, сырая заготовка" : cooked ? "Итого, сырые продукты" : "Итого" },
    { text: "" },
    { text: "" },
    { text: Math.round(raw.grams), cls: "num" },
    { text: Math.round(raw.kcal), cls: "num" },
    { text: fmt(raw.protein), cls: "num" },
    { text: fmt(raw.fat), cls: "num" },
    { text: fmt(raw.carbs), cls: "num" },
    { text: fiberText(raw.fiber), cls: "num" },
    { text: cooked ? "" : (total.gi === null ? "—" : Math.round(total.gi)), cls: "num" }
  ]));
  if (cooked) {
    tfoot.appendChild(buildRow([
      { text: total.preparedComponent ? "Готовая курица по USDA и вафли" : `После обработки (${methodLabel(total.method).toLowerCase()})` },
      { text: "" },
      { text: "" },
      { text: (total.yieldMeasured ? "" : "≈ ") + Math.round(total.yieldGrams), cls: "num" },
      { text: Math.round(total.kcal), cls: "num" },
      { text: fmt(total.protein), cls: "num" },
      { text: fmt(total.fat), cls: "num" },
      { text: fmt(total.carbs), cls: "num" },
      { text: fiberText(total.fiber), cls: "num" },
      { text: total.gi === null ? "—" : Math.round(total.gi), cls: "num" }
    ]));
  }
}

function renderSteps(recipe) {
  const stepsEl = el("detailSteps");
  stepsEl.innerHTML = "";
  const steps = recipe.steps || [];

  const summary = el("detailStepsSummary");
  const t = stepsTimeline(steps);
  summary.textContent = t.total > 0
    ? `Всего ≈ ${t.total} мин` + (t.heat ? `, из них термообработка — ${t.heat} мин` : "") +
      (t.known < steps.length ? " (у части шагов время не указано)" : "") + "."
    : "";
  summary.classList.toggle("hidden", !t.total);

  const anyMeta = steps.some(st => st.kind || stepMinutes(st));
  stepsEl.classList.toggle("steps-with-icons", anyMeta);
  const mentions = steps.map(s => stepIngredientIndices(s,recipe.ingredients));
  const usage = new Map();
  for (const list of mentions) {
    for (const k of list) usage.set(k,(usage.get(k)||0)+1);
  }

  steps.forEach((step, i) => {
    const li = document.createElement("li");
    li.className = "step-item" + (step.parallel ? " step-parallel" : "");

    // Слева — иконка действия и время (если у шагов есть суть).
    if (anyMeta) {
      const side = document.createElement("div");
      side.className = "step-side";
      const icon = stepIcon(step);
      if (icon) {
        const ic = document.createElement("span");
        ic.className = "step-icon";
        ic.textContent = icon;
        ic.setAttribute("aria-hidden", "true");
        side.appendChild(ic);
      }
      const mins = stepMinutes(step);
      if (mins) {
        const time = document.createElement("button");
        time.type = "button";
        time.className = "step-time";
        time.dataset.stepTimer = i;
        time.textContent = `⏱ ${mins} мин`;
        time.title = "Запустить таймер";
        time.setAttribute("aria-label", `Запустить таймер на ${mins} ${plural(mins, "минуту", "минуты", "минут")}`);
        side.appendChild(time);
      }
      li.appendChild(side);
    }

    const body = document.createElement("div");
    body.className = "step-body";
    li.appendChild(body);

    if (step.kind || step.parallel) {
      const tags = document.createElement("div");
      tags.className = "step-tags";
      if (step.kind) {
        const kind = document.createElement("span");
        kind.className = "step-kind step-kind-" + step.kind;
        kind.textContent = labelOf(STEP_KINDS, step.kind);
        tags.appendChild(kind);
      }
      if (step.parallel && i > 0) {
        const par = document.createElement("span");
        par.className = "step-par";
        par.textContent = `одновременно с шагом ${i}`;
        tags.appendChild(par);
      }
      body.appendChild(tags);
    }

    const text = document.createElement("div");
    text.textContent = step.text;
    body.appendChild(text);

    const line = stepMetaLine(step);
    if (line) {
      const meta = document.createElement("div");
      meta.className = "step-meta-line";
      meta.textContent = line;
      body.appendChild(meta);
    }

    // Количество упомянутых в шаге ингредиентов — чтобы не листать к списку.
    const mentioned = mentions[i];
    if (mentioned.length) {
      const repeated = mentioned.filter(k => usage.get(k)>1 && !portionAt(recipe.ingredients[k],step)
        && recipe.ingredients[k].unit!=="по вкусу" && Number(recipe.ingredients[k].amount)>0);
      const needs = document.createElement("div");
      needs.className = "step-needs";
      needs.textContent = "Нужно: " + mentioned.map(k => {
        const ing = ingredientAt(recipe.ingredients[k], step);
        return `${ing.product} — ${ingredientLabel(ing)}` + (repeated.includes(k) ? " на весь рецепт" : "");
      }).join("; ");
      body.appendChild(needs);
      if (repeated.length) {
        const edit = document.createElement("button");
        edit.className = "link-btn step-allocate";
        edit.type = "button";
        edit.textContent = "Уточнить количество на этом шаге";
        edit.setAttribute("aria-label","Уточнить количество на шаге "+(i+1));
        edit.onclick = () => {
          openRecipeModal(recipe);
          const row = el("formSteps").children[i];
          const panel = row.querySelector(".step-portions");
          panel.open = true;
          // После начального фокуса модального окна показываем нужный продукт.
          queueMicrotask(()=>setTimeout(()=>{
            if (!panel.isConnected || !panel.open || el("recipeModal").classList.contains("hidden")) return;
            recipeParts.refresh();
            const line = panel.querySelectorAll(".portion-line")[repeated[0]];
            focusRecipeField(line?.querySelector("[data-part=part]") || panel.querySelector("summary"));
          },0));
        };
        body.append(edit);
      }
    }

    if (step.image) {
      const img = document.createElement("img");
      img.className = "step-image";
      img.src = step.image;
      img.alt = "";
      img.loading = "lazy";
      body.appendChild(img);
    }
    stepsEl.appendChild(li);
  });
}

// Превращает ссылку YouTube в embed-URL. Для остальных ссылок возвращает null,
// такие видео отдаём тегу <video>.
// Видео хранится на видеохостинге, в рецепте — только ссылка. Понимаем
// обычные ссылки «поделиться» и вставленный целиком код встраивания (iframe).
function extractVideoUrl(text) {
  const raw = String(text || "").trim();
  const iframe = raw.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
  const url = iframe ? iframe[1] : raw;
  return url.startsWith("//") ? "https:" + url : url;
}

// Возвращает адрес для встраивания или null, если хостинг не распознан.
function videoEmbedUrl(text) {
  let u;
  try {
    u = new URL(extractVideoUrl(text));
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|m\.)/, "");

  // YouTube
  if (host === "youtu.be") return `https://www.youtube.com/embed/${u.pathname.slice(1)}`;
  if (host === "youtube.com") {
    if (u.pathname === "/watch" && u.searchParams.get("v")) {
      return `https://www.youtube.com/embed/${u.searchParams.get("v")}`;
    }
    const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]+)/);
    if (m) return `https://www.youtube.com/embed/${m[2]}`;
  }

  // Rutube: у приватных видео ключ доступа в параметре p — его сохраняем.
  if (host === "rutube.ru") {
    const m = u.pathname.match(/\/(?:video(?:\/private)?|shorts|play\/embed)\/([0-9a-f]{32})/i);
    if (m) {
      const key = u.searchParams.get("p");
      return `https://rutube.ru/play/embed/${m[1]}/` + (key ? `?p=${encodeURIComponent(key)}` : "");
    }
  }

  // VK Видео: у закрытых видео нужен hash — он есть в коде встраивания
  // («Поделиться» → «Экспортировать»); открытые играют и без него.
  if (host === "vk.com" || host === "vkvideo.ru" || host === "vk.ru") {
    if (u.pathname === "/video_ext.php") return `https://vk.com/video_ext.php?${u.searchParams.toString()}`;
    const ref = (u.pathname + " " + (u.searchParams.get("z") || "")).match(/video(-?\d+)_(\d+)/);
    if (ref) return `https://vk.com/video_ext.php?oid=${ref[1]}&id=${ref[2]}&hd=2`;
  }
  return null;
}

function isDirectVideoFile(url) {
  return /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i.test(url);
}

// Строит блок видео: плеер YouTube / Rutube / VK, <video> для файла или
// кнопку-ссылку для остальных хостингов. Книга синхронизируется между
// устройствами, поэтому чужая ссылка вида javascript:… не должна исполниться —
// пропускаем только http(s). Возвращает элемент .video-wrap или null.
function buildVideoBlock(rawUrl, title) {
  if (!rawUrl) return null;
  const url = extractVideoUrl(rawUrl);
  let safe = false;
  try { safe = ["http:", "https:"].includes(new URL(url).protocol); } catch {}
  if (!safe) return null;

  const wrap = document.createElement("div");
  wrap.className = "video-wrap";
  const embed = videoEmbedUrl(url);
  if (embed) {
    const iframe = document.createElement("iframe");
    iframe.src = embed;
    iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write";
    iframe.allowFullscreen = true;
    iframe.loading = "lazy";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.title = "Видео: " + title;
    wrap.appendChild(iframe);
  } else if (isDirectVideoFile(url)) {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.preload = "metadata";
    wrap.appendChild(video);
  } else {
    // Неизвестный хостинг (Яндекс Диск, облако и т. п.) — встроить нельзя,
    // показываем ссылку, а не пустой чёрный плеер.
    wrap.classList.add("video-link-only");
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.className = "btn btn-secondary";
    a.textContent = "Открыть видео ↗";
    wrap.appendChild(a);
  }
  return wrap;
}

function renderVideo(recipe) {
  const section = el("videoSection");
  const slot = el("videoWrap");
  const block = buildVideoBlock(recipe.video, recipe.title);
  section.classList.toggle("hidden", !block);
  slot.innerHTML = "";
  slot.className = "";
  if (block) slot.appendChild(block);
}

function updateFavoriteButton(id) {
  const fav = isFavorite(id);
  el("favoriteBtn").innerHTML = fav ? '<span aria-hidden="true">★</span><span class="btn-label"> В избранном</span>' : '<span aria-hidden="true">☆</span><span class="btn-label"> В избранное</span>';
  el("favoriteBtn").setAttribute("aria-label", fav ? "Убрать из избранного" : "Добавить в избранное");
  el("favoriteBtn").setAttribute("aria-pressed", String(fav));
  el("favoriteBtn").classList.toggle("is-fav", fav);
}

function renderDetail() {
  const recipe = recipes.find(r => r.id === selectedId);
  try {
    if (recipe) sessionStorage.setItem("recipes.selected", selectedId);
    else sessionStorage.removeItem("recipes.selected");
  } catch {}

  if (!recipe) {
    leaveMobileDetail();
    el("emptyState").classList.remove("hidden");
    el("recipeDetail").classList.add("hidden");
    el("videoWrap").replaceChildren();
    return;
  }

  el("emptyState").classList.add("hidden");
  el("recipeDetail").classList.remove("hidden");

  el("detailTitle").textContent = recipe.title;
  el("backTitle").textContent = recipe.title;
  const cs = cookState(recipe.id);
  const started = cs.session || cs.steps.length || cs.ings.length;
  el("cookBtn").textContent = cs.finished ? "🍳 Готовить снова"
    : cs.session?.reviewAt ? "Сохранить результат"
    : started ? (recipe.steps?.length ? `🍳 Продолжить (шаг ${Math.min(cs.step + 1, recipe.steps.length)})` : "🍳 Продолжить") : "🍳 Готовить";
  renderCookHistory(recipe);
  updateFavoriteButton(recipe.id);
  renderRecipeMenuAction(recipe.id);
  el("detailCategory").textContent = recipe.category;

  const timeEl = el("detailTime");
  timeEl.textContent = recipe.time || "";
  timeEl.classList.toggle("hidden", !recipe.time);

  renderDetailTags(recipe);
  renderRecipeSource(recipe.sourceNote);
  const notice = el("recipeNotice");
  notice.textContent = recipe.notes || "";
  notice.classList.toggle("hidden", !recipe.notes);
  const variantButton = el("recipeCalculationVariant");
  const variantId = Object.hasOwn(MEASURED_RECIPE_VARIANTS, recipe.id) ? MEASURED_RECIPE_VARIANTS[recipe.id] : null;
  const relatedId = variantId || Object.keys(MEASURED_RECIPE_VARIANTS).find(id => MEASURED_RECIPE_VARIANTS[id] === recipe.id);
  const related = recipes.find(item => item.id === relatedId);
  el("nutritionDetails").querySelector("summary h3").textContent = relatedId && !variantId
    ? "Пищевая ценность варианта" : "Пищевая ценность исходного рецепта";
  variantButton.classList.toggle("hidden", !related);
  variantButton.textContent = related ? (variantId ? "Открыть вариант с измеряемыми ингредиентами" : "Открыть исходный рецепт") : "";
  variantButton.onclick = related ? () => {
    clearCookMenuTarget();
    setRecipeMenuOrigin(null);
    selectedId = related.id;
    renderRecipeList();
    renderDetail();
    document.querySelector(".content").scrollTop = 0;
    openMobileDetail();
    if (history.state?.recipeDetail) history.replaceState({ recipeDetail: selectedId }, "");
    el("detailTitle").tabIndex = -1;
    el("detailTitle").focus({ preventScroll: true });
  } : null;
  el("detailMethod").textContent = methodLabel(recipe.method || "raw");
  const author = authorName(recipe.createdBy);
  el("detailAuthor").textContent = author ? "добавил(а): " + author : "";
  el("detailAuthor").classList.toggle("hidden", !author);

  const servingsEl = el("detailServings");
  servingsEl.textContent = recipe.servings || "";
  servingsEl.classList.toggle("hidden", !recipe.servings);

  const imgEl = el("detailImage");
  if (recipe.image) {
    imgEl.src = recipe.image;
    imgEl.alt = `Фото: ${recipe.title}`;
    imgEl.classList.remove("hidden");
  } else {
    imgEl.classList.add("hidden");
    imgEl.removeAttribute("src");
    imgEl.alt = "";
  }

  const { rows, total } = calcRecipe(recipe);
  renderNutrition(total, recipe);
  if (recipe.source) {
    const source = document.createElement("p");
    source.className = "hint nutrition-note";
    if (Array.isArray(recipe.source)) {
      source.textContent = "Источники рекомендаций: ";
      recipe.source.forEach((item, i) => {
        if (i) source.append(" · ");
        let href;
        try {
          href = new URL(item.url, location.href);
        } catch {
          source.append(document.createTextNode(item.title || "Источник"));
          return;
        }
        if (href.protocol !== "https:" && href.protocol !== "http:") {
          source.append(document.createTextNode(item.title || "Источник"));
          return;
        }
        const link = document.createElement("a");
        link.href = href.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = item.title || "Источник";
        source.appendChild(link);
      });
    } else {
      source.textContent = `Источник: ${recipe.source.book}, PDF-страница ${recipe.source.page}. ` +
        (recipe.nutritionReview?.notes || []).join(" ");
    }
    el("nutritionSummary").appendChild(source);
  }
  renderIngredientsTable(recipe, rows, total);
  renderSteps(recipe);
  renderVideo(recipe);
  renderYield(recipe);
  const me = currentMember();
  el("memberNote").value = memberNote(recipe.id);
  el("memberNote").classList.toggle("hidden", !me);
  el("noteWhoBtn").classList.toggle("hidden", Boolean(me));
  el("memberNoteHint").textContent = me ? "Заметка сохраняется в вашем профиле в общей книге." : "Заметки у каждого члена семьи свои — сначала выберите, кто вы.";
}

// Пользовательский источник не заменяет библиографию PDF и рекомендации
// в recipe.source. Сырой текст распознавания sourceText в книгу не попадает.
function recipeSourceInfo(note) {
  const text = typeof note === "string" ? note.trim() : "";
  if (text.length > 2048) return { text, error: "Сократите источник до 2048 знаков или оставьте только название книги." };
  const bare = /^(?:[\p{L}\d-]+\.)+[\p{L}]{2,}(?:[/?#]|$)/u.test(text);
  if (!bare && !/^(?:https?:|www\.|\/\/|[a-z][\w+.-]*:\S)/i.test(text)) return { text };
  const address = bare ? "https://" + text : text;
  if (/^https?:\/\/[^/]/i.test(address) && !/[\s\\]/.test(address)) {
    try {
      const url = new URL(address);
      if (!url.username && !url.password) return { text, url };
    } catch { /* Показываем ту же подсказку для всех неполных адресов. */ }
  }
  return { text, error: "Скопируйте полный адрес страницы из браузера, например https://example.org/pirog, или напишите название книги." };
}

function renderRecipeSource(note) {
  const box = el("detailSource");
  const { text, url } = recipeSourceInfo(note);
  box.replaceChildren();
  box.classList.toggle("hidden", !text);
  if (!text) return;
  box.append("Источник — ");
  if (!url) {
    box.append(text);
    return;
  }
  const link = document.createElement("a");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = url.host;
  link.setAttribute("aria-label", "Открыть рецепт на " + url.host + " в новой вкладке");
  box.append(link);
}

// Теги в карточке кликабельны: нажатие показывает все рецепты с этим тегом.
function renderDetailTags(recipe) {
  const wrap = el("detailTags");
  wrap.innerHTML = "";
  const tags = recipe.tags || [];
  wrap.classList.toggle("hidden", tags.length === 0);
  tags.forEach(tag => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip chip-tag" + (activeTags.has(tag) ? " active" : "");
    chip.textContent = "#" + tag;
    chip.setAttribute("aria-pressed", String(activeTags.has(tag)));
    chip.title = "Показать все рецепты с этим тегом";
    chip.addEventListener("click", () => {
      toggleTagFilter(tag);
      if (isMobile()) el("backToListBtn").click();
    });
    wrap.appendChild(chip);
  });
}

// Сброс всех фильтров списка (кнопка «Сбросить» в листе фильтров).
function resetRecipeFilters(redraw = true) {
  activeCategory = "all";
  activeTags.clear();
  onlyFavorites = false;
  onlyMine = false;
  kcalMin = null;
  kcalMax = null;
  el("kcalMin").value = "";
  el("kcalMax").value = "";
  if (redraw) renderFiltersAndList();
}

// Активные фильтры — строкой чипов над списком (видно на телефоне, где сами
// фильтры спрятаны в лист) и счётчик на кнопке «Фильтры».
function renderActiveFilters() {
  const wrap = el("activeFilters");
  wrap.innerHTML = "";
  const items = [];
  if (onlyFavorites) items.push(["★ Избранное", () => { onlyFavorites = false; }]);
  if (onlyMine) items.push(["👤 Мои", () => { onlyMine = false; }]);
  if (activeCategory !== "all") items.push([activeCategory, () => { activeCategory = "all"; }]);
  activeTags.forEach(t => items.push(["#" + t, () => { activeTags.delete(t); }]));
  if (kcalMin !== null || kcalMax !== null) {
    items.push([`${kcalMin ?? 0}–${kcalMax ?? "∞"} ккал`, () => {
      kcalMin = null; kcalMax = null; el("kcalMin").value = ""; el("kcalMax").value = "";
    }]);
  }
  items.forEach(([label, clear]) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip active";
    chip.textContent = label + " ✕";
    chip.setAttribute("aria-label", `Убрать фильтр: ${label}`);
    chip.addEventListener("click", () => { clear(); renderFiltersAndList(); });
    wrap.appendChild(chip);
  });
  wrap.classList.toggle("hidden", items.length === 0);
  el("filtersBtn").textContent = items.length ? `Фильтры · ${items.length}` : "Фильтры";
}

function renderFiltersAndList(refreshTags = true) {
  const focused = document.activeElement;
  const group = focused?.closest(".category-filters, .tag-filters, .kcal-presets, .detail-tags");
  renderKcalPresets();
  renderCategoryFilters();
  renderTagFilters();
  renderActiveFilters();
  renderRecipeList();
  const recipe = recipes.find(r => r.id === selectedId);
  if (refreshTags && recipe) renderDetailTags(recipe);
  document.querySelectorAll("#filtersPanel .chip:not(.chip-reset)").forEach(chip => {
    chip.setAttribute("aria-pressed", String(chip.classList.contains("active")));
  });
  if (group) {
    const replacement = [...group.children].find(n => n.textContent === focused.textContent);
    (replacement || el("filtersBtn")).focus({ preventScroll: true });
  }
}

function renderRecipesView() {
  renderFiltersAndList(false);
  renderDetail();
}

// --- Форма: порядок строк ---

// Ручка перетаскивания для строки формы. Работает на Pointer Events, поэтому
// одинаково мышью и пальцем; у ручки touch-action: none — пока её тянут,
// страница не прокручивается. Порядок берётся прямо из DOM при сохранении,
// так что достаточно переставить узел. У края окна список прокручивается сам.
// Короткое сообщение для экранного диктора (live-регион в index.html).
function announce(text) {
  const live = document.getElementById("liveAnnouncer");
  if (!live) return;
  live.textContent = "";
  requestAnimationFrame(() => { live.textContent = text; });
}

function dragHandle(row, what, onDrop) {
  // Кнопка, а не просто значок: с клавиатуры строку двигают стрелками ↑ ↓
  // (WCAG 2.5.7 — у перетаскивания должна быть альтернатива).
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "drag-handle";
  handle.textContent = "⠿";
  handle.title = `Потяните или нажмите ↑ ↓, чтобы переместить ${what}`;
  handle.setAttribute("aria-label", `Переместить ${what}: стрелки вверх и вниз`);
  handle.addEventListener("keydown", e => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const sibling = e.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling) return;
    row.parentNode.insertBefore(row, e.key === "ArrowUp" ? sibling : sibling.nextElementSibling);
    row.dispatchEvent(new Event("input", { bubbles: true }));
    handle.focus();
    const rows = [...row.parentNode.children];
    announce(`Позиция ${rows.indexOf(row) + 1} из ${rows.length}`);
    if (onDrop) onDrop();
  });

  let scroller = null;
  let lastY = 0;
  let scrollTimer = null;
  let pointer = null;
  let initialNext = null;

  function reorder(y) {
    if (!row.isConnected) return finish();
    const siblings = [...row.parentNode.children].filter(n => n !== row);
    const next = siblings.find(n => {
      const r = n.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    if (next) {
      if (row.nextElementSibling !== next) row.parentNode.insertBefore(row, next);
    } else if (row.parentNode.lastElementChild !== row) {
      row.parentNode.appendChild(row);
    }
  }

  function autoScroll() {
    if (!scroller) return;
    const r = scroller.getBoundingClientRect();
    const edge = 60;
    let dy = 0;
    if (lastY < r.top + edge) dy = -Math.ceil((r.top + edge - lastY) / 4);
    else if (lastY > r.bottom - edge) dy = Math.ceil((lastY - (r.bottom - edge)) / 4);
    if (dy !== 0) {
      scroller.scrollTop += dy;
      reorder(lastY);
    }
    scrollTimer = requestAnimationFrame(autoScroll);
  }

  // Слушаем документ, а не саму ручку: при переносе строки в DOM браузер
  // снимает захват указателя, и события ручке перестают приходить.
  function onMove(e) {
    if (e.pointerId !== pointer) return;
    lastY = e.clientY;
    reorder(lastY);
    e.preventDefault();
  }

  function finish(e) {
    if (pointer === null || (e?.pointerId != null && e.pointerId !== pointer)) return;
    pointer = null;
    row.classList.remove("dragging");
    document.body.classList.remove("is-dragging");
    cancelAnimationFrame(scrollTimer);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", finish);
    document.removeEventListener("pointercancel", finish);
    window.removeEventListener("blur", finish);
    scroller = null;
    if (row.nextElementSibling !== initialNext) row.dispatchEvent(new Event("input", { bubbles: true }));
    if (onDrop) onDrop();
  }

  handle.addEventListener("pointerdown", e => {
    if (e.button !== 0 || !e.isPrimary || pointer !== null) return;
    e.preventDefault();
    pointer = e.pointerId;
    initialNext = row.nextElementSibling;
    scroller = row.closest(".modal-content");
    lastY = e.clientY;
    row.classList.add("dragging");
    document.body.classList.add("is-dragging");
    document.addEventListener("pointermove", onMove, { passive: false });
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    scrollTimer = requestAnimationFrame(autoScroll);
  });

  return handle;
}

// --- Форма: ингредиенты ---

function normalizeProductField(field) {
  const text = field.value.trim().replace(/\s+/g, " ");
  if (!text || field.value === field.closest("tr").originalIngredient.product) return;
  const options = PRODUCTS.filter(p => norm(p.name) === norm(text));
  const name = findProduct(text)?.name || (options.length === 1 ? options[0].name : text);
  if (name !== field.value) {
    field.value = name;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

let productSuggestionId = 0;
let closeActiveProductSuggestions = null;

// Одинаковый поиск в редакторе и во время готовки. Собственный список не
// зависит от того, когда браузер обновляет и показывает нативный datalist.
function attachProductSuggestions(input) {
  const list = document.createElement("div");
  list.id = "ingredient-suggestions-" + ++productSuggestionId;
  list.className = "ingredient-suggestions";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Подходящие продукты");
  list.hidden = true;
  input.after(list);
  input.removeAttribute("list");
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");

  let matches = [], selected = -1, accepting = false;
  const frame = input.closest(".modal-content");
  const viewport = window.visualViewport;

  // Список не сдвигает поля под пальцем и остаётся у поля при прокрутке.
  function place() {
    if (list.hidden) return;
    if (!input.isConnected || document.activeElement !== input || !input.getClientRects().length) return close();
    const gap = 4;
    const bounds = frame?.getBoundingClientRect();
    const top = Math.max(bounds?.top ?? 0, viewport?.offsetTop ?? 0) + gap;
    let bottom = Math.min(bounds?.bottom ?? innerHeight,
      (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - gap;
    const actions = frame?.querySelector(".modal-actions");
    if (actions && ["sticky", "fixed"].includes(getComputedStyle(actions).position)) {
      const actionsTop = actions.getBoundingClientRect().top;
      if (actionsTop > top) bottom = Math.min(bottom, actionsTop - gap);
    }
    let rect = input.getBoundingClientRect();
    // В альбомном положении над клавиатурой может быть только 108 px.
    // При вводе оставляем место хотя бы для одной строки результата.
    if (frame && Math.max(bottom - rect.bottom, rect.top - top) < 44 &&
        bottom - top >= rect.height + 44 + gap) {
      frame.scrollTop += rect.top - top;
      rect = input.getBoundingClientRect();
    }
    const below = bottom - rect.bottom - gap;
    const above = rect.top - top - gap;
    const exactOnPhone = innerWidth <= 760 && findProduct(input.value)?.name === input.value;
    const aboveInput = (below < 132 && above > below) || (exactOnPhone && above >= 88);
    const height = Math.min(264, Math.max(0, aboveInput ? above : below));
    list.style.width = rect.width + "px";
    list.style.left = rect.left + "px";
    list.style.maxHeight = height + "px";
    list.style.top = (aboveInput ? rect.top - gap - list.offsetHeight : rect.bottom + gap) + "px";
    list.style.visibility = height < 20 || rect.bottom < top || rect.top > bottom ? "hidden" : "visible";
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    frame?.removeEventListener("scroll", place);
    window.removeEventListener("resize", place);
    viewport?.removeEventListener("resize", place);
    viewport?.removeEventListener("scroll", place);
    if (closeActiveProductSuggestions === close) closeActiveProductSuggestions = null;
    selected = -1;
  }

  function refresh(force = false) {
    if (accepting || input.readOnly || input.disabled || document.activeElement !== input) return;
    const text = input.value.trim().replace(/\s+/g, " ");
    const query = norm(text);
    const resolved = findProduct(text)?.name;
    if (!query) return close();
    matches = PRODUCTS.map(product => {
      const name = norm(product.name);
      return { product, name, index: productMatchIndex(name, query) };
    }).filter(match => match.index >= 0 || match.product.name === resolved)
      .sort((a, b) => Number(b.product.name === resolved) - Number(a.product.name === resolved) ||
        Number(b.name === query) - Number(a.name === query) ||
        a.index - b.index || a.name.localeCompare(b.name, "ru")).slice(0, 10);
    if (!matches.length || (!force && resolved === input.value && matches.length === 1)) return close();
    if (closeActiveProductSuggestions !== close) {
      closeActiveProductSuggestions?.();
      closeActiveProductSuggestions = close;
      frame?.addEventListener("scroll", place, { passive: true });
      window.addEventListener("resize", place);
      viewport?.addEventListener("resize", place);
      viewport?.addEventListener("scroll", place);
    }
    selected = -1;
    input.removeAttribute("aria-activedescendant");
    list.replaceChildren(...matches.map((match, index) => {
      const option = document.createElement("div");
      option.id = `${list.id}-${index}`;
      option.dataset.index = index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      highlightMatch(option, match.product.name, query, match.index);
      return option;
    }));
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute("aria-expanded", "true");
    place();
    requestAnimationFrame(place);
  }

  function choose(index) {
    if (!matches[index]) return;
    accepting = true;
    input.value = matches[index].product.name;
    close();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    accepting = false;
  }

  input.addEventListener("input", event => { if (!event.isComposing) refresh(); });
  input.addEventListener("compositionstart", close);
  input.addEventListener("compositionend", () => refresh());
  input.addEventListener("focus", () => { if (!findProduct(input.value)) refresh(); });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (list.hidden && ["ArrowDown", "ArrowUp"].includes(event.key)) refresh(true);
    if (list.hidden || !["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return close();
    if (event.key === "Enter") return selected < 0 ? close() : choose(selected);
    const offset = event.key === "ArrowDown" ? 1 : -1;
    if (selected < 0) selected = offset > 0 ? 0 : matches.length - 1;
    else selected = (selected + offset + matches.length) % matches.length;
    [...list.children].forEach((option, index) => option.setAttribute("aria-selected", String(index === selected)));
    const option = list.children[selected];
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  });

  // Клик по результату не закрывает клавиатуру, в том числе в WebKit.
  // Касание с прокруткой списка остаётся обычным жестом.
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-index]");
    if (option) {
      event.preventDefault();
      choose(Number(option.dataset.index));
    }
  });
  return close;
}

function ingredientStarted(row) {
  return row.querySelector(".ing-product").value.trim() ||
    row.querySelector(".ing-amount").value.trim() || row.querySelector(".ing-unit").value !== "г";
}

function addIngredientRow(ing = { product: "", amount: "", unit: "г" }) {
  const tr = document.createElement("tr");
  tr.originalIngredient = ing;
  recipeParts.setupItem(tr, ing);

  const productInput = document.createElement("input");
  productInput.type = "text";
  productInput.className = "ing-product";
  productInput.value = ing.product;
  productInput.placeholder = "Например, Морковь";

  const amountInput = document.createElement("input");
  // Текстовое поле, а не числовое: иначе не ввести «1/2» или «½».
  amountInput.type = "text";
  amountInput.autocomplete = "off";
  amountInput.className = "ing-amount";
  amountInput.placeholder = "200 или ½";
  amountInput.value = ing.amount === "" || ing.amount == null ? "" : formatAmount(Number(ing.amount), false);

  const unitSelect = document.createElement("select");
  unitSelect.className = "ing-unit";
  function syncAmount() {
    const toTaste = unitSelect.value === "по вкусу";
    amountInput.disabled = toTaste;
    amountInput.placeholder = toTaste ? "Не нужно" : "200 или ½";
    if (toTaste && amountInput.value) {
      amountInput.dataset.previous = amountInput.value;
      amountInput.value = "";
    } else if (!toTaste && amountInput.dataset.previous) {
      amountInput.value = amountInput.dataset.previous;
      delete amountInput.dataset.previous;
    }
  }
  unitSelect.addEventListener("change", syncAmount);

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "btn-icon";
  removeBtn.textContent = "✕";
  removeBtn.title = "Удалить ингредиент";
  removeBtn.addEventListener("click", () => {
    const name = productInput.value.trim();
    if (ingredientStarted(tr) && !confirm(name ? `Убрать «${name}» из рецепта?` : "Убрать этот ингредиент из рецепта?")) return;
    tr.remove();
    numberIngredients();
    recipeParts.refresh();
    el("recipeForm").dispatchEvent(new Event("input", { bubbles: true }));
  });

  // Список единиц зависит от продукта: у яйца есть «шт», у молока — «стакан».
  function refreshUnits(preferred) {
    const product = findProduct(productInput.value);
    const units = product ? getUnitsForProduct(product) : GENERIC_UNITS;
    const current = preferred || unitSelect.value;
    unitSelect.innerHTML = "";
    // Пачки бывают разного веса. Не используем их в расчёте без данных продукта.
    const options = new Set([...Object.keys(units), "пачка", "упаковка"]);
    options.forEach(u => {
      const opt = document.createElement("option");
      opt.value = u;
      opt.textContent = u;
      unitSelect.appendChild(opt);
    });
    // У импортированного рецепта может быть своя мера. Нельзя молча
    // заменить её на граммы при открытии или правке названия продукта.
    if (current && !options.has(current)) unitSelect.add(new Option(current, current));
    unitSelect.value = current || "г";
    syncAmount();
  }

  productInput.addEventListener("input", () => refreshUnits());
  refreshUnits(ing.unit);

  [dragHandle(tr, "ингредиент", numberIngredients), productInput, amountInput, unitSelect, removeBtn].forEach(node => {
    const td = document.createElement("td");
    if (node === productInput || node === amountInput || node === unitSelect) {
      const label = document.createElement("label");
      label.className = "ingredient-field";
      const caption = document.createElement("span");
      caption.className = "ingredient-field-label";
      caption.textContent = node === productInput ? "Продукт" : node === amountInput ? "Количество" : "Единица";
      label.append(caption, node);
      td.appendChild(label);
    } else td.appendChild(node);
    tr.appendChild(td);
  });
  tr.firstChild.className = "drag-cell";

  const messages = document.createElement("td");
  messages.className = "ingredient-messages";
  tr.appendChild(messages);
  el("formIngredients").appendChild(tr);
  attachProductSuggestions(productInput);
  numberIngredients();
  return productInput;
}

function numberIngredients() {
  el("formIngredients").querySelectorAll("tr").forEach((row, i) => {
    row.querySelector(".btn-icon").setAttribute("aria-label", `Удалить продукт ${i + 1}`);
    row.querySelector(".drag-handle").setAttribute("aria-label", `Переместить продукт ${i + 1} стрелками вверх и вниз`);
  });
}

function collectIngredients() {
  return [...el("formIngredients").querySelectorAll("tr")].map(tr => {
    const ing = {
      product: tr.querySelector(".ing-product").value.trim(),
      amount: parseAmount(tr.querySelector(".ing-amount").value) || 0,
      unit: tr.querySelector(".ing-unit").value,
      ...recipeParts.parts(tr)
    };
    const old = tr.originalIngredient;
    if (old.product === ing.product) {
      if (old.cookUses) ing.cookUses = old.cookUses;
      if (old.waste != null) ing.waste = old.waste;
      if (old.unit === ing.unit) {
        if (ing.unit === "по вкусу") ing.amount = old.amount || 0;
        if (old.sourceAmount && old.amount === ing.amount) ing.sourceAmount = old.sourceAmount;
      }
    }
    return ing;
  }).filter(i => i.product);
}

// --- Форма: шаги ---

function addStepRow(step = { text: "", image: "" }) {
  const row = document.createElement("div");
  row.className = "step-row";

  const header = document.createElement("div");
  header.className = "step-row-header";

  const num = document.createElement("span");
  num.className = "step-number";

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "btn-icon";
  removeBtn.textContent = "✕";
  removeBtn.title = "Удалить шаг";
  removeBtn.addEventListener("click", () => {
    if ((textarea.value.trim() || recipeParts.has(row) || stepHasDetails(row)) && !confirm(`Удалить ${num.textContent.toLowerCase()} из рецепта?`)) return;
    recipeParts.remove(row);
    row.remove();
    renumberSteps();
    recipeParts.refresh();
    el("recipeForm").dispatchEvent(new Event("input", { bubbles: true }));
  });

  const title = document.createElement("span");
  title.className = "step-title";
  title.append(dragHandle(row, "шаг", renumberSteps), num);

  const actions = document.createElement("div");
  actions.className = "step-actions";
  [-1, 1].forEach(direction => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-secondary btn-small step-move";
    button.dataset.direction = String(direction);
    button.textContent = direction < 0 ? "Выше" : "Ниже";
    button.addEventListener("click", () => {
      const sibling = direction < 0 ? row.previousElementSibling : row.nextElementSibling;
      if (!sibling) return;
      const top = header.getBoundingClientRect().top;
      if (direction < 0) row.parentNode.insertBefore(row, sibling);
      else row.parentNode.insertBefore(sibling, row);
      renumberSteps();
      row.dispatchEvent(new Event("input", { bubbles: true }));
      const modal = row.closest(".modal-content");
      if (modal) modal.scrollTop += header.getBoundingClientRect().top - top;
      const focus = button.disabled ? actions.querySelector(".step-move:not(:disabled)") : button;
      focus?.focus({ preventScroll: true });
      announce(`Шаг перемещён на позицию ${[...row.parentNode.children].indexOf(row) + 1}`);
    });
    actions.appendChild(button);
  });
  actions.appendChild(removeBtn);
  header.append(title, actions);

  const textarea = document.createElement("textarea");
  textarea.className = "step-text";
  textarea.rows = 2;
  textarea.placeholder = "Что сделать на этом шаге";
  textarea.value = step.text;

  const media = document.createElement("div");
  media.className = "media-input";

  const imageInput = document.createElement("input");
  imageInput.type = "url";
  imageInput.className = "step-image-url";
  imageInput.placeholder = "Фото шага: ссылка или файл";
  imageInput.value = step.image || "";

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.className = "file-input";

  const preview = document.createElement("img");
  preview.className = "media-preview";
  preview.alt = "";

  function syncPreview() {
    if (imageInput.value) {
      preview.src = imageInput.value;
      preview.classList.remove("hidden");
    } else {
      preview.classList.add("hidden");
    }
  }

  fileInput.addEventListener("change", () => loadRecipePhoto(fileInput, imageInput));
  imageInput.addEventListener("input", syncPreview);
  syncPreview();

  media.append(imageInput, fileInput);
  const extra = document.createElement("details");
  extra.className = "step-extra";
  const summary = document.createElement("summary");
  summary.textContent = "Время, способ и фото шага";
  extra.append(summary, stepMetaEditor(step), media, preview);
  row.append(header, textarea);
  recipeParts.add(row, step);
  row.append(extra);
  extra.open = stepHasDetails(row);
  el("formSteps").appendChild(row);
  renumberSteps();
  return textarea;
}

function stepHasDetails(row) {
  return [...row.querySelectorAll(".step-extra input, .step-extra select")].some(field => {
    if (field.type === "checkbox") return field.checked;
    if (field.type === "file") return field.dataset.loading;
    return field.value.trim();
  });
}

function renumberSteps() {
  el("partReview")?.remove();
  el("formSteps").querySelectorAll(".step-number").forEach((node, i) => {
    node.textContent = `Шаг ${i + 1}`;
    const row = node.closest(".step-row");
    row.querySelector(".btn-icon").setAttribute("aria-label", `Удалить шаг ${i + 1}`);
    row.querySelector(".step-text").setAttribute("aria-label", `Шаг ${i + 1}. Действие`);
    row.querySelector(".step-image-url").setAttribute("aria-label", `Шаг ${i + 1}. Ссылка на фото`);
    row.querySelector(".file-input").setAttribute("aria-label", `Шаг ${i + 1}. Загрузить фото`);
    row.querySelectorAll(".step-move").forEach(button => {
      const up = button.dataset.direction === "-1";
      button.disabled = up ? !row.previousElementSibling : !row.nextElementSibling;
      button.setAttribute("aria-label", `Переместить шаг ${i + 1} ${up ? "выше" : "ниже"}`);
    });
  });
}

function collectSteps() {
  return [...el("formSteps").querySelectorAll(".step-row")].map(row => ({
    text: row.querySelector(".step-text").value.trim(),
    image: row.querySelector(".step-image-url").value.trim(),
    ...readStepMeta(row),
    ...recipeParts.stepData(row)
  })).filter(s => s.text);
}

// --- Модалка рецепта ---

// Если пока читается файл открыли другую форму или выбрали другое фото,
// запоздалый результат не должен переписывать новое значение.
function loadRecipePhoto(input, target) {
  const file = input.files[0];
  delete input.dataset.loading;
  if (!file) return;
  const before = target.value;
  const reader = new FileReader();
  input.dataset.loading = "1";
  reader.onloadend = () => {
    if (!input.isConnected || input.files[0] !== file) return;
    delete input.dataset.loading;
    if (target.value !== before) return;
    if (reader.error || !String(reader.result).startsWith("data:image/")) {
      alert("Не удалось прочитать изображение. Выберите другой файл.");
      return;
    }
    target.value = reader.result;
    target.dispatchEvent(new Event("input", { bubbles: true }));
  };
  reader.readAsDataURL(file);
}

function openRecipeModal(recipe) {
  const form = el("recipeForm");
  form.reset();
  // Снимок нужен и при правке из старой книги, где ещё нет updatedAt.
  form.openedRecipe = recipe ? JSON.stringify(recipe) : null;
  delete form.dataset.submitted;
  delete form.dataset.issueList;
  form.querySelectorAll("[data-visited]").forEach(node => delete node.dataset.visited);
  form.querySelectorAll("[data-feedback]").forEach(clearRecipeFeedback);
  form.querySelectorAll("details").forEach(section => { section.open = false; });
  el("methodHint").textContent = "";
  delete el("formImageFile").dataset.loading;
  el("recipeFormErrors").classList.add("hidden");
  el("recipeFormErrors").replaceChildren();
  [...form.elements].forEach(field => field.setCustomValidity?.(""));
  el("importReviewField")?.remove();
  if (recipe?.nutritionReview?.status === "needs-review") {
    const label = document.createElement("label");
    label.id = "importReviewField";
    label.className = "hint";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "importReviewConfirmed";
    label.append(checkbox, " Я сверил(а) рецепт с PDF и уточнил(а) все продукты и количества. Разрешить расчёт после сохранения.");
    form.insertBefore(label, form.firstChild);
  }
  el("formIngredients").innerHTML = "";
  el("formSteps").innerHTML = "";

  // У старых рецептов без автора выбор имени всегда явный.
  const members = recipe && !recipe.createdBy ? loadProfiles().members : [];
  const author = el("formAuthor");
  author.disabled = !members.length;
  author.replaceChildren(new Option("Общий рецепт", ""), ...members.map(m => new Option(m.name, m.id)));
  el("recipeAuthorField").classList.toggle("hidden", author.disabled);

  if (recipe) {
    el("modalTitle").textContent = "Изменить рецепт";
    el("recipeId").value = recipe.id;
    el("formTitle").value = recipe.title;
    el("formCategory").value = recipe.category;
    el("formTags").value = (recipe.tags || []).join(", ");
    el("formTime").value = recipe.time || "";
    el("formServings").value = recipe.servings || "";
    el("formMethod").value = recipe.method || "raw";
    el("formYield").value = recipe.yieldGrams ? formatAmount(recipe.yieldGrams, false) : "";
    el("formImage").value = recipe.image || "";
    el("formVideo").value = recipe.video || "";
    el("formSource").value = recipe.sourceNote || "";
    el("formSource").closest("details").open = Boolean(recipe.sourceNote);
    el("formImage").closest("details").open = Boolean(recipe.image || recipe.video);

    (recipe.ingredients || []).forEach(i => addIngredientRow(i));
    (recipe.steps || []).forEach(s => addStepRow(s));
  } else {
    el("modalTitle").textContent = "Новый рецепт";
    el("recipeId").value = "";
    el("formMethod").value = "raw";
    el("formYield").value = "";
    addIngredientRow();
    addStepRow();
  }

  recipeParts.refresh();
  syncImagePreview();
  renderTagSuggest();
  el("recipeModal").classList.remove("hidden");
  el("recipeFromPhoto").hidden = !!recipe;
  el("photoAdded").textContent = "";
  recipeDraft.open();
}

function syncImagePreview() {
  const url = el("formImage").value;
  const preview = el("formImagePreview");
  if (url) {
    preview.src = url;
    preview.classList.remove("hidden");
  } else {
    preview.classList.add("hidden");
    preview.removeAttribute("src");
  }
}

// Под полем тегов — уже используемые теги: нажатие добавляет или убирает тег,
// чтобы не плодить «на пару» и «напару».
function renderTagSuggest() {
  const wrap = el("formTagSuggest");
  wrap.innerHTML = "";
  const current = parseTags(el("formTags").value);
  getAllTags().forEach(({ tag }) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip chip-tag" + (current.includes(tag) ? " active" : "");
    chip.textContent = "#" + tag;
    chip.addEventListener("click", () => {
      const list = parseTags(el("formTags").value);
      const next = list.includes(tag) ? list.filter(t => t !== tag) : [...list, tag];
      el("formTags").value = next.join(", ");
      el("formTags").dispatchEvent(new Event("input", { bubbles: true }));
    });
    wrap.appendChild(chip);
  });
}

function closeRecipeModal() {
  closeActiveProductSuggestions?.();
  el("recipeModal").classList.add("hidden");
}

// Список ошибок и подсказки у полей используют одни и те же правила.
function focusRecipeField(field) {
  for (let section = field.closest("details"); section; section = section.parentElement.closest("details")) {
    section.open = true;
  }
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: "center" });
}

let recipeFeedbackId = 0;

function clearRecipeFeedback(field) {
  const id = field.dataset.feedback;
  if (!id) return;
  el(id)?.remove();
  const ids = (field.getAttribute("aria-describedby") || "").split(" ").filter(v => v && v !== id);
  if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
  else field.removeAttribute("aria-describedby");
  field.removeAttribute("aria-invalid");
  delete field.dataset.feedback;
}

function showRecipeFeedback(field, issue) {
  const previous = field.dataset.feedback && el(field.dataset.feedback);
  if (previous?.dataset.message === issue.message && previous.querySelector("button")?.textContent === issue.fix?.label) return;
  clearRecipeFeedback(field);
  const hint = document.createElement("span");
  hint.className = issue.advice ? "field-advice" : "field-error";
  hint.id = "recipe-feedback-" + ++recipeFeedbackId;
  hint.dataset.message = issue.message;
  hint.textContent = issue.message;
  if (!issue.advice) field.setAttribute("aria-invalid", "true");
  field.dataset.feedback = hint.id;
  const help = field.getAttribute("aria-describedby");
  field.setAttribute("aria-describedby", help ? help + " " + hint.id : hint.id);
  const row = field.closest("#formIngredients tr");
  if (row) row.querySelector(".ingredient-messages").appendChild(hint);
  else field.insertAdjacentElement("afterend", hint);

  if (issue.fix) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-secondary";
    button.textContent = issue.fix.label;
    button.addEventListener("click", issue.fix.apply);
    hint.appendChild(button);
  }
}

// «200 г» и «по вкусу» часто вводят прямо в поле количества. Предлагаем
// перенос в список единиц только при точном соответствии доступной мере.
function amountCorrection(amount, unit) {
  const value = norm(amount.value.trim());
  const option = [...unit.options].sort((a, b) => b.value.length - a.value.length)
    .find(o => value.endsWith(norm(o.value)));
  if (!option) return null;
  const number = value.slice(0, -option.value.length).trim();
  if (option.value === "по вкусу" ? number !== "" : !positiveAmount(number)) return null;
  return {
    label: number ? "Использовать " + number + " " + option.value : "Выбрать «по вкусу»",
    apply() {
      unit.value = option.value;
      amount.value = number;
      unit.dispatchEvent(new Event("change", { bubbles: true }));
      unit.dispatchEvent(new Event("input", { bubbles: true }));
      focusRecipeField(amount.disabled ? unit : amount);
    }
  };
}

function positiveAmount(text) {
  const amount = parseAmount(text);
  return Number.isFinite(amount) && amount > 0;
}

function recipeFormIssues() {
  const issues = new Map();
  function error(field, label, message, fix) {
    if (!issues.has(field)) issues.set(field, { label, message, fix });
  }
  const title = el("formTitle");
  const category = el("formCategory");
  if (!title.value.trim()) error(title, "Название блюда", "Напишите, как называется блюдо. Например, «Сырники».");
  if (!category.value.trim()) error(category, "Категория", "Выберите категорию из списка или напишите свою, например «Завтраки».");

  const ingredients = [...el("formIngredients").rows];
  if (!ingredients.length) error(el("addIngredientBtn"), "Ингредиенты", "Добавьте хотя бы один продукт.");
  const any = ingredients.some(ingredientStarted);
  ingredients.forEach((row, i) => {
    if (!ingredientStarted(row) && (any || i > 0)) return;
    const product = row.querySelector(".ing-product");
    const amount = row.querySelector(".ing-amount");
    const unit = row.querySelector(".ing-unit");
    const name = product.value.trim();
    const known = findProduct(name);
    if (!name) {
      error(product, "Продукт " + (i + 1), "Напишите название продукта, например «Морковь».");
    } else if (!known || !Object.hasOwn(getUnitsForProduct(known), unit.value)) {
      issues.set(product, { advice: true, message: !known
        ? "Такого названия нет в базе. Рецепт можно сохранить, но калорийность будет неполной."
        : "Для этой меры неизвестен вес. Для расчёта калорий выберите другую единицу." });
    }
    if (!amount.disabled && !positiveAmount(amount.value)) {
      const label = "Количество " + (name ? "«" + name + "»" : "продукта " + (i + 1));
      const fix = amountCorrection(amount, unit);
      const message = fix ? "Можно перенести единицу в соседнее поле."
        : amount.value.trim() ? "Нужно число больше нуля. Например, 200, 1,5 или 1/2."
        : "Укажите количество или выберите «по вкусу» в поле «Единица».";
      error(amount, label, message, fix);
    }
  });

  el("formSteps").querySelectorAll(".step-row").forEach((row, i) => {
    const text = row.querySelector(".step-text");
    if (!text.value.trim() && (stepHasDetails(row) || recipeParts.has(row))) {
      error(text, "Шаг " + (i + 1), "Добавьте действие для этого шага или уберите его параметры и фото.");
    }
  });
  recipeParts.validate(error);
  const servings = el("formServings");
  const portions = servings.value.trim();
  if (portions && (/^[-−]/.test(portions) || !(parseServings(portions) > 0))) {
    error(servings, "Количество порций", "Введите число больше нуля, например 4, или оставьте поле пустым.");
  }
  const weight = el("formYield");
  if (weight.value.trim() && !positiveAmount(weight.value)) {
    error(weight, "Вес готового блюда", "Напишите только число граммов, например 850. Можно оставить поле пустым.");
  }
  const video = el("formVideo");
  if (video.value.trim()) {
    let valid = false;
    try { valid = ["http:", "https:"].includes(new URL(extractVideoUrl(video.value)).protocol); } catch {}
    if (!valid) error(video, "Видео блюда", "Вставьте полную ссылку, которая начинается с https://, или очистите поле.");
  }
  const source = el("formSource");
  const sourceIssue = recipeSourceInfo(source.value).error;
  if (sourceIssue) error(source, "Источник рецепта", sourceIssue);
  const author = el("formAuthor");
  if (!author.disabled && author.value && !loadProfiles().members.some(
      m => m.id === author.value && m.name === author.selectedOptions[0].textContent)) {
    error(author, "Автор рецепта", "Профиль изменён или удалён. Выберите другое имя или «Общий рецепт».");
  }
  for (const field of el("recipeForm").elements) {
    const step = field.closest(".step-row");
    const prefix = step ? step.querySelector(".step-number").textContent + ". " : "";
    if (field.type === "file" && field.dataset.loading) {
      error(field, prefix + "Фото", "Подождите, пока загрузится фото.");
    } else if (field.type === "url" && field.value) {
      // Для встроенных изображений относительный путь допустим.
      if (!/^(?:img\/[\w./-]+|data:image\/[^,]+,.+|https?:\/\/.+)$/i.test(field.value) ||
          (field.validity.typeMismatch && !field.value.startsWith("img/"))) {
        error(field, prefix + "Фото", "Вставьте полную ссылку на фото или выберите файл на устройстве.");
      }
    } else if (field.willValidate && !field.validity.valid) {
      error(field, prefix + (field.getAttribute("aria-label") || field.placeholder || "Поле"), field.validationMessage);
    }
  }
  return issues;
}

function validateRecipeForm(focusErrors = true) {
  const form = el("recipeForm");
  if (focusErrors) form.dataset.submitted = "1";
  const issues = recipeFormIssues();
  form.querySelectorAll("[data-feedback]").forEach(field => {
    if (!issues.has(field)) clearRecipeFeedback(field);
  });
  const errors = [];
  for (const [field, issue] of issues) {
    if (form.dataset.submitted || field.dataset.visited) showRecipeFeedback(field, issue);
    if (!issue.advice) errors.push([field, issue]);
  }
  if (!form.dataset.submitted) return !errors.length;

  // Перестраиваем список, только когда изменился состав ошибок. Диктору
  // не приходится перечитывать его после каждого нажатия клавиши.
  const summary = el("recipeFormErrors");
  const key = JSON.stringify(errors.map(([field, issue]) => [field.dataset.feedback, issue.label]));
  if (form.dataset.issueList !== key) {
    form.dataset.issueList = key;
    summary.replaceChildren();
    summary.classList.toggle("hidden", !errors.length);
    if (errors.length) {
      const heading = document.createElement("p");
      heading.id = "recipeErrorsTitle";
      heading.textContent = "Рецепт пока не сохранён. Нажмите на поле, чтобы исправить.";
      summary.appendChild(heading);
      errors.forEach(([field, issue]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = issue.label;
        button.addEventListener("click", () => focusRecipeField(field));
        summary.appendChild(button);
      });
    }
  }
  if (focusErrors && errors.length) {
    summary.focus({ preventScroll: true });
    summary.scrollIntoView({ block: "start" });
  }
  return !errors.length;
}

function handleRecipeSubmit(e) {
  e.preventDefault();
  saveRecipeForm(false);
}

function saveRecipeForm(asCopy) {
  if (!el("recipeId").value && !recipeDraft.current()) {
    alert("В другой вкладке сменился профиль. Верните прежний профиль перед сохранением рецепта.");
    return;
  }
  el("formIngredients").querySelectorAll(".ing-product").forEach(normalizeProductField);
  if (!validateRecipeForm() || !recipeParts.reviewRemainder()) return;

  const id = el("recipeId").value;
  const data = {
    title: el("formTitle").value.trim(),
    category: el("formCategory").value.trim(),
    tags: parseTags(el("formTags").value),
    time: el("formTime").value.trim(),
    servings: el("formServings").value.trim(),
    method: el("formMethod").value,
    yieldGrams: parseAmount(el("formYield").value) > 0 ? parseAmount(el("formYield").value) : null,
    image: el("formImage").value.trim(),
    video: el("formVideo").value.trim(),
    sourceNote: el("formSource").value.trim(),
    ingredients: collectIngredients(),
    steps: collectSteps()
  };

  // Другая вкладка могла сохранить книгу раньше события storage. Берём
  // весь актуальный список, но сравниваем только открытый рецепт.
  const latest = readJson(STORAGE_KEYS.recipes, recipes);
  const idx = id ? latest.findIndex(r => r.id === id) : -1;
  const opened = el("recipeForm").openedRecipe;
  if (id && !asCopy && (idx === -1 || JSON.stringify(latest[idx]) !== opened)) {
    showBookChoice(idx === -1 ? "Рецепт уже удалён" : "Рецепт уже изменился",
      "Пока вы редактировали рецепт, книга обновилась. Можно сохранить ваши правки отдельно или продолжить редактирование.", [
        { label: "Сохранить отдельной копией", style: "primary", run: () => {
          closeModal(el("bookChoiceModal"));
          saveRecipeForm(true);
        } },
        { label: "Вернуться к правкам", style: "secondary" }
      ]);
    return;
  }
  data.updatedAt = new Date().toISOString();
  const next = [...latest];
  let savedId;
  if (id) {
    const base = asCopy ? JSON.parse(opened) : latest[idx];
    const changed = withIngredientVersion(base, { ...base, ...data });
    const author = el("formAuthor");
    if (!base.createdBy && !author.disabled && author.value) changed.createdBy = author.value;
    if (el("importReviewConfirmed")?.checked) {
      changed.nutritionReview = { ...base.nutritionReview, status: "reviewed" };
    }
    if (asCopy) {
      savedId = newId("r");
      const createdBy = author.disabled ? currentMemberId() : author.value || null;
      next.push({ ...changed, id: savedId, title: data.title + " (копия)", createdBy });
    } else {
      savedId = id;
      next[idx] = changed;
    }
  } else {
    const newRecipe = { id: newId("r"), createdBy: currentMemberId(), ...data };
    next.push(newRecipe);
    savedId = newRecipe.id;
  }

  if (!saveRecipes(next)) return;
  recipes = next;
  selectedId = savedId;
  searchQuery = "";
  el("searchInput").value = "";
  resetRecipeFilters(false);
  closeRecipeModal();
  render();
  document.querySelector(".content").scrollTop = 0;
  openMobileDetail();
}
