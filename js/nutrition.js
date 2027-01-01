// Расчёт пищевой ценности и гликемических показателей.
//
// Формулы:
// 1. Калорийность — общие коэффициенты Атуотера: белки 4 ккал/г, жиры 9 ккал/г,
//    углеводы 4 ккал/г. (FAO, Chapter 3: Calculation of the energy content of foods)
// 2. Гликемическая нагрузка: ГН = (ГИ × доступные углеводы, г) / 100.
//    (Salmerón et al.; Linus Pauling Institute)
// 3. ГИ смешанного блюда — средневзвешенное значение ГИ ингредиентов по их
//    вкладу в общее количество углеводов:
//    ГИ_блюда = Σ(ГИ_i × углеводы_i) / Σ(углеводы_i)
//    Учитываются только ингредиенты с известным ГИ. Это стандартная
//    аппроксимация; фактический гликемический отклик может отличаться, так как
//    жиры, белки и клетчатка в составе блюда замедляют усвоение углеводов.

const KCAL_PER_G = { protein: 4, fat: 9, carbs: 4, fiber: 2 };

// --- Способ приготовления ---
//
// Тепловая обработка меняет две вещи:
// 1. Часть белков, жиров и углеводов уходит в бульон, сок и вытопленный жир.
//    Коэффициенты потерь — по справочнику «Химический состав пищевых
//    продуктов» (под ред. И. М. Скурихина, М. В. Волгарева, 1987, т. 1,
//    раздел «Тепловая кулинарная обработка»):
//    • мясо и птица: варка и жарка — белки 10 %, жиры 25 %;
//      тушение, запекание — белки 5 %, жиры 5 %;
//    • рыба, варка: тощая — белки 3 %, жиры 9 %; жирная — белки 14 %, жиры 12 %;
//      остальные способы — 5 % / 5 %, как минимальные потери при запекании;
//    • растительные и прочие продукты — 2–5 %, берём верхнюю границу 5 %.
//    На пару для мяса и птицы берём коэффициенты тушения: продукт не
//    контактирует с водой, потери ниже, чем при варке.
//    Калорийность после обработки = табличная калорийность −
//    (4 × потерянные белки + 9 × потерянные жиры + 4 × потерянные углеводы).
// 2. Меняется масса: мясо и рыба теряют влагу, крупы набирают воду.
//    Это влияет только на показатель «на 100 г готового блюда» — порция
//    и итог по блюду от массы не зависят. Коэффициенты массы ориентировочные
//    (нормы ужарки и уварки общепита: мясо — до 40 % при варке и до 35 %
//    при жарке, рыба — 15–22 %, овощи — около 10 % при варке и до 35 % при
//    жарке, яйца — 8–12 %, шампиньоны — 30 % при варке и 50–60 % при жарке).
//    Точнее всего — взвесить готовое блюдо и указать выход в рецепте.

const COOKING_METHODS = [
  { id: "raw", label: "Без термообработки" },
  { id: "boil", label: "Варка" },
  { id: "steam", label: "На пару" },
  { id: "stew", label: "Тушение" },
  { id: "fry", label: "Жарка" },
  { id: "bake", label: "Запекание, выпечка" }
];

// Потери [белки, жиры, углеводы] в долях. Для рыбы при варке — см. fishLoss.
const NUTRIENT_LOSS = {
  raw:   { meat: [0, 0, 0],       poultry: [0, 0, 0],       fish: [0, 0, 0],       other: [0, 0, 0] },
  boil:  { meat: [0.10, 0.25, 0], poultry: [0.10, 0.25, 0], fish: null,            other: [0.05, 0.05, 0.05] },
  fry:   { meat: [0.10, 0.25, 0], poultry: [0.10, 0.25, 0], fish: [0.05, 0.05, 0], other: [0.05, 0.05, 0.05] },
  stew:  { meat: [0.05, 0.05, 0], poultry: [0.05, 0.05, 0], fish: [0.05, 0.05, 0], other: [0.05, 0.05, 0.05] },
  bake:  { meat: [0.05, 0.05, 0], poultry: [0.05, 0.05, 0], fish: [0.05, 0.05, 0], other: [0.05, 0.05, 0.05] },
  steam: { meat: [0.05, 0.05, 0], poultry: [0.05, 0.05, 0], fish: [0.05, 0.05, 0], other: [0.05, 0.05, 0.05] }
};

// Рыба делится по жирности: до 8 % жира — тощая и средней жирности, выше — жирная.
function fishLoss(product) {
  return product.fat > 8 ? [0.14, 0.12, 0] : [0.03, 0.09, 0];
}

// Масса после обработки / масса до неё. grain — сухие крупы, макароны и
// бобовые: при варке без жидкости в рецепте набирают воду сами (привар);
// если вода или молоко есть среди ингредиентов, их масса уже учтена —
// коэффициент крупы 1, а жидкость теряет часть на испарение (ключ water).
const MASS_FACTOR = {
  raw:   {},
  boil:  { meat: 0.60, poultry: 0.75, fish: 0.80, egg: 0.90, veg: 0.90, mushroom: 0.70, grain: 2.4, water: 0.90 },
  steam: { meat: 0.70, poultry: 0.80, fish: 0.86, egg: 0.90, veg: 0.92, mushroom: 0.80, water: 0.90 },
  stew:  { meat: 0.60, poultry: 0.70, fish: 0.80, egg: 0.90, veg: 0.80, mushroom: 0.60, grain: 2.4, water: 0.90 },
  fry:   { meat: 0.65, poultry: 0.70, fish: 0.80, egg: 0.90, veg: 0.70, mushroom: 0.50, flour: 0.90, dairy: 0.90, water: 0.80 },
  bake:  { meat: 0.65, poultry: 0.70, fish: 0.82, egg: 0.90, veg: 0.80, mushroom: 0.60, flour: 0.90, dairy: 0.90, other: 0.90, fat: 0.90, water: 0.80 }
};

const FISH_RE = /лосос|сёмг|семг|форел|тунец|треск|камбал|морской язык|палтус|рыб|кревет|кальмар|минтай|скумбри|сельд|горбуш|кет[аы]|судак|щук|карп|окун|хек|пикш|мидии|краб|икр/i;
const POULTRY_RE = /куриц|курин|цыпл|индейк|индюш|утк|гус[ья]/i;

// Группа продукта для тепловой обработки. Определяется по категории и
// названию, поэтому работает и для своих продуктов пользователя.
function productGroup(product) {
  const name = product.name;
  const cat = product.category || "";
  // Готовый бульон может находиться в разделе соусов. Сухие концентраты
  // и кубики не дают жидкости для варки.
  if (/(^|\s)бульон(\s|$)/i.test(name) && product.units?.["мл"] > 0 &&
      !/сух|концентрат|порош|кубик/i.test(name)) return "water";
  if (/^вода$/i.test(name) || (cat === "Напитки" && !/порошок/i.test(name))) return "water";
  if (cat === "Мясо, птица, рыба") {
    if (FISH_RE.test(name)) return "fish";
    if (POULTRY_RE.test(name)) return "poultry";
    return "meat";
  }
  if (cat === "Молочные и яйца") {
    if (/яйц/i.test(name)) return "egg";
    if (/масло/i.test(name)) return "fat";
    return "dairy";
  }
  if (cat === "Крупы и мучное") {
    if (product.grainState === "cooked") return "other";
    return /сыр(ая|ой)|сух(ая|ой|ие)|хлопья|крупа|кускус|булгур|макарон|^ов[её]с дробл[её]ный$/i.test(name) ? "grain" : "flour";
  }
  if (cat === "Бобовые") return /сух/i.test(name) ? "grain" : "veg";
  if (cat === "Овощи и грибы") return /шампиньон|гриб|лисич|опят/i.test(name) ? "mushroom" : "veg";
  if (cat === "Фрукты и ягоды") return "veg";
  if (/масло|жир|сало/i.test(name)) return "fat";
  return "other";
}

function methodLabel(id) {
  const m = COOKING_METHODS.find(x => x.id === id);
  return m ? m.label : COOKING_METHODS[0].label;
}

function nutrientLoss(method, product, group) {
  const table = NUTRIENT_LOSS[method] || NUTRIENT_LOSS.raw;
  if (group === "meat" || group === "poultry") return table[group];
  if (group === "fish") return table.fish || fishLoss(product);
  return table.other;
}

// Жидкость — вода, напитки и жидкие молочные (молоко, кефир, сливки):
// крупа набирает именно её, а при варке часть жидкости испаряется.
function isLiquid(product, group) {
  if (group === "water") return true;
  return group === "dairy" && Boolean(product.units && product.units["мл"]);
}

function massFactor(method, group, liquid, recipeHasLiquid) {
  if (group === "grain" && recipeHasLiquid) return 1;
  const table = MASS_FACTOR[method] || {};
  return table[liquid ? "water" : group] ?? 1;
}

// Однозначные распространённые названия. Точное имя, в том числе личного
// продукта, всегда имеет приоритет. Неспецифичная мука считается пшеничной
// высшего сорта; в карточке показано, с какой записью выполнен расчёт.
const INGREDIENT_PRODUCT_ALIASES = {
  "яблоки": "Яблоко",
  "геркулес": "Овсяные хлопья",
  "мука": "Мука пшеничная в/с",
  "рыба (камбала)": "Камбала",
  "рыба (каамбала)": "Камбала",
  "рыба камбала": "Камбала"
};

function normalizedProductName(name) {
  return String(name ?? "").trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

function findProduct(name) {
  const exact = PRODUCTS.find(p => p.name === name);
  if (exact) return exact;
  const normalized = normalizedProductName(name);
  if (!normalized) return undefined;
  const matches = PRODUCTS.filter(p => normalizedProductName(p.name) === normalized);
  if (matches.length) return matches.length === 1 ? matches[0] : undefined;
  // Встречается ошибочный пробел внутри названия рыбы в скобках.
  const fish = normalized.match(/^рыба\s*\(([^)]+)\)$/);
  const alias = INGREDIENT_PRODUCT_ALIASES[normalized] || (fish && INGREDIENT_PRODUCT_ALIASES[`рыба (${fish[1].replace(/\s+/g, "")})`]);
  return alias ? PRODUCTS.find(p => p.name === alias) : undefined;
}

function getUnitsForProduct(product) {
  if (!product) return { ...GENERIC_UNITS };
  const own = product.units || {};
  return {
    "г": 1,
    "кг": 1000,
    ...(Number.isFinite(own["мл"]) && own["мл"] > 0 && own["л"] == null ? { "л": own["мл"] * 1000 } : {}),
    ...(Number.isFinite(own["л"]) && own["л"] > 0 && own["мл"] == null ? { "мл": own["л"] / 1000 } : {}),
    ...own,
    "ст.л.": own["ст.л."] ?? 15,
    "ч.л.": own["ч.л."] ?? 5,
    "щепотка": own["щепотка"] ?? 1,
    "по вкусу": 0
  };
}

// Переводит количество в указанных единицах в граммы.
function toGrams(amount, unit, product) {
  const units = getUnitsForProduct(product);
  const factor = units[unit];
  if (factor === undefined) return 0;
  return amount * factor;
}

// --- Дробные количества ---
//
// В поле количества можно писать как привыкли в рецептах: «1/2», «1 1/2»,
// «½», «1½», «0,5», «0.5». Хранится всегда число, а показывается простой
// дробью, если число к ней близко: 0.5 → «½», 1.25 → «1 ¼».

const VULGAR_FRACTIONS = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
// Показываем только привычные кухонные доли; восьмые («4 ⅞ шт») читаются хуже
// десятичной записи. Ввести ⅛ при этом можно — см. VULGAR_FRACTIONS.
const FRACTION_STEPS = [
  [1 / 4, "¼", "1/4"], [1 / 3, "⅓", "1/3"], [1 / 2, "½", "1/2"], [2 / 3, "⅔", "2/3"], [3 / 4, "¾", "3/4"]
];

// Возвращает число или NaN, если строку не удалось разобрать.
function parseAmount(text) {
  let str = String(text ?? "").trim().replace(",", ".");
  if (str === "") return NaN;

  let whole = 0;
  for (const [sym, val] of Object.entries(VULGAR_FRACTIONS)) {
    if (str.endsWith(sym)) {
      const head = str.slice(0, -sym.length).trim();
      if (head !== "" && !/^\d+$/.test(head)) return NaN;
      return (head === "" ? 0 : Number(head)) + val;
    }
  }

  const mixed = str.match(/^(\d+)[\s-]+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    whole = Number(mixed[1]);
    str = `${mixed[2]}/${mixed[3]}`;
  }
  const frac = str.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 ? whole + Number(frac[1]) / den : NaN;
  }
  return /^\d*\.?\d+$/.test(str) ? Number(str) : NaN;
}

// pretty: «1 ½» для показа; иначе «1 1/2» — так удобнее править в поле ввода.
function formatAmount(n, pretty = true) {
  if (!(n > 0) || !Number.isFinite(n)) return n === 0 ? "0" : "";
  // В поле редактирования нельзя округлять или разделять разряды пробелом:
  // даже сохранение без изменений должно вернуть исходное количество.
  if (!pretty) {
    const whole = Math.floor(n);
    const exact = FRACTION_STEPS.find(([value]) => whole + value === n && whole !== n);
    if (exact) return whole ? `${whole} ${exact[2]}` : exact[2];
    return n.toLocaleString("ru-RU", { useGrouping: false, maximumSignificantDigits: 21 });
  }
  if (n < 0.01) return n.toLocaleString("ru-RU", { maximumSignificantDigits: 2 });
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 0.01) return String(whole);
  const hit = FRACTION_STEPS.find(([v]) => Math.abs(rest - v) < 0.01);
  if (hit) {
    const f = hit[1];
    return whole > 0 ? `${whole} ${f}` : f;
  }
  if (1 - rest < 0.01) return String(whole + 1);
  return Number(n).toLocaleString("ru-RU", { maximumFractionDigits: n < 1 ? 2 : 1 });
}

// --- Отходы и чистый выход ---
//
// Количества в рецепте — чистый вес (нетто), то, что идёт в блюдо.
// Отходы при очистке задаются в процентах от веса до очистки (брутто):
// нетто = брутто × (1 − отходы/100). Процент берётся из самого ингредиента
// рецепта (если его поправили под свою разделку), иначе из продукта.

function clampWaste(value) {
  const n = Number(value);
  return n > 0 ? Math.min(n, 95) : 0;
}

function ingredientWaste(ingredient, product) {
  if (ingredient.waste !== undefined && ingredient.waste !== null) return clampWaste(ingredient.waste);
  return clampWaste(product ? product.waste : 0);
}

function netFromGross(gross, waste) {
  return gross * (1 - clampWaste(waste) / 100);
}

function grossFromNet(net, waste) {
  return net / (1 - clampWaste(waste) / 100);
}

// Количество в рецепте уже дано после очистки. В покупки и шаги идёт
// полная закладка. Неизвестную меру нельзя использовать для вычитания.
function ingredientGrossEdibleGrams(ingredient) {
  const product = findProduct(ingredient.product);
  if (!product && !["г","кг"].includes(ingredient.unit)) return null;
  const grams = toGrams(Number(ingredient.amount), ingredient.unit, product);
  return Number.isFinite(grams) && grams > 0 ? grams : null;
}

function validIngredientDiscard(ingredient) {
  const discarded = ingredient.discardedGrams;
  if (discarded == null) return true;
  const grams = ingredientGrossEdibleGrams(ingredient);
  return Number.isFinite(discarded) && discarded >= 0 && grams !== null &&
    discarded <= grams * (1 + 32 * Number.EPSILON);
}

// Считает БЖУ, ккал и пищевые волокна одного ингредиента.
function calcIngredient(ingredient) {
  const product = findProduct(ingredient.product);
  const grams = toGrams(Number(ingredient.amount) || 0, ingredient.unit, product);
  const invalidDiscard = !validIngredientDiscard(ingredient);
  const discardedGrams = invalidDiscard ? null : ingredient.discardedGrams ?? null;
  const retainedGrams = discardedGrams && grams - discardedGrams <= 32 * Number.EPSILON * grams
    ? 0 : grams - (discardedGrams ?? 0);
  const excluded = discardedGrams > 0 && retainedGrams === 0;
  const mass = { grams, retainedGrams, discardedGrams, invalidDiscard };

  if (!product || invalidDiscard) {
    return { ...mass, kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: excluded ? 0 : null, gi: null, known: excluded, group: "other", liquid: false };
  }

  const k = retainedGrams / 100;
  // Если волокон в продукте нет, их количество равно нулю даже без
  // точной массы (например, лёд в смузи). Для остальных нужна масса.
  const fiber = excluded || product.fiber === 0 ? 0
    : Number.isFinite(grams) && grams > 0 && Number.isFinite(product.fiber) && product.fiber >= 0
      ? product.fiber * k : null;
  return {
    ...mass,
    kcal: product.kcal * k,
    protein: product.protein * k,
    fat: product.fat * k,
    carbs: product.carbs * k,
    fiber: Number.isFinite(fiber) ? fiber : null,
    gi: Number.isFinite(product.gi) && product.gi >= 0 && product.gi <= 150 ? product.gi : null,
    known: true,
    group: productGroup(product),
    liquid: isLiquid(product, productGroup(product))
  };
}

// Временная закладка для расчёта и готовки. Исходная карточка, её история и
// количество порций в семейной книге не меняются.
function scaleRecipe(recipe, factor) {
  if (!recipe || !(factor > 0) || !Number.isFinite(factor)) return null;
  const ingredients = (recipe.ingredients || []).map(ingredient => {
    const scaled = { ...ingredient };
    const amount = ingredient.amount == null || ingredient.amount === "" ? NaN : Number(ingredient.amount);
    if (ingredient.unit !== "по вкусу" && Number.isFinite(amount)) {
      scaled.amount = amount * factor;
      if (ingredient.discardedGrams != null) scaled.discardedGrams = ingredient.discardedGrams * factor;
      if (factor !== 1) delete scaled.sourceAmount;
    }
    if (Array.isArray(ingredient.stepAmounts)) {
      scaled.stepAmounts = ingredient.stepAmounts.map(part => ({
        ...part,
        amount: ingredient.unit !== "по вкусу" && part.amount != null && Number.isFinite(Number(part.amount))
          ? Number(part.amount) * factor : part.amount
      }));
    }
    return scaled;
  });
  const servings = parseServings(recipe.servings);
  const yieldGrams = Number(recipe.yieldGrams);
  return {
    ...recipe,
    ingredients,
    ...(servings > 0 ? { servings: servings * factor } : {}),
    ...(yieldGrams > 0 && Number.isFinite(yieldGrams) ? { yieldGrams: yieldGrams * factor } : {})
  };
}

// Опубликованный состав относится к исходному рецепту. При изменении
// ингредиентов или приготовления используем расчёт по текущему составу.
// Пропорциональное увеличение всей закладки сохраняет исходную рецептуру.
function sameStarterSteps(recipe, seed) {
  if (!seed || seed.method !== recipe.method) return false;
  const preparation = r => (r.steps || []).map(step => step.text || step);
  return JSON.stringify(preparation(seed)) === JSON.stringify(preparation(recipe));
}

function starterCookingParts(recipe) {
  if (typeof STARTER_COOKING_PARTS === "undefined" || !Object.hasOwn(STARTER_COOKING_PARTS, recipe.id)) return null;
  const seed = DEFAULT_RECIPES.find(r => r.id === recipe.id);
  if (!sameStarterSteps(recipe, seed)) return null;
  const rule = STARTER_COOKING_PARTS[recipe.id];
  // Замена масла не меняет способ подачи гарнира. Для новых продуктов
  // и неоднозначных повторных строк специальных правил нет.
  const keep = names => names?.filter(name =>
    recipe.ingredients.filter(i => i.product === name).length === 1 && !findProduct(name)?.custom);
  const ready = keep(rule.ready);
  const remove = keep(rule.remove)?.filter(name => !recipe.ingredients.some(x =>
    x.product === name && x.discardedGrams != null));
  const heatOnly = rule.heatOnly && seed.ingredients.length === recipe.ingredients.length &&
    seed.ingredients.every((item,i) => item.product === recipe.ingredients[i].product && !findProduct(item.product)?.custom)
    ? rule.heatOnly : null;
  const liquid = rule.liquid || "Куриный бульон";
  const retainBroth = !!rule.retainBroth && recipe.method === "boil" &&
    recipe.ingredients.some(i => i.product === liquid && i.amount > 0 && !findProduct(liquid)?.custom &&
      (i.discardedGrams == null || i.discardedGrams === 0));
  // Правки количества при готовке сохраняют способ обработки. Не переносим
  // его автоматически на новые продукты, дубли или пользовательские строки.
  const losses = rule.losses && Object.fromEntries(keep(seed.ingredients.map(i=>i.product))
    .map(name => [name, rule.losses[name] || [0,0,0,0]]));
  if (!ready?.length && !remove?.length && !heatOnly && !retainBroth && !losses) return null;
  return { ready: ready?.length ? ready : null, remove: remove?.length ? remove : null, heatOnly, retainBroth,
    ...(rule.side && ready?.includes(rule.side) ? {side:rule.side} : {}),
    ...(retainBroth && rule.liquid ? {liquid} : {}), ...(losses ? {losses} : {}) };
}

function starterCompositionFactor(recipe, seed) {
  if (!sameStarterSteps(recipe, seed) || seed.ingredients.length !== recipe.ingredients?.length ||
      recipe.ingredients.some(i => findProduct(i.product)?.custom)) return null;
  let factor = null;
  for (let i = 0; i < seed.ingredients.length; i++) {
    const original = seed.ingredients[i];
    const current = recipe.ingredients[i];
    if (original.product !== current.product || original.unit !== current.unit ||
        (original.waste ?? null) !== (current.waste ?? null) || current.discardedGrams != null) return null;
    if (original.unit === "по вкусу" || !(original.amount > 0)) {
      if (original.amount !== current.amount) return null;
      continue;
    }
    const ratio = current.amount / original.amount;
    if (!(ratio > 0) || !Number.isFinite(ratio)) return null;
    if (factor === null) factor = ratio;
    else if (Math.abs(ratio - factor) > factor * 1e-8) return null;
  }
  return factor ?? 1;
}

function publishedFiberReference(recipe) {
  if (typeof DEFAULT_RECIPES === "undefined") return null;
  const seed = DEFAULT_RECIPES.find(r => r.id === recipe.id && r.fiberReference);
  const factor = starterCompositionFactor(recipe, seed);
  return factor ? { ...seed.fiberReference, factor } : null;
}

function starterNutritionComparison(recipe) {
  if (!recipe || typeof STARTER_NUTRITION_COMPARISONS === "undefined" ||
      !Object.hasOwn(STARTER_NUTRITION_COMPARISONS, recipe.id)) return null;
  const seed = DEFAULT_RECIPES.find(r => r.id === recipe.id);
  const factor = starterCompositionFactor(recipe, seed);
  if (!factor || Math.abs(parseServings(recipe.servings) - parseServings(seed.servings) * factor) > 1e-8) return null;
  return STARTER_NUTRITION_COMPARISONS[recipe.id];
}

// Некоторые блюда готовят из большой закладки, часть которой выбрасывают
// (панировка, маринад). Для такой части используем справочник готового
// продукта, сохраняя исходные количества для готовки и покупок.
function calculatePreparedComponent(recipe, rows, method) {
  const component = recipe.preparedComponent;
  if (!component || method !== "fry" || !Array.isArray(component.products)) return null;
  const { products, amounts, anchorIndex, yieldFactor, remainingMethod } = component;
  if (!products.length || !Number.isInteger(anchorIndex) || anchorIndex < 0 ||
      anchorIndex >= products.length || !(yieldFactor > 0) || !Number.isFinite(yieldFactor) ||
      !Array.isArray(amounts) || amounts.length !== products.length ||
      !COOKING_METHODS.some(item => item.id === remainingMethod) ||
      !products.every((product, index) => recipe.ingredients[index]?.product === product && rows[index].discardedGrams == null && !rows[index].invalidDiscard) ||
      !(rows[anchorIndex]?.grams > 0)) return null;
  const originalGrams = amounts.map((ingredient, index) => {
    const product = findProduct(products[index]);
    return product && !product.custom ? toGrams(ingredient.amount, ingredient.unit, product) : 0;
  });
  if (!originalGrams.every(grams => Number.isFinite(grams) && grams > 0)) return null;
  const scale = rows[anchorIndex].grams / originalGrams[anchorIndex];
  // Допускаем округление бытовых мер при пересчёте, но не изменение
  // рецептуры панировки или количества поглощённого масла.
  if (!originalGrams.every((grams, index) => {
    const expected = grams * scale;
    return Math.abs(rows[index].grams - expected) <= Math.max(0.1, expected * 0.02);
  })) return null;
  const product = findProduct(component.product);
  if (!product || product.custom) return null;
  const values = calcIngredient({
    product: component.product, amount: rows[anchorIndex].grams * yieldFactor, unit: "г"
  });
  return { ...values, product: component.product, count: products.length, remainingMethod };
}

// Считает итог по рецепту: суммы БЖУ, калорийность, пищевые волокна, ГИ и ГН.
//
// rows — ингредиенты в сыром виде (как в таблице рецепта).
// total.raw — сумма по сырым продуктам; total — после тепловой обработки
// (потери нутриентов по способу приготовления, см. NUTRIENT_LOSS).
// total.grams — чистый вес сырых продуктов; total.yieldGrams — выход
// готового блюда: взвешенный пользователем или оценка по MASS_FACTOR.
function calcRecipe(recipe) {
  const method = COOKING_METHODS.some(m => m.id === recipe.method) ? recipe.method : "raw";
  const rows = (recipe.ingredients || []).map(calcIngredient);
  const prepared = calculatePreparedComponent(recipe, rows, method);
  const parts = starterCookingParts(recipe);
  const referenceInvalid = Boolean(recipe.preparedComponent && !prepared);
  const allIngredientsIncluded = (recipe.nutritionBasis === "all-ingredients" || parts?.retainBroth === true) && method === "boil";
  // Жидкости должно хватать на варку: минимум в 1,5 раза больше крупы.
  // Иначе это соус (сливки к пасте), а крупа варится в воде вне рецепта.
  const liquidGrams = rows.reduce((sum, r) => sum + (r.liquid ? r.retainedGrams : 0), 0);
  const grainGrams = rows.reduce((sum, r) => sum + (r.group === "grain" ? r.retainedGrams : 0), 0);
  const hasLiquid = grainGrams > 0 && liquidGrams >= grainGrams * 1.5 * (1 - 1e-12);

  const raw = { grams: 0, kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const total = { grams: 0, kcal: 0, protein: 0, fat: 0, carbs: 0 };
  let estimatedYield = 0;

  rows.forEach((r, i) => {
    raw.grams += r.retainedGrams;
    raw.kcal += r.kcal;
    raw.protein += r.protein;
    raw.fat += r.fat;
    raw.carbs += r.carbs;
    total.grams += r.retainedGrams;

    // Эти строки входят в исходную закладку, а в готовом блюде уже
    // учтены в справочном компоненте. Не складываем их второй раз.
    const name = recipe.ingredients[i].product;
    if (parts?.remove?.includes(name) && r.discardedGrams == null) r.removed = true;
    if (r.removed || (prepared && i < prepared.count)) {
      r.cooked = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
      return;
    }

    const product = r.known ? findProduct(recipe.ingredients[i].product) : null;
    const ready = parts?.ready?.includes(name) || (parts?.heatOnly && !parts.heatOnly.includes(name));
    const rowMethod = ready ? "raw" : prepared ? prepared.remainingMethod : method;
    if (!product?.custom && Number.isFinite(product?.giByMethod?.[rowMethod])) r.gi = product.giByMethod[rowMethod];
    // Если съедают и выпивают всю закладку, переход нутриентов в отвар
    // не считается потерей. Выход всё равно зависит от испарения.
    // Введённый остаток заменяет стандартную оценку потерь по этой строке.
    const specific = parts?.losses && Object.hasOwn(parts.losses,name) ? parts.losses[name] : null;
    const [lp, lf, lc, lv=0] = product && !allIngredientsIncluded && r.discardedGrams == null
      ? specific || nutrientLoss(rowMethod, product, r.group) : [0, 0, 0];
    const lost = { protein: r.protein * lp, fat: r.fat * lf, carbs: r.carbs * lc, fiber: (r.fiber ?? 0) * lv };
    r.cooked = {
      protein: r.protein - lost.protein,
      fat: r.fat - lost.fat,
      carbs: r.carbs - lost.carbs,
      fiber: r.fiber == null ? null : r.fiber - lost.fiber,
      kcal: Math.max(0, r.kcal - lost.protein * KCAL_PER_G.protein - lost.fat * KCAL_PER_G.fat
        - lost.carbs * KCAL_PER_G.carbs - lost.fiber * KCAL_PER_G.fiber)
    };

    total.kcal += r.cooked.kcal;
    total.protein += r.cooked.protein;
    total.fat += r.cooked.fat;
    total.carbs += r.cooked.carbs;
    estimatedYield += r.retainedGrams * (r.discardedGrams != null || allIngredientsIncluded && !r.liquid
      ? 1 : massFactor(rowMethod, r.group, r.liquid, hasLiquid));
  });
  if (prepared) {
    for (const nutrient of ["kcal", "protein", "fat", "carbs"]) total[nutrient] += prepared[nutrient];
    estimatedYield += prepared.grams;
  }

  total.raw = raw;
  total.hasDiscards = rows.some(r => r.discardedGrams != null);
  total.cookingParts = parts;
  total.method = method;
  total.preparedComponent = prepared;
  total.referenceInvalid = referenceInvalid;
  total.allIngredientsIncluded = allIngredientsIncluded;
  total.hasMeasuredIngredients = !referenceInvalid && rows.some(r => r.known && r.retainedGrams > 0);
  // Неизвестный продукт или неуказанное количество не означают ноль калорий.
  // Черновики OCR также нельзя выдавать за проверенный полный расчёт.
  total.complete = rows.every((r, i) => r.known &&
    (r.grams > 0 || (recipe.ingredients[i].unit === "по вкусу" &&
      findProduct(recipe.ingredients[i].product)?.kcal === 0 &&
      findProduct(recipe.ingredients[i].product)?.protein === 0 &&
      findProduct(recipe.ingredients[i].product)?.fat === 0 &&
      findProduct(recipe.ingredients[i].product)?.carbs === 0))) &&
    rows.length > 0 && (!total.hasDiscards || total.hasMeasuredIngredients) &&
    !referenceInvalid && recipe.nutritionReview?.status !== "needs-review";
  total.missing = (recipe.ingredients || []).filter((ing, i) =>
    !rows[i].known || (!(rows[i].grams > 0) &&
      !(ing.unit === "по вкусу" && findProduct(ing.product)?.kcal === 0 &&
        findProduct(ing.product)?.protein === 0 && findProduct(ing.product)?.fat === 0 &&
        findProduct(ing.product)?.carbs === 0)));

  // Полнота расчёта волокон независима от полноты БЖУ. Например, масло
  // по вкусу даёт ноль волокон, хотя его вклад в калорийность неизвестен.
  const rawFiberMissing = [...new Set((recipe.ingredients || [])
    .filter((_, i) => rows[i].fiber === null).map(ing => ing.product))];
  total.fiberMissing = prepared
    ? [...new Set([...recipe.ingredients.slice(prepared.count).filter((_, i) =>
      rows[i + prepared.count].fiber === null).map(ing => ing.product),
      ...(prepared.fiber === null ? [prepared.product] : [])])]
    : rawFiberMissing;
  const rawFiberSum = rows.reduce((sum, r) => sum + (r.fiber ?? 0), 0);
  const fiberSum = rows.reduce((sum, r) => sum + (r.cooked.fiber ?? 0), prepared?.fiber ?? 0);
  total.fiberKnown = rows.some(r => r.fiber !== null) && Number.isFinite(fiberSum) &&
    !referenceInvalid && recipe.nutritionReview?.status !== "needs-review" ? fiberSum : null;
  total.fiberComplete = total.fiberKnown !== null && !total.fiberMissing.length;
  total.fiber = total.fiberComplete ? fiberSum : null;
  // Закладку можно показать отдельно даже для напитка, в котором часть
  // ингредиентов процеживается. Это не состав готовой жидкости.
  raw.fiberKnown = rows.some(r => r.fiber !== null) && Number.isFinite(rawFiberSum) ? rawFiberSum : null;
  raw.fiber = raw.fiberKnown !== null && !rawFiberMissing.length ? rawFiberSum : null;

  // Средневзвешенный ГИ по вкладу углеводов (после обработки).
  let carbsWithGi = 0;
  let giWeightedSum = 0;
  rows.forEach(r => {
    const carbs = r.cooked.carbs;
    if (r.gi !== null && r.gi !== undefined && carbs > 0) {
      carbsWithGi += carbs;
      giWeightedSum += r.gi * carbs;
    }
  });

  total.gi = carbsWithGi > 0 ? giWeightedSum / carbsWithGi : null;
  // Доля углеводов, для которых ГИ известен — показатель достоверности оценки.
  total.giCoverage = total.carbs > 0 ? carbsWithGi / total.carbs : 0;
  // Для углеводов без измеренного ГИ нагрузка неизвестна. Храним отдельно
  // сумму по известным продуктам и полный итог при полном покрытии.
  total.glKnown = carbsWithGi > 0 || total.carbs === 0 ? giWeightedSum / 100 : null;
  total.gl = total.carbs - carbsWithGi <= total.carbs * 1e-10 ? total.glKnown : null;
  if (referenceInvalid) {
    total.gi = total.gl = total.glKnown = null;
    total.giCoverage = 0;
  }

  const measured = Number(recipe.yieldGrams) > 0 ? Number(recipe.yieldGrams) : 0;
  total.estimatedYield = estimatedYield;
  total.yieldMeasured = measured > 0;
  total.yieldGrams = measured || estimatedYield;

  // Опубликованные волокна на порцию исходного блюда применимы и тогда,
  // когда не все отдельные продукты есть в справочнике. Массу готового
  // блюда при неполном расчёте пользователь должен указать отдельно.
  const reference = recipe.nutritionReview?.status === "needs-review" ? null : publishedFiberReference(recipe);
  // Если есть полный состав, считаем все показатели по одной и той же закладке.
  // Норма оригинала не заменяет известную сумму (в том числе округлённым нулём).
  if (!total.fiberComplete && Number.isFinite(reference?.perServing) && reference.perServing >= 0 &&
      Number.isFinite(reference.servings) && reference.servings > 0) {
    total.fiber = total.fiberKnown = reference.perServing * reference.servings * reference.factor;
    total.fiberComplete = true;
    total.fiberReference = reference;
  } else if (!total.fiberComplete && total.complete && total.yieldGrams > 0 && Number.isFinite(total.yieldGrams)) {
    if (Number.isFinite(reference?.per100g)) {
      total.fiber = total.fiberKnown = reference.per100g * total.yieldGrams / 100;
      total.fiberPer100gReference = reference.per100g;
      total.fiberComplete = true;
      total.fiberReference = reference;
    }
  }

  // Контрольное значение относится к окончательному составу. Не подменяем
  // им табличную энергию и не приравниваем неизвестные волокна к нулю.
  total.kcalAtwater = total.complete && total.fiberComplete
    ? total.protein * KCAL_PER_G.protein + total.fat * KCAL_PER_G.fat
      + total.carbs * KCAL_PER_G.carbs + total.fiber * KCAL_PER_G.fiber
    : null;
  const servings = parseServings(recipe.servings);
  total.servings = servings;

  if (servings > 0) {
    // Гарнир — часть итоговой порции. Разбивка нужна только для пояснения,
    // в дневник и меню передаём итог один раз, с фактическим гарниром.
    const side = parts?.side || (parts?.ready && typeof STARTER_NUTRITION_COMPARISONS !== "undefined" &&
      STARTER_NUTRITION_COMPARISONS[recipe.id]?.[2]);
    if (side && parts.ready.includes(side) && total.complete) {
      const row = rows[recipe.ingredients.findIndex(i => i.product === side)];
      total.servingSide = { product: side, grams: row.retainedGrams / servings,
        kcal: row.cooked.kcal / servings, baseKcal: (total.kcal - row.cooked.kcal) / servings };
    }
    total.perServing = {
      grams: total.yieldGrams / servings,
      kcal: total.kcal / servings,
      protein: total.protein / servings,
      fat: total.fat / servings,
      carbs: total.carbs / servings,
      fiber: total.fiber === null ? null : total.fiber / servings,
      fiberKnown: total.fiberKnown === null ? null : total.fiberKnown / servings,
      gl: total.gl !== null ? total.gl / servings : null,
      glKnown: total.glKnown !== null ? total.glKnown / servings : null
    };
  }

  const fiberYieldKnown = total.complete || total.yieldMeasured;
  total.per100g = total.yieldGrams > 0 ? {
    kcal: total.kcal / total.yieldGrams * 100,
    protein: total.protein / total.yieldGrams * 100,
    fat: total.fat / total.yieldGrams * 100,
    carbs: total.carbs / total.yieldGrams * 100,
    fiber: !fiberYieldKnown || total.fiber === null || !Number.isFinite(total.yieldGrams) ? null : total.fiber / total.yieldGrams * 100,
    fiberKnown: !fiberYieldKnown || total.fiberKnown === null || !Number.isFinite(total.yieldGrams) ? null : total.fiberKnown / total.yieldGrams * 100
  } : null;

  return { rows, total };
}

// Фактическая готовка имеет собственные количества и выход. Для старых
// записей без метаданных доступны сохранённый состав и текущий рецепт.
function calculateCookNutrition(recipe, run) {
  const positive = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const factor = positive(run.scaleFactor) || 1;
  const planned = Object.hasOwn(run, "plannedServings") ? positive(run.plannedServings)
    : (positive(run.baseServings || parseServings(recipe.servings)) || 0) * factor;
  const servings = Object.hasOwn(run, "actualServings") ? positive(run.actualServings) || 0 : planned || 0;
  const original = run.planned || run.base || recipe.ingredients || [];
  const composition = ingredients => ingredients.map(item => [
    item.product, item.amount == null ? null : Number(item.amount), item.unit, item.waste ?? null, item.discardedGrams ?? null
  ]);
  const same = JSON.stringify(composition(run.ingredients || [])) === JSON.stringify(composition(original));
  const explicitYield = positive(run.actualYieldGrams);
  const originalYield = same ? positive(Object.hasOwn(run, "baseYield") ? run.baseYield : recipe.yieldGrams) : null;
  const historyYield = !explicitYield && Number.isFinite(run.predictedYieldGrams)
    ? positive(run.predictedYieldGrams) : null;
  const inferredYield = !explicitYield && !historyYield && originalYield ? originalYield * factor : null;
  const metadata = {};
  for (const key of ["method", "nutritionBasis", "preparedComponent", "nutritionReview"]) {
    if (Object.hasOwn(run, key)) metadata[key] = run[key];
  }
  const actualRecipe = {
    ...recipe,
    ...metadata,
    ingredients: run.ingredients || [],
    steps: Array.isArray(run.steps) ? run.steps : Array.isArray(run.labels)
      ? run.labels.map(text => ({ text })) : recipe.steps,
    servings,
    yieldGrams: explicitYield || historyYield || inferredYield || null
  };
  const result = calcRecipe(actualRecipe);
  const total = result.total;
  // Масса в исходной карточке не является новым взвешиванием. Её
  // пропорциональную оценку используем только при неизменной закладке.
  if (inferredYield) {
    total.yieldMeasured = false;
    total.yieldFromBase = true;
  }
  if (historyYield) {
    total.yieldMeasured = false;
    total.yieldFromHistory = true;
  }
  total.actualNutritionUsable = total.complete || (total.hasMeasuredIngredients &&
    !total.referenceInvalid && actualRecipe.nutritionReview?.status !== "needs-review");
  return result;
}

const COOK_NUTRIENTS = ["kcal", "protein", "fat", "carbs", "fiber"];
const COOK_TOTAL_FIELDS = [...COOK_NUTRIENTS, "fiberKnown", "gi", "giCoverage", "gl", "glKnown", "grams", "yieldGrams", "estimatedYield"];
const COOK_PORTION_FIELDS = [...COOK_NUTRIENTS, "fiberKnown", "gl", "glKnown", "grams"];

function cookFiniteFields(value, fields) {
  return Object.fromEntries(fields.map(key => [key, Number.isFinite(value?.[key]) ? value[key] : null]));
}

function cookNutritionPerServing(total, servings) {
  const complete = Boolean(servings && total.complete);
  const fiberComplete = Boolean(servings && total.fiberComplete);
  const nutrition = { complete, fiberComplete, known: {} };
  for (const key of COOK_NUTRIENTS) {
    const full = key === "fiber" ? fiberComplete : complete;
    nutrition[key] = full ? total.perServing[key] : null;
    const known = key === "fiber" ? total.perServing?.fiberKnown
      : (total.actualNutritionUsable ?? total.hasMeasuredIngredients) ? total.perServing?.[key] : null;
    nutrition.known[key] = Number.isFinite(known) ? known : null;
  }
  return nutrition;
}

// Снимок для дневника и меню. В нём только состав и результаты расчёта,
// без личных оценок, заметок, фотографий или ответов недельного опросника.
function cookActualSnapshot(recipe, run) {
  const { rows, total } = calculateCookNutrition(recipe, run);
  const servings = total.servings > 0 ? total.servings : null;
  const nutrition = cookNutritionPerServing(total, servings);
  const ingredients = (run.ingredients || []).map((item, index) => {
    const product = findProduct(item.product);
    const grams = rows[index].grams > 0 && Number.isFinite(rows[index].grams) ? rows[index].grams : null;
    const waste = ingredientWaste(item, product);
    const amount = item.amount == null || item.amount === "" ? null : Number(item.amount);
    return {
      product: item.product,
      amount: Number.isFinite(amount) && amount >= 0 ? amount : null,
      unit: String(item.unit || ""),
      waste,
      grams,
      ...(item.discardedGrams != null ? { discardedGrams: item.discardedGrams } : {}),
      grossGrams: grams === null ? null : grossFromNet(grams, waste),
      known: Boolean(rows[index].known)
    };
  });
  return {
    version: 1, recipeId: recipe.id, cookId: run.id,
    savedAt: new Date().toISOString(), servings,
    yieldGrams: total.yieldMeasured ? total.yieldGrams : null,
    ingredients,
    total: {
      complete: Boolean(total.complete), fiberComplete: Boolean(total.fiberComplete),
      hasMeasuredIngredients: Boolean(total.actualNutritionUsable), referenceInvalid: Boolean(total.referenceInvalid),
      yieldMeasured: Boolean(total.yieldMeasured), yieldFromBase: Boolean(total.yieldFromBase),
      ...(total.yieldFromHistory ? { yieldFromHistory: true } : {}),
      ...(Number.isFinite(total.fiberPer100gReference) ? { fiberPer100gReference: total.fiberPer100gReference } : {}),
      ...cookFiniteFields(total, COOK_TOTAL_FIELDS),
      perServing: total.perServing ? cookFiniteFields(total.perServing, COOK_PORTION_FIELDS) : null,
      per100g: total.per100g ? cookFiniteFields(total.per100g, COOK_PORTION_FIELDS) : null
    },
    nutrition
  };
}

function validCookActual(actual) {
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const text = value => typeof value === "string" && value.trim().length > 0;
  const number = value => Number.isFinite(value) && value >= 0;
  const nullable = value => value === null || number(value);
  const positive = value => value === null || number(value) && value > 0;
  const finiteFields = (value, fields) => object(value) && fields.every(key => nullable(value[key]));
  const flags = (value, fields) => fields.every(key => typeof value[key] === "boolean");
  if (!object(actual) || actual.version !== 1 || !text(actual.recipeId) || !text(actual.cookId) ||
      !text(actual.savedAt) || !Number.isFinite(Date.parse(actual.savedAt)) ||
      !positive(actual.servings) || !positive(actual.yieldGrams) || !Array.isArray(actual.ingredients)) return false;
  if (!actual.ingredients.every(item => object(item) && text(item.product) && typeof item.unit === "string" &&
      nullable(item.amount) && (item.waste == null || number(item.waste) && item.waste <= 95) &&
      nullable(item.grams) && nullable(item.grossGrams) && typeof item.known === "boolean" &&
      (item.discardedGrams == null || number(item.discardedGrams) && item.grams > 0 &&
        item.discardedGrams <= item.grams * (1 + 32 * Number.EPSILON)))) return false;
  const { total, nutrition, servings } = actual;
  if (!finiteFields(total, COOK_TOTAL_FIELDS) ||
      !flags(total, ["complete", "fiberComplete", "hasMeasuredIngredients", "referenceInvalid", "yieldMeasured"]) ||
      (total.yieldFromBase != null && typeof total.yieldFromBase !== "boolean") ||
      (total.yieldFromHistory != null && (typeof total.yieldFromHistory !== "boolean" ||
        total.yieldFromHistory && (total.yieldFromBase || total.yieldMeasured || !(total.yieldGrams > 0)))) ||
      !finiteFields(nutrition, COOK_NUTRIENTS) || !flags(nutrition, ["complete", "fiberComplete"]) ||
      !finiteFields(nutrition.known, COOK_NUTRIENTS) ||
      (total.per100g !== null && !finiteFields(total.per100g, COOK_PORTION_FIELDS)) ||
      (total.perServing !== null && !finiteFields(total.perServing, COOK_PORTION_FIELDS))) return false;
  if (Boolean(servings) !== Boolean(total.perServing) ||
      nutrition.complete !== Boolean(servings && total.complete) ||
      nutrition.fiberComplete !== Boolean(servings && total.fiberComplete) ||
      total.yieldMeasured !== (actual.yieldGrams !== null)) return false;
  const near = (a, b) => a === b || number(a) && number(b) && Math.abs(a - b) <= 1e-8 * Math.max(1, a, b);
  if (Object.hasOwn(total, "fiberPer100gReference") && (!number(total.fiberPer100gReference) ||
      total.fiberPer100gReference > 100 || !total.fiberComplete || !(total.yieldGrams > 0) ||
      !near(total.fiber, total.fiberPer100gReference * total.yieldGrams / 100) ||
      !near(total.per100g?.fiber, total.fiberPer100gReference) ||
      !near(total.per100g?.fiberKnown, total.fiberPer100gReference) ||
      (servings && !near(total.perServing.fiberKnown, total.perServing.fiber)) ||
      !near(total.fiberKnown, total.fiber))) return false;
  if (actual.yieldGrams !== null && !near(actual.yieldGrams, total.yieldGrams)) return false;
  if (servings && !near(total.perServing.grams, total.yieldGrams === null ? null : total.yieldGrams / servings)) return false;
  return COOK_NUTRIENTS.every(key => {
    const full = key === "fiber" ? nutrition.fiberComplete : nutrition.complete;
    const part = total.perServing?.[key] ?? null;
    const known = key === "fiber" ? total.perServing?.fiberKnown ?? null
      : total.hasMeasuredIngredients ? part : null;
    return (!full || number(part)) && near(nutrition[key], full ? part : null) &&
      near(nutrition.known[key], known) &&
      (!servings || near(part, total[key] === null ? null : total[key] / servings));
  });
}

function publicCookActual(actual) {
  if (!validCookActual(actual)) return null;
  const { version, recipeId, cookId, savedAt, servings, yieldGrams, ingredients, total, nutrition } = actual;
  return {
    version, recipeId, cookId, savedAt, servings, yieldGrams,
    ingredients: ingredients.map(({ product, amount, unit, waste, grams, grossGrams, known, discardedGrams }) =>
      ({ product, amount, unit, ...(waste == null ? {} : { waste }), grams, grossGrams, known,
        ...(discardedGrams != null ? { discardedGrams } : {}) })),
    total: {
      complete: total.complete, fiberComplete: total.fiberComplete,
      hasMeasuredIngredients: total.hasMeasuredIngredients, referenceInvalid: total.referenceInvalid,
      yieldMeasured: total.yieldMeasured, yieldFromBase: Boolean(total.yieldFromBase),
      ...(total.yieldFromHistory ? { yieldFromHistory: true } : {}),
      ...(Number.isFinite(total.fiberPer100gReference) ? { fiberPer100gReference: total.fiberPer100gReference } : {}),
      ...cookFiniteFields(total, COOK_TOTAL_FIELDS),
      perServing: total.perServing ? cookFiniteFields(total.perServing, COOK_PORTION_FIELDS) : null,
      per100g: total.per100g ? cookFiniteFields(total.per100g, COOK_PORTION_FIELDS) : null
    },
    nutrition: {
      complete: nutrition.complete, fiberComplete: nutrition.fiberComplete,
      ...cookFiniteFields(nutrition, COOK_NUTRIENTS), known: cookFiniteFields(nutrition.known, COOK_NUTRIENTS)
    }
  };
}

// В ранних снимках норма на 100 г не выделялась. Восстанавливаем её только
// при совпадении исходной пропорции, опубликованного значения и самого снимка.
function savedFiberPer100g(snapshot) {
  const { total, recipeId, ingredients } = snapshot;
  if (Number.isFinite(total.fiberPer100gReference)) return total.fiberPer100gReference;
  if (!total.fiberComplete || !total.yieldGrams || typeof DEFAULT_RECIPES === "undefined") return null;
  const seed = DEFAULT_RECIPES.find(r => r.id === recipeId);
  const ref = seed?.fiberReference?.per100g;
  if (!Number.isFinite(ref) || Number.isFinite(seed.fiberReference.perServing) ||
      Math.abs(total.fiber - ref * total.yieldGrams / 100) > 1e-8 ||
      seed.ingredients.length !== ingredients.length) return null;
  const factor = ingredients[0]?.amount / seed.ingredients[0]?.amount;
  if (!(factor > 0) || !Number.isFinite(factor)) return null;
  return ingredients.every((item, i) => {
    const original = seed.ingredients[i];
    return item.discardedGrams == null && item.product === original.product && item.unit === original.unit &&
      Math.abs(item.amount - original.amount * factor) < 1e-8;
  }) ? ref : null;
}

// Уточнение порций или взвешенного выхода не меняет исторический состав
// и не подменяет его значениями из обновившегося справочника продуктов.
function reportionCookActual(actual, actualServings = actual?.servings, actualYieldGrams = actual?.yieldGrams) {
  const snapshot = publicCookActual(actual);
  const positive = value => value === null || Number.isFinite(value) && value > 0;
  if (!snapshot || !positive(actualServings) || !positive(actualYieldGrams)) return null;
  if (actualServings === snapshot.servings && actualYieldGrams === snapshot.yieldGrams) return snapshot;
  const total = snapshot.total;
  const fiberReference = savedFiberPer100g(snapshot);
  const estimate = !total.yieldMeasured ? total.yieldGrams : total.estimatedYield;
  total.yieldGrams = actualYieldGrams || estimate || 0;
  if (fiberReference !== null && total.yieldGrams > 0) {
    total.fiberPer100gReference = fiberReference;
    total.fiberKnown = total.fiber = fiberReference * total.yieldGrams / 100;
  }
  total.yieldFromBase = Boolean(!actualYieldGrams && !total.yieldMeasured && total.yieldFromBase);
  total.yieldMeasured = actualYieldGrams !== null;
  if (total.yieldMeasured) delete total.yieldFromHistory;
  total.perServing = actualServings ? Object.fromEntries(COOK_PORTION_FIELDS.map(key => [
    key, key === "grams" ? total.yieldGrams / actualServings
      : total[key] === null ? null : total[key] / actualServings
  ])) : null;
  total.per100g = total.yieldGrams > 0 ? Object.fromEntries(COOK_PORTION_FIELDS.map(key => [
    key, ["grams", "gl", "glKnown"].includes(key) ||
      ["fiber", "fiberKnown"].includes(key) && !total.complete && !total.yieldMeasured ||
      total[key] === null ? null : total[key] / total.yieldGrams * 100
  ])) : null;
  return {
    ...snapshot, savedAt: new Date().toISOString(), servings: actualServings,
    yieldGrams: actualYieldGrams, total, nutrition: cookNutritionPerServing(total, actualServings)
  };
}

// В поле порций допускаются подписи («4 вафли») и дроби («1,5 порции»).
function parseServings(servings) {
  if (typeof servings === "number") return Number.isFinite(servings) && servings > 0 ? servings : 0;
  const match = String(servings || "").match(/(?:\d+[\s-]+)?\d+\s*\/\s*\d+|(?:\d+\s*)?[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:[,.]\d+)?/);
  const n = match ? parseAmount(match[0]) : 0;
  return Number.isFinite(n) ? n : 0;
}

// Для меню и закладки сохраняем точность долей порции, например 0,625.
function formatPortionCount(count) {
  if (!Number.isFinite(count)) return "—";
  if (!(count > 0)) return count === 0 ? "0" : "—";
  const rest = count - Math.floor(count);
  if (FRACTION_STEPS.some(([fraction]) => Math.abs(rest - fraction) < 1e-10)) return formatAmount(count);
  return count < 0.001 ? count.toLocaleString("ru-RU", { maximumSignificantDigits: 3 })
    : count.toLocaleString("ru-RU", { maximumFractionDigits: 4, useGrouping: false });
}

// Категории ГИ: низкий ≤55, средний 56–69, высокий ≥70.
function giCategory(gi) {
  if (gi === null || gi === undefined) return { label: "—", level: "none" };
  if (gi <= 55) return { label: "низкий", level: "low" };
  if (gi <= 69) return { label: "средний", level: "medium" };
  return { label: "высокий", level: "high" };
}

// Форматирует количество для списка покупок. Граммы — единица расчёта, но
// покупать удобнее штуками и литрами, поэтому для продуктов со «шт» или «мл»
// показываем привычную меру, а граммы оставляем в скобках как справку.
function formatQuantity(product, grams) {
  if (grams <= 0) return "по вкусу";

  const round = (n, d = 1) => Number(n.toFixed(d)).toLocaleString("ru-RU", { maximumFractionDigits: d });

  // Мелочь вроде лаврового листа весит доли грамма — округление до целых
  // превратило бы её в «0 г».
  const small = n => n.toLocaleString("ru-RU", {maximumSignificantDigits: 3});
  const inGrams = grams < 1 ? `${small(grams)} г`
    : grams >= 1000 ? `${round(grams / 1000, 2)} кг`
    : grams < 10 ? `${round(grams)} г`
    : `${Math.round(grams)} г`;

  const units = product ? product.units || {} : {};

  const piece = units["шт"] || units["зубчик"] || units["пучок"] || units["кусок"];
  if (piece) {
    const count = grams / piece;
    const label = units["шт"] ? "шт" : units["зубчик"] ? "зубч." : units["пучок"] ? "пучок" : "кусок";
    if (count >= 0.5) return `${round(count)} ${label} (${inGrams})`;
  }

  if (units["мл"]) {
    const ml = grams / units["мл"];
    return ml >= 1000 ? `${round(ml / 1000, 2)} л` : `${ml < 1 ? small(ml) : Math.round(ml)} мл`;
  }

  return inGrams;
}

// Категории ГН на порцию: низкая ≤10, средняя 11–19, высокая ≥20.
function glCategory(gl) {
  if (gl === null || gl === undefined) return { label: "—", level: "none" };
  if (gl <= 10) return { label: "низкая", level: "low" };
  if (gl < 20) return { label: "средняя", level: "medium" };
  return { label: "высокая", level: "high" };
}

// Сверка не меняет ни исходный рецепт, ни его пищевую ценность. На вход
// поступает таблица конкретного издания или отдельная таблица пользователя.
const recipeAudit = (() => {
  const keys = ["kcal","protein","fat","carbs","fiber"];
  const dryNames = new Set(["Овсяные хлопья","Овсяная крупа","Перловая крупа","Манная крупа",
    "Киноа (сырая)","Кускус","Булгур","Гречка (сырая)","Рис белый (сырой)","Рис бурый (сырой)",
    "Макароны (сухие)","Макароны цельнозерновые (сухие)","Чечевица (сухая)",
    "Чечевица коричневая (сухая)","Чечевица красная (сухая)"]);
  const cookedNames = new Set(["Рис белый варёный","Рис бурый (варёный)","Лапша рисовая","Рисовая лапша отварная"]);
  const pair = new Map([
    ["Рис белый (сырой)","Рис белый варёный"],["Рис бурый (сырой)","Рис бурый (варёный)"],
    ["Лапша рисовая (сухая)","Лапша рисовая"],["Гречка (сырая)","Гречка варёная"],
    ["Киноа (сырая)","Киноа варёная"],["Кускус","Кускус готовый"],["Булгур","Булгур варёный"],
    ["Перловая крупа","Перловая крупа варёная"],["Овсяные хлопья","Овсяная каша на воде без соли"],
    ["Макароны (сухие)","Макароны варёные без соли"],
    ["Макароны цельнозерновые (сухие)","Макароны цельнозерновые варёные"],
    ["Чечевица (сухая)","Чечевица варёная без соли"]
  ]);
  for (const [a,b] of [...pair]) pair.set(b,a);
  pair.set("Рисовая лапша отварная","Лапша рисовая (сухая)");

  function author(recipe) {
    if (recipe.authorFacts && validAuthorFacts(recipe.authorFacts)) return recipe.authorFacts;
    const id = recipe.id;
    if (typeof STARTER_AUTHOR_FACTS !== "undefined" && Object.hasOwn(STARTER_AUTHOR_FACTS,id)) {
      return STARTER_AUTHOR_FACTS[id];
    }
    return null;
  }

  function values(total, basis, mode) {
    const part = basis === "100g" ? total?.per100g : total?.perServing;
    const out = {};
    for (const key of keys) {
      const known = key === "fiber" ? total?.fiberComplete : total?.complete;
      out[key] = known && Number.isFinite(part?.[key]) ? part[key] : null;
    }
    if (mode === "total") out.carbs = out.carbs == null || out.fiber == null ? null : out.carbs + out.fiber;
    return out;
  }

  // Порог для сортировки домашней книги, не норма точности маркировки.
  function difference(key, value, ref) {
    if (!Number.isFinite(value) || !Number.isFinite(ref)) return null;
    const delta = value - ref;
    const percent = ref > 0 ? delta / ref * 100 : null;
    const threshold = key === "kcal" ? 0 : key === "fiber" ? 0.5 : 1;
    const alert = Math.abs(delta) > 1e-8 && Math.abs(delta) + 1e-8 >= threshold &&
      (percent === null || Math.abs(percent) >= 20-1e-8);
    return {delta,percent,alert};
  }

  function stage(product,name) {
    if (!product) return /^(рис|греч[ак]|булгур|киноа|перлов|кускус|чечевиц|макарон|лапша|овсян)/i.test(name)
      ? "unknown" : null;
    if (product.grainState) return product.grainState;
    const base=product.labelInfo?.baseName;
    if (base) {
      if (dryNames.has(base)) return "dry";
      if (cookedNames.has(base)) return "cooked";
      const state=findProduct(base)?.grainState;
      if (state) return state;
    }
    if (cookedNames.has(product.name)) return "cooked";
    if (dryNames.has(product.name) && !product.custom ||
        product.russianLabel && dryNames.has(product.variantOf)) return "dry";
    if (!/^(рис(?:\s|$)|греч[ак]|булгур|киноа|перлов|кускус|чечевиц|макарон|лапша|овсян)/i.test(name) ||
        /консерв|мука|без жидкости|напиток|печенье/i.test(name)) return null;
    if (/вар[её]н|готов[аыо]|на воде/i.test(name)) return "cooked";
    if (/сух[оаие]|сыр[аоы]/i.test(name)) return "dry";
    return "unknown";
  }

  function weightIssue(recipe,ing,row,food,original) {
    if (row.invalidDiscard) return "Остаток не соответствует закладке";
    if (ing.unit === "по вкусу") return food?.kcal === 0 ? null : "Нет веса";
    if (!row.known || !(row.grams > 0)) return !food ? "Нет продукта в справочнике" : "Нет массы для этой меры";
    if (ing.unit === "мл" || ing.unit === "л") {
      if (food?.labelInfo ? food.labelInfo.estimatedMass : !food?.custom && food?.name!=="Вода") return "Оценка плотности";
    } else if (!["г","кг"].includes(ing.unit)) {
      if (food?.labelInfo?.basis === "portion" && ing.unit === "порция") return null;
      return Object.hasOwn(food?.units || {},ing.unit) ? "Справочная масса меры" : "Приблизительная масса меры";
    }
    if (/≈|около|примерно/.test(String(ing.sourceAmount || ""))) return "Приблизительный вес";
    if (original && typeof STARTER_HOUSEHOLD_AMOUNTS !== "undefined" &&
        Object.hasOwn(STARTER_HOUSEHOLD_AMOUNTS[recipe.id] || {},ing.product)) return "Расчётное количество";
    return null;
  }

  function inspect(recipe, result = calcRecipe(recipe)) {
    const {total,rows} = result;
    const ref = author(recipe);
    const seed = typeof DEFAULT_RECIPES === "undefined" ? null : DEFAULT_RECIPES.find(r=>r.id===recipe.id);
    const factor = seed && starterCompositionFactor(recipe,seed);
    const changed = Boolean(seed && ref && ref !== recipe.authorFacts &&
      (!factor || ref.basis === "serving" && Math.abs(parseServings(seed.servings)*factor-total.servings)>1e-7));
    const basis = ref?.basis || (total.perServing ? "serving" : "100g");
    const mode = ref?.carbMode || "available";
    const scale = basis === "serving" ? 1/total.servings : 100/total.yieldGrams;
    const calculated = values(total,basis,mode);
    const diff = {};
    for (const key of keys) {
      // Опубликованные волокна, уже использованные в итоге при нехватке
      // данных о продукте, не служат независимым подтверждением итога.
      const derived = total.fiberReference && (key === "fiber" || mode === "total" && key === "carbs");
      diff[key] = derived ? null : difference(key,calculated[key],ref?.[key]);
    }
    const compared = keys.filter(k=>diff[k]);
    const alerts = compared.filter(k=>diff[k].alert);
    const measures = [], grains = [], contributions = [];
    function contribute(product,row,index) {
      if (!Number.isFinite(scale) || !total.complete || scale <= 0) return;
      const nutrient = {};
      for (const key of keys) nutrient[key] = Number.isFinite(row[key]) ? row[key]*scale : null;
      if (mode==="total") nutrient.carbs = nutrient.carbs==null || nutrient.fiber==null ? null : nutrient.carbs+nutrient.fiber;
      contributions.push({product,index,values:nutrient});
    }
    if (total.preparedComponent) contribute(total.preparedComponent.product || "Готовый компонент",total.preparedComponent,-1);
    rows.forEach((row,index)=>{
      const ing=recipe.ingredients[index],food=findProduct(ing.product);
      if (row.removed || total.preparedComponent && index < total.preparedComponent.count) return;
      if (row.known && row.discardedGrams > 0 && !row.retainedGrams) return;
      const why = weightIssue(recipe,ing,row,food,factor);
      if (why) measures.push({index,product:ing.product,unit:ing.unit,grams:row.grams,why,
        priority:!row.known || row.invalidDiscard || total.kcal>0 && row.cooked.kcal>=total.kcal*0.1});
      const state=stage(food,food?.name || ing.product);
      if (state) grains.push({index,product:ing.product,state,grams:row.grams,
        other:food && !food.custom ? pair.get(food.name) || pair.get(food.variantOf) : null});
      contribute(ing.product,row.cooked,index);
    });
    const leaders = {};
    for (const key of keys) {
      if(key!=="kcal" && !alerts.includes(key)) continue;
      if(calculated[key]==null || total.fiberReference && (key==="fiber" || key==="carbs" && mode==="total")) continue;
      leaders[key]=contributions.filter(c=>c.values[key]>0)
        .sort((a,b)=>b.values[key]-a.values[key]).slice(0,3)
        .map(c=>({product:c.product,index:c.index,amount:c.values[key],exceeds:diff[key]!=null && c.values[key]>ref[key]+1e-8}));
    }
    const converted = Boolean(factor && /(?:стакан|чашк|ложк|ломтик|ст\.л\.|ч\.л\.|бытов.{0,5} мер)/i.test(seed.notes || ""));
    const uncertain = basis==="100g" && !total.yieldMeasured;
    const incomplete = !total.complete || !total.fiberComplete || !total.perServing || !total.per100g;
    const reviewed = !recipe.authorFacts && !changed && !incomplete && factor &&
      typeof STARTER_NUTRITION_REVIEWS !== "undefined" && Object.hasOwn(STARTER_NUTRITION_REVIEWS,recipe.id);
    const review = reviewed ? STARTER_NUTRITION_REVIEWS[recipe.id] : null;
    // Сценарий без гарнира нужен только для сверки с публикацией.
    // Вычитаем уже обработанную строку в тех же единицах, в т.ч. по углеводам.
    let withoutSide = null;
    if (basis==="serving" && !recipe.authorFacts && !incomplete && !total.fiberReference && total.servingSide) {
      const side=contributions.find(c=>c.product===total.servingSide.product);
      if (side && side.values.kcal>0) {
        const base=Object.fromEntries(keys.map(k=>[k,Math.max(0,calculated[k]-side.values[k])]));
        withoutSide={calculated:base,diff:Object.fromEntries(keys.map(k=>[k,difference(k,base[k],ref?.[k])]))};
      }
    }
    // Диагностические массы не участвуют ни в выходе, ни в меню.
    const impliedYield = reviewed && uncertain && ["kcal","protein","fat"].every(k=>ref[k]>0) ?
      Object.fromEntries(["kcal","protein","fat"].map(k=>[k,100*total[k]/ref[k]])) : null;
    return {ref,basis,mode,calculated,diff,compared,alerts,changed,uncertain,incomplete,review,withoutSide,impliedYield,
      measures,grains,converted,leaders,fromSource:Boolean(total.fiberReference),checkWeight:measures.some(m=>m.priority),
      hasMeasure:converted||measures.length>0, kcalGap:Boolean(diff.kcal?.alert)};
  }

  // Пересчитываем каждую замену в контексте всего блюда. Изменяем копию
  // строки, не сдвигая единицы и распределение ингредиента между шагами.
  function alternatives(recipe,audit,result) {
    const options=[];
    recipe.ingredients.forEach((ing,index)=>{
      const food=findProduct(ing.product);
      const row=result.rows[index];
      if (!food || !row.known || row.removed || !(row.retainedGrams>0) ||
          result.total.preparedComponent && index < result.total.preparedComponent.count) return;
      const base=food.variantOf || food.name;
      const grain=audit.grains.find(g=>g.index===index);
      const items=PRODUCTS.filter(p=>p.name!==food.name &&
        ((p.russianLabel || p.labelInfo || p.cnfCode) && p.variantOf===base || grain?.other===p.name && !p.custom));
      for (const candidate of items) {
        if (grain && candidate.name !== grain.other && stage(candidate,candidate.name) !== grain.state) continue;
        const unit=ing.unit, available=getUnitsForProduct(candidate);
        if (!available[unit] || !["г","кг","мл","л"].includes(unit) && !candidate.units?.[unit]) continue;
        const test={...recipe,ingredients:recipe.ingredients.map((item,k)=>k!==index?item:{...item,product:candidate.name})};
        const trial=calcRecipe(test);
        if (!trial.total.complete || trial.rows[index].invalidDiscard) continue;
        const after=values(trial.total,audit.basis,audit.mode);
        const delta=difference("kcal",after.kcal,audit.calculated.kcal);
        if(!delta)continue;
        options.push({index,from:ing.product,to:candidate.name,kind:candidate.russianLabel?"ru":candidate.labelInfo?"label":candidate.cnfCode?"cnf":"grain",
          grams:trial.rows[index].grams,source:candidate.nutritionSource,after,delta:delta.delta});
      }
    });
    return options.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  }
  return {keys,author,values,difference,inspect,alternatives};
})();
