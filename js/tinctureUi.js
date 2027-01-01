// Раздел «Настойки»: журнал бутылок, рецепты настоек и калькуляторы.
// Данные — loadSection("tinctures") = { recipes, bottles }; расчёты —
// tinctureCalc.js. Раздел отрисовывается целиком при каждом показе.

const TINCTURE_UNITS = ["г", "мл", "шт", "ст.л.", "ч.л.", "по вкусу"];
const STAGE_LABELS = {
  undated:"Срок не задан", invalid: "Проверьте даты", planned:"Запланирована", infusing:"Настаивается",
  "strain-due": "Пора процедить", resting:"Отдыхает", ready:"Отдых завершён", finished:"Выпита"
};
let tnQuery="", tnStage="all";
const tnDecimal = (n,decimals=2) => Number.isFinite(n)
  ? n.toLocaleString("ru-RU", n>0 && n<10**(-decimals) ? {maximumSignificantDigits:2} : {maximumFractionDigits:decimals}) : "—";
const tnEdit = n => Number.isFinite(n) && n>0
  ? n.toLocaleString("ru-RU",{useGrouping:false,maximumSignificantDigits:21}) : "";
const tnFindText = v => String(v??"").toLocaleLowerCase("ru").replace(/ё/g,"е").trim();
const tnNextTime = previous => new Date(Math.max(Date.now(), (Date.parse(previous)||0)+1)).toISOString();

// Сохраняем изменения только поверх читаемого журнала. loadSection() возвращает
// пустой объект и при ошибке чтения, поэтому перед изменением проверяем исходник.
function tnData() {
  try {
    if(bookReadIssues(["tinctures"]).length)return null;
    const raw=localStorage.getItem(STORAGE_KEYS.tinctures);
    if(raw==null) return {recipes:[],bottles:[]};
    const stored=JSON.parse(raw);
    if (!bookObject(stored)) return null;
    const data={recipes:[],bottles:[],...stored};
    if (!bookRows(data.bottles,b=>typeof b.startDate==="string") ||
        !bookRows(data.recipes,r=>r.ingredients==null || bookList(r.ingredients,bookObject))) return null;
    return data;
  } catch {return null;}
}

function tnChanged(message="Записи уже изменились. Откройте раздел заново и проверьте данные.") {
  alert(message);
}

function tnFocus(node) {
  if(!node) return;
  node.focus({preventScroll:true});
  node.scrollIntoView({block:"start"});
}

function tnLayoutAfterSave(action,id) {
  if(action==="edit-bottle") tnStage="all";
  if(action==="toggle-recipe") {
    tnRecipeQuery=tnRecipeBase=tnRecipeTag="";
    tnOnlyMine=false;
  }
  tnQuery="";
  renderTincturesView();
  if (typeof JournalNav !== "undefined") JournalNav.select("tinctures", action==="edit-bottle" ? "journal" : "family", {push:false,reset:true});
  const button=[...el("tincturesPage").querySelectorAll("[data-act]")].find(b=>b.dataset.act===action && b.dataset.id===id);
  if(button) tnFocus(button.closest("li").querySelector(".bottle-title")||button);
  announce("Запись сохранена.");
}

function tnIngredientsHtml(r) {
  if (r.error) return '<p role="alert">'+esc(r.error)+'</p>';
  const items = r.ingredients.map(i=>'<li>'+esc(i.name)+(i.stage?' ('+esc(i.stage)+')':'')+' — <strong>'+
    (i.unit==="по вкусу" ? "по вкусу" : i.amount>0 ? esc(formatAmount(i.amount))+" "+esc(i.unit) : "количество не указано")+
    '</strong>'+(i.start>0?' · сначала до '+tnDecimal(i.start)+' '+esc(i.unit):'')+'</li>');
  if(r.sugar)items.push('<li>Сахар'+(r.sugarStage==="Для сиропа"?' (для сиропа)':'')+' — <strong>'+tnDecimal(r.sugar)+' г</strong></li>');
  return items.length ? '<ul class="tn-ings">'+items.join("")+'</ul>' : "";
}

function tnApplyFilter() {
  const box=el("tnBottleList");
  if(!box)return;
  const records = new Map((tnData()?.bottles || []).map(b => [b.id,b]));
  let count=0;
  for(const item of box.children) {
    item.hidden=(tnStage!=="all" && item.dataset.stage!==tnStage) ||
      !journalIncludes(records.get(item.querySelector('[data-act="edit-bottle"]').dataset.id), tnQuery, "bottle");
    if(!item.hidden)count++;
  }
  el("tnEmpty").hidden=count>0;
  el("tnCount").textContent=count===box.children.length ? "" : "Показано "+count+" из "+box.children.length;
}

function tnJump(target) {
  const section=el(target);
  if(section)tnFocus(section.querySelector("h3"));
}

let openTinctureId = null;
let tnOnlyMine = false;
let tnRecipeQuery="", tnRecipeBase="", tnRecipeTag="";

// Индекс относится только к видимым семейным рецептам. Не меняем ни их
// состав, ни снимки бутылок. При вводе сохраняем фокус и открытые карточки.
function tnSetupRecipeSearch(recipes) {
  const field=el("tnRecipeQuery"), select=el("tnRecipeBase");
  if(!field) {
    tnRecipeQuery=tnRecipeBase=tnRecipeTag="";
    return;
  }
  const bases=new Map(), tags=new Map();
  const items=el("tnRecipeList").children;
  const rows=recipes.map((r,index)=>{
    const base=tnFindText(r.base);
    if(base && !bases.has(base))bases.set(base,String(r.base).trim());
    const names=(r.ingredients||[]).map(i=>String(i.name??"").trim()).filter(Boolean);
    if(r.sugar>0)names.push("Сахар");
    const keys=new Set();
    for(const name of names) {
      const key=tnFindText(name);
      if(keys.has(key))continue;
      keys.add(key);
      if(!tags.has(key))tags.set(key,{name,count:0});
      tags.get(key).count++;
    }
    const text=journalText(r,"family");
    return {item:items[index],base,keys,text};
  });
  for(const [key,name] of [...bases].sort(([a],[b])=>a.localeCompare(b,"ru")))
    select.add(new Option(name,key));
  if(!bases.has(tnRecipeBase))tnRecipeBase="";
  if(!tags.has(tnRecipeTag))tnRecipeTag="";
  field.value=tnRecipeQuery;
  select.value=tnRecipeBase;
  const filters=el("tnFilters");
  // В быстром доступе частые ингредиенты. Поле поиска охватывает весь состав.
  const popular=[...tags].sort(([a,x],[b,y])=>y.count-x.count||a.localeCompare(b,"ru"));
  const chips=popular.filter(([key],i)=>i<6 || key===tnRecipeTag).map(([key,{name}])=>{
    const button=document.createElement("button");
    button.type="button";
    button.className="chip";
    button.dataset.tnTag=key;
    button.textContent=name;
    button.onclick=()=>{tnRecipeTag=key===tnRecipeTag?"":key;apply();};
    filters.append(button);
    return button;
  });
  function apply() {
    const words=tnFindText(tnRecipeQuery).split(/\s+/).filter(Boolean);
    let count=0;
    for(const row of rows) {
      row.item.hidden=Boolean((tnRecipeBase && row.base!==tnRecipeBase) ||
        (tnRecipeTag && !row.keys.has(tnRecipeTag)) || !words.every(word=>word.startsWith("#")
          ? [...row.keys].some(tag=>tag.includes(word.slice(1))) : row.text.includes(word)));
      if(!row.item.hidden)count++;
    }
    for(const button of chips) {
      const active=button.dataset.tnTag===tnRecipeTag;
      button.setAttribute("aria-pressed",String(active));
      button.classList.toggle("active",active);
    }
    el("tnRecipeCount").textContent=count ? "Найдено "+count+" из "+rows.length : "По этим условиям рецептов нет.";
    el("tnRecipeReset").classList.toggle("hidden",!tnRecipeQuery && !tnRecipeBase && !tnRecipeTag);
  }
  field.oninput=()=>{tnRecipeQuery=field.value;apply();};
  select.onchange=()=>{tnRecipeBase=select.value;apply();};
  el("tnRecipeReset").onclick=()=>{
    field.value=select.value=tnRecipeQuery=tnRecipeBase=tnRecipeTag="";
    apply();
    field.focus();
  };
  apply();
}

// Значения калькуляторов живут, пока открыта страница: раздел перерисовывается
// целиком, и без этого ввод сбрасывался бы после каждого действия.
const tnCalcValues = {
  diluteCalc: { volume: "1000", from: "96", to: "40" },
  mixCalc: { spiritVolume: "500", spiritAbv: "40", syrupSugar: "0", syrupWater: "0", juice: "0", berries: "0", berryJuicePercent: "50" }
};

function todayIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function ruDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Общая проверка полей журналов. Сброс после reportValidity позволяет
// исправить значение или заново открыть форму без прошлой ошибки.
function clearJournalErrors(form, field) {
  for (const input of field ? [field] : form.querySelectorAll('[aria-invalid="true"]')) {
    if(!input?.journalErrorId)continue;
    el(input.journalErrorId)?.remove();
    const ids=(input.getAttribute("aria-describedby")||"").split(" ").filter(id=>id&&id!==input.journalErrorId);
    if(ids.length)input.setAttribute("aria-describedby",ids.join(" "));
    else input.removeAttribute("aria-describedby");
    input.removeAttribute("aria-invalid");
    delete input.journalErrorId;
  }
}
function showJournalError(field,message) {
  clearJournalErrors(field.form,field);
  const note=document.createElement("span");
  note.className="journal-field-error";
  note.id=field.journalErrorId=newId("field-error");
  note.setAttribute("role","alert");
  note.textContent=message;
  field.setAttribute("aria-invalid","true");
  field.setAttribute("aria-describedby",[(field.getAttribute("aria-describedby")||""),note.id].filter(Boolean).join(" "));
  field.after(note);
  requestAnimationFrame(()=>{if(field.isConnected && typeof revealEditingField==="function")revealEditingField(field);});
}
function journalError(field, message) {
  showJournalError(field,message);
  field.setCustomValidity(message);
  field.reportValidity();
  field.setCustomValidity("");
  return false;
}

function checkJournalNumber(field, { positive = false, integer = false, max = Infinity } = {}) {
  if (!field.required && !field.value.trim()) return true;
  const n = parseAmount(field.value);
  if (!Number.isFinite(n) || (integer && !Number.isSafeInteger(n)) || (positive ? n <= 0 : n < 0)) {
    return journalError(field, `Введите ${integer ? "целое " : ""}число ${positive ? "больше нуля" : "не меньше нуля"}.`);
  }
  if (n > max) return journalError(field,field.id==="blLeft"?`Остаток от 0 до ${max} банок.`:`Введите число не больше ${max}.`);
  return true;
}

function initTincturesUi() {
  document.body.insertAdjacentHTML("beforeend", `
<div id="tinctureModal" class="modal hidden">
  <div class="modal-content">
    <h2 id="tinctureModalTitle">Рецепт настойки</h2>
    <form id="tinctureForm">
      <label>Название <input type="text" id="tnTitle" required placeholder="например, Хреновуха"></label>
      <div class="form-row">
        <label>Основа <input type="text" id="tnBase" list="tinctureBases" placeholder="водка, спирт, самогон"></label>
        <label>Крепость основы, % <input type="text" id="tnBaseAbv" inputmode="decimal" placeholder="40"></label>
        <label>Объём основы, мл <input type="text" id="tnBaseVolume" inputmode="decimal" placeholder="500"></label>
      </div>
      <fieldset class="form-block">
        <legend>Что закладываем</legend>
        <table class="form-table"><tbody id="tnIngredients"></tbody></table>
        <button type="button" id="tnAddIngredient" class="btn btn-secondary btn-small">+ Ингредиент</button>
      </fieldset>
      <div class="form-row">
        <label>Сахар для сиропа, г <input type="text" id="tnSugar" inputmode="decimal" placeholder="0"></label>
        <label>Настаивать <input type="text" id="tnInfuse" inputmode="numeric" placeholder="Без срока"></label>
        <label>Единица времени <select id="tnTermUnit"><option value="days">Дни</option><option value="hours">Часы</option><option value="minutes">Минуты</option></select></label>
        <label>Отдых после процеживания, дней <input type="text" id="tnRest" inputmode="numeric" placeholder="7"></label>
      </div>
      <label>Как готовить <textarea id="tnSteps" rows="4" placeholder="По шагам: что нарезать, где настаивать, как процедить"></textarea></label>
      <label>Заметки <textarea id="tnNotes" rows="2" placeholder="Вкус, что поменять в следующий раз"></textarea></label>
      <label>Видео <input type="text" id="tnVideo" autocomplete="off" placeholder="Ссылка на YouTube, Rutube, VK Видео или .mp4"></label>
      <div class="modal-actions">
        <span class="spacer"></span>
        <button type="button" class="btn btn-secondary" data-close>Отмена</button>
        <button type="submit" class="btn btn-primary">Сохранить</button>
      </div>
    </form>
  </div>
</div>
<div id="bottleModal" class="modal hidden">
  <div class="modal-content modal-narrow">
    <h2 id="bottleModalTitle">Заложить бутылку</h2>
    <form id="bottleForm">
      <label>Что за настойка <input type="text" id="btTitle" required></label>
      <div class="form-row">
        <label>Дата закладки <input type="date" id="btStart" required></label>
        <label><span id="btVolumeLabel">Основа, мл</span> <input type="text" id="btVolume" inputmode="decimal"></label>
        <label><span id="btAbvLabel">Крепость основы, %</span> <input type="text" id="btAbv" inputmode="decimal"></label>
      </div>
      <p class="hint" id="btDurationNote" hidden></p>
      <div id="btMix" hidden></div>
      <div id="btBasis" aria-live="polite" hidden></div>
      <div id="btOutput" hidden>
        <label>После процеживания, мл <input type="text" id="btFinalVolume" inputmode="decimal" placeholder="Если измеряли"></label>
      </div>
      <div class="form-row">
        <label>Настаивать <input type="text" id="btInfuse" inputmode="numeric" placeholder="Без срока"></label>
        <label>Единица времени <select id="btTermUnit"><option value="days">Дни</option><option value="hours">Часы</option><option value="minutes">Минуты</option><option value="date">До даты и времени</option></select></label>
        <label hidden>Когда процедить <input type="datetime-local" id="btStrainAt"></label>
        <label>Начало отсчёта <input type="time" id="btStartTime"></label>
        <label>Отдых, дней <input type="text" id="btRest" inputmode="numeric"></label>
      </div>
      <fieldset class="form-block" id="btMarks" hidden>
        <legend>Отметки и фактические даты</legend>
        <p class="hint">Снимите ошибочную отметку или исправьте дату. Затем нажмите «Сохранить».</p>
        <label style="display:flex;align-items:center;gap:.6rem;min-height:44px">
          <input type="checkbox" id="btStrained" style="width:1.25rem;height:1.25rem;margin:0"> Процежена
        </label>
        <label>Дата процеживания <input type="date" id="btStrainedOn"></label>
        <label>Время процеживания <input type="time" id="btStrainedTime"></label>
        <label style="display:flex;align-items:center;gap:.6rem;min-height:44px">
          <input type="checkbox" id="btFinished" style="width:1.25rem;height:1.25rem;margin:0"> Выпита
        </label>
        <label>Когда выпита <input type="date" id="btFinishedOn"></label>
        <label>Время завершения <input type="time" id="btFinishedTime"></label>
        <details id="btHistory">
          <summary>Прежние отметки</summary>
          <ul></ul>
        </details>
      </fieldset>
      <p class="hint" id="btDates" role="status"></p>
      <label>Заметки <textarea id="btNotes" rows="2"></textarea></label>
      <div class="modal-actions">
        <span class="spacer"></span>
        <button type="button" class="btn btn-secondary" data-close>Отмена</button>
        <button type="submit" class="btn btn-primary" id="bottleSubmit">Заложить</button>
      </div>
    </form>
  </div>
</div>
<datalist id="tinctureBases"><option value="Водка"><option value="Спирт"><option value="Самогон"><option value="Коньяк"><option value="Ром"></datalist>`);

  ["tinctureModal", "bottleModal"].forEach(id => {
    const modal = el(id);
    modal.addEventListener("click", e => {
      if (e.target.hasAttribute("data-close")) closeModal(modal);
    });
  });
  el("tnAddIngredient").addEventListener("click", () => addTinctureIngredientRow().focus());
  el("tinctureForm").addEventListener("submit", saveTinctureRecipe);
  el("bottleForm").addEventListener("submit", saveBottle);
  ["btStart","btStartTime","btStrainAt","btTermUnit","btInfuse","btRest","btStrainedOn","btStrainedTime","btFinishedOn","btFinishedTime"].forEach(id =>
    el(id).addEventListener("input", updateBottleDates));
  for (const id of ["btStrained", "btFinished"]) {
    el(id).addEventListener("change", () => {
      if (el(id).checked && !el(id + "On").value) {
        el(id + "On").value = todayIso();
        el(id + "Time").value = tnClock();
      }
      updateBottleDates();
    });
  }

  // Кнопки внутри раздела — делегированием: раздел перерисовывается целиком.
  el("tincturesPage").addEventListener("click", onTincturePageClick);
  el("tincturesPage").addEventListener("input", onTincturePageInput);
  el("tincturesPage").addEventListener("change",e=>{
    if(e.target.id==="tnStage"){tnStage=e.target.value;tnApplyFilter();}
  });
  el("btVolume").addEventListener("input",updateBottleBasis);
  el("btAbv").addEventListener("input",updateBottleBasis);
  // Перепроверяем дату, когда телефон возвращается из режима блокировки.
  const refreshDay=()=>{
    const view=el("view-tinctures");
    if (!view.classList.contains("hidden") && view.dataset.panel==="journal" && !view.contains(document.activeElement) &&
        el("tincturesPage").dataset.date!==todayIso()+"T"+tnClock()){
      renderTincturesView();
      if(!el("bottleModal").classList.contains("hidden"))updateBottleDates();
    }
  };
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshDay()});
  window.addEventListener("focus",refreshDay);
  setInterval(refreshDay,30000);
}

// --- Отрисовка раздела ---

function renderTincturesView() {
  const data = tnData();
  if (!data) {
    el("tincturesPage").innerHTML='<p class="notice notice-warn" role="alert">Не удалось прочитать журнал настоек. Данные не перезаписаны. Проверьте копию книги перед восстановлением.</p>';
    if(typeof JournalNav!=="undefined")JournalNav.draw("tinctures");
    return;
  }
  const today=todayIso();
  el("tincturesPage").dataset.date=today+"T"+tnClock();
  const order=["strain-due","invalid","undated","resting","infusing","planned","ready","finished"];
  const bottles=data.bottles.map(b=>({b,stage:bottleStage(b,today)}));
  const next=({b,stage})=>stage==="resting"?bottleReadyDate(b):stage==="planned"?b.startDate:
    stage==="infusing" || stage==="strain-due" ? bottleEvents(b).strain : "";
  bottles.sort((a,b)=>order.indexOf(a.stage)-order.indexOf(b.stage) ||
    next(a).localeCompare(next(b)) || b.b.startDate.localeCompare(a.b.startDate));
  const count=stage=>bottles.filter(x=>x.stage===stage).length;
  if(!count(tnStage))tnStage="all";
  if(!bottles.length)tnQuery="";
  if (!currentMember()) tnOnlyMine = false;
  const mine = currentMemberId();
  const shownRecipes = tnOnlyMine ? data.recipes.filter(r => r.createdBy === mine) : data.recipes;
  const catalogCount=typeof JournalCatalog!=="undefined" && typeof JOURNAL_RECIPES!=="undefined"
    ? JOURNAL_RECIPES.tinctures.length : 0;
  const titles={...STAGE_LABELS,planned:"По плану",infusing:"Настаиваются",resting:"Отдыхают",finished:"Выпиты"};
  el("tincturesPage").innerHTML = `
    <div class="page-head">

      <div class="detail-actions">
        <button type="button" class="btn btn-primary" data-act="new-bottle">Заложить бутылку</button>
        <button type="button" class="btn btn-secondary" data-act="new-recipe">Новый рецепт</button>
      </div>
    </div>
    <div class="tn-nav" aria-label="Семейные рецепты настоек">
      <button type="button" data-act="tn-recipes">Рецепты семьи${data.recipes.length?" ("+data.recipes.length+")":""}</button>
    </div>
    <section class="tn-section" id="tnJournal">
      <h3 tabindex="-1">Журнал бутылок</h3>
      <div id="tnUndo" role="status" hidden></div>
      ${bottles.length ? `
        <div class="tn-search">
          <input id="tnQuery" type="search" value="${esc(tnQuery)}" aria-label="Поиск по журналу бутылок" placeholder="Название или заметка">
          <select id="tnStage" aria-label="Состояние бутылки">
            <option value="all">Все записи (${bottles.length})</option>
            ${order.filter(count).map(stage=>`<option value="${stage}" ${stage===tnStage?"selected":""}>${titles[stage]} (${count(stage)})</option>`).join("")}
          </select>
        </div>
        <span class="hint" id="tnCount" role="status"></span>
        <ul class="bottle-list" id="tnBottleList">${bottles.map(({b})=>bottleItem(b,today)).join("")}</ul>
        <p id="tnEmpty" hidden>Ничего не найдено. <button type="button" class="btn btn-secondary" data-act="clear-search">Сбросить поиск</button></p>`
       : `<p class="hint">Для первой записи укажите название, дату закладки и срок настаивания. Если рецепт уже есть, откройте его и нажмите «Заложить по рецепту».</p>`}
    </section>
    <section class="tn-section" id="tnRecipes">
      <h3 tabindex="-1">Рецепты семьи</h3>
      ${catalogCount ? `<div class="chip-row section-filters"><button type="button" id="tnOpenCatalog" class="btn btn-secondary">Готовые рецепты · ${catalogCount}</button></div>` : ""}
      ${shownRecipes.length ? `<div class="tn-search">
        <input id="tnRecipeQuery" type="search" autocomplete="off" aria-label="Поиск по рецептам семьи" aria-controls="tnRecipeList" placeholder="Название или ингредиент">
        <select id="tnRecipeBase" aria-label="Основа настойки" aria-controls="tnRecipeList"><option value="">Все основы</option></select>
      </div>` : ""}
      <div class="chip-row section-filters" id="tnFilters"></div>
      ${shownRecipes.length ? `<div class="chip-row section-filters">
          <span class="hint" id="tnRecipeCount" role="status"></span>
          <button type="button" class="btn btn-secondary btn-small" id="tnRecipeReset">Сбросить поиск</button>
        </div><ul id="tnRecipeList" class="tn-recipes">${shownRecipes.map(tinctureRecipeItem).join("")}</ul>`
        : `<p class="hint">${tnOnlyMine ? "Ваших рецептов пока нет. Отключите «Мои», чтобы увидеть рецепты семьи." : "Семейных рецептов пока нет. Нажмите «Новый рецепт», чтобы сохранить свой состав и пересчитывать его под объём бутылки."}</p>`}
    </section>
    <section class="tn-section" id="tnCalcs">
      <h3 tabindex="-1">Калькуляторы</h3>

      <div class="calc-grid">
        <form class="calc-card" id="diluteCalc" onsubmit="return false">
          <h4>Разведение спирта водой</h4>
          <div class="calc-fields">
            <label>Основа, мл <input type="text" inputmode="decimal" name="volume" value="${esc(tnCalcValues.diluteCalc.volume)}"></label>
            <label>Крепость основы, % <input type="text" inputmode="decimal" name="from" value="${esc(tnCalcValues.diluteCalc.from)}"></label>
            <label>Желаемая крепость, % <input type="text" inputmode="decimal" name="to" value="${esc(tnCalcValues.diluteCalc.to)}"></label>
          </div>
          <p class="calc-result" id="diluteResult" aria-live="polite"></p>
          <button type="button" class="btn btn-secondary" id="tnToMix" data-act="to-mix">Перенести основу в расчёт с добавками</button>
          <p class="hint">Расчёт для смеси этанола и воды при 20 °C с учётом изменения объёма. <a target="_blank" rel="noopener noreferrer" href="https://www.oiml.org/en/files/pdf_r/r022-e75.pdf#page=5">Методика OIML R 22</a>.</p>
        </form>
        <form class="calc-card" id="mixCalc" onsubmit="return false">
          <h4 tabindex="-1">Крепость после сиропа, сока и ягод</h4>
          <div class="calc-fields">
            <label>Основа, мл <input type="text" inputmode="decimal" name="spiritVolume" value="${esc(tnCalcValues.mixCalc.spiritVolume)}"></label>
            <label>Крепость основы, % <input type="text" inputmode="decimal" name="spiritAbv" value="${esc(tnCalcValues.mixCalc.spiritAbv)}"></label>
            <label>Сахар в сиропе, г <input type="text" inputmode="decimal" name="syrupSugar" value="${esc(tnCalcValues.mixCalc.syrupSugar)}"></label>
            <label>Вода в сиропе, мл <input type="text" inputmode="decimal" name="syrupWater" value="${esc(tnCalcValues.mixCalc.syrupWater)}"></label>
            <label>Сок или вода, мл <input type="text" inputmode="decimal" name="juice" value="${esc(tnCalcValues.mixCalc.juice)}"></label>
            <label>Ягоды, г <input type="text" inputmode="decimal" name="berries" value="${esc(tnCalcValues.mixCalc.berries)}"></label>
            <label>Ягоды отдадут сока, % <input type="text" inputmode="decimal" name="berryJuicePercent" value="${esc(tnCalcValues.mixCalc.berryJuicePercent)}"></label>
          </div>
          <p class="calc-result" id="mixResult" aria-live="polite"></p>
          <button type="button" class="btn btn-secondary" id="tnMixBottle" data-act="mix-bottle">Записать расчёт в журнал</button>
          <p class="hint">Учитываем только добавленный сахар. Сок считаем водой. Доля сока условная, потери при процеживании неизвестны. В сладкой настойке обычный спиртомер не показывает точную крепость. <a href="https://www.oiv.int/fr/node/3497" target="_blank" rel="noopener noreferrer">Методика OIV</a>.</p>
        </form>
      </div>
    </section>`;

  if(catalogCount)el("tnOpenCatalog").onclick=()=>JournalCatalog.open("tinctures");
  if(data.recipes.length)el("tnFilters").appendChild(mineChip(tnOnlyMine, value => {
    tnOnlyMine = value;
    renderTincturesView();
  }));
  tnUndoNotice();
  tnSetupRecipeSearch(shownRecipes);
  tnApplyFilter();
  updateDiluteCalc();
  updateMixCalc();
  mountVideos(el("tincturesPage"), id => data.recipes.find(r => r.id === id));
  if (typeof JournalNav !== "undefined") JournalNav.draw("tinctures");
}

// Подставляет плееры в заготовки data-video-for после отрисовки раздела.
function mountVideos(root, findItem) {
  root.querySelectorAll("[data-video-for]").forEach(slot => {
    const item = findItem(slot.dataset.videoFor);
    const block = item && buildVideoBlock(item.video, item.title || item.product);
    if (block) slot.appendChild(block);
    else slot.remove();
  });
}

function bottleItem(b, today) {
  const stage = bottleStage(b,today);
  const events=bottleEvents(b);
  const strain=events.strain.slice(0,10);
  const due=stage==="strain-due";
  const until=date=>Math.round((Date.parse(date)-Date.parse(today))/86400000);
  const days=date=>{
    const n=until(date);
    return n===0?"сегодня":n===1?"завтра":n>1?"через "+n+" дн.":"план был "+ruDate(date);
  };
  const ready=events.ready.slice(0,10);
  const moment=tnDisplayTime;
  const next=stage==="invalid"?"Проверьте даты в записи.":
    stage==="undated"?"Укажите срок, когда он станет известен.":
    stage==="planned"?"Закладка "+moment(events.start):
    due?"Процедить "+(strain===today?"сегодня"+(events.strain.length>10?" в "+events.strain.slice(11):""):"по плану "+moment(events.strain)+" · задержка "+(-until(strain))+" дн."):
    stage==="infusing"?"Процедить "+moment(events.strain)+" · "+days(strain):
    stage==="resting"?"Конец отдыха "+moment(events.ready)+" · "+days(ready):
    stage==="ready"?"Конец отдыха по графику "+moment(events.ready):"";
  const facts = [
    b.volume ? (b.volumeKind==="base"?"Основа ":"")+tnDecimal(b.volume)+" мл" : "",
    b.abv ? tnDecimal(b.abv)+" % об." : "",
    b.finalVolume ? "после процеживания "+tnDecimal(b.finalVolume)+" мл" : "",
    stage==="planned" ? "" : "закладка "+moment(events.start),
    b.strained ? addDays(b.strainedOn,0)?"процежена "+moment(events.actual):"дата процеживания неизвестна, расчёт по плану" : "",
    b.finished && addDays(b.finishedOn, 0) ? "выпита "+ruDate(b.finishedOn) : "",
    (stage==="infusing" || due) && b.restDays>0 ? "отдых после процеживания "+b.restDays+" дн." : ""
  ].filter(Boolean).join(" · ");
  const id=esc(b.id);
  const button=(act,title,priority=false)=>`<button type="button" class="btn ${priority?"btn-primary":"btn-secondary"}" data-act="${act}" data-id="${id}">${title}</button>`;
  const basis=bookObject(b.tinctureBasis)?scaleTincture(b.tinctureBasis,b.volume):null;
  const canMark=stage!=="finished" && stage!=="planned" && stage!=="invalid";
  return `<li class="bottle bottle-${stage}" data-stage="${stage}">
    <div class="bottle-main">
      <span class="bottle-title" tabindex="-1">${esc(b.title)}</span>
      <span class="stage stage-${stage}">${STAGE_LABELS[stage]}</span>
      ${next?`<div class="tn-next">${esc(next)}</div>`:""}
      <div class="bottle-facts">${esc(facts)}</div>
      ${b.notes ? `<div class="bottle-notes">${esc(b.notes)}</div>` : ""}
      ${basis?`<details class="tn-basis"><summary>Состав при закладке</summary>
        ${basis.base?`<p>Основа — ${esc(basis.base)}</p>`:""}${tnIngredientsHtml(basis)}
        ${tnStepAmounts(basis)}${tnSourceLine(b.recipeSource)}</details>`:""}
      ${b.mixEstimate ? `<p class="tn-mixture">${esc(mixDescription(b.mixEstimate))}</p>` : ""}
    </div>
    <div class="bottle-actions">
      ${due||stage==="infusing"||stage==="undated"&&!b.strained?button("strained","Отметить процеживание",due):""}
      ${canMark?button("finished","Выпита"):""}
      ${button("edit-bottle","Изменить")}
      <button type="button" class="tn-delete" data-act="del-bottle" data-id="${id}" aria-label="Удалить запись о настойке «${esc(b.title)}»">Удалить</button>
    </div>
  </li>`;
}


function tinctureRecipeItem(r) {
  const open = openTinctureId === r.id;
  const base = [r.base, r.baseAbv ? `${tnDecimal(r.baseAbv)} % об.` : "", r.baseVolume ? `${tnDecimal(r.baseVolume)} мл` : ""].filter(Boolean).join(", ");
  const terms = [r.infuseMinutes!=null ? (r.infuseUnit==="hours" ? r.infuseMinutes/60+" ч" : r.infuseMinutes+" мин") :
    r.infuseDays!=null ? `настаивать ${r.infuseDays} дн.` : "срок не задан", r.restDays ? `отдых ${r.restDays} дн.` : ""].filter(Boolean).join(", ");
  const details = open ? `
    <div class="tn-details">
      ${tnIngredientsHtml(tinctureBasis(r))}
      ${r.steps ? `<p class="tn-steps">${esc(r.steps)}</p>` : ""}
      ${r.notes ? `<p class="hint">${esc(r.notes)}</p>` : ""}
      ${r.video ? `<div class="tn-video" data-video-for="${esc(r.id)}"></div>` : ""}
      <div class="chip-row">
        <button type="button" class="btn btn-primary btn-small" data-act="bottle-from" data-id="${esc(r.id)}">Заложить по рецепту</button>
        <button type="button" class="btn btn-secondary btn-small" data-act="edit-recipe" data-id="${esc(r.id)}">Изменить</button>
        <button type="button" class="btn btn-danger btn-small" data-act="del-recipe" data-id="${esc(r.id)}">Удалить</button>
      </div>
    </div>` : "";
  return `<li class="tn-recipe${open ? " open" : ""}">
    <button type="button" class="tn-recipe-head" data-act="toggle-recipe" data-id="${esc(r.id)}" aria-expanded="${open}">
      <span class="tn-recipe-title">${esc(r.title)}</span>
      <span class="tn-recipe-meta">${esc([base, terms, authorName(r.createdBy) ? "добавил(а): " + authorName(r.createdBy) : ""].filter(Boolean).join(" · "))}</span>
    </button>
    ${details}
  </li>`;
}

// --- Калькуляторы ---

function formValues(form) {
  return Object.fromEntries([...form.querySelectorAll("input")].map(i => [i.name, i.value.trim() ? parseAmount(i.value) : 0]));
}

function updateDiluteCalc() {
  const form=el("diluteCalc");
  if(!form)return;
  const v=formValues(form);
  const r=diluteSpirit(v.volume,v.from,v.to);
  el("tnToMix").disabled=!!r.error;
  el("diluteResult").innerHTML=r.error ? esc(r.error) :
    `На ${tnDecimal(v.volume)} мл основы понадобится <strong>≈ ${tnDecimal(r.water,1)} мл воды</strong> (${tnDecimal(r.water*WATER_DENSITY,1)} г). Итог — ${tnDecimal(r.finalVolume,1)} мл, ${tnDecimal(v.to)} % об.`;
}

function tnMixResult() {
  const form=el("mixCalc"), v=formValues(form);
  if(v.berries>0 && !form.elements.berryJuicePercent.value.trim())return {error:"Укажите долю сока из ягод. Если сок не учитываете, введите 0."};
  return mixTincture(v);
}

function updateMixCalc() {
  if(!el("mixCalc"))return;
  const r=tnMixResult();
  el("tnMixBottle").disabled=!!r.error;
  el("mixResult").innerHTML = r.error ? esc(r.error) :
    `Расчётная крепость <strong>≈ ${tnDecimal(r.abv,1)} % об.</strong>, объём ≈ ${tnDecimal(r.volume,1)} мл`+
    (r.sugarPerLiter>0 ? `, добавленный сахар ≈ ${tnDecimal(r.sugarPerLiter,1)} г/л` : "") + ".";
}

function tnTransferMix() {
  const v=formValues(el("diluteCalc")), r=diluteSpirit(v.volume,v.from,v.to);
  if(r.error)return;
  const form=el("mixCalc");
  const additions=["syrupSugar","syrupWater","juice","berries"];
  function transfer(keep) {
    if(!keep)for(const key of additions)tnCalcValues.mixCalc[key]=form.elements[key].value="0";
    if(!keep)tnCalcValues.mixCalc.berryJuicePercent=form.elements.berryJuicePercent.value="50";
    for(const [key,n] of [["spiritVolume",r.finalVolume],["spiritAbv",v.to]]) {
      tnCalcValues.mixCalc[key]=form.elements[key].value=tnEdit(n);
    }
    updateMixCalc();
    tnFocus(form.querySelector("h4"));
    announce(keep?"Основа перенесена. Прежние добавки сохранены.":"Основа перенесена в новый расчёт.");
  }
  if(additions.some(key=>form.elements[key].value.trim() && parseAmount(form.elements[key].value)!==0)) {
    const apply=keep=>{closeModal(el("bookChoiceModal"));transfer(keep);};
    return showBookChoice("Что делать с добавками?", "В расчёте уже есть добавки. Новое смешивание начнётся с чистой основы.",[
      {label:"Новое смешивание",style:"primary",run:()=>apply(false)},
      {label:"Оставить добавки",style:"secondary",run:()=>apply(true)},
      {label:"Отмена",style:"secondary"}
    ]);
  }
  transfer(false);
}

function mixDescription(estimate) {
  if(!estimate || estimate.error || !estimate.values || !estimate.result)return estimate?.error || "Нет исходных данных расчёта.";
  const {values:v,result:r}=estimate;
  const parts=[["syrupSugar","добавленный сахар","г"],["syrupWater","вода сиропа","мл"],["juice","сок или вода","мл"],["berries","ягоды","г"]]
    .filter(([k])=>v[k]>0).map(([k,title,unit])=>title+" "+tnDecimal(v[k])+" "+unit);
  if(v.berries>0)parts.push("доля сока "+tnDecimal(v.berryJuicePercent)+" %");
  return ["Расчёт для основы "+tnDecimal(v.spiritVolume)+" мл, "+tnDecimal(v.spiritAbv)+" % об.",...parts,
    "до потерь ≈ "+tnDecimal(r.volume,1)+" мл при ≈ "+tnDecimal(r.abv,1)+" % об.",
    r.sugarPerLiter>0 ? "≈ "+tnDecimal(r.sugarPerLiter,1)+" г/л добавленного сахара" : ""].filter(Boolean).join(" · ");
}
function updateBottleMixture(form) {
  const box=el("btMix");
  box.hidden=!form.mixBasis;
  if(!form.mixBasis){box.replaceChildren();return true;}
  const estimate=mixtureForVolume(form.mixBasis,parseAmount(el("btVolume").value),parseAmount(el("btAbv").value));
  box.textContent=mixDescription(estimate)+(estimate.error?"":" · Добавки пересчитаны пропорционально объёму основы. Это расчётная оценка.");
  return !estimate.error;
}
function tnLogMix() {
  const r=tnMixResult();
  if (r.error)return;
  const v=formValues(el("mixCalc"));
  openBottleForm();
  const form=el("bottleForm");
  form.mixBasis=v;
  el("btVolume").value=tnEdit(v.spiritVolume);
  el("btAbv").value=tnEdit(v.spiritAbv);
  el("btVolume").required=el("btAbv").required=true;
  journalDrafts.markRequired(form);
  updateBottleBasis();
  journalDrafts.write(form,true);
}

function onTincturePageInput(e) {
  if(e.target.id==="tnQuery"){tnQuery=e.target.value;return tnApplyFilter();}
  const form = e.target.closest("#diluteCalc, #mixCalc");
  if (!form || !e.target.name) return;
  tnCalcValues[form.id][e.target.name] = e.target.value;
  if (form.id === "diluteCalc") updateDiluteCalc();
  else updateMixCalc();
}

// --- Действия ---

function onTincturePageClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.dataset.id;
  const data=tnData();
  if(!data)return tnChanged();
  const original=JSON.stringify(data);
  const recipe=data.recipes.find(x=>x.id===id);
  const bottle=data.bottles.find(x=>x.id===id);
  if(id && !(btn.dataset.act.includes("recipe") || btn.dataset.act==="bottle-from" ? recipe : bottle)) {
    renderTincturesView();
    return tnChanged();
  }
  switch (btn.dataset.act) {
    case "tn-recipes":return JournalNav.select("tinctures","family");
    case "tn-calcs":return JournalNav.select("tinctures","tools");
    case "to-mix":return tnTransferMix();
    case "mix-bottle":return tnLogMix();
    case "clear-search":
      el("tnQuery").value=tnQuery="";
      el("tnStage").value=tnStage="all";
      tnApplyFilter();el("tnQuery").focus();return;
    case "new-recipe": return openTinctureForm();
    case "new-bottle": return openBottleForm();
    case "toggle-recipe":
      JournalNav.familyCard(id);
      renderTincturesView();
      return tnFocus([...el("tnRecipes").querySelectorAll(".tn-recipe-head")].find(b=>b.dataset.id===id));
    case "edit-recipe": return openTinctureForm(data.recipes.find(r => r.id === id));
    case "bottle-from": return openBottleForm(data.recipes.find(r => r.id === id));
    case "del-recipe": {
      const r = data.recipes.find(x => x.id === id);
      if (!r || !confirm(`Удалить рецепт «${r.title}»? Записи в журнале бутылок останутся.`)) return;
      data.recipes = data.recipes.filter(x => x.id !== id);
      break;
    }
    case "edit-bottle": return openBottleForm(null, data.bottles.find(x => x.id === id));
    case "strained":
    case "finished": {
      const b = data.bottles.find(x => x.id === id);
      if (!b) return;
      if (b.finished || b[btn.dataset.act]) return;
      if (b.startDate > todayIso() || (b.strained && b.strainedOn > todayIso())) {
        return alert("Проверьте даты в записи. Отметку нельзя поставить раньше предыдущего события.");
      }
      const question = btn.dataset.act === "strained" ? `Отметить «${b.title}» процеженной сегодня?` : `Отметить «${b.title}» выпитой сегодня?`;
      if (!confirm(question)) return;
      b.updatedAt=tnNextTime(b.updatedAt);
      changeBottleMarks(b, { [btn.dataset.act]: true, [btn.dataset.act + "On"]: todayIso(), [btn.dataset.act+"Time"]:tnClock() });
      break;
    }
    case "del-bottle": {
      const b = data.bottles.find(x => x.id === id);
      if (!b || !confirm(`Удалить «${b.title}» из общей книги на всех устройствах? Отменить удаление можно здесь, в этом профиле.`)) return;
      if(JSON.stringify(tnData())!==original)return tnChanged();
      const index=data.bottles.indexOf(b);
      data.bottles.splice(index,1);
      const key=tnUndoKey();
      if(!saveBookChanges({tinctures:data},null,{localOnly:tomb=>({
        [key]:JSON.stringify({bottle:b,removed:tomb[b.id],index})
      })}))return;
      renderTincturesView();
      el("tnUndo").querySelector("button")?.focus();
      return;
    }
    default: return;
  }
  if(JSON.stringify(tnData())!==original) {
    renderTincturesView();
    return tnChanged("За время подтверждения журнал изменился. Проверьте записи и повторите действие.");
  }
  if (!saveSection("tinctures", data)) return;
  renderTincturesView();
  if (btn.dataset.act==="strained" || btn.dataset.act==="finished") {
    const item=[...el("tnBottleList").querySelectorAll('[data-act="edit-bottle"]')].find(x=>x.dataset.id===id);
    if(item && !item.closest("li").hidden)tnFocus(item.closest("li").querySelector(".bottle-title"));
    else tnJump("tnJournal");
    announce("Отметка сохранена. Дату можно исправить в записи.");
  }
}

// --- Форма рецепта настойки ---

function labelTinctureRows(){
  Array.from(el("tnIngredients").rows).forEach((row,i)=>{
    const name=row.querySelector(".tn-ing-name");
    const detail=(name.value.trim() ? "«"+name.value.trim()+"», " : "")+"строка "+(i+1);
    name.setAttribute("aria-label","Ингредиент, строка "+(i+1));
    row.querySelector(".tn-ing-amount").setAttribute("aria-label","Количество · "+detail);
    row.querySelector(".tn-ing-unit").setAttribute("aria-label","Единица · "+detail);
    row.querySelector("td:last-child button").setAttribute("aria-label","Удалить ингредиент · "+detail);
    row.querySelector(".drag-cell [aria-label]")?.setAttribute("aria-label","Переместить ингредиент · "+detail);
  });
}
function addTinctureIngredientRow(ing = { name: "", amount: "", unit: "г" }) {
  const tr = document.createElement("tr");
  tr.original=ing.name?structuredClone(ing):null;
  const name = document.createElement("input");
  name.type = "text";
  name.className = "tn-ing-name";
  name.placeholder = "Хрен, мёд, лимонная цедра…";
  name.value = ing.name;
  name.setAttribute("aria-label", "Ингредиент");
  const amount = document.createElement("input");
  amount.type = "text";
  amount.className = "tn-ing-amount";
  amount.placeholder = "1/2";
  amount.value = ing.amount ? formatAmount(Number(ing.amount), false) : "";
  amount.setAttribute("aria-label", "Количество");
  const unit = document.createElement("select");
  unit.className = "tn-ing-unit";
  TINCTURE_UNITS.forEach(u => unit.appendChild(new Option(u, u)));
  if (ing.unit && !TINCTURE_UNITS.includes(ing.unit))unit.appendChild(new Option(ing.unit,ing.unit));
  unit.value = ing.unit || "г";
  const updateUnit=()=>{
    amount.disabled=unit.value==="по вкусу";
    amount.placeholder=amount.disabled?"—":"1/2";
  };
  unit.addEventListener("change",updateUnit);
  updateUnit();
  unit.setAttribute("aria-label", "Единица");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn-icon";
  remove.textContent = "✕";
  remove.setAttribute("aria-label", "Удалить ингредиент");
  remove.addEventListener("click", () => {
    if((name.value.trim() || amount.value.trim()) && !confirm("Убрать ингредиент из рецепта?"))return;
    tr.remove();
    labelTinctureRows();
    el("tnIngredients").dispatchEvent(new Event("input",{bubbles:true}));
    el("tnAddIngredient").focus({preventScroll:true});
  });
  name.addEventListener("input",labelTinctureRows);
  [dragHandle(tr, "ингредиент",labelTinctureRows), name, amount, unit, remove].forEach(node => {
    const td = document.createElement("td");
    td.appendChild(node);
    tr.appendChild(td);
  });
  tr.firstChild.className = "drag-cell";
  el("tnIngredients").appendChild(tr);
  labelTinctureRows();
  return name;
}

function openTinctureForm(recipe) {
  const form = el("tinctureForm");
  form.reset();
  form.dataset.id = recipe ? recipe.id : "";
  form.originalRecipe=JSON.stringify(recipe);
  el("tinctureModalTitle").textContent = recipe ? "Изменить рецепт настойки" : "Новый рецепт настойки";
  el("tnIngredients").innerHTML = "";
  const r = recipe || {};
  el("tnTitle").value = r.title || "";
  el("tnBase").value = r.base || "";
  el("tnBaseAbv").value=tnEdit(r.baseAbv);
  el("tnBaseVolume").value=tnEdit(r.baseVolume);
  el("tnSugar").value=tnEdit(r.sugar);
  setTnTerm("tn",r);
  el("tnRest").value = r.restDays ?? "";
  el("tnSteps").value = r.steps || "";
  el("tnNotes").value = r.notes || "";
  el("tnVideo").value = r.video || "";
  (r.ingredients && r.ingredients.length ? r.ingredients : [undefined]).forEach(i => addTinctureIngredientRow(i));
  journalDrafts.begin(form);
  openModal(el("tinctureModal"));
}

function saveTinctureRecipe(e) {
  e.preventDefault();
  const form = el("tinctureForm");
  if (!journalDrafts.guard(form)) return;
  if (!el("tnTitle").value.trim()) return journalError(el("tnTitle"), "Введите название настойки.");
  if (!checkJournalNumber(el("tnBaseAbv"), { positive:true, max: 100 }) ||
      !checkJournalNumber(el("tnBaseVolume"),{positive:true}) || !checkJournalNumber(el("tnSugar")) ||
      !checkJournalNumber(el("tnInfuse"), { integer: true }) ||
      !checkJournalNumber(el("tnRest"), { integer: true })) return;
  const num = id => parseAmount(el(id).value) || 0;
  if (!bottleEvents({startDate:todayIso(),startTime:tnClock(), ...readTnTerm("tn"),restDays:num("tnRest")}).valid) {
    return journalError(el("tnInfuse"), "Проверьте сроки настаивания и отдыха.");
  }
  for (const tr of el("tnIngredients").querySelectorAll("tr")) {
    const name = tr.querySelector(".tn-ing-name");
    const amount = tr.querySelector(".tn-ing-amount");
    if (!name.value.trim() && (amount.value.trim() || amount.disabled)) return journalError(name, "Введите название ингредиента.");
    if(!name.value.trim() || amount.disabled)continue;
    if(!amount.value.trim() && !(tr.original && !tr.original.amount && tr.original.unit===tr.querySelector(".tn-ing-unit").value))
      return journalError(amount,"Укажите количество или выберите «по вкусу».");
    if(!checkJournalNumber(amount,{positive:true}))return;
  }
  const data=tnData();
  if(!data)return tnChanged();
  const existing=data.recipes.find(r=>r.id===form.dataset.id);
  if(form.dataset.id && JSON.stringify(existing)!==form.originalRecipe)
    return tnChanged("Этот рецепт уже изменили или удалили. Скопируйте свои правки и откройте его заново.");
  const ingredients=[];
  for(const tr of el("tnIngredients").querySelectorAll("tr")){
    const name=tr.querySelector(".tn-ing-name").value.trim();
    if(!name)continue;
    const unit=tr.querySelector(".tn-ing-unit").value;
    const amount=unit==="по вкусу"?(tr.original?.unit==="по вкусу"?tr.original.amount||0:0):parseAmount(tr.querySelector(".tn-ing-amount").value)||0;
    ingredients.push({...tr.original,name,amount,unit});
  }
  const recipe = {
    ...existing,
    id:form.dataset.id || newId("tn"),
    createdBy:existing ? existing.createdBy || null : currentMemberId(),
    title: el("tnTitle").value.trim(),
    base: el("tnBase").value.trim(),
    baseAbv: num("tnBaseAbv"),
    baseVolume: num("tnBaseVolume"),
    ingredients,
    sugar: num("tnSugar"),
    sugarStage: num("tnSugar")>0 ? "Для сиропа" : "",
    ...readTnTerm("tn"),
    restDays: num("tnRest"),
    steps: el("tnSteps").value.trim(),
    notes: el("tnNotes").value.trim(),
    video: el("tnVideo").value.trim(),
    updatedAt:tnNextTime(existing?.updatedAt)
  };

  const sugarLines=ingredients.filter(i=>/^сахар(?:ный песок|[ -]песок)?$/i.test(tnFindText(i.name)) && i.unit==="г");
  const sugarSignature=r=>JSON.stringify([r?.sugar,(r?.ingredients||[]).filter(i=>tnFindText(i.name).startsWith("сахар"))]);
  if (recipe.sugar && sugarLines.length && sugarSignature(recipe)!==sugarSignature(existing)) {
    const sugar=sugarLines.reduce((sum,i)=>sum+i.amount,0);
    const keep=(separate)=>{
      const modal=el("bookChoiceModal");
      closeModal(modal);
      if(separate)for(const i of sugarLines)i.stage="В настой";
      else {
        recipe.ingredients=ingredients.filter(i=>!sugarLines.includes(i));
        recipe.sugarStage="Один раз";
      }
      const fresh=tnData();
      if(!fresh || !journalDrafts.guard(form) ||
        JSON.stringify(fresh.recipes.find(x=>x.id===form.dataset.id))!==form.originalRecipe)return tnChanged();
      commitTinctureRecipe(form,fresh,recipe);
    };
    return showBookChoice("Сахар указан дважды", "В составе "+tnDecimal(sugar)+" г, для сиропа "+tnDecimal(recipe.sugar)+
      " г. Если это один и тот же сахар, сохраните его один раз. Для двух этапов общий вес "+tnDecimal(sugar+recipe.sugar)+" г.",[
      {label:"Оставить один раз · "+tnDecimal(recipe.sugar)+" г",style:"primary",run:()=>keep(false)},
      {label:"Два этапа · "+tnDecimal(sugar+recipe.sugar)+" г",style:"secondary",run:()=>keep(true)},
      {label:"Вернуться к составу",style:"secondary"}
    ]);
  }
  if(existing && sugarSignature(existing)===sugarSignature(recipe)) {
    if(existing.sugarStage)recipe.sugarStage=existing.sugarStage;
    else delete recipe.sugarStage;
  }
  commitTinctureRecipe(form,data,recipe);
}
function commitTinctureRecipe(form,data,recipe) {
  const idx = data.recipes.findIndex(r => r.id === recipe.id);
  if (idx >= 0) data.recipes[idx] = recipe;
  else data.recipes.push(recipe);
  if (!saveSection("tinctures", data)) return;
  journalDrafts.forget(form);
  openTinctureId = recipe.id;
  closeModal(el("tinctureModal"), true);
  tnLayoutAfterSave("toggle-recipe",recipe.id);
}

// --- Форма бутылки ---

function changeBottleMarks(bottle, marks) {
  const { strained, strainedOn, finished, finishedOn, statusHistory } = bottle;
  const before = { strained: !!strained, strainedOn, strainedTime:bottle.strainedTime, finished: !!finished, finishedOn, finishedTime:bottle.finishedTime };
  if (!Object.keys(marks).some(key => before[key] !== marks[key])) return;
  bottle.statusHistory = [...(Array.isArray(statusHistory) ? statusHistory : []),
    { changedAt: bottle.updatedAt, ...before }];
  Object.assign(bottle, marks);
}

function updateBottleBasis(){
  const form=el("bottleForm");
  if(!updateBottleMixture(form))return false;
  const target=el("btBasis"), basis=form.basis;
  target.hidden=!basis;
  if(!basis){target.replaceChildren();return true;}
  const val=el("btVolume").value.trim();
  const amount=parseAmount(val);
  if(basis.baseVolume && !(amount>0 && Number.isFinite(amount))){
    target.textContent="Для пересчёта укажите объём основы.";
    return false;
  }
  if(basis.wholeOrange && !Number.isInteger(amount/basis.baseVolume)){
    target.textContent="По рецепту нужен целый апельсин. Выберите объём, кратный "+tnDecimal(basis.baseVolume)+" мл.";
    return false;
  }
  const scaled=scaleTincture(basis,amount);
  if(scaled.error){target.textContent=scaled.error;return false;}
  const initial=basis.baseVolume? "Исходный объём "+tnDecimal(basis.baseVolume)+" мл.":"В рецепте не указан объём. Состав дан без пересчёта.";
  target.innerHTML=`<strong>${basis.base?esc(basis.base)+" · ":""}Закладка по рецепту</strong>
    <p class="hint">${initial} ${scaled.factor!==1 ? "Коэффициент ×"+tnDecimal(scaled.factor,3)+".":""}</p>
    ${tnIngredientsHtml(scaled)}
    ${tnStepAmounts(scaled)}${tnSourceLine(form.recipeSource)}`;
  return true;
}

function openCatalogBottle(r,volume) {
  if(!r?.scale || r.archive || !tnData())return;
  const {baseMl,parts,blend,wholeOrange}=r.scale;
  const baseCount=blend?2:1;
  const match=String(r.base).match(/(\d+(?:[.,]\d+)?)\s*%\s*об/);
  const recipe={
    id:r.id,title:r.title,base:parts.slice(0,baseCount).map(p=>p.name).join(" и "),
    baseVolume:baseMl,baseAbv:match?Number(match[1].replace(",",".")):null,
    ingredients:blend?parts:parts.slice(1),wholeOrange,blend,
    steps:r.steps.join("\n"),infuseDays:null,
    recipeSource:{id:r.id,title:r.title,url:r.url,source:r.source,author:r.author,duration:r.duration}
  };
  // Верхний предел для фильтра не равен точному сроку. Используем лишь
  // однозначные сроки с одной стадией, остальные требуют решения автора.
  const exact=String(r.duration).match(/^(\d+)\s+(день|дня|дней|неделя|недели|недель)$/);
  if(exact)recipe.infuseDays=Number(exact[1])*(exact[2].startsWith("нед")?7:1);
  if(r.id==="tn-select-rice") {
    recipe.infuseMinutes=30;
    recipe.infuseUnit="minutes";
  }
  openBottleForm(recipe);
  const form=el("bottleForm");
  el("btVolume").value=tnEdit(volume);
  if(r.id==="tn-select-rice")el("btStartTime").value="";
  if(recipe.infuseDays==null && recipe.infuseMinutes==null)el("btTermUnit").value="date";
  updateBottleBasis();
  updateBottleDates();
  journalDrafts.write(form,true);
}
function openBottleForm(recipe, bottle) {
  const form = el("bottleForm");
  form.reset();
  form.dataset.recipeId = recipe ? recipe.id : (bottle && bottle.recipeId) || "";
  form.dataset.id = bottle ? bottle.id : "";
  el("bottleModalTitle").textContent = bottle ? "Изменить запись" : "Заложить бутылку";
  el("bottleSubmit").textContent = bottle ? "Сохранить" : "Заложить";
  const src = bottle || {};
  form.mixBasis=src.mixBasis||null;
  form.recipeSource=recipe?.recipeSource || src.recipeSource || null;
  form.durationNote=form.recipeSource?.duration ? "Срок по источнику · "+form.recipeSource.duration+
    (form.recipeSource.id==="tn-select-rice"?". Укажите, когда рис полностью остыл и была добавлена основа.":
      ". Если срок указан диапазоном, выберите время процеживания или оставьте запись без срока.") :
    src.notes?.includes("Расчёт для основы")&&!src.mixBasis ? "В заметке есть прежний расчёт. Он оставлен без изменений и не обновляется при правке объёма." : "";
  el("btTitle").value = bottle ? src.title : recipe ? recipe.title : "";
  el("btStart").value = bottle ? src.startDate : todayIso();
  const vol = bottle ? src.volume : recipe && recipe.baseVolume;
  const abv = bottle ? src.abv : recipe && recipe.baseAbv;
  el("btVolume").value=tnEdit(vol);
  el("btAbv").value=tnEdit(abv);
  const base=!bottle||src.volumeKind==="base";
  el("btVolumeLabel").textContent=base?"Объём основы, мл":"Объём по записи, мл";
  el("btAbvLabel").textContent=base?"Крепость основы, %":"Крепость по записи, %";
  el("btFinalVolume").value=tnEdit(src.finalVolume);
  form.basis=recipe?tinctureBasis(recipe):bookObject(src.tinctureBasis)?tinctureBasis(src.tinctureBasis):null;
  el("btVolume").required=!!form.basis?.baseVolume || !!form.mixBasis;
  el("btAbv").required=!!form.mixBasis;
  updateBottleBasis();
  setTnTerm("bt",bottle || recipe || {});
  el("btStartTime").value = bottle ? src.startTime || "" : tnClock();
  el("btRest").value = bottle ? src.restDays : recipe ? recipe.restDays || "" : "";
  el("btNotes").value = bottle ? src.notes || "" : "";
  form.originalBottle = JSON.stringify(bottle);
  el("btMarks").hidden = !bottle;
  for (const key of ["strained", "finished"]) {
    const id = key === "strained" ? "btStrained" : "btFinished";
    el(id).checked = !!src[key];
    el(id + "On").value = src[key] && src[key + "On"] || "";
    el(id + "Time").value = src[key] && src[key + "Time"] || "";
    // У старых записей фактическая дата могла отсутствовать.
    el(id + "On").required = !src[key] || !!src[key + "On"];
  }
  const history = el("btHistory");
  history.open = false;
  const entries = Array.isArray(src.statusHistory) ? src.statusHistory : [];
  history.hidden = !entries.length;
  history.querySelector("ul").replaceChildren(...entries.slice().reverse().map(entry => {
    const line = document.createElement("li");
    const date = key => ruDate(addDays(entry?.[key], 0));
    const marks = [entry?.strained && "процежена " + date("strainedOn"),
      entry?.finished && "выпита " + date("finishedOn")].filter(Boolean).join(", ");
    const changed = new Date(entry?.changedAt);
    line.textContent = (Number.isFinite(changed.getTime()) ? changed.toLocaleDateString("ru-RU") : "—") +
      " · до правки " + (marks || "без отметок");
    return line;
  }));
  updateBottleDates();
  journalDrafts.begin(form);
  openModal(el("bottleModal"));
}

function setTnTerm(prefix,data) {
  const unit=data.strainAt && prefix==="bt" ? "date" : data.infuseMinutes!=null ? data.infuseUnit==="hours"?"hours":"minutes" : "days";
  el(prefix+"TermUnit").value=unit;
  el(prefix+"Infuse").value=unit==="date"?"":unit==="days" ? data.infuseDays??"" :
    unit==="hours"?data.infuseMinutes/60:data.infuseMinutes;
  if(prefix==="bt")el("btStrainAt").value=data.strainAt||"";
}
function readTnTerm(prefix) {
  const unit=el(prefix+"TermUnit").value;
  const value=el(prefix+"Infuse").value.trim();
  const amount=value===""||unit==="date" ? null : parseAmount(value);
  return {infuseDays:unit==="days"?amount:null,infuseUnit:unit,
    infuseMinutes:amount==null || unit==="days"?null:amount*(unit==="hours"?60:1),
    ...(prefix==="bt"?{strainAt:unit==="date"?el("btStrainAt").value:""}:{})};
}
function tnDisplayTime(value) {
  if(!value)return "—";
  return ruDate(value.slice(0,10))+(value.length>10?" в "+value.slice(11):"");
}
function updateBottleDates() {
  const start = el("btStart").value;
  const form=el("bottleForm");
  const unit=el("btTermUnit").value;
  const exact=unit==="date";
  el("btInfuse").closest("label").hidden=el("btInfuse").disabled=exact;
  el("btStrainAt").closest("label").hidden=el("btStrainAt").disabled=!exact;
  el("btStrainAt").required=exact;
  el("btStartTime").required=["minutes","hours"].includes(unit) && !!el("btInfuse").value.trim();
  el("btDurationNote").hidden=!form.durationNote;
  el("btDurationNote").textContent=form.durationNote || "";
  el("btOutput").hidden=!el("btStrained").checked && !el("btFinalVolume").value;
  for (const id of ["btStrained", "btFinished"]) {
    const date=el(id+"On"), time=el(id+"Time");
    date.closest("label").hidden=date.disabled=time.closest("label").hidden=time.disabled=!el(id).checked;
    date.min=start;
    date.max=todayIso();
  }
  journalDrafts.markRequired(form);
  const rest=el("btRest").value.trim()?parseAmount(el("btRest").value):0;
  const {strain,actual,ready,valid}=bottleEvents({
    startDate:start,startTime:el("btStartTime").value, ...readTnTerm("bt"),restDays:rest,
    strained:el("btStrained").checked,strainedOn:el("btStrainedOn").value,strainedTime:el("btStrainedTime").value
  });
  const result=el("btDates");
  if(exact&&!el("btStrainAt").value){result.textContent="Выберите дату и время по рецепту.";return false;}
  if(!valid || el("btStartTime").required&&!el("btStartTime").value){
    result.textContent="Проверьте начало отсчёта и срок. Процеживание не может быть раньше закладки.";
    return false;
  }
  result.textContent=actual ? "Процежена "+tnDisplayTime(actual)+", готова "+tnDisplayTime(ready)+"." :
    !strain ? "Срок не задан. Напоминания о процеживании не будет." :
    "По плану процедить "+tnDisplayTime(strain)+(rest?", конец отдыха "+tnDisplayTime(ready):"")+".";
  return true;
}

function saveBottle(e) {
  e.preventDefault();
  if (!journalDrafts.guard(el("bottleForm"))) return;
  if (!el("btTitle").value.trim()) return journalError(el("btTitle"), "Введите название настойки.");
  if (!checkJournalNumber(el("btVolume"),{positive:true}) || !checkJournalNumber(el("btAbv"), {positive:true, max: 100}) ||
      !checkJournalNumber(el("btFinalVolume"),{positive:true}) ||
      (!updateBottleBasis() && !journalError(el("btVolume"),el("btMix").hidden?el("btBasis").textContent:el("btMix").textContent)) ||
      (!el("btInfuse").disabled && !checkJournalNumber(el("btInfuse"), { integer: true })) || !checkJournalNumber(el("btRest"), { integer: true })) return;
  if (!updateBottleDates()) return journalError(el("btInfuse").disabled ? el("btStrainAt") : el("btInfuse"), "Проверьте дату и сроки настаивания и отдыха.");
  const num = id => parseAmount(el(id).value) || 0;
  const form = el("bottleForm");
  const data=tnData();
  if(!data)return tnChanged();
  const existing=data.bottles.find(b=>b.id===form.dataset.id);
  const fields = {
    title: el("btTitle").value.trim(),
    startDate: el("btStart").value,
    volume: num("btVolume"),
    abv: num("btAbv"),
    startTime: el("btStartTime").value,
    ...readTnTerm("bt"),
    restDays: Math.round(num("btRest")),
    notes: el("btNotes").value.trim(),
    updatedAt: tnNextTime(existing?.updatedAt)
  };
  if(form.recipeSource)fields.recipeSource=structuredClone(form.recipeSource);
  if(form.mixBasis) {
    fields.mixBasis=structuredClone(form.mixBasis);
    fields.mixEstimate=mixtureForVolume(form.mixBasis,fields.volume,fields.abv);
    if(fields.mixEstimate.error)return journalError(el("btVolume"),fields.mixEstimate.error);
  }
  if(num("btFinalVolume") || existing?.finalVolume)fields.finalVolume=num("btFinalVolume");
  if (form.dataset.id && JSON.stringify(existing) !== form.originalBottle) {
    return alert("Эту запись уже изменили или удалили. Откройте журнал заново и проверьте отметки.");
  }
  if (existing) {
    const strained = el("btStrained").checked, finished = el("btFinished").checked;
    const strainedOn = strained && el("btStrainedOn").value || undefined;
    const finishedOn = finished && el("btFinishedOn").value || undefined;
    if (strainedOn && finishedOn && finishedOn < strainedOn) {
      return journalError(el("btFinishedOn"), "Дата окончания не может быть раньше процеживания.");
    }
    const marks={ strained, strainedOn, finished, finishedOn,
      strainedTime:strained && el("btStrainedTime").value || undefined,
      finishedTime:finished && el("btFinishedTime").value || undefined };
    if (bottleStage({...existing,...fields,...marks},todayIso())==="invalid")return journalError(el("btStartTime"),"Проверьте порядок дат и времени отметок.");
    Object.assign(existing, fields);
    changeBottleMarks(existing, marks);
  }
  else data.bottles.push({id:newId("bt"),recipeId:form.dataset.recipeId || null,strained:false,finished:false,
    volumeKind:"base", ...(form.basis?{tinctureBasis:form.basis}:{}),...fields});
  if (!saveSection("tinctures", data)) return;
  journalDrafts.forget(form);
  closeModal(el("bottleModal"), true);
  tnLayoutAfterSave("edit-bottle",existing?.id||data.bottles.at(-1).id);
}

function tnSourceLine(source) {
  if(!source?.url || !/^https?:\/\//i.test(source.url))return "";
  return `<p class="hint">Источник · <a target="_blank" rel="noopener noreferrer" href="${esc(source.url)}">${esc([source.source,source.author].filter(Boolean).join(" · ")||source.title)}</a>${source.duration?" · "+esc(source.duration):""}</p>`;
}
function tnStepAmounts(scaled) {
  if(!scaled?.steps)return "";
  const lines=scaled.steps.split(/\n+/);
  const references=lines.flatMap((step,i)=>{
    const matches=Array.from(step.matchAll(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(мл|г)(?![а-яё])/gi));
    const unique=matches.flatMap(m=>{
      // Одинаковая масса сама по себе не связывает фразу с продуктом.
      // При неоднозначном названии оставляем состав и исходный текст.
      const following=tnFindText(step.slice(m.index+m[0].length)).replace(/^[\s.:–—-]+/,"");
      const preceding=tnFindText(step.slice(0,m.index)).replace(/[\s.:–—-]+$/,"");
      const mentions=part=>{
        const words=tnFindText(part.name).match(/[а-яa-z0-9]+/g)||[];
        if(!words.length)return false;
        const same=(a,b)=>a===b || (a.length>=3 && b.length>=3 &&
          a.replace(/[аяьыиуо]$/,"")===b.replace(/[аяьыиуео]$/,""));
        const left=(preceding.match(/[а-яa-z0-9]+/g)||[]).slice(-words.length);
        const right=(following.match(/[а-яa-z0-9]+/g)||[]).slice(0,words.length);
        return [left,right].some(tokens=>tokens.length===words.length && words.every((word,i)=>same(word,tokens[i])));
      };
      const choice=scaled.ingredients.filter(part=>mentions(part) && part.unit===m[2].toLowerCase() &&
        Math.abs(part.amount/scaled.factor-Number(m[1].replace(",",".")))<1e-8);
      return choice.length===1 ? [choice[0].name+" · "+tnDecimal(choice[0].amount)+" "+choice[0].unit] : [];
    });
    if(!unique.length || scaled.factor===1)return [];
    return ["Шаг "+(i+1)+" для этой закладки · "+[...new Set(unique)].join(", ")];
  });
  return references.map(text=>`<p class="tn-step-amount">${esc(text)}</p>`).join("")+
    `<details><summary>Исходные шаги без пересчёта</summary><p class="tn-steps">${esc(scaled.steps)}</p></details>`;
}

function tnUndoKey() {
  return "recipes.bottle.undo.v1."+encodeURIComponent(JSON.stringify(currentMemberId()));
}
function tnUndoNotice() {
  const box=el("tnUndo"), key=tnUndoKey();
  const item=readJson(key,null);
  if(!box || !item?.bottle?.id || !item.removed)return;
  const {bottle,removed,index}=item;
  if(readJson(STORAGE_KEYS.tombstones,{})[bottle.id]!==removed)return;
  box.hidden=false;
  box.append("Удалено · "+bottle.title+" ",menuAction("Отменить удаление",()=>{
    const data=tnData();
    if(!data || key!==tnUndoKey() || readJson(key,null)?.removed!==removed ||
        readJson(STORAGE_KEYS.tombstones,{})[bottle.id]!==removed || data.bottles.some(b=>b.id===bottle.id)){
      return tnChanged("Запись уже восстановлена или изменилась. Проверьте журнал.");
    }
    const restored={...bottle,updatedAt:tnNextTime(removed),restoredFrom:removed};
    data.bottles.splice(Math.min(index,data.bottles.length),0,restored);
    if(saveBookChanges({tinctures:data},null,{localOnly:()=>({[key]:null})}))tnLayoutAfterSave("edit-bottle",restored.id);
  },{undo:"bottle"}));
}
