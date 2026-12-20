// Сверка живёт только в этой вкладке. В книгу и экспорт эти данные не входят.
const recipeReviewDraft = (() => {
  "use strict";
  const profileKey = () => "recipes.reviewDraft.v1." + (currentMemberId() || "guest");
  const values = ["page", "index", "fromList", "mode", "entry", "address", "raw", "title", "steps",
    "name", "amount", "unit", "source", "useSource", "hadPhoto", "partsChecked"];
  const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));
  const text = s => typeof s === "string" && !/(?:data:image\/|\bblob:)/i.test(s);
  const strings = (obj, keys) => keys.every(k => text(obj?.[k]));
  const indexIn = (i, rows) => Number.isInteger(i) && i >= 0 && i < rows.length;
  let modal, question, warning, heading, buttonLabel, initialLabel;
  let snapshot, restore, pending, key = "", timer;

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

  function remove(k) {
    try { sessionStorage.removeItem(k); }
    catch { warn("Не удалось удалить сверку из вкладки."); }
  }

  function flush() {
    clearTimeout(timer);
    if (!key || pending || modal.classList.contains("hidden")) return;
    try {
      const state = snapshot();
      if (!state) {
        // Пока загружается страница, не теряем предыдущую запись.
        if (!el("photoPick").hidden) remove(key);
        return;
      }
      const saved = checked(state);
      if (!saved) throw Error("Нет данных для продолжения");
      sessionStorage.setItem(key, JSON.stringify(saved));
      warn();
    } catch {
      warn("Не удалось сохранить сверку во вкладке. Перенесите рецепт в редактор до перезагрузки.");
    }
  }

  function schedule() {
    if (!key || pending || modal.classList.contains("hidden")) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  function remind() {
    const parent = el("recipeModal");
    if (parent.classList.contains("hidden") || el("recipeId").value) return;
    let active = false;
    try { active = !!sessionStorage.getItem(profileKey()); } catch {}
    buttonLabel.nodeValue = active ? "Продолжить сверку" : initialLabel;
    const status = el("recipeDraftStatus");
    const empty = "Черновик пока пуст.", review = "Сверка сохранена в этой вкладке.";
    if (active && status.textContent === empty) status.textContent = review;
    if (!active && status.textContent === review) status.textContent = empty;
    if (active && !el("recipeForm").classList.contains("hidden") && !parent.dataset.dirty) parent.dataset.dirty = "review";
    if (!active && parent.dataset.dirty === "review") parent.dataset.dirty = "";
  }

  function hideQuestion() {
    pending = null;
    question.hidden = true;
    el("photoArea").hidden = false;
  }

  // Закрытие самого вопроса не означает отказ от черновика.
  function clear(discardRecipe = false) {
    clearTimeout(timer);
    warn();
    if (discardRecipe || key && !pending) remove(key || profileKey());
    key = "";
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
      remove(key);
      remind();
    }
    const content = modal.querySelector(".modal-content");
    content.scrollTop = 0;
    content.focus({ preventScroll: true });
  }

  function offer() {
    key = profileKey();
    warn();
    let raw;
    try { raw = sessionStorage.getItem(key); }
    catch { return warn("Сверка доступна только до перезагрузки вкладки."); }
    if (!raw) return;
    try { pending = checked(JSON.parse(raw)); } catch { pending = null; }
    if (!pending) {
      remove(key);
      remind();
      return warn("Не удалось восстановить сверку. Введите рецепт заново.");
    }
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
    question.querySelector(".btn-primary").addEventListener("click", () => choose(true));
    question.querySelector(".btn-secondary").addEventListener("click", () => choose(false));
    for (const type of ["input", "change", "click", "submit"]) el("photoForm").addEventListener(type, schedule);
    // Успешное распознавание приходит после последнего нажатия кнопки.
    const pages = new MutationObserver(schedule);
    for (const id of ["photoPick", "photoItem", "photoReview"]) {
      pages.observe(el(id), { attributes: true, attributeFilter: ["hidden"] });
    }
    new MutationObserver(remind).observe(el("recipeModal"), { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  }

  return { init, offer, clear };
})();
