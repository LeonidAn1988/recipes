// В окно нового рецепта переносим только подтверждённые поля.
// Книга, справочник продуктов и уже введённые данные при этом не меняются.
const recipePhotoApply = (() => {
  const clean = value => typeof value === "string" || typeof value === "number"
    ? String(value).trim().replace(/\s+/g, " ") : "";

  function unitName(value) {
    const unit = clean(value);
    if (/^ст\.?\s*л\.?$/i.test(unit)) return "ст.л.";
    if (/^ч\.?\s*л\.?$/i.test(unit)) return "ч.л.";
    if (/^пач(?:к[аиу]|ек)$/i.test(unit)) return "пачка";
    if (/^упаков(?:к[аиу]|ок)$/i.test(unit)) return "упаковка";
    if (/^стакан(?:а|ов)?$/i.test(unit)) return "стакан";
    if (/^шт\.?$/i.test(unit)) return "шт";
    return unit;
  }

  function ingredient(item) {
    if (typeof item?.name !== "string" || typeof item.unit !== "string") return null;
    const name = clean(item.name);
    const unit = unitName(item.unit);
    if (!name || !unit) return null;
    const raw = clean(item.amount);
    const amount = unit === "по вкусу" ? null : parseAmount(window.recipePhotoReader?.normalizeAmount(raw) ?? raw);
    if (unit !== "по вкусу" && (!Number.isFinite(amount) || amount <= 0)) return null;
    // Как при ручном вводе, не выбираем продукт по частичному совпадению.
    const matches = PRODUCTS.filter(p => norm(p.name) === norm(name));
    return { product: matches.length === 1 ? matches[0].name : name, amount, unit };
  }

  function apply(data) {
    const form = el("recipeForm");
    if (form.closest(".hidden") || el("recipeId").value || !data) return false;
    const { ingredients = [], steps = [], picture } = data;
    if (!Array.isArray(ingredients) || !Array.isArray(steps)) return false;
    if (picture && (typeof picture !== "string" ||
        !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(picture))) return false;

    // Проверяем всю порцию до первой правки, чтобы повторное нажатие после
    // ошибки не продублировало первые несколько строк.
    const items = Array.from(ingredients, ingredient);
    if (items.includes(null)) return false;
    const actions = [];
    for (const step of steps) {
      const text = typeof step?.text === "string" ? step.text.trim() : "";
      const minutes = clean(step?.minutes);
      if (minutes && (!text || !/^\d+$/.test(minutes) ||
          !Number.isSafeInteger(Number(minutes)) || Number(minutes) < 1)) return false;
      if (text) actions.push({ text, minutes });
    }
    if (!items.length && !actions.length) return false;
    if (data.confirmedParts != null) {
      if (!Array.isArray(data.confirmedParts) || data.confirmedParts.length !== items.length) return false;
      for (const [i,values] of data.confirmedParts.entries()) {
        if (values == null) continue;
        if (!Array.isArray(values) || values.length !== actions.length ||
            steps.length !== actions.length || !items[i].amount) return false;
        const amounts = [];
        for (const [n,raw] of values.entries()) {
          if (raw === "") continue;
          const amount = parseAmount(raw);
          if (!Number.isFinite(amount) || amount<=0) return false;
          actions[n].portionId ||= newId("step");
          amounts.push({stepId:actions[n].portionId,amount});
        }
        if (!amounts.length || Math.abs(amounts.reduce((sum,z)=>sum+z.amount,0)-items[i].amount)>1e-9) return false;
        items[i].stepAmounts = amounts;
      }
    }
    const source = el("formSource");
    const note = clean(data.sourceNote);
    if (note && !source.value.trim() && recipeSourceInfo(note).error) return false;

    // Не пересобираем заполненные строки. В них хранятся идентификаторы
    // шагов, доли продуктов и ещё не завершённые правки.
    if (items.length) {
      for (const tr of [...el("formIngredients").rows]) {
        if (!ingredientStarted(tr) && !tr.portions.size) tr.remove();
      }
      for (const item of items) addIngredientRow(item);
    }
    if (actions.length) {
      for (const row of [...el("formSteps").children]) {
        if (!row.querySelector(".step-text").value.trim() &&
            !stepHasDetails(row) && !recipeParts.has(row)) row.remove();
      }
      for (const step of actions) addStepRow(step);
    }
    const title = el("formTitle");
    const servings = el("formServings");
    const image = el("formImage");
    if (!title.value.trim()) title.value = clean(data.title);
    if (note && !source.value.trim()) {
      source.value = note;
      source.closest("details").open = true;
    }
    if (!servings.value.trim() && clean(data.servings)) {
      servings.value = clean(data.servings);
      servings.closest("details").open = true;
    }
    if (picture && !image.value.trim() && !el("formImageFile").dataset.loading) {
      image.value = picture;
      image.closest("details").open = true;
      syncImagePreview();
    }

    recipeParts.refresh();
    // Штатные обработчики обновят подсказки, флаг правок и черновик вкладки.
    form.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }

  return { apply };
})();
