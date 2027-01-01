// Локальный расчёт недельного меню. Не изменяет книгу, настройки и ручное меню.
const weeklyPlanner = (() => {
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const METRICS = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
  const DAY = 86400000;
  const EPSILON = 1e-8;
  const list = value => Array.isArray(value) ? value : [];
  const clone = value => JSON.parse(JSON.stringify(value));
  const normal = value => String(value ?? '').toLowerCase().replace(/ё/g, 'е').trim();
  const num = value => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null;
  const positive = value => num(value) > 0 ? num(value) : null;
  const sum = values => values.reduce((a, b) => a + b, 0);
  const distinct = values => [...new Set(values)];
  const same = (left, right) => normal(left) === normal(right);
  const asSet = values => new Set(list(values).map(normal));
  const valueId = value => String(value && typeof value === 'object' ? value.id ?? value.recipeId ?? value.product ?? value.name ?? '' : value ?? '');
  const ids = values => list(values).map(valueId).filter(Boolean);
  const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  const dateAt = (date, offset) => new Date(Date.parse(date) + offset * DAY).toISOString().slice(0, 10);
  const weekday = date => (new Date(date).getUTCDay() + 6) % 7;
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  function hash(value) {
    let result = 2166136261;
    for (const char of String(value)) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
    return result >>> 0;
  }
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    return value ?? null;
  }
  // Подтверждение относится к конкретному составу, а не только к ID карточки.
  function fingerprint(recipe) {
    if (!recipe || !recipe.id) return null;
    const meta = recipe.weeklyMeta || {};
    const ingredients = list(recipe.ingredients).map(ingredient => {
      const product = productFor(ingredient.product || ingredient.name);
      return { ingredient, product: product ? { name: product.name, category: product.category, allergens: product.allergens, allergensVerified: product.allergensVerified, ingredients: product.ingredients, composition: product.composition, units: product.units } : null };
    });
    const text = JSON.stringify(canonical({ id: recipe.id, ingredients, tags: recipe.tags, method: recipe.method, servings: recipe.servings, allergens: meta.allergens || recipe.allergens }));
    return `v1-${hash(text).toString(16).padStart(8, '0')}${hash('verified|' + text.split('').reverse().join('')).toString(16).padStart(8, '0')}`;
  }
  function confirmationFingerprint(recipe, member) {
    const composition = typeof recipe === 'string' ? recipe : fingerprint(recipe);
    if (!composition) return null;
    const profile = JSON.stringify(canonical({ allergens: distinct(ids(member?.allergens).map(normal)).sort(), exclusions: distinct(ids(member?.excludeProducts).map(normal)).sort(), tags: distinct(ids(member?.requireTags).map(normal)).sort(), medicalStrict: Boolean(member?.medicalStrict), requireConfirmation: Boolean(member?.requireConfirmation) }));
    return `${composition}-${hash(profile).toString(16).padStart(8, '0')}`;
  }
  function productFor(name) { return typeof findProduct === 'function' ? findProduct(name) : null; }
  function grams(amount, unit, product) {
    amount = num(amount);
    if (amount === null || amount < 0 || !unit) return null;
    if (same(unit, 'по вкусу')) return null;
    if (!product) {
      if (same(unit, 'кг')) return amount * 1000;
      if (same(unit, 'г')) return amount;
      return null;
    }
    const factor = typeof getUnitsForProduct === 'function' ? getUnitsForProduct(product)[unit] : product.units?.[unit];
    if (positive(factor) === null) return null;
    return typeof toGrams === 'function' ? toGrams(amount, unit, product) : amount * factor;
  }

  function minutes(value) {
    if (typeof value === 'number') return positive(value);
    const text = normal(value).replace(/(\d+(?:[,.]\d+)?)\s*[-–—]\s*(\d+(?:[,.]\d+)?)/g, '$2');
    if (!text || /маринован|выдержк|ночь|сут|зависит|плюс|более|от\s+\d|не менее/.test(text)) return null;
    if (/^\d+(?:[,.]\d+)?$/.test(text)) return positive(text.replace(',', '.'));
    const hours = [...text.matchAll(/(\d+(?:[,.]\d+)?)\s*(?:час(?:а|ов)?|ч(?:\.?(?=\s|$))|h\b)/g)];
    const mins = [...text.matchAll(/(\d+(?:[,.]\d+)?)\s*(?:мин|m\b)/g)];
    if (!hours.length && !mins.length) return null;
    return positive(sum(hours.map(m => Number(m[1].replace(',', '.')) * 60)) + sum(mins.map(m => Number(m[1].replace(',', '.')))));
  }
  function normalizedDevice(value) {
    const text = normal(value);
    if (/духов|oven/.test(text)) return 'духовка';
    if (/мультивар|multicook/.test(text)) return 'мультиварка';
    if (/паровар|steamer/.test(text)) return 'пароварка';
    if (/блендер|blender/.test(text)) return 'блендер';
    if (/миксер|mixer/.test(text)) return 'миксер';
    if (/свч|микроволн|microwave/.test(text)) return 'микроволновка';
    if (/аэрогрил|air.?fry/.test(text)) return 'аэрогриль';
    if (/вафельниц|waffle/.test(text)) return 'вафельница';
    if (/плит|сковород|кастрюл|сотейник|ковш|казан|stove|hob|pan/.test(text)) return 'плита';
    if (/гриль|grill/.test(text)) return 'гриль';
    if (/холодильник|морозильник|fridge|freezer/.test(text)) return 'холодильник';
    return text;
  }
  function roleInfo(recipe) {
    const category = normal(typeof recipeCatalog==="undefined" ? recipe.category : recipeCatalog.category(recipe));
    const explicit = list(recipe.weeklyMeta?.mealTypes || recipe.mealTypes).filter(meal => MEALS.includes(meal));
    let role = 'main';
    let mealTypes = ['lunch', 'dinner'];
    if (/завтрак/.test(category)) { role = 'breakfast'; mealTypes = ['breakfast']; }
    else if (/суп/.test(category)) { role = 'soup'; mealTypes = ['lunch', 'dinner']; }
    else if (/гарнир/.test(category)) { role = 'side'; }
    // В общей категории «Закуски и соусы» фаршированные блюда можно подать отдельно.
    else if (/закуск/.test(category) && /^фарширован/.test(normal(recipe.title))) { role = 'snack'; mealTypes = ['snack']; }
    else if (/соус/.test(category)) { role = 'sauce'; mealTypes = []; }
    else if (/напит/.test(category)) { role = 'drink'; mealTypes = ['breakfast', 'snack']; }
    else if (/вафл/.test(category)) { role = 'breakfast'; mealTypes = ['breakfast', 'snack']; }
    else if (/выпечк|десерт|перекус|закуск|салат/.test(category)) { role = 'snack'; mealTypes = ['snack']; }
    else if (/заготов|консерв|настой|алкогол/.test(category)) { role = 'other'; mealTypes = []; }
    return { role, mealTypes: explicit.length ? explicit : mealTypes };
  }
  function recipeDevices(recipe) {
    const meta = recipe.weeklyMeta || {};
    const steps = list(recipe.steps);
    const reported = [...list(meta.devices), ...list(recipe.devices), ...steps.map(step => step?.device)].filter(Boolean);
    const byMethod = { boil: 'плита', fry: 'плита', stew: 'плита', bake: 'духовка', steam: 'пароварка', saute: 'плита', grill: 'гриль' };
    steps.forEach(step => { if (!step?.device && byMethod[step?.method]) reported.push(byMethod[step.method]); });
    if (!reported.length && byMethod[recipe.method]) reported.push(byMethod[recipe.method]);
    if (/вафл/.test(normal(recipe.category))) reported.push('вафельница');
    return distinct(reported.map(normalizedDevice).filter(Boolean));
  }
  function catalog(recipes) {
    return list(recipes).filter(recipe => recipe && recipe.id).map(recipe => {
      const meta = recipe.weeklyMeta || {};
      const calculated = typeof calcRecipe === 'function' ? calcRecipe(recipe) : { rows: [], total: {} };
      const { rows, total } = calculated;
      const baseServings = positive(total.servings ?? recipe.baseServings);
      const measuredPerServingGrams = total.yieldMeasured && baseServings ? positive(total.perServing?.grams) : null;
      const nutrition = { complete: Boolean(baseServings && total.complete), fiberComplete: Boolean(baseServings && total.fiberComplete), known: {} };
      METRICS.forEach(metric => {
        const complete = metric === 'fiber' ? nutrition.fiberComplete : nutrition.complete;
        nutrition[metric] = complete ? num(total.perServing?.[metric]) : null;
        const hasKnownData = complete || metric === 'fiber' || total.hasMeasuredIngredients;
        nutrition.known[metric] = baseServings && hasKnownData && !total.referenceInvalid && recipe.nutritionReview?.status !== 'needs-review'
          ? num(total.perServing?.[metric === 'fiber' ? 'fiberKnown' : metric]) : null;
      });
      const ingredients = list(recipe.ingredients).map((ingredient, i) => {
        const name = String(ingredient.product || ingredient.name || '').trim();
        const product = productFor(name);
        const byTaste = same(ingredient.unit, 'по вкусу');
        const net = grams(ingredient.amount, ingredient.unit, product);
        const waste = typeof ingredientWaste === 'function' ? ingredientWaste(ingredient, product) : 0;
        const gross = net === null ? null : net / (1 - waste / 100);
        return { name, product: name, amount: num(ingredient.amount), unit: ingredient.unit || '', grams: net, grossGrams: gross,
          ...(ingredient.discardedGrams == null ? {} : { discardedGrams: ingredient.discardedGrams }), known: Boolean(rows[i]?.known), byTaste,
          category: product?.category || '', allergens: distinct([...list(ingredient.allergens), ...list(product?.allergens)]),
          allergensVerified: Boolean(ingredient.allergensVerified || product?.allergensVerified) };
      });
      const activeMinutes = minutes(meta.activeMinutes ?? recipe.activeMinutes ?? recipe.activeTime);
      const totalMinutes = minutes(meta.totalMinutes ?? recipe.totalMinutes ?? recipe.time) ?? (
        list(recipe.steps).length && recipe.steps.every(step => positive(step.minutes)) ? sum(recipe.steps.map(step => Number(step.minutes))) : null);
      const devices = recipeDevices(recipe);
      const roles = roleInfo(recipe);
      const metadata = typeof recipeCatalog==="undefined" ? recipe : recipeCatalog.describe(recipe);
      const tags = list(metadata.tags).map(normal);
      const mainItems = ingredients.filter(item => /мясо|крупы|бобовые|молочные|овощи|фрукты/.test(normal(item.category)) && item.grams > 0).sort((a, b) => b.grams - a.grams);
      return { recipe, fingerprint: fingerprint(recipe), id: String(recipe.id), recipeId: String(recipe.id), title: String(recipe.title || recipe.id), category: metadata.category || '', tags, ...roles,
        baseServings, measuredPerServingGrams, nutrition, complete: nutrition.complete, fiberComplete: nutrition.fiberComplete, ingredients, activeMinutes, totalMinutes, devices, device: devices[0] || null,
        family: String(meta.family || recipe.family || mainItems[0]?.name || ''), mainProduct: mainItems[0]?.name || '',
        makeAhead: meta.makeAhead ?? recipe.makeAhead ?? null, allergens: list(meta.allergens || recipe.allergens),
        status: { servings: baseServings ? 'known' : 'unknown', nutrition: nutrition.complete ? 'complete' : 'partial', fiber: nutrition.fiberComplete ? 'complete' : 'partial', activeTime: activeMinutes === null ? 'unknown' : 'known', totalTime: totalMinutes === null ? 'unknown' : 'known', ingredients: ingredients.length && ingredients.every(item => item.known) ? 'known' : 'partial' } };
    });
  }

  // Проверка совпадений нужна также для явных исключений продуктов. Состав и следы
  // аллергенов не определяются по названию карточки или её тегу.
  const ALLERGENS = [
    [/глютен|пшениц|wheat|gluten/, /пшениц|рожь|ржан|ячмен|перлов|булгур|кускус|манн|макарон|паниров|хлеб|овся|овес|глютен|wheat|gluten/],
    [/молок|лактоз|молоч|казеин|milk|dairy|lactose/, /молок|молоч|казеин|лактоз|творог|сыр(?!ая|ой|ье)|сметан|кефир|йогурт|сливк|сливоч|ряжен|простокваш|пахт|сыворот|milk|dairy/],
    [/яйц|egg/, /яйц|яич|меланж|egg/],
    [/арахис|peanut/, /арахис|peanut/],
    [/орех|nuts?/, /орех|миндал|фундук|кешью|фисташ|пекан|макадам|nuts?/],
    [/со[яе]|soy/, /со[яе]|тофу|темпе|миса|soy/],
    [/рыб|fish/, /рыб|лосос|семг|форел|тунец|треск|камбал|минтай|скумбри|сельд|горбуш|судак|щук|карп|окун|хек|пикш|икр|fish/],
    [/морепродукт|ракообраз|моллюск|shellfish|crustacean/, /кревет|кальмар|морепродукт|миди|краб|омар|раков|устриц|моллюск|shellfish/],
    [/кунжут|sesame/, /кунжут|тахин|sesame/],
    [/горчиц|mustard/, /горчиц|mustard/],
    [/сельдер|celery/, /сельдер|celery/],
    [/люпин|lupin/, /люпин|lupin/],
    [/сульфит|sulphi?te/, /сульфит|sulphi?te/]
  ];
  const COMPOSITE = /соус|смес|маринад|бульон|колбас|сосиск|полуфабрикат|фарш|паниров|майонез|кетчуп|песто|джем|варенье|духовк|пюре готов|готовый|приправа|батончик|шоколад|хлеб|печенье|крекер|макарон|мюсли|паста|суп|консерв|разрыхлитель|дрожж|крахмал|масло растительное|растительное масло/;
  const MEDICAL_TAG = /крона|ceded|cded|ibd|взк|щадящ|низк.+клетчат|low.fib|ремисси|обострен/;
  function matchesProduct(name, excluded) {
    const text = normal(name), key = normal(excluded);
    if (!key) return false;
    if (text === key || text.startsWith(`${key} `) || text.startsWith(`${key} (`)) return true;
    // Совпадение цельного слова внутри названия, в том числе «молоко сухое».
    const words = text.match(/[\p{L}\p{N}]+/gu) || [];
    const excludedWords = key.match(/[\p{L}\p{N}]+/gu) || [];
    return excludedWords.length > 0 && words.some((word, index) => excludedWords.every((excludedWord, offset) => words[index + offset] === excludedWord));
  }
  function allergenMatch(name, allergen) {
    const text = normal(name);
    const pair = ALLERGENS.find(([key]) => key.test(normal(allergen)));
    return pair ? pair[1].test(text) : matchesProduct(text, allergen);
  }
  function portionFor(member, item) {
    const weight = positive(member?.weightGrams);
    if (!weight) return positive(member?.portions) || 1;
    let measured = positive(item?.measuredPerServingGrams);
    if (!Object.hasOwn(item || {}, 'measuredPerServingGrams') && item && typeof calcRecipe === 'function') {
      const total = calcRecipe(item).total;
      measured = total.yieldMeasured ? positive(total.perServing?.grams) : null;
    }
    return measured ? weight / measured : null;
  }
  function ruleCheck(item, member, meal, prefs, explicitPortions = false) {
    if (!item.mealTypes.includes(meal)) return 'Нет блюда для выбранного приёма пищи';
    if (item.tags.includes('основа') || /настойк|алкоголь/.test(normal(item.title)) || item.ingredients.some(ingredient => /водка|коньяк|спирт пищевой/.test(normal(ingredient.name)))) return 'Блюдо не предназначено для автоматического меню';
    if (!item.baseServings) return 'Не указан размер порции';
    if (!explicitPortions && positive(member.weightGrams) && !positive(item.measuredPerServingGrams)) return 'Нет подтверждённого выхода готового блюда для расчёта веса порции';
    if (!item.ingredients.length || item.recipe.nutritionReview?.status === 'needs-review') return 'Состав рецепта требует проверки';
    if (ids(member.avoidRecipes).includes(item.id) || ids(prefs.avoidRecipes).includes(item.id)) return 'Блюдо исключено пользователем';
    const requiredTags = ids(member.requireTags).map(t=>normal(typeof recipeCatalog==="undefined" ? t : recipeCatalog.tag(t)));
    if (requiredTags.some(tag => !item.tags.includes(tag) &&
      !(tag === 'быстро' && item.tags.includes('до 30 минут')))) return 'Нет всех обязательных тегов';
    const exclusions = ids(member.excludeProducts);
    const confirmed = ids(member.confirmedRecipeIds).includes(item.id) && item.fingerprint && member.confirmedRecipeFingerprints?.[item.id] === confirmationFingerprint(item.fingerprint, member);
    if (item.ingredients.some(ingredient => exclusions.some(excluded => matchesProduct(ingredient.name, excluded)))) return 'Исключённый продукт в составе';
    const allergens = ids(member.allergens);
    if (allergens.some(allergen => item.allergens.some(value => allergenMatch(value, allergen)) || item.ingredients.some(ingredient =>
      allergenMatch(ingredient.name, allergen) || ingredient.allergens.some(value => allergenMatch(value, allergen))))) return 'Исключённый аллерген в составе';
    // Таблица пищевой ценности не подтверждает аллергенный состав и возможные следы.
    if (allergens.length && !confirmed && item.ingredients.some(ingredient => !ingredient.allergensVerified)) return 'Нужно подтвердить отсутствие выбранных аллергенов в составе';
    if ((exclusions.length || requiredTags.some(tag => MEDICAL_TAG.test(tag))) && !confirmed && item.ingredients.some(ingredient =>
      !ingredient.allergensVerified && (!ingredient.known || COMPOSITE.test(normal(ingredient.name))))) return 'Нужно подтвердить состав ингредиентов';
    if (!confirmed && (member.requireConfirmation || requiredTags.some(tag => /ceded|cded|ibd.aid/.test(tag)) || (member.medicalStrict && requiredTags.some(tag => MEDICAL_TAG.test(tag))))) return 'Нужно индивидуально подтвердить блюдо';
    if (list(prefs.devices).length && item.devices.some(device => !list(prefs.devices).map(normalizedDevice).includes(device))) return 'Недоступная техника';
    if (prefs.timeStrict && positive(prefs.activeMinutes) && positive(prefs.weekendActiveMinutes ?? prefs.activeMinutes) && item.activeMinutes === null) return 'Активное время неизвестно';
    if (prefs.timeStrict && positive(prefs.totalMinutes) && positive(prefs.weekendTotalMinutes ?? prefs.totalMinutes) && item.totalMinutes === null) return 'Общее время неизвестно';
    if (METRICS.some(metric => member.targets?.[metric]?.strict && (num(member.targets[metric].min) !== null || num(member.targets[metric].max) !== null) && item.nutrition[metric] === null)) return 'Нет полного расчёта обязательного показателя питания';
    return null;
  }

  function normalizeAnswers(answers = {}) {
    const startDate = validDate(answers.startDate) ? answers.startDate : today();
    const meals = list(answers.meals).filter(meal => MEALS.includes(meal));
    const participants = list(answers.participants).filter(member => member?.id).map(member => ({ ...member, id: String(member.id), name: String(member.name || 'Участник'),
      portions: positive(member.portions) || 1, meals: Array.isArray(member.meals) ? member.meals.filter(meal => MEALS.includes(meal)) : meals.length ? meals : MEALS.slice(0, 3) }));
    return { ...answers, startDate, participants, meals: meals.length ? meals : distinct(participants.flatMap(member => member.meals)), preferences: answers.preferences || {}, seed: answers.seed ?? 0 };
  }
  function slotsFor(answers) {
    const slots = [];
    for (let day = 0; day < 7; day++) {
      const date = dateAt(answers.startDate, day);
      for (const meal of MEALS.filter(meal => answers.meals.includes(meal))) {
        const key = `${date}|${meal}`;
        const attendance = answers.attendance?.[key];
        const participantIds = answers.participants.filter(member => member.meals.includes(meal) && (!Array.isArray(attendance) || attendance.map(String).includes(member.id))).map(member => member.id);
        slots.push({ id: key, date, meal, participantIds, entries: [], locked: false, unresolved: [] });
      }
    }
    return slots;
  }
  function snapshot(item) {
    return { ingredients: item.ingredients.map(({ allergens, allergensVerified, ...ingredient }) => ingredient), nutrition: clone(item.nutrition), baseServings: item.baseServings, measuredPerServingGrams: item.measuredPerServingGrams,
      activeMinutes: item.activeMinutes, totalMinutes: item.totalMinutes, mealTypes: [...item.mealTypes], devices: [...item.devices], family: item.family };
  }
  function batchFor(item, slot, plan) {
    const stem = `${slot.id}:${item.id}`;
    let id = stem, index = 1;
    while (plan.batches.some(batch => batch.id === id)) id = `${stem}:${index++}`;
    const instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return { id, instanceId, recipeId: item.id, recipeTitle: item.title, cookDate: slot.date, baseServings: item.baseServings, servings: 0, snapshot: snapshot(item), status: 'planned' };
  }
  function availableDays(prefs, key) { return Array.isArray(prefs[key]) ? prefs[key].map(Number) : [0, 1, 2, 3, 4, 5, 6]; }
  function batchAgeAllowed(prefs, item = null) {
    if (!prefs.batchCooking || item?.makeAhead === false) return 0;
    return Math.max(0, Math.min(7, Math.floor(num(prefs.batchDays ?? prefs.maxLeftoverDays ?? prefs.batchDaysLimit ?? prefs.maxStorageDays ?? prefs.leftoverDays) ?? 1)));
  }
  function chooseBatch(plan, slot, item, portions, prefs, probe = false) {
    const existing = plan.batches.find(batch => {
      if (batch.recipeId !== item.id || batch.cookDate > slot.date || !sameBatchRecipe(batch, item)) return false;
      // Новое назначение по исходному рецепту не должно автоматически
      // использовать готовую партию с другой рецептурой или пищевой ценностью.
      if (batch.actual && (actualCompositionChanged(batch) || !sameNutrition(batchNutrition(batch), item.nutrition))) return false;
      const age = Math.round((Date.parse(slot.date) - Date.parse(batch.cookDate)) / DAY);
      const sameSlot = slot.entries.some(entry => entry.batchId === batch.id);
      const allowedMeal = !Array.isArray(prefs.batchMeals) || prefs.batchMeals.includes(slot.meal);
      if (!sameSlot && (!prefs.batchCooking || !allowedMeal)) return false;
      if (batch.status === 'cooked') return validDate(batch.availableUntil) && batch.availableUntil >= slot.date && batch.confirmedStorage === true && positive(batch.actualServings) !== null && (Number(batch.actualServings) - Number(batch.servings || 0) >= portions - EPSILON);
      return age <= batchAgeAllowed(prefs, item) && (!batch.availableUntil || batch.availableUntil >= slot.date);
    });
    if (existing) return existing;
    if (!availableDays(prefs, 'cookDays').includes(weekday(slot.date))) return null;
    if (probe) return {};
    return batchFor(item, slot, plan);
  }
  function emptyNutrition() { return { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, known: { kcal: null, protein: null, fat: null, carbs: null, fiber: null }, complete: true, fiberComplete: true, portions: 0, meals: 0 }; }
  // При подборе первый приём прибавляется к нулю. В отчёте без блюд итог неизвестен.
  function reportTotals(total) {
    if (total.meals) return total;
    return { ...total, ...total.known, complete: false, fiberComplete: false };
  }
  // Сохранённые планы могут содержать лишь известную часть показателя.
  const nutrient = value => Number.isFinite(value) && value >= 0 ? value : null;
  // Состав и общая пищевая ценность готовки заморожены. Если число порций
  // позже уточнили в меню недели, меняется только деление этого объёма.
  function batchNutrition(batch) {
    const source = batch?.actual ? batch.actual.nutrition : batch?.snapshot?.nutrition;
    if (!source) return null;
    const servings = positive(batch.actualServings);
    const recorded = positive(batch.actual?.servings);
    const factor = !batch.actual ? 1 : servings && recorded ? recorded / servings : null;
    const result = { known: {} };
    for (const metric of METRICS) {
      const flag = metric === 'fiber' ? 'fiberComplete' : 'complete';
      const partial = source[flag] === false || (!batch.actual && batch.snapshot[flag] === false);
      const value = partial ? null : nutrient(source[metric]);
      const known = nutrient(source.known?.[metric]) ?? value;
      result[metric] = factor && value !== null ? value * factor : null;
      result.known[metric] = factor && known !== null ? known * factor : null;
    }
    result.complete = METRICS.slice(0, 4).every(metric => result[metric] !== null);
    result.fiberComplete = result.fiber !== null;
    return result;
  }
  function collectNutrition(total, nutrition, portions) {
    for (const metric of METRICS) {
      const value = num(nutrition?.[metric]);
      const known = num(nutrition?.known?.[metric]) ?? value;
      if (total[metric] !== null && value !== null) total[metric] += value * portions;
      else total[metric] = null;
      if (known !== null) total.known[metric] = (total.known[metric] || 0) + known * portions;
    }
    total.complete = METRICS.slice(0, 4).every(metric => total[metric] !== null);
    total.fiberComplete = total.fiber !== null;
    total.portions += portions;
    return total;
  }
  function memberDay(plan, date, id) {
    const result = emptyNutrition();
    for (const slot of plan.slots.filter(slot => slot.date === date)) {
      let found = false;
      for (const entry of slot.entries) if (positive(entry.portions?.[id])) {
        const batch = plan.batches.find(batch => batch.id === entry.batchId);
        collectNutrition(result, batchNutrition(batch), Number(entry.portions[id]));
        found = true;
      }
      if (found) result.meals++;
    }
    return result;
  }
  function timeFor(plan, date, field) {
    const batches = plan.batches.filter(batch => batch.cookDate === date && batch.status !== 'cooked');
    return batches.some(batch => num(batch.snapshot[field]) === null) ? null : sum(batches.map(batch => Number(batch.snapshot[field])));
  }
  function repeats(plan, member, recipeId) {
    const batchIds = new Set(plan.batches.filter(batch => batch.recipeId === recipeId).map(batch => batch.id));
    return plan.slots.filter(slot => slot.entries.some(entry => batchIds.has(entry.batchId) && positive(entry.portions?.[member.id]))).length;
  }
  function dynamicCheck(plan, slot, item, member, portions, prefs, cached = null) {
    const batch = cached ? cached.batch : chooseBatch(plan, slot, item, portions, prefs, true);
    if (!batch) return 'Нет доступной партии или дня готовки';
    const count = cached ? cached.count : repeats(plan, member, item.id);
    const alreadyHere = slot.entries.some(entry => positive(entry.portions?.[member.id]) && plan.batches.find(batch => batch.id === entry.batchId)?.recipeId === item.id);
    if (prefs.repeatStrict && positive(prefs.maxRepeats) !== null && count + (alreadyHere ? 0 : 1) > Number(prefs.maxRepeats)) return 'Достигнут лимит повторов';
    const prior = cached?.prior || memberDay(plan, slot.date, member.id);
    for (const metric of METRICS) {
      const target = member.targets?.[metric];
      if (!target?.strict) continue;
      const max = num(target.max);
      if (max !== null && (prior[metric] === null || item.nutrition[metric] === null || prior[metric] + Number(item.nutrition[metric]) * portions > max + EPSILON)) return 'Превышен обязательный дневной предел питания';
    }
    if (prefs.timeStrict && !plan.batches.includes(batch)) {
      for (const [field, limit] of ['activeMinutes', 'totalMinutes'].map(field => [field, timeLimit(prefs, field, slot.date)])) {
        if (limit === null) continue;
        const current = timeFor(plan, slot.date, field);
        if (current === null || item[field] === null || current + item[field] > limit + EPSILON) return 'Превышен дневной лимит готовки';
      }
    }
    return null;
  }
  function insert(plan, slot, item, member, portions, prefs, manual = false) {
    const batch = chooseBatch(plan, slot, item, portions, prefs);
    if (!batch) return null;
    if (!plan.batches.includes(batch)) plan.batches.push(batch);
    let entry = slot.entries.find(entry => entry.batchId === batch.id && !entry.locked);
    if (!entry) {
      const stem = `${slot.id}:${item.id}`;
      let index = 0;
      while (slot.entries.some(entry => entry.id === `${stem}:${index}`)) index++;
      entry = { id: `${stem}:${index}`, batchId: batch.id, portions: {}, locked: false, manual, reasons: [] };
      slot.entries.push(entry);
    }
    entry.manual = Boolean(entry.manual || manual);
    entry.portions[member.id] = (num(entry.portions[member.id]) || 0) + portions;
    batch.servings = (num(batch.servings) || 0) + portions;
    if (ids(member.favorites).includes(item.id)) entry.reasons.push('Избранное');
    if (ids(member.requireTags).length) entry.reasons.push('Соответствует выбранным тегам');
    if (ids(member.requireTags).some(tag => MEDICAL_TAG.test(normal(tag)))) entry.reasons.push('Учитывайте индивидуальную переносимость');
    if (batch.cookDate < slot.date && batch.status === 'planned') entry.reasons.push('Повторная подача: подтвердите хранение');
    entry.reasons = distinct(entry.reasons);
    return entry;
  }

  function preferenceScore(plan, slot, item, member, answers, context, cached = null, explicitAmount = null) {
    const prefs = answers.preferences;
    const portions = explicitAmount ?? portionFor(member, item);
    const existing = cached ? cached.batch : chooseBatch(plan, slot, item, portions, prefs, true);
    const count = cached ? cached.count : repeats(plan, member, item.id);
    const scoreRequired = ids(prefs.requiredRecipes).includes(item.id) && !plan.batches.some(batch => batch.recipeId === item.id) ? 18 : 0;
    let score = scoreRequired;
    if (prefs.useFavorites !== false && ids(member.favorites).includes(item.id)) score += 4;
    const wanted=asSet(list(prefs.preferTags).flatMap(t=>typeof recipeCatalog==="undefined"?[t]:
      [recipeCatalog.tag(t),recipeCatalog.queryTag(t),recipeCatalog.sectionName(t)]));
    if (wanted.has(normal(item.category)) || item.tags.some(tag => wanted.has(tag)) || list(prefs.preferCategories).some(category =>
      same(typeof recipeCatalog==="undefined"?category:recipeCatalog.sectionName(category), item.category))) score += 2;
    if (list(member.warnProducts).some(excluded => item.ingredients.some(ingredient => matchesProduct(ingredient.name, valueId(excluded))))) score -= 4;
    if (prefs.familyMeals !== false && slot.entries.some(entry => plan.batches.find(batch => batch.id === entry.batchId)?.recipeId === item.id)) score += 7;
    if (existing && plan.batches.includes(existing)) score += prefs.priority === 'time' ? 5 : 2;
    score -= count * 2.5;
    if (!prefs.repeatStrict && positive(prefs.maxRepeats) && count >= Number(prefs.maxRepeats)) score -= 10;
    if (item.family && plan.slots.filter(priorSlot => priorSlot.date === slot.date).some(priorSlot => priorSlot.entries.some(entry =>
      plan.batches.find(batch => batch.id === entry.batchId)?.snapshot?.family === item.family))) score -= 0.5;
    if (item.role === 'side' || item.role === 'drink') score -= 2;
    if (item.role === 'soup' && slot.meal === 'lunch') score += 1;
    if (prefs.useFeedback !== false) {
      const feedback = context.feedback?.[item.id];
      score += Math.max(-3, Math.min(3, (num(feedback?.score ?? feedback?.rating ?? feedback) || 0) - (feedback ? 3 : 0)));
    }
    if (prefs.priority === 'time') score -= (item.activeMinutes ?? item.totalMinutes ?? 120) / 30;
    if (item.nutrition.complete) score += 0.2;
    if (item.nutrition.fiberComplete) score += 0.2;
    if (prefs.priority === 'cost') {
      let known = true, cost = 0;
      for (const ingredient of item.ingredients.filter(ingredient => !ingredient.byTaste && !isWater(ingredient.name))) {
        const price = priceFor(context.prices, ingredient.name, slot.date, 'г');
        if (price && ingredient.grossGrams !== null) cost += ingredient.grossGrams * portions / item.baseServings * price.price / price.quantity;
        else known = false;
      }
      score -= known ? cost / 100 : 5;
    }
    const pantry = new Set([...ids(context.pantry), ...list(context.stock).map(item => item.product || item.name)].map(normal));
    score += Math.min(2, item.ingredients.filter(ingredient => pantry.has(normal(ingredient.name))).length * 0.2);
    const prior = cached?.prior || memberDay(plan, slot.date, member.id);
    const relevantSlots = plan.slots.filter(candidate => candidate.date === slot.date && candidate.participantIds.includes(member.id));
    const mealFraction = (relevantSlots.findIndex(candidate => candidate.id === slot.id) + 1) / Math.max(1, relevantSlots.length);
    for (const metric of METRICS) {
      const target = member.targets?.[metric];
      if (!target || (num(target.min) === null && num(target.max) === null)) continue;
      const value = item.nutrition[metric];
      if (value === null || prior[metric] === null) { score -= 4; continue; }
      const min = num(target.min), max = num(target.max);
      const expected = (min !== null && max !== null ? (min + max) / 2 : min ?? max) * mealFraction;
      const next = prior[metric] + value * portions;
      const scale = Math.max(1, (max ?? min ?? 1));
      score -= Math.abs(next - expected) / scale * (target.strict ? 14 : 4);
    }
    return score + hash(`${answers.seed}|${slot.id}|${member.id}|${item.id}`) / 4294967296;
  }
  function budgetAllows(plan, prefs, context) {
    const limit = num(prefs.budget);
    if (!prefs.budgetStrict || limit === null) return true;
    const cost = purchases(plan, context, prefs).cost;
    return cost.complete && cost.total <= limit + EPSILON;
  }
  function eligibility(rawAnswers, recipes) {
    const answers = normalizeAnswers(rawAnswers);
    const items = catalog(recipes);
    return answers.participants.map(member => ({ id: member.id, name: member.name, meals: Object.fromEntries(member.meals.map(meal => [meal,
      items.filter(item => !ruleCheck(item, member, meal, answers.preferences)).length])) }));
  }
  function recount(plan) {
    const amounts = Object.create(null);
    plan.slots.forEach(slot => slot.entries.forEach(entry => { amounts[entry.batchId] = (amounts[entry.batchId] || 0) + sum(Object.values(entry.portions || {}).map(value => positive(value) || 0)); }));
    plan.batches = plan.batches.filter(batch => batch.status === 'cooked' || amounts[batch.id] > 0);
    plan.batches.forEach(batch => { batch.servings = amounts[batch.id] || 0; });
    return plan;
  }
  function addIssue(plan, slot, participantId, reason, code = 'incomplete', blocking = false) {
    const issue = { participantId, reason, code, blocking };
    plan.needsReview = true;
    if (slot) slot.needsReview = true;
    if (slot && !slot.unresolved.some(existing => existing.participantId === participantId && existing.reason === reason)) slot.unresolved.push(issue);
    if (!plan.issues.some(existing => existing.slotId === slot?.id && existing.participantId === participantId && existing.reason === reason)) {
      plan.issues.push({ slotId: slot?.id || null, date: slot?.date || null, participantId, reason, code, blocking });
    }
  }
  function ingredientSignature(ingredients) {
    return JSON.stringify(list(ingredients).map(ingredient => [ingredient.name || ingredient.product, ingredient.amount ?? null, ingredient.unit || '', ingredient.grams ?? null, ingredient.grossGrams ?? null, ingredient.discardedGrams ?? null]));
  }
  function sameNumber(left, right) {
    const a = num(left), b = num(right);
    return a === null || b === null ? a === b : Math.abs(a - b) <= EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
  }
  function sameNutrition(left, right) {
    return METRICS.every(metric => sameNumber(left?.[metric], right?.[metric]) &&
      sameNumber(num(left?.known?.[metric]) ?? left?.[metric], num(right?.known?.[metric]) ?? right?.[metric]));
  }
  function sameBatchIngredients(batch, item) {
    return ingredientSignature(batch.snapshot?.ingredients) === ingredientSignature(item.ingredients) &&
      sameNumber(batch.baseServings, item.baseServings);
  }
  function sameBatchRecipe(batch, item) {
    return sameBatchIngredients(batch, item) &&
      sameNumber(batch.snapshot?.measuredPerServingGrams, item.measuredPerServingGrams) &&
      sameNutrition(batchNutrition({ snapshot: batch.snapshot }), item.nutrition);
  }
  function actualCompositionChanged(batch) {
    if (!batch?.actual) return false;
    const planned = list(batch.snapshot?.ingredients);
    const cooked = list(batch.actual.ingredients);
    if (planned.length !== cooked.length || !positive(batch.actualServings)) return true;
    return planned.some((ingredient, index) => {
      const actual = cooked[index];
      if (!same(ingredient.product || ingredient.name, actual.product) || ingredient.unit !== actual.unit) return true;
      const fields = same(ingredient.unit, 'по вкусу') ? ['amount'] : ['amount', 'grams', 'grossGrams', 'discardedGrams'];
      return fields.some(field => {
        const before = num(ingredient[field]);
        const after = num(actual[field]);
        return before === null || after === null ? before !== after
          : !sameNumber(before / batch.baseServings, after / batch.actualServings);
      });
    });
  }
  function actualItem(batch, item) {
    if (!batch.actual) return item;
    const ingredients = batch.actual.ingredients.map(({ product, amount, unit, waste, discardedGrams }) => {
      const original = list(item.recipe.ingredients).find(ingredient => same(ingredient.product, product));
      const restored = { ...(original || {}), product, amount, unit, ...(waste == null ? {} : { waste }) };
      if (discardedGrams == null) delete restored.discardedGrams;
      else restored.discardedGrams = discardedGrams;
      return restored;
    });
    const recipe = { ...item.recipe, ingredients, servings: positive(batch.actualServings) || batch.actual.servings,
      yieldGrams: batch.actual.yieldGrams };
    const actual = catalog([recipe])[0];
    actual.nutrition = batchNutrition(batch);
    actual.measuredPerServingGrams = positive(batch.actual.yieldGrams) && positive(batch.actualServings)
      ? batch.actual.yieldGrams / batch.actualServings : null;
    // Подтверждение исходного состава допустимо для пропорциональной
    // закладки. При замене продуктов или новой пропорции нужна новая проверка.
    if (!actualCompositionChanged(batch) && sameBatchRecipe(batch, item)) actual.fingerprint = item.fingerprint;
    return actual;
  }
  function cookBatchRevision(batch) {
    if (!batch) return null;
    // Распределение по приёмам может измениться во время готовки; не мешаем
    // таким правкам. Проверяем именно выбранную партию и её расчёт.
    const text = JSON.stringify(canonical({ instanceId: batch.instanceId, recipeId: batch.recipeId, cookDate: batch.cookDate,
      baseServings: batch.baseServings, snapshot: batch.snapshot, status: batch.status,
      actual: batch.actual ?? null, actualServings: batch.actualServings ?? null,
      availableUntil: batch.availableUntil ?? null, confirmedStorage: batch.confirmedStorage ?? null }));
    return `${text.length}:${hash(text).toString(16)}:${hash(text.split('').reverse().join('')).toString(16)}`;
  }
  function cookTarget(plan, batch, cookId = null) {
    if (!plan || !batch || !['draft', 'approved'].includes(plan.status) || !positive(batch.servings) ||
        (batch.actual && batch.actual.cookId !== cookId)) return null;
    return { kind: 'week', planId: plan.id, batchId: batch.id, recipeId: batch.recipeId,
      scope: plan.status, expectedRevision: cookBatchRevision(batch),
      expected: { servings: batch.servings, actualCookId: batch.actual?.cookId || null } };
  }
  function recordCookActual(plan, target, actual, rawAnswers = null, recipes = null, context = {}) {
    const batch = list(plan?.batches).find(item => item.id === target?.batchId);
    if (!plan || plan.id !== target?.planId || plan.status !== target.scope || !batch ||
        batch.recipeId !== target.recipeId || actual?.recipeId !== target.recipeId || typeof validCookActual !== 'function' ||
        !validCookActual(actual)) throw Error('Выбранная партия недоступна или её состав не прошёл проверку.');
    if (!positive(actual.servings)) throw Error('Для недельного меню укажите количество приготовленных порций.');
    if (batch.actual) {
      if (batch.actual.cookId !== actual.cookId) throw Error('Для этой партии уже записана другая готовка.');
      const comparable = ({ savedAt, ...rest }) => JSON.stringify(canonical(rest));
      if (comparable(batch.actual) === comparable(actual)) return { plan, unchanged: true };
      if (Date.parse(actual.savedAt) < Date.parse(batch.actual.savedAt)) throw Error('В меню уже записана более свежая версия этой готовки.');
    }
    if (target.expectedRevision !== cookBatchRevision(batch)) {
      throw Error('Партия изменилась во время готовки. Выберите актуальную партию.');
    }
    const result = clone(plan);
    const next = result.batches.find(item => item.id === batch.id);
    next.status = 'cooked';
    next.actual = clone(actual);
    next.actualServings = actual.servings;
    next.availableUntil ||= next.cookDate;
    // Уточнение порций или веса уже записанной готовки не отменяет
    // подтверждённое хранение, если сам состав не менялся.
    const sameCookedIngredients = batch.actual && JSON.stringify(canonical(batch.actual.ingredients)) ===
      JSON.stringify(canonical(actual.ingredients));
    next.confirmedStorage = sameCookedIngredients ? batch.confirmedStorage === true : false;
    result.updatedAt = new Date().toISOString();
    recount(result);
    if (rawAnswers && recipes) return { plan: validate(result, normalizeAnswers(rawAnswers), catalog(recipes), context) };
    result.issues ||= [];
    for (const slot of result.slots.filter(slot => slot.entries.some(entry => entry.batchId === next.id))) {
      slot.unresolved ||= [];
      const members = distinct(slot.entries.filter(entry => entry.batchId === next.id).flatMap(entry => Object.keys(entry.portions)));
      for (const memberId of members) {
        addIssue(result, slot, memberId, 'Проверьте фактический состав партии с учётом индивидуальных ограничений', 'actualCompositionReview');
        addIssue(result, slot, memberId, 'Подтвердите количество и срок хранения готовой партии', 'unsafeCookedBatch', true);
      }
    }
    return { plan: result };
  }
  function staleBatches(plan, recipes) {
    const ids = new Set(list(plan?.batches).map(batch => batch.recipeId));
    const items = new Map(catalog(list(recipes).filter(recipe => ids.has(String(recipe?.id)))).map(item => [item.id, item]));
    return list(plan?.batches).filter(batch => items.has(batch.recipeId) &&
      !sameBatchRecipe(batch, items.get(batch.recipeId))).map(batch => ({ id: batch.id, status: batch.status }));
  }
  function unresolvedReason(plan, slot, member, prefs, items) {
    const mealItems = items.filter(item => item.mealTypes.includes(slot.meal));
    if (!mealItems.length) return 'Нет рецептов для выбранного приёма пищи';
    const reasons = new Map();
    const record = reason => reasons.set(reason, (reasons.get(reason) || 0) + 1);
    const eligible = mealItems.filter(item => { const reason = ruleCheck(item, member, slot.meal, prefs); if (reason) record(reason); return !reason; });
    if (!eligible.length) return [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Нет допустимого блюда при текущих требованиях';
    reasons.clear();
    const possible = eligible.filter(item => { const reason = dynamicCheck(plan, slot, item, member, portionFor(member, item), prefs); if (reason) record(reason); return !reason; });
    if (!possible.length) return [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Нет допустимой партии';
    return prefs.budgetStrict ? 'Нет блюда с подтверждённым соблюдением бюджета' : 'Не удалось включить допустимое блюдо';
  }
  function validate(plan, answers, items, context) {
    const prefs = answers.preferences;
    plan.issues = [];
    plan.needsReview = false;
    for (const slot of plan.slots) {
      slot.unresolved = [];
      slot.needsReview = false;
      if (!validDate(slot.date) || slot.date < plan.startDate || slot.date > dateAt(plan.startDate, 6) || !MEALS.includes(slot.meal)) addIssue(plan, slot, null, 'Приём пищи вне срока или расписания недели', 'invalidSlot', true);
      for (const memberId of slot.participantIds) {
        const member = answers.participants.find(candidate => candidate.id === memberId);
        if (!member) { addIssue(plan, slot, memberId, 'Участник недоступен', 'invalidParticipant', true); continue; }
        const entries = slot.entries.filter(entry => positive(entry.portions?.[memberId]));
        if (!entries.length) addIssue(plan, slot, memberId, unresolvedReason(plan, slot, member, prefs, items));
        for (const entry of entries) {
          const batch = plan.batches.find(candidate => candidate.id === entry.batchId);
          const item = items.find(candidate => candidate.id === batch?.recipeId);
          if (!batch || !item) { addIssue(plan, slot, memberId, 'Исходный рецепт недоступен; сохранён снимок', 'recipeUnavailable', true); continue; }
          if (!sameBatchIngredients(batch, item)) addIssue(plan, slot, memberId, 'Состав или порция исходного рецепта изменились; проверьте снимок', 'recipeChanged', true);
          else if (!sameBatchRecipe(batch, item)) addIssue(plan, slot, memberId,
            batch.status === 'cooked' ? 'Пищевая ценность исходного рецепта уточнена; для готовой партии сохранён прежний расчёт' : 'Пищевая ценность или выход исходного рецепта изменились; обновите расчёт партии',
            'nutritionChanged', batch.status !== 'cooked');
          const currentItem = actualItem(batch, item);
          const reason = ruleCheck(currentItem, member, slot.meal, prefs, Boolean(entry.manual));
          if (batch.actual && actualCompositionChanged(batch) && ids(member.requireTags).some(tag => MEDICAL_TAG.test(normal(tag)))) {
            addIssue(plan, slot, memberId, 'Фактический состав изменился; проверьте соответствие медицинским ограничениям', 'actualCompositionReview', true);
          }
          const measured = batch.actual ? currentItem.measuredPerServingGrams : num(batch.snapshot?.measuredPerServingGrams);
          if (!entry.manual && positive(member.weightGrams) && (measured !== currentItem.measuredPerServingGrams || Math.abs((portionFor(member, currentItem) || 0) - Number(entry.portions[memberId])) > EPSILON)) addIssue(plan, slot, memberId, 'Уточните долю порции по подтверждённому выходу блюда', 'weightPortion');
          if (reason) addIssue(plan, slot, memberId, reason, 'forbiddenAssignment', true);
          if (prefs.repeatStrict && positive(prefs.maxRepeats) && repeats(plan, member, item.id) > Number(prefs.maxRepeats)) addIssue(plan, slot, memberId, 'Превышен лимит повторов', 'repeatLimit', true);
          if (batch.cookDate > slot.date || (batch.status === 'planned' && (Date.parse(slot.date) - Date.parse(batch.cookDate)) / DAY > batchAgeAllowed(prefs, item))) addIssue(plan, slot, memberId, 'Партия недоступна на дату приёма пищи', 'invalidBatchDate', true);
          if (batch.status === 'cooked' && (!validDate(batch.availableUntil) || batch.availableUntil < slot.date || batch.confirmedStorage !== true || num(batch.actualServings) === null || batch.servings > batch.actualServings + EPSILON)) addIssue(plan, slot, memberId, 'Подтвердите количество и срок хранения готовой партии', 'unsafeCookedBatch', true);
        }
      }
      for (const entry of slot.entries) for (const memberId of Object.keys(entry.portions)) if (!slot.participantIds.includes(memberId)) addIssue(plan, slot, memberId, 'Участник отсутствует в расписании', 'invalidParticipant', true);
    }
    for (const date of distinct(plan.slots.map(slot => slot.date))) {
      const daySlots = plan.slots.filter(slot => slot.date === date);
      for (const member of answers.participants) {
        const included = daySlots.filter(slot => slot.participantIds.includes(member.id));
        if (!included.length) continue;
        const total = memberDay(plan, date, member.id);
        const incompleteDay = !['breakfast', 'lunch', 'dinner'].every(meal => included.some(slot => slot.meal === meal)) || total.meals < included.length;
        for (const metric of METRICS) {
          const target = member.targets?.[metric];
          if (!target?.strict) continue;
          const min = num(target.min), max = num(target.max);
          if (min === null && max === null) continue;
          if (max !== null && (total[metric] ?? total.known[metric]) > max + EPSILON) addIssue(plan, included.at(-1), member.id, 'Превышен обязательный дневной предел питания', 'nutritionMaximum', true);
          else if (total[metric] === null) addIssue(plan, included.at(-1), member.id, 'Неизвестен обязательный дневной показатель питания', 'nutritionUnknown');
          else if (incompleteDay) addIssue(plan, included.at(-1), member.id, 'Не учтено питание за весь день; обязательный диапазон не подтверждён', 'dayPartial');
          else if (min !== null && total[metric] < min - EPSILON) addIssue(plan, included.at(-1), member.id, 'Не соблюдён обязательный дневной диапазон питания', 'nutritionMinimum');
        }
      }
      if (prefs.timeStrict) for (const field of ['activeMinutes', 'totalMinutes']) {
        const limit = timeLimit(prefs, field, date);
        const value = timeFor(plan, date, field);
        if (limit && (value === null || value > limit + EPSILON)) addIssue(plan, daySlots[0], null, 'Не соблюдён дневной лимит готовки', 'timeLimit', true);
      }
      if (plan.batches.some(batch => batch.cookDate === date && batch.status !== 'cooked') && !availableDays(prefs, 'cookDays').includes(weekday(date))) addIssue(plan, daySlots[0], null, 'Готовка на недоступный день', 'cookDay', true);
    }
    if (ids(prefs.requiredRecipes).some(id => !plan.batches.some(batch => batch.recipeId === id && batch.servings > 0))) addIssue(plan, null, null, 'Не все обязательные блюда включены', 'requiredRecipe');
    if (!budgetAllows(plan, prefs, context)) {
      const cost = purchases(plan, context, prefs).cost;
      if (num(prefs.budget) !== null && cost.total > Number(prefs.budget) + EPSILON) addIssue(plan, null, null, 'Строгий бюджет превышен', 'budgetExceeded', true);
      else addIssue(plan, null, null, 'Строгий бюджет не подтверждён ценами', 'budgetUnknown');
    }
    return plan;
  }
  function timeLimit(prefs, field, date) {
    const weekendField = field === 'activeMinutes' ? 'weekendActiveMinutes' : 'weekendTotalMinutes';
    return positive(weekday(date) >= 5 ? prefs[weekendField] ?? prefs[field] : prefs[field]);
  }
  function generate(rawAnswers, recipes, context = {}) {
    const answers = normalizeAnswers(rawAnswers);
    const prefs = answers.preferences;
    const items = catalog(recipes);
    const previous = context.previousPlan;
    const now = new Date().toISOString();
    const plan = { version: 1, id: previous?.startDate === answers.startDate && previous?.id || `week-${answers.startDate}-${hash(answers.participants.map(member => member.id).join('|') + '|' + now).toString(36)}`, startDate: answers.startDate,
      createdAt: previous?.startDate === answers.startDate && previous?.createdAt || now, updatedAt: now, status: 'draft', participants: answers.participants.map(({ id, name }) => ({ id, name })), slots: slotsFor(answers), batches: [], seed: answers.seed, issues: [], shoppingDays: availableDays(prefs, 'shoppingDays') };
    const lockWarnings = [];
    if (previous) {
      for (const saved of list(previous.slots)) {
        const lockedEntries = list(saved.entries).filter(entry => saved.locked || entry.locked ||
          previous.startDate === answers.startDate && list(previous.batches).some(batch => batch.id === entry.batchId && batch.actual));
        if (!saved.locked && !lockedEntries.length) continue;
        const slot = plan.slots.find(candidate => candidate.id === saved.id);
        if (!slot) { lockWarnings.push({ slotId: null, reason: 'Закреплённая позиция не входит в новые даты или приёмы пищи' }); continue; }
        const sameMembers = list(saved.participantIds).length === slot.participantIds.length && list(saved.participantIds).every(id => slot.participantIds.includes(id));
        let compatible = sameMembers;
        for (const savedEntry of lockedEntries) {
          const batch = list(previous.batches).find(batch => batch.id === savedEntry.batchId);
          const entry = clone(savedEntry);
          const allowed = Object.entries(entry.portions).filter(([id]) => slot.participantIds.includes(id));
          if (allowed.length !== Object.keys(entry.portions).length) compatible = false;
          if (!batch || batch.cookDate > slot.date || (batch.status !== 'cooked' && batch.cookDate < plan.startDate)) { compatible = false; continue; }
          if (!allowed.length) continue;
          entry.portions = Object.fromEntries(allowed);
          slot.entries.push(entry);
        }
        slot.locked = Boolean(saved.locked && compatible);
        if (saved.locked && !slot.locked) slot.entries.forEach(entry => { entry.locked = true; });
        if (!compatible) lockWarnings.push({ slotId: slot.id, reason: 'Часть закрепления несовместима с новыми участниками или датами; сохранены совместимые блюда' });
      }
      const linked = new Set(plan.slots.flatMap(slot => slot.entries.map(entry => entry.batchId)));
      plan.batches = clone(list(previous.batches).filter(batch => linked.has(batch.id) ||
        previous.startDate === answers.startDate && batch.actual ||
        (batch.status === 'cooked' && batch.availableUntil >= plan.startDate && batch.cookDate <= dateAt(plan.startDate, 6))));
      recount(plan);
    }
    const eligible = new Map(answers.participants.flatMap(member => member.meals.map(meal => [member.id + '|' + meal,
      items.filter(item => !ruleCheck(item, member, meal, prefs))])));
    let beam = [{ plan, score: 0 }];
    for (const template of plan.slots) {
      for (const memberId of template.participantIds) {
        const member = answers.participants.find(candidate => candidate.id === memberId);
        if (!member) continue;
        const next = [];
        for (const state of beam) {
          const slot = state.plan.slots.find(candidate => candidate.id === template.id);
          if (slot.locked || slot.entries.some(entry => positive(entry.portions?.[memberId]))) { next.push(state); continue; }
          const available = eligible.get(memberId + '|' + slot.meal) || [];
          const prior = memberDay(state.plan, slot.date, member.id);
          const counts = Object.create(null);
          const batchRecipes = Object.fromEntries(state.plan.batches.map(batch => [batch.id, batch.recipeId]));
          for (const priorSlot of state.plan.slots) for (const id of distinct(priorSlot.entries.filter(entry => positive(entry.portions?.[member.id])).map(entry => batchRecipes[entry.batchId]))) counts[id] = (counts[id] || 0) + 1;
          const ranked = available.map(item => {
            const portions = portionFor(member, item);
            const cached = { prior, count: counts[item.id] || 0, batch: chooseBatch(state.plan, slot, item, portions, prefs, true) };
            return dynamicCheck(state.plan, slot, item, member, portions, prefs, cached) ? null : { item, portions, score: preferenceScore(state.plan, slot, item, member, answers, context, cached, portions) };
          }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 12);
          let added = 0;
          for (const candidate of ranked) {
            // Copy only mutable branches; recipe snapshots are read-only during search.
            const proposedSlot = { ...slot, entries: slot.entries.map(entry => ({ ...entry, portions: { ...entry.portions }, reasons: [...entry.reasons] })) };
            const proposal = { ...state.plan, slots: state.plan.slots.map(candidate => candidate.id === slot.id ? proposedSlot : candidate), batches: state.plan.batches.map(batch => ({ ...batch })) };
            if (!insert(proposal, proposedSlot, candidate.item, member, candidate.portions, prefs) || !budgetAllows(proposal, prefs, context)) continue;
            next.push({ plan: proposal, score: state.score + candidate.score });
            if (++added >= 5) break;
          }
          if (!added) next.push({ plan: state.plan, score: state.score - 100 });
        }
        // Несколько лучших частичных планов; перебор ограничен размерами луча и кандидатов.
        beam = next.sort((a, b) => b.score - a.score).slice(0, 5);
      }
    }
    const finalized = beam.map(state => ({ score: state.score, plan: validate(recount(clone(state.plan)), answers, items, context) }));
    finalized.sort((a, b) => a.plan.issues.length - b.plan.issues.length || b.score - a.score);
    const result = finalized[0]?.plan || validate(plan, answers, items, context);
    for (const warning of lockWarnings) addIssue(result, result.slots.find(slot => slot.id === warning.slotId), null, warning.reason, 'incompatibleLock');
    return result;
  }
  function regenerate(answers, recipes, context = {}) { return generate(answers, recipes, context); }

  function isWater(name) { return /^вода$/i.test(name); }
  function dated(record) { return record?.asOf || record?.date || record?.verifiedAt || record?.updatedAt; }
  function priceFor(prices, product, date, unit) {
    const matching = list(prices).filter(record => same(record.product || record.name, product) && validDate(String(dated(record) || '').slice(0, 10)) && String(dated(record)).slice(0, 10) <= date && (record.validUntil ? record.validUntil >= date : Date.parse(date) - Date.parse(String(dated(record)).slice(0, 10)) <= 30 * DAY) && num(record.price ?? record.cost) >= 0 && num(record.price ?? record.cost) !== null);
    matching.sort((a, b) => String(dated(b)).localeCompare(String(dated(a))));
    for (const record of matching) {
      const amount = positive(record.packageAmount ?? record.amount ?? record.quantity ?? record.packageQuantity);
      const packageUnit = record.packageUnit ?? record.unit;
      const quantity = same(packageUnit, unit) ? amount : unit === 'г' ? grams(amount, packageUnit, productFor(product)) : null;
      if (quantity > 0) return { price: Number(record.price ?? record.cost), quantity, date: String(dated(record)).slice(0, 10), validUntil: record.validUntil || dateAt(String(dated(record)).slice(0, 10), 30), source: record.source || record.shop || record.store || '' };
    }
    return null;
  }
  function shoppingDate(cookDate, startDate, days) {
    const dates = [];
    for (let offset = -6; offset < 7; offset++) {
      const date = dateAt(startDate, offset);
      if (date <= cookDate && days.includes(weekday(date))) dates.push(date);
    }
    return dates.at(-1) || null;
  }
  function purchases(plan, context = {}, prefs = {}) {
    const pantry = asSet(ids(context.pantry));
    const stock = list(context.stock).map(record => ({ ...record, remaining: positive(record.amount ?? record.quantity ?? record.grams) || 0, unit: record.unit || (record.grams != null ? 'г' : ''), name: record.product || record.name }));
    const purchases = new Map();
    const daily = new Map();
    const shoppingDays = Array.isArray(prefs.shoppingDays) ? prefs.shoppingDays.map(Number) : Array.isArray(plan.shoppingDays) ? plan.shoppingDays : [0, 1, 2, 3, 4, 5, 6];
    function rowFor(ingredient, unit) {
      const key = `${normal(ingredient.name || ingredient.product)}|${unit}`;
      if (!purchases.has(key)) purchases.set(key, { name: ingredient.name || ingredient.product, product: ingredient.name || ingredient.product, category: ingredient.category || '', unit, required: 0, onHand: 0, toBuy: 0, unmeasured: [], byTaste: false, dates: [], cost: null, status: 'buy' });
      return purchases.get(key);
    }
    const batches = list(plan.batches).filter(batch => batch.status !== 'cooked' && positive(batch.servings) && positive(batch.baseServings)).sort((a, b) => a.cookDate.localeCompare(b.cookDate));
    for (const batch of batches) for (const ingredient of list(batch.snapshot?.ingredients)) {
      if (!(ingredient.name || ingredient.product) || isWater(ingredient.name || ingredient.product)) continue;
      const scale = batch.servings / batch.baseServings;
      const gross = num(ingredient.grossGrams);
      const unit = gross !== null ? 'г' : ingredient.unit || '';
      const row = rowFor(ingredient, unit);
      if (ingredient.byTaste || same(unit, 'по вкусу')) { row.byTaste = true; continue; }
      const amount = gross !== null ? gross * scale : num(ingredient.amount) === null ? null : Number(ingredient.amount) * scale;
      if (amount === null || amount <= 0 || !unit) { row.unmeasured.push({ amount, unit }); continue; }
      row.required += amount;
      let remaining = amount;
      for (const item of stock) {
        if (!same(item.name, row.name) || item.remaining <= 0 || (item.expiresOn || item.expiresAt || item.expiry) && (item.expiresOn || item.expiresAt || item.expiry) < batch.cookDate || item.verified === false) continue;
        const factor = same(item.unit, unit) ? 1 : unit === 'г' ? grams(1, item.unit, productFor(row.name)) : null;
        if (!factor) continue;
        const used = Math.min(remaining, item.remaining * factor);
        remaining -= used;
        item.remaining -= used / factor;
        if (remaining <= EPSILON) break;
      }
      row.onHand += amount - remaining;
      row.toBuy += Math.max(0, remaining);
      const purchaseDate = shoppingDate(batch.cookDate, plan.startDate, shoppingDays);
      if (remaining > EPSILON) {
        const key = `${normal(row.name)}|${unit}|${purchaseDate}`;
        if (!daily.has(key)) daily.set(key, { row, date: purchaseDate, quantity: 0 });
        daily.get(key).quantity += remaining;
      }
      if (!row.dates.includes(purchaseDate)) row.dates.push(purchaseDate);
    }
    const shopping = [...purchases.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.unit.localeCompare(b.unit));
    let covered = 0, totalItems = 0, costTotal = 0;
    const byDate = {};
    for (const row of shopping) {
      row.requiredGrams = row.unit === 'г' ? row.required : null;
      row.stockGrams = row.unit === 'г' ? row.onHand : null;
      row.buyGrams = row.unit === 'г' ? row.toBuy : null;
      row.pantry = pantry.has(normal(row.name));
      row.status = row.unmeasured.length || row.byTaste || row.pantry && row.toBuy > EPSILON ? 'check' : row.toBuy <= EPSILON ? 'stock' : 'buy';
      if (row.toBuy <= EPSILON && !row.unmeasured.length && !row.byTaste) { row.cost = 0; continue; }
      totalItems++;
      const parts = [...daily.values()].filter(part => part.row === row).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      let complete = !row.unmeasured.length && !row.byTaste;
      let cost = 0;
      let purchasedRemainder = 0;
      for (const part of parts) {
        const need = Math.max(0, part.quantity - purchasedRemainder);
        purchasedRemainder = Math.max(0, purchasedRemainder - part.quantity);
        const price = part.date && priceFor(context.prices, row.name, part.date, row.unit);
        const packages = need <= EPSILON ? 0 : price ? Math.ceil(need / price.quantity - EPSILON) : null;
        const partCost = packages === 0 ? 0 : packages === null ? null : packages * price.price;
        if (packages && price) purchasedRemainder += packages * price.quantity - need;
        if (partCost === null) complete = false;
        else cost += partCost;
        if (price) row.price = price;
        const key = part.date || 'unassigned';
        if (!byDate[key]) byDate[key] = [];
        byDate[key].push({ product: row.name, name: row.name, unit: row.unit, amount: part.quantity, required: part.quantity, packages, cost: partCost, date: part.date });
      }
      if (complete) { row.cost = cost; covered++; }
      row.knownCost = cost;
      costTotal += cost;
    }
    const coverage = totalItems ? covered / totalItems : 1;
    return { shopping, shoppingByDate: byDate, cost: { total: costTotal, known: costTotal, complete: totalItems === covered, covered, totalItems, coverage }, coverage,
      remainingStock: stock.map(({ remaining, ...record }) => ({ ...record, remaining, unit: record.unit })), };
  }
  function summarize(plan, context = {}) {
    const participants = Object.fromEntries(list(plan?.participants).map(member => [member.id, { id: member.id, name: member.name, days: [], weekly: emptyNutrition(), average: emptyNutrition() }]));
    if (!plan || !validDate(plan.startDate)) {
      for (const person of Object.values(participants)) {
        person.weekly = reportTotals(person.weekly);
        person.average = reportTotals(person.average);
      }
      return { days: [], participants, shopping: [], cost: { total: 0, complete: false, covered: 0, totalItems: 0, coverage: 0 }, cooking: [], conflicts: [] };
    }
    const days = [];
    for (let day = 0; day < 7; day++) {
      const date = dateAt(plan.startDate, day);
      const daySlots = list(plan.slots).filter(slot => slot.date === date);
      const people = Object.values(participants).map(participant => {
        const totals = reportTotals(memberDay(plan, date, participant.id));
        const scheduled = daySlots.filter(slot => slot.participantIds.includes(participant.id)).length;
        const filled = totals.meals;
        const partialDay = !['breakfast', 'lunch', 'dinner'].every(meal => daySlots.some(slot => slot.meal === meal && slot.participantIds.includes(participant.id))) || filled < scheduled;
        const coverage = scheduled ? filled / scheduled : 0;
        const member = list(context.answers?.participants).find(member => String(member.id) === participant.id);
        const targets = {};
        for (const metric of METRICS) {
          const target = member?.targets?.[metric];
          if (!target || (num(target.min) === null && num(target.max) === null)) continue;
          const min = num(target.min), max = num(target.max), value = totals[metric];
          const status = max !== null && (value ?? totals.known[metric]) > max + EPSILON ? 'above' : !filled || value === null ? 'unknown' : partialDay ? 'partial' : min !== null && value < min - EPSILON ? 'below' : 'within';
          targets[metric] = { min, max, value, strict: Boolean(target.strict), status };
        }
        const row = { id: participant.id, name: participant.name, totals, scheduled, filled, coverage, date, partialDay, targets };
        participant.days.push(row);
        if (filled) {
          collectNutrition(participant.weekly, totals, 1);
          participant.weekly.portions += totals.portions - 1;
          participant.weekly.meals += filled;
        }
        return row;
      });
      days.push({ date, people, peopleById: Object.fromEntries(people.map(person => [person.id, person])), activeMinutes: timeFor(plan, date, 'activeMinutes'), totalMinutes: timeFor(plan, date, 'totalMinutes') });
    }
    for (const participant of Object.values(participants)) {
      const scheduledDays = participant.days.filter(day => day.scheduled > 0).length;
      const filledDays = participant.days.filter(day => day.filled > 0).length;
      const completeDays = participant.days.filter(day => day.scheduled && day.filled === day.scheduled).length;
      participant.scheduledDays = scheduledDays;
      participant.filledDays = filledDays;
      participant.completeDays = completeDays;
      participant.partialWeek = participant.days.some(day => day.partialDay);
      participant.weekly = reportTotals(participant.weekly);
      participant.average = clone(participant.weekly);
      for (const metric of METRICS) {
        participant.average[metric] = filledDays && participant.weekly[metric] !== null ? participant.weekly[metric] / filledDays : null;
        participant.average.known[metric] = filledDays && participant.weekly.known[metric] !== null ? participant.weekly.known[metric] / filledDays : null;
      }
      participant.average.meals = filledDays ? participant.weekly.meals / filledDays : 0;
      participant.average.portions = filledDays ? participant.weekly.portions / filledDays : 0;
    }
    const cooking = list(plan.batches).map(batch => ({ ...clone(batch), activeMinutes: batch.snapshot?.activeMinutes ?? null, totalMinutes: batch.snapshot?.totalMinutes ?? null,
      portions: batch.servings, remaining: batch.status === 'cooked' && num(batch.actualServings) !== null ? Math.max(0, batch.actualServings - batch.servings) : null,
      deliveries: list(plan.slots).flatMap(slot => slot.entries.filter(entry => entry.batchId === batch.id).map(entry => ({ slotId: slot.id, date: slot.date, meal: slot.meal, portions: sum(Object.values(entry.portions).map(value => positive(value) || 0)) }))) }));
    return { days, participants, ...purchases(plan, context), cooking, conflicts: list(plan.issues), unresolved: sum(list(plan.slots).map(slot => list(slot.unresolved).length)) };
  }

  function currentSlot(plan, slotId) { return list(plan.slots).find(slot => slot.id === slotId); }
  function currentEntry(slot, entryId) { return slot?.entries.find(entry => entry.id === entryId); }
  function editPlan(plan) { return { ...clone(plan), status: 'draft', updatedAt: new Date().toISOString() }; }
  function removeEntry(plan, slotId, entryId, rawAnswers, recipes, context = {}) {
    const result = editPlan(plan);
    const slot = currentSlot(result, slotId), entry = currentEntry(slot, entryId);
    if (!entry || slot.locked || entry.locked) return null;
    slot.entries = slot.entries.filter(candidate => candidate.id !== entryId);
    recount(result);
    return rawAnswers && recipes ? validate(result, normalizeAnswers(rawAnswers), catalog(recipes), context) : result;
  }
  function addEntry(plan, slotId, recipeId, portions, rawAnswers, recipes, context = {}, manualQuantities = true) {
    const answers = normalizeAnswers(rawAnswers), prefs = answers.preferences, items = catalog(recipes);
    const item = items.find(candidate => candidate.id === String(recipeId));
    const result = editPlan(plan), slot = currentSlot(result, slotId);
    if (!slot || slot.locked || !item) return null;
    if (portions == null) {
      manualQuantities = false;
      portions = Object.fromEntries(slot.participantIds.map(id => [id, portionFor(answers.participants.find(member => member.id === id), item)]));
      if (Object.values(portions).some(amount => !positive(amount))) return null;
    }
    if (typeof portions !== 'object') return null;
    const entries = Object.entries(portions).filter(([, amount]) => positive(amount));
    if (!entries.length) return null;
    for (const [memberId, amount] of entries) {
      const member = answers.participants.find(candidate => candidate.id === memberId);
      if (!member || !slot.participantIds.includes(memberId) || ruleCheck(item, member, slot.meal, prefs, manualQuantities) || dynamicCheck(result, slot, item, member, Number(amount), prefs)) return null;
      if (!insert(result, slot, item, member, Number(amount), prefs, manualQuantities)) return null;
    }
    if (!budgetAllows(result, prefs, context)) return null;
    return validate(recount(result), answers, items, context);
  }
  function alternatives(plan, slotId, entryId, rawAnswers, recipes, context = {}) {
    const answers = normalizeAnswers(rawAnswers), prefs = answers.preferences;
    const originalSlot = currentSlot(plan, slotId), entry = currentEntry(originalSlot, entryId);
    if (!entry || originalSlot.locked || entry.locked) return [];
    const excludedId = plan.batches.find(batch => batch.id === entry.batchId)?.recipeId;
    const without = removeEntry(plan, slotId, entryId), slot = currentSlot(without, slotId);
    const portions = entry.portions;
    const items = catalog(recipes);
    return items.filter(item => item.id !== excludedId).map(item => {
      let score = 0;
      const candidate = clone(without), candidateSlot = currentSlot(candidate, slotId);
      for (const [id, previousAmount] of Object.entries(portions)) {
        const member = answers.participants.find(member => member.id === id);
        if (!member) return null;
        const amount = !entry.manual && positive(member.weightGrams) ? portionFor(member, item) : Number(previousAmount);
        if (!positive(amount) || ruleCheck(item, member, slot.meal, prefs, Boolean(entry.manual)) || dynamicCheck(candidate, candidateSlot, item, member, amount, prefs)) return null;
        score += preferenceScore(candidate, candidateSlot, item, member, answers, context, null, amount);
        if (!insert(candidate, candidateSlot, item, member, amount, prefs, Boolean(entry.manual))) return null;
      }
      if (!budgetAllows(candidate, prefs, context)) return null;
      const checked = validate(candidate, answers, items, context);
      if (checked.issues.some(issue => issue.slotId === slotId && Object.keys(portions).includes(issue.participantId))) return null;
      return { ...item, score, reasons: ['Соответствует выбранным ограничениям'] };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 30);
  }
  function replace(plan, slotId, entryId, recipeId, answers, recipes, context = {}) {
    const slot = currentSlot(plan, slotId), entry = currentEntry(slot, entryId);
    if (!entry || slot.locked || entry.locked) return null;
    const without = removeEntry(plan, slotId, entryId);
    if (!without) return null;
    const recipe = list(recipes).find(candidate => String(candidate.id) === String(recipeId));
    if (!recipe) return null;
    const portions = Object.fromEntries(Object.entries(entry.portions).map(([id, amount]) => {
      const member = list(answers?.participants).find(member => String(member.id) === id);
      return [id, !entry.manual && positive(member?.weightGrams) ? portionFor(member, recipe) : amount];
    }));
    if (Object.values(portions).some(amount => !positive(amount))) return null;
    return addEntry(without, slotId, recipeId, portions, answers, recipes, context, Boolean(entry.manual));
  }
  function setPortions(plan, slotId, entryId, portions, answers, recipes, context = {}) {
    const slot = currentSlot(plan, slotId), entry = currentEntry(slot, entryId);
    if (!entry || slot.locked || entry.locked || !portions || !Object.values(portions).some(positive)) return null;
    if (Object.entries(portions).some(([id, amount]) => !slot.participantIds.includes(id) || num(amount) === null || Number(amount) < 0)) return null;
    const items = answers && recipes ? catalog(recipes) : null;
    const batch = plan.batches.find(candidate => candidate.id === entry.batchId);
    const item = items?.find(candidate => candidate.id === batch?.recipeId);
    if (batch?.status === 'planned' && item && !sameBatchRecipe(batch, item)) return null;
    const replacement = Object.fromEntries(Object.entries(portions).filter(([, amount]) => positive(amount)).map(([id, amount]) => [id, Number(amount)]));
    const result = editPlan(plan);
    const updatedEntry = currentEntry(currentSlot(result, slotId), entryId);
    updatedEntry.portions = replacement;
    updatedEntry.manual = true;
    recount(result);
    if (items) return validate(result, normalizeAnswers(answers), items, context);
    return result;
  }
  function refreshPlannedBatches(plan, rawAnswers, recipes, context = {}) {
    const answers = normalizeAnswers(rawAnswers), items = catalog(recipes);
    const result = editPlan(plan);
    let updated = false;
    for (const batch of result.batches) {
      const item = items.find(candidate => candidate.id === batch.recipeId);
      if (batch.status !== 'planned' || !item?.baseServings || sameBatchRecipe(batch, item)) continue;
      batch.baseServings = item.baseServings;
      batch.recipeTitle = item.title;
      batch.snapshot = snapshot(item);
      updated = true;
      // Ручные и закреплённые порции остаются в выбранном количестве.
      // Для автоматически рассчитанного веса сохраняем заданную массу еды.
      for (const slot of result.slots) for (const entry of slot.entries) {
        if (entry.batchId !== batch.id || entry.manual || entry.locked || slot.locked) continue;
        for (const memberId of Object.keys(entry.portions)) {
          const member = answers.participants.find(candidate => candidate.id === memberId);
          if (!positive(member?.weightGrams)) continue;
          const amount = portionFor(member, item);
          if (positive(amount)) entry.portions[memberId] = amount;
        }
      }
    }
    return updated ? validate(recount(result), answers, items, context) : null;
  }
  function moveEntry(plan, sourceSlotId, entryId, destSlotId, answers, recipes, context = {}) {
    const source = currentSlot(plan, sourceSlotId), entry = currentEntry(source, entryId), dest = currentSlot(plan, destSlotId);
    if (!source || !entry || !dest || source.locked || entry.locked || dest.locked || sourceSlotId === destSlotId) return null;
    if (Object.keys(entry.portions).some(id => !dest.participantIds.includes(id))) return null;
    const batch = plan.batches.find(candidate => candidate.id === entry.batchId);
    if (!batch) return null;
    if (batch.actual) {
      if (!list(batch.snapshot?.mealTypes).includes(dest.meal) || dest.date < batch.cookDate ||
          dest.date !== source.date && (!batch.confirmedStorage || !validDate(batch.availableUntil) || dest.date > batch.availableUntil)) return null;
      const result = editPlan(plan);
      currentSlot(result, sourceSlotId).entries = currentSlot(result, sourceSlotId).entries.filter(candidate => candidate.id !== entryId);
      const entries = currentSlot(result, destSlotId).entries;
      let index = entries.length;
      while (entries.some(item => item.id === `${destSlotId}:${batch.recipeId}:${index}`)) index++;
      entries.push({ ...clone(entry), id: `${destSlotId}:${batch.recipeId}:${index}`, manual: true });
      recount(result);
      return answers && recipes ? validate(result, normalizeAnswers(answers), catalog(recipes), context) : result;
    }
    if (answers && recipes) {
      const without = removeEntry(plan, sourceSlotId, entryId);
      return addEntry(without, destSlotId, batch.recipeId, entry.portions, answers, recipes, context);
    }
    if (!list(batch.snapshot?.mealTypes).includes(dest.meal) || dest.date !== source.date) return null;
    const result = editPlan(plan);
    currentSlot(result, sourceSlotId).entries = currentSlot(result, sourceSlotId).entries.filter(candidate => candidate.id !== entryId);
    currentSlot(result, destSlotId).entries.push({ ...clone(entry), id: `${destSlotId}:${batch.recipeId}:${dest.entries.length}`, manual: true });
    return recount(result);
  }
  function setAttendance(plan, slotId, participantIds, rawAnswers, recipes, context = {}) {
    const result = editPlan(plan);
    const slot = currentSlot(result, slotId);
    if (!slot || slot.locked || !Array.isArray(participantIds)) return null;
    const allowed = new Set(participantIds.map(String));
    if (slot.entries.some(entry => entry.locked && Object.keys(entry.portions).some(id => !allowed.has(id)))) return null;
    slot.participantIds = result.participants.map(member => member.id).filter(id => allowed.has(id));
    slot.entries.forEach(entry => { entry.portions = Object.fromEntries(Object.entries(entry.portions).filter(([id]) => allowed.has(id))); });
    slot.entries = slot.entries.filter(entry => Object.keys(entry.portions).length);
    recount(result);
    return rawAnswers && recipes ? validate(result, normalizeAnswers(rawAnswers), catalog(recipes), context) : result;
  }
  function check(plan, rawAnswers, recipes, context = {}) { return validate(recount(clone(plan)), normalizeAnswers(rawAnswers), catalog(recipes), context); }

  return { catalog, fingerprint, confirmationFingerprint, portionFor, eligibility, generate, regenerate, summarize, alternatives, replace, addEntry, removeEntry, setPortions, refreshPlannedBatches, staleBatches, moveEntry, setAttendance, check,
    batchNutrition, cookTarget, recordCookActual };
})();
