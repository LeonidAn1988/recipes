// Калькулятор чистого выхода в карточке рецепта.
//
// Пользователь говорит, сколько у него есть одного продукта (обычно ещё
// неочищенного — «2 кг камбалы») или сколько нужно порций. Считаем чистый
// вес после очистки, коэффициент к рецепту и пересчитываем остальные
// ингредиенты: сколько нужно чистого веса и сколько взять до очистки.
//
// Количества в рецепте — чистый вес (нетто); отходы — процент от веса до
// очистки (см. ingredientWaste в nutrition.js).

let yieldState = { recipeId: null, base: null, amount: "", unit: "1000", mode: "gross" };

function initYieldUi() {
  el("yieldBase").addEventListener("change", e => {
    yieldState.base = e.target.value;
    syncYieldControls();
    computeYield();
  });
  el("yieldAmount").addEventListener("input", e => {
    yieldState.amount = e.target.value;
    computeYield();
  });
  el("yieldUnit").addEventListener("change", e => {
    yieldState.unit = e.target.value;
    computeYield();
  });
  document.querySelectorAll('input[name="yieldState"]').forEach(radio => {
    radio.addEventListener("change", e => {
      yieldState.mode = e.target.value;
      computeYield();
    });
  });
  el("yieldWaste").addEventListener("change", e => {
    setIngredientWaste(Number(yieldState.base), e.target.value);
  });
  el("wasteSave").addEventListener("click",saveFamilyWaste);
  el("wasteReset").addEventListener("click",resetPersonalWaste);
  window.addEventListener("storage",e=>{
    if((e.key===STORAGE_KEYS.recipes || e.key===null) && yieldState.wasteDraft) {
      const current=readJson(STORAGE_KEYS.recipes,DEFAULT_RECIPES)?.find(r=>r.id===yieldState.recipeId);
      if(!current || wasteStamp(current)!==yieldState.wasteDraft.stamp) {
        yieldState.wasteDraft.stale=true;
        updateWasteScope();
      }
    }
  });
  el("yieldToMenuBtn").addEventListener("click", addYieldToMenu);
  el("yieldCookBtn").addEventListener("click", () => {
    const recipe = yieldRecipe();
    if (recipe && activeYieldFactor(recipe) !== null) openCookMode(recipe);
  });
}

function yieldOriginal() {
  return recipes.find(r => r.id === yieldState.recipeId);
}

function wasteStamp(recipe) {
  return JSON.stringify([recipe.id,recipe.updatedAt,recipe.ingredientVersionId,recipe.ingredients,recipe.yieldGrams,recipe.servings]);
}

// Норму потерь выбирают для конкретной разделки. Изменяем копию состава,
// которую затем замораживает сеанс готовки. В книге правки пока нет.
function personalYield(recipe) {
  const draft=yieldState.wasteDraft;
  if(!draft || recipe?.id!==yieldState.recipeId || draft.owner!==currentMemberId() ||
     draft.stamp!==wasteStamp(recipe))return recipe;
  return {...recipe,ingredients:recipe.ingredients.map((ing,i)=>{
    if(!Object.hasOwn(draft.changes,i))return ing;
    const value=draft.changes[i];
    const next={...ing,waste:value};
    if(value===clampWaste(findProduct(ing.product)?.waste||0))delete next.waste;
    return next;
  })};
}

function yieldRecipe() {
  return personalYield(yieldOriginal());
}

// Вызывается из renderDetail. Состояние калькулятора сбрасывается только при
// смене рецепта — иначе любое перерисовывание списка стирало бы ввод.
function renderYield(recipe) {
  if (recipe.id !== yieldState.recipeId) {
    yieldState = { recipeId: recipe.id, base: defaultYieldBase(recipe), amount: "", unit: "1000", mode: "gross" };
  }
  if(yieldState.wasteDraft && yieldState.wasteDraft.owner!==currentMemberId())delete yieldState.wasteDraft;
  updateWasteScope();
  el("wasteError").hidden=true;
  fillYieldBaseOptions(personalYield(recipe));
  el("yieldAmount").value = yieldState.amount;
  el("yieldUnit").value = yieldState.unit;
  document.querySelectorAll('input[name="yieldState"]').forEach(r => { r.checked = r.value === yieldState.mode; });
  syncYieldControls();
  computeYield();
}

// Один коэффициент используется калькулятором, режимом готовки и меню.
// Незаполненное/некорректное поле и другой выбранный рецепт не задают закладку.
function activeYieldFactor(recipe, calculation = null) {
  if (!recipe || recipe.id !== yieldState.recipeId || yieldState.base === null) return null;
  if(!calculation)recipe=personalYield(recipe);
  const amount = Number(yieldState.amount);
  if (!(amount > 0) || !Number.isFinite(amount)) return null;

  const { rows, total } = calculation || calcRecipe(recipe);
  const servings = parseServings(recipe.servings);
  let factor;
  if (yieldState.base === "servings") {
    factor = amount / servings;
  } else {
    const base = yieldProducts(recipe, rows).find(product => product.key === yieldState.base);
    if (!base) return null;
    const have = amount * Number(yieldState.unit);
    factor = have / (yieldState.mode === "gross" ? base.gross : base.grams);
  }
  return factor > 0 && Number.isFinite(factor * Math.max(1, total.grams, total.yieldGrams, servings))
    ? factor : null;
}

// Открытие из меню задаёт закладку и конкретное блюдо/партию для записи
// результата. Выбор сохраняется только до начала сеанса готовки.
function setRecipeScaleForServings(recipeId, servings, menuTarget = null) {
  const recipe = recipes.find(item => item.id === recipeId);
  if (!recipe || recipeId !== selectedId || !(parseServings(recipe.servings) > 0) ||
      !(servings > 0) || !Number.isFinite(servings)) return false;
  yieldState = { recipeId, base: "servings", amount: String(servings), unit: "1000", mode: "gross",
    menuTarget: menuTarget?.recipeId === recipeId ? structuredClone(menuTarget) : null };
  renderYield(recipe);
  el("yieldDetails").open = true;
  return activeYieldFactor(recipe) !== null;
}

function activeCookTarget(recipeId) {
  return recipeId === yieldState.recipeId && yieldState.menuTarget
    ? structuredClone(yieldState.menuTarget) : null;
}

function clearCookMenuTarget() {
  delete yieldState.menuTarget;
}

function cookTargetMatches(a, b) {
  return a && b && JSON.stringify(a) === JSON.stringify(b);
}

// Дневник предлагает привязать результат к существующей записи меню.
// При самостоятельной готовке пользователь видит доступные варианты;
// при нескольких подходящих партиях ничего не выбираем за него.
function cookMenuTargetOptions(recipe, run) {
  const options = [];
  const daily = typeof dailyCookTarget === "function" ? dailyCookTarget(recipe.id, { allowCreate: true }) : null;
  if (daily) {
    const count = daily.expected?.servings;
    const otherActual = daily.expected?.actualCookId && daily.expected.actualCookId !== run.id;
    options.push({
      target: daily,
      label: daily.create ? "Добавить фактическую готовку в меню дня"
        : `Меню на день · ${formatPortionCount(count)} порц.${otherActual ? " · заменить прежний фактический состав" : ""}`,
      selected: false
    });
  }
  if (typeof weeklyPlannerUi !== "undefined" && typeof weeklyPlannerUi.cookTargets === "function") {
    for (const option of weeklyPlannerUi.cookTargets(recipe.id, run.id)) {
      options.push({ ...option, selected: false });
    }
  }
  const available = options.filter(({ target }) => !target.create &&
    (!target.expected?.actualCookId || target.expected.actualCookId === run.id));
  const explicit = available.find(option => cookTargetMatches(option.target, run.menuTarget));
  if (explicit) explicit.selected = true;
  else if (!run.menuTarget && available.length === 1) {
    const option = available[0];
    const count = option.target.expected?.servings ?? option.target.servings;
    if (Number.isFinite(count) && Number.isFinite(run.plannedServings) &&
      Math.abs(count - run.plannedServings) <= 1e-8 * Math.max(1, count)) option.selected = true;
  }
  return options;
}

function applyCookActualToMenus(recipe, entry, targets) {
  const applied = [], failures = [];
  const actual = publicCookActual(entry.actualNutrition);
  if (!targets.length) return { applied, failures };
  if (!actual || actual.recipeId !== recipe.id || actual.cookId !== entry.id || !(actual.servings > 0)) {
    return { applied, failures: ["Укажите фактическое количество порций для расчёта меню."] };
  }
  const multipleWeeks = targets.filter(target => target?.kind === "week").length > 1;
  if (multipleWeeks) failures.push("Выберите одну партию недельного меню для этой готовки.");
  for (const target of targets) {
    if (!target || target.recipeId !== recipe.id || (multipleWeeks && target.kind === "week")) continue;
    let result, label;
    try {
      if (target.kind === "day") {
        label = "Меню на день";
        result = attachDailyCookActual(target, actual);
      } else if (target.kind === "week") {
        label = "Меню на неделю";
        result = weeklyPlannerUi.attachCookResult(target, actual);
      } else continue;
    } catch (error) {
      console.warn("Не удалось учесть фактическую готовку в меню", error);
      result = { ok: false };
    }
    if (result?.ok) applied.push(label);
    else failures.push(result?.error || `${label}: не удалось сохранить фактический состав. Можно повторить из дневника готовки.`);
  }
  return { applied, failures };
}

// Запас продукта один на все шаги. Для расчёта до очистки складываем
// нужный вес каждой части отдельно: у них могут быть разные отходы.
function yieldProducts(recipe, rows) {
  const products = new Map();
  (recipe.ingredients || []).forEach((ing, i) => {
    const grams = rows[i].grams;
    if (!(grams > 0)) return;
    const name = ing.product;
    const base = products.get(name) || {
      name, product: findProduct(name), key: String(i), indices: new Set(), grams: 0, gross: 0
    };
    base.indices.add(i);
    base.grams += grams;
    base.gross += grossFromNet(grams, ingredientWaste(ing, base.product));
    products.set(name, base);
  });
  return [...products.values()];
}

// По умолчанию считаем от главного продукта, который чистят: самого
// тяжёлого среди ингредиентов с отходами (рыба, мясо, овощи) — его обычно
// и покупают «грязным». Если отходов нет — от порций.
function defaultYieldBase(recipe) {
  const { rows } = calcRecipe(recipe);
  const bases = yieldProducts(recipe, rows);
  let best = null;
  for (const base of bases) {
    if (base.gross > base.grams && (!best || base.grams > best.grams)) best = base;
  }
  if (best) return best.key;
  if (parseServings(recipe.servings) > 0) return "servings";
  return bases[0]?.key ?? "servings";
}

function fillYieldBaseOptions(recipe) {
  const select = el("yieldBase");
  select.innerHTML = "";
  const { rows } = calcRecipe(recipe);
  const servings = parseServings(recipe.servings);

  if (servings > 0) {
    select.appendChild(new Option(`Порций (в рецепте ${servings})`, "servings"));
  }
  for (const base of yieldProducts(recipe, rows)) {
    select.appendChild(new Option(`${base.name} — в рецепте ${formatQuantity(base.product, base.grams)}`, base.key));
  }

  if (![...select.options].some(o => o.value === yieldState.base)) {
    yieldState.base = select.options.length ? select.options[0].value : null;
  }
  select.value = yieldState.base;
  el("yieldSection").classList.toggle("hidden", select.options.length === 0);
}

function syncYieldControls() {
  const byServings = yieldState.base === "servings";
  el("yieldUnit").classList.toggle("hidden", byServings);
  el("yieldUnitServings").classList.toggle("hidden", !byServings);
  el("yieldAmount").placeholder = byServings ? "например, 10" : "например, 2";
  el("yieldDirtyWrap").classList.toggle("hidden", byServings);
}

function kg(grams) {
  if (grams >= 1000) return `${ruNum(grams / 1000, 2)} кг`;
  if (grams > 0 && grams < 0.1) return `${grams.toLocaleString("ru-RU", { maximumSignificantDigits: 3 })} г`;
  return `${ruNum(grams, grams < 10 ? 1 : 0)} г`;
}

function ruNum(n, digits = 1) {
  return Number(n).toLocaleString("ru-RU", { maximumFractionDigits: digits });
}

// Количество в той мере, что и в рецепте: «3 шт (270 г)», «4,5 ст.л.».
function scaledAmountLabel(ing, factor, netGrams) {
  if (ing.unit === "по вкусу") return "по вкусу";
  const amount = (Number(ing.amount) || 0) * factor;
  if (!(amount > 0) || !ing.unit) return "не указано";
  if (netGrams <= 0) return `${formatAmount(amount)} ${ing.unit}`;
  if (["г", "мл", "кг", "л"].includes(ing.unit)) {
    const text = amount < 0.01 ? amount.toLocaleString("ru-RU", { maximumSignificantDigits: 3 })
      : ruNum(amount, amount < 1 ? 3 : 2);
    return `${text} ${ing.unit}`;
  }
  return `${formatAmount(amount)} ${ing.unit} (${kg(netGrams)})`;
}

function computeYield({ amountsOnly = false } = {}) {
  const recipe = yieldRecipe();
  const resultEl = el("yieldResult");
  const hideResult = () => {
    resultEl.classList.add("hidden");
    if (recipe) renderRecipeMenuAction(recipe.id);
  };
  if (!recipe || yieldState.base === null) {
    hideResult();
    return;
  }

  const { rows, total } = calcRecipe(recipe);
  const servings = parseServings(recipe.servings);
  const amount = Number(yieldState.amount);
  const byServings = yieldState.base === "servings";

  let base = null;
  if (!byServings) {
    base = yieldProducts(recipe, rows).find(p => p.key === yieldState.base);
    if (!base) {
      hideResult();
      return;
    }
    // У повторяющихся продуктов отходы меняют в строках таблицы.
    el("yieldWaste").closest("label").classList.toggle("hidden", base.indices.size > 1);
    el("yieldWaste").value = ingredientWaste(recipe.ingredients[Number(base.key)], base.product);
  }

  const factor = activeYieldFactor(recipe, { rows, total });
  if (factor === null) {
    hideResult();
    return;
  }

  let summary;
  if (byServings) {
    summary = `Порций — ${formatPortionCount(amount)}. Коэффициент к рецепту — ${ruNum(factor, 3)}.`;
  } else {
    const waste = (1 - base.grams / base.gross) * 100;
    const have = amount * Number(yieldState.unit);
    const net = factor * base.grams;

    summary = yieldState.mode === "gross" && waste > 0
      ? `Из ${kg(have)} после очистки (отходы ${ruNum(waste)} %) останется ${kg(net)} чистого веса. `
      : `Чистого веса — ${kg(net)}. `;
    summary += `В рецепте ${kg(base.grams)}. Коэффициент к рецепту — ${ruNum(factor, 3)}.`;
    if (servings > 0) {
      const out = servings * factor;
      summary += ` Порций ≈ ${formatPortionCount(out)}.`;
    }
  }
  const missingWeights = rows.some((r, i) => !(r.grams > 0) && recipe.ingredients[i].unit !== "по вкусу");
  summary += missingWeights ? ` Учтённый вес — ${kg(total.grams * factor)}. Часть продуктов без веса.`
    : ` Учтено в блюде — ${kg(total.grams * factor)} чистого веса.`;
  if (total.yieldMeasured || (total.method !== "raw" && !missingWeights)) {
    summary += ` Готового блюда ${total.yieldMeasured ? "— " : "≈ "}${kg(total.yieldGrams * factor)}.`;
  }
  if (typeof cookWeights !== "undefined" && typeof cookOwner==="function") {
    const model=cookWeights.suggestion(recipe,scaleRecipe(recipe,factor));
    if (model?.grams) summary+=" "+cookWeights.summary(model)+" Прогноз можно выбрать при завершении готовки.";
  }
  el("yieldSummary").textContent = summary;

  renderYieldTable(recipe, rows, factor, base, amountsOnly);
  renderYieldNutrition(recipe, factor);

  const btn = el("yieldToMenuBtn");
  btn.classList.toggle("hidden", !(servings > 0));
  btn.disabled = false;
  if (servings > 0) {
    const count = byServings ? amount : servings * factor;
    btn.textContent = `Добавить в меню: ${formatPortionCount(count)} порц.`;
    btn.dataset.servings = String(count);
  }
  const state = cookState(recipe.id);
  el("yieldCookBtn").textContent = !state.finished && (state.session || state.steps.length || state.ings.length)
    ? "Продолжить начатую готовку" : "Готовить эту закладку";
  resultEl.classList.remove("hidden");
  renderRecipeMenuAction(recipe.id);
}

function renderYieldNutrition(recipe, factor) {
  const container = el("yieldNutritionSummary");
  const note = el("yieldNutritionNote");
  container.replaceChildren();
  const { total } = calcRecipe(scaleRecipe(recipe, factor));
  const partial = !total.complete && total.hasMeasuredIngredients && recipe.nutritionReview?.status !== "needs-review";
  const columns = [
    { data: total, title: "Вся пересчитанная закладка" },
    { data: total.perServing, title: "На порцию" },
    { data: total.per100g, title: "На 100 г" }
  ];
  columns.forEach(({ data, title }, index) => {
    if (!data) return;
    const showPartial = partial && (index !== 2 || total.yieldMeasured);
    const showFiber = Number.isFinite(data.fiber) || data.fiberKnown > 0;
    if (total.complete || showPartial || showFiber) {
      container.appendChild(nutritionCard(showPartial ? `Учтено: ${title.toLowerCase()}` : title, data,
        { fiberOnly: !total.complete && !showPartial }));
    }
  });
  note.textContent = total.referenceInvalid
    ? "Справочный расчёт готового компонента недоступен для этой закладки."
    : !total.complete
      ? "Пищевая ценность рассчитана частично. Проверьте данные в исходном рецепте."
      : !total.fiberComplete
        ? "Расчёт пищевых волокон неполный. Проверьте данные в исходном рецепте."
      : total.yieldMeasured
        ? factor === 1 ? "Для расчёта на 100 г взят выход из рецепта."
          : "Для расчёта на 100 г выход из рецепта пересчитан пропорционально закладке."
        : "Расчёт на 100 г основан на оценке выхода блюда.";
  note.classList.toggle("hidden", !note.textContent);
}

function renderYieldTable(recipe, rows, factor, base, amountsOnly) {
  const tbody = el("yieldTable");
  const reuse = amountsOnly && tbody.rows.length === rows.length;
  if (!reuse) tbody.replaceChildren();

  recipe.ingredients.forEach((ing, i) => {
    const product = findProduct(ing.product);
    const net = rows[i].grams * factor;
    const waste = ingredientWaste(ing, product);
    const initial = scaledAmountLabel(ing, factor, net);
    const netText = ing.discardedGrams == null ? initial
      : initial + " · в блюде " + formatAmount(rows[i].retainedGrams * factor) + " г";
    const grossText = net > 0 && waste > 0 ? formatQuantity(product, grossFromNet(net, waste)) : initial;
    const grossClass = "num" + (waste > 0 ? " yield-gross" : " muted");

    // change срабатывает до перехода фокуса в соседнее поле отходов.
    // Не удаляем это поле из DOM во время пересчёта.
    if (reuse) {
      const cells = tbody.rows[i].cells;
      cells[1].textContent = netText;
      const input = cells[2].querySelector("input");
      if (input) input.value = waste;
      cells[3].textContent = grossText;
      cells[3].className = grossClass;
      return;
    }

    const nameCell = document.createElement("span");
    nameCell.textContent = ing.product;
    if (base?.indices.has(i)) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "есть";
      nameCell.append(" ", tag);
    }

    let wasteNode;
    if (net > 0) {
      wasteNode = document.createElement("span");
      wasteNode.className = "yield-waste-cell";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.max = "95";
      input.step = "any";
      input.inputMode = "decimal";
      input.value = waste;
      input.setAttribute("aria-label", `Отходы для «${ing.product}», %`);
      input.addEventListener("change", () => setIngredientWaste(i, input.value));
      wasteNode.append(input, " %");
    } else {
      wasteNode = document.createTextNode("—");
    }

    const tr = buildRow([
      { node: nameCell },
      { text: netText, cls: "num" },
      { node: wasteNode, cls: "num" },
      { text: grossText, cls: grossClass }
    ]);
    // Подписи для карточного вида на телефоне, где шапки таблицы нет.
    ["", "чистый вес", "отходы", "взять"].forEach((label, k) => { tr.cells[k].dataset.label = label; });
    tbody.appendChild(tr);
  });
}

function updateWasteScope() {
  const draft=yieldState.wasteDraft;
  const recipe=yieldOriginal();
  const stale=draft && (!recipe || draft.stale || draft.stamp!==wasteStamp(recipe));
  el("wasteButtons").hidden=!draft;
  el("wasteSave").disabled=!!stale;
  el("wasteScope").textContent=stale ?
    "Рецепт уже изменён. Сохранение остановлено. Верните свежий состав и сверьте свои проценты." :
    !draft ? "Процент отходов можно изменить для этой готовки. Общий рецепт останется прежним." :
    "Только для этой готовки · "+Object.entries(draft.changes).map(([i,v])=>recipe.ingredients[i].product+" "+ruNum(v,3)+" %").join(", ")+".";
}

function setIngredientWaste(index, value) {
  const original=yieldOriginal();
  const ing=original?.ingredients[index];
  if(!ing)return;
  const waste=Number(String(value).replace(",","."));
  const error=el("wasteError");
  if(!String(value).trim() || !Number.isFinite(waste) || waste<0 || waste>95) {
    const last=ingredientWaste(yieldRecipe().ingredients[index],findProduct(ing.product));
    error.textContent=ing.product+" · допустимо от 0 до 95 %. Оставили прежнее значение "+ruNum(last,3)+" %.";
    error.hidden=false;
    computeYield({amountsOnly:true});
    return;
  }
  error.hidden=true;
  const draft=yieldState.wasteDraft ||= {stamp:wasteStamp(original),owner:currentMemberId(),changes:{}};
  if(draft.owner!==currentMemberId() || draft.stamp!==wasteStamp(original))return updateWasteScope();
  if(waste===ingredientWaste(ing,findProduct(ing.product)))delete draft.changes[index];
  else draft.changes[index]=waste;
  if(!Object.keys(draft.changes).length)delete yieldState.wasteDraft;
  updateWasteScope();
  computeYield({amountsOnly:true});
}

function resetPersonalWaste() {
  const current=loadRecipes();
  if(bookReadIssues(["recipes"]).length)return;
  recipes=current;
  delete yieldState.wasteDraft;
  if(yieldOriginal())renderYield(yieldOriginal());
  else renderDetail();
}

function saveFamilyWaste() {
  const draft=yieldState.wasteDraft, recipe=yieldOriginal();
  if(!draft || !recipe || draft.stale || draft.owner!==currentMemberId() || draft.stamp!==wasteStamp(recipe))return updateWasteScope();
  const details=Object.entries(draft.changes).map(([i,n])=>{
    const ing=recipe.ingredients[i];
    return ing.product+" · "+ingredientWaste(ing,findProduct(ing.product))+" % → "+n+" %";
  });
  if(!confirm("Сохранить для всей семьи новые проценты отходов в рецепте «"+recipe.title+"»?\n"+
    details.join("\n")+"\nПредыдущий состав останется в истории. Начатые готовки не изменятся."))return;
  // После подтверждения снова читаем книгу, сохраняя встречные изменения других блюд.
  const current=loadRecipes();
  const fresh=current.find(r=>r.id===recipe.id);
  if(!fresh || draft.stamp!==wasteStamp(fresh) || draft.owner!==currentMemberId() || bookReadIssues(["recipes"]).length) {
    draft.stale=true;
    return updateWasteScope();
  }
  const next=current.map(r=>r===fresh?withIngredientVersion(r,{...personalYield(r),updatedAt:new Date().toISOString()}):r);
  if(!saveRecipes(next))return;
  recipes=next;
  delete yieldState.wasteDraft;
  renderDetail();
  el("wasteScope").textContent="Проценты отходов сохранены в общем рецепте. Прежний состав доступен в истории.";
  el("wasteScope").scrollIntoView({block:"nearest"});
}

function addYieldToMenu() {
  const recipe = yieldRecipe();
  const factor = activeYieldFactor(recipe);
  const servings = factor === null ? 0 : parseServings(recipe.servings) * factor;
  if (!recipe || !(servings > 0)) return;

  if (!addRecipeToMenu(recipe.id, servings)) return;

  const btn = el("yieldToMenuBtn");
  btn.textContent = "Добавлено в меню ✓";
  btn.disabled = true;
}
