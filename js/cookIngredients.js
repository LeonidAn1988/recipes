// В режиме готовки меняем одну строку рабочего состава. До «Применить»
// даже быстрые поправки количества остаются только в форме.
function openCookIngredientEditor(index = null) {
  if (!cook || el("cookIngredientEditor")) return;
  const ingredients = cook.recipe.ingredients || [];
  const adding = index === null;
  const original = adding ? { product: "", unit: "г" } : ingredients[index];
  if (!original) return;
  const portion = !adding && cook.tab !== "ings" && portionAt(original, cook.recipe.steps[cook.step]);
  const allocated = original.stepAmounts?.length > 0;
  const onStep = portion && original.unit !== "по вкусу";
  const split = portion && original.stepAmounts.length > 1;

  const dialog = document.createElement("dialog");
  dialog.id = "cookIngredientEditor";
  dialog.className = "modal-content modal-narrow";
  dialog.setAttribute("aria-labelledby", "cookIngredientHeading");
  dialog.innerHTML = `
    <form novalidate>
      <h2 id="cookIngredientHeading" tabindex="-1" ${adding ? "" : "autofocus"}>${adding ? "Добавить продукт" : "Изменить продукт"}</h2>
      <label>Продукт
        <input id="cookIngredientProduct" type="text" placeholder="Например, морковь"
          required ${adding ? "autofocus" : ""} aria-describedby="cookProductError cookProductAdvice">
      </label>
      <p class="field-error" id="cookProductError" role="alert"></p>
      <div class="cook-quantity">
        <label>${onStep ? "На этот шаг" : "Количество"}
          <input id="cookIngredientAmount" type="text" placeholder="200 или 1/2" autocomplete="off"
            aria-describedby="cookAmountError cookAmountHint">
        </label>
        <label>Единица<select id="cookIngredientUnit"></select></label>
      </div>
      <p class="field-error" id="cookAmountError" role="alert"></p>
      <div class="cook-adjust">
        <button type="button" class="btn btn-secondary" data-amount-delta="-1"></button>
        <button type="button" class="btn btn-secondary" data-amount-delta="1"></button>
        <button type="button" class="btn btn-secondary" data-to-taste>По вкусу</button>
      </div>
      <p id="cookAmountHint" aria-live="polite"></p>
      <span class="visually-hidden" id="cookAdjustedAmount" role="status"></span>
      <p id="cookProductAdvice"></p>
      <details class="cook-discard" ${original.discardedGrams != null ? "open" : ""}>
        <summary>Учесть остаток <span id="cookDiscardSummary"></span></summary>
        <p id="cookDiscardHelp">Сколько масла, заливки или маринада осталось за всю готовку? Введите 0, если всё вошло в блюдо. Пустое поле оставляет расчёт по рецепту.</p>
        <div class="cook-discard-fields">
          <label>Не вошло
            <input id="cookDiscard" type="text" inputmode="decimal" placeholder="По рецепту" autocomplete="off"
              aria-describedby="cookDiscardHelp cookDiscardError cookDiscardNet">
          </label>
          <label>Мера
            <select id="cookDiscardUnit" aria-label="Единица остатка">
              <option value="g">г</option>
              <option value="percent">%</option>
            </select>
          </label>
        </div>
        <p id="cookDiscardNet" aria-live="polite"></p>
        <p>Указанный остаток заменяет расчётные потери при нагреве. Для однородной смеси задайте одинаковый процент у каждого компонента.</p>
      </details>
      <p class="field-error" id="cookDiscardError" role="alert"></p>
      <p>Меняется только эта готовка. В конце можно сохранить новую версию рецепта.</p>
      ${split ? '<button type="button" class="btn btn-block btn-secondary" data-portion-remove>Убрать с этого шага</button>' : ""}
      ${adding || ingredients.length < 2 ? "" :
        '<button type="button" class="btn" data-ingredient-remove>Убрать из всей готовки</button>'}
      <p class="field-error" id="cookIngredientError" role="alert" tabindex="-1"></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-ingredient-cancel>Отмена</button>
        <button type="submit" class="btn btn-primary">${adding ? "Добавить" : "Применить"}</button>
      </div>
    </form>`;
  el("cookMode").appendChild(dialog);
  const form = dialog.querySelector("form");
  const product = el("cookIngredientProduct");
  const amount = el("cookIngredientAmount");
  const unit = el("cookIngredientUnit");
  const discardInput = el("cookDiscard");
  const discardUnit = el("cookDiscardUnit");
  const discardDetails = discardInput.closest("details");
  discardInput.value = original.discardedGrams != null ? formatAmount(original.discardedGrams, false) : "";
  const taste = form.querySelector("[data-to-taste]");
  const adjusters = form.querySelectorAll("[data-amount-delta]");
  const initialAmount = original.amount == null ? "" : formatAmount(Number(onStep ? portion.amount : original.amount), false);
  if (allocated) {
    unit.disabled = true;
    taste.disabled = true;
    if (onStep) product.readOnly = true;
  }
  product.value = original.product;
  amount.value = initialAmount;
  const closeProductSuggestions = attachProductSuggestions(product);
  let previousUnit = "г";
  let previousAmount = "";
  let step = 1;

  // Как в редакторе рецепта, автоподстановка допустима только при точном
  // или единственном совпадении с учётом регистра и е/ё.
  function productName() {
    if (product.value === original.product) return original.product;
    const text = product.value.trim().replace(/\s+/g, " ");
    const key = norm(text);
    const matches = PRODUCTS.filter(p => norm(p.name) === key);
    return matches.length === 1 ? matches[0].name : text;
  }

  function refreshUnits() {
    const current = unit.value || original.unit || "г";
    const options = Object.keys(getUnitsForProduct(findProduct(productName())));
    if (!options.includes(current)) options.push(current);
    if (current === "по вкусу" && !options.includes(previousUnit)) options.push(previousUnit);
    unit.replaceChildren(...options.map(u => new Option(u, u)));
    unit.value = current;
  }

  function fieldError(field, id, message) {
    el(id).textContent = message;
    if (message) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
  }

  function stepSize() {
    if (unit.value === "г" || unit.value === "мл") return parseAmount(amount.value) >= 100 ? 10 : 1;
    return ["ст.л.", "ч.л.", "стакан"].includes(unit.value) ? 0.5 : 1;
  }

  // Остаток принадлежит всей строке продукта. Количество на шаге меняет
  // общую закладку, но самостоятельно её на других шагах не переписывает.
  function draftIngredient() {
    const name = productName();
    const value = parseAmount(amount.value);
    const draft = { ...original, product: name, unit: unit.value,
      amount: onStep && value !== portion.amount
        ? Number((Number(original.amount) - portion.amount + value).toPrecision(15))
        : onStep ? original.amount : value };
    if (name !== original.product) delete draft.waste;
    return draft;
  }

  function updateDiscard(ingredient, commit = false) {
    if (!discardInput.value.trim()) {
      fieldError(discardInput, "cookDiscardError", "");
      el("cookDiscardSummary").textContent = "";
      el("cookDiscardNet").textContent = "";
      if (commit) delete ingredient.discardedGrams;
      return true;
    }
    const gross = ingredientGrossEdibleGrams(ingredient);
    const known = Number.isFinite(gross) && gross > 0;
    const entered = parseAmount(discardInput.value);
    const percent = discardUnit.value === "percent";
    const grams = percent ? gross * (entered / 100) : entered;
    const message = !Number.isFinite(entered) || entered < 0
      ? "Укажите остаток числом от нуля."
      : percent && entered > 100 ? "Остаток не может превышать 100%."
      : !known ? "Укажите массу продукта или очистите поле остатка."
      : !validIngredientDiscard({ ...ingredient, discardedGrams: grams })
        ? "За всю готовку можно вычесть не больше " + formatAmount(gross, false) + " г."
      : "";
    fieldError(discardInput, "cookDiscardError", message);
    const result = known && !message
      ? "В блюдо вошло " + formatAmount(Math.max(0, gross - grams)) + " г из " + formatAmount(gross) + " г" +
        (ingredient.waste ? " после очистки." : ".")
      : "";
    el("cookDiscardNet").textContent = result;
    el("cookDiscardSummary").textContent = message ? "· проверьте значение"
      : "· " + formatAmount(grams) + " г";
    if (!commit) return;
    if (message) {
      discardDetails.open = true;
      form.classList.add("editing-discard");
      discardInput.focus();
      return false;
    }
    ingredient.discardedGrams = Math.min(grams, gross);
    return true;
  }

  function updateControls(keepStep = false) {
    const toTaste = unit.value === "по вкусу";
    if (toTaste && !amount.disabled) {
      previousAmount = amount.value;
      amount.value = "";
    } else if (!toTaste && amount.disabled) {
      amount.value = previousAmount;
    }
    if (!toTaste) previousUnit = unit.value;
    amount.disabled = toTaste;
    amount.required = !toTaste;
    amount.placeholder = toTaste ? "Не нужно" : "200 или 1/2";
    taste.setAttribute("aria-pressed", String(toTaste));
    // После «− 10 г» от 100 г встречное нажатие должно вернуть ровно 100 г.
    if (!keepStep) step = stepSize();
    const value = parseAmount(amount.value);
    for (const button of adjusters) {
      const minus = button.dataset.amountDelta === "-1";
      button.textContent = (minus ? "− " : "+ ") + formatAmount(step) + " " + (toTaste ? previousUnit : unit.value);
      button.disabled = amount.readOnly || toTaste || (minus ? !(value > step) : !!amount.value.trim() && !positiveAmount(amount.value));
    }
    const name = productName();
    const known = findProduct(name);
    el("cookProductAdvice").textContent = name && (!known || !Object.hasOwn(getUnitsForProduct(known), unit.value))
      ? "Можно сохранить. Калорийность этого продукта не учтётся." : "";
    const correction = amountCorrection(amount, unit);
    el("cookAmountHint").textContent = correction
      ? correction.label + " при сохранении."
      : onStep ? "Всего в рецепте будет " + formatAmount(Number(original.amount) - portion.amount + (value || 0)) +
          " " + original.unit + ". Другие шаги сохранят свои количества."
      : allocated ? "Количество разделено по шагам. Для правки откройте нужный шаг."
      : adding ? "" : "Было " + ingredientLabel(original) + ".";
    updateDiscard(draftIngredient());
  }

  refreshUnits();
  updateControls();
  if (allocated && !onStep && unit.value !== "по вкусу") {
    amount.readOnly = true;
    for (const b of adjusters) b.disabled = true;
  }
  const signature = () => JSON.stringify([product.value, amount.value, unit.value, discardInput.value, discardUnit.value]);
  const initial = signature();
  form.addEventListener("focusin", e => {
    // При появлении клавиатуры в альбомной ориентации над ней остаётся
    // активная пара полей вместе с кнопкой применения.
    if (e.target.matches("input,select")) form.classList.toggle("editing-discard", discardDetails.contains(e.target));
  });
  let lastDiscardUnit = discardUnit.value;
  discardUnit.addEventListener("change", () => {
    const item = draftIngredient();
    const gross = ingredientGrossEdibleGrams(item);
    const entered = parseAmount(discardInput.value);
    if (lastDiscardUnit !== discardUnit.value && gross && Number.isFinite(entered)) {
      discardInput.value = formatAmount(discardUnit.value === "percent" ?
        entered / gross * 100 : entered / 100 * gross, false);
    }
    lastDiscardUnit = discardUnit.value;
    updateDiscard(item);
  });
  form.addEventListener("input", e => {
    if (discardDetails.contains(e.target)) return updateDiscard(draftIngredient());
    if (e.target === product) {
      refreshUnits();
      fieldError(product, "cookProductError", "");
    } else fieldError(amount, "cookAmountError", "");
    updateControls();
  });
  unit.addEventListener("change", () => updateControls());
  taste.addEventListener("click", () => {
    unit.value = amount.disabled ? previousUnit : "по вкусу";
    unit.dispatchEvent(new Event("input", { bubbles: true }));
  });
  for (const button of adjusters) {
    button.addEventListener("click", () => {
      const next = (parseAmount(amount.value) || 0) + Number(button.dataset.amountDelta) * step;
      amount.value = formatAmount(next, false);
      fieldError(amount, "cookAmountError", "");
      updateControls(true);
      el("cookAdjustedAmount").textContent = formatAmount(next) + " " + unit.value;
    });
  }

  function save(ingredient) {
    if (applyCookIngredient(index, ingredient)) {
      dialog.close();
      return;
    }
    const error = el("cookIngredientError");
    error.textContent = "Не удалось сохранить изменение. Проверьте свободное место и попробуйте ещё раз.";
    error.focus();
  }

  form.addEventListener("submit", e => {
    e.preventDefault();
    const name = productName();
    if (!name) {
      fieldError(product, "cookProductError", "Напишите название продукта, например «Морковь».");
      return product.focus();
    }
    // Можно сразу применить «200 г» и «по вкусу». Отделяем единицу от
    // числа, только если она есть среди мер выбранного продукта.
    amountCorrection(amount, unit)?.apply();
    if (!amount.disabled && !positiveAmount(amount.value)) {
      form.classList.remove("editing-discard");
      fieldError(amount, "cookAmountError", "Укажите число больше нуля, например 200 или 1/2. Можно выбрать «По вкусу».");
      return amount.focus();
    }
    const ingredient = draftIngredient();
    if (amount.disabled) ingredient.amount = 0;
    if (allocated && unit.value !== original.unit) {
      fieldError(amount, "cookAmountError", "Сохраните единицу измерения из шагов.");
      unit.value = original.unit;
      return amount.focus();
    }
    if (onStep) {
      const value = parseAmount(amount.value);
      ingredient.stepAmounts = original.stepAmounts.map(p => p === portion ? { ...p, amount:value } : p);
      if (!validStepAmounts({ ...ingredient, discardedGrams: null })) {
        fieldError(amount, "cookAmountError", "Проверьте количество для этого шага.");
        return amount.focus();
      }
    } else if (allocated && original.unit !== "по вкусу" && Number(original.amount) !== ingredient.amount) {
      fieldError(amount, "cookAmountError", "Измените количество в нужном шаге. Общий вес пересчитается сам.");
      return amount.focus();
    }
    if (name === original.product && amount.disabled && original.unit === unit.value) ingredient.amount = original.amount ?? 0;
    if (name !== original.product || unit.value !== original.unit || ingredient.amount !== original.amount) {
      delete ingredient.sourceAmount;
    }
    if (updateDiscard(ingredient, true)) save(ingredient);
  });
  form.querySelector("[data-portion-remove]")?.addEventListener("click", () => {
    const stepAmounts = original.stepAmounts.filter(p => p !== portion);
    const next = { ...original, stepAmounts };
    if (onStep) {
      // Не теряем нераспределённую часть. После вычитания очень большой
      // порции итог не может быть меньше суммы оставшихся порций.
      const assigned = stepAmounts.reduce((sum, p) => sum + p.amount, 0);
      next.amount = Number(Math.max(assigned, Number(original.amount) - portion.amount).toPrecision(15));
      delete next.sourceAmount;
    }
    if (!updateDiscard(next, true)) return;
    let note = onStep ? `Всего останется ${ingredientLabel(next)}. ` : "";
    if (next.discardedGrams > 0) note += `Из них не войдёт в блюдо ${formatAmount(next.discardedGrams)} г. `;
    if (confirm(`Убрать «${original.product}» только с шага ${cook.step + 1}?\n${note}На других шагах продукт останется.`)) save(next);
    if (dialog.open) updateDiscard(draftIngredient());
  });
  form.querySelector("[data-ingredient-remove]")?.addEventListener("click", () => {
    const note = allocated ? "\nПродукт исчезнет со всех шагов." : "";
    if (confirm(`Убрать «${original.product}» из всей готовки?${note}`)) save(null);
  });

  function discard() {
    if (signature() === initial || confirm("Закрыть без изменений? Введённые данные потеряются.")) dialog.close();
  }
  form.querySelector("[data-ingredient-cancel]").addEventListener("click", discard);
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("cancel", e => { e.preventDefault(); discard(); });
  dialog.addEventListener("close", () => {
    closeProductSuggestions();
    dialog.remove();
    if (typeof overlayClosed === "function") overlayClosed();
  });
  dialog.showModal();
  if (typeof overlayOpened === "function") overlayOpened();
}
