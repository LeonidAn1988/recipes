// Члены семьи и личное избранное, плюс окно «Настройки».
//
// Книга общая (один токен облака на всю семью). Список имён и избранное
// каждого хранятся в самой книге и синхронизируются; «кто я» выбирается на
// каждом устройстве и хранится только в нём (PROFILE_KEY).

const PROFILE_KEY = "recipes.profile";
// Рецепт, который хотели отметить до выбора профиля, — отметим сразу после.
let pendingFavorite = null;

function loadProfiles() {
  return loadSection("profiles");
}

function currentMember() {
  const id = localStorage.getItem(PROFILE_KEY);
  return loadProfiles().members.find(m => m.id === id) || null;
}

function setCurrentMember(id) {
  try {
    if (id) localStorage.setItem(PROFILE_KEY, id);
    else localStorage.removeItem(PROFILE_KEY);
  } catch {
    alert("Не удалось сменить профиль. Проверьте свободное место и доступ к хранилищу браузера.");
    return false;
  }
  updateProfileChip();
  if (typeof el === "function" && el("memberNote")) refreshNoteOwner(true);
  // У каждого члена семьи своё оформление — применяем его при выборе.
  const member = id ? loadProfiles().members.find(m => m.id === id) : null;
  if (member && member.theme && typeof applyTheme === "function") applyTheme(member.theme);
  if (id && pendingFavorite) {
    const recipeId = pendingFavorite;
    pendingFavorite = null;
    if (!isFavorite(recipeId)) toggleFavorite(recipeId);
  }
}

function addMember(name) {
  const clean = name.trim().slice(0, 30);
  if (!clean) return null;
  const data = loadProfiles();
  const existing = data.members.find(m => m.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const member = { id: newId("m"), name: clean, updatedAt: new Date().toISOString() };
  data.members.push(member);
  return saveSection("profiles", data) ? member : null;
}

function removeMember(id) {
  const data = loadProfiles();
  data.members = data.members.filter(m => m.id !== id);
  delete data.favorites[id];
  if (data.notes) delete data.notes[id];
  if (!saveSection("profiles", data)) return;
  if (localStorage.getItem(PROFILE_KEY) === id) setCurrentMember(null);
}

function favoriteIds() {
  const me = currentMember();
  return me ? new Set(loadProfiles().favorites[me.id] || []) : new Set();
}

function isFavorite(recipeId) {
  return favoriteIds().has(recipeId);
}

// Запоминает тему за текущим членом семьи (синхронизируется вместе с книгой).
function saveMemberTheme(themeId) {
  const me = currentMember();
  if (!me) return;
  const data = loadProfiles();
  const member = data.members.find(m => m.id === me.id);
  if (!member || member.theme === themeId) return;
  member.theme = themeId;
  member.updatedAt = new Date().toISOString();
  saveSection("profiles", data);
}

// Личные заметки к рецептам: у каждого члена семьи свои («детям без перца»).
// Хранятся в профилях и синхронизируются, показываются только автору.
function memberNote(recipeId) {
  const me = currentMember();
  if (!me) return "";
  const notes = loadProfiles().notes || {};
  return (notes[me.id] || {})[recipeId] || "";
}

function saveMemberNote(recipeId, text, opened) {
  const me = currentMember();
  if (!me) return false;
  const data = loadProfiles();
  if (opened && (opened.recipeId !== recipeId || me.id !== opened.owner ||
      noteRevision(data, me.id, recipeId) !== opened.revision)) return false;
  data.notes = data.notes || {};
  data.notes[me.id] = data.notes[me.id] || {};
  if (text.trim()) data.notes[me.id][recipeId] = text;
  else delete data.notes[me.id][recipeId];
  return saveSection("profiles", data);
}

// Автор записи — id текущего члена семьи (или null, если «кто я» не выбран).
function currentMemberId() {
  const me = currentMember();
  return me ? me.id : null;
}

function authorName(id) {
  const m = id ? loadProfiles().members.find(x => x.id === id) : null;
  return m ? m.name : "";
}

// Чип-переключатель «Мои» для разделов: без выбранного профиля предлагает
// выбрать, кто вы. onToggle вызывается с новым значением.
function mineChip(active, onToggle) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip chip-mine" + (active ? " active" : "");
  chip.setAttribute("aria-pressed", String(active));
  const me = currentMember();
  chip.textContent = "👤 Мои";
  chip.title = me ? `Только добавленные: ${me.name}` : "Выберите в настройках, кто вы";
  chip.addEventListener("click", () => {
    if (!currentMember()) {
      openSettings("Чтобы видеть свои рецепты, выберите, кто вы, или добавьте своё имя.");
      return;
    }
    onToggle(!active);
  });
  return chip;
}

// Без выбранного профиля отмечать нечего — сначала спрашиваем, кто это.
function toggleFavorite(recipeId) {
  const me = currentMember();
  if (!me) {
    pendingFavorite = recipeId;
    openSettings("Чтобы отмечать избранное, выберите, кто вы, или добавьте своё имя.");
    return false;
  }
  const data = loadProfiles();
  const list = new Set(data.favorites[me.id] || []);
  if (list.has(recipeId)) list.delete(recipeId);
  else list.add(recipeId);
  data.favorites[me.id] = [...list];
  return saveSection("profiles", data);
}

// --- Окно «Настройки» ---

function initProfilesUi() {
  window.addEventListener("storage", event => {
    if (!event.key || [PROFILE_KEY, STORAGE_KEYS.profiles].includes(event.key)) checkProfileContext();
  });
  window.addEventListener("pageshow", checkProfileContext);
  window.addEventListener("focus", checkProfileContext);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkProfileContext(); });
  el("settingsBtn").addEventListener("click", () => openSettings());
  el("profileChip").addEventListener("click", () => openSettings());
  el("closeSettingsBtn").addEventListener("click", closeSettings);
  // Отмена, Escape, переход назад и закрытие по фону проходят разными путями.
  const settings = el("settingsModal");
  new MutationObserver(() => {
    if (settings.classList.contains("hidden")) pendingFavorite = null;
  }).observe(settings, { attributes: true, attributeFilter: ["class"] });
  el("addMemberForm").addEventListener("submit", e => {
    e.preventDefault();
    const member = addMember(el("newMemberName").value);
    if (!member) return;
    el("newMemberName").value = "";
    setCurrentMember(member.id);
    renderMemberList();
    render();
  });
  if (typeof initThemes === "function") initThemes();
  updateProfileChip();
}

function openSettings(message) {
  if (typeof renderBackupStatus === "function") renderBackupStatus(true);
  renderMemberList();
  if (typeof renderThemeList === "function") renderThemeList();
  const note = el("settingsModal").querySelector(".settings-message");
  if (note) note.remove();
  if (message) {
    const p = document.createElement("p");
    p.className = "settings-message";
    p.textContent = message;
    el("settingsModal").querySelector("h2").after(p);
  }
  el("settingsModal").classList.remove("hidden");
}

function closeSettings() {
  el("settingsModal").classList.add("hidden");
}

function renderMemberList() {
  if (typeof recipeTrash !== "undefined" && typeof recipeTrash.render === "function") recipeTrash.render();
  const wrap = el("memberList");
  wrap.innerHTML = "";
  const { members, favorites } = loadProfiles();
  const me = currentMember();
  const diary = el("cookBackupOwner");
  diary.dataset.owner = me?.id || "";
  if (typeof cookWeights!=="undefined") cookWeights.settings(me?.id || null);
  diary.textContent = me ? "Выбран профиль «" + me.name + "»" : "Без профиля. Эти записи общие для гостей этого браузера.";

  if (members.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "Пока никого нет — добавьте своё имя.";
    wrap.appendChild(empty);
    return;
  }

  members.forEach(m => {
    const item = document.createElement("span");
    item.className = "member-item";

    const chip = document.createElement("button");
    chip.type = "button";
    const isMe = Boolean(me && me.id === m.id);
    chip.className = "chip" + (isMe ? " active" : "");
    chip.setAttribute("aria-pressed", String(isMe));
    const count = (favorites[m.id] || []).length;
    chip.textContent = m.name + (count ? ` · ★ ${count}` : "");
    chip.title = isMe ? "Это вы на этом устройстве" : "Это я";
    chip.addEventListener("click", () => {
      if (isMe) return;
      setCurrentMember(m.id);
      renderMemberList();
      render();
    });

    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-icon";
    del.textContent = "✕";
    del.title = `Удалить «${m.name}» вместе с избранным и заметками`;
    del.setAttribute("aria-label", del.title);
    del.addEventListener("click", () => {
      if (!confirm(`Удалить «${m.name}» вместе с избранным и заметками? Они удалятся на всех устройствах.`)) return;
      removeMember(m.id);
      renderMemberList();
      render();
    });

    item.append(chip, del);
    wrap.appendChild(item);
  });
}

function updateProfileChip() {
  const me = currentMember();
  const chip = el("profileChip");
  chip.textContent = me ? "👤 " + me.name : "Кто я?";
  chip.classList.toggle("profile-chip-empty", !me);
}

// Редактор привязан к показанной заметке. «Кто я» может измениться между
// вводом и событием storage, поэтому проверяем и непосредственно перед записью.
let noteEditor = null;
const pendingNotes = new Map();
function noteRevision(profiles, owner, id) {
  const key = "note:" + owner + ":" + id;
  return JSON.stringify([profiles.notes?.[owner]?.[id] ?? "", profiles.itemUpdatedAt?.[key] || "",
    readJson(STORAGE_KEYS.tombstones, {})[key] || ""]);
}
function checkProfileContext() {
  updateProfileChip();
  refreshNoteOwner();
  if (typeof journalDrafts !== "undefined") journalDrafts.check();
}
function noteDraftKey(state) {
  return JSON.stringify([state.owner, state.recipeId]);
}
function refreshNoteOwner(explicit = false) {
  if (!noteEditor) return;
  const { recipeId, owner, revision } = noteEditor;
  const switched = owner !== currentMemberId();
  if (explicit) return showMemberNote(recipeId, true);
  if (!switched && revision === noteRevision(loadProfiles(), owner, recipeId)) return;
  const field = el("memberNote");
  if (owner && !noteEditor.blocked && field.value !== noteEditor.text) pendingNotes.set(noteDraftKey(noteEditor), field.value);
  noteEditor.blocked = true;
  field.value = "";
  field.classList.add("hidden");
  el("noteWhoBtn").classList.toggle("hidden", !!currentMemberId());
  el("noteReview").classList.toggle("hidden", !currentMemberId());
  el("noteRestore").classList.add("hidden");
  el("memberNoteHint").textContent = (switched ? "Профиль сменился. " : "Заметку изменили в другом окне. ") +
    (currentMember() ? "Откройте заметку для профиля «" + currentMember().name + "»." : "Выберите своё имя.") +
    (pendingNotes.has(noteDraftKey(noteEditor)) ? " Черновик остался в этой вкладке у прежнего автора." : "");
}
function showMemberNote(recipeId, explicit = false) {
  if (!explicit && noteEditor?.recipeId === recipeId) {
    refreshNoteOwner();
    return;
  }
  const owner = currentMemberId();
  const text = memberNote(recipeId);
  noteEditor = { owner, recipeId, text, revision: noteRevision(loadProfiles(), owner, recipeId) };
  const draft = pendingNotes.has(noteDraftKey(noteEditor));
  el("memberNote").value = text;
  el("memberNote").classList.toggle("hidden", !owner);
  el("noteWhoBtn").classList.toggle("hidden", !!owner);
  el("noteReview").classList.add("hidden");
  el("noteRestore").classList.toggle("hidden", !owner || !draft);
  el("memberNoteHint").textContent = !owner ? "Чтобы вести заметки, выберите своё имя." :
    draft ? "Есть несохранённый текст в этой вкладке. Можно добавить его к текущей заметке." :
    "Сохраняется в профиле «" + currentMember().name + "». Входит в файл общей книги.";
}
function saveOpenedNote() {
  const state = noteEditor;
  const field = el("memberNote");
  if (!state?.owner || state.blocked || state.recipeId !== selectedId) return refreshNoteOwner();
  const text = field.value;
  if (!saveMemberNote(selectedId, text, state)) {
    pendingNotes.set(noteDraftKey(state), text);
    refreshNoteOwner();
    if (!state.blocked) el("memberNoteHint").textContent = "Не удалось сохранить заметку. Скопируйте текст перед выходом.";
    return;
  }
  state.text = text;
  state.revision = noteRevision(loadProfiles(), state.owner, selectedId);
  el("memberNoteHint").textContent = "Сохранено на устройстве.";
}
function restoreOpenedNote() {
  refreshNoteOwner();
  if (!noteEditor?.owner || noteEditor.blocked) return;
  const key = noteDraftKey(noteEditor);
  if (!pendingNotes.has(key)) return;
  const field = el("memberNote");
  field.value = [field.value, pendingNotes.get(key)].filter(Boolean).join("\n");
  pendingNotes.delete(key);
  el("noteRestore").classList.add("hidden");
  saveOpenedNote();
}
