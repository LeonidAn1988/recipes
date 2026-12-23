// Сверку сохраняем рядом с черновиком того же профиля, без файлов и снимков.
const recipeReviewDraft = (() => {
  "use strict";
  const values = ["page", "index", "fromList", "mode", "entry", "address", "raw", "title", "steps",
    "name", "amount", "unit", "source", "useSource", "hadPhoto", "partsChecked"];
  const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));
  const text = s => typeof s === "string" && !/(?:data:image\/|\bblob:)/i.test(s);
  const strings = (obj, keys) => keys.every(k => text(obj?.[k]));
  const indexIn = (i, rows) => Number.isInteger(i) && i >= 0 && i < rows.length;
  let modal, question, warning, heading, buttonLabel, initialLabel;
  let snapshot, restore, pending, slot, timer, later, keepOnClose;

  // Сохраняем только поля текста и подтверждения. Снимки, содержимое файлов,
  // адреса blob и случайно добавленные служебные поля в черновик не копируем.
  function checked(obj) {
    if (!strings(obj, ["raw", "title", "steps", "name", "amount", "unit", "source", "address"]) ||
        !["Pick", "Item", "Review"].includes(obj.page) || !["camera", "text", "link"].includes(obj.entry) ||
        !["local", "print"].includes(obj.mode) || !Array.isArray(obj.partsChecked) ||
        !["fromList", "useSource", "hadPhoto"].every(k => typeof obj[k] === "boolean")) return null;
    const saved = pick(obj, values);
    if (obj.page === "Pick") {
      if (!obj.raw.trim() && !obj.address.trim()) return null;
      return { ...saved, data: null, index: 0, fromList: false, partsChecked: [] };
    }
    const data = obj.data;
    if (!strings(data, ["title", "servings", "raw"]) || !Array.isArray(data.ingredients) ||
        !Array.isArray(data.steps) || data.ingredients.length > 100 || data.steps.length > 100 ||
        !indexIn(obj.index, data.ingredients) || !obj.partsChecked.every(i => indexIn(i, data.ingredients))) return null;
    const ingredients = [], steps = [];
    for (const row of data.ingredients) {
      if (!strings(row, ["name", "amount", "unit"]) ||
          !["checked", "extra"].every(k => row[k] === undefined || typeof row[k] === "boolean") ||
          obj.page === "Review" && !row.checked ||
          !["line", "caution"].every(k => row[k] === undefined || text(row[k]))) return null;
      const ingredient = pick(row, ["name", "amount", "unit", "line", "caution", "checked", "extra"]);
      if (row.split != null) {
        if (!strings(row.split, ["name", "unit", "amount"]) || !Array.isArray(row.split.values) ||
            row.split.values.length !== data.steps.length || !row.split.values.every(text)) return null;
        ingredient.split = pick(row.split, ["name", "unit", "amount", "values"]);
      }
      ingredients.push(ingredient);
    }
    for (const step of data.steps) {
      if (!text(step?.text) || step.minutes !== undefined && !text(step.minutes)) return null;
      steps.push(pick(step, ["text", "minutes"]));
    }
    saved.data = { ...pick(data, ["title", "servings", "raw"]), ingredients, steps };
    return saved;
  }

  function warn(message = "") {
    warning.textContent = message;
    warning.hidden = !message;
  }

  function remove() {
    try { slot?.save(null); }
    catch { warn("Не удалось удалить сверку на устройстве."); }
  }

  function flush(explicit = false) {
    clearTimeout(timer);
    if (!slot || pending || modal.classList.contains("hidden")) return;
    try {
      const state = snapshot();
      if (!state) {
        // Пока загружается страница, не теряем предыдущую запись.
        if (!el("photoPick").hidden && !slot.error) remove();
        if (explicit) warn(el("photoWait").hidden ? "Сначала добавьте рецепт." : "Дождитесь окончания чтения.");
        return;
      }
      const saved = checked(state);
      if (!saved) throw Error("Нет данных для продолжения");
      if (!slot.save(saved)) {
        return warn("Сверка изменилась в другой вкладке или сменился профиль. Перенесите рецепт в редактор.");
      }
      warn();
      return true;
    } catch {
      warn("Не удалось сохранить сверку. Перенесите рецепт в редактор перед выходом.");
    }
  }

  function schedule() {
    if (!slot || pending || modal.classList.contains("hidden")) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  function remind() {
    const parent = el("recipeModal");
    if (parent.classList.contains("hidden") || el("recipeId").value) return;
    const active = !!slot?.data;
    buttonLabel.nodeValue = active ? "Продолжить сверку" : initialLabel;
    const status = el("recipeDraftStatus");
    const empty = "Черновик пока пуст.", review = "Сверка сохранена на устройстве.";
    if (active && status.textContent === empty) status.textContent = review;
    if (!active && status.textContent === review) status.textContent = empty;
    if (active && !el("recipeForm").classList.contains("hidden") && !parent.dataset.dirty) parent.dataset.dirty = "review";
    if (!active && parent.dataset.dirty === "review") parent.dataset.dirty = "";
  }

  function hideQuestion() {
    pending = null;
    question.hidden = true;
    later.hidden = false;
    el("photoArea").hidden = false;
  }

  // Закрытие самого вопроса не означает отказ от черновика.
  function clear(discardRecipe = false) {
    clearTimeout(timer);
    warn();
    if (discardRecipe || !keepOnClose && !pending) remove();
    keepOnClose = false;
    hideQuestion();
    remind();
  }

  function choose(resume) {
    if (!pending) return;
    const obj = pending;
    hideQuestion();
    el("photoHeading").textContent = heading;
    if (resume) {
      restore(obj);
      modal.dataset.dirty = "1";
    } else {
      remove();
      remind();
    }
    const content = modal.querySelector(".modal-content");
    content.scrollTop = 0;
    content.focus({ preventScroll: true });
  }

  function begin() {
    slot = draftSlot("review",checked);
  }

  function summary() {
    const saved = draftSlot("review",checked).data;
    if (!saved) return null;
    const stage = saved.page === "Item" ? "Продукт " + (saved.index+1) + " из " + saved.data.ingredients.length :
      saved.page === "Review" ? "Проверка рецепта" : "Ввод рецепта";
    return { title:saved.title.trim(), stage };
  }

  function offer() {
    warn(slot.error);
    pending = slot.data;
    if (!pending) return;
    heading = el("photoHeading").textContent;
    el("photoHeading").textContent = "Продолжить сверку?";
    const name = pending.title.trim().slice(0, 80);
    const description = pending.page === "Item"
      ? "Продукт " + (pending.index + 1) + " из " + pending.data.ingredients.length + "."
      : pending.page === "Review" ? "Осталось проверить рецепт." : "Ввод не закончен.";
    question.querySelector("p").textContent = (name ? "«" + name + "». " : "") + description +
      (pending.hadPhoto ? " Снимок нужно будет добавить заново." : "") +
      " Если начать заново, сохранённая сверка удалится.";
    el("photoArea").hidden = true;
    later.hidden = true;
    question.hidden = false;
  }

  function init(read, apply) {
    snapshot = read;
    restore = apply;
    modal = el("recipePhotoModal");
    buttonLabel = el("recipeFromPhoto").lastChild;
    initialLabel = buttonLabel.nodeValue;
    warning = document.createElement("p");
    warning.hidden = true;
    warning.className = "field-error";
    warning.id = "photoDraftWarning";
    warning.setAttribute("role", "status");
    question = document.createElement("section");
    question.id = "photoDraftOffer";
    question.hidden = true;
    question.innerHTML = `<p></p>
      <p><button type="button" class="btn btn-primary btn-block">Продолжить</button></p>
      <button type="button" class="btn btn-secondary btn-block">Начать заново</button>`;
    el("photoArea").before(warning, question);
    later = document.createElement("button");
    later.id = "photoSaveLater";
    later.type = "button";
    later.className = "photo-link";
    later.textContent = "Продолжить позже";
    later.addEventListener("click", () => {
      if (!flush(true)) return warning.scrollIntoView({block:"center"});
      if (slot.data.hadPhoto && !confirm("В сверке сохранится только текст. Добавить фото позже?")) return;
      recipeDraft.postpone(true);
    });
    el("photoArea").after(later);
    question.querySelector(".btn-primary").addEventListener("click", () => choose(true));
    question.querySelector(".btn-secondary").addEventListener("click", () => choose(false));
    for (const type of ["input", "change", "click", "submit"]) el("photoForm").addEventListener(type, schedule);
    // Успешное распознавание приходит после последнего нажатия кнопки.
    const pages = new MutationObserver(schedule);
    for (const id of ["photoPick", "photoItem", "photoReview"]) {
      pages.observe(el(id), { attributes: true, attributeFilter: ["hidden"] });
    }
    new MutationObserver(remind).observe(el("recipeModal"), { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pagehide", () => flush());
    document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  }

  function warnParentError(text) {
    warn(text);
    warning.scrollIntoView({block:"center"});
  }
  return { init, begin, offer, clear, summary, warnParentError, keep:()=>{ keepOnClose=true; }, resume:()=>choose(true) };
})();
