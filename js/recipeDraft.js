// Незаконченный новый рецепт хранится только в этой вкладке браузера.
// Значения полей читаем без разбора чисел и проверки обязательных строк.
const recipeDraft = (() => {
  const fields = ["formTitle", "formCategory", "formTags", "formTime", "formServings",
    "formMethod", "formYield", "formImage", "formVideo", "formSource"];
  const metadata = ["kind", "minutes", "action", "device", "method", "heat", "temp", "program"];
  let modal, form, offer, status;
  let key = "", pending = null, timer = null;
  const profileKey = () => "recipes.newDraft.v1." + (currentMemberId() || "guest");

  function snapshot() {
    const items = [...el("formIngredients").rows].map(tr => {
      const amount = tr.querySelector(".ing-amount");
      return {
        product: tr.querySelector(".ing-product").value,
        amount: amount.value, previous: amount.dataset.previous,
        unit: tr.querySelector(".ing-unit").value,
        portions: [...tr.portions], portionUnit: tr.portionUnit, portionManual: tr.portionManual
      };
    });
    const steps = [...el("formSteps").children].map(row => ({
      text: row.querySelector(".step-text").value,
      image: row.querySelector(".step-image-url").value,
      portionId: row.dataset.portionId, keepPortionId: row.keepPortionId,
      partsOpen: row.querySelector(".step-portions").open,
      extraOpen: row.querySelector(".step-extra").open,
      parallel: row.querySelector(".sm-parallel-input").checked,
      ...Object.fromEntries(metadata.map(name => [name, row.querySelector(".sm-" + name).value]))
    }));
    return {
      fields: Object.fromEntries(fields.map(id => [id, el(id).value])),
      extras: [...form.querySelectorAll(".recipe-extra")].map(node => node.open),
      items, steps
    };
  }

  function show(message, warning = false) {
    status.classList.toggle("hidden", !message);
    status.classList.toggle("field-error", warning);
    if (status.textContent !== message) status.textContent = message;
  }

  function clearDraft() {
    if (typeof recipeReviewDraft !== "undefined") recipeReviewDraft.clear(true);
    try { sessionStorage.removeItem(key); }
    catch { show("Не удалось удалить черновик из вкладки.", true); }
  }

  function flush() {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    if (!key || pending || modal.classList.contains("hidden")) return;
    const data = snapshot();
    try {
      sessionStorage.setItem(key, JSON.stringify(data));
      show("Черновик сохранён во вкладке.");
    } catch {
      // Сначала пробуем сохранить всё. При нехватке места оставляем текст,
      // введённые ссылки и количества, не меняя фотографии в самой форме.
      for (const [obj, name] of [[data.fields, "formImage"], ...data.steps.map(step => [step, "image"])]) {
        if (obj[name].startsWith("data:image/")) {
          obj[name] = "";
          data.noPhotos = true;
        }
      }
      if (data.noPhotos) {
        try {
          sessionStorage.setItem(key, JSON.stringify(data));
          show("В черновике не хватило места для фото. После перезагрузки добавьте их снова.", true);
          return;
        } catch { /* Выводим предупреждение ниже. */ }
      }
      show("Не удалось обновить черновик. Сохраните рецепт перед перезагрузкой страницы.", true);
    }
  }

  function schedule() {
    if (!key || pending || modal.classList.contains("hidden")) return;
    if (status.textContent === "Черновик пока пуст.") show("Сохраняем черновик…");
    clearTimeout(timer);
    timer = setTimeout(flush, 350);
  }

  function restore(data) {
    for (const id of fields) el(id).value = data.fields[id];
    form.querySelectorAll(".recipe-extra").forEach((node, i) => { node.open = data.extras[i]; });
    el("formIngredients").replaceChildren();
    for (const item of data.items) {
      const tr = addIngredientRow({ product: item.product, amount: "", unit: item.unit }).closest("tr");
      const amount = tr.querySelector(".ing-amount");
      amount.value = item.amount;
      if (item.previous) amount.dataset.previous = item.previous;
      tr.portionUnit = item.portionUnit;
      tr.portionManual = item.portionManual;
      tr.portions = new Map(item.portions);
    }
    el("formSteps").replaceChildren();
    for (const step of data.steps) {
      // При восстановлении не запрашиваем внешние картинки по введённым ссылкам.
      const image = step.image.startsWith("data:image/") ? step.image : "";
      const row = addStepRow({ ...step, image }).closest(".step-row");
      row.querySelector(".step-image-url").value = step.image;
      row.keepPortionId = step.keepPortionId;
      row.querySelector(".step-extra").open = step.extraOpen;
      row.querySelector(".step-portions").open = step.partsOpen;
    }
    recipeParts.refresh();
    if (data.fields.formImage.startsWith("data:image/")) syncImagePreview();
    renderTagSuggest();
    modal.dataset.dirty = "1";
    show(data.noPhotos ? "Черновик восстановлен без фото. Добавьте их снова." : "Черновик восстановлен.", !!data.noPhotos);
  }

  function choose(resume) {
    const data = pending;
    pending = null;
    offer.classList.add("hidden");
    form.classList.remove("hidden");
    if (resume) restore(data);
    else clearDraft();
    modal.querySelector(".modal-content").focus();
  }

  function open() {
    pending = null;
    show("");
    offer.classList.add("hidden");
    form.classList.remove("hidden");
    key = el("recipeId").value ? "" : profileKey();
    if (!key) return;
    // Занимаем строку сразу, чтобы первое автосохранение не сдвигало поля.
    show("Черновик пока пуст.");
    try {
      const data = JSON.parse(sessionStorage.getItem(key));
      if (!data) return;
      // Черновики v1, записанные до появления поля «Источник».
      if (data.fields && !Object.hasOwn(data.fields, "formSource")) data.fields.formSource = "";
      if (!fields.every(id => typeof data.fields?.[id] === "string") || !Array.isArray(data.extras) ||
          !Array.isArray(data.items) || !Array.isArray(data.steps) ||
          !data.items.every(item => Array.isArray(item?.portions) && item.portions.every(Array.isArray)) ||
          !data.steps.every(step => typeof step?.image === "string" && typeof step.text === "string")) {
        throw new Error("Повреждён черновик");
      }
      pending = data;
      const title = data.fields.formTitle.trim();
      offer.querySelector("p").textContent = (title ? `Продолжить рецепт «${title}»?` : "Продолжить незаконченный рецепт?") +
        " Если начать заново, черновик удалится.";
      offer.classList.remove("hidden");
      form.classList.add("hidden");
    } catch {
      show("Не удалось открыть черновик. Сохраните рецепт перед перезагрузкой страницы.", true);
    }
  }

  function init() {
    modal = el("recipeModal");
    form = el("recipeForm");
    offer = document.createElement("section");
    offer.id = "recipeDraftOffer";
    offer.className = "hidden";
    offer.innerHTML = `<p class="recipe-intro"></p>
      <button type="button" class="btn btn-block btn-primary">Продолжить</button>
      <button type="button" class="btn btn-block btn-secondary">Начать заново</button>`;
    form.before(offer);
    offer.querySelector(".btn-primary").addEventListener("click", () => choose(true));
    offer.querySelector(".btn-secondary").addEventListener("click", () => choose(false));
    status = document.createElement("p");
    status.id = "recipeDraftStatus";
    status.setAttribute("role", "status");
    status.className = "hint hidden";
    el("recipeFormErrors").before(status);
    form.addEventListener("input", schedule);
    form.addEventListener("change", schedule);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
    // Успешное сохранение и подтверждённая отмена скрывают окно. Пока
    // человек ещё не выбрал, что делать с черновиком, «Назад» его оставляет.
    new MutationObserver(() => {
      if (!modal.classList.contains("hidden")) return;
      clearTimeout(timer);
      timer = null;
      if (key && !pending) clearDraft();
      pending = null;
      key = "";
    }).observe(modal, { attributes: true, attributeFilter: ["class"] });
  }

  return { init, open };
})();
