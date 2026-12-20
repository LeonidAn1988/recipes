// Секундомер ведёт один активный шаг. Фоновая вкладка и заблокированный
// экран не прерывают отсчёт. Выход из режима готовки ставит его на паузу.
function startCookSession(recipe) {
  const steps = (recipe.steps || []).map(({ image, ...step }) => step);
  return {
    id: newId("cook"), since: Date.now(), spent: Array(Math.max(1, steps.length)).fill(0),
    steps, base: recipe.ingredients, baseYield: recipe.yieldGrams ?? null, ingredients: structuredClone(recipe.ingredients),
    used: {}
  };
}

function validCookSession(run) {
  return run && typeof run.id === "string" && Array.isArray(run.spent) &&
    run.spent.every(t => Number.isFinite(t) && t >= 0) && (run.since === null || Number.isFinite(run.since)) &&
    Array.isArray(run.steps) && run.spent.length === Math.max(1, run.steps.length) &&
    Array.isArray(run.base) && Array.isArray(run.ingredients) && run.used && typeof run.used === "object";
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
  set(el("cookTotal"), cookDuration(totalCookTime(run) + elapsed));
  el("cookStepWatch").hidden = !run.steps.length;
  set(el("cookStepLabel"), `Шаг ${cook.step + 1}`);
  set(el("cookElapsed"), cookDuration(run.spent[cook.step] + elapsed));
  const button = el("cookWatch").querySelector("button");
  set(button, paused ? "Продолжить" : "Пауза");
  const label = paused ? "Продолжить отсчёт времени готовки" : "Пауза секундомера готовки";
  if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
  el("cookWatch").classList.toggle("paused", paused);
}

function toggleCookWatch() {
  const state = settleCookTime();
  if (cook.state.session.since == null) state.session.since = state.session.stoppedAt;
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
  const changes = [];
  after.forEach((item, i) => {
    const old = before[keys.indexOf(currentKeys[i])];
    if (!old) changes.push(`Добавлено · ${item.product} ${ingredientLabel(item)}`);
    else if (!sameCookIngredients([old], [item])) {
      const was = ingredientLabel(old);
      const now = ingredientLabel(item);
      const detail = JSON.stringify(old.stepAmounts) !== JSON.stringify(item.stepAmounts)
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

function cookChangePanel(run) {
  const current = recipes.find(r => r.id === cook.recipe.id);
  const expected = cookPublicationBase(run);
  const matches = current && sameCookIngredients(current.ingredients, run.ingredients);
  const changes = ingredientChanges(matches ? run.base : expected.ingredients, run.ingredients);
  if (!changes.length) return "";
  const conflict = !current || !sameIngredientVersion(current, expected);
  const explanation = matches ? "Этот состав уже в книге." : conflict
    ? "Рецепт в книге изменился. После сохранения выберите нужный состав в дневнике."
    : "В книге останется прежний состав. Если этот вариант лучше, его можно сделать основным.";
  return `<section class="cook-changes"><h3>Что изменилось</h3>${cookChangesHtml(changes)}
    <p class="hint">${explanation}</p>${matches || conflict ? "" :
      '<button class="btn btn-secondary" type="button" data-cook="publish">Сохранить как новую версию</button>'}</section>`;
}

// В книгу попадает только подтверждённая замена состава. Проверяем, что
// после открытия экрана другая вкладка не обновила или не удалила рецепт.
function makeCookVersion(expected, ingredients, yieldGrams = null) {
  const note = expected.yieldGrams && !yieldGrams ? " Вес готового блюда понадобится измерить заново." : "";
  if (!confirm(`Сделать этот состав основным в семейной книге? Предыдущую версию можно вернуть.${note}`)) return false;
  const latest = readJson(STORAGE_KEYS.recipes, recipes);
  const current = latest.find(r => r.id === expected.id);
  if (!current || !sameIngredientVersion(current, expected)) {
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
  if (!current || !sameIngredientVersion(current, cookPublicationBase(run))) {
    alert("Состав в книге изменился. Сравните варианты в дневнике после готовки.");
    return;
  }
  if (!makeCookVersion(current, run.ingredients)) return;
  if (!cook.editingResult) {
    const state = structuredClone(cook.state);
    state.session.published = { ingredients: structuredClone(run.ingredients), yieldGrams: null };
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
    base: run.base, baseYield: run.baseYield, published: run.published, ...run.feedback
  };
}

function startCookReview() {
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

function resumeFromReview() {
  const state = structuredClone(cook.state);
  const run = state.session;
  run.feedback = readCookFeedback();
  if (run.resumeAfterReview) run.since = Date.now();
  delete run.reviewAt;
  if (!commitCook(state)) return;
  cook.review = null;
  renderCook();
  el("cookWatch").querySelector("button").focus();
}

function saveCookResult() {
  const id = cook.recipe.id;
  const entry = { ...cook.review, ...readCookFeedback() };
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
  if (cook.editingResult) {
    try { writeStorageBatch(extra); return true; }
    catch {
      alert("Не удалось сохранить оценку. Освободите место в браузере и попробуйте ещё раз.");
      return false;
    }
  }
  return saveCookState(id, { finished: true }, extra);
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
  body.innerHTML = `<section class="cook-result">
    <h2 tabindex="-1">Как получилось?</h2>
    <div class="cook-report">Время готовки <strong>${cookDuration(totalCookTime(entry))}</strong></div>
    ${cookTimeDetails(entry)}
    ${cookChangePanel(entry)}
    ${cookScore("taste", "Вкус", "Не понравилось", "Очень вкусно", entry.taste)}
    ${cookScore("juice", "Сочность", "Суховато", "Очень сочно", entry.juice)}
    <label class="cook-note">Заметки для следующего раза
      <textarea id="cookNote" rows="3" placeholder="Например, чуть меньше муки и на минуту меньше жарить">${esc(entry.note)}</textarea>
    </label>
    <p class="hint">Оценки можно пропустить или добавить позже. Дневник хранится на этом устройстве.</p>
    <div class="cook-tools">
      ${cook.editingResult ? "" : '<button type="button" class="btn btn-secondary" data-cook="back-to-cook">К шагам</button>'}
      <button type="button" class="btn btn-primary" data-cook="save-result">Сохранить результат</button>
    </div>
    </section>`;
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
    return `<li><span>${esc(item.product)}${parts.length ? "<br><small>"+esc(parts.join(", "))+"</small>" : ""}</span>
      <b>${esc(ingredientLabel(item))}</b></li>`;
  }).join("")}</ul>`;
}

function cookVersionLink(recipe, entry, kind) {
  const current = kind === "version" ? sameIngredientVersion(recipe, entry) : sameCookIngredients(recipe.ingredients, entry.ingredients);
  if (current) return '<p class="hint">Как в текущем рецепте</p>';
  if (missingPortionStep(recipe, entry.ingredients)) return '<p class="hint">В рецепте изменились шаги. Перенесите нужные количества в редакторе.</p>';
  const label = kind === "version" ? "Вернуть этот состав" : "Сделать основным в книге";
  return `<button type="button" class="btn btn-secondary" data-${kind}="${esc(entry.id)}">${label}</button>`;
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
      <details class="cook-log"><summary>Мои приготовления (${results.length})</summary>
      <p class="hint">На этом устройстве, в текущем профиле.</p>
      ${results.map(entry => `<details class="cook-entry">
        <summary>${cookDate(entry.at)} · ${cookDuration(totalCookTime(entry))}</summary>
        ${ratingText(entry) ? `<p>${esc(ratingText(entry))}</p>` : ""}
        ${entry.note ? `<p class="cook-memo">${esc(entry.note)}</p>` : ""}
        <button type="button" class="cook-link" data-rate="${esc(entry.id)}">Оценки и заметки</button>
        ${cookTimeDetails(entry)}
        ${cookChangesHtml(ingredientChanges(entry.base, entry.ingredients))}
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
  root.onclick = e => {
    const button = e.target.closest("button");
    if (!button) return;
    if (owner !== currentMemberId()) {
      renderRecipesView();
      return;
    }
    const { rate, result, version, repeat } = button.dataset;
    const item = version ? versions.find(v => v.id === version) : results.find(r => r.id === (result || rate || repeat));
    if (!item) return;
    if (repeat) return openCookMode(recipe, null, item);
    if (rate) return openCookMode(recipe, item);
    if (!makeCookVersion(recipe, item.ingredients, item.yieldGrams)) return;
    renderRecipesView();
    el("cookHistory").querySelector(".cook-versions").open = true;
    el("cookHistory").querySelector(".cook-versions summary").focus();
    announce("Состав сохранён как новая версия.");
  };
}

function initCookJournal() {
  initCookBackup();
  // При перезагрузке страницы с незаконченной оценкой вернём и введённый текст.
  el("cookBody").addEventListener("input", () => {
    if (!cook?.review || cook.editingResult) return;
    const state = structuredClone(cook.state);
    state.session.feedback = readCookFeedback();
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
  function validEntry(entry) {
    const text = s => typeof s === "string";
    const score = n => n == null || (Number.isInteger(n) && n >= 1 && n <= 5);
    if (!Number.isSafeInteger(entry.at) || !Number.isFinite(new Date(entry.at).getTime()) ||
        !score(entry.taste) || !score(entry.juice) || !text(entry.note) ||
        !bookList(entry.labels, text) ||
        !bookList(entry.spent, n => Number.isSafeInteger(n) && n >= 0) ||
        entry.spent.length !== Math.max(1, entry.labels.length)) return false;
    const at = new Date(entry.at).toISOString();
    return validIngredientHistory({ ingredientVersionId: "result", ingredientVersions: [
      { id: "base", at, ingredients: entry.base, yieldGrams: entry.baseYield },
      { id: "result", at, ingredients: entry.ingredients }
    ] });
  }

  // Только поля, которые формирует дневник. Произвольные свойства из
  // внешнего файла не должны переходить в рабочий состав при повторе.
  function cleanIngredient({ product, unit, amount, sourceAmount, waste, cookUses, stepAmounts }) {
    return { product, unit, amount, sourceAmount, waste, cookUses,
      stepAmounts: stepAmounts?.map(({ stepId, amount }) => ({ stepId, amount })) };
  }

  function cleanLog(log) {
    if (!bookRows(log, validEntry)) throw new Error("Повреждён дневник");
    return log.map(({ id, at, spent, labels, ingredients, base, baseYield, taste, juice, note }) =>
      ({ id, at, spent, labels, ingredients: ingredients.map(cleanIngredient),
        base: base.map(cleanIngredient), baseYield, taste, juice, note }));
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
    return { ...entry, base: entry.base.map(normalize), ingredients: entry.ingredients.map(normalize) };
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
      const entries = cleanLog(JSON.parse(localStorage.getItem(key)).map(localEntry));
      if (entries.length) logs.push({ id: ids[1], entries });
    }
    return { format, version: 1, owner, logs };
  }

  el("cookBackupSave").addEventListener("click", () => {
    const owner = displayedOwner();
    try {
      if (!ready(owner)) return stale();
      const data = makeBackup(owner);
      const n = data.logs.reduce((sum, log) => sum + log.entries.length, 0);
      if (!n) return alert("Здесь ещё нет завершённых готовок. Сохраните результат приготовления в дневнике.");
      if (!confirm(ownerLabel() + ".\n\nСкачать " + count(n) + " с личными заметками? Файл можно прочитать без пароля.")) return;
      if (!ready(owner)) return stale();
      downloadJson(data, exportFilename().replace("recipes-", "diary-"));
    } catch {
      alert("Не удалось создать копию. Проверьте записи в дневнике и доступ к хранилищу браузера.");
    }
  });

  function prepare(logs, owner) {
    const source = localStorage.getItem(STORAGE_KEYS.recipes);
    const existing = new Set((source === null ? recipes : JSON.parse(source)).map(r => r.id));
    const before = new Map([[STORAGE_KEYS.recipes, source]]);
    const changes = {};
    let added = 0, repeated = 0, missing = 0;
    if (!bookRows(logs)) throw new Error("Неизвестный список рецептов");
    for (const { id, entries } of logs) {
      const rows = cleanLog(entries);
      if (!existing.has(id)) { missing += rows.length; continue; }
      const key = cookLogKey(id, owner);
      const raw = localStorage.getItem(key);
      before.set(key, raw);
      const saved = raw === null ? [] : JSON.parse(raw);
      if (!bookRows(saved, entry => validEntry(localEntry(entry)))) throw new Error("Повреждён местный дневник");
      const seen = new Set(saved.map(entry => entry.id));
      const fresh = rows.filter(entry => !seen.has(entry.id));
      repeated += rows.length - fresh.length;
      if (!fresh.length) continue;
      added += fresh.length;
      changes[key] = JSON.stringify([...saved, ...fresh].sort((a, b) => b.at - a.at));
    }
    const summary = (repeated ? "\nУже в дневнике · " + repeated : "") +
      (missing ? "\nНет рецепта в книге · " + missing + ". Сначала верните исходные рецепты." : "");
    return { added, summary, before, changes };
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
      plan = prepare(data.logs, owner);
    } catch {
      return alert("Не удалось проверить записи. Выберите исправную копию дневника. Данные не изменились.");
    }
    if (!plan.added) return alert("Новых записей нет." + plan.summary);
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
    alert("Дневник восстановлен. Новых записей — " + plan.added + ".");
  });
}
