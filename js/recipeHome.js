// Три способа открыть одну книгу. Домашний подбор не меняет общий список покупок.
const recipeHome = (() => {
  const root = el("recipeHome");
  const input = el("homeProduct");
  const modes = ["today", "pantry", "book"];
  const key = () => "recipes.home." + (currentMemberId() || "guest");
  const choice = new Set();
  let mode, owner, display, products, scores;
  const nameKey = name => norm(name).trim().replace(/\s+/g, " ");
  const kitchen = () => {
    const {pantry} = loadSection("planner");
    return Array.isArray(pantry) ? pantry.map(nameKey) : [];
  };
  const titleOf = id => recipes.find(r => r.id === id);
  const button = (attribute, label) => '<button type="button" ' + attribute + '>' + label + '</button>';

  // Не загружаем ссылки на сторонние сайты при просмотре всей книги.
  function picture(recipe) {
    const source = recipe.image;
    if (!source || !/^(?:img\/[\w/-]+\.(?:jpg|jpeg|png|webp)$|data:image\/(?:png|jpeg|webp);base64,)/i.test(source)) return "";
    return '<img class="home-thumb" alt="" loading="lazy" decoding="async" src="' + esc(source) + '">';
  }
  root.closest(".sidebar").addEventListener("error", event => {
    if (event.target.classList?.contains("home-thumb")) event.target.remove();
  }, true);

  function underway() {
    return Object.entries(cookStates()).filter(([id, state]) =>
      titleOf(id) && !state?.finished && validCookSession(state?.session))
      .sort((a,b) => (b[1].updated || 0) - (a[1].updated || 0));
  }
  function resumeRow(id, state, first) {
    const recipe = titleOf(id);
    const run = state.session;
    const step = Math.min(Math.max(0, Number(state.step) || 0), run.spent.length - 1);
    const position = run.reviewAt ? "Оценить блюдо" : run.steps.length ? "Шаг " + (step + 1) + " из " + run.steps.length : "Продукты";
    const instruction = run.reviewAt ? "" : run.steps[step]?.text;
    return button('class="home-run' + (first ? " primary-run" : "") + '" data-resume="' + esc(id) + '"',
      picture(recipe) + '<span><strong>' + esc(recipe.title) + '</strong><span class="home-step">' +
      position + '</span></span>' + (first && instruction ? '<span class="home-instruction">' + esc(instruction) + '</span>' : "") +
      '<span class="home-go">' + (run.reviewAt ? "К оценке" : "Продолжить готовку") + '</span>');
  }
  function today(running, draft) {
    let html = "";
    if (running.length) html += running.map(([id,s], i) => resumeRow(id,s,i === 0)).join("");
    if (draft) html += button('class="home-line" id="homeDraft"',
      '<strong>' + esc(draft.title || "Новый рецепт") + '</strong><span>' + esc(draft.stage) +
      '</span><b>' + (draft.review ? "Продолжить сверку" : "Продолжить запись") + '</b>');
    const weekly = weeklyTodayData();
    if (weekly) {
      const me = currentMemberId();
      const person = weekly.plan.participants.some(member => member.id === me) ? me : null;
      const dishes = weekly.slots.flatMap(slot => slot.entries.map(entry => {
        const amount = person ? Number(entry.portions[person] || 0) : Object.values(entry.portions).reduce((sum, n) => sum + n, 0);
        if (amount <= 0) return "";
        const recipe = titleOf(entry.batch.recipeId);
        const batchAmount = entry.batch.status === "cooked" && entry.batch.actualServings > 0 ? entry.batch.actualServings : entry.batch.servings;
        const batchLabel = batchAmount > 0 && Math.abs(batchAmount - amount) > 1e-8 ? ` · партия ${menuPortions(batchAmount)}` : "";
        const label = '<span><strong>' + esc(entry.batch.recipeTitle) + '</strong><span>' +
          esc((WEEKLY_MEALS[slot.meal] || slot.meal) + " · " + menuPortions(amount) + batchLabel) + '</span></span>';
        return recipe ? button('class="home-dish" data-dish="' + esc(recipe.id) + '" data-weekly-batch="' + esc(entry.batch.id) + '"', picture(recipe) + label) :
          '<div class="home-dish">' + label + '</div>';
      })).join("");
      html += '<h2>Сегодня по плану недели</h2>' + (dishes || '<p>Нет запланированных блюд.</p>') +
        button('class="home-link" id="homeWeeklyMenu"', "Открыть меню недели");
    }
    const planned = menuItems.filter(i => titleOf(i.recipeId));
    if (planned.length) html += '<h2>' + (weekly ? 'Ручное меню' : 'В меню') + '</h2>' + planned.map(item => {
      const recipe = titleOf(item.recipeId);
      return button('class="home-dish" data-dish="' + esc(recipe.id) + '"', picture(recipe) +
        '<span><strong>' + esc(recipe.title) + '</strong><span>' + esc(menuPortions(item.servings)) + '</span></span>');
    }).join("") + button('class="home-link" id="homeMenu"', "Меню и покупки");
    if (!html) html = '<h2>Что приготовить?</h2>' +
      button('class="home-link" data-home="pantry"', "Подобрать по продуктам дома");
    el("homeToday").innerHTML = html + '<h2>Все рецепты</h2>';
  }
  function book(draft, running) {
    const cats = [...new Set(recipes.map(r => r.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ru"));
    const actions = (running.length === 1 ?
      button('class="home-link" data-resume="' + esc(running[0][0]) + '"', "Продолжить готовку") :
      running.length ? button('class="home-link" data-home="today"', "Выбрать готовку") : "") +
      (draft ? button('class="home-link" id="bookDraft"', "Продолжить черновик") : "") +
      (favoriteIds().size ? button('class="home-link" id="homeFav"', "Избранное") : "");
    el("homeBook").innerHTML = actions +
      '<select aria-label="Раздел книги" id="homeCategory"><option value="">Вся книга · ' + recipeWord(recipes.length) +
      '</option>' + cats.map(cat => '<option>' + esc(cat) + '</option>').join("") + '</select>';
  }

  function choices() {
    const text = nameKey(input.value);
    const offered = [...products].filter(([key]) => !choice.has(key) && (!text || productMatchIndex(key, text) >= 0))
      .sort(([a,x],[b,y]) => Number(b.startsWith(text))-Number(a.startsWith(text)) || y.count - x.count);
    el("homeChoices").innerHTML = offered.slice(0, text ? 8 : choice.size ? 0 : 3).map(([key,row]) =>
      button('data-supply="' + esc(key) + '"', "+ " + esc(row.name))).join("") ||
      (text ? '<span role="status">Нет совпадения. Проверьте название и выбранные продукты.</span>' : "");
    el("homeDone").hidden = !input.value && !input.matches(":focus");
  }
  function pantry(list) {
    products = new Map();
    scores = new Map();
    for (const {recipe} of list) {
      const items = new Map();
      for (const {product} of recipe.ingredients || []) {
        const id = nameKey(product);
        if (!id || items.has(id)) continue;
        items.set(id, product);
        const row = products.get(id) || { name:product, count:0 };
        row.count++;
        products.set(id,row);
      }
      const missing = [...items].filter(([id]) => !choice.has(id)).map(([,name]) => name);
      scores.set(recipe.id, { count:items.size, have:items.size - missing.length, missing });
    }
    for (const id of choice) if (!products.has(id)) choice.delete(id);
    choices();
    const available = kitchen().filter(id => products.has(id));
    el("homeStockList").hidden = !choice.size && !available.length;
    el("homeStockList").querySelector("summary").textContent = choice.size ?
      "Выбрано " + choice.size + " · Изменить" : "Выбрать из кладовой";
    el("homeSelected").innerHTML =
      [...choice].map(id => button('data-without="' + esc(id) + '" aria-label="Убрать ' + esc(products.get(id).name) + '"',
        esc(products.get(id).name) + ' <span aria-hidden="true">×</span>')).join("") +
      (choice.size ? button('id="homeClear" class="home-link"', "Снять выбор") : "") +
      (available.some(id => !choice.has(id)) ? button('id="homeStock" class="home-link"', "Добавить из кладовой") : "");
    const result = choice.size ? list.filter(({recipe:r}) => scores.get(r.id).have > 0).sort((a,b) => {
      const x = scores.get(a.recipe.id), y = scores.get(b.recipe.id);
      return x.missing.length - y.missing.length || y.have - x.have;
    }) : list;
    el("homeCount").textContent = choice.size ? recipeWord(result.length) + " хотя бы с одним из них" : "Все рецепты";
    return result;
  }

  function render(list, query) {
    if (owner !== key()) {
      owner = key();
      for (const id of ["homeBook", "homeToday", "homeSelected", "homeChoices"]) el(id).replaceChildren();
      el("homeStockList").open = false;
      mode = null;
      try { mode = localStorage.getItem(owner); } catch {}
      input.value = "";
      choice.clear();
      kitchen().forEach(name => choice.add(name));
    }
    const narrowed = el("activeFilters").childElementCount > 0;
    const show = !query && !narrowed;
    if (narrowed && !el("homeAll")) {
      const reset = document.createElement("button");
      reset.id = "homeAll";
      reset.type = "button";
      reset.className = "chip";
      reset.textContent = "Вся книга";
      reset.onclick = () => {
        resetRecipeFilters();
        showFirstRecipeResult();
        el("homeModes").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      };
      el("activeFilters").append(reset);
    }
    root.classList.toggle("plain-list", !show);
    display = show;
    if (!show) return list;
    const running = underway();
    const draft = recipeDraft.summary?.();
    if (!modes.includes(mode)) mode = "book";
    root.querySelectorAll("#homeModes button").forEach(n => n.setAttribute("aria-pressed", String(n.dataset.home === mode)));
    root.dataset.mode = mode;
    el("homeToday").hidden = mode !== "today";
    el("homePantry").hidden = mode !== "pantry";
    el("homeBook").hidden = mode !== "book";
    if (mode === "pantry") return pantry(list);
    if (mode === "today") today(running, draft);
    else book(draft, running);
    return list;
  }
  function decorate(li, recipe) {
    if (!display) return;
    if (mode !== "today") {
      li.classList.add("home-entry");
      li.insertAdjacentHTML("afterbegin", picture(recipe));
    }
    if (mode === "pantry" && choice.size) {
      const score = scores.get(recipe.id);
      const note = li.querySelector(".recipe-item-category");
      note.textContent = score.missing.length ? "Есть " + score.have + " из " + score.count +
        ". Ещё " + score.missing.slice(0,2).join(", ") + (score.missing.length > 2 ? " и др." : "") : "Все продукты отмечены. Проверьте количество.";
    }
  }
  function finishInput() {
    input.value = "";
    input.blur();
    root.querySelector(".home-pages").scrollTop = 0;
    renderRecipeList();
    showFirstRecipeResult();
  }
  input.addEventListener("input", choices);
  input.addEventListener("focus", () => {
    choices();
    root.querySelector(".home-pages").scrollTop = 0;
    showFirstRecipeResult();
  });
  // Сохраняем геометрию подсказок до click даже при исчезновении клавиатуры.
  root.addEventListener("mousedown", event => {
    if (input === document.activeElement && event.target.closest("#homeChoices button, #homeDone")) event.preventDefault();
  });
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    confirmProduct();
  });
  function confirmProduct() {
    const options = el("homeChoices").querySelectorAll("[data-supply]");
    const exact = [...options].find(n => n.dataset.supply === nameKey(input.value));
    if (exact || (input.value.trim() && options.length === 1)) (exact || options[0]).click();
    else if (!input.value.trim()) finishInput();
    else if (options.length) {
      input.focus();
      if (el("homeChoices").querySelector("[role=status]")) return;
      el("homeChoices").insertAdjacentHTML("beforeend", '<span role="status">Выберите один продукт из списка.</span>');
    }
  }
  root.addEventListener("change", event => {
    if (event.target.id === "homeCategory" && event.target.value) {
      activeCategory = event.target.value;
      renderFiltersAndList();
      showFirstRecipeResult();
      el("activeFilters").firstElementChild?.focus({preventScroll:true});
    }
  });
  root.addEventListener("click", event => {
    const b = event.target.closest("button");
    if (!b || b.closest("#recipeList")) return;
    if (owner !== key()) { renderRecipesView(); return; }
    const d = b.dataset;
    if (d.home) {
      mode = d.home;
      root.querySelector(".home-pages").scrollTop = 0;
      try { localStorage.setItem(owner, mode); } catch {}
      renderRecipeList();
      showFirstRecipeResult();
      if (!b.isConnected || b.closest("[hidden]")) el("homeModes").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    } else if (d.resume || d.dish) {
      const recipe = titleOf(d.resume || d.dish);
      if (!recipe) return renderRecipesView();
      let servings = null, target = null;
      if (d.resume) {
        const s = cookState(recipe.id);
        if (s.finished || !s.session) return renderRecipesView();
      } else if (d.weeklyBatch) {
        const weekly = weeklyTodayData();
        const batch = weekly?.plan.batches.find(item => item.id === d.weeklyBatch && item.recipeId === recipe.id);
        if (!batch) return renderRecipesView();
        if (weeklyPlanner.staleBatches({ batches: [batch] }, recipes).length) return openMenuMode("week");
        servings = batch.status === "cooked" && batch.actualServings > 0 ? batch.actualServings : batch.servings;
        if (batch.status === "planned") target = weeklyPlanner.cookTarget(weekly.plan, batch);
      } else {
        servings = menuItems.find(item => item.recipeId === recipe.id)?.servings;
        target = dailyCookTarget(recipe.id);
      }
      const selector = '[data-recipe-id="' + CSS.escape(String(recipe.id)) + '"]';
      let match = el("recipeList").querySelector(selector);
      if (!match) { resetRecipeFilters(); match = el("recipeList").querySelector(selector); }
      if (!match) return;
      match.click();
      if (d.resume) { el("cookBtn").focus({preventScroll:true}); openCookMode(recipe); }
      else if (Number(servings) > 0) setRecipeScaleForServings(recipe.id, Number(servings), target);
    } else if (b.id === "homeDraft" || b.id === "bookDraft") recipeDraft.resume();
    else if (b.id === "homeMenu") openMenuMode("today");
    else if (b.id === "homeWeeklyMenu") openMenuMode("week");
    else if (b.id === "homeFav") {
      onlyFavorites = true;
      renderFiltersAndList();
      showFirstRecipeResult();
      el("activeFilters").firstElementChild?.focus({preventScroll:true});
    } else if (b.id === "homeDone") confirmProduct();
    else {
      if (d.supply) choice.add(d.supply);
      if (d.without) choice.delete(d.without);
      if (b.id === "homeClear") choice.clear();
      if (b.id === "homeStock") kitchen().forEach(id => choice.add(id));
      if (d.supply || b.id === "homeClear") el("homeStockList").open = false;
      finishInput();
      if (d.supply || d.without || b.id === "homeStock") {
        const target = el("homeCount");
        target.tabIndex = -1;
        target.focus({preventScroll:true});
        if (target.getBoundingClientRect().bottom > innerHeight - (isMobile() ? 130 : 50)) target.scrollIntoView({block:"center"});
      }
    }
  });
  function update(postponed = false) {
    if (activeView !== "recipes" || cook || visibleModals().length || input === document.activeElement) return;
    if (postponed) {
      mode = "today";
      searchQuery = el("searchInput").value = "";
      resetRecipeFilters();
      showFirstRecipeResult();
    } else {
      const focused = document.activeElement.id;
      renderRecipeList();
      if (focused === "homeDraft" || focused === "bookDraft") (el(focused) || el("addRecipeBtn")).focus({preventScroll:true});
    }
  }
  window.addEventListener("recipe-draft-change", e => setTimeout(() => update(e.detail?.postponed),0));
  window.addEventListener("storage", event => {
    if (event.key === cookStorageKey() || /^recipes\.(newDraft|reviewDraft)/.test(event.key || "")) update();
  });
  return {render, decorate};
})();
