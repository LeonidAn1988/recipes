// Снимок хранится отдельно от JSON книги и дневника. В пробной книге
// даже чтение IndexedDB отключено. Фото переживает только открытый сеанс.
const cookPhotos = (() => {
  const demo = typeof previewStorage === "function" ? new Map() : null;
  const changed = "Снимок изменили в другой вкладке. Снова откройте «Фото результата».";

  // После сжатия не сохраняем имя файла, координаты и другие поля EXIF.
  async function compress(file) {
    if (!/^image\/(jpeg|png|webp|avif)$/i.test(file.type) || file.size > 30 * 1024 * 1024) {
      throw Error("Выберите снимок JPEG, PNG, WebP или AVIF размером до 30 МБ.");
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
      const { naturalWidth: w, naturalHeight: h } = image;
      const k = Math.min(1, 1440 / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * k));
      canvas.height = Math.max(1, Math.round(h * k));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .85));
      return { revision: newId("photo"), data: await blob.arrayBuffer() };
    } catch {
      throw Error("Не удалось прочитать фото. Попробуйте другой снимок в формате JPEG.");
    } finally { URL.revokeObjectURL(url); }
  }

  // Читаем ревизию и применяем правку в одной транзакции. При нехватке
  // места транзакция отменится, предыдущая фотография останется доступна.
  async function access(key, check, next, revision) {
    const write = next !== undefined;
    function verify(previous) {
      check();
      if (write && previous?.revision !== revision) throw Error(changed);
    }
    if (demo) {
      verify(demo.get(key));
      if (write) next ? demo.set(key, next) : demo.delete(key);
      return demo.get(key);
    }
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("recipes-cook-photos:" + location.pathname.replace(/index\.html$/, ""), 1);
      open.onupgradeneeded = () => open.result.createObjectStore("photos");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("photos", write ? "readwrite" : "readonly");
        const store = tx.objectStore("photos");
        const read = store.get(key);
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(write ? next : read.result);
        read.onsuccess = () => {
          try {
            verify(read.result);
            if (write) next ? store.put(next, key) : store.delete(key);
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
      });
    } finally { db.close(); }
  }

  function mount(panel, owner, recipeId, entry) {
    // У восстановленного рецепта другой id, а id и дата готовки могут
    // повториться в чужом файле. Переносим с дневником локальную ссылку,
    // которую cleanLog не принимает из файла и не включает в экспорт.
    const check = (allocate = false) => {
      const log = cookLog(recipeId);
      const saved = log.find(e => e.id === entry.id && e.at === entry.at);
      if (!panel.isConnected || owner !== currentMemberId() || !saved ||
          saved.localPhotoId !== entry.localPhotoId) {
        throw Error("Профиль или запись изменились. Откройте свой дневник заново.");
      }
      if (allocate && !saved.localPhotoId) {
        saved.localPhotoId = newId("local-photo");
        writeStorageBatch({ [cookLogKey(recipeId, owner)]: JSON.stringify(log) });
        entry.localPhotoId = saved.localPhotoId;
      }
    };
    panel.insertAdjacentHTML("beforeend", `<p class="hint">${demo
      ? "В пробной книге фото исчезнет после перезагрузки."
      : "Фото останется только в этом браузере. В копию дневника оно не входит."}</p>
      <div class="cook-photo-actions">
        <button type="button" class="btn btn-secondary" data-photo-pick disabled>Добавить фото</button>
        <input hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif" aria-label="Фото готового блюда">
        <button type="button" class="btn btn-danger" hidden data-photo-remove>Убрать фото</button>
      </div>
      <p role="status"></p>`);
    const input = panel.querySelector("input");
    const pick = panel.querySelector("[data-photo-pick]");
    const remove = panel.querySelector("[data-photo-remove]");
    const image = new Image();
    image.alt = "Фото готового блюда";
    const status = panel.querySelector("[role=status]");
    let revision, busy = false;
    async function run(file) {
      if (busy) return;
      busy = pick.disabled = remove.disabled = true;
      status.textContent = file === undefined ? "Проверяем фото…" : file ? "Сохраняем фото…" : "Убираем фото…";
      try {
        check();
        const next = file ? await compress(file) : file;
        if (file) check(true);
        const key = JSON.stringify([owner, entry.id, entry.at, entry.localPhotoId]);
        const photo = entry.localPhotoId ? await access(key, check, next, revision) : null;
        check();
        revision = photo?.revision;
        remove.hidden = !photo;
        if (photo) {
          const url = URL.createObjectURL(new Blob([photo.data], { type: "image/jpeg" }));
          image.src = url;
          pick.parentElement.before(image);
          try { await image.decode(); }
          catch {
            image.remove();
            throw Error("Не удалось показать фото. Замените снимок или удалите его из дневника.");
          } finally { URL.revokeObjectURL(url); }
        } else image.remove();
        pick.textContent = photo ? "Заменить фото" : "Добавить фото";
        status.textContent = file === undefined ? "" : photo ? "Фото добавлено." : "Фото убрано.";
      } catch (error) {
        status.textContent = error?.constructor === Error ? error.message :
          "Не удалось выполнить действие. Проверьте свободное место и доступ к данным сайта.";
      } finally {
        busy = pick.disabled = remove.disabled = false;
        if (file !== undefined && panel.open && panel.isConnected) pick.focus({ preventScroll: true });
      }
    }
    pick.onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) run(file);
    };
    remove.onclick = () => {
      if (confirm("Убрать фото из этой записи? Оценки, заметки и исходное фото на телефоне сохранятся.")) run(null);
    };
    panel.ontoggle = () => { if (panel.open) run(); };
    run();
  }

  function attach(root, owner, recipeId, entries) {
    root.querySelectorAll(".cook-photo").forEach((panel, i) => {
      panel.dataset.photoEntry = entries[i].id;
      panel.ontoggle = () => { if (panel.open) mount(panel, owner, recipeId, entries[i]); };
    });
  }

  function reveal(entryId) {
    const panel = [...el("cookHistory").querySelectorAll(".cook-photo")].find(p => p.dataset.photoEntry === entryId);
    if (!panel) return;
    panel.closest(".cook-log").open = panel.closest(".cook-entry").open = panel.open = true;
    return panel.querySelector("summary");
  }
  return { attach, reveal };
})();
