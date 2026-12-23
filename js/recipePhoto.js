
// Загрузка и сверка отделены от книги. В форму переносим только подтверждённое.
const recipePhoto = (() => {
  "use strict";
  const get = id => document.getElementById(id);
  const local = () => document.documentElement.dataset.recipeReader === "qwen" &&
    location.protocol === "http:" && location.hostname === "127.0.0.1";
  const units = ["г","кг","мл","л","шт","стакан","ст. л.","ч. л.","пачка","упаковка",
    "банка","пакетик","пучок","зубчик","щепотка","по вкусу"];
  const clean = v => typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
  let modal, content, form, data, index, url, current, page, fromList;
  const online = !document.documentElement.hasAttribute("data-entry-offline");
  let entry, source, cancelSpeech;
  function show(name, visible) { get(name).hidden = !visible; }
  function message(text, id) {
    get("photoError").textContent = text;
    if (id) {
      get(id).setAttribute("aria-invalid","true");
      get(id).setAttribute("aria-describedby","photoError");
      get(id).focus({preventScroll:true});
    }
    get("photoError").scrollIntoView({block:"nearest"});
  }
  function clearFeedback() {
    get("photoError").textContent = "";
    get("photoLinkIssue").textContent = "";
    form.querySelectorAll("[aria-invalid]").forEach(n => {
      n.removeAttribute("aria-invalid");
      n.removeAttribute("aria-describedby");
    });
  }
  function switchPage(target, heading) {
    cancelSpeech();
    clearFeedback();
    page = target;
    for (const id of ["Pick","Wait","Item","Review"]) show("photo"+id, id === target);
    show("photoTranscript", Boolean(data?.raw && (target === "Item" || target === "Review")));
    get("photoHeading").textContent = heading;
    content.scrollTop = 0;
    content.focus({preventScroll:true});
  }
  function discardPhoto() {
    if (url) URL.revokeObjectURL(url);
    url = "";
    get("photoOriginal").querySelector("img").removeAttribute("src");
    show("photoOriginal", false);
    show("photoManual", false);
    get("photoOriginal").classList.remove("magnified");
    get("photoZoom").setAttribute("aria-label","Увеличить фотографию");
    get("photoExpand").textContent = "Увеличить фото";
  }
  function reset() {
    cancelSpeech();
    current?.abort();
    current = null;
    source = "";
    data = null; index = 0;
    discardPhoto();
    form.reset();
    form.querySelectorAll("details").forEach(d => { d.open = false; });
    get("photoChecked").replaceChildren();
    get("photoTranscript").querySelector("p").textContent = "";
    get("photoLine").textContent = "";
    get("photoPosition").textContent = "";
    get("photoUnit").replaceChildren();
    get("photoParts").replaceChildren();
    get("photoSourceValue").textContent = "";
    get("photoTextHint").textContent = "Начните с названия блюда. Продукты и шаги запишите с новой строки.";
    get("photoApply").disabled = false;
  }
  function choose(method) {
    cancelSpeech();
    clearFeedback();
    entry = method;
    for (const button of form.querySelectorAll("[data-entry]")) {
      button.setAttribute("aria-pressed", String(button.dataset.entry === method));
      show(button.getAttribute("aria-controls"),button.dataset.entry === method);
    }
    content.scrollTop = 0;
  }
  function open() {
    if (get("recipeId").value || get("recipeForm").closest(".hidden")) return;
    reset();
    const available = local();
    show("photoModeLabel",available);
    get("photoMode").value = available ? "local" : "print";
    get("photoIntro").textContent = available ?
      "Снимите один рецепт крупно. Сначала сверим продукты, затем название и шаги." :
      "Снимите один печатный рецепт крупно. Для рукописи откройте книгу с Mac или введите текст рядом со снимком.";
    get("photoPrivacy").textContent = available ?
      "Для чтения почерка снимок передаётся на ваш Mac. Результат нужно сверить. Печатный пример читается в браузере." :
      "Снимок читается в этом браузере. В первый раз нужно подключение для загрузки программы распознавания.";
    choose("camera");
    switchPage("Pick","Добавить рецепт");
    openModal(modal);
    recipeReviewDraft.offer();
  }
  function confirmTextChange() {
    return !get("photoRaw").value.trim() || confirm("Заменить введённый текст другим рецептом?");
  }
  function changeText(raw, note, link = "") {
    discardPhoto();
    source = link;
    choose("text");
    get("photoTextHint").textContent = note;
    get("photoRaw").value = raw;
    get("photoRaw").dispatchEvent(new Event("input",{bubbles:true}));
    modal.dataset.dirty = "1";
  }
  function linkError(note) {
    const box = get("photoLinkIssue");
    box.textContent = note;
    box.scrollIntoView({block:"nearest"});
  }
  function sourceAddress() {
    const info = recipeSourceInfo(get("photoUrl").value);
    if (info.url?.protocol !== "https:") return "";
    // В источнике сохраняем написание пользователя. После кодирования
    // кириллицы браузером тот же адрес может стать в шесть раз длиннее.
    return (/^https:\/\//i.test(info.text) ? info.text : "https://"+info.text).split("#")[0];
  }
  async function loadPage(file) {
    if (current || page !== "Pick" || entry !== "link") return;
    clearFeedback();
    const address = sourceAddress();
    if (file) {
      if (!/\.html?$/i.test(file.name) || !file.size || file.size > 2*1024*1024) {
        return linkError("Выберите непустой файл .html или .htm до 2 МБ.");
      }
    } else {
      if (!online) return;
      if (get("photoUrl").value.trim().length>2048) return message("Сократите адрес до 2048 знаков или вставьте текст со страницы.","photoUrl");
      if (!address) return message("Вставьте полную ссылку на сайт с https:// в начале.", "photoUrl");
    }
    if (!confirmTextChange()) return;
    const job = current = new AbortController();
    switchPage("Wait","Читаю рецепт");
    get("photoProgress").textContent = file ? "Ищу рецепт в файле…" : "Ищу рецепт на странице…";
    try {
      const raw = file ? recipeLink.fromHtml(await file.text()) :
        await recipeLink.fromUrl(address,{signal:job.signal});
      if (current !== job) return;
      switchPage("Pick","Добавить рецепт");
      changeText(raw, "Рецепт найден. Проверьте текст и нажмите «Разобрать текст».", file ? "" : address);
      content.focus({preventScroll:true});
    } catch (e) {
      if (current !== job) return;
      switchPage("Pick","Добавить рецепт");
      linkError(e.message || "Не удалось открыть рецепт. Вставьте текст со страницы.");
    } finally { if (current === job) current = null; }
  }
  function sample() {
    const canvas = document.createElement("canvas");
    canvas.width = 1130; canvas.height = 505;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0,0,1130,505);
    ctx.font = "48px Arial"; ctx.fillStyle = "#171c26";
    ["Печенье", "Маргарин — 1 пачка", "Творог — 2 пачки", "Сода — ½ ч. л.", "1. Смешать продукты."]
      .forEach((line,i) => ctx.fillText(line,44,77+i*86));
    return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  }
  async function jpeg(src, limit) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, limit/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width = Math.round(img.naturalWidth*scale); canvas.height = Math.round(img.naturalHeight*scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  }
  async function readOnMac(signal) {
    if (!local()) throw Error("Откройте книгу с помощью файла запуска на Mac.");
    // Удаляем метаданные снимка. Отправляем только растр на тот же локальный адрес.
    const canvas = await jpeg(url,2100);
    const body = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",.94));
    if (!body) throw Error("Снимок не удалось подготовить. Выберите другой.");
    /* READER-NET-BEGIN */
    const response = await fetch(new URL("read-photo",location.href), {
      method:"POST", credentials:"omit", mode:"same-origin", redirect:"error", cache:"no-store", signal, body
    });
    const parsed = await response.json();
    if (!response.ok) throw Error(parsed.error || "Откройте книгу заново через файл запуска на Mac.");
    if (!Array.isArray(parsed.ingredients) || !parsed.ingredients.length) throw Error("Не удалось разобрать продукты.");
    return {...parsed, steps:parsed.steps.map(text => ({text})), raw:[parsed.title,
      ...parsed.ingredients.map(row => [row.name,row.amount,row.unit].join(" ")), ...parsed.steps].join("\n")};
    /* READER-NET-END */
  }
  // Запись движка остаётся в исходном тексте. Для формы используем единицы книги.
  function normalizeUnit(name, value) {
    const unit = value.toLowerCase().replace(/[\s.]/g,"");
    if (/^(г|гр|грамм[аы]?|граммов)$/.test(unit)) return "г";
    if (/^(шт|штук[аи]?)$/.test(unit)) return "шт";
    if (/^яйц[ао]|^яиц$/i.test(name) && /^(яйцо|яйца|яиц)$/.test(unit)) return "шт";
    if (/^стакан(а|ов)?$/.test(unit)) return "стакан";
    if (/^пач(ка|ки|ек)?$/.test(unit)) return "пачка";
    if (/^уп(ак|аковка|аковки|аковок)?$/.test(unit)) return "упаковка";
    if (/^(стл|столов(ая|ые|ых)лож(ка|ки|ек))$/.test(unit)) return "ст. л.";
    if (/^(чл|чайн(ая|ые|ых)лож(ка|ки|ек))$/.test(unit)) return "ч. л.";
    return units.find(u=>u.toLowerCase().replace(/[\s.]/g,"")===unit) || "";
  }
  function present(parsed, raw) {
    const rows = parsed.ingredients || [];
    if (!rows.length) throw Error("Не нашёл продукты. Запишите каждый с новой строки, например «Мука — 60 г».");
    if (rows.length > 100) throw Error("Слишком много продуктов. Выберите один рецепт.");
    data = {title:clean(parsed.title), servings:clean(parsed.servings), raw:raw || parsed.raw || "",
      steps:parsed.steps || [], ingredients:rows.map((row,i) => {
        const name = clean(row.name), unit = clean(row.unit), amount = clean(row.amount);
        const line = [name,amount,unit].filter(Boolean).join(" ");
        const measure = normalizeUnit(name,unit);
        const unusual = /^(л|мл)$/i.test(measure) && /(^|\s)(сод[аы]|сол[ьи]|разрыхлител[ья])($|\s)/i.test(name);
        const normalized = recipePhotoReader.normalizeAmount(amount);
        const proposal = parsed.parts?.[i];
        const split = proposal?.filter(Boolean).length>1 ? {name,unit:measure,amount:normalized,values:proposal} : null;
        return {name,unit:unusual?"":measure,amount:normalized,line,split,
          caution:unusual?"Проверьте меру. Ложку можно принять за литр.":!measure?"Не удалось определить меру. Сверьте её с оригиналом.":""};
      })};
    get("photoTranscript").querySelector("p").textContent = data.raw;
    get("photoTitle").value = get("formTitle").value.trim() || data.title;
    get("photoTitle").readOnly = !!get("formTitle").value.trim();
    get("photoSteps").value = data.steps.map(step => step.text).join("\n");
    get("photoUseSource").checked = Boolean(source && !get("formSource").value.trim());
    setSource();
    get("photoReviewHint").textContent = "Нажмите на продукт, чтобы исправить название, количество или меру. " +
      (get("photoTitle").readOnly ? "Оставим название из редактора." : "Категорию выберете в редакторе.");
    const canKeep = Boolean(url && !get("formImage").value && !get("formImageFile").dataset.loading);
    show("photoKeepLabel",canKeep); show("photoKeepHint",canKeep);
    modal.dataset.dirty = "1";
    product(0);
  }
  async function recognize(file) {
    if (current) return;
    const mac = file && local() && get("photoMode").value === "local";
    if (file && (!file.size || file.size>25*1024*1024 || !/^image\/(jpe?g|png|webp|heic|heif|avif)$/i.test(file.type))) {
      return message("Выберите снимок до 25 МБ в формате JPEG или PNG.");
    }
    if (get("photoRaw").value.trim() && !confirm("Начать с другого снимка? Текст текущей расшифровки будет очищен.")) return;
    get("photoRaw").value = "";
    source = "";
    const job = current = new AbortController();
    switchPage("Wait","Читаю рецепт");
    get("photoProgress").textContent = mac ? "Mac читает почерк. Это может занять пару минут." : "Читаю печатный текст в браузере…";
    try {
      if (!file) file = await sample();
      if (current !== job) return;
      discardPhoto();
      url = URL.createObjectURL(file);
      const img = get("photoOriginal").querySelector("img"); img.src = url;
      await img.decode();
      if (current !== job) return;
      show("photoOriginal",true); show("photoManual",true);
      if (mac) {
        const record = await readOnMac(job.signal);
        if (current === job) present(record);
      } else {
        const raw = await recipePhotoReader.read(file, {signal:job.signal});
        if (current !== job) return;
        get("photoRaw").value = raw;
        present(recipePhotoReader.parse(raw),raw);
      }
    } catch (e) {
      if (current !== job) return;
      if (!get("photoOriginal").querySelector("img").naturalWidth) discardPhoto();
      switchPage("Pick","Проверьте снимок");
      choose("text");
      message(e instanceof TypeError || e instanceof DOMException ?
        "Не удалось прочитать фото. Попробуйте ещё раз или запишите продукты вручную." : e.message);
    } finally { if (current === job) current = null; }
  }
  function product(i,editing=false) {
    index = i; fromList = editing;
    const row = data.ingredients[i];
    const input = get("photoAmount"), unit = get("photoUnit");
    get("photoName").value = row.name;
    input.value = row.amount;
    unit.replaceChildren(new Option("Выберите",""));
    for (const u of new Set([...units,row.unit])) if (u) unit.add(new Option(u,u));
    unit.value = row.unit;
    syncMeasure();
    get("photoPosition").textContent = "Продукт " + (i+1) + " из " + data.ingredients.length;
    get("photoLine").textContent = row.line ? "Прочитано · " + row.line : "Заполните название, количество и меру.";
    get("photoCaution").textContent = row.caution||"";
    get("photoConfirm").textContent = editing ? "Вернуться к списку" : i+1<data.ingredients.length ? "Всё верно, дальше" : "К проверке рецепта";
    get("photoPrevious").textContent = row.extra ? "Отменить добавление" : editing ? "Отменить правку" : i ? "Назад" : "К началу";
    show("photoSkip",data.ingredients.length > 1 && !row.extra);
    switchPage("Item",url ? "Сверьте с фото" : "Проверьте продукты");
  }
  function syncMeasure() {
    const taste = get("photoUnit").value === "по вкусу";
    get("photoAmount").disabled = taste;
    form.querySelector(".photo-fractions").hidden = taste;
  }
  function record() {
    const row = data.ingredients[index];
    const name = get("photoName").value.trim();
    const unit = get("photoUnit").value;
    const amount = unit === "по вкусу" ? "" : recipePhotoReader.normalizeAmount(get("photoAmount").value);
    if (!name) return message("Как называется продукт?", "photoName");
    if (unit !== "по вкусу" && (!amount || !(parseAmount(amount)>0))) return message("Нужно число больше нуля. Можно выбрать дробь, а для специй — «по вкусу».","photoAmount");
    if (!unit) return message("Выберите меру. Например, граммы или пачку.","photoUnit");
    Object.assign(row,{name,amount,unit,checked:true,extra:false,caution:""});
    const next = data.ingredients.findIndex(p => !p.checked);
    if (next >= 0) product(next);
    else review();
  }
  function goBack() {
    if (data.ingredients[index].extra) {
      data.ingredients.splice(index,1);
      return review();
    }
    if (fromList) return review();
    if (!index) return returnToStart();
    const row = data.ingredients[index];
    const name = get("photoName").value, amount = get("photoAmount").value, unit = get("photoUnit").value;
    if (row.name!==name || row.unit!==unit || row.amount!==amount) Object.assign(row,{name,amount,unit,checked:false});
    product(index-1);
  }
  function setSource() {
    get("photoSourceValue").textContent = source;
    show("photoSourceLabel", Boolean(source && !get("formSource").value.trim()));
  }
  // Переносим только подтверждённое распределение. После правок названия,
  // количества, меры или шагов прежнее предложение становится недействительным.
  function proposal(row) {
    const split = row.split;
    if (!split || split.name!==row.name || split.unit!==row.unit ||
        split.amount!==row.amount || data.ingredients.filter(z=>norm(z.name)===norm(row.name)).length!==1 ||
        data.steps.map(s=>s.text).join("\n")!==get("photoSteps").value) return null;
    const sum = split.values.reduce((total,x)=>total+(x ? parseAmount(x) : 0),0);
    return Math.abs(sum-parseAmount(row.amount))<1e-9 ? split.values : null;
  }
  function showParts() {
    const box = get("photoParts");
    box.replaceChildren();
    data.ingredients.forEach((row,i)=>{
      const quantities = proposal(row);
      if (!quantities) return;
      const label = document.createElement("label");
      label.className = "photo-keep";
      const input = document.createElement("input");
      input.type = "checkbox"; input.id = "useParts"+i;
      input.checked = !!row.useParts;
      input.onchange = () => { row.useParts=input.checked; };
      const note = document.createElement("span");
      note.textContent = "Распределить по шагам · " + row.name;
      quantities.forEach((qty,n) => {
        if (!qty) return;
        const detail = document.createElement("small");
        detail.textContent = "Шаг " + (n+1) + " · " + qty + " " + row.unit + " · " + data.steps[n].text;
        note.append(detail);
      });
      label.append(input,note);
      box.append(label);
    });
    box.hidden = !box.childElementCount;
  }
  function snapshot() {
    const value = id=>get("photo"+id).value;
    if (modal.classList.contains("hidden") || page==="Wait" ||
        (page==="Pick" && !value("Raw").trim() && !value("Url").trim())) return null;
    return {page, data, index, fromList:!!fromList, mode:value("Mode"), entry, source,
      hadPhoto:!!url, raw:value("Raw"), title:value("Title"), steps:value("Steps"),
      name:value("Name"), amount:value("Amount"), unit:value("Unit"), address:value("Url"),
      useSource:get("photoUseSource").checked,
      partsChecked:data?.ingredients.flatMap((z,i)=>z.useParts?[i]:[]) || []};
  }
  function restore(saved) {
    source=saved.source;
    data=saved.data;
    get("photoMode").value = local()?saved.mode:"print";
    get("photoRaw").value=saved.raw;
    get("photoUrl").value=saved.address;
    choose(saved.entry);
    if (data) {
      get("photoTranscript").querySelector("p").textContent=data.raw;
      get("photoTitle").readOnly=!!get("formTitle").value.trim();
      get("photoTitle").value=get("formTitle").value.trim()||saved.title;
      get("photoSteps").value=saved.steps;
      get("photoUseSource").checked=saved.useSource;
      data.ingredients.forEach((row,i)=>{row.useParts=saved.partsChecked.includes(i);});
      setSource();
      show("photoKeepLabel",false); show("photoKeepHint",false);
      get("photoReviewHint").textContent="Нажмите на продукт, чтобы исправить название, количество или меру.";
      if (saved.page==="Item") {
        product(saved.index,saved.fromList);
        get("photoName").value=saved.name;
        get("photoAmount").value=saved.amount;
        get("photoUnit").value=saved.unit;
        syncMeasure();
      } else review();
    }
    if (saved.hadPhoto) {
      const note = "Восстановлен только текст. Фото для обложки можно добавить в редакторе.";
      get("photoReviewHint").textContent+=" "+note;
      if (saved.page==="Item") get("photoCaution").textContent+=" "+note;
      if (saved.page==="Pick") { choose("text"); get("photoTextHint").textContent=note; }
    }
    modal.dataset.dirty="1";
  }
  function review() {
    index = 0;
    fromList = false;
    const names = data.ingredients.map(row=>norm(row.name));
    const existing = new Set([...get("formIngredients").querySelectorAll(".ing-product")].map(n=>norm(n.value)));
    get("photoChecked").replaceChildren(...data.ingredients.map((row,i)=>{
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "photo-row";
      const label = document.createElement("span");
      label.textContent = row.name;
      const warning = existing.has(names[i]) ? "Уже есть в редакторе. Добавится ещё одна строка." :
        names.indexOf(names[i])!==names.lastIndexOf(names[i]) ? "Встречается несколько раз. Сверьте с оригиналом." : "";
      if (warning) {
        const note = document.createElement("small");
        note.textContent = warning;
        label.append(note);
      }
      edit.append(label);
      const qty = document.createElement("strong");
      const count = parseAmount(row.amount);
      const cases = {пачка:["пачка","пачки","пачек"], упаковка:["упаковка","упаковки","упаковок"], стакан:["стакан","стакана","стаканов"]};
      const word = Object.hasOwn(cases,row.unit) ? (Number.isInteger(count) ? plural(count,...cases[row.unit]) : cases[row.unit][1]) : row.unit;
      qty.textContent = [row.amount,word].filter(Boolean).join(" ");
      edit.append(qty);
      edit.title = "Изменить продукт";
      edit.addEventListener("click", () => product(i,true));
      return edit;
    }));
    showParts();
    switchPage("Review","Всё на месте?");
  }
  function returnToStart() {
    if (!confirm("Начать разбор заново? Исправления на этом экране пропадут.")) return;
    switchPage("Pick","Добавить рецепт");
    get("photoRaw").value = data.raw;
    choose(url ? "camera" : "text");
    get("photoKeep").checked = false;
    data = null;
  }
  async function apply() {
    if (!data || current || page !== "Review") return;
    const pending = data.ingredients.findIndex(z=>!z.checked);
    if (pending >= 0) {
      product(pending);
      return message("Проверьте этот продукт перед переносом.","photoName");
    }
    const job = current = new AbortController();
    get("photoApply").disabled = true;
    try {
      const cover = get("photoKeep").checked && !get("photoKeepLabel").hidden ?
        (await jpeg(url,1450)).toDataURL("image/jpeg",.83) : "";
      if (current !== job || page !== "Review" || modal.classList.contains("hidden")) return;
      const picture = get("photoKeep").checked ? cover : "";
      const steps = get("photoSteps").value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map((text,i)=>{
        const old = data.steps[i];
        return {text, minutes:old?.text===text ? old.minutes : ""};
      });
      if (steps.length>100) return message("Оставьте не более 100 шагов.","photoSteps");
      const parts = data.ingredients.map((row,i) => get("useParts"+i)?.checked ? proposal(row) : null);
      const sourceNote = get("photoUseSource").checked && !get("photoSourceLabel").hidden ? source : "";
      if (sourceNote && recipeSourceInfo(sourceNote).error) {
        return message("Не удалось сохранить адрес. Снимите отметку «Сохранить ссылку» и добавьте источник в редакторе.","photoUseSource");
      }
      if (!recipePhotoApply.apply({...data,steps,confirmedParts:parts,sourceNote,title:get("photoTitle").value,picture})) {
        return message("Не удалось перенести продукты. Проверьте числа и названия.");
      }
      // Не теряем сверку между переносом и первой записью черновика формы.
      if (!recipeDraft.flush()) recipeReviewDraft.keep();
      closeModal(modal,true);
      const status = get("photoAdded");
      status.textContent = "Продуктов добавлено · " + data.ingredients.length + ". " +
        (!get("formCategory").value.trim() ? "Выберите категорию и проверьте рецепт перед сохранением." : "Проверьте рецепт и нажмите «Сохранить».");
      status.tabIndex = -1;
      status.focus({preventScroll:true});
      status.scrollIntoView({block:"start"});
    } catch { if(current===job) message("Не удалось добавить снимок. Попробуйте без обложки."); }
    finally { if (current === job) { current = null;get("photoApply").disabled = false; } }
  }
  function zoom() {
    const expanded = get("photoOriginal").classList.toggle("magnified");
    const title = expanded ? "Уменьшить фото" : "Увеличить фото";
    get("photoExpand").textContent = title;
    get("photoZoom").setAttribute("aria-label",title);
  }
  function init() {
    modal = get("recipePhotoModal");
    content = modal.querySelector(".modal-content"); form = get("photoForm");
    recipeEntry.guide();
    cancelSpeech=recipeEntry.dictation(online);
    recipeReviewDraft.init(snapshot,restore);
    const on = (id,handler) => get(id).addEventListener("click",handler);
    const watch = new MutationObserver(()=>{ if (modal.classList.contains("hidden")) {
      recipeReviewDraft.clear();
      reset();
    } });
    watch.observe(modal,{attributes:true,attributeFilter:["class"]});
    on("recipeFromPhoto",open);
    form.querySelectorAll("[data-entry]").forEach(b=>b.onclick=()=>choose(b.dataset.entry));
    if (!online) {
      get("photoNetHint").textContent="Пробная форма работает без интернета. Вставьте текст или откройте файл HTML. Ссылку можно оставить как источник.";
      show("photoLoad",false);
    }
    on("photoLoad",()=>loadPage());
    get("photoHtml").onchange=e=>{
      const file=e.target.files[0]; e.target.value="";
      if (file) loadPage(file);
    };
    on("photoFallback",()=>{
      const address=sourceAddress();
      choose("text");
      source=address;
      get("photoTextHint").textContent="Скопируйте название, продукты и шаги со страницы. Вставьте их в поле ниже.";
      get("photoRaw").focus();
    });
    on("photoTextExample",()=>{
      if (confirmTextChange()) changeText(
        "Сырники\n3 порции\nТворог — 400 г\nЯйцо — 1 шт\nМука — 60 г\n1. Размять творог с яйцом.\n2. Вмешать 50 г муки в тесто.\n3. Обвалять сырники в оставшейся муке.\n4. Жарить 4 минуты.",
        "Нажмите «Разобрать текст». После проверки продуктов можно будет разделить муку между замесом и обвалкой.");
    });
    get("photoSteps").addEventListener("input",()=>{
      if (!data) return;
      for (const row of data.ingredients) row.useParts=false;
      showParts();
    });
    get("photoMode").addEventListener("change",()=>{
      get("photoPrivacy").textContent = get("photoMode").value==="print" ?
        "Снимок прочитает браузер." : "Рукопись прочитает ваш Mac. Обязательно сверьте названия, числа и меры.";
    });
    on("photoClose",()=>closeModal(modal));
    on("photoChoose",()=>get("photoInput").click());
    on("photoExample",()=>recognize(null));
    on("photoStop",()=>{current?.abort();current=null;switchPage("Pick","Добавить рецепт")});
    on("photoManual",()=>{
      present({ingredients:[{}]},get("photoRaw").value);
    });
    get("photoInput").addEventListener("change",e=>{
      const file = e.target.files[0]; e.target.value="";
      if (file) recognize(file);
    });
    on("photoParse",()=>{
      const raw = get("photoRaw").value.trim();
      if (!raw) return message("Вставьте рецепт, по одному продукту на строку.", "photoRaw");
      try { present(recipePhotoReader.parse(raw),raw); } catch (e) { message(e.message); }
    });
    on("photoZoom",zoom); on("photoExpand",zoom);
    get("photoUnit").addEventListener("change",syncMeasure);
    form.addEventListener("input",clearFeedback);
    form.addEventListener("submit",e=>{
      e.preventDefault();
      if(page==="Item")record();
      if(page==="Pick" && entry==="link" && online)loadPage();
    });
    form.addEventListener("mousedown",e=>{
      if (e.target.closest("button") && document.body.classList.contains("kb-open")) e.preventDefault();
    });
    form.querySelectorAll("[data-fraction]").forEach(button=>button.addEventListener("click",()=>{
      get("photoAmount").value = button.dataset.fraction;
      get("photoAmount").dispatchEvent(new Event("input",{bubbles:true}));
    }));
    on("photoPrevious",goBack);
    on("photoSkip",()=>{
      if (data.ingredients.length<=1 || !confirm("Убрать продукт из этого списка?")) return;
      data.ingredients.splice(index,1);
      const next = data.ingredients.findIndex(item=>!item.checked);
      if (next < 0) review(); else product(next);
    });
    on("photoMore",()=>{
      if (data.ingredients.length>=100) return message("В рецепте уже 100 продуктов.");
      data.ingredients.push({name:"",unit:"",amount:"",extra:true});
      product(data.ingredients.length-1,true);
    });
    on("photoApply",apply);
  }
  return {init};
})();

