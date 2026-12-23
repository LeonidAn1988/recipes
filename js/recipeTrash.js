// Удалённые карточки храним в этом браузере. В облако и в файл книги
// попадают только действующие рецепты и метки об удалении.
const recipeTrash = (() => {
  const key = "recipes.trash.v1";
  const changed = "Книга или профиль изменились. Проверьте рецепт и повторите действие.";

  // Повреждённую корзину нельзя молча заменить пустым списком.
  function read() {
    const raw = localStorage.getItem(key);
    const entries = raw === null ? [] : JSON.parse(raw);
    if (!bookRows(entries, item => bookObject(item.recipe) && bookId(item.recipe.id) &&
      isValidRecipe(item.recipe) && Number.isFinite(Date.parse(item.at)) &&
      (item.owner === null || bookId(item.owner)) && bookRows(item.people, m =>
        (m.note == null || typeof m.note === "string") &&
        (m.favorite == null || typeof m.favorite === "boolean")) &&
      bookRows(item.templates, t => bookMenu([t.item]) && t.item.recipeId === item.recipe.id) &&
      bookMenu(item.menu) && item.menu.every(i => i.recipeId === item.recipe.id))) throw Error("Корзина");
    return entries;
  }

  function pack(entries) {
    return { [key]: entries.length ? JSON.stringify(entries) : null };
  }

  // Считываем исходные данные после подтверждения. Не записываем устаревшие
  // копии поверх другой вкладки или пришедшей из облака версии книги.
  function current() {
    const data = {};
    for (const name of ["recipes", "profiles", "planner", "menu", "tombstones"]) {
      const raw = localStorage.getItem(STORAGE_KEYS[name]);
      if (raw === null) continue;
      data[name] = JSON.parse(raw);
      if (data[name] === null) throw Error("Книга");
    }
    validateBook(data);
    const tombstones = data.tombstones || {};
    if (!bookObject(tombstones)) throw Error("Метки удаления");
    const list = data.recipes ?? DEFAULT_RECIPES.filter(r => !Object.hasOwn(tombstones, r.id));
    return { list, tombstones, profiles: loadProfiles(), planner: loadSection("planner"), menu: loadMenu() };
  }

  function remove(recipe) {
    try {
      const owner = currentMemberId();
      const active = typeof cookState === "function" && cookState(recipe.id).session;
      const warning = active ? "Незавершённая готовка прервётся. " : "";
      if (!confirm("Переместить «" + recipe.title + "» в корзину?\n\n" +
        warning + "Рецепт исчезнет из общей книги, меню, шаблонов и избранного. " +
        "Вернуть его с заметками можно в настройках этого браузера.")) return;
      const { list, profiles, planner, menu } = current();
      const saved = list.find(r => r.id === recipe.id);
      if (owner !== currentMemberId() || JSON.stringify(saved) !== JSON.stringify(recipe)) {
        alert(changed);
        return;
      }
      const entries = read();
      const { id, sourceText, ...rest } = saved;
      const people = profiles.members.map(m => ({
        id: m.id, favorite: profiles.favorites[m.id]?.includes(id), note: profiles.notes?.[m.id]?.[id]
      })).filter(m => m.favorite || m.note);
      const templates = planner.templates.map(t => ({
        id: t.id, item: t.items.find(i => i.recipeId === id)
      })).filter(t => t.item);
      const entry = {
        id: newId("bin"), owner, recipe: { id, ...rest }, people, templates,
        menu: menu.filter(i => i.recipeId === id)
      };
      const next = list.filter(r => r.id !== id);
      return saveRecipes(next, {
        localOnly: tombstones => pack([{ ...entry, at: tombstones[id] }, ...entries])
      }) ? next : null;
    } catch {
      alert("Не удалось открыть корзину или книгу. Сохраните копию через «Экспорт в файл» и проверьте хранилище браузера.");
    }
  }

  // Метка прежнего id остаётся в книге. Иначе при следующей синхронизации
  // устройство со старой версией приложения удалит восстановленный рецепт.
  function restore(entry, nextEntries, { list, profiles, planner, menu, tombstones }, options) {
    const old = entry.recipe.id;
    let id;
    do { id = newId("r"); } while (Object.hasOwn(tombstones, id) || list.some(r => r.id === id));
    const updatedAt = new Date().toISOString();
    const recipe = { ...entry.recipe, id, updatedAt };
    delete recipe.sourceText;
    const local = pack(nextEntries);
    const changes = { recipes: [...list, recipe] };
    if (options.copy) {
      recipe.title += " (копия)";
    } else {
      for (const { id: member, note, favorite } of entry.people) {
        if (!profiles.members.some(m => m.id === member)) continue;
        if (note) {
          profiles.notes ??= {};
          profiles.notes[member] ??= {};
          profiles.notes[member][id] = note;
        }
        if (favorite) (profiles.favorites[member] ??= []).push(id);
        changes.profiles = profiles;
      }
      const asNew = item => ({ ...item, recipeId: id, updatedAt });
      if (options.withMenu && entry.menu.length) changes.menu = [...menu, asNew(entry.menu[0])];
      for (const saved of entry.templates) {
        const template = planner.templates.find(t => t.id === saved.id);
        if (!template || !options.withMenu) continue;
        template.items.push(asNew(saved.item));
        template.updatedAt = updatedAt;
        changes.planner = planner;
      }
      // Переносим только местные дневники, без чтения содержимого в интерфейс.
      for (const owner of [null, ...profiles.members.map(m => m.id)]) {
        const from = cookLogKey(old, owner);
        const to = cookLogKey(id, owner);
        const value = localStorage.getItem(from);
        if (value === null) continue;
        if (localStorage.getItem(to) !== null) throw Error("Дневник");
        local[from] = null;
        local[to] = value;
      }
    }
    validateBook(changes);
    return saveBookChanges(changes, list, { localOnly: () => local }) ? recipe : null;
  }

  // Общие карточки остаются доступны после выбора первого имени или
  // удаления профиля. Заметки исчезнувших профилей не восстанавливаем.
  function visible(entries, owner) {
    const members = new Set(loadProfiles().members.map(m => m.id));
    return entries.filter(item => !members.has(item.owner) || item.owner === owner);
  }

  function change(item, owner, forget, withMenu) {
    try {
      const entries = read();
      const entry = visible(entries, owner).find(e => e.id === item.id);
      if (owner !== currentMemberId() || !entry || JSON.stringify(entry) !== JSON.stringify(item)) {
        render(changed);
        return;
      }
      const remaining = entries.filter(e => e.id !== item.id);
      const title = "«" + item.recipe.title + "»";
      if (forget) {
        if (!confirm("Удалить " + title + " из корзины навсегда? Вернуть рецепт из корзины уже не получится.")) return;
        if (owner !== currentMemberId() || JSON.stringify(entries) !== JSON.stringify(read())) return render(changed);
        writeStorageBatch(pack(remaining));
        return render(title + " удалён из корзины.");
      }
      const book = current();
      const id = item.recipe.id;
      const copy = book.list.some(r => r.id === id) || book.tombstones[id] !== item.at;
      if (copy) {
        if (!confirm("Книга изменилась. Добавить " + title + " отдельной копией?\n\n" +
          "Существующие рецепты сохранятся. Заметки, избранное, меню и дневник не перенесутся.")) return;
        if (owner !== currentMemberId() || JSON.stringify(entries) !== JSON.stringify(read()) ||
            JSON.stringify(current()) !== JSON.stringify(book)) return render(changed);
      }
      const saved = restore(entry, remaining, book, { copy, withMenu });
      if (!saved) return;
      reloadAppState();
      renderMemberList();
      render("«" + saved.title + "» снова в книге.");
    } catch {
      alert("Действие не выполнено. Проверьте свободное место и доступ к хранилищу браузера.");
    }
  }

  function node(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }

  function render(message = "") {
    const root = el("recipeTrash");
    if (!root) return;
    const details = document.createElement("details");
    const header = node("summary", "Корзина");
    details.open = Boolean(message || root.querySelector("details[open]"));
    details.append(header);
    root.replaceChildren(details);
    try {
      const owner = currentMemberId();
      const entries = visible(read(), owner);
      if (entries.length) header.append(" · " + recipeWord(entries.length));
      const status = node("p", message || (entries.length ? "" : "Корзина пуста."));
      status.setAttribute("role", "status");
      status.tabIndex = -1;
      if (status.textContent) details.append(status);
      details.append(node("p", "Корзина хранится в этом браузере. Здесь видны ваши и общие удаления. " +
        "Чтобы скачать копию книги, восстановите нужные рецепты и нажмите «Экспорт в файл»."));
      for (const entry of entries) {
        const row = document.createElement("article");
        const title = entry.recipe.title;
        const date = new Date(entry.at).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" });
        row.append(node("h4", title), node("p", "Удалено " + date));
        const include = document.createElement("input");
        if (entry.menu.length || entry.templates.length) {
          const label = document.createElement("label");
          include.type = "checkbox";
          label.append(include, entry.menu.length && entry.templates.length ? "Вернуть в меню и шаблоны"
            : entry.menu.length ? "Вернуть в меню" : "Вернуть в шаблоны");
          row.append(label);
        }
        const actions = document.createElement("div");
        for (const forget of [false, true]) {
          const button = node("button", forget ? "Удалить навсегда" : "Восстановить");
          button.type = "button";
          button.className = "btn " + (forget ? "btn-secondary" : "btn-primary");
          button.setAttribute("aria-label", button.textContent + " «" + title + "»");
          button.dataset[forget ? "forget" : "restore"] = entry.id;
          button.onclick = () => change(entry, owner, forget, include.checked);
          actions.append(button);
        }
        row.append(actions);
        details.append(row);
      }
      if (message) status.focus();
    } catch {
      details.append(node("p", "Корзина недоступна. Проверьте хранилище браузера."));
    }
  }

  window.addEventListener("storage", event => {
    if (![key, PROFILE_KEY, STORAGE_KEYS.profiles, null].includes(event.key)) return;
    if (!el("settingsModal").classList.contains("hidden")) render();
  });
  return { remove, render };
})();
