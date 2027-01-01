/* Семейное недельное меню. Черновик и индивидуальные ограничения остаются
   в отдельном локальном разделе weeklyStore до утверждения плана. */
const weeklyPlannerUi = (() => {
  'use strict';

  const MEALS = { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин', snack: 'Перекус' };
  const NUTRIENTS = { kcal: 'ккал', protein: 'Белки, г', fat: 'Жиры, г', carbs: 'Углеводы, г', fiber: 'Пищевые волокна, г' };
  const STEPS = ['Участники и дни', 'Ограничения', 'Предпочтения', 'Готовка и покупки', 'Проверка'];
  const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const DEVICES = ['плита', 'духовка', 'мультиварка', 'пароварка', 'блендер', 'микроволновка', 'гриль'];
  const ALLERGENS = ['молоко', 'яйца', 'рыба', 'арахис', 'орехи', 'соя', 'пшеница', 'глютен', 'кунжут', 'ракообразные', 'моллюски', 'сельдерей', 'горчица'];
  const MEDICAL_TAGS = ['крона: ремиссия', 'крона: обострение', 'крона: восстановление', 'крона: стриктуры', 'крона: щадящая текстура', 'крона: низкая клетчатка'];
  const DEFAULT_PREFS = { priority: 'balanced', maxRepeats: 2, repeatStrict: false, batchCooking: false, maxLeftoverDays: 1,
    batchMeals: ['lunch', 'dinner'], activeMinutes: null, totalMinutes: null, weekendActiveMinutes: null, weekendTotalMinutes: null,
    timeStrict: false, devices: [], cookDays: [0, 1, 2, 3, 4, 5, 6], shoppingDays: [0], budget: null,
    budgetStrict: false, requiredRecipes: [], preferTags: [], avoidRecipes: [], familyMeals: true, useFavorites: true, useFeedback: true };
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const copy = value => JSON.parse(JSON.stringify(value));
  const rid = prefix => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const decimals = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const fmt = number => !Number.isFinite(number) ? '—' : number > 0 && number < 0.1 ? '<0,1' : decimals.format(number);
  const dateString = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const localDate = date => new Date(`${date}T12:00:00`);
  const dateOffset = (date, offset) => { const result = localDate(date); result.setDate(result.getDate() + offset); return dateString(result); };
  const today = () => dateString(new Date());
  const nextMonday = () => { const d = new Date(); return dateOffset(dateString(d), 7 - (d.getDay() + 6) % 7); };
  const dayLabel = (date, long = false) => new Intl.DateTimeFormat('ru-RU', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'numeric' }).format(localDate(date));
  const rangeLabel = date => `${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(localDate(date))} — ${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(localDate(dateOffset(date, 6)))}`;

  let root, mode = 'home', step = 0, answers = null, plan = null, tab = 'schedule', dayIndex = 0, editor = null;
  let notice = '', error = false, autoSaving = false, busy = false, lastApprovedId = null, shoppingDay = 'all';
  let comparison = null, storageBlocked = false, baseRevision = null;
  const revisionOf = p => p && typeof weeklyStore.revision==='function' ? weeklyStore.revision(p) : p?.updatedAt||null;
  const getRecipes = () => typeof recipes !== 'undefined' ? recipes : typeof loadRecipes === 'function' ? loadRecipes() : [];
  const profiles = () => typeof loadProfiles === 'function' ? loadProfiles() : { members: [], favorites: {} };
  const shared = () => weeklyStore.getState();
  const local = () => weeklyStore.getPrivate();
  const path = value => esc(JSON.stringify(value));
  const action = (label, name, data = {}, opts = {}) => `<button type="button" class="btn wp-button ${opts.primary ? 'btn-primary' : opts.danger ? 'btn-danger' : 'btn-secondary'}${opts.small ? ' wp-small' : ''}" data-action="${esc(name)}"${Object.entries(data).map(([k,v]) => ` data-${k}="${esc(v)}"`).join('')}${opts.disabled ? ' disabled' : ''}${opts.pressed !== undefined ? ` aria-pressed="${opts.pressed}"` : ''}${opts.aria ? ` aria-label="${esc(opts.aria)}"` : ''}>${esc(label)}</button>`;
  const check = (label, checked, field, option, type = 'string', attrs = '') => `<label class="wp-choice"><input type="checkbox" ${checked ? 'checked' : ''} data-path="${path(field)}"${option !== undefined ? ` data-option="${esc(option)}" data-type="${type}"` : ''} ${attrs}><span>${esc(label)}</span></label>`;
  const input = (label, field, value, options = {}) => `<label class="wp-field"><span>${esc(label)}</span><input type="${options.type || 'text'}" data-path="${path(field)}" value="${esc(value ?? '')}"${options.type === 'number' ? ' data-number' : ''}${options.min !== undefined ? ` min="${options.min}"` : ''}${options.max !== undefined ? ` max="${options.max}"` : ''}${options.step ? ` step="${options.step}"` : ''}${options.placeholder ? ` placeholder="${esc(options.placeholder)}"` : ''} ${options.extra || ''}></label>`;
  const select = (label, field, value, options, numeric = false) => `<label class="wp-field"><span>${esc(label)}</span><select data-path="${path(field)}"${numeric ? ' data-number' : ''}>${options.map(([id,text]) => `<option value="${esc(id)}"${String(value) === String(id) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  const lines = (label, field, values, placeholder = '') => `<label class="wp-field"><span>${esc(label)}</span><textarea rows="2" data-path="${path(field)}" data-lines placeholder="${esc(placeholder)}">${esc((values || []).join(', '))}</textarea></label>`;
  const info = text => `<p class="wp-note">${esc(text)}</p>`;
  const title = text => `<h3>${esc(text)}</h3>`;
  const section = (heading, content, klass = '') => `<section class="wp-section ${klass}">${heading ? title(heading) : ''}${content}</section>`;
  const details = (summary, content, open = false) => `<details class="wp-details"${open ? ' open' : ''}><summary>${esc(summary)}</summary><div class="wp-details-content">${content}</div></details>`;
  const recipesSorted = () => getRecipes().slice().sort((a,b) => a.title.localeCompare(b.title,'ru'));
  const recipeTitle = id => getRecipes().find(recipe => recipe.id === id)?.title || id;
  const recipeSelect = (selected = '', subset = recipesSorted()) => `<option value="">Выберите рецепт</option>${subset.map(recipe => `<option value="${esc(recipe.id || recipe.recipeId)}"${selected === (recipe.id || recipe.recipeId) ? ' selected' : ''}>${esc(recipe.title || recipe.recipeTitle)}</option>`).join('')}`;
  const selectedRecipePicker = (label, field, list, options = recipesSorted()) => `<div class="wp-picker"><label class="wp-field"><span>${esc(label)}</span><select data-add-recipe="${path(field)}">${recipeSelect('', options.filter(item => !(list || []).includes(item.id || item.recipeId)))}</select></label>${(list || []).length ? `<ul class="wp-selected-list">${list.map(id => `<li><span>${esc(recipeTitle(id))}${field.at(-1)==='confirmedRecipeIds'&&getValue([...field.slice(0,-1),'confirmedRecipeFingerprints',id])!==fingerprintFor(id,field[1])?' · Требуется повторное подтверждение':''}</span>${action('Убрать', 'remove-recipe', { field: JSON.stringify(field), id }, { small: true })}</li>`).join('')}</ul>` : ''}</div>`;

  function fingerprintFor(id,index) { const recipe=getRecipes().find(r=>r.id===id), member=answers?.participants?.[index]; return recipe&&member&&typeof weeklyPlanner.confirmationFingerprint==='function'?weeklyPlanner.confirmationFingerprint(recipe,member):null; }
  function feedback(result, success = '') {
    if (result === false || result?.ok === false) { notice = result?.error || 'Не удалось сохранить. Проверьте доступ к хранилищу.'; error = true; return false; }
    if (success) { notice = success; error = false; }
    return true;
  }
  function renderNoticeOnly() {
    if(!root||!notice)return;const replacement=document.createElement('p');replacement.className=`wp-message${error?' wp-error':''}`;replacement.setAttribute('role',error?'alert':'status');replacement.textContent=notice;
    const previous=root.querySelector(':scope > .wp-message');if(previous)previous.replaceWith(replacement);else root.prepend(replacement);
  }
  function updateShared(patch, message) {
    autoSaving = true;
    try { return feedback(weeklyStore.update(patch), message); } finally { autoSaving = false; }
  }
  function saveDraft(message = '') {
    if (!answers && !plan) return true;
    autoSaving = true;
    try { return feedback(weeklyStore.savePrivate({ answers, step, mode, draft: plan?.status === 'draft' ? plan : null, answerPlanId: lastApprovedId, baseRevision, editingPlanId: plan?.status==='approved'?plan.id:null }), message); }
    finally { autoSaving = false; }
  }
  function setPlan(next, message = '') {
    if (!next || next.ok === false) { notice = next?.error || 'Изменение не прошло проверку ограничений. Выберите другой вариант.'; error = true; return false; }
    if (next.plan) next = next.plan;
    if (!next.slots || !next.batches) { notice = 'Не удалось применить изменение.'; error = true; return false; }
    if (next.status === 'approved') {
      autoSaving = true;
      try {
        const result=weeklyStore.savePlan(next, { activate: true, expectedRevision: baseRevision });
        if(!feedback(result,message)){notice=`${notice} Откройте свежий план в истории.${plan?.status==='draft'?' Текущий черновик сохранён.':''}`;return false;}
        plan=result.plan || shared().plans.find(p=>p.id===next.id) || next;
        baseRevision=revisionOf(plan);
      } finally { autoSaving = false; }
      return true;
    }
    const previous=plan;plan=next;
    if(saveDraft(message))return true;
    plan=previous;return false;
  }
  function context(previousPlan = null) {
    const state = shared();
    let pantry = [];
    if (typeof loadSection === 'function') { const data = loadSection('planner'); pantry = data?.pantry || []; }
    return { pantry, stock: state.stock || [], prices: state.prices || [], feedback: state.feedback || {}, previousPlan, answers: plan && canEditWithAnswers() ? answers : null,
      history: state.plans || [], bought: state.bought || {} };
  }
  function cookTargets(recipeId, cookId = null) {
    try {
      const draft = local().draft;
      const plans = [...(draft ? [draft] : []), ...shared().plans.filter(item => item.status === 'approved')];
      return plans.flatMap(item => (item.batches || []).filter(b => b.recipeId === recipeId).map(batch => {
        const target = weeklyPlanner.cookTarget(item, batch, cookId);
        const status = batch.actual ? 'состав уже записан' : batch.status === 'cooked' ? 'уже приготовлено' : 'запланировано';
        const label = `Неделя ${rangeLabel(item.startDate)}${item.status === 'draft' ? ' (черновик)' : ''} · ${dayLabel(batch.cookDate)} · ${formatPortionCount(batch.servings)} порц. по плану · ${status}`;
        return target ? {target, label} : null;
      }).filter(Boolean));
    } catch { return []; }
  }
  function attachCookResult(target, actual) {
    try {
      const data = local();
      const savedAnswers = target.scope === 'draft' ? data.draft?.id === target.planId :
        data.answerPlanId === target.planId && !data.draft;
      const checkedAnswers = savedAnswers && data.mode !== 'questionnaire' ? data.answers : null;
      const result = weeklyStore.attachCookResult(target, actual, {
        answers: checkedAnswers, recipes: getRecipes(), context: { ...context(), answers: checkedAnswers }
      });
      if (result.ok && plan?.id === target.planId && plan.status === target.scope) {
        plan = result.plan;
        if (plan.status === 'approved') baseRevision = revisionOf(plan);
        if (root && !root.hidden && !editor && !busy && mode === 'result') render();
      }
      return result;
    } catch (e) { return { ok: false, error: e.message }; }
  }
  function person(id, name, favorites = []) {
    return { id, name, portions: 1, meals: ['breakfast','lunch','dinner'], excludeProducts: [], allergens: [], requireTags: [],
      warnProducts: [], targets: {}, favorites: Array.isArray(favorites) ? favorites : Object.keys(favorites || {}),
      confirmedRecipeIds: [], confirmedRecipeFingerprints: {}, avoidRecipes: [], medicalStrict: false };
  }
  function newAnswers(start = today(), previous = null) {
    if (previous?.participants?.length) {
      const a = copy(previous); a.startDate = start; a.attendance = {}; a.participants=a.participants.filter(p=>!p.temporary); delete a.seed; return a;
    }
    const p = profiles(), me = typeof currentMember === 'function' ? currentMember() : null;
    const participants = me ? [person(me.id, me.name, p.favorites?.[me.id])] : p.members.length ? [] : [person(rid('guest'), 'Я')];
    return { startDate: start, participants, meals: ['breakfast','lunch','dinner'], attendance: {}, preferences: copy(DEFAULT_PREFS) };
  }
  function normalizeAnswers(a) {
    if (!a) return newAnswers();
    a.preferences = { ...copy(DEFAULT_PREFS), ...a.preferences };
    a.attendance ||= {}; a.meals ||= ['breakfast','lunch','dinner'];
    a.participants = (a.participants || []).map(p => ({ ...person(p.id,p.name), ...p }));
    return a;
  }
  function getValue(field) { return field.reduce((obj,key) => obj?.[key], answers); }
  function setValue(field, value) {
    let obj = answers;
    for (const key of field.slice(0,-1)) { if (!obj[key] || typeof obj[key] !== 'object') obj[key] = {}; obj = obj[key]; }
    obj[field.at(-1)] = value;
  }
  function effectiveAttendance(date, meal) {
    const key = `${date}|${meal}`;
    const allowed = answers.participants.filter(p => p.meals.includes(meal)).map(p => p.id);
    return Object.hasOwn(answers.attendance, key) ? answers.attendance[key].filter(id => allowed.includes(id)) : allowed;
  }
  function cleanAttendance() {
    for (const [key, ids] of Object.entries(answers.attendance)) {
      const [date, meal] = key.split('|');
      if (date < answers.startDate || date > dateOffset(answers.startDate,6) || !answers.meals.includes(meal)) delete answers.attendance[key];
      else answers.attendance[key] = ids.filter(id => answers.participants.some(p => p.id === id && p.meals.includes(meal)));
    }
  }
  function initializeMode() {
    const saved = local();
    answers = saved.answers ? normalizeAnswers(saved.answers) : null;
    lastApprovedId = saved.answerPlanId || null;
    baseRevision = saved.baseRevision ?? null;
    step = Math.min(4, Math.max(0, saved.step || 0));
    const state = shared();
    if (saved.mode === 'questionnaire' && answers) { mode = 'questionnaire'; plan = saved.draft || state.plans.find(p=>p.id===saved.editingPlanId) || null; }
    else if (saved.draft) { mode = 'result'; plan = saved.draft; }
    else if (state.activeId) { plan = state.plans.find(p => p.id === state.activeId) || null; baseRevision=revisionOf(plan); mode = plan ? 'result' : 'home'; }
    else { mode = 'home'; plan = null; }
  }
  function init() {
    root = $('weeklyPlannerRoot');
    if (!root || root.dataset.initialized) return;
    root.dataset.initialized = 'true';
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('submit', onSubmit);
    window.addEventListener('weekly-store-change', () => {
      if (autoSaving || root.hidden || busy || mode === 'questionnaire' || editor) return;
      if (mode === 'result' && plan?.status === 'approved') {plan = shared().plans.find(p => p.id === plan.id) || null;baseRevision=revisionOf(plan);}
      if (mode === 'result' && plan?.status === 'draft') { const current = local().draft; if (current?.id === plan.id) plan = current; }
      if (!plan && mode === 'result') mode = 'home';
      render();
    });
    try { initializeMode(); } catch { storageBlocked = true; }
  }
  function show() {
    init(); if (!root) return; root.hidden=false;
    if(!storageBlocked&&!editor&&!busy&&mode==='result'&&plan) {
      try {
        if (plan.status === 'approved') { plan=shared().plans.find(p=>p.id===plan.id)||null;baseRevision=revisionOf(plan);if(!plan)mode='home'; }
        else if (plan.status === 'draft') { const current = local().draft; if (current?.id === plan.id) plan = current; }
      }
      catch {storageBlocked=true;}
    }
    render();
  }
  function hide() { if (root) root.hidden = true; }
  function focusHeading() { const target = root?.querySelector('[data-wp-heading]'); if (target) { target.focus({preventScroll:true}); target.scrollIntoView({block:'nearest'}); } }
  function render() {
    if (!root) return;
    try {
    if (storageBlocked) throw Error('Хранилище недельного меню повреждено.');
    const status = notice ? `<p class="wp-message ${error ? 'wp-error' : ''}" role="${error ? 'alert' : 'status'}">${esc(notice)}</p>` : '';
    const body = mode === 'questionnaire' ? renderQuestionnaire() : mode === 'result' && plan ? renderResult() : renderHome();
    root.innerHTML = `${status}${body}`;
    } catch {
      storageBlocked = true;
      root.innerHTML = `<section class="wp-section"><h2>Не удалось открыть недельное меню</h2><p role="alert">Локальная запись недельного меню требует проверки. Исходные данные сохранены. Вы можете скачать резервную копию для восстановления или вернуться к обычной книге.</p>${action('Скачать исходные данные','export-raw')}${action('Повторить попытку','retry-storage')}</section>`;
    }
  }
  function renderHome() {
    const count = shared().plans.length;
    return `<header class="wp-header"><div><h2 tabindex="-1" data-wp-heading>Меню на неделю</h2><p>Соберите расписание питания для всей семьи с учётом порций, ограничений, времени и покупок.</p></div>${action('Составить меню', 'new', {}, {primary:true})}</header>
      ${answers ? `<p>${local().mode==='questionnaire'?action('Продолжить черновик','resume-questionnaire'):action('Использовать последние ответы','new-previous')}</p>` : ''}
      ${count ? renderHistory() : info('После утверждения здесь появятся семейные планы. Черновик можно закрыть и продолжить позже.')}
      ${renderInventory()}${renderTransfer()}`;
  }
  function renderQuestionnaire() {
    const headings = STEPS.map((name,index) => `<button type="button" data-action="step" data-index="${index}" class="wp-step${index === step ? ' wp-current' : ''}" ${index === step ? 'aria-current="step"' : ''}${index > step ? ' disabled' : ''}><span>${index+1}</span><span>${esc(name)}</span></button>`).join('');
    const content = [renderPeople, renderRestrictions, renderPreferences, renderLogistics, renderReview][step]();
    return `<header class="wp-header"><div><h2 tabindex="-1" data-wp-heading>Составить меню</h2><p>Шаг ${step+1} из ${STEPS.length} · ответы сохраняются на этом устройстве</p></div>${action('Закрыть','close-questionnaire')}</header>
      <nav class="wp-steps" aria-label="Шаги опросника">${headings}</nav><div class="wp-question"><h3>${esc(STEPS[step])}</h3>${content}</div>
      <div class="wp-actions wp-wizard-actions">${step ? action('Назад','step',{index:step-1}) : ''}${step === 4 ? action(busy?'Составляем меню…':'Составить меню','generate',{}, {primary:true,disabled:busy}) : action('Продолжить','next-step',{}, {primary:true})}</div>`;
  }
  function renderAttendance() {
    return Array.from({length:7},(_,i) => dateOffset(answers.startDate,i)).map(date => `<div class="wp-attendance-day"><h4>${esc(dayLabel(date,true))}</h4>${answers.meals.map(meal=>`<div class="wp-attendance-meal"><strong>${esc(MEALS[meal])}</strong><div class="wp-choices">${answers.participants.filter(p=>p.meals.includes(meal)).map(p=>`<label class="wp-choice"><input type="checkbox" data-attendance="${esc(`${date}|${meal}`)}" data-person="${esc(p.id)}"${effectiveAttendance(date,meal).includes(p.id)?' checked':''}><span>${esc(p.name)}</span></label>`).join('')||'<span class="wp-muted">Участников нет</span>'}</div></div>`).join('')}</div>`).join('');
  }
  function renderPeople() {
    const p = profiles(), members = p.members || [];
    const memberChoices = members.map(m => `<label class="wp-choice"><input type="checkbox" data-family="${esc(m.id)}"${answers.participants.some(person => person.id === m.id) ? ' checked' : ''}><span>${esc(m.name)}</span></label>`).join('');
    const people = answers.participants.map((p,index) => `<div class="wp-person"><div class="wp-row wp-person-head"><strong>${esc(p.name)}${p.temporary?' · на эту неделю':''}</strong>${action('Убрать','remove-person',{id:p.id},{small:true})}</div><div class="wp-grid-2">${input('Имя участника',['participants',index,'name'],p.name,{extra:members.some(m=>m.id===p.id)?'readonly':''})}${input('Порций за приём',['participants',index,'portions'],p.portions,{type:'number',min:0.1,max:20,step:0.1})}</div>${info('1 — порция из рецепта. Можно указать 0,5 для половины порции.')}
      <div class="wp-choices">${Object.entries(MEALS).filter(([id])=>answers.meals.includes(id)).map(([id,label])=>check(label,p.meals.includes(id),['participants',index,'meals'],id)).join('')}</div></div>`).join('');
    const attendance = `<div class="wp-attendance-calendar">${renderAttendance()}</div>`;
    return section('Период', `<div class="wp-actions">${action('Ближайшие 7 дней','set-date',{date:today()})}${action('Следующая календарная неделя','set-date',{date:nextMonday()})}</div>${input('Дата начала',['startDate'],answers.startDate,{type:'date',extra:'required'})}`)
      + section('Кто будет есть',`${memberChoices?`<div class="wp-choices">${memberChoices}</div>`:info('Пока нет сохранённых профилей. Добавьте участника для этой недели.')}${people}<form data-form="guest" class="wp-inline-form"><label class="wp-field"><span>Новый участник или гость</span><input name="name" required maxlength="60" placeholder="Имя"></label><button class="btn btn-secondary wp-button" type="submit">Добавить</button></form>`)
      + section('Приёмы пищи',`<div class="wp-choices">${Object.entries(MEALS).map(([id,label]) => check(label,answers.meals.includes(id),['meals'],id)).join('')}</div>${details('Кто ест дома в каждый из дней',info('Снимите отметки приёмов пищи вне дома. Если никого нет, позиция в меню останется свободной.')+attendance)}`);
  }
  function renderRestrictions() {
    if (!answers.participants.length) return info('Сначала добавьте участников на первом шаге.');
    return info('Укажите только подтверждённые исключения и индивидуальные условия. Нормы лечебного питания и детские диапазоны задаются пользователем по согласованию с лечащей командой.')
      + answers.participants.map((p,index) => {
        const field = key => ['participants',index,key];
        const targets = Object.entries(NUTRIENTS).map(([key,label])=>`<fieldset class="wp-target"><legend>${esc(label)}</legend><div class="wp-grid-2">${input('От',[...field('targets'),key,'min'],p.targets?.[key]?.min,{type:'number',min:0,step:'any'})}${input('До',[...field('targets'),key,'max'],p.targets?.[key]?.max,{type:'number',min:0,step:'any'})}</div>${check('Обязательный диапазон',Boolean(p.targets?.[key]?.strict),[...field('targets'),key,'strict'])}</fieldset>`).join('');
        const allTags = [...new Set([...MEDICAL_TAGS,...getRecipes().flatMap(r=>recipeCatalog.describe(r).tags)])].sort((a,b)=>a.localeCompare(b,'ru'));
        return section(p.name,
          `<div class="wp-grid-2">${lines('Строгие исключения',field('excludeProducts'),p.excludeProducts,'Например, лук, томат')}${lines('Плохая переносимость — предупреждение',field('warnProducts'),p.warnProducts,'Через запятую')}</div>
           <fieldset class="wp-fieldset"><legend>Аллергены — строго исключить</legend><div class="wp-choices">${ALLERGENS.map(a=>check(a,p.allergens?.includes(a),field('allergens'),a)).join('')}</div>${lines('Все выбранные аллергены и дополнительные наименования',field('allergens'),p.allergens)}</fieldset>
           <fieldset class="wp-fieldset"><legend>Обязательные теги режима питания</legend><div class="wp-choices">${MEDICAL_TAGS.map(tag=>check(tag,p.requireTags?.includes(tag),field('requireTags'),tag)).join('')}</div><label class="wp-field"><span>Добавить обязательный тег из книги</span><select data-add-tag="${path(field('requireTags'))}"><option value="">Выбрать</option>${allTags.filter(t=>!p.requireTags?.includes(t)).map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></label>${lines('Выбранные обязательные теги',field('requireTags'),p.requireTags)}${check('Требовать индивидуального подтверждения каждого рецепта',Boolean(p.medicalStrict),field('medicalStrict'))}</fieldset>
           ${details('Подтверждённые рецепты и состав',info('Добавляйте только рецепты, состав, покупные продукты и индивидуальную переносимость которых вы проверили. Известный запрещённый ингредиент всё равно исключается.')+selectedRecipePicker('Подтверждённые рецепты',field('confirmedRecipeIds'),p.confirmedRecipeIds))}
           ${details('Цели пищевой ценности в день',info('Оставьте поля пустыми, если диапазон не задан. Показатели неизвестного состава требуют проверки.')+targets)}
           ${details('Дополнительные порции',input('Желаемый вес готовой порции, г (необязательно)',field('weightGrams'),p.weightGrams,{type:'number',min:1,step:1})+info('Если указан вес, автоматический подбор использует рецепты с подтверждённым выходом, пересчитывая долю порции. Для остальных рецептов можно явно указать порции вручную.'))}
           ${answers.participants.length > 1 ? `<details class="wp-details"><summary>Применить ограничения к другим участникам</summary><div class="wp-details-content">${answers.participants.filter(other=>other.id!==p.id).map(other=>action(`Копировать для ${other.name}`,'copy-restrictions',{from:p.id,to:other.id})).join('')}</div></details>` : ''}`);
      }).join('') + `<p class="wp-note">Индивидуальный подбор при ВЗК: <a href="https://pubmed.ncbi.nlm.nih.gov/38276922/" target="_blank" rel="noopener">AGA</a> · <a href="https://www.crohnscolitisfoundation.org/patientsandcaregivers/diet-and-nutrition/what-should-i-eat" target="_blank" rel="noopener">Crohn’s &amp; Colitis Foundation</a>.</p>`;
  }
  function renderPreferences() {
    const p = answers.preferences, field = key => ['preferences',key];
    return section('Разнообразие', `<div class="wp-grid-2">${select('Повторы одного блюда',field('maxRepeats'),p.maxRepeats,[[1,'Без повторов'],[2,'Не более двух'],[3,'Не более трёх'],[7,'Гибкие повторы']],true)}${select('Приоритет',field('priority'),p.priority,[['balanced','Сбалансированный'],['time','Экономия времени'],['cost','Экономия денег']])}</div><div class="wp-choices">${check('Строгий предел повторений',p.repeatStrict,field('repeatStrict'))}${check('Предпочитать семейные блюда',p.familyMeals,field('familyMeals'))}${check('Учитывать избранное',p.useFavorites,field('useFavorites'))}${check('Учитывать оценки',p.useFeedback,field('useFeedback'))}</div>${lines('Теги и категории, которые хочется чаще',field('preferTags'),p.preferTags,'треска, курица, супы, овощи')}`)
      + section('Блюда',selectedRecipePicker('Обязательно включить',field('requiredRecipes'),p.requiredRecipes)+selectedRecipePicker('Не включать на этой неделе',field('avoidRecipes'),p.avoidRecipes))
      + details('Индивидуальные предпочтения',answers.participants.map((member,index)=>section(member.name,selectedRecipePicker('Любимые блюда',['participants',index,'favorites'],member.favorites)+selectedRecipePicker('Избегать блюд',['participants',index,'avoidRecipes'],member.avoidRecipes))).join(''));
  }
  function renderLogistics() {
    const p = answers.preferences, field = key => ['preferences',key];
    const deviceNames = [...new Set([...DEVICES,...(p.devices || [])])];
    return section('Время и техника',`<div class="wp-grid-2">${input('Активное время в будни, мин',field('activeMinutes'),p.activeMinutes,{type:'number',min:1,step:1})}${input('Общее время в будни, мин',field('totalMinutes'),p.totalMinutes,{type:'number',min:1,step:1})}${input('Активное время в выходные, мин',field('weekendActiveMinutes'),p.weekendActiveMinutes,{type:'number',min:1,step:1})}${input('Общее время в выходные, мин',field('weekendTotalMinutes'),p.weekendTotalMinutes,{type:'number',min:1,step:1})}</div>${check('Строгий лимит времени',p.timeStrict,field('timeStrict'))}<p>Доступная техника</p><div class="wp-choices">${deviceNames.map(device=>check(device,p.devices?.includes(device),field('devices'),device)).join('')}</div>${info('Пустой список техники означает, что ограничения по технике не заданы.')}`)
      + section('Когда готовить',`<div class="wp-choices">${WEEKDAYS.map((day,index)=>check(day,p.cookDays.includes(index),field('cookDays'),index,'number')).join('')}</div>${check('Готовить одной партией на несколько приёмов',p.batchCooking,field('batchCooking'))}${p.batchCooking?`${input('Максимальный срок хранения в днях',field('maxLeftoverDays'),p.maxLeftoverDays,{type:'number',min:0,max:6,step:1})}<div class="wp-choices">${Object.entries(MEALS).map(([meal,label])=>check(label,p.batchMeals.includes(meal),field('batchMeals'),meal)).join('')}</div>`:''}`)
      + section('Закупки и бюджет',`<div class="wp-choices">${WEEKDAYS.map((day,index)=>check(day,p.shoppingDays.includes(index),field('shoppingDays'),index,'number')).join('')}</div><div class="wp-grid-2">${input('Предел бюджета на неделю, ₽',field('budget'),p.budget,{type:'number',min:0,step:1})}</div>${check('Строгий бюджет',p.budgetStrict,field('budgetStrict'))}${info('Для строгого бюджета нужны подтверждённые цены. Неизвестные стоимости остаются неизвестными.')}`)
      + details('Запасы и актуальные цены',renderInventory(false)) ;
  }
  function renderReview() {
    const p = answers.preferences;
    let count = 0;
    for (let i=0;i<7;i++) for (const meal of answers.meals) count += effectiveAttendance(dateOffset(answers.startDate,i),meal).length;
    let eligibility = [];
    try { eligibility = weeklyPlanner.eligibility(answers,getRecipes()) || []; } catch { /* проверка доступна при генерации */ }
    return section(rangeLabel(answers.startDate),`<p>${esc(answers.participants.map(p=>`${p.name} (${formatPortionCount(p.portions)} порц.)`).join(', '))}</p><p>${esc(answers.meals.map(meal=>MEALS[meal]).join(', '))} · ${count} индивидуальных приёмов</p>${action('Изменить участников и дни','step',{index:0})}`)
      + section('Проверка ограничений',answers.participants.map(member=>{
        const matching=eligibility.find(item=>item.id===member.id);
        const counts=member.meals.map(m=>`${MEALS[m]}: ${matching?.meals?.[m]??'—'}`).join(' · ');
        const restrictions=[member.excludeProducts?.length?`Исключить продукты: ${member.excludeProducts.join(', ')}`:'',member.allergens?.length?`Аллергены: ${member.allergens.join(', ')}`:'',member.requireTags?.length?`Обязательные теги: ${member.requireTags.join(', ')}`:'',member.warnProducts?.length?`Плохая переносимость: ${member.warnProducts.join(', ')}`:'',member.medicalStrict?'Индивидуальное обязательное подтверждение каждого блюда':'',member.confirmedRecipeIds?.length?`Подтверждённых рецептов: ${member.confirmedRecipeIds.length}`:''].filter(Boolean);
        const targets=Object.entries(member.targets||{}).filter(([,range])=>Number.isFinite(range.min)||Number.isFinite(range.max)).map(([key,range])=>`${NUTRIENTS[key]||key}: ${Number.isFinite(range.min)?'от '+fmt(range.min):''}${Number.isFinite(range.max)?' до '+fmt(range.max):''}${range.strict?' (строго)':''}`);
        return `<div class="wp-review-person"><strong>${esc(member.name)}</strong>${restrictions.length?`<ul class="wp-plain-list">${restrictions.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>`:'<p>Строгих исключений не указано.</p>'}${targets.length?`<p>Дневные цели: ${esc(targets.join(' · '))}</p>`:''}${member.weightGrams?info(`Желаемый вес готовой порции ${fmt(member.weightGrams)} г.`):''}<p>${esc(counts||'Нет данных')}</p></div>`;
      }).join('')+info('Предварительная проверка состава, тегов, аллергенов и доступных нутриентов. Индивидуальная переносимость требует подтверждения; приложение не может подтвердить клиническую безопасность.')+action('Изменить ограничения','step',{index:1}))
      + section('Предпочтения и возможности',`<ul class="wp-plain-list"><li>Повторы до ${fmt(p.maxRepeats)}${p.repeatStrict?' (строго)':''} · ${p.batchCooking?'готовка партиями, хранение до '+fmt(p.maxLeftoverDays)+' дн.':'отдельные приёмы'} · ${p.priority==='cost'?'экономия денег':p.priority==='time'?'экономия времени':'баланс'}</li><li>${p.familyMeals?'Предпочтительны семейные блюда':'Допустим отдельный подбор'} · ${p.useFavorites?'Учитывать избранное':'Избранное выключено'} · ${p.useFeedback?'Учитывать оценки':'Оценки выключены'}</li>${p.preferTags?.length?`<li>Чаще: ${esc(p.preferTags.join(', '))}</li>`:''}${p.requiredRecipes?.length?`<li>Включить: ${esc(p.requiredRecipes.map(recipeTitle).join(', '))}</li>`:''}${p.avoidRecipes?.length?`<li>Исключить: ${esc(p.avoidRecipes.map(recipeTitle).join(', '))}</li>`:''}<li>Время готовки${p.timeStrict?' (строго)':''}: будни — активно ${fmt(p.activeMinutes)} мин, всего ${fmt(p.totalMinutes)} мин; выходные — активно ${fmt(p.weekendActiveMinutes)} мин, всего ${fmt(p.weekendTotalMinutes)} мин</li><li>Техника: ${esc(p.devices?.join(', ')||'без ограничений')}</li><li>Готовить: ${esc(p.cookDays.map(i=>WEEKDAYS[i]).join(', '))} · Закупки: ${esc(p.shoppingDays.map(i=>WEEKDAYS[i]).join(', '))}</li><li>${p.budget!==null?`Бюджет ${fmt(p.budget)} ₽${p.budgetStrict?' (строго)':''}`:'Бюджет свободный'}</li></ul><div class="wp-actions">${action('Изменить предпочтения','step',{index:2})}${action('Изменить готовку и покупки','step',{index:3})}</div>`)
      + `<label class="wp-choice"><input type="checkbox" data-path="${path(['requirementsConfirmed'])}"${answers.requirementsConfirmed?' checked':''}><span>Я проверил участников, порции и индивидуальные ограничения этой недели.</span></label>`;
  }
  function summarize() { return weeklyPlanner.summarize(plan, context()); }
  function batchFor(entry) { return plan.batches.find(batch => batch.id === entry.batchId); }
  function slotFor(id) { return plan.slots.find(slot => slot.id === id); }
  function memberName(id) { return plan?.participants?.find(person=>person.id===id)?.name || answers?.participants?.find(person=>person.id===id)?.name || 'Участник'; }
  function canEditWithAnswers() { return !!answers && (plan.status === 'draft' || lastApprovedId === plan.id); }
  function reasonText(reason) { return typeof reason === 'string' ? reason : (reason?.reason || reason?.message || reason?.label || reason?.text || reason?.code || 'Требуется проверка'); }
  function renderResult() {
    let summary;
    try { summary = summarize(); } catch { summary = { days:[], shopping:[], cooking:[] }; }
    const changed = weeklyPlanner.staleBatches(plan, getRecipes());
    const plannedChanged = changed.filter(batch => batch.status === 'planned').length;
    const cookedChanged = changed.length - plannedChanged;
    const unresolved = plan.slots.reduce((sum,slot)=>sum+(slot.unresolved||[]).length,0);
    const tabs = [['schedule','Расписание'],['nutrition','Питание'],['cooking','Готовка'],['shopping','Покупки'],['settings','История и данные']];
    const content = ({ schedule: () => renderSchedule(summary), nutrition: () => renderNutrition(summary), cooking: () => renderCooking(summary), shopping: () => renderShopping(summary), settings: () => renderHistory()+renderInventory()+renderFeedback()+renderTransfer() })[tab]();
    return `<header class="wp-header"><div><h2 tabindex="-1" data-wp-heading>${esc(rangeLabel(plan.startDate))}</h2><p>${plan.status==='approved'?'Утверждённый план':'Черновик для проверки'} · ${esc(plan.participants.map(p=>p.name).join(', '))}</p></div><div class="wp-actions">${plan.status==='draft'?action('Проверить и утвердить','review-plan',{}, {primary:true}):action('Следующая неделя','next-week',{}, {primary:true})}${action('Новое меню','new')}${canEditWithAnswers()?action('Изменить ответы','edit-answers'):''}${plan.status==='approved'&&local().draft?action('Вернуться к черновику','resume-draft'):''}</div></header>
      ${unresolved||plan.needsReview?`<p class="wp-message wp-warning" role="status">${unresolved?`Позиции, требующие внимания: ${unresolved}. Проверьте незаполненные приёмы и причины.`:'План требует дополнительной проверки на устройстве с исходными ответами.'}</p>`:''}${(plan.issues||[]).filter(i=>!i.slotId).length?`<ul class="wp-unresolved">${(plan.issues||[]).filter(i=>!i.slotId).map(i=>`<li>${esc(reasonText(i))}</li>`).join('')}</ul>`:''}
      ${plannedChanged?`<div class="wp-section"><p class="wp-note">В книге изменился состав или расчёт запланированных партий (${plannedChanged}). До обновления показаны прежние данные. ${canEditWithAnswers()?'Обновите расчёты и проверьте черновик.':'Обновить расчёты можно на устройстве с исходными ответами.'}</p>${canEditWithAnswers()?action('Обновить расчёты партий','refresh-batches'):''}</div>`:''}${cookedChanged?info('Для уже приготовленных партий сохранены исходные расчёты.'):''}
      ${!canEditWithAnswers()?info('Индивидуальные ответы этого плана не хранятся на данном устройстве. Для нового подбора составьте меню с подтверждёнными ограничениями. Закрепление, отметки готовки и покупок доступны.') : ''}
      <nav class="wp-tabs" aria-label="Разделы недели">${tabs.map(([id,label])=>`<button type="button" class="wp-tab${tab===id?' wp-tab-active':''}" data-action="tab" data-tab="${id}" ${tab===id?'aria-current="page"':''}>${esc(label)}</button>`).join('')}</nav>
      ${editor?renderEditor(summary):''}<div class="wp-result-content">${content}</div>`;
  }
  function renderMacroTotals(totals, narrow = false) {
    if (!totals) return '<span class="wp-muted">Данные не рассчитаны</span>';
    if (totals.meals === 0) return info('Для расчёта пока нет блюд.');
    let partial = false, missing = false;
    const values = Object.entries(NUTRIENTS).map(([key, label]) => {
      const knownPart = !Number.isFinite(totals[key]) && Number.isFinite(totals.known?.[key]);
      const amount = knownPart ? totals.known[key] : totals[key];
      partial ||= knownPart;
      missing ||= !Number.isFinite(amount);
      const unit = key === 'kcal' ? 'ккал' : narrow ? ({ protein: 'Б', fat: 'Ж', carbs: 'У', fiber: 'волокна' }[key] + ' г') : label;
      return `<span><b>${esc(fmt(amount))}${knownPart ? '*' : ''}</b> ${esc(unit)}</span>`;
    }).join('');
    const notes = [];
    if (partial) notes.push('Звёздочкой отмечена сумма по известным ингредиентам.');
    if (missing) notes.push('Прочерк означает, что для расчёта не хватает данных.');
    if (!notes.length && (totals.complete === false || totals.fiberComplete === false || totals.unknownCount > 0)) {
      notes.push('Данные о пищевой ценности неполные.');
    }
    return `<div class="wp-macros">${values}</div>${notes.length ? info(notes.join(' ')) : ''}`;
  }
  function renderEntry(entry,slot) {
    const batch=batchFor(entry);
    const titleText=batch?.recipeTitle || batch?.snapshot?.title || 'Рецепт недоступен';
    const portions=Object.entries(entry.portions||{}).filter(([,n])=>n>0).map(([person,count])=>`${memberName(person)}: ${formatPortionCount(count)} порц.`).join(' · ');
    const isLocked=entry.locked || slot.locked;
    const replaceAction=canEditWithAnswers()&&!isLocked?action('Заменить','entry-edit',{type:'replace',slot:slot.id,entry:entry.id},{small:true,aria:`Заменить ${titleText}, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`}):'';
    const otherActions=canEditWithAnswers()&&!isLocked?[
      action('Порции','entry-edit',{type:'portions',slot:slot.id,entry:entry.id},{small:true,aria:`Изменить порции ${titleText}, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`}),
      action('Перенести','entry-edit',{type:'move',slot:slot.id,entry:entry.id},{small:true,aria:`Перенести ${titleText}, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`}),
      action('Убрать','entry-edit',{type:'skip',slot:slot.id,entry:entry.id},{small:true,aria:`Убрать ${titleText}, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`})].join(''):'';
    const reasons=(entry.reasons||[]).map(reasonText).filter(Boolean);
    const nutrition = weeklyPlanner.batchNutrition(batch);
    const hasData = Object.keys(NUTRIENTS).some(key => Number.isFinite(nutrition?.[key]) || Number.isFinite(nutrition?.known?.[key]));
    const nutritionNote = !hasData ? 'Недостаточно данных для расчёта пищевой ценности.'
      : !nutrition.complete || !nutrition.fiberComplete ? 'Пищевая ценность рассчитана частично.' : '';
    return `<article class="wp-meal-entry"><h4>${esc(titleText)}</h4><p>${esc(portions || 'Порции требуют уточнения')}</p>${batch?.cookDate!==slot.date?`<p class="wp-note">Приготовить ${esc(dayLabel(batch?.cookDate || slot.date))}, использовать часть партии.</p>`:''}
      ${batch?.actual && hasData ? info('Пищевая ценность по фактическому составу.') : ''}${nutritionNote ? info(nutritionNote) : ''}
      ${reasons.length?details('Почему выбран рецепт',`<ul class="wp-plain-list">${reasons.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>`):''}
      <div class="wp-entry-actions">${action(entry.locked?'Снять закрепление':'Закрепить','lock-entry',{slot:slot.id,entry:entry.id},{small:true,pressed:!!entry.locked,aria:`${entry.locked?'Снять закрепление':'Закрепить'} ${titleText}, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`})}${replaceAction}${batch?.recipeId?action('Рецепт на партию','view-recipe',{id:batch.recipeId,batch:batch.id},{small:true,aria:`Открыть рецепт ${titleText} на партию`}):''}</div>${otherActions||batch?.recipeId?details('Другие действия',`<div class="wp-entry-actions">${otherActions}${batch?.recipeId?action('Оценить','rate-entry',{id:batch.recipeId},{small:true,aria:`Оценить ${titleText}`}):''}</div>`):''}</article>`;
  }
  function renderSlot(slot) {
    const unresolved=slot?.unresolved||[];
    if (!slot) return '';
    const names=(slot.participantIds||[]).map(memberName);
    const absent=!names.length;
    return `<section class="wp-slot"><div class="wp-slot-head"><h4>${esc(MEALS[slot.meal]||slot.meal)}</h4>${!absent?action(slot.locked?'Снять закрепление':'Закрепить приём','lock-slot',{slot:slot.id},{small:true,pressed:!!slot.locked,aria:`${slot.locked?'Снять закрепление':'Закрепить приём'} ${MEALS[slot.meal]}, ${dayLabel(slot.date)}`}):''}</div>${names.length?`<p class="wp-note">${esc(names.join(', '))}</p>`:info('Все едят вне дома.')}
      ${(slot.entries||[]).map(entry=>renderEntry(entry,slot)).join('')}
      ${slot.needsReview&&!unresolved.length?info('Приём требует дополнительной проверки.'):''}${unresolved.length?`<ul class="wp-unresolved">${unresolved.map(item=>`<li><strong>${esc(item.participantId?memberName(item.participantId):'Внимание')}</strong><span>${esc(reasonText(item))}</span></li>`).join('')}</ul>`:''}
      ${!absent&&!(slot.entries||[]).length&&!unresolved.length?info('Блюдо не запланировано.'):''}
      ${!absent&&!slot.locked&&canEditWithAnswers()?action('Добавить блюдо','entry-edit',{type:'add',slot:slot.id},{small:true,aria:`Добавить блюдо, ${dayLabel(slot.date)} ${MEALS[slot.meal]}`}):''}</section>`;
  }
  function renderSchedule(summary) {
    const dates=Array.from({length:7},(_,i)=>dateOffset(plan.startDate,i));
    const activeDate=dates[dayIndex];
    const nav=`<div class="wp-date-nav" aria-label="Выбрать день">${action('Предыдущий','day',{index:dayIndex-1},{small:true,disabled:dayIndex===0})}<label class="wp-field"><span>День недели</span><select data-day-picker>${dates.map((day,index)=>`<option value="${index}"${index===dayIndex?' selected':''}>${esc(dayLabel(day,true))}</option>`).join('')}</select></label>${action('Следующий','day',{index:dayIndex+1},{small:true,disabled:dayIndex===6})}</div>`;
    const grid=dates.map((date,index)=>`<section class="wp-day${date===activeDate?' wp-day-active':''}"><h3>${esc(dayLabel(date,true))}</h3>${plan.slots.filter(s=>s.date===date).map(renderSlot).join('') || info('Приёмов пищи нет.')}</section>`).join('');
    return `<div class="wp-actions wp-schedule-actions">${canEditWithAnswers()?action('Пересобрать незакреплённое','regenerate')+action('Сравнить вариант недели','compare-week'):''}${plan.status==='approved'||draftHistory.length?action('Отменить последнее изменение','undo'):''}${action('Печать расписания','print')}</div>${nav}<div class="wp-week-grid" tabindex="0" aria-label="Расписание недели, горизонтальная прокрутка">${grid}</div>`;
  }
  function renderNutrition(summary) {
    const personRow = (person, content) => `<div class="wp-nutrition-person"><h4>${esc(person.name || memberName(person.id))}</h4>${content}</div>`;
    const days = (summary.days || []).map(day => {
      const rows = day.people.map(person => {
        if (!person.scheduled) return personRow(person, info('Приёмы пищи не запланированы.'));
        const coverage = `Заполнено ${person.filled} из ${person.scheduled} приёмов` +
          (person.filled && person.partialDay ? ' · учтена часть дня' : '');
        return personRow(person, renderMacroTotals(person.totals) + info(coverage) + renderTargetStatus(person.targets));
      }).join('');
      return `<section class="wp-section"><h3>${esc(dayLabel(day.date, true))}</h3>${rows}</section>`;
    }).join('');
    const weekly = Object.values(summary.participants || {}).map(person => {
      const coverage = person.partialWeek && person.filledDays
        ? info(`Учтена часть рациона. Дней с блюдами за неделю — ${person.filledDays} из 7.`) : '';
      return personRow(person, renderMacroTotals(person.weekly) + coverage);
    }).join('');
    return info('Итоги учитывают запланированные порции в домашнем расписании.')
      + (plan.batches.some(batch=>batch.actual)?info('Для партий с записью готовки КБЖУ и пищевые волокна рассчитаны по фактическому составу и количеству приготовленных порций.'): '')
      + (weekly ? section('За неделю', weekly) : '')
      + (days || info('Пока нет рассчитанных дневных итогов.'));
  }
  function renderTargetStatus(targets) {
    if (!targets) return '';
    const values=Array.isArray(targets)?targets:Object.entries(targets).map(([id,value])=>({id,...value}));
    return values.length?`<ul class="wp-plain-list">${values.map(t=>`<li>${esc(NUTRIENTS[t.id||t.key]||t.label||'Цель')}: ${esc(({within:'в диапазоне',met:'в диапазоне',below:'ниже диапазона',above:'выше диапазона',unknown:'недостаточно данных',partial:'часть дня'})[t.status]||t.status||reasonText(t))}</li>`).join('')}</ul>`:'';
  }
  function renderCooking(summary) {
    const batches=plan.batches.slice().sort((a,b)=>a.cookDate.localeCompare(b.cookDate));
    const dates=[...new Set(batches.map(b=>b.cookDate))];
    return info('Ингредиенты начисляются на всю партию один раз. После приготовления подтвердите фактическое количество и безопасный срок использования.')+dates.map(date=>section(dayLabel(date,true),batches.filter(b=>b.cookDate===date).map(batch=>{
      const uses=plan.slots.flatMap(slot=>slot.entries.filter(entry=>entry.batchId===batch.id).map(entry=>({slot,portions:Object.values(entry.portions||{}).reduce((a,b)=>a+b,0)})));
      const actual = batch.actual ? details('Фактический состав и КБЖУ', `<ul class="wp-plain-list">${batch.actual.ingredients.map(i=>`<li>${esc(i.product)} · ${i.amount == null ? 'Количество не указано' : `${esc(fmt(i.amount))} ${esc(i.unit)}`}${i.discardedGrams == null ? "" : ` · вне блюда ${esc(fmt(i.discardedGrams))} г`}</li>`).join('')}</ul>${info('На одну фактическую порцию')}${renderMacroTotals(weeklyPlanner.batchNutrition(batch), true)}`) : '';
      return `<article class="wp-batch"><div><h4>${esc(batch.recipeTitle)}</h4><p>${formatPortionCount(batch.servings)} порц. план · ${batch.status==='cooked'?'Приготовлено':'Запланировано'}</p>${summary.cooking?.find(c=>c.id===batch.id)?.remaining!==null&&batch.status==='cooked'?info(`Остаток сверх запланированных порций: ${fmt(summary.cooking?.find(c=>c.id===batch.id)?.remaining)}`):''}${batch.status==='cooked'?`<p>Фактические порции: ${formatPortionCount(batch.actualServings)}${batch.availableUntil?` · Использовать до ${esc(dayLabel(batch.availableUntil))}`:''}</p>`:''}${actual}<ul class="wp-plain-list">${uses.map(use=>`<li>${esc(dayLabel(use.slot.date))} · ${esc(MEALS[use.slot.meal]||use.slot.meal)} · ${formatPortionCount(use.portions)} порц.</li>`).join('')}</ul></div><div class="wp-actions">${action('Рецепт на партию','view-recipe',{id:batch.recipeId,batch:batch.id},{aria:`Открыть рецепт ${batch.recipeTitle} на партию`})}${action(batch.status==='cooked'?'Уточнить остаток':'Подтвердить готовку','batch-edit',{id:batch.id})}</div></article>`;
    }).join(''))).join('')+(batches.length?'':info('Партий готовки пока нет.'));
  }
  function shoppingRows(summary, scheduled = false) {
    const list=summary.shopping||[];
    const weekly=Array.isArray(list)?list:list.rows||list.items||[];
    if (!scheduled || !Object.keys(summary.shoppingByDate||{}).length) return weekly;
    const groups=Object.entries(summary.shoppingByDate);
    const result=groups.flatMap(([day,items])=>items.map(item=>{const overall=weekly.find(r=>(r.product||r.name)===(item.product||item.name)&&r.unit===item.unit)||{};return {...overall, ...item, purchaseDate:day, required:overall.required??item.required, toBuy:item.amount, cost:item.cost};}));
    const names=new Set(result.map(row=>`${row.product||row.name}|${row.unit}`));
    return [...result,...weekly.filter(row=>!names.has(`${row.product||row.name}|${row.unit}`))];
  }
  function renderShopping(summary) {
    const rows=shoppingRows(summary,true), costs=summary.cost||{};
    const dayValues=[...new Set(rows.map(r=>r.purchaseDate||r.date||r.shoppingDate).filter(Boolean))].sort();
    const grouped=dayValues.length>0;
    const filteredRows=shoppingDay==='all'||!grouped?rows:rows.filter(r=>(r.purchaseDate||r.date||r.shoppingDate)===shoppingDay);
    const departments=[...new Set(filteredRows.map(row=>row.department||row.category||'Продукты'))];
    return `<div class="wp-shopping-head"><div><h3>Список покупок</h3><p>${Number.isFinite(costs.total)?`Известная стоимость: ${fmt(costs.total)} ₽.`:'Стоимость пока неизвестна.'} ${costs.complete===false?'Часть цен требует уточнения.':''}</p>${costs.covered!==undefined?info(`Цены для ${costs.covered} из ${costs.totalItems} позиций.`):''}</div><div class="wp-actions">${action('Печать','print')}${action('Скачать список','export-shopping')}</div></div>
      ${grouped?`<label class="wp-field"><span>День закупок</span><select data-shopping-day><option value="all">Вся неделя</option>${dayValues.map(date=>`<option value="${esc(date)}"${shoppingDay===date?' selected':''}>${esc(date==='unassigned'?'День нужно уточнить':dayLabel(date,true))}</option>`).join('')}</select></label>`:''}
      ${departments.map(department=>section(department,filteredRows.filter(row=>(row.department||row.category||'Продукты')===department).map(renderShoppingRow).join(''))).join('') || info('Нет продуктов для закупки.')}
      ${details('Уточнить остатки и цены',renderInventory(false),editor?.type==='inventory')}`;
  }
  function renderShoppingRow(row) {
    const name=row.product||row.name;
    const date=row.purchaseDate||row.date||row.shoppingDate||plan.startDate;
    const key=`${plan.id}|${name}|${date}`;
    const bought=shared().bought?.[key];
    const unit=row.unit||'г';
    const required=row.required??row.requiredGrams, onHand=row.onHand??row.stockGrams, toBuy=row.toBuy??row.buyGrams;
    const isBought=bought===true || (Number.isFinite(bought?.amount) && Number.isFinite(toBuy) && bought.amount>=toBuy && bought.unit===unit);
    const unknown= row.unmeasured?.length ? ` · Уточнить: ${row.unmeasured.map(item=>typeof item==='string'?item:JSON.stringify(item)).join(', ')}`:'';
    return `<div class="wp-shopping-row"><div><strong>${esc(name)}</strong><p>Нужно: ${fmt(required)} ${esc(unit)} · дома: ${fmt(onHand)} ${esc(unit)} · купить: ${fmt(toBuy)} ${esc(unit)}${row.purchaseDate?` · ${esc(row.purchaseDate==='unassigned'?'День нужно уточнить':dayLabel(row.purchaseDate))}`:''}${esc(unknown)}</p>${row.status==='unmeasured'||row.status==='unknown'?info('Количество требует уточнения.'):''}${row.cost!==null&&row.cost!==undefined?info(`Стоимость ${fmt(row.cost)} ₽`):info('Цена требует уточнения.')}</div><label class="wp-choice"><input type="checkbox" data-bought="${esc(key)}" data-amount="${esc(toBuy??'')}" data-unit="${esc(unit)}"${isBought?' checked':''} ${!Number.isFinite(toBuy)?'data-unknown-quantity':''}><span>Куплено</span></label>${action('Уточнить запас','inventory-product',{product:name,unit},{small:true})}</div>`;
  }
  function renderInventory(standalone = true) {
    const state=shared(); const products= [...new Set(getRecipes().flatMap(r=>(r.ingredients||[]).map(i=>i.name||i.product||'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    const options=products.map(p=>`<option value="${esc(p)}"></option>`).join('');
    const unitOptions='<option value="г">г</option><option value="кг">кг</option><option value="мл">мл</option><option value="л">л</option><option value="шт">шт</option>';
    function form(type) { return `<form class="wp-data-form" data-form="${type}"><label class="wp-field"><span>Продукт</span><input name="product" list="wp-products-${type}" required maxlength="120" value="${esc(editor?.type==='inventory'&&type==='stock'?editor.product:'')}"><datalist id="wp-products-${type}">${options}</datalist></label><div class="wp-grid-2"><label class="wp-field"><span>${type==='price'?'Размер упаковки':'Количество'}</span><input name="amount" type="number" min="0.01" step="any" required></label><label class="wp-field"><span>Единица</span><select name="unit">${editor?.type==='inventory'&&type==='stock'?unitOptions.replace(`value="${esc(editor.unit)}"`,`value="${esc(editor.unit)}" selected`):unitOptions}</select></label></div>${type==='price'?`<div class="wp-grid-2"><label class="wp-field"><span>Цена упаковки, ₽</span><input name="price" type="number" min="0" step="0.01" required></label><label class="wp-field"><span>Дата цены</span><input name="date" type="date" value="${today()}" required></label></div><label class="wp-field"><span>Цена действует до (необязательно)</span><input name="validUntil" type="date"></label><label class="wp-field"><span>Магазин (необязательно)</span><input name="store" maxlength="120"></label>`:`<label class="wp-field"><span>Срок годности (если известен)</span><input name="expiresAt" type="date"></label>`}<button type="submit" class="btn btn-secondary wp-button">${type==='price'?'Сохранить цену':'Сохранить запас'}</button></form>`; }
    const stockList=(state.stock||[]).map(item=>`<li><span><strong>${esc(item.product)}</strong><br>${fmt(item.amount)} ${esc(item.unit)}${item.expiresAt?` · до ${esc(item.expiresAt)}`:''}</span>${action('Удалить','delete-stock',{id:item.id},{small:true})}</li>`).join('');
    const priceList=(state.prices||[]).slice().sort((a,b)=>b.date.localeCompare(a.date)).map(item=>`<li><span><strong>${esc(item.product)}</strong><br>${fmt(item.price)} ₽ за ${fmt(item.amount)} ${esc(item.unit)} · ${esc(item.date)}${item.store?` · ${esc(item.store)}`:''}${item.validUntil?` · до ${esc(item.validUntil)}`:''}</span>${action('Удалить','delete-price',{id:item.id},{small:true})}</li>`).join('');
    return `${standalone?'<section class="wp-section"><h3>Запасы и цены</h3>':''}<div class="wp-inventory"><div>${details('Количественные запасы',info('Точные остатки уменьшают потребность в покупке. Укажите количество каждой партии.')+form('stock')+(stockList?`<ul class="wp-selected-list">${stockList}</ul>`:''),editor?.type==='inventory')}</div><div>${details('Цены на упаковки',info('Цена применяется к указанной упаковке и дате. Срок актуальности можно указать отдельно; неизвестные и устаревшие цены требуют проверки.')+form('price')+(priceList?`<ul class="wp-selected-list">${priceList}</ul>`:''))}</div></div>${standalone?'</section>':''}`;
  }
  function renderHistory() {
    const state=shared();
    const list=(state.plans||[]).slice().sort((a,b)=>b.startDate.localeCompare(a.startDate)).map(item=>`<li><div><strong>${esc(rangeLabel(item.startDate))}</strong><p>${esc(item.participants.map(p=>p.name).join(', '))}${item.id===state.activeId?' · Активное меню':''}</p></div><div class="wp-actions">${action('Открыть','open-plan',{id:item.id},{small:true})}${action('Удалить','delete-plan',{id:item.id},{small:true,danger:true})}</div></li>`).join('');
    return section('История планов',list?`<ul class="wp-history-list">${list}</ul>`:info('Утверждённых недель пока нет.'));
  }
  function renderFeedback() {
    const entries=Object.entries(shared().feedback||{}).sort((a,b)=>(b[1]?.rating||0)-(a[1]?.rating||0));
    return section('Оценки блюд',`<form data-form="feedback" class="wp-data-form"><label class="wp-field"><span>Рецепт</span><select name="recipeId" required>${recipeSelect()}</select></label><label class="wp-field"><span>Оценка</span><select name="rating">${[5,4,3,2,1].map(n=>`<option value="${n}">${n} из 5</option>`).join('')}</select></label><button class="btn btn-secondary wp-button" type="submit">Сохранить оценку</button></form>${entries.length?`<ul class="wp-selected-list">${entries.map(([id,value])=>`<li><span>${esc(recipeTitle(id))}</span><strong>${fmt(value?.rating ?? value)} / 5</strong>${action('Убрать','delete-feedback',{id},{small:true})}</li>`).join('')}</ul>`:info('Оценок пока нет. Они помогают учитывать личные предпочтения.')}`);
  }
  function renderTransfer() {
    const status=weeklyStore.getStatus(); const states={off:'Выключена',idle:'Готова',pending:'Ожидает отправки',syncing:'Синхронизация',ok:'Данные синхронизированы',conflict:'Есть конфликт правок',error:'Ошибка синхронизации'};
    return section('Перенос и синхронизация',`<p>Семейную неделю, количественные запасы, цены, покупки и оценки можно перенести между устройствами. Индивидуальные ответы и черновик остаются локальными.</p><div class="wp-actions">${action('Скачать резервную копию','export')}${action('Скачать копию с локальными ответами','export-private')}</div><form class="wp-inline-form" data-form="import"><label class="wp-field"><span>Файл резервной копии недельного меню</span><input type="file" name="file" accept="application/json,.json" required></label><label class="wp-choice"><input type="checkbox" name="includePrivate"><span>Восстановить также локальные ответы</span></label><button class="btn btn-secondary wp-button" type="submit">Импортировать</button></form><hr class="wp-divider"><p><strong>Облачная синхронизация недельного меню:</strong> ${esc(states[status.state]||'—')}</p>${status.message?info(status.message):''}${!status.configured?info('Для обмена между устройствами сначала настройте облако книги в настройках.') : ''}<label class="wp-choice"><input type="checkbox" data-sync-toggle${status.enabled?' checked':''}><span>Разрешить синхронизацию общих недельных планов и списков</span></label><div class="wp-actions">${action('Синхронизировать сейчас','sync',{}, {disabled:!status.enabled||!status.configured||status.state==='syncing'})}</div>${status.conflicts?.length?`<div class="wp-conflicts"><h4>Конфликт изменений</h4>${status.conflicts.map(c=>`<article><p>${esc(Array.isArray(c.path)?c.path.join(' / '):c.path||'Запись недельного плана')}</p><details class="wp-details"><summary>Сравнить версии</summary><div class="wp-details-content"><p>На этом устройстве</p><pre>${esc(JSON.stringify(c.local,null,2))}</pre><p>В облаке</p><pre>${esc(JSON.stringify(c.remote,null,2))}</pre></div></details><div class="wp-actions">${action('Оставить свою версию','resolve-conflict',{id:c.id,choice:'local'})}${action('Принять облачную версию','resolve-conflict',{id:c.id,choice:'remote'})}</div></article>`).join('')}</div>`:''}`);
  }
  const draftHistory = [];
  function hasCheckedIssueWithEntry() {
    const issues=plan.issues||[];
    if(issues.some(issue=>Object.hasOwn(issue,'blocking')))return issues.some(issue=>issue.blocking===true);
    return plan.slots.some(slot=>(slot.unresolved||[]).some(issue=>/исключ[её]н|аллерген|подтвердить состав|индивидуально подтвердить|обязательных тегов|состав рецепта|состав или порция|недоступен; сохран[её]н снимок/i.test(reasonText(issue))&&slot.entries.some(entry=>issue.participantId?entry.portions?.[issue.participantId]>0:Object.values(entry.portions||{}).some(v=>v>0))));
  }
  function compareMetrics(p) {
    const total=weeklyPlanner.summarize(p,{...context(),answers});
    const filled=total.days.flatMap(d=>d.people).filter(x=>x.scheduled>0).reduce((out,row)=>({filled:out.filled+row.filled,scheduled:out.scheduled+row.scheduled,incomplete:out.incomplete+(row.totals.complete===false||row.totals.fiberComplete===false?1:0)}),{filled:0,scheduled:0,incomplete:0});
    const minutes=field=>total.cooking?.some(b=>!Number.isFinite(b[field]))?null:total.cooking?.reduce((sum,b)=>sum+b[field],0)||0;
    return {...filled,batches:p.batches.length,active:minutes('activeMinutes'),total:minutes('totalMinutes'),cost:total.cost};
  }
  function renderComparison() {
    if (!comparison) return info('Не удалось подготовить вариант.');
    const a=compareMetrics(plan),b=compareMetrics(comparison);
    const rows=[['Заполнено приёмов',`${a.filled}/${a.scheduled}`,`${b.filled}/${b.scheduled}`],['Дни участников с неполной пищевой ценностью',a.incomplete,b.incomplete],['Партий готовки',a.batches,b.batches],['Активное время, мин',fmt(a.active),fmt(b.active)],['Общее время готовки, мин',fmt(a.total),fmt(b.total)],['Известная стоимость, ₽',fmt(a.cost?.known??a.cost?.total),fmt(b.cost?.known??b.cost?.total)],['Покрытие цен',`${fmt((a.cost?.coverage??0)*100)}%`,`${fmt((b.cost?.coverage??0)*100)}%`]];
    return `<h3>Сравнение вариантов недели</h3>${info('Новый вариант построен по тем же ответам. Закреплённые блюда сохраняются. Утверждённая неделя сохранится до утверждения выбранного черновика.')}<div class="wp-table-scroll"><table class="wp-compare-table"><thead><tr><th>Показатель</th><th>Текущая</th><th>Новая</th></tr></thead><tbody>${rows.map(([label,left,right])=>`<tr><th scope="row">${esc(label)}</th><td>${esc(left)}</td><td>${esc(right)}</td></tr>`).join('')}</tbody></table></div><div class="wp-actions">${action('Выбрать новый черновик','choose-comparison',{}, {primary:true})}${action('Оставить текущую','close-editor')}</div>`;
  }
  function renderEditor(summary) {
    if (!editor) return '';
    if (editor.type === 'inventory') return '';
    const close=action('Закрыть','close-editor');
    const slot=editor.slot ? slotFor(editor.slot) : null;
    const entry=slot?.entries.find(e=>e.id===editor.entry);
    const portions=(entry?.portions||Object.fromEntries((slot?.participantIds||[]).map(id=>[id,answers?.participants.find(p=>p.id===id)?.portions||1])));
    const portionInputs=Object.entries(portions).map(([id,count])=>`<label class="wp-field"><span>${esc(memberName(id))}, порций</span><input type="number" name="portion:${esc(id)}" min="0" max="100" step="any" value="${Number(count)}" required></label>`).join('');
    let content='';
    switch(editor.type) {
      case 'comparison': content=renderComparison(); break;
      case 'review': {
        const unresolved=plan.slots.filter(slot=>(slot.unresolved||[]).length);
        const issues=(plan.issues||[]).filter(issue=>!issue.slotId);
        content=`<h3>Проверка перед утверждением</h3>${unresolved.length?`<ul class="wp-plain-list">${unresolved.flatMap(s=>(s.unresolved||[]).map(issue=>`<li>${esc(dayLabel(s.date))} · ${esc(MEALS[s.meal])} · ${esc(memberName(issue.participantId))}: ${esc(reasonText(issue))}</li>`)).join('')}</ul>`:info('Все выбранные позиции заполнены либо подтверждены вручную.')}${issues.length?`<ul class="wp-plain-list">${issues.map(issue=>`<li>${esc(reasonText(issue))}</li>`).join('')}</ul>`:''}${summary.cost?.complete===false?info('Оценка бюджета неполная.'):''}<div class="wp-actions">${hasCheckedIssueWithEntry()?info('В расписании есть блюда с неподтверждёнными или нарушенными строгими ограничениями. Снимите закрепление и замените либо уберите их перед утверждением.'):''}${unresolved.length||issues.length?'<label class="wp-choice"><input type="checkbox" data-approve-incomplete><span>Сохранить неполный план с показанными замечаниями.</span></label>':''}${action('Утвердить этот план','approve',{}, {primary:true,disabled:hasCheckedIssueWithEntry()})}${close}</div>`; break;
      }
      case 'replace': case 'add': {
        let candidates=[];
        try { candidates=weeklyPlanner.alternatives(plan,slot.id,entry?.id||null,answers,getRecipes(),context())||[]; } catch { /* безопасный выбор проверит addEntry/replace */ }
        if(editor.type==='add'&&!candidates.length) candidates=recipesSorted();
        content=`<h3>${editor.type==='replace'?'Заменить блюдо':'Добавить блюдо'}</h3><form class="wp-data-form" data-form="entry-recipe"><p>${esc(dayLabel(slot.date,true))} · ${esc(MEALS[slot.meal])}${entry?` · ${esc(batchFor(entry)?.recipeTitle)}`:''}</p>${info('Подтверждённые ограничения и доступность участников проверяются до применения.')}${candidates.length?`<label class="wp-field"><span>Рецепт</span><select name="recipeId" required>${recipeSelect('',candidates)}</select></label>${editor.type==='add'?`<div class="wp-grid-2">${portionInputs}</div><p class="wp-note" data-portion-note></p>`:''}<div class="wp-actions"><button class="btn btn-primary wp-button" type="submit">${editor.type==='replace'?'Заменить':'Добавить'}</button>${close}</div>`:info('Допустимые варианты отсутствуют.')+close}</form>`; break;
      }
      case 'portions': content=`<h3>Изменить порции</h3><form class="wp-data-form" data-form="entry-portions"><p>${esc(batchFor(entry)?.recipeTitle)}</p><div class="wp-grid-2">${portionInputs}</div><div class="wp-actions"><button class="btn btn-primary wp-button" type="submit">Сохранить</button>${close}</div></form>`; break;
      case 'move': {
        const destinations=plan.slots.filter(s=>s.id!==slot.id&&!s.locked&&Object.keys(portions).every(id=>s.participantIds.includes(id)));
        content=`<h3>Перенести блюдо</h3><form class="wp-data-form" data-form="entry-move"><p>${esc(batchFor(entry)?.recipeTitle)}</p><label class="wp-field"><span>Новый приём</span><select name="destination" required>${destinations.map(s=>`<option value="${esc(s.id)}">${esc(dayLabel(s.date,true))} · ${esc(MEALS[s.meal])}</option>`).join('')}</select></label><div class="wp-actions"><button class="btn btn-primary wp-button" type="submit"${destinations.length?'':' disabled'}>Перенести</button>${close}</div></form>`; break;
      }
      case 'skip': content=`<h3>Убрать блюдо</h3><p>${esc(batchFor(entry)?.recipeTitle)} будет удалён из этого приёма. Связанные порции и покупки пересчитаются.</p><div class="wp-actions">${action('Убрать из приёма','confirm-skip',{}, {danger:true})}${close}</div>`; break;
      case 'batch': {
        const batch=plan.batches.find(b=>b.id===editor.id);
        content=`<h3>Подтвердить готовку</h3><p>${esc(batch.recipeTitle)}</p><form class="wp-data-form" data-form="batch"><div class="wp-grid-2"><label class="wp-field"><span>Приготовлено порций</span><input type="number" name="actualServings" required min="0" step="any" value="${batch.actualServings??batch.servings}"></label><label class="wp-field"><span>Использовать до</span><input type="date" name="availableUntil" min="${esc(batch.cookDate)}" value="${esc(batch.availableUntil||batch.cookDate)}" required></label></div><label class="wp-choice"><input type="checkbox" name="confirmedStorage"${batch.confirmedStorage?' checked':''} required><span>Подтверждаю срок и условия безопасного хранения</span></label>${batch.actual?info('При уточнении количества готовых порций пищевая ценность одной порции меню будет пересчитана по сохранённому составу.'):''}<p class="wp-note">План не меняет потреблённые порции автоматически. Если фактическая партия меньше, скорректируйте расписание.</p><div class="wp-actions"><button class="btn btn-primary wp-button" type="submit">Сохранить</button>${close}</div></form>`; break;
      }
      case 'rate': content=`<h3>Оценить блюдо</h3><form class="wp-data-form" data-form="feedback"><p>${esc(recipeTitle(editor.id))}</p><input type="hidden" name="recipeId" value="${esc(editor.id)}"><label class="wp-field"><span>Оценка</span><select name="rating">${[5,4,3,2,1].map(n=>`<option value="${n}">${n} из 5</option>`).join('')}</select></label><div class="wp-actions"><button class="btn btn-primary wp-button" type="submit">Сохранить</button>${close}</div></form>`; break;
    }
    return `<section class="wp-editor" data-wp-editor tabindex="-1">${content}</section>`;
  }
  function validateStep(target) {
    if (target>=1) {
      if (!answers.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(answers.startDate) || !Number.isFinite(localDate(answers.startDate).getTime())) return 'Укажите дату начала недели.';
      if (!answers.participants.length) return 'Добавьте хотя бы одного участника.';
      if (!answers.meals.length || answers.participants.some(p=>!p.name.trim()||!Number.isFinite(p.portions)||p.portions<=0||!p.meals.some(meal=>answers.meals.includes(meal)))) return 'Для каждого участника укажите имя, положительное количество порций и хотя бы один приём пищи.';
    }
    if (target>=2) for(const p of answers.participants) for(const range of Object.values(p.targets||{})) {
      if ((range.min!==null&&range.min!==undefined&&range.min<0)||(range.max!==null&&range.max!==undefined&&range.max<0)||(Number.isFinite(range.min)&&Number.isFinite(range.max)&&range.min>range.max)) return `Проверьте диапазоны целей для ${p.name}.`;
    }
    if(target>=4) {
      const p=answers.preferences;
      if (!p.cookDays.length) return 'Выберите хотя бы один день готовки.';
      if (!p.shoppingDays.length) return 'Выберите хотя бы один день закупок.';
      if (p.budgetStrict&&p.budget===null) return 'Укажите сумму строгого бюджета.';
      if (p.batchCooking&&!p.batchMeals.length) return 'Выберите приёмы пищи для готовки партиями.';
    }
    return '';
  }
  function start(usePrevious = false, date = today()) {
    init();
    if (!root) return;
    if (storageBlocked) {show();return;}
    if ((plan?.status==='draft'||local().draft||local().mode==='questionnaire') && !confirm('Начать новый черновик? Текущий черновик будет заменён.')) return;
    root.hidden=false;
    answers=normalizeAnswers(newAnswers(date,usePrevious?answers:null));
    answers.requirementsConfirmed=false;
    step=0; mode='questionnaire'; plan=null; tab='schedule'; editor=null; draftHistory.length=0; lastApprovedId=null; baseRevision=null;
    notice=''; error=false; saveDraft(); render(); focusHeading();
  }
  function goStep(target) {
    if(target>step) { const problem=validateStep(target); if(problem) { notice=problem; error=true; render();return; } }
    step=target; notice=''; error=false; saveDraft(); render(); focusHeading();
  }
  async function generate(previous = null) {
    if (busy) return;
    const problem=validateStep(4);
    if(problem||!answers.requirementsConfirmed) { notice=problem||'Подтвердите проверку участников, порций и ограничений.'; error=true; render(); return; }
    busy=true; notice=''; error=false; render();
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    try {
      answers.seed=Date.now();
      const generated=weeklyPlanner.generate(answers,getRecipes(),context(previous));
      if(!generated?.slots) throw new Error('Подбор не вернул расписание.');
      if(previous?.status==='draft') draftHistory.push(copy(previous));
      if(previous&&generated.id!==previous.id)baseRevision=null;
      // Утверждённая неделя остаётся в истории; пересборка требует повторного утверждения.
      mode='result'; tab='schedule'; dayIndex=0; editor=null;
      setPlan(generated,'Меню подготовлено. Проверьте блюда и незаполненные позиции.');
    } catch (e) { notice=`Не удалось составить меню. ${e.message||''}`; error=true; }
    finally { busy=false; render(); focusHeading(); }
  }
  function mutatePlan(callback,message='Изменения сохранены.') {
    if(!plan) return;
    let succeeded=false;
    try {
      const previous=copy(plan);
      const result=callback(copy(plan));
      succeeded=setPlan(result,message);if(succeeded&&result?.status==='draft') draftHistory.push(previous);
    } catch (e) { notice=e.message||'Не удалось применить действие.'; error=true; }
    if(succeeded){editor=null;render();}else renderNoticeOnly();
  }
  function openEditor(next) {
    editor=next; notice=''; error=false; render();
    const panel=root.querySelector('[data-wp-editor]'); if(panel){panel.focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});}
  }
  function download(name,data,type='application/json') {
    const url=URL.createObjectURL(new Blob([data],{type})); const link=document.createElement('a'); link.href=url; link.download=name; document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function applyRecipeForm(type,data) {
    if(!canEditWithAnswers()) return;
    const portionValues=Object.fromEntries([...data].filter(([key])=>key.startsWith('portion:')).map(([key,value])=>[key.slice(8),Number(value)]));
    const c=context();
    const slot=editor.slot, entry=editor.entry;
    if(type==='entry-recipe' && editor.type==='replace') mutatePlan(p=>weeklyPlanner.replace(p,slot,entry,data.get('recipeId'),answers,getRecipes(),c));
    else if(type==='entry-recipe') mutatePlan(p=>weeklyPlanner.addEntry(p,slot,data.get('recipeId'),portionValues,answers,getRecipes(),c));
    else if(type==='entry-portions') mutatePlan(p=>weeklyPlanner.setPortions(p,slot,entry,portionValues,answers,getRecipes(),c));
    else if(type==='entry-move') mutatePlan(p=>weeklyPlanner.moveEntry(p,slot,entry,data.get('destination'),answers,getRecipes(),c));
  }
  async function onSubmit(event) {
    const form=event.target.closest('form[data-form]'); if(!form) return; event.preventDefault();
    const data=new FormData(form), type=form.dataset.form, state=shared();
    if(type==='guest') { const name=String(data.get('name')||'').trim(); if(!name)return; const guest=person(rid('guest'),name); guest.temporary=true; guest.meals=answers.meals.slice(); answers.participants.push(guest); answers.requirementsConfirmed=false; saveDraft(); render(); return; }
    if(['entry-recipe','entry-portions','entry-move'].includes(type)) { applyRecipeForm(type,data);return; }
    if(type==='batch') { const id=editor.id; mutatePlan(p=>{const batch=p.batches.find(b=>b.id===id);batch.status='cooked';batch.actualServings=Number(data.get('actualServings'));batch.availableUntil=data.get('availableUntil');batch.confirmedStorage=data.has('confirmedStorage');if(canEditWithAnswers())return weeklyPlanner.check(p,answers,getRecipes(),context());for(const slot of p.slots){const uses=slot.entries.filter(e=>e.batchId===batch.id);if(!uses.length)continue;const issue='Подтвердите количество и срок хранения готовой партии';slot.unresolved=(slot.unresolved||[]).filter(i=>reasonText(i)!==issue);if(batch.actualServings<batch.servings||batch.availableUntil<slot.date){for(const personId of new Set(uses.flatMap(e=>Object.keys(e.portions||{}))))slot.unresolved.push({participantId:personId,reason:issue});}}return p;},'Фактическая партия сохранена. Проверьте оставшиеся приёмы.');return; }
    if(type==='feedback') {if(updateShared({feedback:{...state.feedback,[String(data.get('recipeId'))]:{rating:Number(data.get('rating')),updatedAt:new Date().toISOString()}}},'Оценка сохранена.')){editor=null;render();}else renderNoticeOnly();return;}
    if(type==='stock'||type==='price') {
      const row={id:rid(type),product:String(data.get('product')).trim(),amount:Number(data.get('amount')),unit:String(data.get('unit')),updatedAt:new Date().toISOString()};
      if(type==='price'&&data.get('validUntil')&&String(data.get('validUntil'))<String(data.get('date'))){notice='Срок действия цены не может заканчиваться до даты цены.';error=true;renderNoticeOnly();return;}
      if(type==='price') Object.assign(row,{price:Number(data.get('price')),date:String(data.get('date')),store:String(data.get('store')).trim(),...(data.get('validUntil')?{validUntil:String(data.get('validUntil'))}:{})});
      else if(data.get('expiresAt')) row.expiresAt=String(data.get('expiresAt'));
      const key=type==='stock'?'stock':'prices';
      if(updateShared({[key]:[...(state[key]||[]),row]},type==='stock'?'Запас сохранён.':'Цена сохранена.')){editor=null;render();}else renderNoticeOnly();return;
    }
    if(type==='import') {
      const includePrivate=data.has('includePrivate');
      if(includePrivate&&!confirm('Восстановить также локальные индивидуальные ответы из файла?'))return;
      try { const file=data.get('file'); if(!file?.size)throw new Error('Выберите файл.'); const parsed=JSON.parse(await file.text());
        autoSaving=true; const result=weeklyStore.importData(parsed,{includePrivate}); autoSaving=false;
        if(feedback(result,'Данные недельного меню импортированы.')) initializeMode();
      } catch(e) { autoSaving=false;notice=`Не удалось импортировать. ${e.message||''}`; error=true; }
      render();return;
    }
  }
  function onChange(event) {
    const control=event.target;
    if(control.name==='recipeId'&&control.closest('[data-form=entry-recipe]')&&editor?.type==='add'){
      const recipe=getRecipes().find(r=>r.id===control.value),form=control.closest('form');let unknown=false;
      if(recipe&&typeof weeklyPlanner.portionFor==='function')for(const el of form.querySelectorAll('input[name^="portion:"]')){const member=answers?.participants.find(p=>p.id===el.name.slice(8));if(!member)continue;const count=weeklyPlanner.portionFor(member,recipe);if(Number.isFinite(count)){el.value=String(Math.round(count*1000)/1000);}else if(member.weightGrams)unknown=true;}
      const note=form.querySelector('[data-portion-note]');if(note)note.textContent=unknown?'Нет подтверждённого выхода некоторых порций. Укажите подходящее число порций вручную.':'';return;
    }
    if(control.dataset.path&&answers) {
      const field=JSON.parse(control.dataset.path); let value;
      if(control.hasAttribute('data-option')) {
        const previous=Array.isArray(getValue(field))?getValue(field):[];
        const option=control.dataset.type==='number'?Number(control.dataset.option):control.dataset.option;
        value=control.checked?[...new Set([...previous,option])]:previous.filter(v=>v!==option);
      } else if(control.hasAttribute('data-number')) value=control.value===''?null:Number(control.value);
      else if(control.hasAttribute('data-lines')) value=[...new Set(control.value.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean))];
      else value=control.type==='checkbox'?control.checked:control.value;
      if(field[0]==='startDate' && (!value||!Number.isFinite(localDate(value).getTime()))) { notice='Укажите корректную дату начала.';error=true;render();return; }
      setValue(field,value);
      if(field[0]==='meals') for(const p of answers.participants) { if(control.checked)p.meals=[...new Set([...p.meals,control.dataset.option])]; else p.meals=p.meals.filter(m=>m!==control.dataset.option); }
      if(field[0]==='startDate') answers.attendance={};
      cleanAttendance();
      if(field[0]!=='requirementsConfirmed') answers.requirementsConfirmed=false;
      saveDraft();
      if(control.type==='checkbox'&&field[0]!=='requirementsConfirmed') renderKeepingDetails();
      else if(field[0]==='startDate') {const calendar=root.querySelector('.wp-attendance-calendar');if(calendar)calendar.innerHTML=renderAttendance();}
      else if(control.hasAttribute('data-lines')) {const serialized=JSON.stringify(field);root.querySelectorAll('input[data-option]').forEach(item=>{if(item.dataset.path===serialized)item.checked=value.includes(item.dataset.option);});}
      return;
    }
    if(control.dataset.family&&answers) {
      const member=profiles().members.find(m=>m.id===control.dataset.family);
      if(!member) return;
      if(control.checked) { if(!answers.participants.some(p=>p.id===member.id)) {const p=person(member.id,member.name,profiles().favorites?.[member.id]);p.meals=answers.meals.slice();answers.participants.push(p);} }
      else answers.participants=answers.participants.filter(p=>p.id!==member.id);
      cleanAttendance();answers.requirementsConfirmed=false;saveDraft();render();return;
    }
    if(control.dataset.attendance&&answers) {
      const [date,meal]=control.dataset.attendance.split('|'), current=effectiveAttendance(date,meal), id=control.dataset.person;
      answers.attendance[control.dataset.attendance]=control.checked?[...new Set([...current,id])]:current.filter(p=>p!==id); answers.requirementsConfirmed=false;saveDraft();return;
    }
    if((control.dataset.addRecipe||control.dataset.addTag)&&control.value) {
      const field=JSON.parse(control.dataset.addRecipe||control.dataset.addTag);setValue(field,[...new Set([...(getValue(field)||[]),control.value])]);if(field.at(-1)==='confirmedRecipeIds'){const fingerprint=fingerprintFor(control.value,field[1]);if(fingerprint)setValue([...field.slice(0,-1),'confirmedRecipeFingerprints',control.value],fingerprint);}answers.requirementsConfirmed=false;saveDraft();renderKeepingDetails();return;
    }
    if(control.hasAttribute('data-day-picker')) {setDay(Number(control.value));return;}
    if(control.hasAttribute('data-shopping-day')) {shoppingDay=control.value;render();root.querySelector('[data-shopping-day]')?.focus({preventScroll:true});return;}
    if(control.dataset.bought) {
      const state=shared(), bought={...state.bought};
      if(control.checked) bought[control.dataset.bought]=control.hasAttribute('data-unknown-quantity')?true:{amount:Number(control.dataset.amount),unit:control.dataset.unit,updatedAt:new Date().toISOString()};
      else delete bought[control.dataset.bought]; updateShared({bought},'Отметка покупки сохранена.');renderKeepingDetails();return;
    }
    if(control.hasAttribute('data-sync-toggle')) {
      if(control.checked&&!confirm('Разрешить обмен семейными недельными планами, покупками, запасами, ценами и оценками через настроенное облако? Индивидуальные ответы не отправляются.')) {control.checked=false;return;}
      feedback(weeklyStore.setSyncEnabled(control.checked),control.checked?'Синхронизация разрешена.':'Синхронизация выключена.'); render();
    }
  }
  function setDay(index,focusButton=null) {
    const direction=Math.sign(index-dayIndex);dayIndex=Math.min(6,Math.max(0,index));render();
    const grid=root.querySelector('.wp-week-grid'),day=root.querySelector('.wp-day-active');
    if(grid&&day&&grid.scrollWidth>grid.clientWidth)grid.scrollLeft=day.offsetLeft-grid.offsetLeft;
    const next=focusButton!==null?Array.from(root.querySelectorAll('[data-action=day]')).find(el=>!el.disabled&&Number(el.dataset.index)===dayIndex+direction):null;
    (next||root.querySelector('[data-day-picker]'))?.focus({preventScroll:true});
  }
  function renderKeepingDetails() {
    const open=Array.from(root.querySelectorAll('details')).map((d,i)=>d.open?i:-1).filter(i=>i>=0);
    const active=document.activeElement, key=active?.dataset?.path;
    render(); const details=root.querySelectorAll('details');open.forEach(i=>{if(details[i])details[i].open=true;});
    if(key) Array.from(root.querySelectorAll('[data-path]')).find(el=>el.dataset.path===key && el.dataset.option===active.dataset.option)?.focus({preventScroll:true});
  }
  async function onClick(event) {
    const button=event.target.closest('button[data-action]'); if(!button||button.disabled) return;
    const d=button.dataset, act=d.action;
    if(act==='export-raw'){if(confirm('Исходные записи могут содержать личные ответы. Сохраните файл в защищённом месте. Продолжить?')){const raw={};for(const key of ['recipes.weekly.shared.v1','recipes.weekly.private.v1','recipes.sync.weekly.v1'])raw[key]=localStorage.getItem(key);download(`Недельное меню-исходные данные-${today()}.json`,JSON.stringify(raw,null,2));}return;}
    if(act==='retry-storage'){try{initializeMode();storageBlocked=false;}catch{storageBlocked=true;}render();return;}
    const state=shared();
    if(act==='new') return start();
    if(act==='new-previous') return start(true);
    if(act==='resume-questionnaire'){mode='questionnaire';saveDraft();render();focusHeading();return;}
    if(act==='resume-draft'){const saved=local();if(saved.draft){plan=saved.draft;answers=normalizeAnswers(saved.answers);baseRevision=saved.baseRevision??null;lastApprovedId=saved.answerPlanId||null;mode='result';tab='schedule';editor=null;notice='';render();}return;}
    if(act==='next-week') return start(true,dateOffset(plan.startDate,7));
    if(act==='step') return goStep(Number(d.index));
    if(act==='next-step') return goStep(step+1);
    if(act==='set-date') {answers.startDate=d.date;answers.attendance={};answers.requirementsConfirmed=false;saveDraft();render();return;}
    if(act==='remove-person') {answers.participants=answers.participants.filter(p=>p.id!==d.id);cleanAttendance();answers.requirementsConfirmed=false;saveDraft();render();return;}
    if(act==='remove-recipe') {const field=JSON.parse(d.field);setValue(field,(getValue(field)||[]).filter(id=>id!==d.id));if(field.at(-1)==='confirmedRecipeIds'){const fingerprints=getValue([...field.slice(0,-1),'confirmedRecipeFingerprints']);if(fingerprints)delete fingerprints[d.id];}answers.requirementsConfirmed=false;saveDraft();renderKeepingDetails();return;}
    if(act==='copy-restrictions') {const from=answers.participants.find(p=>p.id===d.from), to=answers.participants.find(p=>p.id===d.to);if(confirm(`Применить ограничения ${from.name} к ${to.name}?`)){ for(const key of ['excludeProducts','allergens','requireTags','warnProducts','targets','medicalStrict'])to[key]=copy(from[key]);to.confirmedRecipeIds=[];to.confirmedRecipeFingerprints={};answers.requirementsConfirmed=false;saveDraft();renderKeepingDetails();}return;}
    if(act==='close-questionnaire') {saveDraft();root.hidden=false;mode=plan?'result':'home';render();return;}
    if(act==='edit-answers') {mode='questionnaire';step=0;answers.requirementsConfirmed=false;saveDraft();render();focusHeading();return;}
    if(act==='generate') return generate(plan&&canEditWithAnswers()?plan:null);
    if(act==='regenerate') return generate(plan);
    if(act==='refresh-batches') {if(canEditWithAnswers())mutatePlan(p=>weeklyPlanner.refreshPlannedBatches(p,answers,getRecipes(),context()),'Расчёты запланированных партий обновлены. Проверьте изменения перед утверждением.');return;}
    if(act==='compare-week'){if(!canEditWithAnswers())return;try{comparison=weeklyPlanner.generate({...answers,seed:Date.now()},getRecipes(),context(plan));openEditor({type:'comparison'});}catch(e){notice=e.message;error=true;render();}return;}
    if(act==='choose-comparison'){if(comparison){const previous=copy(plan);if(setPlan(comparison,'Выбран новый черновик для проверки.')){draftHistory.push(previous);answers.seed=comparison.seed;saveDraft();}comparison=null;editor=null;render();}return;}
    if(act==='tab') {tab=d.tab;editor=null;notice='';render();root.querySelector('.wp-tab[aria-current=page]')?.focus({preventScroll:true});return;}
    if(act==='day') {setDay(Number(d.index),d.index);return;}
    if(act==='review-plan'){if(canEditWithAnswers()) {const checked=weeklyPlanner.check(plan,answers,getRecipes(),context());setPlan(checked);}return openEditor({type:'review'});}
    if(act==='approve') {if(canEditWithAnswers()){const checked=weeklyPlanner.check(plan,answers,getRecipes(),context());if(JSON.stringify(checked.issues)!==JSON.stringify(plan.issues)){setPlan(checked,'Проверка обновилась. Просмотрите новые замечания.');render();return;}}if(hasCheckedIssueWithEntry())return;const confirmIncomplete=root.querySelector('[data-approve-incomplete]');if(confirmIncomplete&&!confirmIncomplete.checked){notice='Подтвердите сохранение неполного плана с замечаниями.';error=true;render();return;}const approved=copy(plan);approved.status='approved';if(setPlan(approved,'План утверждён.')){lastApprovedId=plan.id;draftHistory.length=0;editor=null;saveDraft();}render();return;}
    if(act==='entry-edit') {
      const entry=slotFor(d.slot)?.entries.find(item=>item.id===d.entry);
      const batch=entry&&batchFor(entry);
      if(d.type==='portions'&&batch?.status==='planned'&&weeklyPlanner.staleBatches({batches:[batch]},getRecipes()).length) {
        notice='Обновите расчёты партии по текущему рецепту, затем измените порции.';error=true;renderNoticeOnly();return;
      }
      return openEditor({type:d.type,slot:d.slot,entry:d.entry});
    }
    if(act==='close-editor') {editor=null;comparison=null;render();return;}
    if(act==='lock-entry'||act==='lock-slot') {mutatePlan(p=>{const slot=p.slots.find(s=>s.id===d.slot);if(act==='lock-slot')slot.locked=!slot.locked;else {const entry=slot.entries.find(e=>e.id===d.entry);entry.locked=!entry.locked;}return p;});return;}
    if(act==='confirm-skip') {const {slot,entry}=editor;mutatePlan(p=>weeklyPlanner.removeEntry(p,slot,entry,answers,getRecipes(),context()));return;}
    if(act==='batch-edit') return openEditor({type:'batch',id:d.id});
    if(act==='view-recipe') {
      const batch=plan?.batches.find(item=>item.id===d.batch);
      if(batch&&weeklyPlanner.staleBatches({batches:[batch]},getRecipes()).length) {
        notice=batch.status==='cooked'?'Для готовой партии сохранён прежний расчёт, а карточка изменилась. Актуальный рецепт можно открыть отдельно в книге.':'Сначала обновите расчёты этой партии по текущему рецепту.';error=true;renderNoticeOnly();return;
      }
      if(typeof setView==='function'&&getRecipes().some(r=>r.id===d.id)) {
        selectedId=d.id;
        setView('recipes');
        openMobileDetail();
        const servings=batch?.status==='cooked'&&batch.actualServings>0?batch.actualServings:batch?.servings;
        const target = batch?.status === 'planned' ? weeklyPlanner.cookTarget(plan, batch) : null;
        if(Number.isFinite(servings)&&servings>0&&typeof setRecipeScaleForServings==='function')setRecipeScaleForServings(d.id,servings,target);
      }
      return;
    }
    if(act==='rate-entry') return openEditor({type:'rate',id:d.id});
    if(act==='undo') {if(plan?.status==='draft'&&draftHistory.length){plan=draftHistory.pop();if(plan.status==='approved')baseRevision=revisionOf(plan);saveDraft('Последнее изменение черновика отменено.');}else {autoSaving=true;const result=weeklyStore.undo();autoSaving=false;if(feedback(result,'Последнее изменение отменено.')){plan=shared().plans.find(p=>p.id===plan?.id)||null;baseRevision=revisionOf(plan);if(!plan)mode='home';}}render();return;}
    if(act==='open-plan') {autoSaving=true;const result=weeklyStore.setActive(d.id);autoSaving=false;if(feedback(result)){plan=shared().plans.find(p=>p.id===d.id);baseRevision=revisionOf(plan);mode='result';tab='schedule';editor=null;dayIndex=0;}render();return;}
    if(act==='delete-plan') {if(!confirm('Удалить выбранный недельный план?'))return;autoSaving=true;const result=weeklyStore.deletePlan(d.id);autoSaving=false;if(feedback(result,'План удалён.')){if(plan?.id===d.id){plan=null;mode='home';} if(lastApprovedId===d.id)lastApprovedId=null;}render();return;}
    if(act==='inventory-product') {editor={type:'inventory',product:d.product,unit:d.unit};render();root.querySelector('[data-form="stock"] input[name="product"]')?.focus();return;}
    if(act==='delete-stock'||act==='delete-price') {const key=act==='delete-stock'?'stock':'prices';if(confirm('Удалить эту запись?')){updateShared({[key]:state[key].filter(row=>row.id!==d.id)},'Запись удалена.');renderKeepingDetails();}return;}
    if(act==='delete-feedback') {const newFeedback={...state.feedback};delete newFeedback[d.id];updateShared({feedback:newFeedback},'Оценка удалена.');render();return;}
    if(act==='print') {window.print();return;}
    if(act==='export'||act==='export-private') {const includePrivate=act==='export-private';if(includePrivate&&!confirm('Копия будет содержать индивидуальные ответы и ограничения. Сохраните её в защищённом месте. Продолжить?'))return; const data=weeklyStore.exportData({includePrivate});download(`Недельное меню-${today()}${includePrivate?'-локальные-ответы':''}.json`,JSON.stringify(data,null,2));return;}
    if(act==='export-shopping') {const sum=summarize(); const rows=shoppingRows(sum);const text=`Покупки ${rangeLabel(plan.startDate)}\n\n`+rows.map(row=>`${row.product||row.name}\tНужно: ${fmt(row.required)} ${row.unit||''}\tКупить: ${fmt(row.toBuy)} ${row.unit||''}\t${Number.isFinite(row.cost)?fmt(row.cost)+' ₽':'цена неизвестна'}`).join('\n');download(`Покупки-${plan.startDate}.txt`,text,'text/plain;charset=utf-8');return;}
    if(act==='sync') {const result=await weeklyStore.sync();if(result?.conflicts?.length){notice='Выберите версии записей в конфликте.'; error=true;}else feedback(result,'Синхронизация завершена.');if(plan?.status==='approved'){plan=shared().plans.find(p=>p.id===plan.id)||plan;baseRevision=revisionOf(plan);}render();return;}
    if(act==='resolve-conflict') {const result=weeklyStore.resolveConflict(d.id,d.choice);if(result?.conflicts?.length){notice='Есть ещё конфликты для проверки.';error=false;}else feedback(result,'Конфликт разрешён.');if(plan?.status==='approved'){plan=shared().plans.find(p=>p.id===plan.id)||plan;baseRevision=revisionOf(plan);}render();return;}
  }
  function openDay(id, date, targetTab) {
    if (busy || editor || mode === "questionnaire" || plan?.status === "draft") {
      notice = "Закончите редактирование текущего плана или вернитесь к утверждённому расписанию.";
      renderNoticeOnly();
      return;
    }
    const next = shared().plans.find(p => p.id === id);
    if (!next) return;
    plan = next;
    mode = "result";
    baseRevision = revisionOf(plan);
    tab = targetTab === "shopping" ? "shopping" : "schedule";
    dayIndex = Math.max(0, Array.from({ length: 7 }, (_, i) => dateOffset(plan.startDate, i)).indexOf(date));
    notice = "";
    render();
    focusHeading();
  }
  return { init, render, show, hide, openDay, cookTargets, attachCookResult, start: () => start() };
})();
