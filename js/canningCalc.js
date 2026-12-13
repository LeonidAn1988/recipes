// Подбор режима автоклава и расчёт партии. Данные — canningData.js.

// Режим для продукта, банки, типа манометра и высоты (м).
// Возвращает { ok: true, minutes, psi, bar, ... } или { ok: false, reason }.
function canningMode(productId, jarId, gauge, elevationM) {
  const product = CANNING_PRODUCTS.find(p => p.id === productId);
  const jar = CANNING_JARS.find(j => j.id === jarId);
  if (!product || !jar) return { ok: false, reason: "Выберите продукт и банку." };

  if (!jar.uses) {
    return { ok: false, reason: `${jar.why} Проверенного режима нет — используйте банки до 0,95 л.` };
  }
  const minutes = product[jar.uses];
  if (!minutes) {
    return {
      ok: false,
      reason: `${product.note || "Для такой банки проверенного режима нет."} ` +
        "Возьмите банки до 0,47 л."
    };
  }

  const elevation = Number(elevationM);
  if (!Number.isFinite(elevation) || elevation < 0 || !String(elevationM ?? "").trim()) return { ok: false, reason: "Укажите высоту над уровнем моря (для большинства городов России — до 300 м)." };
  if (!Object.hasOwn(CANNER_PRESSURE, gauge)) return { ok: false, reason: "Выберите тип манометра." };
  const feet = elevation * FT_PER_M;
  const band = (CANNER_PRESSURE[gauge] || []).find(b => feet <= b.maxFt);
  if (!band) {
    return { ok: false, reason: "Для стрелочного манометра выше 2440 м проверенного давления нет." };
  }

  return {
    ok: true,
    product,
    jar,
    minutes,
    psi: band.psi,
    bar: band.psi * PSI_TO_BAR,
    jarNote: jar.why && jar.uses ? jar.why : "",
    source: NCHFP_BASE + product.path
  };
}

// Партия: сколько банок и загрузок. rawKg — сырьё, perJarG — сколько
// помещается в банку (проверяется на первой банке), capacity — банок за загрузку.
function canningBatch(rawKg, perJarG, capacity, product, jar) {
  const grams = Number(rawKg) * 1000;
  const per = Number(perJarG);
  const cap = Number(capacity);
  if (!Number.isFinite(grams) || !(grams > 0) || !Number.isFinite(per) || !(per > 0) || !Number.isSafeInteger(cap) || !(cap > 0)) return { error: "Укажите вес сырья, сколько помещается в банку и целое число банок за загрузку." };
  // 2,015 кг / 403 г даёт в JS 5,000000000000001. Компенсируем только
  // погрешность вычисления у целой границы, не округляя вес до граммов.
  const ratio = grams / per;
  const tolerance = Math.min(2 * Number.EPSILON * ratio, 1e-9);
  const jars = Math.max(1, Math.ceil(ratio - tolerance));
  if (!Number.isSafeInteger(jars)) return { error: "Проверьте вес сырья и объём загрузки." };
  const loads = Math.ceil(jars / cap);
  const saltTsp = saltPerJar(product, jar);
  return { jars, loads, lastLoad: jars - (loads - 1) * cap, saltTsp, saltGrams: saltTsp * 6 };
}

// Соль по желанию — по объёму банки от нормы на пинту (473 мл), с округлением
// до ¼ ч.л.: у NCHFP соль задана на пинту или кварту, а не на режим.
function saltPerJar(product, jar) {
  if (!product || !product.saltPerPint || !jar || !Number.isFinite(jar.maxMl)) return 0;
  return Math.round(product.saltPerPint * jar.maxMl / 473 * 4) / 4;
}

// Средняя загрузка банки сырьём по умолчанию — грубая оценка, её нужно
// уточнить на первой банке: 0,75 г на мл объёма с учётом отступа и заливки.
function defaultPerJar(jar) {
  const ml = jar && Number.isFinite(jar.maxMl) ? jar.maxMl : 500;
  return Math.round(ml * 0.75 / 10) * 10;
}

function addMonths(isoDate, months) {
  const d = new Date(isoDate + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== isoDate) return "";
  const day = d.getUTCDate();
  // Последнее число целевого месяца для 29 февраля и 31-го числа.
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() > 9999) return "";
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

// Подходит ли связка «автоклав + крышки» под проверенные режимы NCHFP.
// Проверено только: скороварка-консерватор на плите + двухсоставные крышки.
// Возвращает { ok, reasons[] } — причины, почему режимы NCHFP не переносятся.
const CANNER_TYPES = {
  stovetop: "Скороварка-консерватор на плите (банки на решётке, продувка паром)",
  electric: "Электрический автоклав с ТЭНом, банки над водой",
  submerged: "Погружной: банки полностью под водой"
};
const LID_TYPES = {
  "two-piece": "Двухсоставные (плоская крышка + кольцо, Mason)",
  twist: "Твист-офф",
  sko: "СКО под закатку"
};

function cannerValidation(cannerType, lidType) {
  const reasons = [];
  if (!Object.hasOwn(CANNER_TYPES, cannerType) || !Object.hasOwn(LID_TYPES, lidType)) {
    reasons.push("Выберите тип автоклава и крышек.");
  }
  if (cannerType === "electric") {
    reasons.push("Режимы NCHFP разработаны только для скороварок-консерваторов на плите: в их время заложены выход на давление и естественное остывание именно таких автоклавов. Для электрических автоклавов температуру внутри банок никто не измерял — NCHFP их режимы к ним не применяет.");
  }
  if (cannerType === "submerged") {
    reasons.push("Банки полностью под водой прогреваются и остывают иначе, чем в пару; такой способ NCHFP не проверял.");
  }
  if (lidType === "twist" || lidType === "sko") {
    reasons.push(`Режимы проверены только с двухсоставными крышками; для крышек «${LID_TYPES[lidType]}» проверенных данных нет.`);
  }
  return { ok: reasons.length === 0, reasons };
}
