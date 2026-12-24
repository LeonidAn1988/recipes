// Встроенная база продуктов: пищевая ценность на 100 г и гликемический индекс (ГИ).
// Источники: макронутриенты — по типу таблиц Скурихина / USDA (усреднённые
// справочные значения); ГИ — по International Tables of Glycemic Index and
// Glycemic Load (Foster-Powell et al.), где для круп/макарон/риса указан ГИ
// приготовленного (варёного) продукта. Значения ориентировочные и могут
// отличаться от конкретной марки/партии продукта.
//
// gi: null — гликемический индекс не определяется (нет значимого количества углеводов).
// units — свои единицы измерения продукта в граммах; «г», «ст.л.», «ч.л.»,
//         «щепотка» и «по вкусу» добавляются автоматически (см. nutrition.js).
//
// Вес ложек — без горки (мерной ложкой вровень с краем), как в современных
// рецептах: ст.л. = 15 мл, ч.л. = 5 мл; для сыпучих и густых продуктов —
// по их плотности (масло 14 г, сахар 12 г, мука 10 г, соль 18 г, мёд 21 г).
// В старых советских таблицах сыпучие мерили «с горкой» — заметно больше.
//
// Пищевые волокна (fiber) — г на 100 г; null означает, что подтверждённое значение отсутствует.
// Источник и сведения о справочных аналогах: fiberSource и fiberNote в карточке продукта.
// Этот список неизменяемый. Свои продукты пользователь добавляет через раздел
// «Продукты», они хранятся отдельно и перекрывают встроенные по совпадению
// имени (см. store.js).

const GENERIC_UNITS = {
  "г": 1,
  "мл": 1,
  "шт": 30,
  "ст.л.": 15,
  "ч.л.": 5,
  "стакан": 200,
  "щепотка": 1,
  "по вкусу": 0
};

const PRODUCT_CATEGORIES = [
  "Молочные и яйца",
  "Мясо, птица, рыба",
  "Крупы и мучное",
  "Бобовые",
  "Овощи и грибы",
  "Фрукты и ягоды",
  "Орехи и семена",
  "Сахар и сладости",
  "Масла, соусы и специи",
  "Напитки"
];

const BUILTIN_PRODUCTS = [
  // Молочные продукты и яйца
  { name: "Молоко 2.5%", category: "Молочные и яйца", kcal: 52, protein: 2.8, fat: 2.5, carbs: 4.7, gi: 30, units: { "мл": 1, "стакан": 250 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171267/nutrients", fiberNote: "USDA SR Legacy: обычное коровье молоко 2%; аналог по жирности для 2,5%, волокна 0." },
  { name: "Кефир 1%", category: "Молочные и яйца", kcal: 40, protein: 3, fat: 1, carbs: 4, gi: 25, units: { "мл": 1, "стакан": 250 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170904/nutrients", fiberNote: "USDA SR Legacy: обычный кефир с пониженной жирностью, без добавок (Lifeway)." },
  { name: "Йогурт натуральный", category: "Молочные и яйца", kcal: 60, protein: 5, fat: 3.2, carbs: 3.5, gi: 35, units: { "мл": 1, "стакан": 250 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171284/nutrients", fiberNote: "USDA SR Legacy: Yogurt, plain, whole milk." },
  { name: "Творог 5%", category: "Молочные и яйца", kcal: 121, protein: 17.2, fat: 5, carbs: 1.8, gi: 30, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172179/nutrients", fiberNote: "USDA SR Legacy: творожный сыр cottage cheese, с добавлением сливок, аналог обычного творога 5%." },
  // Пищевая ценность по данным производителя «Простоквашино», творог рассыпчатый 9%.
  { name: "Творог 9%", category: "Молочные и яйца", kcal: 157, protein: 16, fat: 9, carbs: 3, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172179/nutrients", fiberNote: "USDA SR Legacy: творожный сыр cottage cheese, с добавлением сливок, аналог обычного творога 9%." },
  { name: "Творог обезжиренный", category: "Молочные и яйца", kcal: 71, protein: 16.5, fat: 0.6, carbs: 1.3, gi: 30, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172181/nutrients", fiberNote: "USDA SR Legacy: обезжиренный творожный сыр cottage cheese, аналог обычного творога без добавок." },
  { name: "Сметана 20%", category: "Молочные и яйца", kcal: 206, protein: 2.8, fat: 20, carbs: 3.2, gi: null, units: { "ст.л.": 18 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171257/nutrients", fiberNote: "USDA SR Legacy: Cream, sour, cultured." },
  { name: "Сливки 20%", category: "Молочные и яйца", kcal: 205, protein: 2.8, fat: 20, carbs: 3.7, gi: null, units: { "мл": 1 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170857/nutrients", fiberNote: "USDA SR Legacy: обычные жидкие сливки 18–30% (table cream), аналог сливок 20%." },
  { name: "Сыр твёрдый", category: "Молочные и яйца", kcal: 363, protein: 24, fat: 29, carbs: 0.3, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173414/nutrients", fiberNote: "USDA SR Legacy: чеддер как представитель обычного твёрдого сыра без добавок." },
  // USDA SR28 01018 — cheese, edam.
  { name: "Сыр эдам", category: "Молочные и яйца", kcal: 357, protein: 24.99, fat: 27.8, carbs: 1.43, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173419/nutrients", fiberNote: "USDA SR Legacy: Cheese, edam." },
  { name: "Сыр моцарелла", category: "Молочные и яйца", kcal: 280, protein: 22, fat: 22, carbs: 2.2, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170845/nutrients", fiberNote: "USDA SR Legacy: Cheese, mozzarella, whole milk." },
  { name: "Сыр творожный", category: "Молочные и яйца", kcal: 253, protein: 5.5, fat: 25, carbs: 3, gi: null, units: { "ст.л.": 20 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173418/nutrients", fiberNote: "USDA SR Legacy: обычный сливочный мягкий сыр cream cheese без добавок." },
  { name: "Масло сливочное", category: "Молочные и яйца", kcal: 748, protein: 0.5, fat: 82.5, carbs: 0.8, gi: null, units: { "ст.л.": 14, "ч.л.": 5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173430/nutrients", fiberNote: "USDA SR Legacy: Butter, without salt." },
  { name: "Яйцо куриное", category: "Молочные и яйца", kcal: 157, protein: 12.7, fat: 11.5, carbs: 0.7, gi: null, units: { "шт": 50 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171287/nutrients", fiberNote: "USDA SR Legacy: Egg, whole, raw, fresh." },
  { name: "Пахта", category: "Молочные и яйца", kcal: 40, protein: 3.3, fat: 1, carbs: 4.8, gi: 30, units: { "мл": 1, "стакан": 250 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170874/nutrients", fiberNote: "USDA SR Legacy: Milk, buttermilk, fluid, cultured, lowfat." },
  { name: "Сливки 33%", category: "Молочные и яйца", kcal: 337, protein: 2.2, fat: 33, carbs: 3.2, gi: null, units: { "мл": 1 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170858/nutrients", fiberNote: "USDA SR Legacy: жидкие сливки для взбивания 30–36%, аналог сливок 33%." },
  { name: "Рикотта", category: "Молочные и яйца", kcal: 174, protein: 11.3, fat: 13, carbs: 3, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170851/nutrients", fiberNote: "USDA SR Legacy: Cheese, ricotta, whole milk." },
  { name: "Сыр пармезан", category: "Молочные и яйца", kcal: 392, protein: 35.8, fat: 29.7, carbs: 3.2, gi: null, units: { "ст.л.": 5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170848/nutrients", fiberNote: "USDA SR Legacy: Cheese, parmesan, hard." },
  { name: "Сыр проволоне", category: "Молочные и яйца", kcal: 351, protein: 25.6, fat: 26.6, carbs: 2.1, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170850/nutrients", fiberNote: "USDA SR Legacy: Cheese, provolone." },
  { name: "Заварной крем ванильный", category: "Молочные и яйца", kcal: 120, protein: 3, fat: 4, carbs: 18, gi: 40, units: { "мл": 1 },
    fiber: 0, fiberSource: "https://www.matvaretabellen.no/en/custard-whole-milk-vanilla-flavour/", fiberNote: "Норвежская официальная таблица: ванильный заварной крем на цельном молоке; справочно для обычного крема (без добавленных волокон)." },

  // Мясо, птица, рыба
  // USDA FoodData Central 169451 — Beef, variety meats and by-products, liver, raw.
  { name: "Печень говяжья", category: "Мясо, птица, рыба", kcal: 135, protein: 20.36, fat: 3.63, carbs: 3.89, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169451/nutrients", fiberNote: "USDA SR Legacy: Beef, variety meats and by-products, liver, raw." },
  { name: "Говядина", category: "Мясо, птица, рыба", kcal: 187, protein: 18.9, fat: 12.4, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171206/nutrients", fiberNote: "USDA SR Legacy: сырая говядина для тушения, мясо с естественным жиром, без добавок." },
  { name: "Свинина нежирная", category: "Мясо, птица, рыба", kcal: 142, protein: 19.4, fat: 7.1, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168249/nutrients", fiberNote: "USDA SR Legacy: Pork, fresh, loin, tenderloin, separable lean only, raw." },
  { name: "Курица (грудка)", category: "Мясо, птица, рыба", kcal: 113, protein: 23.6, fat: 1.9, carbs: 0.4, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171077/nutrients", fiberNote: "USDA SR Legacy: Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw." },
  { name: "Курица (бедро)", category: "Мясо, птица, рыба", kcal: 185, protein: 16.8, fat: 12.4, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173627/nutrients", fiberNote: "USDA SR Legacy: Chicken, broilers or fryers, dark meat, thigh, meat only, raw." },
  // USDA FoodData Central SR Legacy 171531: turkey thigh, meat only, raw (per 100 g).
  { name: "Индейка (бедро без кожи сырое)", category: "Мясо, птица, рыба", kcal: 108, protein: 21.28, fat: 2.5, carbs: 0.15, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171531/nutrients", fiberNote: "USDA SR Legacy: Turkey, thigh, from whole bird, meat only, raw." },
  // USDA FoodData Central SR Legacy 171098: turkey breast, meat only, raw (per 100 g).
  { name: "Индейка (грудка без кожи сырая)", category: "Мясо, птица, рыба", kcal: 114, protein: 23.66, fat: 1.48, carbs: 0.14, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171098/nutrients", fiberNote: "USDA SR Legacy: Turkey, whole, breast, meat only, raw." },
  { name: "Индейка (грудка)", category: "Мясо, птица, рыба", kcal: 84, protein: 19.2, fat: 0.7, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171098/nutrients", fiberNote: "USDA SR Legacy: Turkey, whole, breast, meat only, raw." },
  // Среднее по справочным значениям сырой грудки и бедра без кожи, 50/50 по массе.
  { name: "Фарш из индейки (грудка и бедро)", category: "Мясо, птица, рыба", kcal: 111, protein: 22.47, fat: 1.99, carbs: 0.15, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171098/nutrients\nhttps://fdc.nal.usda.gov/food-details/171531/nutrients", fiberNote: "USDA SR Legacy: среднее сырой грудки и бедра без кожи, пропорция 50/50 по массе." },
  { name: "Фарш говяжий", category: "Мясо, птица, рыба", kcal: 254, protein: 17.2, fat: 20, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/174036/nutrients", fiberNote: "USDA SR Legacy: Beef, ground, 80% lean meat / 20% fat, raw." },
  // Среднее по справочным значениям говядины и нежирной свинины, 50/50 по массе.
  { name: "Фарш свино-говяжий (50/50)", category: "Мясо, птица, рыба", kcal: 164.5, protein: 19.15, fat: 9.75, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171206/nutrients\nhttps://fdc.nal.usda.gov/food-details/168249/nutrients", fiberNote: "USDA SR Legacy: среднее по сырой говядине и нежирной свинине, 50/50 по массе." },
  { name: "Фарш куриный", category: "Мясо, птица, рыба", kcal: 143, protein: 17.4, fat: 8.1, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171116/nutrients", fiberNote: "USDA SR Legacy: Chicken, ground, raw." },
  { name: "Лосось", category: "Мясо, птица, рыба", kcal: 142, protein: 19.8, fat: 6.3, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/175167/nutrients", fiberNote: "USDA SR Legacy: лосось атлантический, сырой, выращенный (представитель группы лососевых)." },
  { name: "Тунец", category: "Мясо, птица, рыба", kcal: 96, protein: 22.5, fat: 0.7, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/175159/nutrients", fiberNote: "USDA SR Legacy: тунец желтоперый сырой (представитель тунцов)." },
  { name: "Тунец консервированный", category: "Мясо, птица, рыба", kcal: 96, protein: 21, fat: 1, carbs: 0, gi: null, units: { "банка": 185 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173709/nutrients", fiberNote: "USDA SR Legacy: Fish, tuna, light, canned in water, drained solids (Includes foods for USDA's Food Distribution Program)." },
  { name: "Треска", category: "Мясо, птица, рыба", kcal: 78, protein: 17.7, fat: 0.7, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171955/nutrients", fiberNote: "USDA SR Legacy: Fish, cod, Atlantic, raw." },
  { name: "Камбала", category: "Мясо, птица, рыба", kcal: 90, protein: 15.7, fat: 3, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/174196/nutrients", fiberNote: "USDA SR Legacy: Fish, flatfish (flounder and sole species), raw." },
  { name: "Снежная рыба", category: "Мясо, птица, рыба", kcal: 75, protein: 16.5, fat: 1.2, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/175134/nutrients", fiberNote: "USDA SR Legacy: сырая угольная рыба sablefish (возможное торговое название «снежная рыба»); для чистого филе без панировки." },
  { name: "Креветки", category: "Мясо, птица, рыба", kcal: 87, protein: 18.9, fat: 1.2, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/174210/nutrients", fiberNote: "USDA SR Legacy: Crustaceans, shrimp, mixed species, raw (may contain additives to retain moisture)." },
  { name: "Колбаса варёная", category: "Мясо, птица, рыба", kcal: 257, protein: 12, fat: 22.8, carbs: 0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172013/nutrients", fiberNote: "USDA SR Legacy: обычная варёная колбаса типа Bologna из говядины и свинины; показатель для аналогичного продукта без растительных наполнителей." },
  { name: "Бекон", category: "Мясо, птица, рыба", kcal: 417, protein: 12.6, fat: 39.7, carbs: 1.3, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168277/nutrients", fiberNote: "USDA SR Legacy: Pork, cured, bacon, unprepared." },
  { name: "Прошутто", category: "Мясо, птица, рыба", kcal: 195, protein: 25, fat: 10, carbs: 0, gi: null, units: {},
    fiber: 0, fiberSource: "https://www.boarshead.com/products/detail/531-boars-head-prosciutto/nutrition", fiberNote: "Этикетка производителя Boar’s Head: прошутто, 0 г волокон на 28 г; справочный показатель для прошутто без добавок." },

  // Крупы, мука, хлеб, макароны
  // USDA FoodData Central 168874 — Quinoa, uncooked. Углеводы включают клетчатку.
  { name: "Киноа (сырая)", category: "Крупы и мучное", kcal: 368, protein: 14.12, fat: 6.07, carbs: 64.16, gi: null, units: {},
    fiber: 7.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168874/nutrients", fiberNote: "USDA SR Legacy: Quinoa, uncooked." },
  { name: "Мука пшеничная в/с", category: "Крупы и мучное", kcal: 334, protein: 10.3, fat: 1.1, carbs: 69, gi: 70, units: { "ст.л.": 10, "ч.л.": 3, "стакан": 130 },
    fiber: 2.7, fiberSource: "https://fdc.nal.usda.gov/food-details/169761/nutrients", fiberNote: "USDA SR Legacy: белая пшеничная мука общего назначения, без обогащения (аналог высшего сорта)." },
  // По этикетке Bob’s Red Mill Gluten Free 1-to-1 Baking Flour, 37 г на ¼ стакана.
  { name: "Мука безглютеновая (смесь 1:1)", category: "Крупы и мучное", kcal: 351, protein: 5.4, fat: 2.7, carbs: 81.1, gi: null, units: { "ст.л.": 9.25 },
    fiber: 2.7, fiberSource: "https://www.bobsredmill.com/product/gluten-free-1-to-1-baking-flour", fiberNote: "Этикетка Bob’s Red Mill Gluten Free 1-to-1 Baking Flour: 1 г/37 г порции, пересчёт на 100 г (по округлённой этикетке)." },
  { name: "Рис белый (сырой)", category: "Крупы и мучное", kcal: 344, protein: 6.7, fat: 0.7, carbs: 78.9, gi: 70, units: { "стакан": 185 },
    fiber: 1.3, fiberSource: "https://fdc.nal.usda.gov/food-details/169756/nutrients", fiberNote: "USDA SR Legacy: белый длиннозёрный рис, сырой, без обогащения." },
  { name: "Рис бурый (сырой)", category: "Крупы и мучное", kcal: 337, protein: 7.4, fat: 2.7, carbs: 72.9, gi: 50, units: { "стакан": 185 },
    fiber: 3.6, fiberSource: "https://fdc.nal.usda.gov/food-details/169703/nutrients", fiberNote: "USDA SR Legacy: бурый длиннозёрный рис, сырой." },
  { name: "Гречка (сырая)", category: "Крупы и мучное", kcal: 313, protein: 12.6, fat: 3.3, carbs: 62, gi: 50, units: { "стакан": 200 },
    fiber: 10.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170685/nutrients", fiberNote: "USDA SR Legacy: сухая гречневая крупа (обжаренная, до варки)." },
  { name: "Овсяные хлопья", category: "Крупы и мучное", kcal: 352, protein: 12.3, fat: 6.1, carbs: 61.8, gi: 55, units: { "стакан": 90, "ст.л.": 6 },
    fiber: 10.1, fiberSource: "https://fdc.nal.usda.gov/food-details/173904/nutrients", fiberNote: "USDA SR Legacy: Cereals, oats, regular and quick, not fortified, dry." },
  { name: "Манная крупа", category: "Крупы и мучное", kcal: 333, protein: 10.3, fat: 1, carbs: 70.6, gi: 65, units: { "ст.л.": 10, "ч.л.": 3.5 },
    fiber: 3.9, fiberSource: "https://fdc.nal.usda.gov/food-details/168933/nutrients", fiberNote: "USDA SR Legacy: Semolina, unenriched." },
  { name: "Перловая крупа", category: "Крупы и мучное", kcal: 320, protein: 9.3, fat: 1.1, carbs: 66.9, gi: 25, units: {},
    fiber: 15.6, fiberSource: "https://fdc.nal.usda.gov/food-details/170284/nutrients", fiberNote: "USDA SR Legacy: Barley, pearled, raw." },
  { name: "Кускус", category: "Крупы и мучное", kcal: 376, protein: 12.8, fat: 0.6, carbs: 77.4, gi: 65, units: {},
    fiber: 5.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169699/nutrients", fiberNote: "USDA SR Legacy: Couscous, dry." },
  { name: "Булгур", category: "Крупы и мучное", kcal: 342, protein: 12.3, fat: 1.3, carbs: 63.4, gi: 48, units: {},
    fiber: 12.5, fiberSource: "https://fdc.nal.usda.gov/food-details/170688/nutrients", fiberNote: "USDA SR Legacy: Bulgur, dry." },
  { name: "Макароны (сухие)", category: "Крупы и мучное", kcal: 337, protein: 10.4, fat: 1.1, carbs: 70.5, gi: 50, units: {},
    fiber: 3.2, fiberSource: "https://fdc.nal.usda.gov/food-details/168927/nutrients", fiberNote: "USDA SR Legacy: Pasta, dry, unenriched." },
  { name: "Хлеб пшеничный", category: "Крупы и мучное", kcal: 265, protein: 8.1, fat: 3.2, carbs: 48.8, gi: 70, units: { "кусок": 25 },
    fiber: 2.7, fiberSource: "https://fdc.nal.usda.gov/food-details/174924/nutrients", fiberNote: "USDA SR Legacy: Bread, white, commercially prepared (includes soft bread crumbs)." },
  { name: "Хлеб ржаной", category: "Крупы и мучное", kcal: 214, protein: 6.6, fat: 1.2, carbs: 40.7, gi: 50, units: { "кусок": 25 },
    fiber: 5.8, fiberSource: "https://fdc.nal.usda.gov/food-details/172684/nutrients", fiberNote: "USDA SR Legacy: Bread, rye." },
  { name: "Лаваш", category: "Крупы и мучное", kcal: 236, protein: 7.9, fat: 1, carbs: 47.6, gi: 70, units: { "шт": 90 },
    fiber: 2.5, fiberSource: "https://export.eestipagar.ee/products/view/657", fiberNote: "Производитель Eesti Pagar, классический лаваш, 2,5 г на 100 г; справочно, состав конкретного лаваша может отличаться." },
  { name: "Панировочные сухари", category: "Крупы и мучное", kcal: 347, protein: 11, fat: 1.4, carbs: 71.3, gi: 70, units: { "ст.л.": 10 },
    fiber: 4.5, fiberSource: "https://fdc.nal.usda.gov/food-details/174928/nutrients", fiberNote: "USDA SR Legacy: Bread, crumbs, dry, grated, plain." },
  { name: "Крахмал картофельный", category: "Крупы и мучное", kcal: 300, protein: 0.1, fat: 0, carbs: 79.6, gi: 95, units: { "ст.л.": 10, "ч.л.": 3 },
    fiber: 0, fiberSource: "https://www.matvaretabellen.no/en/potato-starch/", fiberNote: "Норвежская официальная таблица: обычный картофельный крахмал, 0 г волокон на 100 г." },
  { name: "Мука самоподнимающаяся", category: "Крупы и мучное", kcal: 330, protein: 9.8, fat: 1.1, carbs: 71, gi: 70, units: { "стакан": 130 },
    fiber: 2.7, fiberSource: "https://fdc.nal.usda.gov/food-details/168895/nutrients", fiberNote: "USDA SR Legacy: Wheat flour, white, all-purpose, self-rising, enriched." },
  { name: "Кукурузная мука", category: "Крупы и мучное", kcal: 362, protein: 8.1, fat: 3.6, carbs: 76.9, gi: 68, units: { "стакан": 160 },
    fiber: 7.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170290/nutrients", fiberNote: "USDA SR Legacy: цельнозёрная жёлтая кукурузная мука; справочный аналог, у очищенной муки меньше волокон." },
  { name: "Ванильный пудинг (порошок)", category: "Крупы и мучное", kcal: 355, protein: 0.3, fat: 0.5, carbs: 88, gi: 65, units: { "ст.л.": 10 },
    fiber: 0.6, fiberSource: "https://fdc.nal.usda.gov/food-details/169609/nutrients", fiberNote: "USDA SR Legacy: сухая смесь ванильного пудинга, обычная (не быстрорастворимая); справочный аналог, зависит от марки." },

  // Бобовые
  { name: "Чечевица (сухая)", category: "Бобовые", kcal: 295, protein: 24.6, fat: 1.1, carbs: 46.3, gi: 32, units: { "стакан": 190 },
    fiber: 10.7, fiberSource: "https://fdc.nal.usda.gov/food-details/172420/nutrients", fiberNote: "USDA SR Legacy: Lentils, raw." },
  { name: "Фасоль красная (сухая)", category: "Бобовые", kcal: 298, protein: 21, fat: 2, carbs: 47, gi: 35, units: { "стакан": 180 },
    fiber: 15.2, fiberSource: "https://fdc.nal.usda.gov/food-details/173744/nutrients", fiberNote: "USDA SR Legacy: Beans, kidney, red, mature seeds, raw." },
  { name: "Нут (сухой)", category: "Бобовые", kcal: 364, protein: 19, fat: 6, carbs: 61, gi: 30, units: { "стакан": 190 },
    fiber: 12.2, fiberSource: "https://fdc.nal.usda.gov/food-details/173756/nutrients", fiberNote: "USDA SR Legacy: Chickpeas (garbanzo beans, bengal gram), mature seeds, raw." },
  { name: "Горох (сухой)", category: "Бобовые", kcal: 298, protein: 20.5, fat: 2, carbs: 49.5, gi: 35, units: { "стакан": 190 },
    fiber: 22.2, fiberSource: "https://fdc.nal.usda.gov/food-details/172428/nutrients", fiberNote: "USDA SR Legacy: зелёный колотый сухой горох; справочно для сухого гороха." },
  { name: "Горошек зелёный консервированный", category: "Бобовые", kcal: 55, protein: 3.6, fat: 0.2, carbs: 9.8, gi: 45, units: { "ст.л.": 20, "банка": 400 },
    fiber: 4.1, fiberSource: "https://fdc.nal.usda.gov/food-details/170104/nutrients", fiberNote: "USDA SR Legacy: зелёный горошек консервированный без соли, без жидкости (drained solids)." },

  // Овощи и грибы
  { name: "Картофель", category: "Овощи и грибы", kcal: 77, protein: 2, fat: 0.4, carbs: 16.3, gi: 70, units: { "шт": 100 },
    fiber: 2, fiberSource: "https://www.matvaretabellen.no/en/potatoes-storage-raw/", fiberNote: "Норвежская официальная таблица: сырой картофель хранения, съедобная мякоть без кожуры." },
  { name: "Морковь", category: "Овощи и грибы", kcal: 32, protein: 1.3, fat: 0.1, carbs: 6.9, gi: 35, units: { "шт": 90 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/170393/nutrients", fiberNote: "USDA SR Legacy: Carrots, raw." },
  { name: "Свёкла", category: "Овощи и грибы", kcal: 40, protein: 1.5, fat: 0.1, carbs: 8.8, gi: 64, units: { "шт": 120 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/169145/nutrients", fiberNote: "USDA SR Legacy: Beets, raw." },
  { name: "Лук репчатый", category: "Овощи и грибы", kcal: 41, protein: 1.4, fat: 0.2, carbs: 9.3, gi: 15, units: { "шт": 100 },
    fiber: 1.7, fiberSource: "https://fdc.nal.usda.gov/food-details/170000/nutrients", fiberNote: "USDA SR Legacy: Onions, raw." },
  { name: "Лук зелёный", category: "Овощи и грибы", kcal: 32, protein: 1.8, fat: 0.6, carbs: 4.6, gi: 15, units: { "пучок": 30 },
    fiber: 2.6, fiberSource: "https://fdc.nal.usda.gov/food-details/170005/nutrients", fiberNote: "USDA SR Legacy: Onions, spring or scallions (includes tops and bulb), raw." },
  // MEXT 06308 — сырой порей с листьями, приближение для зелёной части.
  { name: "Лук-порей", category: "Овощи и грибы", kcal: 30, protein: 1.6, fat: 0.1, carbs: 6.9, gi: null, units: {},
    fiber: 1.8, fiberSource: "https://fdc.nal.usda.gov/food-details/169246/nutrients", fiberNote: "USDA SR Legacy: сырой порей, луковица и нижняя часть листьев; справочный аналог для порея." },
  { name: "Чеснок", category: "Овощи и грибы", kcal: 149, protein: 6.5, fat: 0.5, carbs: 29.9, gi: 30, units: { "зубчик": 5 },
    fiber: 2.1, fiberSource: "https://fdc.nal.usda.gov/food-details/169230/nutrients", fiberNote: "USDA SR Legacy: Garlic, raw." },
  { name: "Капуста белокочанная", category: "Овощи и грибы", kcal: 27, protein: 1.8, fat: 0.1, carbs: 4.7, gi: 15, units: {},
    fiber: 2.5, fiberSource: "https://fdc.nal.usda.gov/food-details/169975/nutrients", fiberNote: "USDA SR Legacy: Cabbage, raw." },
  { name: "Помидор", category: "Овощи и грибы", kcal: 20, protein: 1.1, fat: 0.2, carbs: 3.7, gi: 30, units: { "шт": 120 },
    fiber: 1.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170457/nutrients", fiberNote: "USDA SR Legacy: Tomatoes, red, ripe, raw, year round average." },
  { name: "Помидоры в собственном соку", category: "Овощи и грибы", kcal: 24, protein: 1.1, fat: 0.2, carbs: 4.3, gi: 35, units: { "банка": 400 },
    fiber: 1.9, fiberSource: "https://fdc.nal.usda.gov/food-details/170051/nutrients", fiberNote: "USDA SR Legacy: Tomatoes, red, ripe, canned, packed in tomato juice." },
  { name: "Огурец", category: "Овощи и грибы", kcal: 15, protein: 0.8, fat: 0.1, carbs: 2.8, gi: 15, units: { "шт": 100 },
    fiber: 0.5, fiberSource: "https://fdc.nal.usda.gov/food-details/168409/nutrients", fiberNote: "USDA SR Legacy: свежий огурец с кожурой." },
  { name: "Огурец солёный", category: "Овощи и грибы", kcal: 11, protein: 0.8, fat: 0.1, carbs: 1.7, gi: 15, units: { "шт": 60 },
    fiber: 1.2, fiberSource: "https://fdc.nal.usda.gov/food-details/169379/nutrients", fiberNote: "USDA SR Legacy: кислые маринованные огурцы (sour pickles), аналог солёных огурцов." },
  { name: "Перец болгарский", category: "Овощи и грибы", kcal: 27, protein: 1.3, fat: 0.1, carbs: 5.3, gi: 15, units: { "шт": 120 },
    fiber: 1.57, fiberSource: "https://fdc.nal.usda.gov/food-details/169383/nutrients\nhttps://fdc.nal.usda.gov/food-details/170108/nutrients\nhttps://fdc.nal.usda.gov/food-details/170427/nutrients", fiberNote: "USDA SR Legacy: среднее по сырому жёлтому, красному и зелёному сладкому перцу, равные доли массы." },
  { name: "Кабачок", category: "Овощи и грибы", kcal: 24, protein: 0.6, fat: 0.3, carbs: 4.6, gi: 15, units: { "шт": 300 },
    fiber: 1.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169291/nutrients", fiberNote: "USDA SR Legacy: Squash, summer, zucchini, includes skin, raw." },
  // USDA SR28 11052 — green snap beans, raw.
  { name: "Фасоль стручковая", category: "Овощи и грибы", kcal: 31, protein: 1.83, fat: 0.22, carbs: 6.97, gi: null, units: {},
    fiber: 2.7, fiberSource: "https://fdc.nal.usda.gov/food-details/169961/nutrients", fiberNote: "USDA SR Legacy: Beans, snap, green, raw." },
  { name: "Баклажан", category: "Овощи и грибы", kcal: 24, protein: 1.2, fat: 0.1, carbs: 4.5, gi: 20, units: { "шт": 250 },
    fiber: 3.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169228/nutrients", fiberNote: "USDA SR Legacy: Eggplant, raw." },
  { name: "Тыква", category: "Овощи и грибы", kcal: 22, protein: 1, fat: 0.1, carbs: 4.4, gi: 75, units: {},
    fiber: 0.5, fiberSource: "https://fdc.nal.usda.gov/food-details/168448/nutrients", fiberNote: "USDA SR Legacy: Pumpkin, raw." },
  { name: "Брокколи", category: "Овощи и грибы", kcal: 34, protein: 2.8, fat: 0.4, carbs: 6.6, gi: 15, units: {},
    fiber: 2.6, fiberSource: "https://fdc.nal.usda.gov/food-details/170379/nutrients", fiberNote: "USDA SR Legacy: Broccoli, raw." },
  { name: "Цветная капуста", category: "Овощи и грибы", kcal: 25, protein: 2.5, fat: 0.3, carbs: 4.2, gi: 15, units: {},
    fiber: 2.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169986/nutrients", fiberNote: "USDA SR Legacy: Cauliflower, raw." },
  { name: "Шпинат", category: "Овощи и грибы", kcal: 23, protein: 2.9, fat: 0.3, carbs: 2, gi: 15, units: {},
    fiber: 2.2, fiberSource: "https://fdc.nal.usda.gov/food-details/168462/nutrients", fiberNote: "USDA SR Legacy: Spinach, raw." },
  { name: "Салат листовой", category: "Овощи и грибы", kcal: 15, protein: 1.4, fat: 0.2, carbs: 2.9, gi: 15, units: { "пучок": 100 },
    fiber: 1.3, fiberSource: "https://fdc.nal.usda.gov/food-details/169249/nutrients", fiberNote: "USDA SR Legacy: Lettuce, green leaf, raw." },
  { name: "Сельдерей стеблевой", category: "Овощи и грибы", kcal: 13, protein: 0.9, fat: 0.1, carbs: 2.1, gi: 15, units: { "шт": 40 },
    fiber: 1.6, fiberSource: "https://fdc.nal.usda.gov/food-details/169988/nutrients", fiberNote: "USDA SR Legacy: Celery, raw." },
  { name: "Кукуруза (варёная)", category: "Овощи и грибы", kcal: 96, protein: 3.4, fat: 1.5, carbs: 19, gi: 55, units: { "шт": 150 },
    fiber: 2.4, fiberSource: "https://fdc.nal.usda.gov/food-details/169999/nutrients", fiberNote: "USDA SR Legacy: Corn, sweet, yellow, cooked, boiled, drained, without salt." },
  { name: "Кукуруза консервированная", category: "Овощи и грибы", kcal: 58, protein: 2.2, fat: 0.4, carbs: 11.2, gi: 55, units: { "ст.л.": 20, "банка": 340 },
    fiber: 2.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169214/nutrients", fiberNote: "USDA SR Legacy: кукуруза консервированная, цельные зёрна, без жидкости (drained solids)." },
  { name: "Шампиньоны", category: "Овощи и грибы", kcal: 27, protein: 4.3, fat: 1, carbs: 0.1, gi: 15, units: { "шт": 20 },
    fiber: 1.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169251/nutrients", fiberNote: "USDA SR Legacy: Mushrooms, white, raw." },
  { name: "Укроп", category: "Овощи и грибы", kcal: 38, protein: 2.5, fat: 0.5, carbs: 6.3, gi: 15, units: { "пучок": 30 },
    fiber: 2.1, fiberSource: "https://fdc.nal.usda.gov/food-details/172233/nutrients", fiberNote: "USDA SR Legacy: Dill weed, fresh." },
  { name: "Петрушка", category: "Овощи и грибы", kcal: 47, protein: 3.7, fat: 0.4, carbs: 7.6, gi: 15, units: { "пучок": 30 },
    fiber: 3.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170416/nutrients", fiberNote: "USDA SR Legacy: Parsley, fresh." },
  { name: "Базилик свежий", category: "Овощи и грибы", kcal: 23, protein: 3.2, fat: 0.6, carbs: 2.7, gi: 15, units: { "пучок": 20 },
    fiber: 1.6, fiberSource: "https://fdc.nal.usda.gov/food-details/172232/nutrients", fiberNote: "USDA SR Legacy: Basil, fresh." },
  { name: "Лайм", category: "Овощи и грибы", kcal: 30, protein: 0.7, fat: 0.2, carbs: 10.5, gi: 20, units: { "шт": 70 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/168155/nutrients", fiberNote: "USDA SR Legacy: Limes, raw." },
  { name: "Перец чили (халапеньо)", category: "Овощи и грибы", kcal: 29, protein: 0.9, fat: 0.4, carbs: 6.5, gi: null, units: { "шт": 15 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/168576/nutrients", fiberNote: "USDA SR Legacy: Peppers, jalapeno, raw." },
  { name: "Кориандр свежий", category: "Овощи и грибы", kcal: 23, protein: 2.1, fat: 0.5, carbs: 3.7, gi: 15, units: { "пучок": 20 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/169997/nutrients", fiberNote: "USDA SR Legacy: Coriander (cilantro) leaves, raw." },
  { name: "Ревень", category: "Овощи и грибы", kcal: 21, protein: 0.9, fat: 0.2, carbs: 4.5, gi: null, units: {},
    fiber: 1.8, fiberSource: "https://fdc.nal.usda.gov/food-details/167758/nutrients", fiberNote: "USDA SR Legacy: Rhubarb, raw." },
  { name: "Шнитт-лук", category: "Овощи и грибы", kcal: 30, protein: 3.3, fat: 0.7, carbs: 4.4, gi: 15, units: { "ст.л.": 3 },
    fiber: 2.5, fiberSource: "https://fdc.nal.usda.gov/food-details/169994/nutrients", fiberNote: "USDA SR Legacy: Chives, raw." },

  // Фрукты и ягоды
  { name: "Яблоко", category: "Фрукты и ягоды", kcal: 47, protein: 0.4, fat: 0.4, carbs: 9.8, gi: 35, units: { "шт": 150 },
    fiber: 2.4, fiberSource: "https://fdc.nal.usda.gov/food-details/171688/nutrients", fiberNote: "Съедобная мякоть с кожицей; для очищенного яблока волокна могут отличаться." },
  { name: "Банан", category: "Фрукты и ягоды", kcal: 96, protein: 1.5, fat: 0.2, carbs: 21.8, gi: 60, units: { "шт": 120 },
    fiber: 2.6, fiberSource: "https://fdc.nal.usda.gov/food-details/173944/nutrients" },
  { name: "Апельсин", category: "Фрукты и ягоды", kcal: 43, protein: 0.9, fat: 0.2, carbs: 8.1, gi: 35, units: { "шт": 150 },
    fiber: 2.4, fiberSource: "https://fdc.nal.usda.gov/food-details/169097/nutrients" },
  { name: "Груша", category: "Фрукты и ягоды", kcal: 42, protein: 0.4, fat: 0.3, carbs: 10.3, gi: 33, units: { "шт": 130 },
    fiber: 3.1, fiberSource: "https://fdc.nal.usda.gov/food-details/169118/nutrients", fiberNote: "Сырая груша, неприготовленная съедобная часть; при очистке количество волокон может уменьшаться." },
  { name: "Виноград", category: "Фрукты и ягоды", kcal: 65, protein: 0.6, fat: 0.2, carbs: 16.8, gi: 45, units: {},
    fiber: 0.9, fiberSource: "https://fdc.nal.usda.gov/food-details/174683/nutrients", fiberNote: "Виноград европейского типа, красный или зелёный, сырой." },
  { name: "Клубника", category: "Фрукты и ягоды", kcal: 33, protein: 0.8, fat: 0.4, carbs: 7.5, gi: 32, units: {},
    fiber: 2.0, fiberSource: "https://fdc.nal.usda.gov/food-details/167762/nutrients" },
  { name: "Малина", category: "Фрукты и ягоды", kcal: 42, protein: 0.8, fat: 0.5, carbs: 8.3, gi: 30, units: {},
    fiber: 6.5, fiberSource: "https://fdc.nal.usda.gov/food-details/167755/nutrients" },
  { name: "Черника", category: "Фрукты и ягоды", kcal: 44, protein: 1.1, fat: 0.4, carbs: 7.6, gi: 25, units: {},
    fiber: 3.3, fiberSource: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4677278/", fiberNote: "Лесная черника Vaccinium myrtillus, свежая. Финская официальная база Fineli, данные опубликованы в Food & Nutrition Research, 2015." },
  { name: "Клюква", category: "Фрукты и ягоды", kcal: 46, protein: 0.4, fat: 0.1, carbs: 12.2, gi: null, units: {},
    fiber: 3.6, fiberSource: "https://fdc.nal.usda.gov/food-details/171722/nutrients" },
  { name: "Лимон", category: "Фрукты и ягоды", kcal: 16, protein: 0.9, fat: 0.1, carbs: 3, gi: 20, units: { "шт": 100 },
    fiber: 2.8, fiberSource: "https://fdc.nal.usda.gov/food-details/167746/nutrients", fiberNote: "Мякоть без кожуры." },
  { name: "Изюм", category: "Фрукты и ягоды", kcal: 264, protein: 2.3, fat: 0.5, carbs: 66, gi: 65, units: { "ст.л.": 10 },
    fiber: 4.5, fiberSource: "https://fdc.nal.usda.gov/food-details/168165/nutrients", fiberNote: "Тёмный изюм без косточек." },
  { name: "Курага", category: "Фрукты и ягоды", kcal: 232, protein: 5.2, fat: 0.3, carbs: 51, gi: 35, units: { "шт": 8 },
    fiber: 7.3, fiberSource: "https://fdc.nal.usda.gov/food-details/173941/nutrients", fiberNote: "Сушёные абрикосы без дополнительного приготовления." },
  { name: "Финики", category: "Фрукты и ягоды", kcal: 292, protein: 2.5, fat: 0.5, carbs: 69.2, gi: 55, units: { "шт": 8 },
    fiber: 7.5, fiberSource: "https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid", fiberNote: "CoFID 2021, 14-394: сушёные финики без добавленного глюкозного сиропа, съедобная часть (AOAC)." },
  { name: "Авокадо", category: "Фрукты и ягоды", kcal: 160, protein: 2, fat: 14.7, carbs: 1.8, gi: 10, units: { "шт": 150 },
    fiber: 6.7, fiberSource: "https://fdc.nal.usda.gov/food-details/171705/nutrients", fiberNote: "Среднее по товарным сортам, сырой." },
  { name: "Личи консервированные", category: "Фрукты и ягоды", kcal: 66, protein: 0.5, fat: 0.1, carbs: 16.5, gi: 50, units: { "банка": 560 },
    fiber: 0.9, fiberSource: "https://www.fattoriadeisapori.it/en/prodotti/lychees-allo-sciroppo-leggero-565-g/", fiberNote: "По маркировке Fattoria dei Sapori, личи в лёгком сиропе, на 100 г продукта." },
  { name: "Маракуйя", category: "Фрукты и ягоды", kcal: 97, protein: 2.2, fat: 0.7, carbs: 23.4, gi: 30, units: { "шт": 40, "мл": 0.8 },
    fiber: 10.4, fiberSource: "https://fdc.nal.usda.gov/food-details/169108/nutrients", fiberNote: "Мякоть и семена сырой маракуйи; не сок." },

  // Орехи и семена
  { name: "Грецкий орех", category: "Орехи и семена", kcal: 654, protein: 15.2, fat: 65.2, carbs: 13.7, gi: 15, units: {},
    fiber: 6.7, fiberSource: "https://fdc.nal.usda.gov/food-details/170187/nutrients" },
  { name: "Миндаль", category: "Орехи и семена", kcal: 579, protein: 21.2, fat: 49.9, carbs: 21.6, gi: 15, units: {},
    fiber: 12.5, fiberSource: "https://fdc.nal.usda.gov/food-details/170567/nutrients" },
  { name: "Арахис", category: "Орехи и семена", kcal: 567, protein: 26.3, fat: 49.2, carbs: 16.1, gi: 20, units: {},
    fiber: 8.5, fiberSource: "https://fdc.nal.usda.gov/food-details/172430/nutrients", fiberNote: "Сырой арахис разных видов." },
  { name: "Семена подсолнечника", category: "Орехи и семена", kcal: 584, protein: 20.7, fat: 52.9, carbs: 10.5, gi: 35, units: {},
    fiber: 8.6, fiberSource: "https://fdc.nal.usda.gov/food-details/170562/nutrients", fiberNote: "Очищенные сушёные ядра." },
  { name: "Кунжут", category: "Орехи и семена", kcal: 573, protein: 17.7, fat: 49.7, carbs: 23.4, gi: 35, units: { "ст.л.": 9 },
    fiber: 11.8, fiberSource: "https://fdc.nal.usda.gov/food-details/170150/nutrients", fiberNote: "Цельные сушёные семена." },

  // Сахар и сладости
  { name: "Сахар", category: "Сахар и сладости", kcal: 398, protein: 0, fat: 0, carbs: 99.8, gi: 70, units: { "ст.л.": 12, "ч.л.": 4, "стакан": 200 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169655/nutrients" },
  { name: "Мёд", category: "Сахар и сладости", kcal: 304, protein: 0.3, fat: 0, carbs: 78.4, gi: 60, units: { "ст.л.": 21, "ч.л.": 7 },
    fiber: 0.2, fiberSource: "https://fdc.nal.usda.gov/food-details/169640/nutrients" },
  { name: "Шоколад тёмный 70%", category: "Сахар и сладости", kcal: 546, protein: 7.8, fat: 37.1, carbs: 45.9, gi: 25, units: {},
    fiber: 10.9, fiberSource: "https://fdc.nal.usda.gov/food-details/170273/nutrients", fiberNote: "Шоколад с 70–85% какао, справочно." },
  { name: "Шоколад молочный", category: "Сахар и сладости", kcal: 535, protein: 6.9, fat: 29.7, carbs: 54.4, gi: 50, units: {},
    fiber: 3.4, fiberSource: "https://fdc.nal.usda.gov/food-details/167587/nutrients" },
  { name: "Варенье", category: "Сахар и сладости", kcal: 271, protein: 0.3, fat: 0.2, carbs: 68.2, gi: 65, units: { "ст.л.": 20 },
    fiber: 1.1, fiberSource: "https://fdc.nal.usda.gov/food-details/169641/nutrients", fiberNote: "Среднее для джемов и варенья обычной сладости, зависит от фруктов." },
  { name: "Ванильный сахар", category: "Сахар и сладости", kcal: 379, protein: 0.1, fat: 0, carbs: 99.5, gi: 65, units: { "пакетик": 10 },
    fiber: 0, fiberSource: "https://www.aromica.de/sites/default/files/assets/product-sheet/160_DE_VanillinZucker_Data_sc.pdf", fiberNote: "По спецификации производителя Aromica, сахар с ванилином." },
  { name: "Ванильный экстракт", category: "Сахар и сладости", kcal: 288, protein: 0.1, fat: 0.1, carbs: 12.7, gi: null, units: { "ч.л.": 4, "ст.л.": 13 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173471/nutrients" },
  { name: "Шоколад белый", category: "Сахар и сладости", kcal: 539, protein: 5.9, fat: 32.1, carbs: 59.2, gi: 44, units: {},
    fiber: 0.2, fiberSource: "https://fdc.nal.usda.gov/food-details/167571/nutrients" },
  { name: "Кокосовая стружка", category: "Сахар и сладости", kcal: 660, protein: 6.9, fat: 65, carbs: 6.4, gi: 15, units: {},
    fiber: 16.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170170/nutrients", fiberNote: "Сушёная несладкая мякоть кокоса." },
  { name: "Лимонный курд", category: "Сахар и сладости", kcal: 283, protein: 0.6, fat: 7, carbs: 54, gi: 50, units: { "ст.л.": 20 },
    fiber: 0.3, fiberSource: "https://jkellettfoods.co.uk/product/everyday-favourites-lemon-curd-general/", fiberNote: "Спецификация Everyday Favourites (Bidfood), покупной лимонный курд; состав зависит от рецептуры." },
  { name: "Конфеты с арахисовой пастой", category: "Сахар и сладости", kcal: 545, protein: 11, fat: 33, carbs: 52, gi: 45, units: { "шт": 17 },
    fiber: 3.6, fiberSource: "https://fdc.nal.usda.gov/food-details/168763/nutrients", fiberNote: "Справочно по Reese’s Peanut Butter Cups, бренд и состав могут отличаться." },

  // Масла, соусы и специи
  { name: "Растительное масло", category: "Масла, соусы и специи", kcal: 899, protein: 0, fat: 99.9, carbs: 0, gi: null, units: { "мл": 0.92, "ст.л.": 14, "ч.л.": 4.5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171025/nutrients", fiberNote: "Подсолнечное растительное масло." },
  { name: "Оливковое масло", category: "Масла, соусы и специи", kcal: 898, protein: 0, fat: 99.8, carbs: 0, gi: null, units: { "мл": 0.92, "ст.л.": 14, "ч.л.": 4.5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171413/nutrients" },
  // Для чесночного настоя используется справочное значение оливкового масла.
  { name: "Чесночное оливковое масло", category: "Масла, соусы и специи", kcal: 898, protein: 0, fat: 99.8, carbs: 0, gi: null, units: { "мл": 0.92, "ст.л.": 14, "ч.л.": 4.5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171413/nutrients", fiberNote: "Значение для процеженного масляного настоя без чесночных частиц, по оливковому маслу." },
  { name: "Майонез", category: "Масла, соусы и специи", kcal: 627, protein: 2.4, fat: 67, carbs: 3.9, gi: 60, units: { "ст.л.": 15 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171009/nutrients" },
  { name: "Томатная паста", category: "Масла, соусы и специи", kcal: 82, protein: 4.3, fat: 0.5, carbs: 19, gi: 35, units: { "ст.л.": 16, "ч.л.": 5 },
    fiber: 4.1, fiberSource: "https://fdc.nal.usda.gov/food-details/170459/nutrients" },
  { name: "Соевый соус", category: "Масла, соусы и специи", kcal: 53, protein: 8.1, fat: 0.6, carbs: 4.1, gi: 20, units: { "мл": 1.1, "ст.л.": 16, "ч.л.": 5 },
    fiber: 0.8, fiberSource: "https://fdc.nal.usda.gov/food-details/174277/nutrients", fiberNote: "Соевый соус shoyu из сои и пшеницы." },
  // USDA SR28 06971 — Worcestershire sauce, 17 г в столовой ложке.
  { name: "Вустерский соус", category: "Масла, соусы и специи", kcal: 78, protein: 0, fat: 0, carbs: 19.46, gi: null, units: { "ст.л.": 17, "ч.л.": 5.67 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171610/nutrients" },
  // USDA SR28 06183 — готовый куриный бульон с пониженным содержанием соли.
  { name: "Куриный бульон", category: "Масла, соусы и специи", kcal: 7, protein: 1.36, fat: 0, carbs: 0.38, gi: null, units: { "мл": 1, "стакан": 240 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172888/nutrients", fiberNote: "Готовый бульон с пониженным натрием." },
  { name: "Горчица", category: "Масла, соусы и специи", kcal: 143, protein: 9.9, fat: 12.7, carbs: 5.3, gi: 35, units: { "ч.л.": 5, "ст.л.": 15 },
    fiber: 4.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172234/nutrients", fiberNote: "Готовая жёлтая горчица, доля горчичных зёрен зависит от рецептуры." },
  { name: "Уксус 9%", category: "Масла, соусы и специи", kcal: 11, protein: 0, fat: 0, carbs: 3, gi: null, units: { "мл": 1, "ст.л.": 15, "ч.л.": 5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/172237/nutrients", fiberNote: "Дистиллированный уксус; концентрация кислоты не определяет волокна." },
  { name: "Соль", category: "Масла, соусы и специи", kcal: 0, protein: 0, fat: 0, carbs: 0, gi: null, units: { "ч.л.": 6, "ст.л.": 18, "щепотка": 0.5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173468/nutrients" },
  { name: "Перец чёрный молотый", category: "Масла, соусы и специи", kcal: 251, protein: 10.4, fat: 3.3, carbs: 38.7, gi: null, units: { "ч.л.": 2, "щепотка": 0.3 },
    fiber: 25.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170931/nutrients" },
  { name: "Паприка молотая", category: "Масла, соусы и специи", kcal: 282, protein: 14.1, fat: 13, carbs: 34, gi: null, units: { "ч.л.": 2, "ст.л.": 6, "щепотка": 0.3 },
    fiber: 34.9, fiberSource: "https://fdc.nal.usda.gov/food-details/171329/nutrients" },
  { name: "Зира (кумин)", category: "Масла, соусы и специи", kcal: 375, protein: 17.8, fat: 22.3, carbs: 44.2, gi: null, units: { "ч.л.": 2, "щепотка": 0.3 },
    fiber: 10.5, fiberSource: "https://fdc.nal.usda.gov/food-details/170923/nutrients" },
  { name: "Корица молотая", category: "Масла, соусы и специи", kcal: 247, protein: 4, fat: 1.2, carbs: 27.5, gi: null, units: { "ч.л.": 3, "щепотка": 0.3 },
    fiber: 53.1, fiberSource: "https://fdc.nal.usda.gov/food-details/171320/nutrients" },
  { name: "Лавровый лист", category: "Масла, соусы и специи", kcal: 313, protein: 7.6, fat: 8.4, carbs: 48.7, gi: null, units: { "шт": 0.2 },
    fiber: 26.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170917/nutrients", fiberNote: "Сухой лист; если удаляется после приготовления, не употребляется." },
  { name: "Сода пищевая", category: "Масла, соусы и специи", kcal: 0, protein: 0, fat: 0, carbs: 0, gi: null, units: { "ч.л.": 5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/175040/nutrients" },
  // USDA FoodData Central 171326 — Spices, nutmeg, ground.
  { name: "Мускатный орех", category: "Масла, соусы и специи", kcal: 525, protein: 5.84, fat: 36.31, carbs: 49.29, gi: null, units: {},
    fiber: 20.8, fiberSource: "https://fdc.nal.usda.gov/food-details/171326/nutrients" },
  { name: "Разрыхлитель", category: "Масла, соусы и специи", kcal: 79, protein: 0, fat: 0, carbs: 40, gi: null, units: { "ч.л.": 4 },
    fiber: 0.2, fiberSource: "https://fdc.nal.usda.gov/food-details/172804/nutrients", fiberNote: "Двойного действия на фосфатах, состав разных разрыхлителей отличается." },
  { name: "Дрожжи сухие", category: "Масла, соусы и специи", kcal: 325, protein: 41, fat: 7.6, carbs: 28, gi: null, units: { "ч.л.": 3, "ст.л.": 9, "пакетик": 11 },
    fiber: 26.9, fiberSource: "https://fdc.nal.usda.gov/food-details/175043/nutrients", fiberNote: "Активные пекарские сухие дрожжи." },
  { name: "Кокосовое масло", category: "Масла, соусы и специи", kcal: 862, protein: 0, fat: 100, carbs: 0, gi: null, units: { "мл": 0.92, "ст.л.": 14, "ч.л.": 4.5 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171412/nutrients" },
  { name: "Кокосовое молоко консервированное", category: "Масла, соусы и специи", kcal: 230, protein: 2.3, fat: 24, carbs: 3.3, gi: null, units: { "мл": 1, "банка": 400 },
    fiber: 1.4, fiberSource: "https://heritagelanka.com/wp-content/uploads/2024/05/9-cream.pdf", fiberNote: "Спецификация Heritage Lanka, кокосовое молоко 22% жирности, близкий аналог продукта 24%; зависит от марки." },
  { name: "Кленовый сироп", category: "Масла, соусы и специи", kcal: 260, protein: 0, fat: 0.2, carbs: 67, gi: 54, units: { "ст.л.": 20 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169661/nutrients" },
  { name: "Соус песто", category: "Масла, соусы и специи", kcal: 303, protein: 3.5, fat: 31, carbs: 4, gi: null, units: { "ст.л.": 15 },
    fiber: 1.8, fiberSource: "https://fdc.nal.usda.gov/food-details/171579/nutrients", fiberNote: "Готовый охлаждённый песто, состав зависит от рецептуры." },
  { name: "Соус хрен", category: "Масла, соусы и специи", kcal: 105, protein: 1, fat: 9, carbs: 5, gi: null, units: { "ст.л.": 15, "ч.л.": 5 },
    fiber: 1.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171833/nutrients", fiberNote: "Готовый соус на основе хрена; не чистый корень." },
  { name: "Перец белый молотый", category: "Масла, соусы и специи", kcal: 296, protein: 10.4, fat: 2.1, carbs: 68.6, gi: null, units: { "ч.л.": 2, "ст.л.": 6, "щепотка": 0.3 },
    fiber: 26.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170933/nutrients" },
  { name: "Тимьян сушёный", category: "Масла, соусы и специи", kcal: 276, protein: 9.1, fat: 7.4, carbs: 45, gi: null, units: { "ч.л.": 1, "щепотка": 0.3 },
    fiber: 37.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170938/nutrients" },
  // USDA SR28 02036 и 02038 — сушёный розмарин и молотый шалфей.
  { name: "Розмарин сушёный", category: "Масла, соусы и специи", kcal: 331, protein: 4.88, fat: 15.22, carbs: 64.06, gi: null, units: { "ч.л.": 1.2 },
    fiber: 42.6, fiberSource: "https://fdc.nal.usda.gov/food-details/171333/nutrients" },
  { name: "Шалфей сушёный", category: "Масла, соусы и специи", kcal: 315, protein: 10.63, fat: 12.75, carbs: 60.73, gi: null, units: { "ч.л.": 0.7 },
    fiber: 40.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170935/nutrients" },
  { name: "Чеснок молотый (порошок)", category: "Масла, соусы и специи", kcal: 331, protein: 16.6, fat: 0.7, carbs: 72.3, gi: null, units: { "ч.л.": 3, "ст.л.": 9 },
    fiber: 9.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171325/nutrients" },
  { name: "Лук молотый (порошок)", category: "Масла, соусы и специи", kcal: 341, protein: 10.1, fat: 1, carbs: 79, gi: null, units: { "ч.л.": 2.5, "ст.л.": 7 },
    fiber: 15.2, fiberSource: "https://fdc.nal.usda.gov/food-details/171327/nutrients" },
  { name: "Кайенский перец", category: "Масла, соусы и специи", kcal: 318, protein: 12, fat: 17, carbs: 57, gi: null, units: { "ч.л.": 1.8, "щепотка": 0.3 },
    fiber: 27.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170932/nutrients" },
  { name: "Смесь сушёных трав", category: "Масла, соусы и специи", kcal: 337, protein: 13, fat: 7, carbs: 59.2, gi: null, units: { "ч.л.": 0.7, "ст.л.": 2 },
    fiber: 38.3, fiberSource: "https://tropicalsunfoods.com/products/dried-mixed-herbs", fiberNote: "Справочно по маркировке Tropical Sun Dried Mixed Herbs — тимьян, майоран, базилик, шалфей, петрушка. Масса ложки ориентировочная; состав конкретной смеси может отличаться." },

  // Напитки
  { name: "Вода", category: "Напитки", kcal: 0, protein: 0, fat: 0, carbs: 0, gi: null, units: { "мл": 1, "стакан": 250, "л": 1000 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/174158/nutrients" },
  // По этикетке Blue Diamond Almond Breeze Unsweetened Original (охлаждённый), 1 мл ≈ 1 г.
  { name: "Миндальный напиток без сахара", category: "Напитки", kcal: 10.4, protein: 0.42, fat: 0.83, carbs: 0.42, gi: null, units: { "мл": 1, "стакан": 240 },
    fiber: 0.2, fiberSource: "https://fdc.nal.usda.gov/food-details/174832/nutrients\nhttps://www.bluediamond.com/brand/almond-breeze/ab-almondmilk/refrigerated-almondmilk/unsweetened-original/", fiberNote: "Аналог USDA — несладкий миндальный напиток длительного хранения, 0,2 г/100 г; у охлаждённого Blue Diamond указано менее 1 г/240 мл, точная величина зависит от марки." },
  { name: "Сок апельсиновый", category: "Напитки", kcal: 45, protein: 0.7, fat: 0.2, carbs: 10.4, gi: 50, units: { "мл": 1, "стакан": 250 },
    fiber: 0.2, fiberSource: "https://fdc.nal.usda.gov/food-details/169098/nutrients", fiberNote: "Свежий апельсиновый сок, содержание зависит от мякоти." },
  { name: "Кофе чёрный без сахара", category: "Напитки", kcal: 2, protein: 0.1, fat: 0, carbs: 0.3, gi: null, units: { "мл": 1, "стакан": 250 },
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171890/nutrients", fiberNote: "Заваренный на воде чёрный кофе, без кофейной гущи." },
  { name: "Какао-порошок", category: "Напитки", kcal: 289, protein: 24.3, fat: 15, carbs: 35, gi: 25, units: { "ст.л.": 6, "ч.л.": 2 },
    fiber: 37.0, fiberSource: "https://fdc.nal.usda.gov/food-details/169593/nutrients", fiberNote: "Несладкий какао-порошок без алкализации." },

  // Детская подборка: справочные КБЖУ на 100 г (углеводы USDA включают волокна).
  // USDA FoodData Central SR Legacy: https://fdc.nal.usda.gov/download-datasets/
  // USDA FDC 171317 — Spices, basil, dried.
  { name: "Базилик сушёный", category: "Масла, соусы и специи", kcal: 233.0, protein: 22.98, fat: 4.07, carbs: 47.75, gi: null, units: {"ч.л.": 0.7, "ст.л.": 2.1},
    fiber: 37.7, fiberSource: "https://fdc.nal.usda.gov/food-details/171317/nutrients" },
  // USDA FDC 168482 — Sweet potato, raw, unprepared (Includes foods for USDA's Food Distribution Program). Вес нетто; USDA Food Buying Guide — выход сырого очищенного батата 80%.
  { name: "Батат", category: "Овощи и грибы", kcal: 86.0, protein: 1.57, fat: 0.05, carbs: 20.12, gi: null, units: {}, waste: 20,
    fiber: 3.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168482/nutrients", fiberNote: "Сырой батат, съедобная часть." },
  // USDA FDC 170016 — Peas, green, frozen, unprepared (Includes foods for USDA's Food Distribution Program).
  { name: "Горошек зелёный замороженный", category: "Овощи и грибы", kcal: 77.0, protein: 5.22, fat: 0.4, carbs: 13.62, gi: null, units: {},
    fiber: 4.5, fiberSource: "https://fdc.nal.usda.gov/food-details/170016/nutrients" },
  // Этикетка Bornier по https://vkusvill.ru/goods/gorchitsa-bornier-dizhonskaya-370-g-82500/.
  { name: "Горчица дижонская", category: "Масла, соусы и специи", kcal: 149, protein: 7.2, fat: 11.5, carbs: 3.2, gi: null, units: {"ст.л.": 15, "ч.л.": 5},
    fiber: 2.1, fiberSource: "https://www.kuehne-foodpartners.com/en/assortment/mustard-and-horseradish/bornier-dijon-mustard", fiberNote: "Спецификация Bornier Dijon Mustard, на 100 г." },
  // USDA FDC 170926 — Spices, ginger, ground.
  { name: "Имбирь молотый", category: "Масла, соусы и специи", kcal: 335.0, protein: 8.98, fat: 4.24, carbs: 71.62, gi: null, units: {"ч.л.": 1.8, "ст.л.": 5.2},
    fiber: 14.1, fiberSource: "https://fdc.nal.usda.gov/food-details/170926/nutrients" },
  // USDA FDC 170902 — Yogurt, Greek, vanilla, nonfat.
  { name: "Йогурт греческий ванильный обезжиренный", category: "Молочные и яйца", kcal: 78.0, protein: 8.64, fat: 0.18, carbs: 10.37, gi: null, units: {},
    fiber: 0.5, fiberSource: "https://fdc.nal.usda.gov/food-details/170902/nutrients" },
  // USDA FDC 170886 — Yogurt, plain, low fat.
  { name: "Йогурт натуральный нежирный", category: "Молочные и яйца", kcal: 63.0, protein: 5.25, fat: 1.55, carbs: 7.04, gi: null, units: {"ст.л.": 15, "мл": 1},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170886/nutrients" },
  // USDA FDC 170922 — Spices, coriander seed.
  { name: "Кориандр молотый", category: "Масла, соусы и специи", kcal: 298.0, protein: 12.37, fat: 17.77, carbs: 54.99, gi: null, units: {"ч.л.": 1.8, "ст.л.": 5},
    fiber: 41.9, fiberSource: "https://fdc.nal.usda.gov/food-details/170922/nutrients", fiberNote: "Семена кориандра, помол не меняет содержание волокон." },
  // USDA FDC 167747 — Lemon juice, raw.
  { name: "Лимонный сок", category: "Фрукты и ягоды", kcal: 22.0, protein: 0.35, fat: 0.24, carbs: 6.9, gi: null, units: {"мл": 1.03, "ст.л.": 15, "ч.л.": 5},
    fiber: 0.3, fiberSource: "https://fdc.nal.usda.gov/food-details/167747/nutrients" },
  // USDA FDC 170002 — Onions, dehydrated flakes.
  { name: "Лук сушёный хлопьями", category: "Масла, соусы и специи", kcal: 349.0, protein: 8.95, fat: 0.46, carbs: 83.28, gi: null, units: {"ст.л.": 5},
    fiber: 9.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170002/nutrients" },
  // USDA FDC 169738 — Pasta, whole-wheat, dry (Includes foods for USDA's Food Distribution Program).
  { name: "Макароны цельнозерновые (сухие)", category: "Крупы и мучное", kcal: 352.0, protein: 13.87, fat: 2.93, carbs: 73.37, gi: null, units: {},
    fiber: 9.2, fiberSource: "https://fdc.nal.usda.gov/food-details/169738/nutrients" },
  // USDA FDC 171436 — Margarine, regular, 80% fat, composite, tub, with salt, with added vitamin D. Справочно для мягкого маргарина 80%, выбирать негидрогенизированный; конкретный продукт сверять с этикеткой.
  { name: "Маргарин мягкий", category: "Масла, соусы и специи", kcal: 713.0, protein: 0.22, fat: 80.17, carbs: 0.75, gi: null, units: {"ст.л.": 14, "ч.л.": 4.7},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171436/nutrients", fiberNote: "Справочный мягкий маргарин 80% жирности." },
  // USDA FDC 170872 — Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D.
  { name: "Молоко 1%", category: "Молочные и яйца", kcal: 42.0, protein: 3.37, fat: 0.97, carbs: 4.99, gi: null, units: {"мл": 1, "стакан": 250},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170872/nutrients" },
  // Этикетка https://prostokvashino.ru/product/moloko-pasterizovannoe-1-5-930-ml/.
  { name: "Молоко 1.5%", category: "Молочные и яйца", kcal: 44, protein: 3, fat: 1.5, carbs: 4.7, gi: null, units: {"мл": 1, "стакан": 250},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170872/nutrients\nhttps://prostokvashino.ru/product/moloko-pasterizovannoe-1-5-930-ml/", fiberNote: "Натуральное молоко 1% жирности как аналог: производитель молока 1,5% указывает состав без растительных добавок." },
  // USDA FDC 168893 — Wheat flour, whole-grain (Includes foods for USDA's Food Distribution Program).
  { name: "Мука пшеничная цельнозерновая", category: "Крупы и мучное", kcal: 340.0, protein: 13.21, fat: 2.5, carbs: 71.97, gi: null, units: {"ст.л.": 7.5, "ч.л.": 2.5, "стакан": 127},
    fiber: 10.7, fiberSource: "https://fdc.nal.usda.gov/food-details/168893/nutrients" },
  // USDA FDC 173801 — Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained, rinsed in tap water.
  { name: "Нут консервированный (без жидкости)", category: "Бобовые", kcal: 138.0, protein: 7.04, fat: 2.47, carbs: 22.87, gi: null, units: {},
    fiber: 6.3, fiberSource: "https://fdc.nal.usda.gov/food-details/173801/nutrients", fiberNote: "Промытый и отцеженный консервированный нут." },
  // USDA FDC 171583 — Soup, vegetable broth, ready to serve.
  { name: "Овощной бульон", category: "Масла, соусы и специи", kcal: 5.0, protein: 0.24, fat: 0.07, carbs: 0.93, gi: null, units: {"мл": 1, "стакан": 250},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171583/nutrients", fiberNote: "Готовый жидкий овощной бульон без овощных частиц." },
  // USDA FDC 168558 — Pickles, cucumber, dill or kosher dill. Приближение по маринованным огурцам, мелкий корнишон около 15 г.
  { name: "Огурцы маринованные корнишоны", category: "Овощи и грибы", kcal: 12.0, protein: 0.5, fat: 0.3, carbs: 2.41, gi: null, units: {"шт": 15},
    fiber: 1.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168558/nutrients", fiberNote: "Приближение по маринованным огурцам без рассола." },
  // USDA FDC 171328 — Spices, oregano, dried.
  { name: "Орегано сушёный", category: "Масла, соусы и специи", kcal: 265.0, protein: 9.0, fat: 4.28, carbs: 68.92, gi: null, units: {"ч.л.": 1},
    fiber: 42.5, fiberSource: "https://fdc.nal.usda.gov/food-details/171328/nutrients" },
  // Пищевая ценность Land-Leben Whole Wheat Breadcrumbs https://www.land-leben.com/en/product/whole-wheat-breadcrumbs/; масса ложки оценочная.
  { name: "Панировочные сухари цельнозерновые", category: "Крупы и мучное", kcal: 370, protein: 14, fat: 1.3, carbs: 73, gi: null, units: {"ст.л.": 7},
    fiber: 11, fiberSource: "https://shop.doitorganic.com/en-us/food-ingredients/flours-starches/bread-crumbs-whole-wheat-org-20kg-11080", fiberNote: "По спецификации DO IT Organic, сухари из цельнозернового пшеничного хлеба; данные производителя Land-Leben о волокнах не опубликованы." },
  // USDA FDC 171329 — Spices, paprika. Макросы обычной паприки как приближение для копчёной.
  { name: "Паприка копчёная", category: "Масла, соусы и специи", kcal: 282.0, protein: 14.14, fat: 12.89, carbs: 53.99, gi: null, units: {"ч.л.": 2.3},
    fiber: 34.9, fiberSource: "https://fdc.nal.usda.gov/food-details/171329/nutrients", fiberNote: "Приближение по обычной сушёной паприке." },
  // USDA FDC 170138 — Tomatoes, red, ripe, canned, packed in tomato juice, no salt added.
  { name: "Помидоры в собственном соку без соли", category: "Овощи и грибы", kcal: 16.0, protein: 0.79, fat: 0.25, carbs: 3.47, gi: null, units: {"мл": 1},
    fiber: 1.9, fiberSource: "https://fdc.nal.usda.gov/food-details/170138/nutrients" },
  // USDA FDC 170501 — Tomatoes, crushed, canned. Макронутриенты стандартных измельчённых томатов; содержание соли зависит от производителя.
  { name: "Помидоры измельчённые консервированные без соли", category: "Овощи и грибы", kcal: 32.0, protein: 1.64, fat: 0.28, carbs: 7.29, gi: null, units: {},
    fiber: 1.9, fiberSource: "https://fdc.nal.usda.gov/food-details/170501/nutrients", fiberNote: "Справочно по измельчённым консервированным томатам." },
  // USDA FDC 170457 — Tomatoes, red, ripe, raw, year round average. Справочные макросы свежих томатов (в записи также есть мера для черри).
  { name: "Помидоры черри", category: "Овощи и грибы", kcal: 18.0, protein: 0.88, fat: 0.2, carbs: 3.89, gi: null, units: {"шт": 17},
    fiber: 1.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170457/nutrients", fiberNote: "Аналог USDA для сырых красных томатов, запись содержит меру для черри." },
  // USDA FDC 171331 — Spices, poultry seasoning. Справочная смесь трав и пряностей; выбирать без остроты и избытка соли, фактическое КБЖУ по этикетке.
  { name: "Приправа для курицы", category: "Масла, соусы и специи", kcal: 307.0, protein: 9.59, fat: 7.53, carbs: 65.59, gi: null, units: {"ч.л.": 1.5},
    fiber: 11.3, fiberSource: "https://fdc.nal.usda.gov/food-details/171331/nutrients", fiberNote: "Справочная смесь трав и специй, состав зависит от рецептуры." },
  // USDA FDC 171695 — Applesauce, canned, unsweetened, without added ascorbic acid (Includes foods for USDA's Food Distribution Program).
  { name: "Пюре яблочное без сахара", category: "Фрукты и ягоды", kcal: 42.0, protein: 0.17, fat: 0.1, carbs: 11.27, gi: null, units: {"стакан": 206, "мл": 1.03, "ст.л.": 15.5},
    fiber: 1.1, fiberSource: "https://fdc.nal.usda.gov/food-details/171695/nutrients" },
  // USDA FDC 169704 — Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program).
  { name: "Рис бурый (варёный)", category: "Крупы и мучное", kcal: 123.0, protein: 2.74, fat: 0.97, carbs: 25.58, gi: null, units: {},
    fiber: 1.6, fiberSource: "https://fdc.nal.usda.gov/food-details/169704/nutrients" },
  // USDA FDC 168833 — Sugars, brown. Утрамбованные ложки по USDA.
  { name: "Сахар коричневый", category: "Сахар и сладости", kcal: 380.0, protein: 0.12, fat: 0.0, carbs: 98.09, gi: null, units: {"ст.л.": 13.8, "ч.л.": 4.6},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/168833/nutrients" },
  // USDA FDC 169414 — Seeds, flaxseed.
  { name: "Семена льна молотые", category: "Орехи и семена", kcal: 534.0, protein: 18.29, fat: 42.16, carbs: 28.88, gi: null, units: {"ст.л.": 7, "ч.л.": 2.5},
    fiber: 27.3, fiberSource: "https://fdc.nal.usda.gov/food-details/169414/nutrients", fiberNote: "Помол цельных семян, без отделения оболочки." },
  // Этикетка ООО ТОПИДАР https://vkusvill.ru/goods/sirop-topinambura-19392/; масса ложки оценочная.
  { name: "Сироп топинамбура", category: "Сахар и сладости", kcal: 278, protein: 0, fat: 0, carbs: 69.5, gi: null, units: {"ст.л.": 20},
    fiber: null, fiberSource: "https://vkusvill.ru/goods/sirop-topinambura-19392/", fiberNote: "Маркировка ООО ТОПИДАР не указывает количество пищевых волокон; содержание сахаров не позволяет вычислить волокна." },
  // USDA FDC 170858 — Cream, fluid, light whipping. Округлённая жирность 30%.
  { name: "Сливки 30%", category: "Молочные и яйца", kcal: 292.0, protein: 2.17, fat: 30.91, carbs: 2.96, gi: null, units: {"мл": 1, "ст.л.": 15},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170858/nutrients" },
  // USDA FDC 170425 — Peas and carrots, frozen, unprepared.
  { name: "Смесь зелёного горошка и моркови замороженная", category: "Овощи и грибы", kcal: 53.0, protein: 3.4, fat: 0.47, carbs: 11.15, gi: null, units: {},
    fiber: 3.4, fiberSource: "https://fdc.nal.usda.gov/food-details/170425/nutrients" },
  // Этикетка Philadelphia Garlic & Herbs https://www.sainsburys.co.uk/groceries/product/philadelphia-garlic-herbs-soft-cream-cheese-165g.
  { name: "Сыр творожный нежирный с чесноком и зеленью", category: "Молочные и яйца", kcal: 142, protein: 7.2, fat: 10, carbs: 5.3, gi: null, units: {},
    fiber: 0.4, fiberSource: "https://www.onestop.co.uk/product/philadelphia-garlic-herbs-soft-cream-cheese-165g/", fiberNote: "Пищевая ценность Philadelphia Garlic & Herbs 165 г по маркировке продавца; Sainsbury’s для этой марки указывает менее 0,5 г на 100 г." },
  // USDA FDC 173420 — Cheese, feta.
  { name: "Сыр фета", category: "Молочные и яйца", kcal: 265.0, protein: 14.21, fat: 21.49, carbs: 3.88, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/173420/nutrients" },
  // USDA FDC 170189 — Seeds, sesame butter, tahini, from roasted and toasted kernels (most common type).
  { name: "Тахини", category: "Орехи и семена", kcal: 595.0, protein: 17.0, fat: 53.76, carbs: 21.19, gi: null, units: {"ст.л.": 15},
    fiber: 9.3, fiberSource: "https://fdc.nal.usda.gov/food-details/170189/nutrients", fiberNote: "Паста из обжаренных семян кунжута." },
  // USDA FDC 170918 — Spices, caraway seed.
  { name: "Тмин молотый", category: "Масла, соусы и специи", kcal: 333.0, protein: 19.77, fat: 14.59, carbs: 49.9, gi: null, units: {"ч.л.": 2.1},
    fiber: 38.0, fiberSource: "https://fdc.nal.usda.gov/food-details/170918/nutrients", fiberNote: "Семена тмина; помол не отделяет волокна." },
  // USDA FDC 171790 — Beef, ground, 95% lean meat / 5% fat, raw. Сырой фарш, 95% мяса / 5% жира.
  { name: "Фарш говяжий особо нежирный", category: "Мясо, птица, рыба", kcal: 137.0, protein: 21.41, fat: 5.0, carbs: 0.0, gi: null, units: {},
    fiber: 0.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171790/nutrients" },
  // USDA FDC 175203 — Beans, white, mature seeds, cooked, boiled, without salt. Приближение по белой фасоли, отваренной без соли, для промытой консервированной фасоли.
  { name: "Фасоль белая консервированная (без жидкости)", category: "Бобовые", kcal: 139.0, protein: 9.73, fat: 0.35, carbs: 25.09, gi: null, units: {},
    fiber: 6.8, fiberSource: "https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid", fiberNote: "CoFID 2021, 13-665: белая фасоль, консервированная в воде без добавления соли, отцеженная после нагревания (AOAC)." },
  // USDA FDC 173735 — Beans, black, mature seeds, cooked, boiled, without salt. Приближение по чёрной фасоли, отваренной без соли, для промытой консервированной фасоли.
  { name: "Фасоль чёрная консервированная (без жидкости)", category: "Бобовые", kcal: 132.0, protein: 8.86, fat: 0.54, carbs: 23.71, gi: null, units: {},
    fiber: 7.6, fiberSource: "https://napolina.com/products/beans-and-pulses/black-beans/", fiberNote: "По маркировке Napolina, консервированная чёрная фасоль, отцеженная (100 г). Фактическое значение зависит от марки." },
  // USDA FDC 170932 — Spices, pepper, red or cayenne. Приближение по сушёному красному перцу.
  { name: "Хлопья острого красного перца", category: "Масла, соусы и специи", kcal: 318.0, protein: 12.01, fat: 17.27, carbs: 56.63, gi: null, units: {"ч.л.": 1.8},
    fiber: 27.2, fiberSource: "https://fdc.nal.usda.gov/food-details/170932/nutrients", fiberNote: "Сушёный красный острый перец." },
  // USDA FDC 167749 — Lemon peel, raw.
  { name: "Цедра лимона", category: "Фрукты и ягоды", kcal: 47.0, protein: 1.5, fat: 0.3, carbs: 16.0, gi: null, units: {"ст.л.": 6, "ч.л.": 2},
    fiber: 10.6, fiberSource: "https://fdc.nal.usda.gov/food-details/167749/nutrients" },
  // USDA FDC 172421 — Lentils, mature seeds, cooked, boiled, without salt. Приближение по чечевице, отваренной без соли, для промытой консервированной чечевицы.
  { name: "Чечевица консервированная (без жидкости)", category: "Бобовые", kcal: 116.0, protein: 9.02, fat: 0.38, carbs: 20.13, gi: null, units: {},
    fiber: 7.8, fiberSource: "https://napolina.com/products/beans-and-pulses/lentils/", fiberNote: "По маркировке Napolina, консервированная коричневая чечевица в воде, отцеженная. Фактическое значение зависит от марки." },
  // USDA FDC 172420 — Lentils, raw. Справочные значения сухой чечевицы, сортовые различия не учтены.
  { name: "Чечевица красная (сухая)", category: "Бобовые", kcal: 352.0, protein: 24.63, fat: 1.06, carbs: 63.35, gi: null, units: {},
    fiber: 10.8, fiberSource: "https://fdc.nal.usda.gov/food-details/174284/nutrients" },
  // USDA FDC 172420 — Lentils, raw. Справочные значения сухой чечевицы, сортовые различия не учтены.
  { name: "Чечевица коричневая (сухая)", category: "Бобовые", kcal: 352.0, protein: 24.63, fat: 1.06, carbs: 63.35, gi: null, units: {},
    fiber: 10.7, fiberSource: "https://fdc.nal.usda.gov/food-details/172420/nutrients", fiberNote: "Справочно по сухой чечевице без уточнения сорта." },
  // Среднее равных долей замороженных ягод без сахара — USDA FDC 171710, 168209, 173950; фактическое соотношение зависит от смеси.
  { name: "Ягодная смесь замороженная (черника, ежевика, малина)", category: "Фрукты и ягоды", kcal: 57.0, protein: 0.92, fat: 0.63, carbs: 13.46, gi: null, units: {},
    fiber: 4.0, fiberSource: "https://fdc.nal.usda.gov/food-details/171710/nutrients\nhttps://fdc.nal.usda.gov/food-details/168209/nutrients\nhttps://fdc.nal.usda.gov/food-details/173950/nutrients", fiberNote: "Среднее равных долей замороженных ягод без добавления сахара (ежевика, малина, голубика/черника); фактическая пропорция зависит от продукта." }
];

// Нормы отходов при холодной обработке, % от веса до очистки (брутто).
// Овощи — по Сборнику рецептур для предприятий общественного питания
// (картофель — норма сентября–октября, морковь и свёкла — до 1 января;
// зимой и весной отходы больше). Камбала — неразделанная, разделка кусками
// тушкой; при разделке на филе отходы у рыбы доходят до 50–60 %.
// Значения ориентировочные: в калькуляторе выхода их можно поправить под
// свой продукт, а в разделе «Продукты» — задать свои.
const WASTE_NORMS = {
  "Картофель": 25,
  "Морковь": 20,
  "Свёкла": 20,
  "Лук репчатый": 16,
  "Капуста белокочанная": 20,
  "Чеснок": 22,
  "Лук зелёный": 20,
  "Помидор": 15,
  "Огурец": 5,
  "Перец болгарский": 25,
  "Кабачок": 33,
  "Баклажан": 15,
  "Тыква": 30,
  "Укроп": 26,
  "Петрушка": 26,
  "Камбала": 35
};

BUILTIN_PRODUCTS.forEach(p => {
  if (WASTE_NORMS[p.name] !== undefined) p.waste = WASTE_NORMS[p.name];
});
