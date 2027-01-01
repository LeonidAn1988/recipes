// Черновики принадлежат профилю на этом устройстве. В семейную книгу и
// резервные копии они не попадают. Сверка пользуется теми же правилами.
function draftSlot(kind, check) {
  const owner = currentMemberId();
  const key = "recipes." + kind + "Draft.v1." + (owner || "guest");
  const current = () => currentMemberId() === owner;
  let previous, legacy, data, error;
  try {
    previous = localStorage.getItem(key);
    if (previous === null) {
      try { legacy = sessionStorage.getItem(key); } catch {}
    }
    const raw = previous ?? legacy;
    if (raw != null) {
      data = check(JSON.parse(raw));
      if (!data) throw Error();
      // Удаляем старую запись из вкладки только после переноса без ошибок.
      if (legacy) save(data);
    }
  } catch {
    error = data ? "Не удалось перенести черновик на устройство. Пока он доступен только в этой вкладке." :
      "Не удалось прочитать черновик. Сохраните рецепт перед выходом.";
  }
  function save(value) {
    if (!current() || previous === undefined || localStorage.getItem(key) !== previous) return false;
    const raw = value ? JSON.stringify(value) : null;
    if (raw !== previous) {
      if (raw === null) localStorage.removeItem(key);
      else localStorage.setItem(key,raw);
      previous = raw;
    }
    if (legacy) {
      sessionStorage.removeItem(key);
      legacy = null;
    }
    data = value;
    return true;
  }
  return { current, save, error, get data() { return data; } };
}

const recipeDraft = (() => {
  // Черновики v1 до добавления источника и таблицы автора обходились
  // без этих полей. Дополняем их только в памяти при чтении.
  const optional = {
    formSource:"", factsSource:"", factsBasis:"serving", factsCarbMode:"available",
    factsKcal:"", factsProtein:"", factsFat:"", factsCarbs:"", factsFiber:""
  };
  const fields = ["formTitle", "formCategory", "formTags", "formTime", "formServings",
    "formMethod", "formYield", "formImage", "formVideo", ...Object.keys(optional)];
  const metadata = ["kind", "minutes", "action", "device", "method", "heat", "temp", "program"];
  const stages = ["Название и категория", "Ингредиенты", "Приготовление"];
  let modal, form, offer, status, later;
  let slot, pending = null, timer = null, postponed = false;
  const changed = (saved = false) => window.dispatchEvent(
    new CustomEvent("recipe-draft-change", { detail: { postponed:saved } })
  );

  function snapshot() {
    const items = [...el("formIngredients").rows].map(tr => {
      const amount = tr.querySelector(".ing-amount");
      return {
        product: tr.querySelector(".ing-product").value,
        amount: amount.value, previous: amount.dataset.previous,
        unit: tr.querySelector(".ing-unit").value,
        discard: tr.querySelector(".ing-discard").value,
        discardMode: tr.querySelector(".ing-discard-unit").value,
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
      guide: recipeEntry.step(), items, steps
    };
  }

  // Сохранение не требует законченного числа. Оставляем только поля формы,
  // не запоминаем файлы, адреса blob и служебные поля старых версий.
  function checked(obj) {
    const text = s => typeof s === "string" && !/(?:data:image\/|\bblob:)/i.test(s);
    const pick = (source, names) => Object.fromEntries(names.map(name => {
      if (!text(source[name])) throw Error();
      return [name, source[name]];
    }));
    if (!obj?.fields || !Array.isArray(obj.extras) || !Array.isArray(obj.items) || !Array.isArray(obj.steps)) return null;
    let noPhotos = !!obj.noPhotos;
    function image(value) {
      if (typeof value !== "string") throw Error();
      if (text(value)) return value;
      noPhotos = true;
      return "";
    }
    const values = pick({...optional, ...obj.fields, formImage:image(obj.fields.formImage)}, fields);
    const items = obj.items.map(item => {
      if (!Array.isArray(item.portions) || !item.portions.every(p => Array.isArray(p) && p.length === 2 && p.every(text))) throw Error();
      return { ...pick(item, ["product","amount","unit"]), previous: text(item.previous) ? item.previous : "",
        discard:text(item.discard) ? item.discard : "", discardMode:item.discardMode==="pct" ? "pct" : "g",
        portions:item.portions, portionUnit:text(item.portionUnit) ? item.portionUnit : item.unit, portionManual:!!item.portionManual };
    });
    const steps = obj.steps.map(step => ({
      ...pick(step,["text","portionId", ...metadata]), image:image(step.image), keepPortionId:!!step.keepPortionId,
      partsOpen:!!step.partsOpen, extraOpen:!!step.extraOpen, parallel:!!step.parallel
    }));
    const guide = Number.isInteger(obj.guide) && stages[obj.guide] ? obj.guide : -1;
    return { fields:values, extras:obj.extras.map(Boolean), guide, items, steps, noPhotos };
  }

  function show(message, warning = false) {
    status.classList.toggle("hidden", !message);
    status.classList.toggle("field-error", warning);
    if (status.textContent !== message) status.textContent = message;
  }

  function clearDraft() {
    recipeReviewDraft.clear(true);
    try { slot.save(null); }
    catch { show("Не удалось удалить черновик на устройстве.", true); }
  }

  function flush() {
    if (!slot || pending || modal.classList.contains("hidden")) return false;
    clearTimeout(timer);
    timer = null;
    try {
      const data = checked(snapshot());
      if (!slot.save(data)) {
        show("Черновик изменился в другой вкладке или сменился профиль. Сохраните рецепт перед выходом.", true);
        return false;
      }
      show(data.noPhotos ? "Текст сохранён без фото. В следующий раз добавьте снимки снова." :
        "Черновик сохранён на устройстве.", data.noPhotos);
      return true;
    } catch {
      show("Не удалось обновить черновик. Освободите место или сохраните рецепт перед выходом.", true);
      return false;
    }
  }

  function schedule() {
    if (!slot || pending || modal.classList.contains("hidden")) return;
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
      tr.restoreDiscard(item.discard,item.discardMode);
      if (item.previous) amount.dataset.previous = item.previous;
      tr.portionUnit = item.portionUnit;
      tr.portionManual = item.portionManual;
      tr.portions = new Map(item.portions);
    }
    el("formSteps").replaceChildren();
    for (const step of data.steps) {
      // При восстановлении не запрашиваем внешние картинки по введённым ссылкам.
      const row = addStepRow({ ...step, image: "" }).closest(".step-row");
      row.querySelector(".step-image-url").value = step.image;
      row.keepPortionId = step.keepPortionId;
      row.querySelector(".step-extra").open = step.extraOpen;
      row.querySelector(".step-portions").open = step.partsOpen;
    }
    recipeParts.refresh();
    renderTagSuggest();
    if (data.guide >= 0) recipeEntry.restoreStep(data.guide);
    form.dispatchEvent(new Event("recipe-nutrition-refresh"));
    modal.dataset.dirty = "1";
    if (slot.error) show(slot.error,true);
    else show(data.noPhotos ? "Черновик восстановлен без фото. Добавьте их снова." : "Черновик восстановлен.", !!data.noPhotos);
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
    later.hidden = !!el("recipeId").value;
    slot = later.hidden ? null : draftSlot("new", checked);
    if (!slot) return;
    recipeReviewDraft.begin();
    // Занимаем строку сразу, чтобы первое автосохранение не сдвигало поля.
    show(slot.error || "Черновик пока пуст.", !!slot.error);
    pending = slot.data;
    if (!pending) return;
    const title = pending.fields.formTitle.trim();
    offer.querySelector("p").textContent = (title ? `Продолжить рецепт «${title}»?` : "Продолжить незаконченный рецепт?") +
      " Если начать заново, черновик удалится.";
    offer.classList.remove("hidden");
    form.classList.add("hidden");
  }

  function summary() {
    const data = draftSlot("new",checked).data;
    const review = recipeReviewDraft.summary();
    if (!data && !review) return null;
    return {
      title: data?.fields.formTitle.trim() || review?.title || "Новый рецепт",
      review: !!review,
      stage: review?.stage || stages[data.guide] || "Заполнение рецепта"
    };
  }

  function resume() {
    if (!modal.classList.contains("hidden")) return;
    openRecipeModal();
    // Обработчики открытия окна сначала сбрасывают признак несохранённых правок.
    queueMicrotask(() => {
      if (!slot?.current() || modal.classList.contains("hidden")) return;
      if (pending) choose(true);
      if (recipeReviewDraft.summary()) {
        el("recipeFromPhoto").click();
        queueMicrotask(recipeReviewDraft.resume);
      }
    });
  }

  function postpone(review = false) {
    if (!slot || pending) return;
    if (timer !== null || slot.data || modal.dataset.dirty === "1") {
      if (!flush()) {
        if (review) return recipeReviewDraft.warnParentError(status.textContent);
        return status.scrollIntoView({block:"center"});
      }
      if (slot.data.noPhotos && !confirm("В черновике сохранится только текст. Добавить фото позже?")) return;
    } else if (!review && !recipeReviewDraft.summary()) {
      show("Введите название или продукт, чтобы оставить черновик.",true);
      return status.scrollIntoView({block:"center"});
    }
    postponed = true;
    if (review) {
      recipeReviewDraft.keep();
      closeModal(el("recipePhotoModal"),true);
    }
    closeModal(modal,true);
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
    later = document.createElement("button");
    later.id = "recipeSaveLater";
    later.className = "photo-link";
    later.type = "button";
    later.textContent = "Продолжить позже";
    later.addEventListener("click", () => postpone());
    form.querySelector(".modal-actions").before(later);
    form.addEventListener("input", schedule);
    form.addEventListener("change", schedule);
    window.addEventListener("storage", event => {
      if (!event.key || event.key === PROFILE_KEY) changed();
    });
    const savePending = () => { if (timer !== null) flush(); };
    window.addEventListener("pagehide", savePending);
    document.addEventListener("visibilitychange", () => { if (document.hidden) savePending(); });
    // Успешное сохранение и подтверждённая отмена скрывают окно. Пока
    // человек ещё не выбрал, что делать с черновиком, «Назад» его оставляет.
    new MutationObserver(() => {
      if (!modal.classList.contains("hidden")) return;
      clearTimeout(timer);
      timer = null;
      if (slot && !pending && !postponed) clearDraft();
      pending = slot = null;
      changed(postponed);
      postponed = false;
    }).observe(modal, { attributes: true, attributeFilter: ["class"] });
  }

  return { init, open, summary, resume, schedule, flush, postpone, current: () => !slot || slot.current() };
})();
