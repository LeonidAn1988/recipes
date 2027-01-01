// Генерируется командой node tools/build_recipe_photo_reader.cjs. Здесь вручную не редактировать.
(() => {
"use strict";
// Одинаковые правила для строки рецепта и ручной правки количества.
// Нормализуем только числовые символы, сохраняя написание названия продукта.
function recipeFractions(value) {
  return String(value ?? "").replace(/[¼½¾⅐-⅟]/g, c => " " + c.normalize("NFKC"))
    .replace(/[⁰¹²³⁴-⁹₀-₉]/g, c => c.normalize("NFKC"))
    .replace(/[⁄∕]/g, "/").replace(/(\d)\s*\//g, "$1/").replace(/\/\s*/g, "/")
    .trim().replace(/\s+/g, " ");
}

function normalizeRecipeAmount(value) {
  const raw = recipeFractions(value);
  const fraction = raw.match(/^(?:(\d+) )?(\d+)\/(\d+)$/);
  if (fraction) {
    const whole = Number(fraction[1] || 0), top = Number(fraction[2]), bottom = Number(fraction[3]);
    const numerator = whole * bottom + top;
    if (!bottom || !top || whole && top >= bottom ||
        ![numerator, bottom].every(Number.isSafeInteger)) return "";
    // У трети нет точной десятичной записи. Оставляем дробь до распределения.
    if (numerator * 1000 % bottom) return numerator + "/" + bottom;
    return String(numerator / bottom).replace(".", ",");
  }
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(raw)) return "";
  const n = Number(raw.replace(",", "."));
  return n > 0 && Number.isFinite(n) ? String(n).replace(".", ",") : "";
}

// Локальный разбор черновика. Отсутствие количества, шага или привязки
// обозначаем пустым полем, чтобы человек мог уточнить его при проверке.
function parseRecipeText(text) {
  const input = String(text ?? "");
  const tooLarge = () => new Error("Слишком много текста. Оставьте только один рецепт.");
  if (input.length > 16000) throw tooLarge();
  const result = { title: "", servings: "", ingredients: [], steps: [], parts: [] };
  const { ingredients, steps } = result;
  const lower = s => s.toLowerCase().replace(/ё/g, "е");
  const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
  const words = new Map();
  [
    "один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать",
    "десять двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто",
    "сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот"
  ].forEach((group, power) => group.split(" ").forEach((word, i) => words.set(word, (i + 1) * 10 ** power)));
  for (const [word, value] of Object.entries({
    одна: 1, одно: 1, одну: 1, две: 2, полтора: 1.5, полторы: 1.5, половина: 0.5, половину: 0.5
  })) words.set(word, value);

  function numbers(line) {
    const tokens = recipeFractions(line).replace(/(\d)\s+%/g, "$1%").split(" ");
    return tokens.map((token, i) => {
      let n = words.get(lower(token));
      if (!n) return token;
      // «Двести пятьдесят три». Не склеиваем соседние независимые числа.
      for (let j = i + 1; j <= i + 2 && j < tokens.length; j++) {
        const next = words.get(lower(tokens[j]));
        if (!next || next % 1 || !(n % 100 === 0 && next < 100 || n % 10 === 0 && next < 10)) break;
        n += next;
        tokens[j] = "";
      }
      return String(n);
    }).filter(Boolean).join(" ");
  }

  const quantity = /(?:\d+\s+)?\d+\/\d+|\d+(?:[.,]\d+)?|[.,]\d+/;
  function numeric(value) {
    const fraction = value.match(/^(?:(\d+) )?(\d+)\/(\d+)$/);
    if (fraction) return Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3]);
    return Number(value.replace(",", "."));
  }
  const amount = normalizeRecipeAmount;
  const packs = [
    ["пачка", /пач(?:к[аиу]|ек)?/], ["упаковка", /уп(?:ак(?:ов(?:к[аиу]|ок))?)?/]
  ];
  const measures = [
    ["кг", /кг|килограмм(?:а|ов)?/], ["г", /г|гр|грамм(?:а|ов)?/],
    ["мл", /мл|миллилитр(?:а|ов)?/], ["л", /л|литр(?:а|ов)?/],
    ...packs,
    ["шт", /шт|штук(?:а|и|у)?/], ["стакан", /стакан(?:а|ов)?/],
    ["ст. л.", /стл|столов(?:ая|ую|ые|ых) лож(?:ка|ку|ки|ек)/],
    ["ч. л.", /чл|чайн(?:ая|ую|ые|ых) лож(?:ка|ку|ки|ек)/],
    ["щепотка", /щепот(?:ка|ки|ку|ок)/], ["пакетик", /пакетик(?:а|ов)?/],
    ["зубчик", /зубчик(?:а|ов)?/], ["пучок", /пуч(?:ок|ка|ков)/]
  ];
  const measure = new RegExp("^(" + measures.map(([, re]) => re.source).join("|") + ")(?![а-яё])", "i");
  function unitAtStart(text) {
    const hit = text.match(measure);
    if (!hit) return { unit: "", rest: text };
    const unit = measures.find(([, re]) => new RegExp("^(?:" + re.source + ")$", "i").test(hit[1]))[0];
    return { unit, rest: text.slice(hit[1].length).trim() };
  }
  // Склонения из диктовки и печатных рецептов. Сопоставляем целые слова,
  // чтобы, например, «сыр» не считался упомянутым в слове «сырники».
  const forms = new Map();
  for (const group of [
    "мука муки муку муке мукой", "творог творога творогом творогу", "яйцо яйца яиц яйцами яйцом яйцу",
    "сахар сахара сахаром", "масло масла маслом масле", "соль соли солью", "вода воды воду воде водой",
    "молоко молока молоке молоком", "кефир кефира кефиром кефире", "сметана сметаны сметаной сметану",
    "рис риса рисом", "сыр сыра сыром", "лук лука луком", "картофель картофеля картофелем",
    "помидор помидора помидоры помидоров", "банан банана бананы бананов", "яблоко яблока яблок яблоки",
    "разрыхлитель разрыхлителя", "сода соды соду", "перец перца перцем", "мед меда медом",
    "маргарин маргарина маргарином маргарине"
  ]) {
    const list = group.split(" ");
    for (const form of list) forms.set(form, list[0]);
  }
  const canonical = s => lower(s).replace(/[а-я]+/g, w => forms.get(w) || w);
  const counted = /^(яйцо|банан|яблоко|помидор|лук|огурец|морковь|лимон|картофелина)$/;
  const clean = s => s.replace(/^[\s:—–-]+|[\s:—–.-]+$/g, "");
  const lead = /^(?:бер[её]м|возьмите|беру|нам нужны|нам понадобится|нам понадобятся|понадобятся|нужно)\s+/i;
  const action = /(?:^|\s)(?:добав|всып|насып|засып|вмеш|перемеш|смеш|размеш|разомн|размя|взби|взбе|замес|замеш|обвал|лепи|слеп|сформ|обжар|жар[иьят]|вар[иют]|отвар[ия]|свар|вскипят|закипят|довес|нагре|печ[её]м|выпек|запек|запеч|залить|налить|влить|реж|наре[жз]|очис|натер|натр|пода|остав|разогре|разби|раскат|туши|готови|выкла|вылож|остуд|вылей|помест|посып|промо|соедин|формир|подготов|перелож|постав|растоп|намаз|вымес|раздел|долить|убрать|охлад|остыв|перевер|потереть|разрез)[а-яё]*(?=\s|$|[,!.])/i;
  const range = /\d\s*(?:[–—-]|до|или)\s*\d/;
  const remainder = /(?:^|\s)(?:остаток|остальн[а-я]+|оставш[а-я]+)(?=\s|$|[,.])/;
  const packageUnit = unit => unit === "пачка" || unit === "упаковка";
  const packageColumn = new RegExp(",\\s*(?=(?:" + packs.map(([, re]) => re.source).join("|") +
    ")\\s*[—–:-]?\\s*\\d)", "gi");
  const ingredientName = name => upper(forms.get(lower(name)) || name);
  // Остаток дроби после ошибки OCR («"2», «%», «/4», «3/»).
  // Сохраняем продукт и меру, оставляем числовое поле для проверки.
  const damagedQuantity = /(?:^|[\s:—–-])(?:["“”„'’′″]\s*[\d/]+|[%?]\s*[\d/]*|\/[\d/]*|\d+\/(?:[\d/]*\/[\d/]*|(?!\d)))/;
  function product(raw, explicit) {
    const s = clean(numbers(raw.replace(lead, "")
      .replace(/(^|\s)пол[ -]*(?=пачки|упаковки)/i, "$1½ ")));
    if (!s) return null;
    if (/по вкусу$/i.test(s)) {
      const name = clean(s.replace(/по вкусу$/i, ""));
      return name ? { name: upper(name), amount: "", unit: "по вкусу" } : null;
    }
    // У процента жирности и у диапазона количества нет одного точного веса.
    const damaged = damagedQuantity.exec(s);
    const hit = damaged || new RegExp("(?:" + quantity.source + ")(?![\\d.,/]|\\s*%)").exec(s);
    if (!hit) {
      // «Пачка творога» и «творог — пачка». Без числа у множественной формы
      // количество неизвестно. В «пачка творога 400 г» приоритет у веса.
      const pack = s.match(/^(пачка|пачку|упаковка|упаковку)\s+(.+)$/i);
      const end = s.match(/^(.+?)\s+(пачка|упаковка)$/i);
      if (pack || end) {
        const name = clean(pack ? pack[2] : end[1]);
        const { unit } = unitAtStart(pack ? pack[1] : end[2]);
        if (/[а-яё]/i.test(name)) return { name: ingredientName(name), amount: "1", unit };
      }
      return explicit && /[а-яёa-z]/i.test(s) ? { name: upper(s), amount: "", unit: "" } : null;
    }
    let left = clean(s.slice(0, hit.index));
    let { unit, rest } = unitAtStart(s.slice(hit.index + hit[0].length).trim());
    let right = clean(rest);
    if (!unit && left) {
      // «Творог, пачек — 2» и «Творог (пачки) — 2».
      const suffix = left.match(/^(.+?)\s+\(?([а-яё]+)\)?$/i);
      if (suffix) {
        const m = unitAtStart(suffix[2]);
        if (packageUnit(m.unit) && !m.rest) {
          left = clean(suffix[1]);
          unit = m.unit;
        }
      }
    }
    if (packageUnit(unit)) {
      // Не теряем пометку о массе упаковки и не считаем её общим весом.
      const note = right.match(/(?:^|\s)(по\s+\d.+|\((?:по\s+)?\d.+\))$/i);
      if (note) {
        const base = left || clean(right.slice(0, note.index));
        if (base) {
          left = ingredientName(base) + " " + (note[1][0] === "(" ? note[1] : "(" + note[1] + ")");
          right = "";
        }
      }
    }
    if (left && right || !left && !right || range.test(s) ||
      /[.,/]\d+$/.test(left) || /(?:^|\s)-\d/.test(s)) return null;
    const name = (left || right).replace(/^(?:пачк[ауи]|упаковк[ауи])\s+/i, "");
    if (!/[а-яёa-z]/i.test(name)) return null;
    const key = canonical(name);
    const inferred = counted.test(key) ? "шт" : "";
    return { name: ingredientName(name), amount: damaged ? "" : amount(hit[0]), unit: unit || inferred };
  }
  const timer = new RegExp("(" + quantity.source + ")\\s*(час(?:а|ов)?|ч|минут[ыау]?|мин)(?![а-я])", "g");
  function minutes(step) {
    const s = lower(numbers(step)).replace(/полчаса/g, "30 минут");
    if (range.test(s) || damagedQuantity.test(s)) return "";
    const times = [...s.matchAll(timer)];
    if (!times.length && /(?:^|\s)час$/.test(s)) return "60";
    if (!times.length || times.length > 2) return "";
    if (times.length === 2 && (!times[0][2].startsWith("ч") || !times[1][2].startsWith("м") ||
      s.slice(times[0].index + times[0][0].length, times[1].index).trim())) return "";
    const n = times.reduce((sum, m) => sum + numeric(m[1]) * (m[2].startsWith("ч") ? 60 : 1), 0);
    return Number.isSafeInteger(n) && n > 0 ? String(n) : "";
  }
  function addStep(line) {
    for (const clause of line.split(/,\s*(?=остаток|оставш|остальн)/i)) {
      const text = upper(clause.trim()).replace(/(^|\s)(ч|ст)л(?=\s|$)/gi, "$1$2. л.");
      if (text) steps.push({ text, minutes: minutes(text) });
    }
  }

  // Диктовка клавиатуры не всегда ставит запятые. Отделяем только законченные
  // продукты с мерой от следующего числа и действия от перечня продуктов.
  function segmentSpoken(line) {
    if (!lead.test(line) || /[,.;](?!\d)/.test(line)) return line;
    const chunks = [], current = [];
    const list = numbers(line.replace(lead, "")).split(" ");
    for (let i = 0; i < list.length; i++) {
      const word = list[i];
      if (current.length && (/^\d/.test(word) || action.test(word))) {
        const joined = current[current.length - 1] === "и" && /^\d/.test(word);
        if (joined) current.pop();
        const candidate = product(current.join(" "), false);
        // «Пачку творога четыреста грамм» — вес ещё относится к этой пачке.
        // «Пачку творога и 200 г муки» — уже другой продукт.
        const next = list[i + 2];
        const weight = !joined && packageUnit(candidate?.unit) && /^\d/.test(word) &&
          ["г", "кг", "мл", "л"].includes(unitAtStart(list[i + 1] || "").unit) &&
          (!next || next === "и" || /^\d/.test(next) || action.test(next));
        if (candidate?.amount && candidate.unit && !weight) chunks.push(current.splice(0).join(" "));
      }
      if (action.test(word)) {
        const tail = [...current, ...list.slice(i)].join(" ")
          .replace(/\s+(?=остальн|остаток|жарим|обжариваем|выпекаем|пода[её]м)/gi, ". ");
        return "Берём " + chunks.join(", ") + ". " + tail;
      }
      current.push(word);
    }
    return "Берём " + [...chunks, current.join(" ")].join(", ");
  }

  let section = "";
  const source = input.replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/(ст|ч)\.? *л\./gi, "$1л")
    .replace(/(шт|гр|мин|пач|упак|уп)\.(?= [а-яё])/g, "$1")
    .replace(/([^\d]),(?=\d)/g, "$1, ")
    .replace(/\s+точка(?=\s|$)/gi, ".")
    .replace(/\s+запятая(?=\s|$)/gi, ",")
    .replace(/(порци(?:и|й|ю|я)) +(?=бер[её]м |беру |нам понадоб)/gi, "$1\n");
  for (let raw of source.split(/\n|;/)) {
    raw = raw.trim().replace(/^[•*–—-]\s+/, "");
    if (raw.length > 4000) throw new Error("Слишком длинная строка. Разделите продукты и шаги переносами строк.");
    if (!raw) continue;
    const prefix = raw.match(/^(?:шаг\s*)?\d+[.):]\s+/i);
    if (prefix) {
      raw = raw.slice(prefix[0].length);
      if (section !== "ingredients" || action.test(raw)) section = "steps";
    }
    if (/^(ингредиенты|продукты|состав)(?:\s*:|$)/i.test(raw)) {
      section = "ingredients";
      raw = raw.replace(/^[^:]+:?\s*/, "");
    } else if (/^(как (?:при)?готовить|приготовление|способ приготовления|шаги)(?:\s*:|$)/i.test(raw)) {
      section = "steps";
      raw = raw.replace(/^[^:]+:?\s*/, "");
    }
    for (const part of segmentSpoken(raw).split(/[.!?](?=\s|$)/)) {
      let s = part.trim();
      if (!s) continue;
      const count = numbers(s).match(/^(?:(.+?)\s+)?(?:на )?(\d+)\s*порци(?:и|й|ю|я)$/i)
        || numbers(s).match(/^(?:порции|порций|количество порций)\s*:?\s*(\d+)$/i);
      if (count) {
        result.servings = count[count.length - 1];
        if (count.length === 3 && count[1] && !/^на$/i.test(count[1])) result.title ||= clean(count[1]);
        continue;
      }
      if (/^(?:рецепт|название)\s*:/i.test(s)) {
        result.title = s.replace(/^[^:]+:\s*/, "");
        continue;
      }
      if (section === "steps" || action.test(s.split(",")[0]) && !lead.test(s)) {
        section = "steps";
        addStep(s);
        continue;
      }
      const listed = lead.test(s);
      s = s.replace(lead, "");
      const pieces = s.replace(packageColumn, " ")
        .split(/,(?!\d)\s*|\s+и\s+(?=\d|[¼½¾⅐-⅟]|одн|дв[ае]|три\s|пол)/i);
      for (const piece of pieces) {
        if (section === "steps" || action.test(piece)) {
          section = "steps";
          addStep(piece);
          continue;
        }
        const item = product(piece, listed || section === "ingredients" || pieces.length > 1);
        if (item) ingredients.push(item);
        else if (!result.title && !ingredients.length && !section && !listed) result.title = clean(piece);
        else if (piece && (listed || section === "ingredients" || ingredients.length)) {
          ingredients.push({ name: piece, amount: "", unit: "" });
        }
      }
    }
    if (steps.length > 100 || ingredients.length > 100) throw tooLarge();
  }

  // Упоминание продукта с единственным назначением позволяет подставить всё.
  // При повторных упоминаниях переносим только явно указанные количества.
  const keys = ingredients.map(p => canonical(p.name).replace(/\s+\d+(?:[.,]\d+)?%$/, ""));
  const body = steps.map(step => canonical(numbers(step.text)).replace(/[!?;:]/g, " "));
  const escaped = s => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  const names = keys.map(key => new RegExp("(?:^|\\s)(" + escaped(key) + ")(?=[,.\\s]|$)"));
  const mentions = body.map(s => names.filter(re => re.test(s)).length);
  const beginsWithQuantity = new RegExp("^(" + quantity.source + ")");
  const endsWithMeasure = new RegExp("(" + quantity.source + ")\\s*[^\\d]*$");
  result.parts = ingredients.map((p, i) => {
    const row = steps.map(() => "");
    if (!p.amount || !p.unit || keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i])) return row;
    const match = names[i];
    const named = body.map(s => match.test(s));
    const count = named.filter(Boolean).length;
    let rest = -1;
    body.forEach((s, k) => {
      if (range.test(s) || damagedQuantity.test(s)) return;
      const found = match.exec(s);
      // «60 грамм муки. 50 грамм добавляем в тесто, остальное ...»
      // Связь с последним продуктом возможна только у соседних фраз.
      const implicit = !found && !count && i === ingredients.length - 1 && k === 0 &&
        /^\d/.test(s) && remainder.test(body[k + 1] || "") && !mentions[k] && !mentions[k + 1];
      if (remainder.test(s) && (found && mentions[k] === 1 ||
          k > 0 && row[k - 1] && mentions[k - 1] <= 1 && !mentions[k])) {
        rest = rest === -1 ? k : -2;
        return;
      }
      if (!found && !implicit) return;
      // Поддерживаем и «добавить 50 г муки», и «муку 50 г добавить».
      const left = found && s.slice(0, found.index).trim();
      const right = found ? s.slice(found.index + found[0].length).trim() : s;
      const before = found && endsWithMeasure.exec(left);
      const q = before || beginsWithQuantity.exec(right);
      if (q) {
        const { unit, rest: tail } = unitAtStart((before ? left : right).slice(q.index + q[1].length).trim());
        if (unit === p.unit && (!before || !tail) || !unit && !tail && p.unit === "шт") {
          const v = amount(q[1]);
          if (v && numeric(v) <= numeric(p.amount)) row[k] = v;
          return;
        }
      }
      const untimed = s.replace(timer, "");
      if (count === 1 && found && !/\d|часть|немного|половин|остаток|оставш|остальн/.test(untimed)) row[k] = p.amount;
    });
    const difference = numeric(p.amount) - row.reduce((sum, value) => sum + numeric(value), 0);
    if (difference < -1e-9) return row.map(() => "");
    if (rest > 0 && row.slice(0, rest).some(Boolean) && difference > 0 &&
      Math.abs(difference * 1000 - Math.round(difference * 1000)) < 1e-9) {
      row[rest] = String(Math.round(difference * 1000) / 1000).replace(".", ",");
    }
    return row;
  });
  return result;
}

// Печатные знаки ¼, ½ и ¾ часто распадаются на цифры в русской модели OCR.
// В рабочем растре разворачиваем их в обычную дробь только при однозначном
// совпадении формы. Исходный снимок и числа, прочитанные из текста, не меняем.
function expandPrintedFractions(canvas, data) {
  const { width: w, height: h } = canvas;
  const ink = (x, y) => data[(y * w + x) * 4 + 1] < 145;
  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = 24;
  const pen = scratch.getContext("2d", { willReadFrequently: true });
  function mask(source, x, y, width, height) {
    pen.clearRect(0, 0, 24, 24);
    pen.drawImage(source, x, y, width, height, 0, 0, 24, 24);
    const rgba = pen.getImageData(0, 0, 24, 24).data;
    const values = new Uint8Array(24 * 24);
    for (let i = 0; i < values.length; i++) values[i] = 255 - rgba[i * 4 + 1];
    return values;
  }
  // Сопоставляем и с похожими знаками. Например, у ⅓ и ½ совпадают
  // числитель и косая черта, разницу даёт нижняя правая четверть.
  const glyphs = [], others = [];
  const ref = document.createElement("canvas");
  ref.width = ref.height = 96;
  const font = ref.getContext("2d", { willReadFrequently: true });
  for (const face of ["48px Arial", "32px Arial", "28px Arial", "48px Times New Roman", "48px sans-serif",
    "48px Georgia", "48px serif", "48px Roboto", "32px Roboto"]) {
    font.font = face;
    for (const char of "¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞%") {
      font.fillStyle = "white"; font.fillRect(0, 0, 96, 96);
      // Полупиксельный сдвиг учитывает сглаживание мелкой печати.
      font.fillStyle = "black"; font.fillText(char, face.startsWith("28px") ? 4.5 : 4, 65);
      const rgba = font.getImageData(0, 0, 96, 96).data;
      let l = 96, t = 96, r = 0, b = 0;
      for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
        if (rgba[(y * 96 + x) * 4 + 1] < 145) {
          l = Math.min(l, x); t = Math.min(t, y);
          r = Math.max(r, x); b = Math.max(b, y);
        }
      }
      if (r > l && b > t) {
        const group = "¼½¾".includes(char) ? glyphs : others;
        group.push({ char, shape: mask(ref, l, t, r - l + 1, b - t + 1) });
      }
    }
  }
  function match(shape) {
    const scores = {};
    function compare({ char, shape: target }) {
      let diff = 0, total = 0;
      for (let i = 0; i < shape.length; ++i) {
        const weight = i >= 288 && i % 24 >= 12 ? 2 : 1;
        diff += Math.abs(target[i] - shape[i]) * weight;
        total += (target[i] + shape[i]) * weight;
      }
      scores[char] = Math.min(scores[char] ?? 1, diff / total);
    }
    glyphs.forEach(compare);
    if (Math.min(...Object.values(scores)) > .25) return;
    others.forEach(compare);
    const [best, next] = Object.entries(scores).sort((a, b) => a[1] - b[1]);
    if (next && next[1] - best[1] > .034 && "¼½¾".includes(best[0])) return best[0];
  }
  // Работает на ровных строках с просветом между знаками. Наклонный
  // или слитный текст остаётся на усмотрение штатного OCR и человека.
  const rows = [];
  let extra = 0, candidates = 0;
  function hasInk(y) {
    for (let x = 0; x < w; x++) if (ink(x, y)) return true;
    return false;
  }
  for (let y = 0; y < h; ) {
    if (!hasInk(y)) { ++y; continue; }
    const start = y;
    while (y < h && hasInk(y)) ++y;
    if (y - start < 18 || y - start > 240) continue;
    const marks = [];
    let added = 0;
    for (let x = 0; x < w; ) {
      const left = x;
      let top = y, bottom = start;
      for (; x < w; ++x) {
        let hit = false;
        for (let j = start; j < y; ++j) if (ink(x, j)) {
          hit = true; top = Math.min(top, j); bottom = Math.max(bottom, j);
        }
        if (!hit) break;
      }
      const width = x - left, height = bottom - top + 1;
      ++x;
      if (height < 18 || width < height * .78 || width > height * 1.4) continue;
      if (++candidates > 1000) return canvas;
      const char = match(mask(canvas, left, top, width, height));
      if (!char) continue;
      const span = Math.ceil(2.65 * height);
      marks.push({ left, top, width, height, span, char });
      added += span - width;
    }
    if (marks.length) {
      rows.push({ start, end: y, marks });
      extra = Math.max(extra, added);
    }
  }
  // Отодвигаем остальные слова строки, оставляя пробел и перед дробью.
  // Без него в смешанном числе легко принять 1½ за 11/2.
  if (!extra || extra > w || (w + extra) * h > 6000000) return canvas;
  const out = document.createElement("canvas");
  out.width = w + extra; out.height = h;
  const dest = out.getContext("2d");
  dest.fillStyle = "white"; dest.fillRect(0, 0, w + extra, h);
  dest.drawImage(canvas, 0, 0);
  for (const { start, end, marks } of rows) {
    let source = 0, offset = 0;
    dest.fillStyle = "white"; dest.fillRect(0, start, w + extra, end - start);
    dest.fillStyle = "#111";
    const copyUntil = right => {
      if (right > source) dest.drawImage(canvas, source, start, right - source, end - start,
        source + offset, start, right - source, end - start);
    };
    for (const { left, top, width, height, span, char } of marks) {
      copyUntil(left);
      dest.font = Math.round(height / .73) + "px Arial";
      dest.fillText(char.normalize("NFKC").replace("⁄", "/"), left + offset + height * .46, top + height - 1);
      source = left + width;
      offset += span - width;
    }
    copyUntil(w);
  }
  return out;
}

// Читаем печатный рецепт локально. Снимок и распознанный текст не выходят в сеть.
async function readRecipePhoto(file, { signal, loadModel } = {}) {
  const fail = "Не удалось прочитать фото. Попробуйте снять страницу ровно, при хорошем свете, или введите текст.";
  const unsupported = "Этот браузер не смог распознать фото. Вставьте текст рецепта или запишите его по шагам.";
  const aborted = () => new DOMException("Распознавание отменено", "AbortError");
  if (!window.Worker || !window.WebAssembly) throw new Error(unsupported);
  if (!(file instanceof Blob) || !file.size || file.type && !/^image\/(?:jpe?g|png|webp|heic|heif|avif)$/i.test(file.type)) {
    throw new Error("Выберите фотографию страницы. Подойдут JPEG или PNG.");
  }
  if (file.size > 25 * 1024 * 1024) throw new Error("Фото больше 25 МБ. Сфотографируйте только рецепт или обрежьте снимок.");
  if (signal?.aborted) throw aborted();

  // Canvas даёт единый формат пикселей и учитывает ориентацию снимка в браузере.
  const img = new Image();
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  let pixels, w, h;
  try {
    img.src = url;
    await img.decode();
    if (signal?.aborted) throw aborted();
    const scale = Math.min(1, 2300 / Math.max(img.naturalWidth, img.naturalHeight),
      Math.sqrt(4000000 / (img.naturalWidth * img.naturalHeight)));
    w = canvas.width = Math.round(img.naturalWidth * scale);
    h = canvas.height = Math.round(img.naturalHeight * scale);
    if (w < 40 || h < 40) throw new Error();
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    let rgba = ctx.getImageData(0, 0, w, h).data;
    const raster = expandPrintedFractions(canvas, rgba);
    const zoom = Math.min(scale < 1 ? 1 : 1.5, 2300 / Math.max(raster.width, raster.height),
      Math.sqrt(4000000 / (raster.width * raster.height)));
    if (raster !== canvas || zoom !== 1) {
      const scaled = document.createElement("canvas");
      w = scaled.width = Math.round(raster.width * zoom);
      h = scaled.height = Math.round(raster.height * zoom);
      const post = scaled.getContext("2d");
      post.drawImage(raster, 0, 0, w, h);
      rgba = post.getImageData(0, 0, w, h).data;
      scaled.width = scaled.height = 0;
    }
    pixels = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < pixels.length; ++i, j += 4) {
      pixels[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
    }
  } catch (error) {
    if (signal?.aborted) throw aborted();
    throw new Error("Не удалось открыть фото. Попробуйте JPEG или PNG с более крупным текстом.");
  } finally {
    URL.revokeObjectURL(url);
    img.removeAttribute("src");
    canvas.width = canvas.height = 0;
  }

  // При первой загрузке приложения веса не нужны. Запрашиваем только после
  // успешного декодирования реального снимка. В автономном HTML они встроены.
  const {core:source, rus} = loadModel ? await loadModel(signal) : {
    core: document.getElementById("recipe-ocr-core")?.textContent,
    rus: document.getElementById("recipe-ocr-rus")?.textContent
  };
  if (signal?.aborted) throw aborted();
  if (!source || !rus) throw new Error(unsupported);

  // Отдельный Worker на один снимок. При отмене освобождаем и память WebAssembly.
  function recognize() {
    self.onmessage = async ({ data: { pixels, w, h, rus } }) => {
      try {
        function bytes(base64) {
          const binary = atob(base64), result = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; ++i) result[i] = binary.charCodeAt(i);
          return result;
        }
        const core = await TesseractCore({ wasmBinary: bytes(recipeWasm) });
        const lang = bytes(rus);
        core.FS.writeFile("/rus.traineddata", lang);
        const api = new core.TessBaseAPI();
        if (api.Init("/", "rus", 1) !== 0) throw new Error();
        api.SetPageSegMode(6); // Один блок печатного текста.
        const ptr = core._malloc(pixels.length);
        if (!ptr) throw new Error();
        core.HEAPU8.set(pixels, ptr);
        api.SetImage(ptr, w, h, 1, w);
        api.SetSourceResolution(300);
        const text = api.GetUTF8Text().trim();
        const confidence = api.MeanTextConf();
        api.End();
        core.destroy(api);
        core._free(ptr);
        self.postMessage({ text, confidence });
      } catch {
        self.postMessage({ unavailable: true });
      }
    };
  }
  const workerUrl = URL.createObjectURL(new Blob([source, "\n(", recognize.toString(), ")();"], { type: "text/javascript" }));
  let worker, timer, cancel;
  try {
    try { worker = new Worker(workerUrl); } catch { throw new Error(unsupported); }
    return await new Promise((resolve, reject) => {
      cancel = () => reject(aborted());
      signal?.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => reject(new Error("Распознавание заняло больше минуты. Попробуйте обрезать фото до одного рецепта.")), 60000);
      worker.onerror = () => reject(new Error(unsupported));
      worker.onmessage = ({ data }) => {
        if (data.unavailable) return reject(new Error(unsupported));
        if (data.confidence < 20 || !/[а-яё]{2}/i.test(data.text)) return reject(new Error(fail));
        resolve(data.text.replace(/\n{2,}/g, "\n"));
      };
      worker.postMessage({ pixels, w, h, rus }, [pixels.buffer]);
    });
  } finally {
    signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(workerUrl);
  }
}

(function readerRuntime(hash) {
  const script = document.currentScript?.src;
  let model;

  function unpack(data) {
    const [, core, rus] = JSON.parse(data); // Первой идёт лицензия.
    if (typeof core !== "string" || !core || typeof rus !== "string" || !rus) {
      throw new Error("Не удалось открыть модуль распознавания. Обновите страницу.");
    }
    return {core, rus};
  }

  async function loadModel(signal) {
    if (model) return model;
    const core = document.getElementById("recipe-ocr-core")?.textContent;
    const rus = document.getElementById("recipe-ocr-rus")?.textContent;
    if (core && rus) return {core, rus};
    const embedded = document.getElementById("recipe-ocr-data");
    if (embedded) return model = unpack(embedded.textContent);

    /* OCR-NET-BEGIN */
    if (script && /^https?:/.test(script)) {
      const url = new URL("recipePhotoOcr.js?v=" + hash, script);
      if (url.origin !== location.origin) throw new Error("Откройте книгу с её домашней страницы.");
      const unavailable = "Для первого распознавания подключитесь к интернету и попробуйте ещё раз. Фото останется на устройстве.";
      // В приватном WebKit записи CacheStorage могут пропадать после перезагрузки.
      // В IndexedDB оставляем только публичную модель для этой книги, без фото и текста.
      function modelStore(bytes) {
        return new Promise((resolve, reject) => {
          const open = indexedDB.open("recipes-ocr:" + url.pathname, 1);
          open.onupgradeneeded = () => open.result.createObjectStore("model");
          open.onerror = open.onblocked = () => reject(new Error("Нет доступа к хранилищу"));
          open.onsuccess = () => {
            const db = open.result;
            try {
              const tx = db.transaction("model", bytes ? "readwrite" : "readonly");
              const store = tx.objectStore("model");
              const req = bytes ? store.put({hash, bytes}, "current") : store.get("current");
              tx.oncomplete = () => resolve(req.result);
              tx.onabort = () => reject(tx.error);
            } catch (e) { reject(e); }
            finally { db.close(); }
          };
        });
      }
      async function decode(bytes) {
        if (window.crypto?.subtle) {
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          const actual = Array.from(digest, x => x.toString(16).padStart(2, "0")).join("");
          if (actual !== hash) throw new Error(unavailable);
        }
        return unpack(new TextDecoder().decode(bytes));
      }
      try {
        const cached = await modelStore();
        if (cached?.hash === hash) return model = await decode(cached.bytes);
      } catch { /* Повреждённую копию заменит ответ сайта. */ }
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort, {once:true});
      const timeout = setTimeout(abort, 45000);
      try {
        const response = await fetch(url, {
          signal: controller.signal, credentials: "omit", redirect: "error", mode: "same-origin"
        });
        if (!response.ok) throw new Error(unavailable);
        const bytes = await response.arrayBuffer();
        model = await decode(bytes);
        try { await modelStore(bytes); }
        catch { /* Если хранилище недоступно, модель останется в этой вкладке. */ }
        return model;
      } catch {
        if (signal?.aborted) throw new DOMException("Распознавание отменено", "AbortError");
        throw new Error(unavailable);
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
      }
    }
    /* OCR-NET-END */
    throw new Error("Распознавание недоступно. Откройте сайт или вставьте текст рецепта.");
  }

  window.recipePhotoReader = Object.freeze({
    parse: parseRecipeText,
    normalizeAmount: normalizeRecipeAmount,
    read: (file, { signal } = {}) => readRecipePhoto(file, { signal, loadModel })
  });
})("4ef2a7baf9c71ab78877811c873b4de13f4fc88f895c412989264fa70e3a0934");
})();
