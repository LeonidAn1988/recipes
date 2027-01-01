// Секундомер ведёт один активный шаг. Фоновая вкладка и заблокированный
// экран не прерывают отсчёт. Выход из режима готовки ставит его на паузу.
function startCookSession(recipe, factor = 1, menuTarget = null) {
  const steps = (recipe.steps || []).map(({ image, ...step }) => step);
  const scaled = factor > 0 && Number.isFinite(factor) && factor !== 1;
  const plan = scaled ? scaleRecipe(recipe, factor) : recipe;
  const baseServings = parseServings(recipe.servings) || null;
  const nutritionPlan = typeof recipeAudit !== "undefined" && typeof recipeAudit.inspect === "function"
    ? cookNutritionPlan(recipeAudit.inspect(plan)) : null;
  return {
    id: newId("cook"), since: Date.now(), spent: Array(Math.max(1, steps.length)).fill(0),
    steps, base: structuredClone(recipe.ingredients), baseYield: recipe.yieldGrams ?? null,
    ingredients: structuredClone(plan.ingredients),
    method: recipe.method || "raw", nutritionBasis: recipe.nutritionBasis ?? null,
    preparedComponent: recipe.preparedComponent ? structuredClone(recipe.preparedComponent) : null,
    nutritionReview: recipe.nutritionReview?.status ? { status: recipe.nutritionReview.status } : null,
    ...(nutritionPlan ? { nutritionPlan } : {}),
    baseServings, plannedServings: baseServings ? baseServings * (scaled ? factor : 1) : null,
    ...(scaled ? { scaleFactor: factor, planned: structuredClone(plan.ingredients) } : {}),
    ...(menuTarget ? { menuTarget: structuredClone(menuTarget) } : {}),
    used: {}
  };
}

// Сохраняем исходную сверку отдельно от факта, который передаём в меню.
// При копировании дневника выбираем только поля таблицы и её источник.
function cookNutritionPlan({ basis, mode, ref, calculated, uncertain }) {
  return {
    basis, mode, uncertain,
    calculated: cookFiniteFields(calculated, COOK_NUTRIENTS),
    ref: ref ? { basis: ref.basis, carbMode: ref.carbMode, source: ref.source,
      ...cookFiniteFields(ref, COOK_NUTRIENTS) } : null
  };
}

function validCookNutritionPlan(plan) {
  return bookObject(plan) && ["serving", "100g"].includes(plan.basis) &&
    ["available", "total"].includes(plan.mode) && typeof plan.uncertain === "boolean" &&
    bookObject(plan.calculated) && COOK_NUTRIENTS.every(key => {
      const n = plan.calculated[key];
      return n === null || Number.isFinite(n) && n >= 0;
    }) &&
    (plan.ref === null || validAuthorFacts(plan.ref) &&
      plan.ref.basis === plan.basis && plan.ref.carbMode === plan.mode);
}

function validCookPlan(run) {
  const positiveOrUnknown = n => n == null || Number.isFinite(n) && n > 0;
  return [run.plannedServings, run.baseServings, run.actualServings, run.actualYieldGrams].every(positiveOrUnknown) &&
    positiveOrUnknown(run.predictedYieldGrams) && !(run.predictedYieldGrams && run.actualYieldGrams) &&
    (run.weighing == null || cookWeights.validWeight(run.weighing,run.actualYieldGrams)) &&
    (run.nutritionPlan == null || validCookNutritionPlan(run.nutritionPlan)) &&
    (run.scaleFactor == null || Number.isFinite(run.scaleFactor) && run.scaleFactor > 0 && Array.isArray(run.planned));
}

function validCookSession(run) {
  return run && typeof run.id === "string" && Array.isArray(run.spent) &&
    run.spent.every(t => Number.isFinite(t) && t >= 0) && (run.since === null || Number.isFinite(run.since)) &&
    Array.isArray(run.steps) && run.spent.length === Math.max(1, run.steps.length) &&
    Array.isArray(run.base) && Array.isArray(run.ingredients) && validCookPlan(run) &&
    run.used && typeof run.used === "object";
}

function cookDuration(ms) {
  const sec = Math.floor(ms / 1000);
  const fields = [Math.floor(sec / 60) % 60, sec % 60];
  if (sec >= 3600) fields.unshift(Math.floor(sec / 3600));
  return fields.map(v => String(v).padStart(2, "0")).join(":");
}

function totalCookTime(run) {
  return run.spent.reduce((sum, t) => sum + t, 0);
}

function settleCookTime() {
  const state = structuredClone(cook.state);
  const run = state.session;
  run.stoppedAt = Date.now();
  if (run.since != null) run.spent[state.step] += Math.max(0, run.stoppedAt - run.since);
  run.since = null;
  return state;
}

function updateCookWatch() {
  if (!cook || cook.review) return;
  const run = cook.state.session;
  const paused = run.since == null;
  const elapsed = paused ? 0 : Math.max(0, Date.now() - run.since);
  const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  set(el("cookTimeLabel"), paused ? "Пауза" : "Всего");
  const total = totalCookTime(run) + elapsed;
  set(el("cookTotal"), cookDuration(total));
  el("cookWatch").classList.toggle("long-time", total >= 3600000 && run.steps.length > 0 && !onLastStep());
  el("cookStepWatch").hidden = !run.steps.length;
  set(el("cookStepLabel"), `Шаг ${cook.step + 1}`);
  set(el("cookElapsed"), cookDuration(run.spent[cook.step] + elapsed));
  const button = el("cookWatch").querySelector('[data-cook="pause"]');
  set(button, paused ? "Продолжить" : "Пауза");
  const label = paused ? "Продолжить отсчёт времени готовки" : "Пауза секундомера готовки";
  if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
  el("cookMode").classList.toggle("cook-paused", paused);
  const rest = el("cookBody").querySelector('[data-cook="rest-pause"]');
  if (rest) set(rest, paused ? "Продолжить готовку" : "Пауза готовки");
}

function toggleCookWatch() {
  if (!cook || cook.review) return;
  const state = settleCookTime();
  if (cook.state.session.since == null) state.session.since = state.session.stoppedAt;
  delete state.session.autoResume;
  if (!commitCook(state)) return;
  updateCookWatch();
  announce(state.session.since == null ? "Отсчёт на паузе" : "Отсчёт продолжен");
}

// При замене или удалении переиндексируем галочки соседних одинаковых продуктов.
// У добавленного прямо на шаге продукта еще нет упоминания в тексте рецепта.
function applyCookIngredient(index, ingredient) {
  const state = structuredClone(cook.state);
  const run = state.session;
  const list = run.ingredients;
  const before = cookIngredientKeys(list);
  const adding = index == null;
  const replaced = !adding && ingredient && ingredient.product !== list[index].product;
  const removedPart = !adding && ingredient && portionAt(list[index], run.steps[cook.step]) &&
    !portionAt(ingredient, run.steps[cook.step]);
  if (adding) {
    index = list.length;
    list.push(ingredient);
  } else if (ingredient) list[index] = ingredient;
  else list.splice(index, 1);
  const remap = items => items.filter(i => i !== index || (ingredient && !replaced))
    .map(i => !ingredient && i > index ? i - 1 : i);
  const keys = cookIngredientKeys(list);
  state.ings = remap(before.flatMap((k, i) => state.ings.includes(k) ? [i] : [])).map(i => keys[i]);
  for (const step of Object.keys(run.used)) run.used[step] = remap(run.used[step]);
  if (removedPart && run.used[cook.step]) run.used[cook.step] = run.used[cook.step].filter(i => i !== index);
  if (adding || replaced) {
    // Сохраняем связь в самом составе, чтобы она пережила возврат версии.
    // При перестановке шагов связь следует за инструкцией, а не за номером.
    const uses = run.steps.filter((step, i) => (cook.tab !== "ings" && i === cook.step) ||
      (replaced && stepIngredientIndices(step, cook.recipe.ingredients).includes(index)));
    if (uses.length) ingredient.cookUses = [...new Set(uses.map(s => s.text))];
    else delete ingredient.cookUses;
  }
  // После правки состава прежний замер выхода уже нельзя считать фактическим.
  if (!sameCookIngredients(cook.state.session.ingredients, list)) {
    run.actualYieldGrams = null;
    delete run.weighing;
    delete run.predictedYieldGrams;
  }
  if (!commitCook(state)) return false;
  // В альбомном виде список продуктов и инструкция прокручиваются отдельно.
  const body = el("cookBody");
  const panels = () => [body, ...body.querySelectorAll(".cook-table > *")];
  const offsets = panels().map(panel => panel.scrollTop);
  renderCook();
  panels().forEach((panel, i) => { panel.scrollTop = offsets[i] || 0; });
  const target = body.querySelector(`[data-cook="edit"][data-index="${index}"]`) || body.querySelector('[data-cook="add"]');
  el("cookIngredientEditor").addEventListener("close", () => {
    target.focus({ preventScroll: true });
    (target.closest(".cook-ings > li") || target).scrollIntoView({ block: "nearest" });
    if (removedPart) announce(`${ingredient.product}. Убрано только с этого шага. Осталось ${ingredientLabel(ingredient)}.`);
    else announce(ingredient ? `${ingredient.product}, ${ingredientLabel(ingredient)}. Изменено для этой готовки.` : "Продукт убран.");
  }, { once: true });
  return true;
}

function ingredientChanges(before, after) {
  const keys = cookIngredientKeys(before);
  const currentKeys = cookIngredientKeys(after);
  const describe = item => ingredientLabel(item) + (item.discardedGrams == null ? "" :
    " (вне блюда " + formatAmount(item.discardedGrams) + " г)");
  const changes = [];
  after.forEach((item, i) => {
    const old = before[keys.indexOf(currentKeys[i])];
    if (!old) changes.push(`Добавлено · ${item.product} ${describe(item)}`);
    else if (!sameCookIngredients([old], [item])) {
      const was = describe(old);
      const now = describe(item);
      const detail = old.discardedGrams !== item.discardedGrams
        ? `остаток вне блюда · ${old.discardedGrams == null ? "не задан" : formatAmount(old.discardedGrams)+" г"} → ${item.discardedGrams == null ? "не задан" : formatAmount(item.discardedGrams)+" г"}`
        : JSON.stringify(old.stepAmounts) !== JSON.stringify(item.stepAmounts)
        ? "изменены количества на шагах" : "изменены отходы";
      changes.push(was === now ? `${item.product} · ${detail}` : `${item.product} · ${was} → ${now}`);
    }
  });
  before.forEach((item, i) => {
    if (!currentKeys.includes(keys[i])) changes.push(`Убрано · ${item.product} ${ingredientLabel(item)}`);
  });
  return changes;
}

function cookChangesHtml(changes) {
  return changes.length ? `<ul class="cook-diff">${changes.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
}

function cookPublicationBase(run) {
  return run.published || { ingredients: run.base, yieldGrams: run.baseYield };
}

// Рецепт в книге сохраняет свои исходные порции. Изменения в уменьшенной
// или увеличенной готовке переносим на этот объём, сохраняя исходные
// количества и метаданные строк, которые повар не изменял.
function cookIngredientsForBook(run, recipe) {
  if (!run.scaleFactor) return run.ingredients;
  const portions = parseServings(recipe.servings);
  const factor = run.plannedServings && portions ? portions / run.plannedServings : 1 / run.scaleFactor;
  if (!(factor > 0) || !Number.isFinite(factor)) return null;
  const restored = scaleRecipe({ ingredients: run.ingredients }, factor).ingredients;
  const sameBase = factor === 1 / run.scaleFactor || portions === run.baseServings;
  const planKeys = cookIngredientKeys(run.planned);
  const keys = cookIngredientKeys(run.ingredients);
  return restored.map((ingredient, i) => {
    const index = planKeys.indexOf(keys[i]);
    return sameBase && index >= 0 && run.base[index] &&
      JSON.stringify(run.ingredients[i]) === JSON.stringify(run.planned[index])
      ? structuredClone(run.base[index]) : ingredient;
  });
}

function cookBookBaseMatches(recipe, run) {
  return recipe && sameIngredientVersion(recipe, cookPublicationBase(run)) &&
    (!run.scaleFactor || (parseServings(recipe.servings) || null) === run.baseServings);
}

function cookChangePanel(run) {
  const current = recipes.find(r => r.id === cook.recipe.id);
  const expected = cookPublicationBase(run);
  const forBook = current && cookIngredientsForBook(run, current);
  const matches = forBook && sameCookIngredients(current.ingredients, forBook);
  const changes = ingredientChanges(run.planned || (matches ? run.base : expected.ingredients), run.ingredients);
  if (!changes.length) return "";
  const conflict = !forBook || !cookBookBaseMatches(current, run);
  const explanation = matches ? "Этот состав уже в книге." : conflict
    ? "Рецепт в книге изменился. После сохранения выберите нужный состав в дневнике."
    : run.scaleFactor
      ? "Изменения относятся к этой готовке. При сохранении новой версии количества будут пересчитаны на исходный объём карточки."
      : "В книге останется прежний состав. Если этот вариант лучше, его можно сделать основным.";
  return `<section class="cook-changes"><h3>Что изменилось</h3>${cookChangesHtml(changes)}
    <p class="hint">${explanation}</p>${matches || conflict ? "" :
      '<button class="btn btn-secondary" type="button" data-cook="publish">Сохранить как новую версию</button>'}</section>`;
}

// В книгу попадает только подтверждённая замена состава. Проверяем, что
// после открытия экрана другая вкладка не обновила или не удалила рецепт.
function makeCookVersion(expected, ingredients, yieldGrams = null, scaled = false) {
  const note = expected.yieldGrams && !yieldGrams ? " Вес готового блюда понадобится измерить заново." : "";
  const scaleNote = scaled ? " Количества пересчитаны на исходный объём карточки." : "";
  if (!confirm(`Сделать этот состав основным в семейной книге? Предыдущую версию можно вернуть.${scaleNote}${note}`)) return false;
  const latest = readJson(STORAGE_KEYS.recipes, recipes);
  const current = latest.find(r => r.id === expected.id);
  if (!current || !sameIngredientVersion(current, expected) ||
      scaled && parseServings(current.servings) !== parseServings(expected.servings)) {
    alert("В книге уже другой состав. Откройте рецепт заново и сравните варианты в дневнике.");
    return false;
  }
  if (missingPortionStep(current, ingredients)) {
    alert("В рецепте уже другие шаги. Проверьте количества в редакторе перед сменой состава.");
    return false;
  }
  const updated = withIngredientVersion(current, { ...current, ingredients, yieldGrams, updatedAt: new Date().toISOString() });
  const next = latest.map(r => r === current ? updated : r);
  if (!saveRecipes(next)) return false;
  recipes = next;
  return true;
}

function publishCookIngredients(button) {
  const current = recipes.find(r => r.id === cook.recipe.id);
  const run = cook.review || cook.state.session;
  if (!cookBookBaseMatches(current, run)) {
    alert("Состав в книге изменился. Сравните варианты в дневнике после готовки.");
    return;
  }
  const ingredients = cookIngredientsForBook(run, current);
  if (!ingredients || !makeCookVersion(current, ingredients, null, Boolean(run.scaleFactor))) return;
  if (!cook.editingResult) {
    const state = structuredClone(cook.state);
    state.session.published = { ingredients: structuredClone(ingredients), yieldGrams: null };
    commitCook(state);
  }
  button.closest(".cook-changes").querySelector(".hint").textContent = "Новая версия сохранена в семейной книге.";
  button.remove();
  announce("Новая версия сохранена в семейной книге.");
}

// Личные записи остаются в браузере и не входят в экспорт семейной книги.
function cookLogKey(recipeId, owner = cookOwner()) {
  return "recipes.cookLog." + JSON.stringify([owner, recipeId]);
}

function cookLog(recipeId) {
  const saved = readJson(cookLogKey(recipeId), []);
  return Array.isArray(saved) ? saved : [];
}

function cookResult(state) {
  const run = state.session;
  return {
    id: run.id, at: run.reviewAt, spent: run.spent, labels: run.steps.map(s => s.text),
    ingredients: run.ingredients,
    base: run.base, baseYield: run.baseYield, published: run.published,
    ...(run.scaleFactor ? { scaleFactor: run.scaleFactor, planned: run.planned } : {}),
    ...cookNutritionMetadata(run),
    ...run.feedback
  };
}

// Храним способ расчёта на момент готовки: последующее редактирование
// рецепта не должно менять итог сохранённого состава.
function cookNutritionMetadata(run) {
  const keys = ["method", "nutritionBasis", "preparedComponent", "nutritionReview",
    "plannedServings", "baseServings", "actualServings", "actualYieldGrams"];
  const metadata = Object.fromEntries(keys.filter(key => Object.hasOwn(run, key)).map(key => [key, run[key]]));
  if (run.weighing) metadata.weighing=cookWeights.cleanWeight(run.weighing);
  if (run.predictedYieldGrams) metadata.predictedYieldGrams=run.predictedYieldGrams;
  if (run.nutritionPlan) metadata.nutritionPlan = cookNutritionPlan(run.nutritionPlan);
  return metadata;
}

function cookNutritionData(recipe, run) {
  if (run.actualNutrition && validCookActual(run.actualNutrition)) return run.actualNutrition.total;
  return calculateCookNutrition(recipe, run).total;
}

function cookNutritionLabel(total) {
  const energy = total.complete && Number.isFinite(total.kcal) ? `${fmt(total.kcal, 0)} ккал` : "";
  const fiber = total.fiberComplete && Number.isFinite(total.fiber) ? `волокна ${fiberText(total.fiber)} г` : "";
  return [energy, fiber].filter(Boolean).join(" · ") || "Расчёт требует уточнения";
}

function cookNutritionTable(recipe, run, total = cookNutritionData(recipe, run), servings = total.servings ?? run.actualNutrition?.servings) {
  const partial = !total.complete && (total.actualNutritionUsable ?? total.hasMeasuredIngredients) && !total.referenceInvalid;
  const columns = [["Вся закладка", total], ["На порцию", total.perServing],
    [total.yieldMeasured ? "На 100 г" : "На 100 г ≈", total.per100g]];
  const metrics = [["kcal", "Калории, ккал"], ["protein", "Белки, г"], ["fat", "Жиры, г"],
    ["carbs", "Углеводы, г"], ["fiber", "Волокна, г"]];
  const value = (key, data, index) => {
    if (!data) return "—";
    if (key === "fiber") {
      if (Number.isFinite(data.fiber)) return fiberText(data.fiber);
      return data.fiberKnown > 0 ? fiberText(data.fiberKnown) + "*" : "—";
    }
    if (!Number.isFinite(data[key]) || !(total.complete || partial && (index !== 2 || total.yieldMeasured))) return "—";
    const text = fmt(data[key], key === "kcal" ? 0 : 1);
    return total.complete ? text : text + "*";
  };
  const grams = gramsText(total.yieldGrams);
  const yieldText = !(total.yieldGrams > 0) ? "Вес блюда не определён."
    : total.yieldFromHistory ? `Прогноз по дневнику ≈ ${grams} г. Блюдо не взвешивали.`
    : total.yieldFromBase ? `Вес блюда ≈ ${grams} г по выходу, указанному в рецепте.`
    : total.yieldMeasured ? `Вес после взвешивания — ${grams} г.`
    : `Расчётный вес блюда ≈ ${grams} г.`;
  const coverage = !total.complete || !total.fiberComplete
    ? "Расчёт неполный. * Учтены только продукты с известными данными." : "";
  const leftovers = (run.actualNutrition?.ingredients || run.ingredients || []).filter(i => i.discardedGrams != null);
  const discarded = leftovers.length ? " Вне блюда — " +
    leftovers.map(i => i.product + " " + formatAmount(i.discardedGrams) + " г").join(", ") + "." : "";
  const servingWeight = total.yieldGrams > 0 && servings > 0
    ? ` Одна порция ${total.yieldMeasured ? "—" : "≈"} ${gramsText(total.yieldGrams/servings)} г.` : "";
  const servingsText = servings > 0 ? ` Расчёт на ${formatPortionCount(servings)} порц.`+servingWeight : " Количество порций не указано.";
  return `<div class="cook-nutrition-table-wrap"><table class="cook-nutrition-table" aria-label="Калории, БЖУ и пищевые волокна">
    <thead><tr><th scope="col">Показатель</th>${columns.map(([label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
    <tbody>${metrics.map(([key, label]) => `<tr><th scope="row">${label}</th>${columns.map(([, data], index) =>
      `<td>${esc(value(key, data, index))}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div><p class="hint cook-nutrition-note">${esc(yieldText + servingsText + discarded + (coverage ? " " + coverage : ""))}</p>` +
    (run.nutritionPlan && typeof nutritionAuditUi !== "undefined" ? nutritionAuditUi.journal(run.nutritionPlan, total) : "");
}

function cookLiveNutrition() {
  const run = cook.state.session;
  const total = cookNutritionData(cook.recipe, run);
  const model = !total.yieldMeasured && !total.yieldFromHistory && cookWeights.suggestion(cook.recipe,run);
  return `<details class="cook-nutrition-live" ${cook.showNutrition ? "open" : ""}>
    <summary>КБЖУ и волокна закладки · ${esc(cookNutritionLabel(total))}</summary>
    ${model?.grams?`<p class="hint">${cookWeights.summary(model)} Применить можно при завершении.</p>`:""}
    ${cookNutritionTable(cook.recipe, run, total)}
    </details>`;
}

function cookHistoryNutrition(recipe, entry) {
  const total = cookNutritionData(recipe, entry);
  const w = entry.weighing;
  return `<details class="cook-nutrition-history"><summary>Фактическая пищевая ценность · ${esc(cookNutritionLabel(total))}</summary>
    ${entry.actualNutrition && validCookActual(entry.actualNutrition) ? "" :
      '<p class="hint">Оценка по сохранённому составу и текущему справочнику. Для старых записей число порций и способ приготовления могут быть неизвестны.</p>'}
    ${w && cookWeights.validWeight(w,total.yieldGrams)?`<p>${esc(w.name)} · ${gramsText(w.gross)} г − ${gramsText(w.tare)} г = ${gramsText(total.yieldGrams)} г</p>`:""}
    ${cookNutritionTable(recipe, entry, total)}
    </details>`;
}

function cookMenuOutcomeHtml(entry) {
  const { applied, failures } = entry.menuOutcome || {};
  const texts = values => Array.isArray(values) ? values.filter(value => typeof value === "string") : [];
  const done = texts(applied);
  const errors = texts(failures);
  return `${done.length ? `<p class="hint">Учтено в меню: ${esc(done.join(", "))}.</p>` : ""}
    ${errors.map(message => `<p class="hint">${esc(message)}</p>`).join("")}`;
}

function startCookReview() {
  if (!cook || cook.review || el("cookIngredientEditor")?.open) return;
  const state = settleCookTime();
  state.session.reviewAt = state.session.stoppedAt;
  state.session.resumeAfterReview = cook.state.session.since != null;
  if (!commitCook(state)) return;
  stopVoice(true);
  cook.review = cookResult(state);
  renderCook();
}

function readCookFeedback() {
  return {
    taste: Number(el("cookBody").querySelector('[name="taste"]:checked')?.value) || null,
    juice: Number(el("cookBody").querySelector('[name="juice"]:checked')?.value) || null,
    note: el("cookNote").value
  };
}

function cookActualFieldDefaults(entry) {
  const positive = n => Number.isFinite(n) && n > 0 ? n : null;
  return {
    actualServings: entry.actualNutrition && validCookActual(entry.actualNutrition)
      ? entry.actualNutrition.servings : Object.hasOwn(entry, "actualServings")
        ? positive(entry.actualServings) : Object.hasOwn(entry, "plannedServings")
          ? positive(entry.plannedServings) : positive(parseServings(cook.recipe.servings)),
    actualYieldGrams: positive(entry.actualYieldGrams) ?? positive(entry.actualNutrition?.yieldGrams)
  };
}

function readCookActualFields(report = false) {
  const controls = [[el("cookActualServings"), "actualServings"], [el("cookActualYield"), "actualYieldGrams"]];
  const values = {};
  for (const [field, key] of controls) {
    const invalid = field.validity.badInput || field.value !== "" && !(Number.isFinite(field.valueAsNumber) && field.valueAsNumber > 0);
    field.setCustomValidity(invalid ? "Укажите положительное число или оставьте поле пустым." : "");
    if (invalid) {
      if (report) field.reportValidity();
      return null;
    }
    values[key] = field.value === "" ? null : field.valueAsNumber;
  }
  return cookWeights.read(values,report);
}

function changedCookActualFields(entry, fields) {
  const defaults = cookActualFieldDefaults(entry);
  return Object.keys(defaults).some(key => defaults[key] !== fields[key]);
}

function cookResultSnapshot(recipe, entry, fields) {
  if (entry.actualNutrition && validCookActual(entry.actualNutrition)) {
    if (!changedCookActualFields(entry, fields)) return entry.actualNutrition;
    return reportionCookActual(entry.actualNutrition, fields.actualServings, fields.actualYieldGrams);
  }
  return cookActualSnapshot(recipe, { ...entry, ...fields });
}

function renderCookActualResult(entry) {
  const fields = cookActualFieldDefaults(entry);
  const snapshot = cookResultSnapshot(cook.recipe, entry, fields);
  return `<section class="cook-actual-result"><h3>Фактическая пищевая ценность</h3>
    <div class="cook-actual-fields">
      <label>Получилось порций<input type="number" inputmode="decimal" step="any" min="0" id="cookActualServings"
        value="${esc(fields.actualServings ?? "")}" aria-describedby="cookActualHelp" placeholder="Не указано"></label>
      <label>Вес готового блюда, г<input type="number" inputmode="decimal" step="any" min="0" id="cookActualYield"
        value="${esc(fields.actualYieldGrams ?? "")}" aria-describedby="cookActualHelp" placeholder="Не взвешивали"></label>
    </div><p class="hint" id="cookActualHelp">Уточните число порций. Если вес не измеряли, расчёт на 100 г будет приблизительным.</p>
    ${cookWeights.render(entry)}
    ${cook.editingResult && !entry.actualNutrition ? '<p class="hint">Для старой записи расчёт оценочный: по сохранённому составу и текущему справочнику.</p>' : ""}
    <div id="cookActualNutrition">${cookNutritionTable(cook.recipe, entry, snapshot.total, snapshot.servings)}</div>
    </section>`;
}

function updateCookActualPreview(fields) {
  const container = el("cookActualNutrition");
  if (!container) return;
  if (!fields) {
    container.innerHTML = '<p class="hint">Исправьте количество порций или вес блюда.</p>';
    return;
  }
  const snapshot = cookResultSnapshot(cook.recipe, cook.review, fields);
  container.innerHTML = cookNutritionTable(cook.recipe, cook.review, snapshot.total, snapshot.servings);
}

function renderCookMenuTargets(entry) {
  const run = cook.editingResult ? entry : cook.state.session;
  cook.menuOptions = cookMenuTargetOptions(cook.recipe, run).map(option => ({ ...option, target: structuredClone(option.target) }));
  const remembered = !cook.editingResult && Array.isArray(run.menuTargets) ? run.menuTargets : null;
  const selected = option => !cook.editingResult && (remembered
    ? remembered.some(target => JSON.stringify(target) === JSON.stringify(option.target)) : option.selected);
  if (!cook.menuOptions.length) return '<p class="hint">В меню нет подходящего блюда или партии. Сначала добавьте рецепт в меню, затем откройте результат в дневнике.</p>';
  return `<fieldset class="cook-actual-targets"><legend>Учесть фактический состав в меню</legend>
    ${cook.menuOptions.map((option, index) => `<label class="checkbox-label">
      <input type="checkbox" data-cook-menu="${index}"${selected(option) ? " checked" : ""}><span>${esc(option.label)}</span>
      </label>`).join("")}
    <p class="hint">Обновится расчёт выбранных блюд и партий. Личные оценки и заметки останутся в дневнике.</p>
    </fieldset>`;
}

function readCookMenuTargets() {
  return [...el("cookBody").querySelectorAll("[data-cook-menu]:checked")]
    .map(field => cook.menuOptions?.[Number(field.dataset.cookMenu)]?.target).filter(Boolean);
}

function resumeFromReview() {
  const fields = readCookActualFields(true);
  if (!fields) return;
  const state = structuredClone(cook.state);
  const run = state.session;
  run.feedback = readCookFeedback();
  Object.assign(run, fields);
  run.menuTargets = readCookMenuTargets();
  if (run.resumeAfterReview) run.since = Date.now();
  delete run.reviewAt;
  if (!commitCook(state)) return;
  cook.review = null;
  renderCook();
  el("cookWatch").querySelector('[data-cook="pause"]').focus();
}

function saveCookResult() {
  const id = cook.recipe.id;
  const entry = { ...cook.review, ...readCookFeedback() };
  const fields = readCookActualFields(true);
  if (!fields) return false;
  const targets = readCookMenuTargets();
  const changedActual = changedCookActualFields(cook.review, fields);
  if (!cook.editingResult || changedActual || targets.length && !entry.actualNutrition) {
    Object.assign(entry, fields);
    entry.actualNutrition = cookResultSnapshot(cook.recipe, cook.review, fields);
  }
  if (fields.weighing) entry.weighing=fields.weighing;
  else delete entry.weighing;
  if (!entry.actualNutrition?.total.yieldFromHistory) delete entry.predictedYieldGrams;
  delete entry.published;
  const log = cookLog(id);
  const idx = log.findIndex(r => r.id === entry.id);
  if (cook.editingResult && (idx < 0 || JSON.stringify(log[idx]) !== JSON.stringify(cook.review))) {
    cook.stale = true;
    alert("Эту запись уже изменили. Закройте экран и откройте дневник заново.");
    return false;
  }
  if (idx >= 0) log[idx] = entry;
  else log.unshift(entry);
  const extra = { [cookLogKey(id)]: JSON.stringify(log) };
  // Правка старой оценки не вмешивается в незавершённую готовку.
  let saved;
  if (cook.editingResult) {
    try { writeStorageBatch(extra); saved = true; }
    catch {
      alert("Не удалось сохранить оценку. Освободите место в браузере и попробуйте ещё раз.");
      return false;
    }
  } else saved = saveCookState(id, { finished: true }, extra);
  if (!saved) return false;
  if (targets.length) applyCookMenuTargets(entry, targets);
  return true;
}

function applyCookMenuTargets(entry, targets) {
  let result;
  try { result = applyCookActualToMenus(cook.recipe, entry, targets); }
  catch { result = null; }
  if (!result) result = { applied: [], failures: ["Не удалось обновить меню. Повторите из дневника готовки."] };
  const texts = values => Array.isArray(values) ? values.filter(value => typeof value === "string" && value.trim()) : [];
  const outcome = { applied: texts(result?.applied), failures: texts(result?.failures) };
  cook.menuNotice = ["Результат сохранён в дневнике готовки.",
    outcome.applied.length ? "Учтено: " + outcome.applied.join(", ") + "." : "",
    ...outcome.failures].filter(Boolean).join(" ");
  const log = cookLog(cook.recipe.id);
  const saved = log.find(item => item.id === entry.id);
  if (saved && JSON.stringify(saved) === JSON.stringify(entry)) {
    // Связь с меню — дополнительный статус. Даже при нехватке места
    // сохранённая запись и отдельно обновлённые блюда не теряются.
    const updated = log.map(item => item.id === entry.id ? { ...item, menuOutcome: outcome } : item);
    try { writeStorageBatch({ [cookLogKey(cook.recipe.id)]: JSON.stringify(updated) }); } catch {}
  }
  if (outcome.failures.length) alert(cook.menuNotice + "\nПовторить обновление можно в дневнике готовки.");
}

function cookTimeDetails(entry) {
  if (!entry.labels.length) return "";
  return `<details class="cook-durations"><summary>Время по шагам</summary><ol>${entry.labels.map((text, i) =>
    `<li><div><span>${esc(text)}</span><b>${cookDuration(entry.spent[i])}</b></div></li>`).join("")}</ol></details>`;
}

function cookScore(name, title, low, high, value) {
  return `<fieldset class="cook-score"><legend>${title}</legend><div class="cook-scale">
    ${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="${name}" value="${n}" ${value === n ? "checked" : ""}
      aria-label="${n} из 5${n === 1 ? ", " + low : n === 5 ? ", " + high : ""}"><span>${n}</span></label>`).join("")}
    </div><div class="cook-ends"><span>${low}</span><span>${high}</span></div></fieldset>`;
}

function renderCookResult() {
  const entry = cook.review;
  const body = el("cookBody");
  const early = earlyCookReview();
  body.innerHTML = `<section class="cook-result">
    <h2 tabindex="-1">Как получилось?</h2>
    ${early ? `<p class="hint">Вы на шаге ${cook.step + 1} из ${cook.recipe.steps.length}. В расчёт входят все продукты этой готовки. Проверьте состав перед сохранением.</p>` : ""}
    ${entry.scaleFactor ? `<p class="hint">${esc(cookPlanLabel(entry))}</p>` : ""}
    <div class="cook-report">Время готовки <strong>${cookDuration(totalCookTime(entry))}</strong></div>
    ${cookTimeDetails(entry)}
    ${renderCookActualResult(entry)}
    ${renderCookMenuTargets(entry)}
    ${cookChangePanel(entry)}
    ${cookScore("taste", "Вкус", "Не понравилось", "Очень вкусно", entry.taste)}
    ${cookScore("juice", "Сочность", "Суховато", "Очень сочно", entry.juice)}
    <label class="cook-note">Заметки для следующего раза
      <textarea id="cookNote" rows="3" placeholder="Например, чуть меньше муки и на минуту меньше жарить">${esc(entry.note)}</textarea>
    </label>
    ${typeof cookPhotos === "undefined" ? "" : `<label class="cook-add-photo"><input type="checkbox" id="cookAddPhoto">
        ${cook.editingResult ? "Открыть" : "Добавить"} фото блюда после сохранения</label>`}
    <p class="hint">Оценки можно пропустить или добавить позже. Дневник хранится на этом устройстве.</p>
    <div class="cook-tools">
      ${cook.editingResult ? "" : '<button type="button" class="btn btn-secondary" data-cook="back-to-cook">К шагам</button>'}
      <button type="button" class="btn btn-primary" data-cook="save-result">Сохранить результат</button>
    </div>
    </section>`;
  // Подтверждение и возврат доступны сразу, даже если итоговая форма длинная.
  if (early) el("cookNav").append(body.querySelector(".cook-result > .cook-tools"));
  cookWeights.initResult(entry);
  body.scrollTop = 0;
  body.querySelector("h2").focus({ preventScroll: true });
}

function cookDate(at) {
  return new Date(at).toLocaleString("ru-RU", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function missingPortionStep(recipe, items) {
  const available = new Set((recipe.steps || []).map(s => s.portionId));
  return items.some(item => item.stepAmounts?.some(part => !available.has(part.stepId)));
}

function cookIngredientsHtml(items, recipe) {
  return `<ul class="cook-composition">${items.map(item => {
    const parts = (item.stepAmounts || []).map(part => {
      const index = (recipe.steps || []).findIndex(step => step.portionId === part.stepId);
      const at = index < 0 ? "Прежний шаг" : "Шаг " + (index + 1);
      return at + " · " + ingredientLabel({...item,sourceAmount:null,amount:part.amount});
    });
    if (item.discardedGrams != null) parts.push("Вне блюда · " + formatAmount(item.discardedGrams) + " г");
    return `<li><span>${esc(item.product)}${parts.length ? "<br><small>"+esc(parts.join(", "))+"</small>" : ""}</span>
      <b>${esc(ingredientLabel(item))}</b></li>`;
  }).join("")}</ul>`;
}

function cookPlanLabel(entry) {
  if (!entry.scaleFactor) return "";
  if (entry.plannedServings > 0) return `Расчёт на ${formatPortionCount(entry.plannedServings)} порц.`;
  return `Закладка × ${formatAmount(entry.scaleFactor)}`;
}

function cookVersionLink(recipe, entry, kind) {
  const ingredients = kind === "result" ? cookIngredientsForBook(entry, recipe) : entry.ingredients;
  const current = kind === "version" ? sameIngredientVersion(recipe, entry)
    : ingredients && sameCookIngredients(recipe.ingredients, ingredients);
  if (current) return '<p class="hint">Как в текущем рецепте</p>';
  if (!ingredients || missingPortionStep(recipe, ingredients)) return '<p class="hint">В рецепте изменились шаги. Перенесите нужные количества в редакторе.</p>';
  const label = kind === "version" ? "Вернуть этот состав" : entry.scaleFactor
    ? "Сделать основным в пересчёте на объём карточки" : "Сделать основным в книге";
  return `<button type="button" class="btn btn-secondary" data-${kind}="${esc(entry.id)}">${label}</button>`;
}

// Одно название может встречаться в нескольких строках с разными мерами.
// Сохраняем их, не складывая ложки с граммами и не теряя вторую строку.
function cookComparisonProducts(recipe, entries) {
  const groups = new Map();
  entries.forEach((entry, column) => {
    for (const item of entry.ingredients) {
      if (!groups.has(item.product)) groups.set(item.product, [[], []]);
      groups.get(item.product)[column].push(item);
    }
  });
  const amounts = items => items.map(ingredientLabel).join("\n+ ") || "Нет";
  const steps = new Map((recipe.steps || []).map((s, i) => [s.portionId, i + 1]));
  const rows = [];
  for (const [product, pair] of groups) {
    if (sameCookIngredients(...pair)) continue;
    rows.push([product, ...pair.map(amounts)]);
    const ids = new Set(pair.flat().flatMap(item => (item.stepAmounts || []).map(p => p.stepId)));
    for (const id of ids) {
      const values = pair.map(items => items.flatMap(item => (item.stepAmounts || [])
        .filter(p => p.stepId === id).map(p => ({ unit: item.unit, amount: p.amount }))));
      rows.push([steps.has(id) ? `Шаг ${steps.get(id)}` : "Прежний шаг",
        ...values.map(items => items.length ? amounts(items) : "Без доли"), product]);
    }
    if (pair.flat().some(item => item.discardedGrams != null)) {
      rows.push(["Вне блюда", ...pair.map(items => items.map(item =>
        item.discardedGrams == null ? "Не указано" : formatAmount(item.discardedGrams) + " г").join("\n") || "Нет"), product]);
    }
    if (pair.flat().some(item => item.waste != null)) {
      rows.push(["Отходы", ...pair.map(items =>
        items.map(item => item.waste == null ? "По норме" : item.waste + " %").join("\n") || "Нет"), product]);
    }
  }
  return rows;
}

function cookComparisonHtml(recipe, entries, canRepeat) {
  const letters = ["А", "Б"];
  const score = n => n ? n + "/5" : "Без оценки";
  const time = ms => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    return [minutes && minutes + " мин", (seconds % 60 || !minutes) && seconds % 60 + " с"].filter(Boolean).join(" ");
  };
  const rows = [
    ["Вкус", ...entries.map(entry => score(entry.taste))],
    ["Сочность", ...entries.map(entry => score(entry.juice))],
    ["Время", ...entries.map(entry => time(totalCookTime(entry)))]
  ];
  if (entries.some(entry => entry.scaleFactor)) {
    rows.push(["Закладка", ...entries.map(entry => cookPlanLabel(entry) || "По рецепту")]);
  }
  const products = cookComparisonProducts(recipe, entries);
  const header = entries.map((entry, i) => `<th scope="col">${letters[i]}<span class="visually-hidden">, ${cookDate(entry.at)}</span></th>`).join("");
  const table = (label, data) => `<table aria-label="${label}">
    <thead><tr><th scope="col">${label}</th>${header}</tr></thead>
    <tbody>${data.map(([name, a, b, parent]) => `<tr${parent ? ' class="cook-compare-part"' : ""}>
      <th scope="row">${parent ? `<span class="visually-hidden">${esc(parent)}, </span>` : ""}${esc(name)}</th>
      <td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</tbody>
    </table>`;
  const notes = entries.map((entry, i) => entry.note?.trim()
    ? `<p class="cook-memo"><b>${letters[i]}</b> · ${esc(entry.note)}</p>` : "").join("");
  const buttons = entries.map((entry, i) => {
    const letter = letters[i];
    if (missingPortionStep(recipe, entry.ingredients)) {
      return `<p>${letter} · В рецепте изменились шаги. Проверьте количества в редакторе.</p>`;
    }
    return `<button type="button" class="btn btn-secondary" data-compare-repeat="${esc(entry.id)}"
      aria-label="Повторить ${letter}, состав от ${cookDate(entry.at)}">Повторить ${letter}</button>`;
  }).join("");
  return table("Итог", rows) +
    (products.length ? table("Отличия", products) : "<p>Состав одинаковый.</p>") + notes +
    (canRepeat ? `<p class="hint">Возьмём выбранный состав и шаги из книги. Сам рецепт останется прежним.</p>
        <div class="cook-compare-actions">${buttons}</div>`
      : "<p>Чтобы повторить один из вариантов, сначала завершите начатую готовку.</p>");
}

function initCookComparison(recipe, results, owner, canRepeat) {
  const panel = el("cookHistory").querySelector(".cook-compare");
  if (!panel) return;
  const fields = [el("cookCompareA"), el("cookCompareB")];
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });
  const labels = results.map((entry, i) => `${date.format(entry.at)} · №${results.length - i}`);
  const selected = [0, 1];
  const update = () => {
    el("cookCompareBody").innerHTML = cookComparisonHtml(recipe, selected.map(i => results[i]), canRepeat);
  };
  fields.forEach((field, i) => {
    results.forEach((entry, index) => field.add(new Option(labels[index], entry.id)));
    field.selectedIndex = i;
    field.onchange = () => {
      if (currentMemberId() !== owner) return renderRecipesView();
      const other = 1 - i;
      if (field.selectedIndex === selected[other]) {
        // Если выбрали вторую из двух записей, поменяем их местами.
        fields[other].selectedIndex = selected[other] = selected[i];
      }
      selected[i] = field.selectedIndex;
      update();
      announce(`Сравнение обновлено. А — ${labels[selected[0]]}. Б — ${labels[selected[1]]}.`);
    };
  });
  update();
}

function renderCookHistory(recipe) {
  const owner = cookOwner();
  const root = el("cookHistory");
  const results = cookLog(recipe.id);
  const versions = recipe.ingredientVersions || [];
  const visible = Boolean(results.length || versions.length);
  root.classList.toggle("hidden", !visible);
  if (!visible) { root.replaceChildren(); return; }
  const last = results[0];
  const active = cookState(recipe.id);
  const canRepeat = active.finished || (!active.session && !active.steps.length && !active.ings.length);
  const ratingText = entry => [entry.taste && `Вкус ${entry.taste}/5`, entry.juice && `Сочность ${entry.juice}/5`].filter(Boolean).join(" · ");
  root.innerHTML = `<h3>Дневник готовки</h3>
    ${last ? `<p class="cook-last">В прошлый раз · ${cookDuration(totalCookTime(last))}${ratingText(last) ? " · " + esc(ratingText(last)) : ""}</p>
      ${last.note ? `<p class="cook-memo">${esc(last.note)}</p>` : ""}
      ${cookWeights.historyHtml(recipe,results)}
      ${results.length > 1 ? `<details class="cook-compare"><summary>Сравнить две готовки</summary>
        <div class="cook-compare-fields">
          <label>А<span class="visually-hidden">, первая готовка</span><select id="cookCompareA" class="select-input"></select></label>
          <label>Б<span class="visually-hidden">, вторая готовка</span><select id="cookCompareB" class="select-input"></select></label>
        </div><div id="cookCompareBody"></div></details>` : ""}
      <details class="cook-log"><summary>Мои приготовления (${results.length})</summary>
      <p class="hint">На этом устройстве, в текущем профиле.</p>
      ${results.map(entry => `<details class="cook-entry">
        <summary>${cookDate(entry.at)} · ${cookDuration(totalCookTime(entry))}</summary>
        ${ratingText(entry) ? `<p>${esc(ratingText(entry))}</p>` : ""}
        ${entry.note ? `<p class="cook-memo">${esc(entry.note)}</p>` : ""}
        <button type="button" class="cook-link" data-rate="${esc(entry.id)}">Оценки и заметки</button>
        ${typeof cookPhotos === "undefined" ? "" : `<details class="cook-photo"><summary>Фото результата</summary></details>`}
        ${cookTimeDetails(entry)}
        ${entry.scaleFactor ? `<p class="hint">${esc(cookPlanLabel(entry))}</p>` : ""}
        ${cookHistoryNutrition(recipe, entry)}
        ${cookMenuOutcomeHtml(entry)}
        <button type="button" class="cook-link" data-apply-menu="${esc(entry.id)}">${entry.menuOutcome?.failures?.length ? "Повторить обновление меню" : "Учесть в меню"}</button>
        ${cookChangesHtml(ingredientChanges(entry.planned || entry.base, entry.ingredients))}
        <details><summary>Состав этой готовки</summary>${cookIngredientsHtml(entry.ingredients, recipe)}
          ${cookVersionLink(recipe, entry, "result")}</details>
        ${canRepeat && !missingPortionStep(recipe,entry.ingredients) ? `<button type="button" class="btn btn-secondary" data-repeat="${esc(entry.id)}">Повторить с этим составом</button>` : ""}
        </details>`).join("")}</details>` : ""}
    ${versions.length ? `<details class="cook-versions"><summary>Версии состава (${versions.length})</summary>
      <p class="hint">Сохраняются в семейной книге. Возврат создаёт новую версию.</p>
      ${versions.map((v, i) => `<details class="cook-entry"><summary>Версия ${i + 1} · ${v.id === recipe.ingredientVersionId ? "основная" : i ? cookDate(v.at) : "исходная"}</summary>
        ${i ? cookChangesHtml(ingredientChanges(versions[i - 1].ingredients, v.ingredients)) : ""}
        ${cookIngredientsHtml(v.ingredients, recipe)}
        ${v.yieldGrams ? `<p>Вес готового блюда · ${esc(v.yieldGrams)} г</p>` : ""}
        ${cookVersionLink(recipe, v, "version")}</details>`).reverse().join("")}</details>` : ""}`;
  initCookComparison(recipe, results, owner, canRepeat);
  if (typeof cookPhotos !== "undefined") cookPhotos.attach(root, owner, recipe.id, results);
  root.onclick = e => {
    const button = e.target.closest("button");
    if (!button) return;
    if (owner !== currentMemberId()) {
      renderRecipesView();
      return;
    }
    const { rate, result, version, applyMenu, repeat = button.dataset.compareRepeat } = button.dataset;
    const item = version ? versions.find(v => v.id === version) : results.find(r => r.id === (result || rate || repeat || applyMenu));
    if (!item) return;
    if (repeat) {
      const current = readJson(STORAGE_KEYS.recipes, recipes).find(r => r.id === recipe.id);
      const saved = cookLog(recipe.id).find(entry => entry.id === repeat);
      if (!current || missingPortionStep(current, item.ingredients) ||
          JSON.stringify(item) !== JSON.stringify(saved) || !sameIngredientVersion(current, recipe) ||
          JSON.stringify(current.steps) !== JSON.stringify(recipe.steps)) {
        alert("Рецепт или запись в дневнике изменились. Откройте книгу заново и проверьте состав.");
        return;
      }
      return openCookMode(recipe, null, item);
    }
    if (rate || applyMenu) {
      openCookMode(recipe, item);
      if (applyMenu) requestAnimationFrame(() => {
        const panel = el("cookBody").querySelector(".cook-actual-targets");
        panel?.scrollIntoView({ block: "start" });
        panel?.querySelector("input")?.focus({ preventScroll: true });
      });
      return;
    }
    const ingredients = result ? cookIngredientsForBook(item, recipe) : item.ingredients;
    const scaled = Boolean(result && item.scaleFactor);
    if (!ingredients || !makeCookVersion(recipe, ingredients, scaled ? null : item.yieldGrams, scaled)) return;
    renderRecipesView();
    el("cookHistory").querySelector(".cook-versions").open = true;
    el("cookHistory").querySelector(".cook-versions summary").focus();
    announce("Состав сохранён как новая версия.");
  };
}

function initCookJournal() {
  initCookBackup();
  // При смене профиля в другой вкладке не оставляем открытыми чужие
  // фотографии, заметки и оценки. Открытая готовка привязана к повару до выхода.
  window.addEventListener("storage", event => {
    if (cook || (event.key !== PROFILE_KEY && event.key !== null)) return;
    if (!el("settingsModal").classList.contains("hidden")) renderMemberList();
    const recipe = recipes.find(r => r.id === selectedId);
    if (recipe) renderCookHistory(recipe);
  });
  // При перезагрузке страницы с незаконченной оценкой вернём и введённый текст.
  el("cookBody").addEventListener("input", event => {
    if (!cook?.review) return;
    const field = event.target;
    if (field.matches("[data-cook-menu]:checked") && cook.menuOptions?.[field.dataset.cookMenu]?.target.kind === "week") {
      for (const other of el("cookBody").querySelectorAll("[data-cook-menu]:checked")) {
        if (other !== field && cook.menuOptions?.[other.dataset.cookMenu]?.target.kind === "week") other.checked = false;
      }
    }
    if (field.matches("#cookVesselSelect")) return; // Обрабатывается после выбора посуды.
    const weights = field.closest(".cook-actual-result");
    if (weights) cookWeights.sync();
    const fields = readCookActualFields();
    if (weights) updateCookActualPreview(fields);
    if (cook.editingResult) return;
    const state = structuredClone(cook.state);
    state.session.feedback = readCookFeedback();
    if (fields) Object.assign(state.session, fields);
    else if (weights && field.id!=="cookActualServings") {
      // Ошибка в числе порций не должна стирать верный замер из черновика.
      const input=el("cookActualYield");
      const value=input.valueAsNumber;
      const valid=!input.validity.badInput && (input.value==="" || value>0);
      const weight=valid && cookWeights.read({actualYieldGrams:input.value==="" ? null : value},false);
      Object.assign(state.session,weight || {actualYieldGrams:null,weighing:null,predictedYieldGrams:null});
    }
    state.session.menuTargets = readCookMenuTargets();
    commitCook(state);
  });
}

// Этот файл намеренно не входит ни в снимок облака, ни в копию общей книги.
// В качестве владельца используем неизменяемый id профиля. У гостя он равен null.
function initCookBackup() {
  const format = "recipes-cook-diary";
  const picker = el("cookBackupFile");
  const displayedOwner = () => el("cookBackupOwner").dataset.owner || null;
  const ownerLabel = () => el("cookBackupOwner").textContent;
  const ready = owner => !cook && !el("settingsModal").classList.contains("hidden") &&
    displayedOwner() === owner && currentMemberId() === owner;
  const stale = () => alert("Данные изменились. Откройте настройки заново и проверьте, кто выбран.");
  const count = n => n + " " + plural(n, "запись", "записи", "записей");

  // При повторе состав из дневника можно по отдельной команде сделать
  // основным. Проверяем его так же, как историческую версию в самой книге.
  function validEntry(entry, recipeId) {
    const text = s => typeof s === "string";
    const score = n => n == null || (Number.isInteger(n) && n >= 1 && n <= 5);
    const component = entry.preparedComponent;
    const outcome = entry.menuOutcome;
    if (!Number.isSafeInteger(entry.at) || !Number.isFinite(new Date(entry.at).getTime()) ||
        !score(entry.taste) || !score(entry.juice) || !text(entry.note) ||
        !bookList(entry.labels, text) ||
        !bookList(entry.spent, n => Number.isSafeInteger(n) && n >= 0) ||
        entry.spent.length !== Math.max(1, entry.labels.length) ||
        !validCookPlan(entry) ||
        (entry.method != null && !text(entry.method)) ||
        (entry.nutritionBasis != null && !text(entry.nutritionBasis)) ||
        (entry.nutritionReview != null && (!bookObject(entry.nutritionReview) || !text(entry.nutritionReview.status))) ||
        (component != null && (!bookObject(component) || !text(component.product) ||
          !bookList(component.products, text) ||
          !bookList(component.amounts, item => bookObject(item) && Number.isFinite(item.amount) && item.amount > 0 && text(item.unit)) ||
          component.amounts.length !== component.products.length ||
          !Number.isInteger(component.anchorIndex) || component.anchorIndex < 0 || component.anchorIndex >= component.products.length ||
          !Number.isFinite(component.yieldFactor) || component.yieldFactor <= 0 || !text(component.remainingMethod))) ||
        (Object.hasOwn(entry, "actualNutrition") && (!validCookActual(entry.actualNutrition) ||
          entry.actualNutrition.cookId !== entry.id || entry.actualNutrition.recipeId !== recipeId)) ||
        (outcome != null && (!bookObject(outcome) || !bookList(outcome.applied, text) || !bookList(outcome.failures, text)))) return false;
    const at = new Date(entry.at).toISOString();
    return validIngredientHistory({ ingredientVersionId: "result", ingredientVersions: [
      { id: "base", at, ingredients: entry.base, yieldGrams: entry.baseYield },
      ...(entry.scaleFactor ? [{ id: "plan", at, ingredients: entry.planned }] : []),
      { id: "result", at, ingredients: entry.ingredients }
    ] });
  }

  // Только поля, которые формирует дневник. Произвольные свойства из
  // внешнего файла не должны переходить в рабочий состав при повторе.
  function cleanIngredient({ product, unit, amount, sourceAmount, waste, discardedGrams, cookUses, stepAmounts }) {
    return { product, unit, amount, sourceAmount, waste, cookUses,
      ...(discardedGrams == null ? {} : { discardedGrams }),
      stepAmounts: stepAmounts?.map(({ stepId, amount }) => ({ stepId, amount })) };
  }

  function cleanLog(log, recipeId) {
    if (!bookRows(log, entry => validEntry(entry, recipeId))) throw new Error("Повреждён дневник");
    return log.map(entry => {
      const { id, at, spent, labels, ingredients, base, baseYield, taste, juice, note, scaleFactor, planned } = entry;
      const metadata = cookNutritionMetadata(entry);
      if (metadata.preparedComponent) {
        const { product, products, amounts, anchorIndex, yieldFactor, remainingMethod } = metadata.preparedComponent;
        metadata.preparedComponent = { product, products, amounts: amounts.map(({ amount, unit }) => ({ amount, unit })),
          anchorIndex, yieldFactor, remainingMethod };
      }
      if (metadata.nutritionReview) metadata.nutritionReview = { status: metadata.nutritionReview.status };
      const outcome = entry.menuOutcome;
      return { id, at, spent, labels, ingredients: ingredients.map(cleanIngredient),
        base: base.map(cleanIngredient), baseYield, taste, juice, note,
        ...(scaleFactor ? { scaleFactor, planned: planned.map(cleanIngredient) } : {}),
        ...metadata,
        ...(entry.actualNutrition ? { actualNutrition: publicCookActual(entry.actualNutrition) } : {}),
        ...(outcome ? { menuOutcome: { applied: outcome.applied, failures: outcome.failures } } : {})
      };
    });
  }

  // В старой книге могло сохраниться «1/2» в самом количестве. Только
  // для местных записей приводим такие дроби к числу в копии состава.
  // Исходный дневник и правила проверки входящего файла не меняем.
  function localEntry(entry) {
    const normalize = item => {
      const { amount } = item;
      if (typeof amount !== "string" || Number.isFinite(ingredientNumber(amount))) return item;
      const number = parseAmount(amount);
      if (!Number.isFinite(number)) return item;
      return { ...item, amount: number, sourceAmount: item.sourceAmount ?? amount };
    };
    return { ...entry, base: entry.base.map(normalize), ingredients: entry.ingredients.map(normalize),
      ...(entry.scaleFactor ? { planned: entry.planned.map(normalize) } : {}) };
  }

  function makeBackup(owner) {
    const logs = [];
    // Удалённое блюдо могло остаться в дневнике. Включаем и эти записи,
    // чтобы их можно было вернуть после восстановления исходной книги.
    const prefix = "recipes.cookLog.";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const ids = JSON.parse(key.slice(prefix.length));
      if (!Array.isArray(ids) || ids[0] !== owner || !bookId(ids[1]) || key !== cookLogKey(ids[1], owner)) continue;
      const entries = cleanLog(JSON.parse(localStorage.getItem(key)).map(localEntry), ids[1]);
      if (entries.length) logs.push({ id: ids[1], entries });
    }
    const cookware=cookWeights.vessels(owner);
    return { format, version: 1, owner, logs, ...(cookware.length?{cookware}:{}) };
  }

  el("cookBackupSave").addEventListener("click", () => {
    const owner = displayedOwner();
    try {
      if (!ready(owner)) return stale();
      const data = makeBackup(owner);
      const n = data.logs.reduce((sum, log) => sum + log.entries.length, 0);
      if (!n && !data.cookware) return alert("Здесь ещё нет завершённых готовок. Сохраните результат приготовления в дневнике.");
      const what=[n && count(n)+" с личными заметками", data.cookware && "список посуды ("+data.cookware.length+")"].filter(Boolean);
      if (!confirm(ownerLabel() + ".\n\nСкачать " + what.join(" и ") + "? Файл можно прочитать без пароля.")) return;
      if (!ready(owner)) return stale();
      downloadJson(data, exportFilename().replace("recipes-", "diary-"));
    } catch {
      alert("Не удалось создать копию. Проверьте записи в дневнике и доступ к хранилищу браузера.");
    }
  });

  function prepare(logs, owner, cookware=[]) {
    const source = localStorage.getItem(STORAGE_KEYS.recipes);
    const existing = new Set((source === null ? recipes : JSON.parse(source)).map(r => r.id));
    const before = new Map([[STORAGE_KEYS.recipes, source]]);
    const changes = {};
    let added = 0, repeated = 0, missing = 0;
    if (!bookRows(logs)) throw new Error("Неизвестный список рецептов");
    for (const { id, entries } of logs) {
      const rows = cleanLog(entries, id);
      if (!existing.has(id)) { missing += rows.length; continue; }
      const key = cookLogKey(id, owner);
      const raw = localStorage.getItem(key);
      before.set(key, raw);
      const saved = raw === null ? [] : JSON.parse(raw);
      if (!bookRows(saved, entry => validEntry(localEntry(entry), id))) throw new Error("Повреждён местный дневник");
      const seen = new Set(saved.map(entry => entry.id));
      const fresh = rows.filter(entry => !seen.has(entry.id));
      repeated += rows.length - fresh.length;
      if (!fresh.length) continue;
      added += fresh.length;
      changes[key] = JSON.stringify([...saved, ...fresh].sort((a, b) => b.at - a.at));
    }
    let vesselsAdded=0, vesselsSkipped=0;
    if (!cookWeights.validVessels(cookware)) throw Error("Повреждён список посуды");
    if (cookware.length) {
      const key=cookWeights.key(owner);
      before.set(key,localStorage.getItem(key));
      const items=cookWeights.vessels(owner);
      for (const v of cookware) {
        if (items.some(x=>x.id===v.id || x.name.toLowerCase()===v.name.toLowerCase() && x.grams===v.grams)) {
          vesselsSkipped++;
          continue;
        }
        const vessel=cookWeights.cleanVessel(v);
        for(let i=2;items.some(x=>x.name.toLowerCase()===vessel.name.toLowerCase());i++){
          const suffix=" ("+i+")";
          vessel.name=v.name.slice(0,60-suffix.length).trimEnd()+suffix;
        }
        items.push(vessel);
        vesselsAdded++;
      }
      if (vesselsAdded) changes[key]=JSON.stringify(items);
    }
    const summary = (vesselsAdded ? "\nНовая посуда · "+vesselsAdded : "") +
      (vesselsSkipped ? "\nПропущено совпадений по посуде · "+vesselsSkipped : "") +
      (repeated ? "\nУже в дневнике · " + repeated : "") +
      (missing ? "\nНет рецепта в книге · " + missing + ". Сначала верните исходные рецепты." : "");
    return { added, vesselsAdded, summary, before, changes };
  }

  el("cookBackupLoad").addEventListener("click", () => picker.click());
  // Выбор файла не меняет текст формы добавления профиля. У неё свой
  // признак несохранённых изменений на всём окне настроек.
  picker.addEventListener("input", event => event.stopPropagation());
  picker.addEventListener("change", async () => {
    const owner = displayedOwner();
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    let plan;
    try {
      const data = JSON.parse(await file.text());
      if (!ready(owner)) return stale();
      if (data?.format !== format || data.version !== 1) {
        return alert("Выберите файл, который вы получили по кнопке «Скачать дневник». Копию книги открывайте в разделе «Книга».");
      }
      if (data.owner !== owner) {
        return alert("Дневник относится к другому профилю. Откройте исходную книгу и выберите того же человека.");
      }
      plan = prepare(data.logs, owner, data.cookware);
    } catch {
      return alert("Не удалось проверить записи. Выберите исправную копию дневника. Данные не изменились.");
    }
    if (!plan.added && !plan.vesselsAdded) return alert("Новых записей нет." + plan.summary);
    if (!confirm(ownerLabel() + ".\n\nДобавить " + count(plan.added) + "?" + plan.summary +
        "\n\nСуществующие записи и оценки останутся без изменений.")) return;
    try {
      if (!ready(owner) || [...plan.before].some(([key, old]) => localStorage.getItem(key) !== old)) return stale();
      writeStorageBatch(plan.changes);
    } catch {
      return alert("Не удалось восстановить дневник. Освободите место в браузере и попробуйте ещё раз.");
    }
    const selected = recipes.find(r => r.id === selectedId);
    if (selected) renderCookHistory(selected);
    if (plan.vesselsAdded) cookWeights.settings(owner);
    alert("Дневник восстановлен. Новых записей — " + plan.added + "." + (plan.vesselsAdded?" Добавлено предметов посуды — "+plan.vesselsAdded+".":""));
  });
}

// История и посуда принадлежат конкретному повару в этом браузере.
// Используем сохранённые граммы, чтобы правка справочника не меняла прошлые замеры.
const cookWeights = (() => {
  const positive = n => Number.isFinite(n) && n > 0;
  const round = n => Math.round(n * 1000) / 1000;
  const key = owner => owner == null ? "recipes.cookware" : "recipes.cookware." + owner;
  const validName = s => typeof s === "string" && s.trim().length > 0 && s.length <= 60;
  const validVessels = list => bookRows(list, v => validName(v.name) && positive(v.grams));
  const cleanVessel = ({ id, name, grams }) => ({ id, name, grams });
  const cleanWeight = ({ name, tare, gross }) => ({ name, tare, gross });
  const net = (gross,tare) => positive(gross) && positive(tare) && gross > tare &&
    positive(round(gross-tare)) ? round(gross-tare) : null;
  const validWeight = (w, grams) => bookObject(w) && validName(w.name) &&
    positive(grams) && net(w.gross,w.tare)===grams;
  function vessels(owner) {
    const raw=localStorage.getItem(key(owner));
    const list=raw==null ? [] : JSON.parse(raw);
    if (!validVessels(list)) throw Error("Список посуды повреждён");
    return list.map(cleanVessel);
  }

  function composition(items) {
    const parts=new Map();
    let grams=0;
    for (const item of items) {
      if (!item.known) return null;
      const weight=item.grams ?? (item.unit==="по вкусу" ? 0 : null);
      const retained=weight-(item.discardedGrams || 0);
      if (weight==null || !Number.isFinite(retained) || retained < -1e-8) return null;
      const name=item.product;
      parts.set(name,(parts.get(name)||0)+Math.max(0,retained));
      grams+=Math.max(0,retained);
    }
    return positive(grams) ? {grams,parts} : null;
  }
  function similar(a,b) {
    if (!a || !b || a.parts.size!==b.parts.size) return false;
    for (const [name,n] of a.parts) {
      if (!b.parts.has(name)) return false;
      const expected=n/a.grams, actual=b.parts.get(name)/b.grams;
      // До 2% относительного расхождения доли каждого продукта на округление мер.
      if (Math.abs(expected-actual)>0.02*Math.max(expected,actual)+1e-10) return false;
    }
    return true;
  }
  function forecast(recipe,run,history) {
    const rows=run.ingredients.map(ing=>({...ing,...calcIngredient(ing)}));
    if (rows.some(i=>i.invalidDiscard || !positive(i.grams) && i.unit!=="по вкусу")) return null;
    const batch=composition(rows);
    if (!batch || run.preparedComponent || run.nutritionReview?.status==="needs-review") return null;
    const labels=run.labels || (run.steps || []).map(s=>s.text ?? s);
    const samples=[],seen=new Set();
    for (const entry of history) {
      const actual=entry?.actualNutrition;
      if (!actual?.total?.yieldMeasured || !validCookActual(actual) || !positive(actual.yieldGrams) ||
          actual.total.yieldFromBase || entry.predictedYieldGrams || entry.nutritionReview?.status==="needs-review" ||
          positive(entry.actualYieldGrams) && entry.actualYieldGrams!==actual.yieldGrams ||
          actual.cookId!==entry.id || actual.recipeId!==recipe.id || run.id===entry.id || seen.has(entry.id) ||
          !Number.isFinite(entry.at) || !entry.method || entry.method!==(run.method || "raw") ||
          JSON.stringify(labels)!==JSON.stringify(entry.labels) || !actual.total.complete ||
          entry.preparedComponent || (entry.nutritionBasis??null)!==(run.nutritionBasis??null)) continue;
      const previous=composition(actual.ingredients);
      if (!similar(batch,previous)) continue;
      const ratio=actual.yieldGrams/previous.grams;
      if (!positive(ratio)) continue;
      samples.push({at:entry.at,ratio,raw:previous.grams,weight:actual.yieldGrams});
      seen.add(entry.id);
    }
    samples.sort((a,b)=>b.at-a.at);
    const ratios=samples.map(s=>s.ratio).sort((a,b)=>a-b);
    const mid=Math.floor(ratios.length/2);
    const median=ratios.length<3 ? null : ratios.length%2 ? ratios[mid] : (ratios[mid-1]+ratios[mid])/2;
    const grams=round(batch.grams*median);
    return {samples, median, raw:batch.grams, grams:positive(grams)?grams:null};
  }
  function suggestion(recipe,run,log=cookLog(recipe.id)) {
    if (!log.length) return null;
    return forecast(recipe,run,log);
  }
  function summary(model) {
    return `По дневнику ≈ ${gramsText(model.grams)} г. Выход ${fmt(100*model.median,1)}% от ${gramsText(model.raw)} г.`;
  }
  function historyHtml(recipe,log) {
    const model=suggestion(recipe,recipe,log);
    if (!model?.samples.length) return "";
    const rows=model.samples.map(s=>`<li>${esc(new Date(s.at).toLocaleDateString("ru-RU"))} · ${gramsText(s.raw)} → ${gramsText(s.weight)} г · ${fmt(s.ratio*100,1)}%</li>`).join("");
    return `<details class="cook-yield-history"><summary>Выход блюда · замеров ${model.samples.length}</summary>
      <p>${model.grams?summary(model):"Для прогноза нужно хотя бы три взвешивания с тем же составом и способом приготовления."}</p>
      <p class="hint">Сравниваем доли продуктов после вычета остатков. Учитываем только взвешенные блюда этого профиля. Для прогноза берём медиану процентов выхода.</p>
      <ul>${rows}</ul></details>`;
  }
  function predictedHtml(model,entry) {
    if (!model?.grams) return "";
    return `<label class="checkbox-label cook-predict" id="cookPredictionLabel">
      <input type="checkbox" id="cookPrediction" value="${model.grams}" ${entry.predictedYieldGrams===model.grams?"checked":""}>
      <span>Использовать прогноз для этой готовки<br><span class="hint">${summary(model)} Замеров в дневнике — ${model.samples.length}. Взвешивание заменит прогноз.</span></span></label>`;
  }
  function options(list) {
    return '<option value="">Ввести вес посуды</option>'+list.map(v=>`<option value="${esc(v.id)}">${esc(v.name)} · ${gramsText(v.grams)} г</option>`).join("");
  }
  function safeList(owner) {
    try {return vessels(owner);} catch {return null;}
  }
  function editor(list,id) {
    return `<label>Моя посуда<select id="${id}Select" class="select-input">${options(list||[])}</select></label>
      <div class="cook-actual-fields">
        <label>Название<input id="${id}Name" type="text" placeholder="Кастрюля 5 л" maxlength="60"></label>
        <label>Пустая, г<input id="${id}Tare" type="number" inputmode="decimal" min="0" step="any" placeholder="1250"></label>
      </div>
      <div class="cook-vessel-actions"><button type="button" class="cook-link" id="${id}Save" ${list?"":"disabled"}>Сохранить посуду</button>
        <button type="button" class="cook-link" id="${id}Remove" hidden>Удалить из списка</button></div>
      <p id="${id}Status" role="status" class="hint">${list?"":"Не удалось прочитать список. Записи сохранены. Вес можно ввести вручную."}</p>`;
  }
  function render(entry) {
    const w=entry.weighing;
    const model=cook.editingResult?null:suggestion(cook.recipe,entry);
    return `<label class="checkbox-label cook-weigh-toggle"><input type="checkbox" id="cookWithVessel" ${w?"checked":""} aria-controls="cookVesselFields">Взвесить вместе с посудой</label>
      <div class="cook-vessel" id="cookVesselFields" ${w?"":"hidden"}>
        ${editor(safeList(cook.owner),"cookVessel")}
        <label>На весах с посудой, г<input id="cookGross" type="number" step="any" min="0" inputmode="decimal" placeholder="4850"></label>
        <p id="cookNet" role="status"></p>
      </div>${predictedHtml(model,entry)}`;
  }

  function bindEditor(owner,id,changed) {
    const field=suffix=>el(id+suffix);
    const select=field("Select"), name=field("Name"), tare=field("Tare");
    const save=field("Save"), remove=field("Remove"), status=field("Status");
    let list=safeList(owner);
    function selectItem(item) {
      name.value=item?.name||"";
      tare.value=item?.grams??"";
      remove.hidden=!item;
      save.textContent=item?"Обновить посуду":"Сохранить посуду";
    }
    select.onchange=()=>{
      selectItem(list?.find(v=>v.id===select.value));
      status.textContent="";
      changed();
    };
    function persist(deleting) {
      try {
        const item=list?.find(v=>v.id===select.value);
        if (deleting && (!item || !confirm("Убрать «"+item.name+"» из списка? Прошлые взвешивания сохранятся."))) return;
        const current=vessels(owner);
        if (!list || JSON.stringify(current)!==JSON.stringify(list) ||
            (id==="myVessel" ? currentMemberId() : cook?.owner)!==owner) {
          status.textContent="Список или профиль изменился. Откройте экран заново.";
          return;
        }
        const grams=tare.valueAsNumber, title=name.value.trim();
        if (!deleting) {
          if (!validName(title)) { status.textContent="Укажите название для списка."; name.focus(); return; }
          if (!positive(grams)) { status.textContent="Укажите вес пустой посуды больше нуля."; tare.focus(); return; }
          if (list.some(v=>v.id!==item?.id && v.name.toLowerCase()===title.toLowerCase())) {
            status.textContent="Такое название уже есть. Выберите посуду из списка или уточните название."; return;
          }
        }
        const next={id:item?.id||newId("vessel"),name:title,grams};
        const updated=deleting ? list.filter(v=>v!==item) : item ? list.map(v=>v===item?next:v) : [...list,next];
        if (!validVessels(updated)) throw Error("Некорректная запись");
        writeStorageBatch({[key(owner)]:JSON.stringify(updated)});
        list=updated;
        select.innerHTML=options(list);
        select.value=deleting?"":next.id;
        selectItem(deleting?null:next);
        status.textContent=deleting?"Посуда удалена из списка.":"Сохранено в этом профиле.";
        changed();
      } catch {
        status.textContent="Не удалось обновить список. Проверьте доступ к хранилищу браузера.";
      }
    }
    save.onclick=()=>persist(false);
    remove.onclick=()=>persist(true);
    return {list,select,selectItem};
  }
  function settings(owner) {
    const backup=el("cookBackup");
    if (!backup) return;
    let box=el("cookVessels");
    if (!box) {
      box=document.createElement("details");
      box.id="cookVessels"; box.className="cook-vessel";
      backup.querySelector("p").after(box);
      box.addEventListener("input",e=>e.stopPropagation());
      box.addEventListener("change",e=>e.stopPropagation());
    }
    box.innerHTML=`<summary>Моя посуда</summary><p class="hint">Взвесьте пустую посуду один раз. Список хранится в этом профиле на устройстве и входит в копию дневника.</p>${editor(safeList(owner),"myVessel")}`;
    bindEditor(owner,"myVessel",()=>{});
  }
  function sync() {
    const withVessel=el("cookWithVessel").checked, weight=el("cookActualYield");
    const container=el("cookVesselFields");
    const previous=weight.readOnly;
    weight.readOnly=withVessel;
    container.hidden=!withVessel;
    if (withVessel) {
      const gross=el("cookGross").valueAsNumber, tare=el("cookVesselTare").valueAsNumber;
      const grams=net(gross,tare);
      weight.value=grams??"";
      el("cookNet").textContent=grams ? "Вес блюда без посуды — "+gramsText(grams)+" г." :
        positive(tare)&&positive(gross) ? "Общий вес должен превышать вес пустой посуды." : "Введите вес пустой посуды и общий вес.";
    } else if (previous) weight.value="";
    const prediction=el("cookPrediction");
    if (prediction) {
      prediction.disabled=withVessel || weight.value!=="" || weight.validity.badInput;
      if (prediction.disabled) prediction.checked=false;
    }
  }
  function initResult(entry) {
    const changed=()=>el("cookWithVessel").dispatchEvent(new Event("input",{bubbles:true}));
    const {list,select,selectItem}=bindEditor(cook.owner,"cookVessel",changed);
    if (entry.weighing) {
      const w=entry.weighing;
      const match=list?.find(v=>v.grams===w.tare && v.name===w.name);
      if (match) {select.value=match.id; selectItem(match);}
      else {el("cookVesselTare").value=w.tare; el("cookVesselName").value=w.name;}
      el("cookGross").value=w.gross;
    }
    sync();
    updateCookActualPreview(readCookActualFields());
  }
  function read(values,report) {
    const toggle=el("cookWithVessel");
    if (!toggle) return values;
    if (toggle.checked) {
      const gross=el("cookGross"), tare=el("cookVesselTare");
      const grams=net(gross.valueAsNumber,tare.valueAsNumber);
      if (!grams) {
        if (report) {
          const field=positive(tare.valueAsNumber)?gross:tare;
          field.focus();field.setCustomValidity(el("cookNet").textContent);field.reportValidity();field.setCustomValidity("");
        }
        return null;
      }
      values.actualYieldGrams=grams;
      values.weighing={name:el("cookVesselName").value.trim()||"Посуда",tare:tare.valueAsNumber,gross:gross.valueAsNumber};
    } else values.weighing=null;
    const prediction=el("cookPrediction");
    values.predictedYieldGrams=!values.actualYieldGrams && prediction?.checked ? Number(prediction.value) : null;
    return values;
  }
  return {key,validVessels,cleanVessel,vessels,net,validWeight,cleanWeight,forecast,suggestion,summary,
    historyHtml,render,settings,sync,initResult,read};
})();
