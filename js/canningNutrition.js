// Только оценка съедобной части. Не меняет рецепт, режим обработки или семейные данные.
// Выход и вес берутся в граммах, объём банки в массу не переводится.
const CanningNutrition = (() => {
  "use strict";
  const foods = CANNING_FOODS;
  const giUrl = "https://glycemicindex.com/gi-search/";
  const methodUrl = "https://glycemicindex.com/faqs/";
  // Шкала глюкозы = 100. Это измерения других продуктов, не домашних заготовок.
  // Название, серия и год позволяют найти строку в GI Search Сиднейского университета.
  const indexes = {
    cannellini: [31, "Консервированная фасоль каннеллини без отвара, Edgell’s", "SUGiRS, 2003"],
    tomatoBeans: [57, "Консервированная фасоль в томатном соусе после разогрева, Heinz", "SUGiRS, 2003"],
    pinto: [39, "Отварная фасоль пинто", "Wolever и др., 1987, 9 участников"],
    corn: [60, "Консервированная сладкая кукуруза без заливки", "Crapo и др., 1977 и 1980"],
    potato: [62, "Разогретый консервированный картофель, Avon", "Wolever и др., 1994, 9 участников"],
    sweet: [61, "Отварной оранжевый батат без кожицы", "SUGiRS, 2006"],
    pumpkin: [51, "Отварная мускатная тыква баттернат", "SUGiRS, 2006"],
    juice: [38, "Консервированный томатный сок без добавленного сахара, Berri", "SUGiRS, 2002"],
    cocktail: [43, "Овощной сок V8, Campbell’s", "SUGiRS, 2002, 9 участников"],
    beet: [64, "Варёная свёкла", "Jenkins и др., 1981, 5 участников"],
    carrot: [49, "Варёная морковь кубиками", "Fitz-Henry, 1982, 7 участников"],
    peas: [42, "Разогретый замороженный горошек, McCain", "SUGiRS, 2020"],
    brown: [71, "Коричневый сахар, HongMian", "Китай, 2020, 6 участников"],
    sugar: [65, "Сахароза, среднее значение", "Сиднейский университет, 2017", "https://glycemicindex.com/2017/06/whats-new-40/"]
  };
  const measure = (id, count) => Math.round(foods[id].measure * count * 1000) / 1000;
  // Жидкость, которую не едят, не включаем. Её можно взвесить отдельно.
  function part(id, label, amount = null, gi = null, optional = false) {
    return { id, label, amount, gi, optional };
  }
  function ref(label, id, basis, opts = {}) {
    const {amount = 100, gi, liquid, mass = "Вес продукта", ...rest} = opts;
    const parts = [part(id, mass, amount, gi)];
    if (liquid) parts.push(part(liquid[0], liquid[1], 0, liquid[2], true));
    return {label, basis, parts, ...rest};
  }
  function batch(parts, note, label = "По весам моей партии") {
    return {label, basis: "По составу партии", batch: true, parts, note};
  }
  const drained = {mass: "Вес без заливки"};
  const wet = {mass: "Вес с заливкой"};
  const sauce = {mass: "Вес соуса", amount: 50};
  const beefStock = [172883, "Бульон"];
  const tomatoJuice = [170545, "Томатный сок", "juice"];
  const whiteBeans = part(175203, "Отварная белая фасоль без отвара");
  const tomatoPulp = part(170050, "Помидоры после протирания");
  const garlic = () => part(169230, "Чеснок", measure(169230, 5));
  const celery = () => part(169988, "Сельдерей", measure(169988, 1));
  const onion = cups => part(170000, "Лук", measure(170000, cups));
  const salt = tsp => part(173468, "Соль", measure(173468, tsp));
  const oregano = tbsp => part(171328, "Орегано", measure(171328, 3 * tbsp));
  const blackPepper = tsp => part(170931, "Чёрный перец", measure(170931, tsp));
  const beef = part(174034, "Готовый фарш без слитого жира");
  const pastaParts = () => [garlic(), onion(1), celery(), salt(4.5), oregano(2),
    part(170416, "Петрушка", measure(170416, 4)), blackPepper(2),
    part(168833, "Коричневый сахар", measure(168833, 0.25), "brown")];
  const sauceNote = "Протёртые томаты оценены по варёным помидорам. Учитывается масса без кожицы и отходов. Сахар отмерен без уплотнения.";
  function patty(id, percent) {
    return ref("Фарш " + percent + "% жирности", id, "Готовая говядина из фарша, исходная жирность " + percent + "%", {
      mass: "Фрикадельки", liquid: tomatoJuice,
      note: "Взвесьте готовые фрикадельки отдельно от сока. Для сока взят образец без добавленного сахара."
    });
  }
  function mixture(label, id) {
    return {
      label, basis: "Сырая смесь по рецепту, 3 к 1", raw: true,
      // Взвешивается общая масса, исходное соотношение не редактируется.
      parts: [part(170457, "Съедобная часть сырых овощей", 100), part(id, label)],
      ratio: [0.75, 0.25],
      note: "Взвесьте овощи без отходов до нагревания. Для оценки взято исходное соотношение помидоров и второго овоща 3 к 1. После очистки доли могут отличаться."
    };
  }
  const profiles = {
    "can-beef-broth-chunks": [ref("Говядина", 171203, "Тушёная говяжья лопатка", {
      mass: "Готовое мясо", liquid: beefStock, note: "Мясо и съеденную часть бульона взвесьте отдельно."
    })],
    "can-beef-meatballs": [patty(174033, 15), patty(171793, 10), patty(171798, 20)],
    "can-chicken-hot": [
      ref("Курица и бульон отдельно", 171451, "Тушёная курица без кожи и костей", {
        mass: "Готовое мясо", liquid: [172884, "Куриный бульон"]
      }),
      ref("Вместе с бульоном", 171099, "Консервированная курица с бульоном", {...wet, note:"При неизвестной доле бульона используется соотношение из образца USDA."})
    ],
    "can-beef-stock": [ref("Бульон", 172883, "Домашний говяжий бульон", {
      mass: "Вес бульона", note: "Взвесьте процеженный бульон без костей. Жирность, добавки и степень уваривания могут отличаться от образца."
    })],
    "can-poultry-stock": [ref("Бульон", 172884, "Домашний куриный бульон", {
      mass: "Вес бульона", note: "Для индейки это только сравнение с куриным бульоном. Кости в вес не входят. Добавки и степень уваривания у образца могут отличаться."
    })],
    "can-chili-pinto": [
      ref("Готовое чили", 172097, "Консервированное чили с мясом и фасолью"),
      batch([part(175200, "Пинто без отвара", null, "pinto"), beef, onion(1.5),
        part(170501, "Дроблёные томаты", measure(170501, 8)), salt(3),
        blackPepper(1), part(171319, "Приправа чили", measure(171319, 3))],
        "Взвесьте фасоль и фарш после слива. В расчёте фарш исходной жирности 15%, приправа по нижней границе рецепта. Соль слитого отвара не учтена.")
    ],
    "can-spaghetti-meat": [
      ref("Готовый мясной соус", 2706470, "Соус для спагетти с говядиной из USDA FNDDS", sauce),
      batch([tomatoPulp, beef, ...pastaParts()], sauceNote + " Для готового фарша взят образец исходной жирности 15%.")
    ],
    "can-baked-beans-pork": [
      ref("Готовая фасоль", 173732, "Консервированная фасоль со свининой в сладком соусе"),
      batch([whiteBeans, part(168297, "Свинина в готовом виде"),
        part(168820, "Меласса", measure(168820, 3)), part(172237, "Уксус", measure(172237, 1)),
        salt(2), part(170929, "Горчичный порошок", measure(170929, 0.75))],
        "Указаны добавки для одной порции соуса. Введите массу готовых бобов, свинины и фактически попавших в партию добавок. За основу взята белая фасоль. Растворённые вещества в отваре отдельно не учтены.")
    ],
    "can-salmon-plain": [
      ref("Горбуша с соком", 173690, "Консервированная горбуша вместе с соком", {mass:"Вес с соком"}),
      ref("Горбуша без сока", 173724, "Консервированная горбуша без кожи, костей и сока", drained),
      ref("Нерка без сока", 173693, "Консервированная нерка без сока", drained)
    ],
    "can-tuna-water": [
      ref("Светлый тунец", 171986, "Светлый тунец в воде без добавления соли", drained),
      ref("Белый тунец", 171988, "Белый тунец в воде без добавления соли", drained)
    ],
    "can-smoked-salmon": [ref("Нерка", 167645, "Консервированная копчёная нерка", {mass:"Вес рыбы"})],
    "can-king-crab": [ref("Мясо краба", 174202, "Варёное мясо камчатского краба", {
      mass:"Мясо без заливки", note:"Впитавшийся лимонный сок и заливка в оценку мяса не входят."
    }), batch([part(174202, "Варёное мясо краба", 340), part(167748, "Лимонный сок", measure(167748, 4))],
      "Только если едите всё содержимое. Указана закладка на одну банку из рецепта. В выход включите воду, для сока взят образец из концентрата. Растворы для промывания исключены.", "Краб вместе с заливкой")],
    "can-clams-juice": [ref("Моллюски", 171976, "Консервированные моллюски без раковин", {
      mass:"Мясо без сока", liquid:[171977, "Сок моллюсков"], note:"Для сока взята жидкость из консервов без дополнительного разбавления."
    })],
    "can-oysters-water": [ref("Устрицы", 171981, "Консервированные устрицы без раковин", {mass:"Вес устриц"})],
    "can-zucchini-tomatoes": [mixture("Кабачки в томатах", 169291), mixture("Бамия в томатах", 169260)],
    "can-spaghetti": [
      ref("Готовый соус", 171192, "Томатный соус маринара для спагетти", sauce),
      batch([tomatoPulp, ...pastaParts(), part(171025, "Масло", measure(171025, 0.25))],
        sauceNote + " Масло рассчитано по подсолнечному.")
    ],
    "can-asparagus": [
      ref("Без заливки", 169207, "Консервированная спаржа без заливки", drained),
      ref("С заливкой", 169314, "Консервированная спаржа с заливкой без добавления соли", wet)
    ],
    "can-dry-beans": [
      ref("Консервированная", 175204, "Консервированная белая фасоль", {note:"Количество отвара в образце USDA не указано. Для фасоли без отвара есть отдельный расчёт."}),
      ref("Без отвара", 175203, "Отварная белая фасоль без отвара", {...drained, gi:"cannellini",
        note:"Для ГИ выбран один сорт белой фасоли, консервированная каннеллини."})
    ],
    "can-beans-tomato": [
      ref("Готовая фасоль", 175182, "Консервированная запечённая фасоль без мяса", {
        ...wet, gi:"tomatoBeans", note:"Сладость и количество соуса в образце могут отличаться."
      }),
      batch([whiteBeans, part(170545, "Томатный сок", measure(170545, 4), "juice"),
        part(169655, "Сахар", measure(169655, 3 / 16), "sugar"), salt(2), onion(1 / 16),
        part(171321, "Гвоздика", measure(171321, 0.25)), part(171315, "Душистый перец", measure(171315, 0.25)),
        part(170927, "Мускатный цвет", measure(170927, 0.25)), part(170932, "Кайенский перец", measure(170932, 0.25))],
        "Указаны добавки для одной порции заливки и белая фасоль без отвара. Учитывайте только ту часть заливки, которая вошла в партию.")
    ],
    "can-snap-beans": [
      ref("Зелёная без заливки", 168505, "Зелёная стручковая фасоль без заливки", drained),
      ref("Жёлтая без заливки", 169375, "Жёлтая стручковая фасоль без заливки", drained),
      ref("Зелёная с заливкой", 168502, "Зелёная стручковая фасоль с заливкой", wet),
      ref("Жёлтая с заливкой", 168504, "Жёлтая стручковая фасоль с заливкой", wet)
    ],
    "can-beets": [
      ref("Без заливки", 169966, "Консервированная свёкла без заливки", {...drained, compare:"beet"}),
      ref("С заливкой", 168507, "Консервированная свёкла с заливкой", wet)
    ],
    "can-carrots": [
      ref("Без заливки", 168518, "Консервированная морковь без заливки", {...drained, compare:"carrot"}),
      ref("С заливкой", 169340, "Консервированная морковь с заливкой", wet)
    ],
    "can-corn": [
      ref("Без заливки", 169214, "Консервированная сладкая кукуруза без заливки", {...drained, gi:"corn"}),
      ref("С заливкой", 169345, "Консервированная сладкая кукуруза с заливкой", wet)
    ],
    "can-vegetable-mix": [
      ref("Овощи без заливки", 170065, "Консервированная овощная смесь без заливки", {
        ...drained, note:"Набор овощей в образце USDA отличается. Для ассорти из шести овощей выберите расчёт по весам."
      }),
      batch([part(170393, "Морковь кружками", measure(170393, 6)),
        part(169998, "Зёрна кукурузы", measure(169998, 6)),
        part(169961, "Стручковая фасоль", measure(169961, 6)),
        part(168396, "Лущёная фасоль лима", measure(168396, 6)),
        part(170501, "Дроблёные томаты", measure(170501, 4)),
        part(169291, "Кабачки кубиками", measure(169291, 4))],
        "Масса овощей рассчитана по мерным чашкам из рецепта. Использованы свежие очищенные от несъедобных частей овощи и дроблёные томаты. В выход включите всю заливку.")
    ],
    "can-mushrooms": [ref("Грибы", 169254, "Консервированные грибы без заливки", drained)],
    "can-green-peas": [
      ref("Без заливки", 170104, "Консервированный зелёный горошек без заливки", {...drained, compare:"peas"}),
      ref("С заливкой", 170103, "Консервированный зелёный горошек с заливкой", wet)
    ],
    "can-sweet-peppers": [
      ref("Красный с заливкой", 168546, "Красный сладкий перец с заливкой", wet),
      ref("Зелёный с заливкой", 170429, "Зелёный сладкий перец с заливкой", wet),
      ref("Красный без заливки", 170110, "Отварной красный перец без отвара", drained),
      ref("Зелёный без заливки", 170428, "Отварной зелёный перец без отвара", drained)
    ],
    "can-sweet-potatoes": [ref("Батат", 168484, "Отварной батат без кожицы", {
      ...drained, gi:"sweet", note:"ГИ измеряли у оранжевого батата. У другого сорта и после консервирования он может отличаться."
    })],
    "can-potatoes": [
      ref("Без заливки", 169084, "Консервированный картофель без заливки", {...drained, gi:"potato"}),
      ref("С заливкой", 170443, "Консервированный картофель с заливкой", wet)
    ],
    "can-pumpkin": [ref("Тыква", 168449, "Отварная тыква без отвара", {
      ...drained, gi:"pumpkin", note:"Для ГИ использовано измерение одного сорта варёной тыквы."
    })],
    "can-okra": [ref("Бамия", 169261, "Отварная бамия без отвара и соли", {mass:"Вес без отвара"})],
    "can-tomatoes-water": [ref("Помидоры", 170050, "Помидоры после варки без добавленной жидкости", drained)],
    "can-tomatoes-in-juice": [ref("В соке", 170138, "Консервированные помидоры с томатным соком", {mass:"Вес с соком"})],
    "can-tomatoes-raw": [ref("В собственном соку", 170138, "Консервированные помидоры в томатном соке", {
      mass:"Вес с соком", note:"У образца есть заливка, в этом рецепте сок выделяется из самих плодов."
    })],
    "can-crushed-tomatoes": [ref("Дроблёные томаты", 170501, "Консервированные дроблёные томаты", {amount:50})],
    "can-tomatillos": [ref("Томатильо", 168566, "Сырые томатильо без оболочки", {
      raw:true, mass:"Вес сырых плодов", note:"Для готовых томатильо сопоставимых данных нет."
    })],
    "can-tomato-juice": [ref("Томатный сок", 170545, "Консервированный томатный сок без добавления соли", {
      mass:"Вес сока", gi:"juice", note:"Взвесьте готовый сок после процеживания. Отделённая мякоть не учитывается."
    })],
    "can-tomato-vegetable-juice": [ref("Овощной сок", 170473, "Консервированный овощной сок с пониженным натрием", {
      mass:"Вес сока", gi:"cocktail", note:"Состав образца отличается от домашнего сока с перцем и луком. Взвесьте процеженный сок."
    })],
    "can-tomato-sauce": [ref("Соус", 169074, "Консервированный томатный соус без добавления соли", {
      ...sauce, note:"Показатели зависят от степени уваривания."
    })],
    "can-mexican-tomato-sauce": [
      ref("Готовая сальса", 174524, "Готовая томатная сальса", sauce),
      batch([part(170457, "Помидоры без отходов"), part(170106, "Мякоть чили"),
        onion(3), salt(3), oregano(1), part(172237, "Уксус", measure(172237, 8))],
        "Взвесьте съедобную часть помидоров и перца. Для чили использован свежий красный перец.")
    ]
  };

  const keys = ["kcal", "protein", "fat", "carbs", "fiber", "totalCarbs", "sugars", "saturated"];
  const maxGrams = 1_000_000;
  const maxServings = 10_000;
  function number(value, integer, allowZero = false) {
    const s = String(value ?? "").trim();
    if (!(integer ? /^\d+$/ : /^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/).test(s)) return null;
    const n = Number(s.replace(",", "."));
    return n <= (integer ? maxServings : maxGrams) && (n > 0 || allowZero) ? n : null;
  }

  function scale(source, factor) {
    return Object.fromEntries([...keys, "gl", "glKnown", "grams"].map(key =>
      [key, source[key] == null ? null : source[key] * factor]));
  }

  // Масса съеденного продукта относится к состоянию указанного образца.
  // Для смеси после взвешивания меняется знаменатель, а не количество нутриентов.
  function calculate(profile, input = {}) {
    const {parts, batch, raw, ratio} = profile;
    const errors = [], missing = [];
    function read(key, fallback, optional = false) {
      const value = Object.hasOwn(input, key) ? input[key] : fallback;
      if (value == null || String(value).trim() === "") {
        if (optional) return 0;
        missing.push(key);
        return null;
      }
      const result = number(value, key === "servings", optional);
      if (result === null) errors.push(key);
      return result;
    }
    const servings = read("servings", 1);
    const amounts = ratio ? [read("p0", parts[0].amount)] :
      parts.map((p, i) => read("p" + i, p.amount, p.optional));
    const hasYield = (batch || raw) && String(input.yieldGrams ?? "").trim() !== "";
    const output = hasYield ? read("yieldGrams", null) : null;
    if (missing.length || errors.length) return {missing, errors, total:null};
    const weights = ratio ? ratio.map(share => share * amounts[0]) : amounts;
    const rows = parts.map((p, i) => {
      const food = foods[p.id];
      const gi = p.gi ? indexes[p.gi][0] : null;
      const carbs = food.totalCarbs - food.fiber;
      const values = scale({...food, carbs, grams:100}, weights[i] / 100);
      return {id:p.id, gi, ...values, grams:weights[i]};
    });
    const sum = key => rows.reduce((amount, row) => amount + row[key], 0);
    const total = Object.fromEntries(keys.map(key =>
      [key, rows.some(row => row.grams > 0 && row[key] == null) ? null : sum(key)]));
    // Если считаем, что всё удержано, одна только масса нутриентов не может
    // превышать выход. Волокна уже включены в общие углеводы.
    const solids = total.protein + total.fat + total.totalCarbs;
    if (hasYield && output + 1e-8 < solids) {
      return {missing, errors:["yieldGrams"], reason:"yield", total:null};
    }
    const counted = rows.filter(row => row.gi != null && row.carbs > 0);
    const covered = counted.reduce((v, row) => v + row.carbs, 0);
    const weighted = counted.reduce((v, row) => v + row.gi * row.carbs, 0);
    const known = rows.every(row => row.carbs === 0 || row.gi != null);
    total.giCoverage = total.carbs > 0 ? covered / total.carbs : 0;
    total.gi = covered > 0 ? weighted / covered : null;
    total.glKnown = covered > 0 || total.carbs === 0 ? weighted / 100 : null;
    total.gl = known ? total.glKnown : null;
    total.grams = output ?? (batch ? null : sum("grams"));
    const per100g = total.grams == null ? null : scale(total, 100 / total.grams);
    const perServing = scale(total, 1 / servings);
    const inconsistent = rows.some(row => row.grams > 0 && row.sugars != null && row.sugars > row.carbs + 1e-10);
    return {total, rows, per100g, perServing, servings, raw:!!raw && !hasYield,
      hasYield:!!hasYield, inconsistent, missing, errors};
  }

  return {profiles, foods, indexes, giUrl, methodUrl, calculate, keys};
})();
