// Раздел «Автоклав»: подбор проверенного режима, расчёт партии и журнал
// партий. Данные — loadSection("canning") = { batches, settings }; режимы —
// canningData.js / canningCalc.js. Термины: «загрузка» — одна закладка банок
// в автоклав, «партия» — всё, что законсервировано за один день.

const SAFETY_OPEN_KEY = "recipes.canning.safetyOpen";
let makerOnlyMine = false;

// Неподтверждённое оборудование не даёт разрешения на подбор режима.
// Подтверждение относится к текущему экрану, никогда не передаётся семье.
let canningBefore = null;
let canningUndo = null;
let canningSearch = "";
let canningFilter = "all";
let canningLimit = 5;
let canningLinkId = "";
let canningInput = null;
const equipmentFields=["model","canner","lids","capacity","gauge","elevation"];

// Вместимость для расчёта загрузок. Таблица фабрики для бака 26 л
// привязана к габаритам банки и не задаёт режимы отдельной крышки.
const steamKits = [
  { id:"zag26", title:"Заготовщик Стандарт 26 л", extra:"крышка «Паромаг»", type:"steam", capacity:24 },
  { id:"wein48", title:"Wein 2 48 л", extra:"блок автоматики", type:"electric", capacity:40 }
];
// Справочник, отдельно от записей семьи и подбора по рецептам NCHFP.
// Только столбцы «пар» и 0,5 л, сверенные по двум руководствам.
const weinSteam = [
  ["Мясо",120,75],
  ["Птица",120,60],
  ["Рыба",115,75],
  ["Грибы",110,40],
  ["Овощи и фрукты",100,25,"Не для овощей с низкой кислотностью"]
];
const steamSources = {
  wein:"https://lk.rdshop.ru/files/instrukciya/avtoklav-wein-2.pdf",
  control:"https://lk.rdshop.ru/files/instrukciya/universalnyy-blok-upravleniya-avtoklavom.pdf",
  // Сейчас тот же адрес в магазине отдан модели 28 л. В архиве сохранена
  // таблица с колонкой «Автоклав, 26 л» и размерами стеклянной банки.
  factory:"https://web.archive.org/web/20230425235420/https://zagotovshik.ru/item/avtoklav",
  catalog:"https://zagotovshik.ru/page/konservirovanie",
  base:"https://www.xn----7sbbajbi7ajnleoli7d5e.xn--p1ai/brochures/%D0%98%D0%BD%D1%81%D1%82%D1%80%D1%83%D0%BA%D1%86%D0%B8%D1%8F.pdf",
  lid:"https://zagotovshik.ru/item/kryska-paromag-324-clamp",
  food:"https://www.cdc.gov/botulism/prevention/home-canned-foods.html"
};
const steamJar = "0,5 л · Twist-Off";
const steamModel = kit => kit.title+" · "+kit.extra;
const steamForModel = model => steamKits.find(kit=>steamModel(kit)===model);
const steamForSettings = s => steamKits.find(kit=>steamModel(kit)===s.model && s.canner===kit.type && s.lids==="twist");
function steamChoice(id) {
  return `<div class="steam-choice" id="${id}" role="group" aria-labelledby="${id}Title">
    <strong id="${id}Title">Пар · банка 0,5 л · Twist-Off</strong>
    <div class="steam-buttons">${steamKits.map(kit=>`<button type="button" class="btn btn-secondary" data-steam="${kit.id}" aria-pressed="false">
      <span>${esc(kit.title)}</span><span>${esc(kit.extra)}</span>
    </button>`).join("")}</div>
    <p class="hint" role="status"></p>
  </div>`;
}
function showSteamChoice(group,kit,help) {
  for(const button of group.querySelectorAll("[data-steam]")){
    button.setAttribute("aria-pressed",String(button.dataset.steam===kit?.id));
  }
  const note=group.querySelector("[role=status]");
  if(note.textContent!==help)note.textContent=help;
}
function steamCapacityNote(kit, value) {
  const capacity=String(value).trim();
  const selected=capacity && Number(capacity)!==kit.capacity;
  const note=kit.id==="zag26"
    ? "По таблице фабрики до 24 банок высотой 117 мм и диаметром 88 мм. Если у вас помещается меньше, укажите своё число."
    : "По инструкции до 40 стандартных банок. Сверьте фактическую укладку с подставкой и ТЭНом.";
  if(!capacity)return "Укажите вместимость. "+note;
  if(selected)return "В расчёте ваше значение. "+note;
  return note;
}
function showSteamGuide(kit) {
  const group=el("guideSteam"), box=el("steamGuide");
  if(!kit || !group || !box)return;
  showSteamChoice(group,kit,"Здесь выбор аппарата только для просмотра.");
  const ref=steamSources;
  if(kit.id==="zag26"){
    box.innerHTML=`
      <h4>Заготовщик Стандарт 26 л с крышкой «Паромаг»</h4>
      <p><b>24 банки по 0,5 л</b> в три ряда по 8. В таблице фабрики для бака на 26 л высота банки 117 мм, диаметр 88 мм. Проверьте укладку с вашей подставкой и крышкой. Вместимость можно изменить в расчёте банок.</p>
      <p>У крышки «Паромаг» предусмотрены два груза клапана на 115 и 120 °C. По маркировке груза нельзя определить время выдержки.</p>
      <p><strong>Время выдержки для этого комплекта пока не подтверждено.</strong> В памятке для 26 л показана другая крышка. Нужна таблица для «Паромага» на пару с банками 0,5 л Twist-Off. Режимы Wein сюда не переносятся.</p>
      <div class="steam-sources">${canningLink(ref.factory,"Вместимость 26 л · архив фабрики")}${canningLink(ref.catalog,"Каталог фабрики")}${canningLink(ref.base,"Памятка «Заготовщика»")}${canningLink(ref.lid,"Крышка «Паромаг»")}</div>`;
    return;
  }
  if(kit.id!=="wein48"){box.replaceChildren();return;}
  box.innerHTML=`
    <h4>Wein 2, 48 л · до 40 банок</h4>
    <p>Заводские настройки. Блок начинает отсчёт после выхода на заданную температуру.</p>
    <table aria-label="Wein 2, пар, банка 0,5 л Twist-Off">
      <thead><tr><th scope="col">Продукт</th><th scope="col" aria-label="Температура в градусах Цельсия">°C</th><th scope="col" aria-label="Выдержка в минутах"><span class="steam-duration">Выдержка, </span>мин</th></tr></thead>
      <tbody>${weinSteam.map(([name,t,min,warning])=>`<tr><th scope="row">${esc(name)}${warning?`<span class="steam-limit">${esc(warning)}</span>`:""}</th><td>${t}</td><td>${min}</td></tr>`).join("")}</tbody>
    </table>
    <p><strong>100 °C недостаточно для низкокислотных овощей.</strong> Для каждого продукта сверьте состав, тару и обработку с проверенным рецептом. ${canningLink(ref.food,"Памятка CDC")}</p>
    <p>Вместимость для 48 л указана на с. 20. На с. 22 приведён пример двух рядов по 10 без указания модели. Проверьте, сколько банок помещается на подставке с ТЭНом.</p>
    <p>У блока управления есть разные издания руководства. Сверьте настройки на дисплее с инструкцией к вашему блоку.</p>
    <div class="steam-sources">${canningLink(ref.wein+"#page=15","Крышки, с. 15")}${canningLink(ref.wein+"#page=20","Вместимость, с. 20")}${canningLink(ref.wein+"#page=23","Пар, с. 21–23")}${canningLink(ref.control+"#page=5","Блок управления, с. 5–7")}</div>`;
}
function showSteamBatch() {
  const group=el("blSteam"), form=el("batchLogForm");
  group.hidden=!!form.dataset.id || !form.dataset.manual;
  if(group.hidden)return;
  const kit=el("blJar").value===steamJar && el("blMode").value==="Пар" && steamForModel(el("blModel").value);
  showSteamChoice(group,kit,kit?kit.title+". Проверьте поля перед сохранением.":"Выберите аппарат, чтобы заполнить три поля ниже, или введите их вручную.");
}
function setSteamBatch(kit) {
  el("blModel").value=steamModel(kit);
  el("blMode").value="Пар";
  el("blJar").value=steamJar;
}
function chooseSteamBatch(kit) {
  const form=el("batchLogForm");
  if(!kit || !form.dataset.manual || form.dataset.id || !journalDrafts.guard(form))return;
  const model=el("blModel").value.trim(), jar=el("blJar").value.trim(), mode=el("blMode").value.trim();
  if((model && !steamForModel(model) && model!==canningSettings().model || jar && jar!==steamJar || mode && mode!=="Пар") &&
      !confirm("Заменить введённые модель, банку и режим на выбранный аппарат, 0,5 л Twist-Off и пар?"))return;
  setSteamBatch(kit);
  if(form.dataset.estimate)el("blConfirmed").checked=false;
  el("blModel").dispatchEvent(new Event("input",{bubbles:true}));
}

function steamCapacity(kit, saved) {
  const stored=steamForSettings(saved)===kit?saved.capacity:saved["capacity_"+kit.id];
  return canningInput?.capacities?.[kit.id] ?? (String(stored??"").trim() ? stored : String(kit.capacity));
}
function chooseSteamCalculator(kit) {
  if(!kit || canningOwner!==currentMemberId() || !canningCanWrite())return;
  const saved=canningSettings(), shown=shownCanningSettings();
  if(canningBefore!==canningConfig(saved))return canningConflict();
  const previous=steamForSettings(shown);
  if(previous===kit)return;
  if(!previous && hasEquipmentChanges() &&
    !confirm("Заменить несохранённые настройки аппарата? Вес сырья, название партии и сохранённые записи останутся."))return;
  if(previous)(canningInput.capacities??={})[previous.id]=shown.capacity;
  const values={model:steamModel(kit),canner:kit.type,lids:"twist",gauge:"",elevation:saved.elevation,capacity:steamCapacity(kit,saved),jarId:""};
  Object.assign(canningInput.values,values);
  const fields=el("cannerForm").elements;
  for(const key of ["model","canner","lids"])fields[key].value=values[key];
  el("batchForm").elements.capacity.value=values.capacity;
  clearJournalErrors(el("batchForm"),el("batchForm").elements.capacity);
  el("canningForm").elements.jarId.value="";
  el("canningForm").elements.elevation.value=values.elevation;
  for(const input of el("canningForm").querySelectorAll("[name=gauge]"))input.checked=false;
  resetCanningCheck();
}
function showSteamCalculator(s) {
  const group=el("calcSteam");
  if(!group)return;
  const kit=steamForSettings(s);
  const guide=el("guideSteam");
  if(guide.dataset.equipment!==(kit?.id||"")){
    guide.dataset.equipment=kit?.id||"";
    showSteamGuide(kit||steamKits.find(item=>item.id==="wein48"));
  }
  showSteamChoice(group,kit,kit?steamCapacityNote(kit,s.capacity):
    "Выберите аппарат для расчёта или укажите вместимость вручную.");
  showSteamChoice(el("familySteam"),kit,kit?
    (String(s.capacity).trim()?"За загрузку "+s.capacity+" "+plural(Number(s.capacity),"банка","банки","банок")+". ":"")+steamCapacityNote(kit,s.capacity) :
    "Выберите комплект или укажите свой аппарат ниже.");
  el("steamGuideLink").hidden=!kit;
  el("steamSettingsLink").hidden=!hasEquipmentChanges() && canningBefore===canningConfig(canningSettings());
}
function canningEquipmentCheck(s) {
  if(steamForModel(s.model))return {ok:false,reasons:["Для этих комплектов с банкой 0,5 л и крышкой Twist-Off таблицы Mason не применяются."]};
  return cannerValidation(s.canner,s.lids);
}

function shownCanningSettings() {
  const saved=canningSettings();
  return canningInput && canningInput.owner===currentMemberId() ? {...saved,...canningInput.values} : saved;
}
function hasEquipmentChanges() {
  const saved=canningSettings(), shown=shownCanningSettings();
  return equipmentFields.some(k=>String(saved[k])!==String(shown[k]));
}
function stageCanningField(name, value) {
  if(canningOwner!==currentMemberId())return canningConflict();
  if(!canningInput)canningInput={owner:canningOwner,values:{},base:canningBefore};
  canningInput.values[name]=value;
  if(["productId","jarId"].includes(name))clearBatchEstimate();
}
function clearBatchEstimate() {
  if(!canningInput)return;
  for(const name of ["rawKg","perJar","batchName"]) {
    canningInput.values[name]="";
    if(el("batchForm")?.elements[name])el("batchForm").elements[name].value="";
  }
}
function confirmCannerSettings() {
  const saved=canningSettings(), shown=shownCanningSettings();
  if(canningOwner!==currentMemberId() || canningBefore!==canningConfig(saved))return canningConflict();
  const cap=String(shown.capacity).trim(), height=String(shown.elevation).trim();
  if (cap && (!/^\d+$/.test(cap) || !Number.isSafeInteger(Number(cap)) || Number(cap)<1)) {
    JournalNav.select("canning","tools");
    return journalError(el("batchForm").elements.capacity,"Укажите целое число банок за загрузку.");
  }
  if(canningEquipmentCheck(shown).ok && height && (!/^\d+(?:[.,]\d+)?$/.test(height)||parseAmount(height)>8849))
    return journalError(el("canningForm").elements.elevation,"Уточните высоту над уровнем моря.");
  const patch=Object.fromEntries(equipmentFields.map(k=>[k,shown[k]]));
  const kit=steamForSettings(shown);
  if(kit)patch["capacity_"+kit.id]=cap;
  if(!saveCanningSettings({...patch,equipmentRevision:newId("equipment")}))return;
  if(canningInput){
    for(const k of equipmentFields)delete canningInput.values[k];
    canningInput.base=canningBefore;
  }
  const f=el("makerForm");
  if(f&&!f.dataset.editId&&!f.dataset.edited&&!f.dataset.customModel)f.elements.modeModel.value=shown.model;
  resetCanningCheck();
  el("canningSaveStatus").textContent="Настройки аппарата сохранены для всей семьи. Проверьте условия заново.";
  announce("Настройки сохранены для всей семьи.");
}
function updateCannerSave() {
  if(!el("canningSaveStatus"))return;
  const conflict=canningBefore!==canningConfig(canningSettings());
  const dirty=hasEquipmentChanges();
  el("saveCanner").disabled=!dirty||conflict;
  el("revertCanner").hidden=!dirty&&!conflict;
  el("canningSaveStatus").textContent=conflict?"Другая вкладка изменила аппарат. Ваш ввод остался здесь. Сверьте его с настройками семьи." :
    dirty?"Не сохранено. Настройки видны только в этой вкладке.":"Настройки общие для семьи. Продукт, выбор банки и расчёт сырья остаются в этой вкладке.";
  showSteamCalculator(shownCanningSettings());
  refreshCatalogCompatibility();
}
let canningOwner;
const canningDrafts = new Map();
const canningGuide = "https://nchfp.uga.edu/how/can/general-information/using-pressure-canners/";
const canningLink = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
const canningExact = n => Number.isFinite(n) ? n.toLocaleString("ru-RU", { useGrouping:false, maximumSignificantDigits:21 }) : "—";
const canningConfig = settings => JSON.stringify(Object.entries(settings).filter(([k])=>k!=="makerModes"));
function canningDraft() {
  const f = el("makerForm");
  if (!f || (!f.dataset.edited && !f.dataset.editId)) return;
  canningDrafts.set(canningOwner, {data:Object.fromEntries(new FormData(f)), meta:{...f.dataset}, session:f.draftSession});
}
function restoreMakerForm(f) {
  const draft = canningDrafts.get(canningOwner);
  journalDrafts.begin(f,draft?.session);
  if (!draft) return;
  Object.assign(f.dataset, draft.meta);
  for (const [k,v] of Object.entries(draft.data)) f.elements.namedItem(k).value = v;
  makerFormState(f);
}
function makerFormState(f) {
  f.querySelector('[data-act="cancel-maker"]').classList.toggle("hidden", !f.dataset.edited && !f.dataset.editId);
  f.querySelector('[type="submit"]').textContent = f.dataset.editId ? "Сохранить режим" : "Добавить режим";
  f.querySelector('[data-act="cancel-maker"]').textContent = f.dataset.editId ? "Отменить правку" : "Очистить поля";
}
function canningNotice(message) {
  const note = el("canningStatus");
  if (note) note.textContent = message;
  if (typeof announce === "function") announce(message);
}
function canningStorageValid() {
  return bookReadIssues(["canning"]).length===0;
}
function canningCanWrite() {
  if (canningStorageValid()) return true;
  alert("Не удалось прочитать весь журнал. Изменения не сохранены. Проверьте копию книги.");
  return false;
}
function canningTime(previous) {
  const timestamp=Date.parse(previous?.updatedAt);
  return new Date(Number.isFinite(timestamp) && timestamp<8640000000000000 ? Math.max(Date.now(),timestamp+1) : Date.now()).toISOString();
}
function canningConflict() {
  alert("Запись изменилась в другой вкладке. Если вы открыли форму, ваш ввод в ней сохранён. Сверьте изменения перед повторной правкой.");
}
function setBatchUndo(before, after, index, message) {
  const removed = after ? null : readJson(STORAGE_KEYS.tombstones,{})[before.id];
  const record=el("batchJournal")?.querySelector('[data-id="'+CSS.escape(before.id)+'"]')?.closest("li");
  const place=record ? [...record.parentElement.children].indexOf(record) : 0;
  canningUndo = {before, after, index, removed,place,message:before.label+" · "+message};
  el("canningUndo").hidden = false;
  canningNotice(canningUndo.message);
}
function undoCanningBatch() {
  if (!canningUndo || !canningCanWrite()) return;
  const {before,after,index,removed} = canningUndo;
  const data = loadSection("canning");
  const current = data.batches.find(x=>x.id === before.id);
  if (!sameSyncValue(current,after)) return canningConflict();
  const restored = {...before, updatedAt:canningTime(after || before)};
  if (!after) {
    if (!removed || removed!==readJson(STORAGE_KEYS.tombstones,{})[before.id]) return canningConflict();
    restored.restoredFrom=removed;
  } else if (after.left !== before.left && after.stockRevision===before.stockRevision && after.stockChanges) {
    // Такая отмена сама доедет до второго устройства и погасит одно нажатие.
    restored.left=after.left;
    restored.stockChanges=after.stockChanges;
    journalMove(restored,before.left-after.left);
  }
  if (after) data.batches[data.batches.indexOf(current)] = restored;
  else data.batches.splice(index,0,restored);
  if (!saveSection("canning",data)) return;
  canningUndo=null;
  el("canningUndo").hidden=true;
  canningNotice("Предыдущее состояние партии восстановлено.");
  renderBatchJournal();
  const focus=el("batchJournal").querySelector('[data-id="'+CSS.escape(before.id)+'"]:not(:disabled)')||el("journalSection").querySelector("h3");
  focus?.focus({preventScroll:true});
  focus?.scrollIntoView({block:"nearest"});
}


// В старых режимах и партиях не записывали модель. Нельзя приписывать им
// текущую настройку семьи: аппарат мог смениться после создания записи.
function cannerModel(record) {
  return typeof record?.model === "string" ? record.model.trim() : "";
}

function cannerModelLabel(record) {
  const model = cannerModel(record);
  return model ? `Модель «${model}»` : "Модель не указана";
}

function resetMakerForm(form) {
  if(form.draftSession)journalDrafts.forget(form);
  form.reset();
  journalDrafts.begin(form);
  canningDrafts.delete(canningOwner);
  delete form.dataset.edited;
  delete form.dataset.opened;
  delete form.dataset.editId;
  delete form.dataset.customModel;
  form.elements.modeModel.value = canningSettings().model;
  form.querySelector('[type="submit"]').textContent = "Добавить режим";
  form.querySelector('[data-act="cancel-maker"]').classList.add("hidden");
}

function initCanningUi() {
  document.body.insertAdjacentHTML("beforeend", `
<div id="batchModal" class="modal hidden">
  <div class="modal-content modal-narrow">
    <h2 id="batchModalTitle">Записать партию</h2>
    <form id="batchLogForm">
      <p class="hint" id="batchModeLine"></p>
      <p class="hint" id="blEstimate" hidden></p>
      <div id="blManual">
        <label>Название партии<input type="text" id="blProduct" placeholder="Например, морковь" autocomplete="off"></label>
        ${steamChoice("blSteam")}
        <label>Банка<input type="text" id="blJar" placeholder="Объём и крышка"></label>
        <label>Фактический режим, если известен<input type="text" id="blMode" placeholder="Как в вашем журнале"></label>
      </div>
      <label id="batchModelField">Модель автоклава для этой партии
        <input type="text" id="blModel" placeholder="Модель не указана">
      </label>
      <div class="form-row">
        <label>Дата <input type="date" id="blDate" required></label>
        <label>Банок <input type="text" id="blJars" inputmode="numeric" required></label>
        <label>Осталось <input type="text" id="blLeft" inputmode="numeric" placeholder="Все банки"></label>
      </div>
      <label class="checkbox-label" id="blConfirm" hidden><input type="checkbox" id="blConfirmed"> <span>Проверил фактическое количество полных банок</span></label>
      <label>Заметка <textarea id="blNotes" rows="2" placeholder="Что добавили, откуда сырьё"></textarea></label>
      <div class="modal-actions">
        <span class="spacer"></span>
        <button type="button" class="btn btn-secondary" data-close>Отмена</button>
        <button type="submit" class="btn btn-primary">Сохранить</button>
      </div>
    </form>
  </div>
</div>`);
  el("batchLogForm").addEventListener("submit", saveBatchLog);
  el("blSteam").addEventListener("click",e=>{
    const button=e.target.closest("[data-steam]");
    if(button)chooseSteamBatch(steamKits.find(kit=>kit.id===button.dataset.steam));
  });
  el("batchLogForm").addEventListener("input",e=>{
    if(["blJar","blMode","blModel"].includes(e.target.id))showSteamBatch();
    if(["blProduct","blJar"].includes(e.target.id) && el("batchLogForm").dataset.estimate){
      el("blJars").value="";
      el("blLeft").value="";
      showBatchEstimate(null);
    }
    if(e.target.id==="blJars")el("blConfirmed").checked=false;
  });
  el("batchModal").addEventListener("click", e => {
    if (e.target.hasAttribute("data-close")) closeModal(el("batchModal"));
  });
  window.addEventListener("storage", e=>{
    if ((e.key===STORAGE_KEYS.canning || e.key===null) && el("canningResult")) {
      if (!canningStorageValid()) return renderCanningView();
      if(canningBefore!==canningConfig(canningSettings())) resetCanningCheck();
      renderBatchJournal();renderMakerModes();
    }
  });
  el("canningPage").addEventListener("change", onCanningChange);
  el("canningPage").addEventListener("input", onCanningInput);
  el("canningPage").addEventListener("click", onCanningClick);
  el("canningPage").addEventListener("submit", e => {
    if (e.target.id !== "makerForm") return;
    e.preventDefault();
    const f = e.target;
    if (!journalDrafts.guard(f)) return;
    const val = n => f.querySelector(`[name="${n}"]`).value.trim();
    if (!val("product")) return journalError(f.elements.product, "Введите название продукта.");
    if (!val("jar")) return journalError(f.elements.jar, "Введите объём банки.");
    if (!/^\d+(?:[,.]\d+)?$/.test(val("temp"))) return journalError(f.elements.temp,"Введите число в градусах Цельсия. Дробную часть можно отделить запятой.");
    if (!checkJournalNumber(f.elements.temp, { positive: true }) ||
        !checkJournalNumber(f.elements.minutes, { positive: true, integer: true })) return;
    const temp = parseAmount(val("temp"));
    const minutes = parseAmount(val("minutes"));
    if (!canningCanWrite()) return;
    if (!/^\d+$/.test(val("minutes"))) return journalError(f.elements.minutes,"Введите целое число минут.");
    const modes = canningSettings().makerModes;
    const entry = { model: val("modeModel"), product: val("product"), jar: val("jar"), temp, minutes, note: val("note"), video: val("video"), updatedAt: new Date().toISOString() };
    const existing = modes.find(m => m.id === f.dataset.editId);
    if (f.dataset.editId && !existing) return alert("Режим удалён. Отмените правку и проверьте список.");
    if (existing && (!f.dataset.opened || !sameSyncValue(existing,JSON.parse(f.dataset.opened)))) return canningConflict();
    entry.updatedAt=canningTime(existing);
    if (existing) Object.assign(existing, entry);
    else modes.push({ id: newId("mm"), createdBy: currentMemberId(), ...entry });
    if (!saveCanningSettings({ makerModes: modes })) return;
    resetMakerForm(f);
    renderMakerModes();
    const saved=existing||modes.at(-1);
    const row=el("makerModes").querySelector('[data-id="'+CSS.escape(saved.id)+'"]');
    if (row) row.scrollIntoView({block:"center"});
    el("makerStatus").textContent=existing?"Режим обновлён.":"Режим записан.";
  });
  el("canningPage").addEventListener("toggle", e => {
    if (e.target.classList && e.target.classList.contains("safety")) {
      try { localStorage.setItem(SAFETY_OPEN_KEY, e.target.open ? "1" : "0"); } catch {}
    }
  }, true);
}

function canningSettings() {
  const s = loadSection("canning").settings || {};
  const kit=steamForSettings(s);
  // У прежних записей поле может быть пустым. Подстановку видит только
  // расчёт, пока человек сам не сохранит настройки аппарата.
  const stored=kit && !String(s.capacity??"").trim() ? s["capacity_"+kit.id] : s.capacity;
  return {
    productId: s.productId || "",
    jarId: !steamForModel(s.model) && s.jarStandard==="mason" && CANNING_JARS.some(j => j.id === s.jarId) ? s.jarId : "",
    gauge: s.gauge || "",
    elevation: s.elevation ?? "",
    capacity: kit && !String(stored??"").trim() ? String(kit.capacity) : (stored??""),
    ...Object.fromEntries(steamKits.map(({id})=>["capacity_"+id,s["capacity_"+id]??""])),
    rawKg: s.rawKg ?? "",
    perJar: s.perJar ?? "",
    canner: s.canner ?? "",
    lids: s.lids ?? "",
    model: cannerModel(s),
    equipmentRevision:s.equipmentRevision || "",
    makerModes: Array.isArray(s.makerModes) ? s.makerModes : []
  };
}

function saveCanningSettings(patch) {
  const data = loadSection("canning");
  const previous = canningSettings();
  if (!canningCanWrite()) {
    if (el("canningResult")) {
      el("canningResult").replaceChildren();
      el("cannerChecked").checked=false;
    }
    return false;
  }
  const isMode=Object.hasOwn(patch,"makerModes");
  if (!isMode && canningBefore!==canningConfig(previous)) {
    resetCanningCheck();return false;
  }
  data.settings = { ...data.settings, ...patch };
  if (saveSection("canning", data)) {
    if (!isMode) canningBefore=canningConfig(canningSettings());
    return true;
  }
  // При ошибке черновик не пропадает и старое подтверждение не действует.
  if(el("cannerChecked"))resetCanningCheck();
  return false;
}

function safetyOpen() {
  try { return localStorage.getItem(SAFETY_OPEN_KEY) === "1"; } catch { return true; }
}

function renderCanningView() {
  const saved=canningSettings();
  if(canningOwner!==currentMemberId()) {
    canningInput=null;
    canningLinkId="";
    canningLimit=5;
  }
  if(!canningInput)canningInput={owner:currentMemberId(),base:canningConfig(saved),values:{rawKg:"",perJar:"",batchName:""}};
  if(!equipmentFields.some(k=>Object.hasOwn(canningInput.values,k)))canningInput.base=canningConfig(saved);
  const s=shownCanningSettings();
  const groups = [...new Set(CANNING_PRODUCTS.map(p => p.group))];
  const productOptions = groups.map(g => `<optgroup label="${esc(g)}">${CANNING_PRODUCTS.filter(p => p.group === g)
    .map(p => `<option value="${p.id}"${p.id === s.productId ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</optgroup>`).join("");
  const jarOptions = CANNING_JARS.map(j => `<option value="${j.id}"${j.id === s.jarId ? " selected" : ""}>${esc(j.label)}</option>`).join("");

  if (!canningStorageValid()) {
    el("canningPage").innerHTML = '<h2>Автоклав</h2><p class="verdict verdict-stop">Не удалось прочитать весь журнал. Записи сохранены на устройстве. Проверьте доступ к хранилищу и резервную копию.</p>';
    if(typeof JournalNav!=="undefined")JournalNav.draw("canning");
    return;
  }
  canningDraft();
  if (canningOwner !== currentMemberId()) {
    canningFilter="all"; canningSearch="";  canningUndo=null;
    makerOnlyMine=false;
  }
  canningOwner=currentMemberId();
  canningBefore=canningInput.base;
  el("canningPage").innerHTML = `

    <section class="tn-section" id="journalSection">
      <div class="canning-journal-head">
        <h3 tabindex="-1">Журнал партий</h3>
        <button type="button" class="btn btn-primary" data-act="manual-batch">Записать партию</button>
      </div>
      <p class="canning-summary" id="canningSummary"></p>
      <div id="canningTools" class="calc-fields canning-fields">
        <label>Найти партию<input type="search" id="canningSearch" placeholder="Название, аппарат или дата" value="${esc(canningSearch)}"></label>
        <label>Показать<select id="canningFilter">
          <option value="all">Все партии</option>
          <option value="left">Остались банки</option>
          <option value="check">Старше года</option>
          <option value="empty">Закончились</option>
        </select></label>
      </div>
      <div id="canningFeedback">
        <span role="status" id="canningStatus"></span>
        <button type="button" id="canningUndo" class="btn btn-secondary" data-act="undo-batch"${canningUndo?"":" hidden"}>Отменить действие</button>
      </div>
      <div id="batchJournal"></div>
      <p class="hint">Дата и внешний вид банки не гарантируют безопасность. Если есть сомнения в рецепте или обработке, не пробуйте содержимое. ${canningLink("https://www.cdc.gov/botulism/prevention/home-canned-foods.html","Памятка CDC")}</p>
    </section>
    <section class="tn-section" id="batchSection">
      <h3 tabindex="-1">Расчёт банок и загрузок</h3>
      <form class="calc-card" id="batchForm" onsubmit="return false">
        ${steamChoice("calcSteam")}
        <button type="button" class="btn btn-secondary" id="steamGuideLink" data-act="jump" data-for="makerSection" hidden>Открыть инструкцию</button>
        <button type="button" class="btn btn-secondary" id="steamSettingsLink" data-act="jump" data-for="cannerSection" hidden>К настройкам семьи</button>
        <div class="calc-fields">
          <label>Всего сырья, кг<input type="text" inputmode="decimal" name="rawKg" value="${esc(s.rawKg)}" placeholder="Например, 5"></label>
          <label>Сырья на банку, г<input type="text" inputmode="decimal" name="perJar" value="${esc(s.perJar)}" placeholder="По первой банке"></label>
          <label>Банок за загрузку<input type="text" inputmode="numeric" name="capacity" value="${esc(s.capacity)}" placeholder="По инструкции"></label>
        </div>
        <p class="calc-result" id="batchResult" aria-live="polite"></p>
        <p class="hint">Взвесьте сырьё для первой банки. Для обоих весов используйте одинаково подготовленные продукты.</p>
        <div class="calc-fields">
          <label class="span-2">Название партии для журнала<input name="batchName" type="text" placeholder="Например, морковь" value="${esc(s.batchName)}"></label>
        </div>
        <div class="chip-row">
          <button type="button" class="btn btn-primary" data-act="log-batch">Взять из расчёта</button>
          <button type="button" class="btn btn-secondary" data-act="log-manual">Записать вручную</button>
        </div>
      </form>
    </section>
    <section class="tn-section" id="cannerSection">
      <h3 tabindex="-1">Аппарат семьи</h3>
      <p class="hint" id="cannerForRecipe" hidden></p>
      ${steamChoice("familySteam")}
      <div class="chip-row">
        <button type="button" class="btn btn-secondary" data-act="jump" data-for="batchSection">Вместимость и расчёт банок</button>
        <button type="button" class="btn btn-secondary" data-act="jump" data-for="makerSection">Режимы на пару</button>
      </div>
      <p>Таблицы NCHFP относятся к банкам Mason с двухсоставными крышками. Не переносите эти режимы на банки Twist-Off.</p>
      <details class="safety"${safetyOpen() ? " open" : ""}>
        <summary>Безопасность и требования к оборудованию</summary>
        <ul>
          <li>Для низкокислотных консервов, включая мясо, рыбу и большинство овощей, обычной водяной бани недостаточно. Пользуйтесь проверенным рецептом и руководством к аппарату.</li>
          <li>Проверьте исправность оборудования и клапанов. Стрелочный манометр проверяют ежегодно. Если точность не подтверждена, отложите работу.</li>
          <li>Соблюдайте подготовку, состав, размер кусков, способ укладки, заливку и свободное место в банке по первоисточнику. Более густая смесь меняет прогрев.</li>
          <li>При сомнении в режиме, протечке, нарушенной герметичности или вздутии не пробуйте содержимое. ${canningLink(NCHFP_BASE+"general-information/storing-home-canned-foods/","Правила хранения и безопасной утилизации")}</li>
        </ul>
        <p>${canningLink(canningGuide,"Руководство NCHFP")} · ${canningLink(NCHFP_BASE+"general-information/recommended-jars-and-lids/","Банки и крышки")}</p>
      </details>
      <form class="calc-card" id="cannerForm" onsubmit="return false">
        <div class="calc-fields canning-fields">
          <label class="span-2">Тип <select name="canner"><option value="">Выберите тип</option>${Object.entries(CANNER_TYPES).map(([k, v]) => `<option value="${k}"${k === s.canner ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
          <label>Крышки <select name="lids"><option value="">Выберите крышки</option>${Object.entries(LID_TYPES).map(([k, v]) => `<option value="${k}"${k === s.lids ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
          <label>Модель <input type="text" name="model" value="${esc(s.model)}" placeholder="например, «Малиновка-2»"></label>
        </div>
        <p class="hint">Настройки общие для семьи. Сверяйте их перед каждой загрузкой.</p>
      </form>
      <div id="canningCompatibility" role="status"></div>
      <form class="calc-card canning-form" id="canningForm" onsubmit="return false">
        <div class="calc-fields canning-fields">
          <label class="span-2">Продукт <select name="productId"><option value="">Выберите продукт</option>${productOptions}</select></label>
          <label>Банка <select name="jarId"><option value="">Уточните размер Mason</option>${jarOptions}</select></label>
          <label>Высота над морем, м <input type="text" inputmode="decimal" name="elevation" value="${esc(s.elevation)}"></label>
          <fieldset class="gauge-choice span-2">
            <legend>Чем контролируете давление</legend>
            <label class="checkbox-label"><input type="radio" name="gauge" value="weighted"${s.gauge === "weighted" ? " checked" : ""}> грузовой клапан (груз качается)</label>
            <label class="checkbox-label"><input type="radio" name="gauge" value="dial"${s.gauge === "dial" ? " checked" : ""}> стрелочный манометр</label>
          </fieldset>
        </div>
        <div id="cannerGuide"></div>
        <label id="cannerConfirm" class="checkbox-label"><input type="checkbox" id="cannerChecked">
          <span>Сверил рецепт, тару, высоту и тип манометра. Паровой аппарат на плите допускает продувку без накачки воздуха и вмещает на решётке минимум четыре банки по кварте.</span>
        </label>
        <div id="canningResult" aria-live="polite"></div>
      </form>
      <p id="canningSaveStatus" class="hint" role="status"></p>
      <div class="chip-row">
        <button type="button" id="saveCanner" class="btn btn-primary" data-act="save-canner">Сохранить аппарат для семьи</button>
        <button type="button" id="revertCanner" class="btn btn-secondary" data-act="refresh-canner">Вернуть настройки семьи</button>
      </div>
    </section>

    <section class="tn-section" id="makerSection">
      <h3 tabindex="-1">Режимы на пару</h3>
      <details class="steam-manual" id="steamManual" open>
        <summary>Инструкции · 0,5 л Twist-Off</summary>
        ${steamChoice("guideSteam")}
        <div id="steamGuide"></div>
      </details>
      <h4 class="personal-modes">Мои режимы из инструкций</h4>
      <p class="hint">Здесь хранятся записи семьи. Книга не проверяет их безопасность. Перед работой сверьте модель, продукт, тару и все условия с оригиналом инструкции и проверенным рецептом.</p>
      <p id="makerStatus" role="status"></p>
      <div class="chip-row section-filters" id="makerFilters"></div>
      <div id="makerModes"></div>
      <form class="calc-card maker-form" id="makerForm">
        <div class="calc-fields">
          <label class="span-2">Модель из инструкции <input type="text" name="modeModel" value="${esc(saved.model)}" placeholder="Можно указать позже"></label>
          <label class="span-2">Продукт <input type="text" name="product" required placeholder="например, тушёнка из говядины"></label>
          <label>Банка <input type="text" name="jar" required placeholder="0,5 л"></label>
          <label>Температура, °C <input type="text" inputmode="decimal" name="temp" required placeholder="Из инструкции"></label>
          <label>Время выдержки, мин <input type="text" inputmode="numeric" name="minutes" required placeholder="Из инструкции"></label>
          <label class="span-2">Заметка <input type="text" name="note" placeholder="страница инструкции, особые условия"></label>
          <label class="span-2">Видео <input type="text" name="video" autocomplete="off" placeholder="Ссылка на YouTube, Rutube, VK Видео или .mp4"></label>
        </div>
        <button type="submit" class="btn btn-secondary btn-small">Добавить режим</button>
        <button type="button" class="btn btn-secondary btn-small hidden" data-act="cancel-maker">Отменить правку</button>
      </form>
    </section>

    `;
  for(const name of ["calcSteam","familySteam"])el(name).addEventListener("click",event=>{
    const button=event.target.closest("[data-steam]");
    if(button)chooseSteamCalculator(steamKits.find(kit=>kit.id===button.dataset.steam));
  });
  el("guideSteam").addEventListener("click",event=>{
    const button=event.target.closest("[data-steam]");
    if(button)showSteamGuide(steamKits.find(item=>item.id===button.dataset.steam));
  });
  restoreMakerForm(el("makerForm"));
  // Не показываем первый пункт как выбранный при неизвестном значении из файла.
  el("cannerForm").elements.canner.value = s.canner;
  el("cannerForm").elements.lids.value = s.lids;
  el("canningForm").elements.productId.value = s.productId;
  el("canningForm").elements.jarId.value = s.jarId;
  updateCanningResult();
  renderMakerModes();
  renderBatchJournal();
  if (typeof JournalNav !== "undefined") JournalNav.draw("canning");
}

function renderMakerModes() {
  const box = el("makerModes");
  if (!box) return;
  if (!currentMember()) makerOnlyMine = false;
  const filters = el("makerFilters");
  filters.innerHTML = "";
  filters.appendChild(mineChip(makerOnlyMine, value => {
    makerOnlyMine = value;
    renderMakerModes();
  }));
  const mine = currentMemberId();
  const all = canningSettings().makerModes;
  const modes = makerOnlyMine ? all.filter(m => m.createdBy === mine) : all;
  box.innerHTML = modes.length ? `<ul class="bottle-list maker-list">${modes.map(m => `<li class="bottle">
      <div class="bottle-main">
        <span class="bottle-title">${esc(m.product)}</span>
        <div><strong>${esc(cannerModelLabel(m))}</strong></div>
        <span class="stage">семейная запись</span>
        ${authorName(m.createdBy) ? `<span class="stage">добавил(а): ${esc(authorName(m.createdBy))}</span>` : ""}
        <div class="bottle-facts">${esc(m.jar)} · <strong>${esc(canningExact(m.temp))} °C</strong> · <strong>${esc(m.minutes)} мин</strong> выдержки${m.note ? " · " + esc(m.note) : ""}</div>
        ${m.video ? `<details class="maker-video"><summary>Видео</summary><div data-video-for="${esc(m.id)}"></div></details>` : ""}
      </div>
      <div class="bottle-actions">
        <button type="button" class="btn btn-secondary btn-small" data-act="log-maker" data-id="${esc(m.id)}">Записать партию</button>
        <button type="button" class="btn btn-secondary btn-small" data-act="edit-maker" data-id="${esc(m.id)}">Изменить</button>
        <button type="button" class="btn-icon" data-act="del-maker" data-id="${esc(m.id)}" aria-label="Удалить режим" title="Удалить режим">✕</button>
      </div>
    </li>`).join("")}</ul>` : `<p class="hint">${makerOnlyMine ? "Вы пока не добавили своих режимов." : "Пока режимов нет."}</p>`;
  box.querySelectorAll("li").forEach((row,i)=>{row.dataset.record=JSON.stringify(modes[i]);});
  mountVideos(box, id => modes.find(m => m.id === id));
}

function currentCanningMode() {
  const s = shownCanningSettings();
  return canningMode(s.productId, s.jarId, s.gauge, s.elevation);
}
function validatedMode() {
  const s=shownCanningSettings();
  if (canningLinkId && (catalogProduct(canningLinkId)!==s.productId || s.jarId!=="470"))return null;
  if (hasEquipmentChanges() || canningBefore!==canningConfig(canningSettings()) || !el("cannerChecked")?.checked || !canningEquipmentCheck(s).ok) return null;
  const mode = currentCanningMode();
  return mode.ok ? mode : null;
}
function resetCanningCheck() {
  const box=el("cannerChecked");
  if (box) box.checked=false;
  updateCanningResult();
}
function updateCanningResult() {
  const box = el("canningResult");
  if (!box) return;
  const s = shownCanningSettings();
  updateCannerSave();
  const check = canningEquipmentCheck(s);
  const known = s.canner && s.lids;
  const mode = currentCanningMode();
  const product = CANNING_PRODUCTS.find(p=>p.id===s.productId);
  el("canningForm").hidden=!check.ok;
  const linked=canningLinkId && JOURNAL_RECIPES.canning.find(r=>r.id===canningLinkId);
  const mismatch=linked && (!catalogProduct(linked.id) || s.productId!==catalogProduct(linked.id) || s.jarId!=="470");
  el("cannerForRecipe").hidden=!linked;
  el("cannerForRecipe").textContent=linked ? "Карточка · "+linked.title+". "+catalogCompatibility(linked) : "";
  el("cannerConfirm").hidden=!(check.ok && mode.ok) || !!mismatch || hasEquipmentChanges();
  el("cannerGuide").innerHTML=product ? `<p><b>${esc(product.label)}</b> · ${esc(product.pack)}</p>
    <p>${esc(product.note || "")} ${canningLink(NCHFP_BASE+product.path,"Проверить рецепт и таблицу NCHFP")}</p>` : "";
  el("canningCompatibility").innerHTML=steamForSettings(s) ?
    '<p class="hint">Для 0,5 л Twist-Off откройте «Режимы на пару». Таблицы Mason для этого комплекта недоступны.</p>' : check.ok ? "" : known ?
    `<div class="verdict verdict-stop"><strong>Эти таблицы не подходят.</strong>
    <ul>${check.reasons.map(r=>`<li>${esc(r)}</li>`).join("")}</ul>
    <p>Сверьте инструкцию именно вашей модели и проверенный рецепт. Если подходящего режима нет, не консервируйте этот продукт.</p></div>` :
    '<p class="hint">Для доступа к таблицам выберите аппарат и крышки. Расчёт количества банок и журнал доступны всегда.</p>';
  if (canningBefore!==canningConfig(canningSettings())) {
    box.innerHTML="";
    el("canningForm").hidden=true;
    el("canningCompatibility").innerHTML='<p class="verdict verdict-stop">Настройки изменились в другой вкладке. <button class="btn btn-secondary" type="button" data-act="refresh-canner">Обновить настройки</button></p>';
    updateBatchResult();
    return;
  }
  if (!check.ok || !mode.ok || !validatedMode()) {
    box.innerHTML = hasEquipmentChanges() ? '<p class="hint">Сохраните изменения аппарата, затем сверьте условия.</p>' : mismatch ?
      '<p class="hint">Для выбранной карточки нет подтверждённого сочетания продукта и банки.</p>' : check.ok && !mode.ok ? `<p class="hint">${esc(mode.reason)}</p>` : "";
    updateBatchResult();
    return;
  }
  const p = mode.product;
  const reached = s.gauge === "dial" ? `стрелка достигла ${mode.psi} psi` : "грузовой клапан работает так, как указано в инструкции";
  box.innerHTML = `
    <div class="verdict">
      <div class="verdict-main"><span class="verdict-time">${mode.minutes} мин</span> при <span class="verdict-psi">${mode.psi} psi</span></div>
      <p>${esc(mode.jar.label)} · ${esc(s.elevation)} м · ${s.gauge==="dial"?"стрелочный манометр":"грузовой клапан"}</p>
      ${mode.jarNote ? `<p>${esc(mode.jarNote)} ${canningLink("https://nchfp.uga.edu/blog/jar-size-choices-have-you-frustrated","Выбор размера банки")}</p>` : ""}
    </div>
    <p><strong>Сверьтесь с полным рецептом NCHFP.</strong> Отступ от края банки — ${p.headspace===3.2?"3,175 см (1¼ дюйма)":"2,54 см (1 дюйм)"}. ${esc(p.prep || "")}</p>
    <ol class="canning-steps">
      <li>Подготовьте аппарат, воду и банки по инструкции. Продувайте аппарат <strong>10 минут непрерывной струёй пара</strong> до набора давления.</li>
      <li>Отсчёт выдержки начинайте, когда ${reached}. <strong>Если давление опустилось ниже нормы, восстановите его и начните весь отсчёт заново.</strong></li>
      <li>После нагрева дайте аппарату остыть естественно. Не сбрасывайте давление. После полного снижения давления откройте клапан по инструкции к аппарату, выждите 10 минут и откройте крышку от себя. Проверьте герметичность остывших банок через 12–24 часа.</li>
    </ol>
    <p>${canningLink(mode.source,"Полный рецепт NCHFP")} · ${canningLink(canningGuide,"Продувка и охлаждение")}</p>
    <button type="button" class="btn btn-primary" data-act="log-table">Записать партию по таблице</button>`;
  updateBatchResult();
}
function currentBatch() {
  const s=shownCanningSettings();
  if (!String(s.rawKg).trim() || !String(s.perJar).trim()) return {error:"Укажите общий вес сырья и вес на одну банку."};
  const capacity=String(s.capacity).trim();
  if (capacity && !/^\d+$/.test(capacity)) return {error:"Укажите целое число банок за загрузку."};
  const r=canningBatch(parseAmount(s.rawKg),parseAmount(s.perJar),capacity||1);
  if (!capacity && !r.error) r.loads=null;
  return r;
}
function updateBatchResult() {
  const out=el("batchResult");
  if (!out) return;
  const transfer=el("batchForm").querySelector('[data-act="log-batch"]');
  transfer.disabled=true;
  if (!canningStorageValid() || canningBefore!==canningConfig(canningSettings())) {
    out.innerHTML='Настройки изменились. <button class="btn btn-secondary" type="button" data-act="refresh-canner">Обновить расчёт</button>';
    return;
  }
  const r=currentBatch();
  if (r.error) {out.textContent=r.error;return;}
  const weight = r.remainder>0 && r.remainder<0.01 ? "меньше 0,01" : r.remainder.toLocaleString("ru-RU",{maximumFractionDigits:2});
  const loads = r.loads ? ` · ${r.loads} ${plural(r.loads,"загрузка","загрузки","загрузок")}${r.loads>1?" (в последней "+r.lastLoad+")":""}` : "";
  const name=String(shownCanningSettings().batchName||"").trim();
  transfer.disabled=!(r.complete>0 && name);
  out.innerHTML=`Подготовить тару · <strong>${r.jars} ${plural(r.jars,"банку","банки","банок")}</strong>${loads}.
    <br>Полных банок по расчёту · <strong>${r.complete}</strong>. Остаток · ${weight} г.
    ${r.remainder>0?"Остаток не входит в число полных банок. Сверьте заполнение с рецептом.":""}
    ${!r.loads?"Укажите вместимость, чтобы рассчитать загрузки.":""}
    ${!name && r.complete>0?"Для переноса укажите название партии.":""}`;
}

// --- Журнал партий ---

function validCanningCounts(b) {
  return Number.isSafeInteger(b.jars) && Number.isSafeInteger(b.left) && b.jars>0 && b.left>=0 && b.left<=b.jars;
}
function renderBatchJournal() {
  const box=el("batchJournal");
  if (!box || !canningStorageValid()) return;
  const feedback=el("canningFeedback");
  if(feedback.parentElement!==box.parentElement)box.before(feedback);
  if(canningUndo)el("canningStatus").textContent=canningUndo.message;
  const all=[...loadSection("canning").batches].reverse().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const today=todayIso();
  const valid=all.filter(validCanningCounts);
  const remaining=valid.reduce((sum,b)=>sum+b.left,0);
  const status=el("canningSummary");
  el("canningTools").hidden=!all.length;
  if(!all.length)el("canningSummary").textContent="";
  el("canningFilter").value=canningFilter;
  if (!all.length) {
    status.textContent="В запасе 0 банок";
    box.innerHTML='<p>В журнале пока пусто. Запишите первую партию, укажите, сколько банок осталось. Позже нажимайте «−», когда берёте банку, или «+», когда возвращаете.</p>';
    return;
  }
  const normalized=v=>String(v??"").toLowerCase().replace(/ё/g,"е");
  const words=normalized(canningSearch).split(/\s+/).filter(Boolean);
  function stale(b) {
    const year=addMonths(b.date,12);
    return year && today>year && b.left>0;
  }
  const matched=all.filter(b=>{
    if (canningFilter==="check" && !stale(b)) return false;
    if (canningFilter==="left" && !(b.left>0)) return false;
    if (canningFilter==="empty" && b.left!==0) return false;
    return journalIncludes(b, canningSearch, "batch");
  });
  const visible=matched.slice(0,canningLimit);
  const bad=all.length-valid.length;
  const found=matched.filter(validCanningCounts).reduce((n,b)=>n+b.left,0);
  const jars=n=>n+" "+plural(n,"банка","банки","банок");
  status.textContent=(canningSearch || canningFilter!=="all" ?
    "По фильтру "+jars(found)+" · "+matched.length+" "+plural(matched.length,"партия","партии","партий")+". Всего " : "В запасе ")+
    jars(remaining)+" · всего партий "+all.length+(bad?" · проверьте количество в записях ("+bad+")":"");
  if (!matched.length) {
    box.innerHTML='<p>Совпадений нет.</p><button class="btn btn-secondary" type="button" data-act="clear-search">Показать все партии</button>';
    return;
  }
  box.innerHTML = `<ul class="bottle-list">${visible.map(b => {
    const ready=validCanningCounts(b);
    const date=addMonths(b.date,12)?ruDate(b.date):"Проверьте дату";
    const context=esc(b.label+" от "+date);
    return `<li class="bottle${b.left===0?" bottle-finished":""}">
      <div class="bottle-main">
        <span class="bottle-title">${esc(b.label || "Без названия")}</span>
        ${stale(b)?'<span class="stage stage-strain-due">Старше года</span>':""}
        ${b.left===0?'<span class="stage">Закончилась</span>':""}
        <div class="bottle-facts">${esc(date)}${b.jarLabel?" · "+esc(b.jarLabel):""}</div>
        <div class="bottle-facts">${esc(cannerModelLabel(b))}</div>
        ${b.mode?`<div class="bottle-facts">Записанный режим · ${esc(b.mode)}</div>`:""}
        ${b.sourceType==="nchfp"?`<div class="bottle-facts">NCHFP · ${esc(b.elevation)} м · ${b.gauge==="dial"?"стрелочный манометр":"грузовой клапан"}</div>`:""}
        ${b.instructionNote?`<div class="bottle-facts">${esc(b.instructionNote)}</div>`:""}
        ${b.notes?`<div class="bottle-notes">${esc(b.notes)}</div>`:""}
      </div>
      <div class="bottle-actions">
        ${ready?`<span class="jar-counter">
          <button type="button" class="btn-icon" data-act="jar-minus" data-id="${esc(b.id)}" aria-label="Взяли банку, ${context}"${b.left<=0?" disabled":""}>−</button>
          <span>${b.left} из ${b.jars}</span>
          <button type="button" class="btn-icon" data-act="jar-plus" data-id="${esc(b.id)}" aria-label="Вернули банку, ${context}"${b.left>=b.jars?" disabled":""}>+</button>
        </span>`:"<strong>Уточните остаток</strong>"}
        <button type="button" class="btn ${visible[0]===b?"btn-primary":"btn-secondary"} repeat-batch" data-act="repeat-batch" data-id="${esc(b.id)}" aria-label="Повторить партию, ${context}">Повторить партию</button>
        <div class="canning-actions">
          <button type="button" class="btn btn-secondary" aria-label="Изменить партию, ${context}" data-act="edit-batch" data-id="${esc(b.id)}">Изменить</button>
          <button type="button" class="btn btn-secondary" data-act="del-batch" data-id="${esc(b.id)}" aria-label="Удалить запись, ${context}">Удалить</button>
        </div>
      </div>
    </li>`;
  }).join("")}</ul>` + (matched.length>5?`<button type="button" class="btn btn-secondary" data-act="all-batches" data-more="${matched.length>visible.length}">${matched.length>visible.length?"Показать ещё · осталось "+(matched.length-visible.length):"Свернуть список"}</button>`:"");
  const shown=box.querySelectorAll("li");
  shown.forEach((row,i)=>{row.dataset.record=JSON.stringify(visible[i]);});
  if(canningUndo) {
    const row=shown[visible.findIndex(b=>b.id===canningUndo.before.id)];
    if(row) (row.querySelector(".jar-counter")||row.querySelector(".bottle-main")).after(feedback);
    else if(shown.length) {
      const holder=document.createElement("li");
      holder.className="canning-detached-undo";
      holder.append(feedback);
      if(canningUndo.place>=shown.length)shown[shown.length-1].after(holder);
      else shown[canningUndo.place].before(holder);
    }
  }
}
// Журнал хранит снимок записи. Позднейшее изменение режима или модели
// в общих настройках не должно менять уже занесённые партии.
function batchSource(maker) {
  if (maker) return {
    sourceType:"maker", makerId:maker.id, instructionNote:maker.note||"",
    model: cannerModel(maker),
    productId: null,
    label: maker.product,
    jarLabel: maker.jar,
    mode: `${canningExact(maker.temp)} °C, ${maker.minutes} мин (из семейной записи)`
  };
  const mode = validatedMode();
  if (!mode) return null;
  return {
    sourceType:"nchfp", gauge:canningSettings().gauge, elevation:canningSettings().elevation,
    model: canningSettings().model,
    productId: mode.product.id,
    label: mode.product.label,
    jarLabel: mode.jar.label,
    mode: `${mode.minutes} мин при ${mode.psi} psi`
  };
}

function openBatchLog(batch, maker, action) {
  const manual = !!action || batch?.sourceType==="manual";
  const repeat = typeof action==="object" && action?.repeat;
  const catalog = action?.recipe;
  const source = batch || (manual ? {sourceType:"manual",model:canningSettings().model} : batchSource(maker));
  if (!source) return;
  const form = el("batchLogForm");
  form.reset();
  form.dataset.id = batch ? batch.id : "";
  form.dataset.maker = maker ? maker.id : "";
  form.dataset.source = JSON.stringify(source);
  form.dataset.repeat=repeat?.id||"";
  form.dataset.catalogId=catalog?.id||"";
  showBatchEstimate(null);
  form.dataset.manual = manual?"1":"";
  el("blManual").hidden=!manual;
  el("blProduct").required=manual;
  el("blProduct").value=manual && batch?source.label:"";
  el("blJar").value=manual && batch?source.jarLabel:"";
  el("blMode").value=manual && batch?source.mode:"";
  el("blDate").max=todayIso();
  el("blLeft").required=!!batch;
  el("batchModalTitle").textContent = batch ? "Изменить запись" : "Записать партию";
  el("batchModeLine").textContent = manual ? "Запись о готовой партии. Сохранение не подтверждает безопасность режима." : `${source.label} · ${source.jarLabel} · ${source.mode}` +
    (batch ? "" : ` · ${cannerModelLabel(source)}`);
  el("batchModelField").classList.toggle("hidden", !batch && !manual);
  el("blModel").value = cannerModel(source);
  el("blDate").value = batch ? batch.date : todayIso();
  if (batch) {
    el("blJars").value = batch.jars;
    el("blLeft").value = batch.left;
    el("blNotes").value = batch.notes || "";
    if(batch.estimate)showBatchEstimate(batch.estimate);
  } else if(repeat || catalog) {
    el("blProduct").value=repeat?.label||catalog?.title||"";
    el("blModel").value="";
    el("blDate").value="";
    el("batchModalTitle").textContent=repeat?"Повторить партию":"Записать готовую партию";
    el("batchModeLine").textContent="Перенесено только название. Заново укажите дату и фактическое количество банок. Режим не переносится.";
  } else if(action==="count"){
    const input=shownCanningSettings();
    const result=currentBatch();
    if(!(result.complete>0) || !String(input.batchName||"").trim())return;
    const estimate={label:input.batchName.trim(),kg:input.rawKg,perJar:input.perJar,complete:result.complete};
    const kit=steamForSettings(input);
    el("blModel").value=cannerModel(input);
    if(kit)setSteamBatch(kit);
    el("blProduct").value=estimate.label;
    el("blJars").value=estimate.complete;
    showBatchEstimate(estimate);
  }
  showSteamBatch();
  journalDrafts.begin(form);
  openModal(el("batchModal"));
  if(repeat || catalog || action==="count")journalDrafts.write(form,true);
}

function saveBatchLog(e) {
  e.preventDefault();
  const form = el("batchLogForm");
  if (!canningCanWrite() || !journalDrafts.guard(form)) return;
  const manual = !!form.dataset.manual;
  if (manual && !el("blProduct").value.trim()) return journalError(el("blProduct"),"Укажите название партии.");
  if (el("blDate").value>todayIso() || !addMonths(el("blDate").value, 12)) return journalError(el("blDate"), "Проверьте дату партии.");
  for (const id of ["blJars","blLeft"]) {
    const f=el(id);
    if ((f.required || f.value.trim()) && !/^\d+$/.test(f.value.trim())) return journalError(f,"Введите целое число банок.");
  }
  if (!checkJournalNumber(el("blJars"), { positive: true, integer: true })) return;
  const jars = parseAmount(el("blJars").value);
  if (!checkJournalNumber(el("blLeft"), { integer: true, max: jars })) return;
  const leftRaw = el("blLeft").value.trim();
  const left = leftRaw === "" ? jars : parseAmount(leftRaw);
  const data = loadSection("canning");
  const existing = data.batches.find(b => b.id === form.dataset.id);
  const maker = canningSettings().makerModes.find(m => m.id === form.dataset.maker);
  if ((form.dataset.id && !existing) || (form.dataset.maker && !maker)) {
    return alert("Запись удалена. Закройте форму и проверьте журнал.");
  }
  if(form.dataset.estimate && !el("blConfirmed").checked)return journalError(el("blConfirmed"),"Сверьте число полных банок с фактическим выходом.");
  const fields = {date:el("blDate").value,jars,left,notes:el("blNotes").value.trim(),updatedAt:canningTime(existing)};
  if(form.dataset.estimate)fields.estimate=JSON.parse(form.dataset.estimate);
  if (manual) Object.assign(fields,{sourceType:"manual",productId:null,label:el("blProduct").value.trim(),
    jarLabel:el("blJar").value.trim(),mode:el("blMode").value.trim(),model:el("blModel").value.trim()});
  if (existing) {
    if (!sameSyncValue(existing,JSON.parse(form.dataset.source))) return canningConflict();
    if (existing.jars!==jars || existing.left!==left) {
      existing.stockRevision=newId("balance");
      delete existing.stockChanges;
    }
    if(!form.dataset.estimate)delete existing.estimate;
    Object.assign(existing, fields, { model: el("blModel").value.trim() });
  } else {
    const source = manual?{}:batchSource(maker);
    if (!manual && (!source || !sameSyncValue(source,JSON.parse(form.dataset.source)))) {
      return alert("Модель или режим изменились. Закройте форму и проверьте запись.");
    }
    data.batches.push({ id: newId("cb"), ...source, ...fields });
  }
  if (!saveSection("canning", data)) return;
  journalDrafts.forget(form);
  closeModal(el("batchModal"), true);
  JournalNav.select("canning","journal",{push:false,reset:true});
  if (existing) setBatchUndo(JSON.parse(form.dataset.source),existing,data.batches.indexOf(existing),"Изменения сохранены.");
  else {
    canningUndo=null;el("canningUndo").hidden=true;
    canningSearch=""; el("canningSearch").value=""; canningFilter="all";
    canningNotice("Партия добавлена в журнал.");
  }
  const id=(existing||data.batches.at(-1)).id;
  renderBatchJournal();
  const button=()=>el("batchJournal").querySelector('[data-act="edit-batch"][data-id="'+CSS.escape(id)+'"]');
  if(!button()) {
    const ordered=[...data.batches].reverse().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    canningLimit=Math.max(canningLimit,ordered.findIndex(x=>x.id===id)+1);
    renderBatchJournal();
  }
  const target=button()||el("journalSection").querySelector("h3");
  el("batchModal")._opener=target;
  target.scrollIntoView({block:"center"});
}

// --- События ---

function onCanningChange(e) {
  if (e.target.id==="canningFilter") {canningFilter=e.target.value;canningLimit=5;return renderBatchJournal();}
  if (e.target.id==="cannerChecked") return updateCanningResult();
  if(!e.target.closest("#cannerForm, #canningForm"))return;
  const name=e.target.name;
  if(!["canner","lids","productId","jarId","gauge"].includes(name))return;
  if(name==="productId" && e.target.value!==catalogProduct(canningLinkId))canningLinkId="";
  stageCanningField(name,e.target.value);
  resetCanningCheck();
}
function onCanningInput(e) {
  if(e.target.id==="canningSearch"){canningSearch=e.target.value;canningLimit=5;return renderBatchJournal();}
  const name=e.target.name;
  if(e.target.closest("#makerForm")){
    e.target.form.dataset.edited="1";
    if(name==="modeModel")e.target.form.dataset.customModel="1";
    makerFormState(e.target.form);
    return;
  }
  if(!["model","elevation","rawKg","perJar","capacity","batchName"].includes(name))return;
  clearJournalErrors(e.target.form,e.target);
  stageCanningField(name,e.target.value);
  if(equipmentFields.includes(name))resetCanningCheck();
  else updateBatchResult();
}

function onCanningClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  if (btn.dataset.act==="jump") {
    const target=el(btn.dataset.for);
    const panel={batchSection:"tools",makerSection:"modes",cannerSection:"equipment"}[btn.dataset.for];
    if(!panel || !target)return;
    if(panel==="modes"){
      el("steamManual").open=true;
      showSteamGuide(steamForSettings(shownCanningSettings()));
    }
    JournalNav.select("canning",panel,{reset:true});
    target.querySelector("h3").focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
    return;
  }
  if (btn.dataset.act==="refresh-canner") {
    if(hasEquipmentChanges() && !confirm("Вернуть сохранённые настройки семьи? Незавершённый ввод аппарата будет сброшен. Режимы и партии сохранятся."))return;
    canningInput=null;
    canningLinkId="";
    renderCanningView();
    el("cannerSection").querySelector("h3").focus();
    return;
  }
  if (btn.dataset.act==="save-canner")return confirmCannerSettings();
  if (btn.dataset.act==="clear-search") {
    canningSearch=""; canningFilter="all"; canningLimit=5; el("canningSearch").value="";
    renderBatchJournal(); el("canningSearch").focus(); return;
  }
  if (btn.dataset.act==="all-batches") {
    const previous=canningLimit;
    canningLimit=btn.dataset.more==="true"?canningLimit+10:5;
    renderBatchJournal();
    if(canningLimit===5)el("journalSection").querySelector("h3").focus();
    else el("batchJournal").querySelectorAll("li")[previous]?.querySelector("button:not(:disabled)")?.focus();
    return;
  }
  if (btn.dataset.act==="undo-batch") return undoCanningBatch();
  if (!canningCanWrite()) return;
  if (["manual-batch","log-manual"].includes(btn.dataset.act)) return openBatchLog(null,null,"manual");
  if (btn.dataset.act==="log-batch") return openBatchLog(null,null,"count");
  if (btn.dataset.act==="log-table") return openBatchLog();
  const data = loadSection("canning");
  const b = data.batches.find(x => x.id === btn.dataset.id);
  if (btn.dataset.id) {
    const row=btn.closest("li");
    const value=btn.closest("#makerModes")?canningSettings().makerModes.find(m=>m.id===btn.dataset.id):b;
    if (row && (!row.dataset.record || !sameSyncValue(value,JSON.parse(row.dataset.record)))) {
      renderMakerModes();renderBatchJournal();return canningConflict();
    }
  }
  if (btn.dataset.act === "del-maker") {
    const modes = canningSettings().makerModes;
    const m = modes.find(x => x.id === btn.dataset.id);
    if (!m || !confirm(`Удалить режим «${m.product}, ${m.jar}»? ${cannerModelLabel(m)}.`)) return;
    if (!canningCanWrite() || JSON.stringify(modes)!==JSON.stringify(canningSettings().makerModes)) return canningConflict();
    if (!saveCanningSettings({ makerModes: modes.filter(x => x.id !== m.id) })) return;
    const form = el("makerForm");
    if (form.dataset.editId === m.id) resetMakerForm(form);
    return renderMakerModes();
  }
  if (btn.dataset.act === "cancel-maker") {
    const f=el("makerForm");
    if (!f.dataset.edited || confirm("Сбросить ввод без сохранения?")) resetMakerForm(f);
    return;
  }
  if (btn.dataset.act === "edit-maker") {
    const m = canningSettings().makerModes.find(x => x.id === btn.dataset.id);
    const f = el("makerForm");
    if (!m) return;
    if (f.dataset.edited && !confirm("Открыть другой режим и сбросить ввод в форме?")) return;
    resetMakerForm(f);
    f.dataset.opened=JSON.stringify(m);
    f.elements.modeModel.value = cannerModel(m);
    ["product", "jar", "note", "video"].forEach(n => { f.querySelector(`[name="${n}"]`).value = m[n] || ""; });
    f.querySelector('[name="temp"]').value = canningExact(m.temp);
    f.querySelector('[name="minutes"]').value = m.minutes;
    f.dataset.editId = m.id;
    f.querySelector('[type="submit"]').textContent = "Сохранить режим";
    f.querySelector('[data-act="cancel-maker"]').classList.remove("hidden");
    f.scrollIntoView({ block: "nearest" });
    f.elements.modeModel.focus();
    return;
  }
  if (btn.dataset.act === "log-maker") {
    const m = canningSettings().makerModes.find(x => x.id === btn.dataset.id);
    return m && openBatchLog(null, m);
  }

  let before, after;
  const index=data.batches.indexOf(b);
  switch (btn.dataset.act) {
    case "repeat-batch": return b && openBatchLog(null,null,{repeat:b});
    case "edit-batch": return b && openBatchLog(b);
    case "jar-minus":
    case "jar-plus":
      if (!b || !validCanningCounts(b)) return;
      before=structuredClone(b);
      const direction=btn.dataset.act==="jar-plus"?1:-1;
      if (b.left+direction<0 || b.left+direction>b.jars) return;
      journalMove(b,direction);
      b.updatedAt=canningTime(before);
      after=b;
      break;
    case "del-batch":
      if (!b || !confirm(`Удалить запись «${b.label}» от ${ruDate(String(b.date||""))}?`)) return;
      if (!canningCanWrite() || JSON.stringify(data)!==JSON.stringify(loadSection("canning"))) return canningConflict();
      before=b;
      data.batches.splice(index,1);
      break;
    default: return;
  }
  if (!saveSection("canning",data)) return;
  setBatchUndo(before,after,index,after?`Осталось ${b.left} из ${b.jars}.`:"Запись удалена.");
  renderBatchJournal();
  const selector=`[data-id="${CSS.escape(btn.dataset.id)}"]:not(:disabled)`;
  const again=el("batchJournal").querySelector(selector+`[data-act="${btn.dataset.act}"]`) ||
    el("batchJournal").querySelector(selector) || el("canningUndo");
  again.focus({preventScroll:true});
  const undo=el("canningUndo");
  const bounds=undo.getBoundingClientRect();
  const bottom=el("tabBar")?.offsetHeight||0;
  if(!after || bounds.bottom>innerHeight-bottom-4 || bounds.top<110)undo.scrollIntoView({block:"center"});
}

function showBatchEstimate(value) {
  const box=el("blEstimate");
  el("batchLogForm").dataset.estimate=value?JSON.stringify(value):"";
  box.hidden=el("blConfirm").hidden=!value;
  el("blConfirmed").checked=false;
  el("blConfirmed").required=!!value;
  box.textContent=value?"Из расчёта «"+value.label+"» · "+value.kg+" кг, по "+value.perJar+" г. Полных банок по расчёту "+value.complete+". Уточните фактический выход.":"";
}

// Сопоставление проверяем и по идентификатору, и по ссылке. В одной
// публикации может быть несколько строк, в частности птица с костью и без.
const catalogProducts = {
  "can-beef-broth-chunks":"meat-chunks", "can-beef-meatballs":"meat-ground", "can-chicken-hot":"chicken-boneless",
  "can-beef-stock":"meat-stock", "can-poultry-stock":"poultry-stock", "can-salmon-plain":"fish",
  "can-dry-beans":"dry-beans", "can-snap-beans":"green-beans", "can-beets":"beets", "can-carrots":"carrots",
  "can-corn":"corn", "can-vegetable-mix":"mixed-veg", "can-mushrooms":"mushrooms", "can-green-peas":"peas",
  "can-sweet-peppers":"peppers", "can-potatoes":"potatoes", "can-pumpkin":"pumpkin"
};
function catalogProduct(id) {
  if(!id || !Object.hasOwn(catalogProducts,id))return "";
  const record=JOURNAL_RECIPES.canning.find(r=>r.id===id);
  const product=CANNING_PRODUCTS.find(p=>p.id===catalogProducts[id]);
  return product && record?.url===NCHFP_BASE+product.path ? product.id : "";
}
function catalogCompatibility(r) {
  const s=shownCanningSettings();
  const apparatus= (s.model || "Аппарат семьи")+" · ";
  if(canningBefore!==canningConfig(canningSettings()))return "Настройки семьи изменились. Сверьте аппарат заново.";
  if(!catalogProduct(r.id))return apparatus+"в книге нет таблицы для этой карточки. Доступна ручная запись.";
  if(!s.canner || !s.lids)return apparatus+"оборудование ещё не проверено.";
  if(steamForSettings(s))return apparatus+"пар, 0,5 л Twist-Off. Режимы Mason не подходят. Доступны расчёт банок и журнал.";
  if(!canningEquipmentCheck(s).ok)return apparatus+"эта методика не подходит для выбранного аппарата или крышек.";
  if(hasEquipmentChanges())return apparatus+"есть несохранённые изменения. Проверьте настройки.";
  if(s.jarId!=="470")return apparatus+"сверьте тару. Карточка относится только к банке Mason в одну пинту США.";
  if(canningLinkId!==r.id || !validatedMode())return apparatus+"сверьте продукт, тару и условия по источнику.";
  return apparatus+"условия сверены вами для этой карточки. Таблица доступна в расчётах.";
}
function refreshCatalogCompatibility() {
  for(const note of document.querySelectorAll("[data-compatibility]")){
    const r=JOURNAL_RECIPES.canning.find(row=>row.id===note.dataset.compatibility);
    if(r)note.textContent=catalogCompatibility(r);
  }
}
function checkCatalogCanner(r) {
  if(!el("canningForm") || !canningCanWrite())return;
  canningLinkId=r.id;
  const productId=catalogProduct(r.id);
  if(canningInput){
    clearBatchEstimate();
    canningInput.values.productId=productId;
    el("canningForm").elements.productId.value=productId;
  }
  resetCanningCheck();
  JournalNav.select("canning","equipment",{reset:true});
  tnFocus(el("cannerSection").querySelector("h3"));
}
