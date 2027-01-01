// Локальные черновики не входят в снимок семьи. У каждой начатой формы
// свой ключ, поэтому две вкладки не перетирают ввод друг друга.
const journalDrafts = (() => {
  const prefix="recipes.journal.draft.v1.";
  const kinds={
    bottleForm:["tinctures","Бутылка","btTitle"],
    tinctureForm:["tinctures","Рецепт настойки","tnTitle"],
    batchLogForm:["canning","Партия","blProduct"],
    makerForm:["canning","Режим","product"]
  };
  const keyOf = session => prefix + encodeURIComponent(JSON.stringify([session.owner,session.id]));
  function begin(form, previous) {
    const owner = currentMemberId();
    form.draftSession = previous || {owner,id:newId("draft"),time:null};
    delete form.initialDraft;
    const close=form.querySelector("[data-close]");
    if(close)close.textContent=previous?"Закрыть":"Отмена";
    const modal=form.closest(".modal");
    if (modal) modal.dataset.dirty="";
    clearJournalErrors(form);
    let status=form.querySelector(".journal-draft-note");
    if (!status) {
      status=document.createElement("p");
      status.className="journal-draft-note hint";
      status.setAttribute("role","status");
      form.prepend(status);
    }
    status.textContent="";
    status.hidden=true;
    markRequired(form);
  }
  function markRequired(form) {
    if(!form.querySelector(".journal-required-note")){
      const note=document.createElement("p");
      note.className="hint journal-required-note";
      note.textContent="Звёздочкой отмечены обязательные поля.";
      form.prepend(note);
    }
    for(const input of form.querySelectorAll("input,textarea,select")){
      const label=input.closest("label");
      if(!label)continue;
      let marker=label.querySelector(".journal-required");
      if (input.required && !marker) {
        marker=document.createElement("span");
        marker.className="journal-required";
        marker.setAttribute("aria-hidden","true");
        marker.textContent=" *";
        // Подпись и звёздочка образуют одну строку даже внутри flex-колонки.
        const title=Array.from(label.childNodes).find(n=>n.nodeType===3 && n.textContent.trim());
        if(title){
          const caption=document.createElement("span");
          title.replaceWith(caption);
          caption.append(title,marker);
        } else input.before(marker);
      }
      if(marker)marker.hidden=!input.required;
    }
  }
  function message(form,text,error=false) {
    const note=form.querySelector(".journal-draft-note");
    if(!note)return;
    note.hidden=!text;
    if(note.textContent!==text)note.textContent=text;
    note.classList.toggle("journal-problem",error);
  }
  function guard(form) {
    const session=form.draftSession;
    if (session && session.owner===currentMemberId()) {
      if (session.time && readJson(keyOf(session),null)?.time!==session.time) {
        message(form,"Черновик уже изменили, сохранили или удалили в другой вкладке. Проверьте журнал. Повторную запись не создаём.",true);
        form.querySelector(".journal-draft-note")?.scrollIntoView({block:"center"});
        return false;
      }
      if(session.conflict){
        if(!confirm("Пока вы редактировали, другую версию этого черновика уже изменили, сохранили или удалили. Проверьте журнал. Сохранить эту версию отдельно?"))return false;
        delete session.conflict;
      }
      return true;
    }
    message(form,"Сменился профиль. Вернитесь в профиль, в котором начинали запись, или закройте форму. Черновик останется у прежнего автора.",true);
    form.querySelector(".journal-draft-note")?.scrollIntoView({block:"center"});
    return false;
  }
  function stateOf(form) {
    const fields = {};
    for (const input of form.querySelectorAll("input,select,textarea")) {
      const key=input.id||input.name;
      if (key && input.type!=="file") fields[key]=input.type==="checkbox"?input.checked:input.value;
    }
    const result={kind:form.id, fields, attrs:{...form.dataset}};
    for(const name of ["basis","mixBasis","recipeSource","originalBottle","originalRecipe","durationNote"]) {
      if(form[name]!=null)result[name]=form[name];
    }
    if(form.id==="tinctureForm")result.rows=Array.from(el("tnIngredients").rows,row=>({
      original:row.original, name:row.querySelector(".tn-ing-name").value, amount:row.querySelector(".tn-ing-amount").value,
      unit:row.querySelector(".tn-ing-unit").value
    }));
    return result;
  }
  function write(form,initial=false) {
    if (!form?.draftSession || !kinds[form.id])return false;
    const session=form.draftSession;
    if(session.owner!==currentMemberId())return guard(form);
    try {
      const old=readJson(keyOf(session),null);
      if ((old?.time || null)!==session.time) {
        session.id=newId("draft");
        session.time=null;
        session.conflict=true;
      }
      const time=tnNextTime(session.time);
      const record={...stateOf(form),...session,time};
      const key=keyOf(session);
      localStorage.setItem(key,JSON.stringify(record));
      session.time=time;
      if(initial)form.initialDraft=time;
      else {
        delete form.initialDraft;
        const close=form.querySelector("[data-close]");
        if(close)close.textContent="Закрыть";
      }
      if(session.conflict)message(form,"На устройстве есть другая версия. Введённый текст сохранён отдельно, проверьте журнал.",true);
      else message(form,initial?"Пока это черновик на устройстве. «Отмена» уберёт его.":"Черновик сохранён только на этом устройстве.");
      offer(kinds[form.id][0]);
      return true;
    } catch {
      message(form,"Не удалось сохранить черновик на устройстве. Скопируйте текст перед закрытием.",true);
      return false;
    }
  }
  function forget(form) {
    const s=form.draftSession;
    if (s?.time) {
      const key=keyOf(s);
      try { if(readJson(key,null)?.time===s.time)localStorage.removeItem(key); } catch { /* Сохранённая запись важнее локальной копии. */ }
    }
    delete form.draftSession;
    delete form.initialDraft;
    offer(kinds[form.id][0]);
  }
  function resume(record) {
    if (record.owner!==currentMemberId())return;
    if(readJson(keyOf(record),null)?.time!==record.time)return offer(kinds[record.kind][0]);
    const attrs=record.attrs;
    if (record.kind==="bottleForm") {
      openBottleForm(null, record.originalBottle && JSON.parse(record.originalBottle));
    } else if (record.kind==="tinctureForm") {
      openTinctureForm(record.originalRecipe && JSON.parse(record.originalRecipe));
    } else if (record.kind==="batchLogForm") {
      openBatchLog(attrs.id ? JSON.parse(attrs.source) : null, null, "manual");
      if(attrs.estimate)showBatchEstimate(JSON.parse(attrs.estimate));
      el("blManual").hidden=!attrs.manual;
      el("blProduct").required=!!attrs.manual;
      el("blLeft").required=!!attrs.id;
      if(!attrs.manual) {
        const source=JSON.parse(attrs.source);
        el("batchModeLine").textContent=source.label+" · "+source.jarLabel+" · Сверьте источник перед сохранением.";
      }
    } else {
      JournalNav.select("canning","modes");
      if (el("makerForm").dataset.edited && !write(el("makerForm")))return;
      canningDrafts.delete(canningOwner);
      delete el("makerForm").draftSession;
      resetMakerForm(el("makerForm"));
    }
    const form=el(record.kind);
    begin(form,{owner:record.owner,id:record.id,time:record.time,conflict:!!record.conflict});
    for(const key of ["id","recipeId","source","manual","maker","editId","edited","opened","customModel","catalogId","repeat","sugarChoice"]){
      if(Object.hasOwn(attrs,key))form.dataset[key]=attrs[key];
    }
    for (const key of ["basis","mixBasis","recipeSource","originalBottle","originalRecipe","durationNote"]){
      if(Object.hasOwn(record,key))form[key]=record[key];
    }
    for (const input of form.querySelectorAll("input,select,textarea")) {
      const key=input.id||input.name;
      if (!key || !Object.hasOwn(record.fields,key))continue;
      if(input.type==="checkbox")input.checked=record.fields[key];
      else input.value=record.fields[key];
    }
    if(form.id==="batchLogForm")showSteamBatch();
    if(record.rows) {
      el("tnIngredients").replaceChildren();
      for (const row of record.rows) {
        addTinctureIngredientRow(row.original || undefined);
        const tr=el("tnIngredients").lastElementChild;
        tr.querySelector(".tn-ing-name").value=row.name;
        tr.querySelector(".tn-ing-amount").value=row.amount;
        tr.querySelector(".tn-ing-unit").value=row.unit;
        tr.querySelector(".tn-ing-amount").disabled=row.unit==="по вкусу";
      }
      labelTinctureRows();
    }
    if(form.id==="bottleForm"){
      el("btVolume").required=!!form.basis?.baseVolume || !!form.mixBasis;
      el("btAbv").required=!!form.mixBasis;
      updateBottleBasis();
      updateBottleDates();
    }
    if(form.id==="makerForm") {
      makerFormState(form);
      form.elements.product.focus();
    }
    markRequired(form);
    message(form,"Черновик с этого устройства. Перед сохранением проверьте данные.");
  }
  function offer(section) {
    const root=el("view-"+section);
    if (!root || !root.querySelector(".journal-tabs"))return;
    let box=root.querySelector(".journal-draft-list");
    if(!box){
      box=document.createElement("div");
      box.className="journal-draft-list";
      root.querySelector(".journal-tabs").after(box);
    }
    const owner=currentMemberId(), records=[];
    try {
      for(let i=0;i<localStorage.length;i++) {
        const key=localStorage.key(i);
        if(!key?.startsWith(prefix))continue;
        const record=readJson(key,null);
        if (record?.owner===owner && kinds[record.kind]?.[0]===section && key===keyOf(record) &&
          !(record.kind==="makerForm" && el("makerForm")?.draftSession?.id===record.id && root.dataset.panel==="modes"))records.push(record);
      }
    } catch { /* При ошибке записи форма остаётся открытой. */ }
    box.hidden=!records.length;
    box.replaceChildren();
    for(const record of records.sort((a,b)=>String(b.time).localeCompare(a.time))) {
      const row=document.createElement("div"),name=document.createElement("span");
      const [,label,title]=kinds[record.kind];
      name.textContent="Черновик · "+(record.fields?.[title]||label)+" · "+new Date(record.time).toLocaleString("ru-RU",{dateStyle:"short",timeStyle:"short"});
      const resumeBtn=menuAction("Продолжить",()=>resume(record),{resume:record.kind});
      const discard=menuAction("Удалить черновик",()=>{
        if (currentMemberId()!==owner || !confirm("Удалить этот черновик с устройства? Записи в журнале сохранятся."))return;
        if(readJson(keyOf(record),null)?.time===record.time) {
          localStorage.removeItem(keyOf(record));
          if(record.kind==="makerForm") {
            if(canningDrafts.get(owner)?.session?.id===record.id)canningDrafts.delete(owner);
            const maker=el("makerForm");
            if(maker?.draftSession?.id===record.id && maker.draftSession.owner===owner)resetMakerForm(maker);
          }
        }
        offer(section);
      },{discard:record.kind});
      row.append(name,resumeBtn,discard);
      box.append(row);
    }
  }
  function check() {
    for(const [id,[section]] of Object.entries(kinds)) {
      const form=el(id);
      if(form?.draftSession && !form.closest(".modal.hidden")){
        if (form.draftSession.owner!==currentMemberId())guard(form);
        else if(form.querySelector(".journal-problem"))message(form,"Вы вернулись в исходный профиль. Проверьте ввод перед сохранением.");
      }
      if(section===activeView)offer(section);
    }
  }
  function init() {
    const input=event=>{
      const field=event.target;
      const form=field.form||field.closest?.("form");
      if(!kinds[form?.id])return;
      const remaining=el("blLeft");
      const limit=Number(el("blJars")?.value||0);
      if(field!==remaining)clearJournalErrors(form,field);
      if((field===remaining||field.id==="blJars") && remaining?.journalErrorId) {
        const value=remaining.value.trim();
        if((!remaining.required&&!value) || (/^\d+$/.test(value) && Number(value)<=limit))clearJournalErrors(form,remaining);
        else if(Number.isSafeInteger(limit)&&limit>0)el(remaining.journalErrorId).textContent="Остаток от 0 до "+limit+" банок.";
      }
      if(["btStrained","btFinished"].includes(field.id))markRequired(form);
      write(form);
    };
    document.addEventListener("input",input);
    document.addEventListener("change",input);
    document.addEventListener("invalid",event=>{
      if(!kinds[event.target.form?.id])return;
      const field=event.target;
      showJournalError(field,field.validity.valueMissing?"Заполните обязательное поле.":field.validationMessage);
    },true);
    window.addEventListener("storage",e=>{ if(e.key?.startsWith(prefix) && ["tinctures","canning"].includes(activeView))offer(activeView); });
  }
  return { begin,write,guard,forget,offer,check,init,markRequired };
})();

// У журналов три постоянные вкладки. Разметка подборки остаётся в DOM,
// поэтому возврат не сбрасывает выбранный рецепт, фильтры и объём основы.
const JournalNav = (() => {
  const pages = new Map();
  let replay = false;
  const tabs = { journal:"Журнал", recipes:"Рецепты", tools:"Расчёты" };
  const canningPanels = {
    recipes:["Рецепты","Рецепты","canningLibrary","recipes"],
    journal:["Журнал","Журнал","journalSection","journal"],
    tools:["Расчёт банок","Банки","batchSection","jars"],
    modes:["Режимы","Режимы","makerSection","modes"],
    equipment:["Аппарат и таблицы","Аппарат","cannerSection","equipment"]
  };
  function openCanningPanel(key) {
    const panel=Object.keys(canningPanels).find(id=>canningPanels[id][3]===key);
    if(!panel || !pages.has("canning"))return false;
    if(history.state?.journal?.section==="canning" && history.state.journal.panel===panel)return pop();
    select("canning",panel,{push:false,reset:true,focus:false});
    return true;
  }
  const top = panel => panel === "family" ? "recipes" : panel;
  function install(section, library, quick, build) {
    const page = el(section + "Page");
    const view = el("view-" + section);
    const nav = document.createElement("nav");
    nav.className = "journal-tabs";
    nav.setAttribute("aria-label", section === "tinctures" ? "Разделы настоек" : "Разделы автоклава");
    const mast = document.createElement("div");
    mast.className = "journal-mast";
    const title = document.createElement("h2");
    title.textContent = section === "tinctures" ? "Настойки" : "Автоклав";
    mast.append(title, view.querySelector(".journal-sync"));
    view.prepend(mast,nav);
    view.append(library);
    const state = { section, view, page, nav, library, quick, build, position:{}, panel:null, recipePanel:"recipes" };
    pages.set(section,state);
    for (const [id,label] of Object.entries(section==="canning"?canningPanels:tabs)) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.panel = id;
      if(section==="canning"){
        const [full,short,controls]=label;
        button.setAttribute("aria-label",full);
        button.setAttribute("aria-controls",controls);
        if(full===short)button.textContent=full;
        else {
          const long=document.createElement("span"),compact=document.createElement("span");
          long.className="tab-long";compact.className="tab-short";
          long.textContent=full;compact.textContent=short;
          button.append(long,compact);
        }
      } else button.textContent = label;
      button.onclick = () => select(section, id==="recipes" ? state.recipePanel : id);
      nav.append(button);
    }
    const size = () => {
      const height=nav.offsetHeight;
      if (height && view.style.getPropertyValue("--journal-nav")!==height+"px") view.style.setProperty("--journal-nav",height+"px");
    };
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(()=>requestAnimationFrame(size)).observe(nav);
  }
  function draw(section) {
    const state = pages.get(section);
    if (!state) return;
    if (!state.panel) {
      const data = loadSection(section);
      state.panel = (data.batches || data.bottles)?.length || bookReadIssues([section]).length ? "journal" : "recipes";
    }
    const { panel, page, nav, library, quick } = state;
    state.view.dataset.panel = panel;
    if (panel === "family" || panel === "recipes") state.recipePanel = panel;
    for (const btn of nav.children) {
      btn.setAttribute("aria-pressed", String(top(panel) === btn.dataset.panel));
    }
    for (const [id, group] of Object.entries({
      tnJournal:"journal", tnRecipes:"family", tnCalcs:"tools", journalSection:"journal",
      batchSection:"tools", makerSection:"modes", cannerSection:"equipment"
    })) {
      const block = el(id);
      if (block && page.contains(block)) block.hidden = group !== panel;
    }
    library.hidden = panel !== "recipes";
    if (!library.hidden) state.build();
    if (typeof journalDrafts !== "undefined") journalDrafts.offer(section);
    if (section==="canning" && typeof refreshCatalogCompatibility === "function") refreshCatalogCompatibility();
  }
  let afterOverlay=null;
  function returnPosition(section) {
    const s=pages.get(section);
    return s?.position[s.panel] || 0;
  }
  function finishOverlay() {
    if(!afterOverlay || history.state?.overlay || history.state?.recipeDetail)return;
    const s=afterOverlay;
    afterOverlay=null;
    if(activeView!==s.section)return;
    if(s.panel!=="recipes")clearRoute();
    replace(s);
  }
  function route(state) {
    return { section:state.section, panel:state.panel, y:Math.round(scrollY),
      card:state.library.querySelector(".jr-entry[open]:not([hidden])")?.id || null,
      family:state.panel==="family" ? openTinctureId : null };
  }
  function replace(state) {
    if (replay || history.state?.overlay || history.state?.recipeDetail) return;
    const url=new URL(location.href);
    if(state.section==="canning" && Object.hasOwn(canningPanels,state.panel)){
      const filter=state.panel==="recipes" && ["vegetables","low-carb"].includes(url.searchParams.get("canning"));
      if(!filter)url.searchParams.set("canning",canningPanels[state.panel][3]);
    }
    history.replaceState({ journal:route(state) }, "", url);
  }
  function leave(previous, next) {
    if (replay || previous===next) return;
    if (pages.has(previous)) {
      const s = pages.get(previous);
      if(afterOverlay===s)afterOverlay=null;
      s.position[s.panel] = scrollY;
      if (history.state?.journal && !history.state?.overlay) history.replaceState(null,"");
      clearRoute();
    }
  }
  function clearRoute() {
    const url = new URL(location.href);
    if (url.searchParams.has("drinks") || url.searchParams.has("canning")) {
      url.searchParams.delete("canning");
      url.searchParams.delete("drinks");
      history.replaceState(history.state, "", url);
    }
  }
  function select(section,panel,{ push=true, reset=false, focus=true }={}) {
    const state = pages.get(section);
    if (!state) return;
    if (activeView !== section) setView(section);
    const from = state.panel;
    if (from && from !== panel) {
      state.position[from] = scrollY;
      if (push && !replay && !history.state?.overlay) {
        replace(state);
        history.pushState({ journal:{ section,panel } }, "");
      }
    }
    if (!replay && !history.state?.overlay && panel!=="recipes") clearRoute();
    state.panel = panel;
    // Закрытие формы вызывает асинхронный history.go. Запоминаем итоговую
    // вкладку и записываем её в шаг под формой после завершения перехода.
    if(!replay && (history.state?.overlay || history.state?.recipeDetail))afterOverlay=state;
    draw(section);
    const button = state.nav.querySelector('[data-panel="'+top(panel)+'"]');
    if (focus) button.focus({preventScroll:true});
    const y = !reset && from !== panel ? state.position[panel] : 0;
    window.scrollTo(0, y || 0);
    replace(state);
  }
  function item(section,row,opening) {
    const state=pages.get(section);
    if (!state || replay) return;
    if (opening) {
      replace(state);
      history.pushState({journal:{...route(state),card:row.id}}, "");
    }
    for (const other of state.library.querySelectorAll(".jr-entry[open]")) other.open=false;
    row.open=opening;
    if (opening) row.ensureContent?.();
    row.firstChild.focus({preventScroll:true});
    row.firstChild.scrollIntoView({block:opening?"start":"nearest"});
    replace(state);
  }
  function pop() {
    const entry = history.state?.journal;
    if (!entry || !pages.has(entry.section)) return false;
    const state = pages.get(entry.section);
    replay = true;
    try {
      if (activeView !== state.section) setView(state.section);
      if (entry.panel==="family") {
        openTinctureId=entry.family || null;
        renderTincturesView();
      }
      state.panel = entry.panel;
      draw(entry.section);
      for (const row of state.library.querySelectorAll(".jr-entry")) {
        row.open = row.id === entry.card;
        if (row.open) row.ensureContent?.();
      }
      const target = entry.panel==="recipes" && entry.card && el(entry.card);
      (target?.firstChild || state.nav.querySelector('[aria-pressed="true"]'))?.focus({preventScroll:true});
      requestAnimationFrame(() => { if (activeView===entry.section && state.panel===entry.panel) window.scrollTo(0,entry.y||0); });
    } finally { replay = false; }
    return true;
  }
  function familyCard(id) {
    const state=pages.get("tinctures");
    if (openTinctureId !== id) {
      replace(state);
      history.pushState({journal:{...route(state),family:id}}, "");
      openTinctureId=id;
    } else openTinctureId=null;
    replace(state);
  }
  return { install, draw, leave, select, pop, item, familyCard, clearRoute, finishOverlay, returnPosition, openCanningPanel };
})();

// Индекс строится из общей книги в памяти при запросе. Личные заметки
// профилей, данные опросника и локальные черновики в него не входят.
function journalText(row,type) {
  if (!row) return "";
  const ingredients = row.ingredients || row.tinctureBasis?.ingredients || [];
  const text = [row.title,row.label,row.base,row.tinctureBasis?.base,row.mode,row.model,row.jarLabel,
    row.date,row.startDate,ruDate(String(row.date || row.startDate || "")),row.steps,row.notes,
    row.createdBy && authorName(row.createdBy),...ingredients.map(x=>x.name),
    row.sugar>0 || row.tinctureBasis?.sugar>0 ? "сахар" : ""];
  return tnFindText(text.filter(Boolean).join(" "));
}
function journalIncludes(row,query,type) {
  if (!row) return false;
  const text=journalText(row,type);
  const ingredients=row.ingredients || row.tinctureBasis?.ingredients || [];
  const tags=ingredients.map(i=>tnFindText(i.name));
  if (row.sugar>0 || row.tinctureBasis?.sugar>0)tags.push("сахар");
  return tnFindText(query).split(/\s+/).every(word => word.startsWith("#")
    ? tags.some(tag=>tag.includes(word.slice(1))) : text.includes(word));
}

// Поиск и фильтры справочника живут только до закрытия страницы.
// Личные журналы и фотографии сюда не копируются.
const JournalCatalog = (() => {
  if (typeof JOURNAL_RECIPES === "undefined") return;
  const normalize = value => String(value).toLocaleLowerCase("ru").replace(/ё/g,"е").trim();
  const historical = "Царская Россия";
  const onDistillate = "На самогоне и дистилляте";
  const scalable = normalize("пересчёт");
  const lowCarb = "мало-углеводов";
  const noAddedSugar = "без-добавленного-сахара";
  const grams = new Intl.NumberFormat("ru-RU", {maximumFractionDigits:1});
  const libraries = new Map();
  const alpha = (a,b) => a.localeCompare(b,"ru");
  function button(className, label, action) {
    const b=node("button",className,label);
    b.type="button";
    b.addEventListener("click",action);
    return b;
  }
  function pressed(b,on) {
    b.classList.toggle("active",on);
    b.setAttribute("aria-pressed",String(on));
  }
  function focusAt(target) {
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
  }
  function indexed(r) {
    const meta = r.pack ? [r.group, r.pack] : [r.scale ? r.scale.label : r.base, r.duration];
    if (r.archive) meta.unshift(r.archive==="distillation" ? "Архив · перегонка" : "Архив · крепость неизвестна");
    else if (r.group===onDistillate) meta.unshift("Современный рецепт");
    const names = r.group===historical ? "царские царский старинные дореволюционные" : "";
    const tags = r.tags.map(normalize);
    if (r.nutrition && !r.nutrition.raw) {
      const {amount,foods,basis}=r.nutrition;
      const values=foods.map(food=>food.carbs*amount/100);
      const a=grams.format(Math.min(...values)), b=grams.format(Math.max(...values));
      meta.push("Около "+(a===b?a:a+"–"+b)+" г общих углеводов на "+amount+" г"+(basis?" "+basis:"")+" по справочнику");
    }
    const text = normalize([r.title, r.id==="can-snap-beans" ? "Зелёная стручковая фасоль" : "", r.original, r.source, r.author, r.group, r.note, names, r.base,
      ...tags, ...(r.bases||[]), ...meta, ...r.ingredients,
      tags.includes(lowCarb)?"мало углеводов низкоуглеводные":"",
      tags.includes(noAddedSugar)?"без добавленного сахара":""].join(" "));
    return {r,meta,tags,text};
  }
  function matcher(value) {
    const words = normalize(value).split(/\s+/).filter(Boolean);
    return row => words.every(w=>w.startsWith("#")
      ? row.tags.some(tag=>productMatchIndex(tag,w.slice(1))>=0) : productMatchIndex(row.text,w)>=0);
  }

  // Баланс этанола по фактическим объёмам. Никаких предположений о
  // крепости исторического сырья или о выходе из перегонного аппарата.
  function estimate() {
    const box=node("details","jr-estimate");
    box.append(node("summary","","Оценить крепость после сиропа"),
      node("p","","Введите данные вашей партии при 20 °C. Расчёт предполагает, что при смешивании спирт не терялся. Итоговый объём нужно измерить после смешивания."));
    const grid=node("div","jr-fields");
    const output=node("output");
    const inputs=["До сиропа, мл","До сиропа, % об.","После сиропа, мл"].map(title=>{
      const label=node("label","",title), field=node("input","search-input");
      field.inputMode="decimal";
      field.autocomplete="off";
      label.append(field);
      grid.append(label);
      return field;
    });
    grid.addEventListener("input",()=>{
      const values=inputs.map(i=>i.value.trim().replace(",","."));
      const [v,abv,total]=values.map(Number);
      if(values.includes("")) output.textContent="";
      else if(values.some(s=>!/^\d+(?:\.\d+)?$/.test(s)||!(Number(s)>0)||!Number.isFinite(Number(s))) || abv>100 || total<v)
        output.textContent="Проверьте значения. Допустимо до 100 % об. Объём с сиропом должен быть не меньше исходного.";
      else output.textContent="Около "+(v/total*abv).toLocaleString("ru-RU",{maximumFractionDigits:1})+" % об.";
    });
    const note=node("p","","Обычный спиртомер в сладкой смеси не покажет точную крепость. По ГОСТ ареометром измеряют дистиллят пробы либо применяют специальный анализатор. ");
    note.append(link("ГОСТ 32080-2013, п. 5.3","https://protect.gost.ru/gost/details/c34db4c4-f672-4ae6-b9f7-179c9745d5d8"));
    box.append(grid,output,note);
    return box;
  }

  function node(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text) n.textContent = text;
    return n;
  }
  function link(title, url) {
    const a = node("a", "", title);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function list(type, items) {
    const out = node(type);
    for (const item of items) out.append(node("li", "", item));
    return out;
  }

  // Доли нужны для целых плодов и ложек. Округление только при выводе.
  const fractions=[[1/8,"⅛"],[1/6,"⅙"],[1/4,"¼"],[1/3,"⅓"],[3/8,"⅜"],[1/2,"½"],
    [5/8,"⅝"],[2/3,"⅔"],[3/4,"¾"],[5/6,"⅚"],[7/8,"⅞"]];
  function quantity(value,unit) {
    if(unit!=="мл" && unit!=="г") {
      const whole=Math.floor(value);
      const fraction=fractions.find(([part])=>Math.abs(value-whole-part)<1e-9);
      if(fraction)return (whole ? whole+" " : "")+fraction[1];
    }
    return value.toLocaleString("ru-RU",{maximumFractionDigits:value<1?4:2});
  }

  function scaledIngredients(r) {
    const {baseMl,parts,wholeOrange}=r.scale;
    const box=node("div","jr-scale");
    const label=node("label","",r.scale.blend ? "Общий объём основы, мл" : "Объём основы, мл");
    const input=node("input","search-input");
    input.inputMode="decimal";
    input.autocomplete="off";
    input.value=String(baseMl);
    input.id=r.id+"-ml";
    label.append(input);
    const choices=node("div","jr-presets chip-row");
    const buttons=[...new Set([500,750,1000,baseMl])].map(ml=>{
      const preset=button("chip",(ml===baseMl?"По рецепту · ":"")+quantity(ml,"мл")+" мл",()=>{
        input.value=String(ml);
        update();
      });
      choices.append(preset);
      return {ml,preset};
    });
    const feedback=node("p","jr-scale-feedback");
    feedback.id=r.id+"-feedback";
    feedback.setAttribute("role","status");
    input.setAttribute("aria-describedby",feedback.id);
    const start=button("btn btn-primary jr-start-bottle","Заложить по рецепту",()=>{
      const ml=Number(input.value.trim().replace(",","."));
      if(input.getAttribute("aria-invalid")==="true" || !ml || wholeOrange && !Number.isInteger(ml/baseMl)) {
        input.focus();
        return;
      }
      openCatalogBottle(r,ml);
    });
    const amounts=node("ul","jr-amounts");
    amounts.id=r.id+"-amounts";
    amounts.setAttribute("aria-live","polite");
    input.setAttribute("aria-controls",amounts.id);
    const rows=parts.map(part=>{
      const row=node("li"),amount=node("strong");
      row.append(node("span","",part.name),amount);
      amounts.append(row);
      return {part,amount};
    });
    // У каждой карточки свой объём. Состав журнала и сам рецепт неизменны.
    function update() {
      const raw=input.value.trim().replace(",",".");
      const ml=Number(raw);
      const valid=/^\d+(?:\.\d{1,2})?$/.test(raw) && ml>=1 && ml<=Number.MAX_SAFE_INTEGER;
      input.setAttribute("aria-invalid",String(!valid));
      for(const {ml:size,preset} of buttons)pressed(preset,valid && ml===size);
      amounts.hidden=!valid;
      start.disabled=!valid || Boolean(wholeOrange && !Number.isInteger(ml/baseMl));
      if(!valid) {
        feedback.textContent="Введите объём от 1 мл, до двух знаков после запятой.";
        return;
      }
      const ratio=ml/baseMl;
      feedback.textContent=wholeOrange && !Number.isInteger(ratio)
        ? "Для этого способа нужен целый апельсин. Выберите объём, кратный "+quantity(baseMl,"мл")+" мл. Ниже приведены только пропорции."
        : "";
      // Для смеси из двух основ остаток отдаём второй части,
      // чтобы даже при округлении сумма равнялась введённому объёму.
      const hundredths=Math.round(ml*100);
      const first=r.scale.blend ? Math.round(hundredths*parts[0].amount/baseMl) : 0;
      rows.forEach(({part,amount},i)=>{
        const format=n=>quantity(r.scale.blend && i<2
          ? (i===0?first:hundredths-first)/100 : n*ratio,part.unit)+" "+part.unit;
        amount.textContent=format(part.amount);
        if(part.start)amount.append(node("small","","Сначала до "+format(part.start)));
      });
    }
    input.addEventListener("input",update);
    box.append(label,choices,feedback,amounts,start);
    update();
    return box;
  }

  function recipeBody(r, canning) {
    const body = node("div", "jr-body");
    const source = node("p", "jr-source");
    source.append(link([r.source, r.author, r.original].filter(Boolean).join(" · "), r.url));
    if (!r.scale) body.append(source);
    if (canning) {
      const status=node("p","jr-compatibility",catalogCompatibility(r));
      status.dataset.compatibility=r.id;
      const actions=node("div","chip-row jr-record-actions");
      actions.append(button("btn btn-secondary","Проверить совместимость",()=>checkCatalogCanner(r)),
        button("btn btn-primary","Записать готовую партию",()=>{if(canningCanWrite())openBatchLog(null,null,{recipe:r});}));
      source.prepend("Открыть источник · ");
      body.prepend(status,node("p", "jr-warning", r.warning),actions,CanningNutritionUi.render(r));
    }
    if(!canning && !r.archive)body.prepend(node("p","jr-caution","18+ · Только пищевой алкоголь известного происхождения. Не нагревайте его. Сироп добавляйте остывшим."));
    if (r.scale) body.append(scaledIngredients(r));
    if (r.note && !r.nutrition) body.append(node("p", "", r.note));
    if (r.proofInfo) {
      body.append(node("h4","","Крепость и способ приготовления"));
      if (r.ratio) {
        const {start,end,share}=r.ratio;
        body.append(node("p","jr-ratio",start+" → "+end+". Выход "+share+" % по объёму. Крепость по нему определить нельзя."));
      }
      body.append(list("ul",r.proofInfo));
      if (r.archive==="distillation") body.append(node("p","jr-warning","Историческая запись. Условия перегонки для современного аппарата в книге не указаны. Не используйте эту запись как инструкцию по перегонке."));
      else body.append(node("p","jr-warning","Крепость исходного спирта и готовой ратафии в рецепте не указана."));
    }

    if (!r.scale) body.append(node("h4", "", "Состав"), list("ul", canning ? r.ingredients : [r.base, ...r.ingredients]));
    body.append(node("h4", "", canning ? "Подготовка и наполнение банок" : r.archive ? "Как готовили по книге" : "Приготовление"), list("ol", r.steps));
    if (r.scale) body.append(node("h4","","Источник"),source);
    if (canning) {
      const finish = node("div", "jr-process");
      finish.append(node("h4", "", "Обязательная обработка под давлением"),
        node("p","jr-warning","После наполнения консервы ещё не готовы. Без полной инструкции и подтверждённой совместимости аппарата, банки и крышки не приступайте к консервированию."),
        node("p","","В оригинале найдите Pints для банки Mason в 1 пинту США (≈473 мл) с двухкомпонентной крышкой. Выберите строку для нужной укладки и столбец для высоты над уровнем моря."));
      if (r.pressureTables) {
        const {dial,weighted}=r.pressureTables;
        finish.append(node("p","jr-tables","В таблицах NCHFP для стрелочного манометра (dial-gauge) смотрите таблицу "+dial+
          ", для грузового регулятора (weighted-gauge) — таблицу "+weighted+". Время и давление берите вместе из одного режима."));
      }
      finish.append(node("p","","Подготовьте банки и крышки по инструкции. Проверьте отсутствие воздушных карманов и отступ, очистите края и установите крышки. Соблюдайте весь цикл обработки и естественного остывания."));
      if (r.id === "can-king-crab") {
        finish.append(link("Таблица обработки USDA на с. 5‑10 (PDF)", r.guide));
      } else {
        finish.append(link("Открыть рецепт и таблицу обработки NCHFP", r.url));
        if (r.guide) finish.append(link("Сверить с руководством USDA (PDF)", r.guide));
      }
      body.append(finish);
    }
    if (r.archive && !r.ratio) body.append(estimate());
    for (const ref of r.refs || []) {
      const citation=node("p");
      citation.append(link(ref.title,ref.url));
      body.append(citation);
    }
    return body;
  }

  function advice(canning) {
    const help=node("div","jr-help");
    if (canning) {
      help.append(node("p","jr-warning","Без сверки с таблицей NCHFP не начинайте консервирование."),
        node("p","","Нужны совместимый pressure canner и банка Mason в 1 пинту США (≈473 мл) с двухкомпонентной крышкой. Скороварка и банка 0,5 л не подходят."));
      const more=node("details","jr-precautions");
      more.append(node("summary","","Аппарат, банки и безопасное хранение"));
      const refs=node("p");
      refs.append(link("Требования к аппарату","https://nchfp.uga.edu/how/can/general-information/using-pressure-canners/"),
        " · ",link("Банки и крышки","https://nchfp.uga.edu/how/can/general-information/recommended-jars-and-lids/"));
      const caution=node("p","jr-caution");
      caution.append(link("Роспотребнадзор","https://zpp.rospotrebnadzor.ru/news/federal/576358"),
        " не рекомендует дома герметично консервировать мясо, рыбу, грибы, корнеплоды и зелень, а также хранить домашние заготовки при комнатной температуре. При сомнении в безопасности не пробуйте содержимое.");
      more.append(...help.children,refs);
      help.append(caution);
      help.append(more);
    } else {
      const note=node("p","","18+ · Используйте пищевой алкоголь известного происхождения. Не нагревайте его. Сироп добавляйте остывшим. ");
      note.append(link("Старинные меры","https://molohovetc.ru/spravochnik/"));
      help.append(note);
    }
    return help;
  }

  function mount(section, data, heading, placeholder) {
    const page=document.getElementById(section+"Page");
    if(!page || !data?.length)return;
    const canning=section==="canning", rows=data.map(indexed);
    const wrapper=node("section","journal-library");
    wrapper.id=section+"Library";
    const summary=node("h3","jr-heading");
    summary.tabIndex=-1;
    summary.append(node("strong","",heading),node("span","",recipeWord(data.length)));
    wrapper.append(summary);
    const quick=node("div","jr-quick chip-row");
    const shortcuts=canning ? [
      ["Мало углеводов",{tag:lowCarb}],["Овощи без добавленного сахара",{tag:noAddedSugar}],
      ["Мясо",{group:"Мясо"}],["Рыба",{tag:"рыба"}],["Овощи",{tag:"овощи"}]
    ] : [
      ["С пересчётом",{tag:scalable}],[historical,{group:historical}],["Архив",{tag:"архив"}],["На дистилляте",{group:onDistillate}]
    ];
    for(const [name,filter] of shortcuts) {
      const total=rows.filter(({r,tags})=>filter.tag?tags.includes(filter.tag):r.group===filter.group).length;
      if(total)quick.append(button("chip",name+" · "+total,()=>show(filter)));
    }
    JournalNav.install(section,wrapper,quick,build);
    // В DOM попадают только заголовки открытой подборки. Полный текст
    // добавляем при первом раскрытии отдельной карточки.
    let setFilters;
    function show(filter={}) {
      if(activeView!==section)setView(section);
      JournalNav.select(section,"recipes",{reset:true});
      setFilters(filter);
      focusAt(summary);
    }
    libraries.set(section,{rows,show});

    function build() {
      if(setFilters)return;
      const selected=new Set();
      const controls=node("div","jr-controls");
      const query=node("input","search-input");
      query.type="search";
      query.enterKeyHint="search";
      query.setAttribute("aria-label","Поиск по названию, продукту или тегу");
      query.placeholder=placeholder;
      query.autocomplete="off";
      query.setAttribute("aria-controls",section+"Results");
      const panel=node("div","jr-panel");
      panel.hidden=true;
      panel.id=section+"FilterPanel";
      const toggle=button("btn btn-secondary","Фильтры",()=>setPanel(panel.hidden));
      toggle.setAttribute("aria-controls",panel.id);
      function setPanel(open) {
        panel.hidden=!open;
        toggle.setAttribute("aria-expanded",String(open));
      }
      setPanel(false);
      controls.append(query,toggle);
      const fields=node("div","jr-fields");
      function choices(labelText,all,options) {
        const label=node("label","",labelText);
        const select=node("select","select-input");
        select.add(new Option(all,""));
        for(const [value,name] of options)select.add(new Option(name,value));
        label.append(select);
        fields.append(label);
        return select;
      }
      const groups=[...new Set(data.map(r=>r.group))];
      const priority=name=>name===historical ? 0 : name===onDistillate ? 1 : 2;
      groups.sort((a,b)=>priority(a)-priority(b)||alpha(a,b));
      const group=choices("Категория","Все категории",groups.map(v=>[v,v]));
      const variants=[...new Set(data.flatMap(r=>canning?[r.pack]:r.bases))].sort(alpha);
      const base=choices(canning?"Способ укладки":"Основа",canning?"Все способы":"Все основы",variants.map(v=>[v,v]));
      const term=canning?null:choices("Срок по рецепту","Любой срок",[
        ["1","В течение суток"],["3","До 3 дней"],["7","До недели"],["14","До 2 недель"],["30","До 30 дней"]
      ]);
      panel.append(fields);
      if(!canning)panel.append(node("p","hint","Для фильтра по сроку берём верхнюю границу в днях. Рецепты без точного срока и архивные записи в него не входят."));
      const labels=new Map(data.flatMap(r=>r.tags.map(t=>[normalize(t),t])));
      const allTags=[...labels.keys()].sort(alpha);
      const cloud=node("div","chip-row jr-tags");
      const tagSearch=node("input","search-input");
      tagSearch.type="search";
      tagSearch.placeholder="Найти тег";
      tagSearch.setAttribute("aria-label","Найти тег");
      const tagTitle=node("div","jr-tag-heading");
      tagTitle.append(node("strong","","Теги"),tagSearch);
      const none=node("p","hint","Такого тега нет. Попробуйте другое слово.");
      const tagButtons=[];
      function chip(tag,fromCard=false) {
        const b=button("chip","#"+labels.get(tag),()=>{
          if(selected.has(tag))selected.delete(tag);else selected.add(tag);
          apply();
          if(fromCard)focusAt(toggle);
        });
        b.dataset.tag=tag;
        pressed(b,selected.has(tag));
        tagButtons.push(b);
        return b;
      }
      const tagGroups=[];
      for(let start=0;start<allTags.length;start+=12){
        const tags=allTags.slice(start,start+12);
        const fold=node("details","jr-tag-group");
        const caption=node("summary","",labels.get(tags[0])+" – "+labels.get(tags.at(-1)));
        const items=node("div","chip-row");
        for(const tag of tags)items.append(chip(tag));
        fold.append(caption,items);cloud.append(fold);tagGroups.push(fold);
      }
      function showTags(){
        const q=normalize(tagSearch.value).replace(/^#/,"");
        for(const b of cloud.querySelectorAll("button"))b.hidden=!b.dataset.tag.includes(q);
        for(const fold of tagGroups){
          fold.hidden=!fold.querySelector("button:not([hidden])");
          fold.open=!!q && !fold.hidden;
        }
        none.hidden=!!cloud.querySelector("button:not([hidden])");
      }
      tagSearch.addEventListener("input",showTags);
      showTags();
      function showMatches(){
        setPanel(false);
        const match=results.querySelector(".jr-entry:not([hidden]) summary");
        focusAt(match||reset);
      }
      const done=button("btn btn-primary","Показать",showMatches);
      const actions=node("div","chip-row jr-actions");
      actions.append(done,button("btn btn-secondary","Сбросить",()=>setFilters({},true)));
      panel.append(actions,tagTitle,cloud,none);
      const applyTags = button("btn btn-secondary jr-apply-tags","К результатам",showMatches);
      tagTitle.append(applyTags);
      tagSearch.addEventListener("keydown",event=>{
        if(event.key==="Enter"&&!event.isComposing){
          event.preventDefault();
          const enabled=cloud.querySelectorAll("button:not([hidden]):not(:disabled)");
          if(enabled.length===1&&!selected.has(enabled[0].dataset.tag))enabled[0].click();
          if(enabled.length)applyTags.click();
        }
      });
      const active=node("div","chip-row jr-active");
      const info=node("div","jr-info");
      const found=node("span");
      found.setAttribute("role","status");
      const liveTags=node("span","visually-hidden");
      liveTags.setAttribute("role","status");
      panel.append(liveTags);
      const reset=button("","Сбросить всё",()=>{setFilters({});query.focus();});
      info.append(found,reset);
      const results=node("div","jr-list");
      results.id=section+"Results";
      for (const row of rows) {
        const {r,meta}=row;
        const item=row.item=node("details","jr-entry");
        item.id=r.id;
        const title=node("summary");
        title.append(node("strong","",r.title),node("span","",meta.join(" · ")));
        item.append(title);
        title.addEventListener("click", event => {
          event.preventDefault();
          JournalNav.item(section,item,!item.open);
        });
        item.ensureContent=()=>{
          if (!item.open || item.childElementCount>1) return;
          const body=recipeBody(r,canning);
          const tags=node("div","chip-row jr-card-tags");
          for(const tag of row.tags)tags.append(chip(tag,true));
          if (canning) body.append(tags);
          else body.prepend(tags);
          item.append(body);
        };
        item.addEventListener("toggle",item.ensureContent);
        results.append(item);
      }
      const empty=node("p","jr-empty","Попробуйте убрать один из фильтров или изменить запрос.");
      const help=advice(canning);
      const diet=canning?node("p","jr-help jr-diet"):null;
      const precautions=help.querySelector(".jr-precautions");
      const caution=help.querySelector(".jr-caution");
      if (diet) diet.append("«Мало углеводов» — до 5 г общих углеводов на 100 г овощей по справочнику. В расчёте усвояемые углеводы указаны отдельно. ГИ приводится только для сравнения с образцом. ",
        link("Подсчёт углеводов (ADA)","https://diabetes.org/food-nutrition/reading-food-labels/making-sense-food-labels"));
      function apply() {
        const match=matcher(query.value);
        const counts=new Map();
        let count=0;
        for(const row of rows) {
          const {r,tags}=row;
          const fits=(!group.value||group.value===r.group) &&
            (!base.value||(canning?r.pack===base.value:r.bases.includes(base.value))) &&
            (!term?.value||(r.days!=null && r.days<=Number(term.value))) &&
            [...selected].every(t=>tags.includes(t)) && match(row);
          row.item.hidden=!fits;
          if(!fits)continue;
          count++;
          for(const tag of tags)counts.set(tag,(counts.get(tag)||0)+1);
        }
        active.replaceChildren();
        const remove=(label,fn)=>{
          const b=button("chip active",label+" ×",()=>{fn();apply();toggle.focus({preventScroll:true});});
          b.setAttribute("aria-label","Убрать фильтр «"+label+"»");
          active.append(b);
        };
        for(const field of [group,base,term])if(field?.value)remove(field.selectedOptions[0].text,()=>{field.value="";});
        for(const tag of selected)remove("#"+labels.get(tag),()=>selected.delete(tag));
        for(const b of tagButtons) {
          const t=b.dataset.tag, on=selected.has(t);
          pressed(b,on);
          if(cloud.contains(b)){
            b.disabled=!on&&!counts.has(t);
            b.textContent="#"+labels.get(t)+" · "+(counts.get(t)||0);
          }
        }
        const num=active.childElementCount;
        toggle.textContent=num?"Фильтры · "+num:"Фильтры";
        done.textContent="Показать · "+count;
        found.textContent=count?"Найдено "+count+" из "+rows.length:"Совпадений нет";
        found.setAttribute("aria-label",found.textContent+(selected.size?". Выбраны теги "+[...selected].map(t=>labels.get(t)).join(", "):""));
        liveTags.textContent=selected.size?"Выбраны теги · "+[...selected].map(t=>labels.get(t)).join(", "):"";
        for(const fold of tagGroups){
          const n=fold.querySelectorAll('[aria-pressed=true]').length;
          fold.querySelector("summary").dataset.total=n?" · "+n:"";
        }
        empty.hidden=count!==0;
        if (diet) {
          const onlyVegetables=count>0 && counts.get(noAddedSugar)===count;
          // Предупреждение остаётся на виду и при свёрнутых подробностях.
          // Для отдельной подборки овощей оно доступно в том же раскрытии.
          if (onlyVegetables && !precautions.contains(caution)) precautions.append(caution);
          if (!onlyVegetables && precautions.contains(caution)) precautions.before(caution);
          diet.hidden=!onlyVegetables;
        }
        reset.hidden=!query.value&&!num;
        quick.hidden=!!query.value || !!num;
        wrapper.classList.toggle("jr-filtered",!!query.value || !!num);
      }
      setFilters=({group:g="",base:v="",tag="",query:q=""},keepOpen=false)=>{
        selected.clear();
        if(tag)selected.add(tag);
        group.value=g;
        base.value=v;
        if(term)term.value="";
        query.value=q;
        tagSearch.value="";
        showTags();
        setPanel(keepOpen);
        apply();
      };
      // При касании результата браузер снимает фокус с поиска до click.
      // Держим выдачу на месте, пока касание не завершилось или не стало прокруткой.
      let picking=false, endPick;
      function compactSearch(){
        if(picking)return;
        const h=window.visualViewport?.height || innerHeight;
        wrapper.classList.toggle("jr-typing",document.activeElement===query && h<=520);
      }
      function releasePick(){
        window.clearTimeout(endPick);
        picking=false;
        compactSearch();
      }
      results.addEventListener("pointerdown",e=>{
        if(wrapper.classList.contains("jr-typing") && e.target.closest(".jr-entry > summary")){
          window.clearTimeout(endPick);
          picking=true;
        }
      });
      window.addEventListener("pointerup",()=>{
        if(picking)endPick=window.setTimeout(releasePick,420);
      });
      window.addEventListener("pointercancel",()=>{if(picking)releasePick();});
      results.addEventListener("click",()=>{if(picking)releasePick();},true);
      query.addEventListener("blur",compactSearch);
      function alignResults(){
        compactSearch();
        if(document.activeElement!==query || !panel.hidden)return;
        const height=window.visualViewport?.height || innerHeight;
        if(height>650 && innerWidth>760)return;
        const rect=query.getBoundingClientRect();
        const header=document.querySelector(".app-header");
        const tabs=el("view-"+section).querySelector(".journal-tabs");
        const target=[header,tabs].reduce((top,part)=>{
          return top+(["sticky","fixed"].includes(getComputedStyle(part).position)?part.offsetHeight:0);
        },window.visualViewport?.offsetTop||0)+5;
        if(Math.abs(rect.top-target)>1)window.scrollBy({top:rect.top-target,behavior:"instant"});
      }
      const align=()=>{compactSearch();requestAnimationFrame(alignResults);};
      query.addEventListener("input",()=>{apply();align();});
      query.addEventListener("focus",()=>{if(!panel.hidden)setPanel(false);align();});
      window.addEventListener("resize",align);
      window.visualViewport?.addEventListener("resize",align);
      query.addEventListener("keydown",e=>{
        if(e.isComposing)return;
        if(e.key==="Escape"){
          e.preventDefault();
          if(query.value){query.value="";apply();align();}
          else {wrapper.classList.remove("jr-typing");focusAt(toggle);}
        }
        if(e.key==="Enter"){
          e.preventDefault();
          const first=results.querySelector(".jr-entry:not([hidden])");
          if(first){setPanel(false);JournalNav.item(section,first,true);}
          else {wrapper.classList.remove("jr-typing");focusAt(reset);}
        }
      });
      results.addEventListener("keydown",event=>{
        if(event.key!=="Escape" || event.isComposing)return;
        event.preventDefault();
        const entry=event.target.closest(".jr-entry");
        if(entry?.open)JournalNav.item(section,entry,false);
        query.focus();align();
      });
      fields.addEventListener("change",apply);
      panel.addEventListener("keydown",e=>{
        if(e.key==="Escape"){setPanel(false);toggle.focus();}
      });
      const close=button("btn btn-secondary jr-close","К началу подборки",()=>focusAt(summary));
      wrapper.append(controls,panel,active,quick,info,empty);
      if(diet)wrapper.append(diet);
      const intro=node("div","jr-more-info");
      if(canning){
        intro.append(caution,precautions);
      }else intro.append(help);
      wrapper.append(intro,results,close);

      apply();
    }
  }


  mount("tinctures", JOURNAL_RECIPES.tinctures, "Рецепты настоек", "Поиск или #тег");
  mount("canning", JOURNAL_RECIPES.canning, "Рецепты для автоклава", "Поиск или #тег");

  function open(section,filter={}) {
    libraries.get(section)?.show(filter);
  }

  function matches(raw) {
    const status=document.getElementById("recipeSearchStatus");
    if (!status) return false;
    let box=document.getElementById("journalMatches");
    if (!box) {
      box=node("span");
      box.id="journalMatches";
      status.after(box);
    }
    box.replaceChildren();
    if(normalize(raw).replace(/^#/,"").length>=2) {
      const match=matcher(raw);
      for(const [section,{rows}] of libraries) {
        const n=rows.filter(match).length;
        if(!n)continue;
        const name=section==="tinctures"?"Настойки":"Автоклав";
        const jump=button("jr-jump",name+" · "+n,()=>open(section,{query:raw}));
        jump.setAttribute("aria-label",name+", "+recipeWord(n));
        box.append(jump);
      }
      const tn = loadSection("tinctures");
      const can = loadSection("canning");
      for (const [type,label,records] of [
        ["family","Рецепты семьи",tn.recipes],["bottle","Бутылки",tn.bottles],["batch","Партии",can.batches]
      ]) {
        const matches=records.filter(r=>journalIncludes(r,raw,type));
        if(!matches.length) continue;
        const jump = button("jr-jump",label+" · "+matches.length,()=>{
          if(type==="family"){
            tnOnlyMine=false;
            tnRecipeQuery=raw;
            tnRecipeBase=tnRecipeTag="";
            openTinctureId=matches.length===1 ? matches[0].id : null;
            setView("tinctures");
            JournalNav.select("tinctures","family",{reset:true});
          } else if(type==="bottle"){
            tnQuery=raw;tnStage="all";
            setView("tinctures");
            JournalNav.select("tinctures","journal",{reset:true});
          } else {
            setView("canning");
            canningSearch=raw;canningFilter="all";canningLimit=5;
            el("canningSearch").value=raw;
            renderBatchJournal();
            JournalNav.select("canning","journal",{reset:true});
          }
        });
        jump.dataset.group=type;
        box.append(jump);
      }
    }
    box.hidden=!box.childElementCount;
    return !box.hidden;
  }

  document.addEventListener("DOMContentLoaded",()=>{
    const params=new URL(location.href).searchParams;
    const vegetables=params.get("canning");
    if (vegetables==="low-carb" || vegetables==="vegetables") {
      open("canning",{tag:vegetables==="low-carb"?lowCarb:noAddedSugar});
      return;
    }
    if(JournalNav.openCanningPanel(vegetables))return;
    const v=params.get("drinks");
    const routes={selection:{tag:scalable},archive:{tag:"архив"},imperial:{group:historical},all:{},distillates:{group:onDistillate}};
    if(v && Object.hasOwn(routes,v))open("tinctures",routes[v]);
    else if(history.state?.journal)JournalNav.pop();
  });
  return {matches,open};
})();
