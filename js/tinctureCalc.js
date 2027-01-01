// Расчёты для настоек: разведение спирта, крепость после добавок, сроки.
//
// Основа — плотность водно-спиртовых смесей при 20 °C по массовой доле
// спирта (справочные данные CRC, таблица DPVA; 100 % — плотность чистого
// этанола 0,78924 г/мл). Связь объёмной и массовой долей по OIML R 22,
// раздел 4, стр. 5. Интерполируем только плотность. Независимая
// интерполяция второй величины нарушала баланс на малых разведениях.
// https://www.oiml.org/en/files/pdf_r/r022-e75.pdf#page=5

const ETHANOL_DENSITY = 0.78924; // г/мл, 20 °C
const WATER_DENSITY = 0.99820;   // г/мл, 20 °C
const SUGAR_VOLUME = 0.63;       // мл на 1 г растворённого сахара (сахароза)

// [массовая доля спирта, %; плотность смеси, г/мл] при 20 °C.
const ALCOHOL_DENSITY_BY_MASS = [
  [0, 0.99820], [0.5, 0.9973], [1, 0.9963], [2, 0.9945], [3, 0.9927], [4, 0.9910], [5, 0.9893],
  [6, 0.9878], [7, 0.9862], [8, 0.9847], [9, 0.9833], [10, 0.9819], [12, 0.9792], [14, 0.9765],
  [16, 0.9739], [18, 0.9713], [20, 0.9687], [22, 0.9660], [24, 0.9632], [26, 0.9602], [28, 0.9571],
  [30, 0.9539], [32, 0.9504], [34, 0.9468], [36, 0.9431], [38, 0.9392], [40, 0.9352], [42, 0.9311],
  [44, 0.9269], [46, 0.9227], [48, 0.9183], [50, 0.9139], [60, 0.8911], [70, 0.8676], [80, 0.8436],
  [90, 0.8180], [92, 0.8125], [94, 0.8070], [96, 0.8013], [98, 0.7954], [100, ETHANOL_DENSITY]
];

// Та же таблица, пересчитанная на объёмную крепость: [% об., г/мл, % масс.].
const ALCOHOL_TABLE = ALCOHOL_DENSITY_BY_MASS.map(([w, rho]) => [w * rho / ETHANOL_DENSITY, rho, w]);

function alcoholDensity(x) {
  const t = ALCOHOL_TABLE;
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const k = (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
      return t[i - 1][1] + k * (t[i][1] - t[i - 1][1]);
    }
  }
  return t[t.length - 1][1];
}

// Массовая доля спирта (%) по объёмной крепости.
function alcoholMassFraction(abv) {
  return abv * ETHANOL_DENSITY / alcoholDensity(abv);
}

// Объёмная крепость по массовой доле (обратная задача — через таблицу).
function abvFromMassFraction(w) {
  const t = ALCOHOL_TABLE;
  if (w <= 0) return 0;
  for (let i = 1; i < t.length; i++) {
    if (w <= t[i][2]) {
      // На отрезке rho(x) = rho0 + k*(x-x0).
      const [x0, rho0] = t[i - 1];
      const k = (t[i][1] - rho0) / (t[i][0] - x0);
      return w * (rho0 - k * x0) / (ETHANOL_DENSITY - w*k);
    }
  }
  return 100;
}

// Сколько воды долить к volume мл крепостью fromAbv, чтобы получить toAbv.
// Возвращает { water, finalVolume } в мл или { error }.
function diluteSpirit(volume, fromAbv, toAbv) {
  if (!(volume > 0) || !Number.isFinite(volume)) return { error: "Укажите объём спирта." };
  if (!Number.isFinite(fromAbv) || !(fromAbv > 0 && fromAbv <= 100)) return { error: "Крепость основы должна быть больше 0 и не выше 100 %." };
  if (!Number.isFinite(toAbv) || !(toAbv > 0)) return { error: "Укажите желаемую крепость больше 0 %." };
  if (toAbv >= fromAbv) return { error: "Желаемая крепость должна быть ниже исходной — водой крепость только понижают." };

  const mass = volume * alcoholDensity(fromAbv);
  const finalVolume = volume * (fromAbv / toAbv);
  const water = (finalVolume * alcoholDensity(toAbv) - mass) / WATER_DENSITY;
  if (![water,finalVolume].every(n=>Number.isFinite(n) && n>0))
    return {error:"Проверьте объём и разницу крепости. Для этих значений расчёт недоступен."};
  return { water, finalVolume };
}

// Итог настойки после добавок. Все объёмы — мл, массы — г.
// parts: { spiritVolume, spiritAbv, water, syrupSugar, syrupWater, juice,
//          berries, berryJuicePercent }
// Сок и отданный ягодами сок считаем водой (их сахар не учитываем) —
// поэтому результат — оценка. Процеживание не убирает растворённый сахар.
function mixTincture(parts) {
  const keys = ["spiritVolume", "spiritAbv", "water", "syrupSugar", "syrupWater", "juice", "berries", "berryJuicePercent"];
  const p = Object.fromEntries(keys.map(k => [k, Number(parts[k] ?? 0)]));
  if (keys.some(k => !Number.isFinite(p[k]) || p[k] < 0)) return { error: "Проверьте значения. Введите числа не меньше нуля." };
  if (!(p.spiritVolume > 0) || !(p.spiritAbv > 0)) return { error: "Укажите объём и крепость основы." };
  if (p.spiritAbv > 100 || p.berryJuicePercent > 100) return { error: "Крепость и доля сока не могут превышать 100 %." };

  const ethanolMass = p.spiritVolume * p.spiritAbv / 100 * ETHANOL_DENSITY;
  const spiritMass = p.spiritVolume * alcoholDensity(p.spiritAbv);
  const berryJuice = p.berries * p.berryJuicePercent / 100;
  const waterMass = (spiritMass - ethanolMass)
    + (p.water + p.syrupWater + p.juice) * WATER_DENSITY
    + berryJuice;

  const w = ethanolMass / (ethanolMass + waterMass) * 100;
  const aqueousVolume = (ethanolMass + waterMass) / alcoholDensity(abvFromMassFraction(w));
  const volume = aqueousVolume + p.syrupSugar * SUGAR_VOLUME;
  const pureAlcoholVolume = ethanolMass / ETHANOL_DENSITY;

  const abv = Math.min(p.spiritAbv, pureAlcoholVolume / volume * 100);
  const sugarPerLiter = p.syrupSugar / volume * 1000;
  if (!(abv>0 && volume>0) || ![abv, volume, sugarPerLiter].every(Number.isFinite))
    return {error:"Проверьте количества. Объём смеси вне диапазона расчёта."};
  return { volume, abv, sugarPerLiter };
}

// Сохраняем исходную пропорцию один раз при закладке. Пересчёт всегда от
// неё, в том числе после правки рецепта или нескольких изменений объёма.
function tinctureBasis(recipe) {
  const amount = n => Number.isFinite(n) && n>0 ? n : 0;
  return {
    base:String(recipe.base || ""), baseVolume:amount(recipe.baseVolume),
    ...(recipe.wholeOrange ? { wholeOrange:true } : {}),
    ...(recipe.blend ? { blend:true } : {}),
    ...(recipe.sugarStage ? { sugarStage:recipe.sugarStage } : {}),
    baseAbv:amount(recipe.baseAbv), sugar:amount(recipe.sugar),
    ingredients:(Array.isArray(recipe.ingredients)?recipe.ingredients:[]).filter(i=>i && i.name)
      .map(i=>({name:String(i.name),amount:amount(i.amount),unit:String(i.unit || "г"),
        ...(i.start>0?{start:amount(i.start)}:{}), ...(i.stage?{stage:String(i.stage)}:{})})),
    steps:String(recipe.steps || "")
  };
}

function scaleTincture(recipe, volume) {
  const basis=tinctureBasis(recipe);
  const factor=volume>0 && basis.baseVolume ? volume/basis.baseVolume : 1;
  const ingredients=basis.ingredients.map(i=>({...i,amount:i.unit==="по вкусу"?0:i.amount*factor,
    ...(i.start>0?{start:i.start*factor}:{})}));
  if (basis.blend && ingredients.length>=2 && volume>0) {
    const total = Math.round(volume*100);
    const first = Math.round(total*basis.ingredients[0].amount/basis.baseVolume);
    ingredients[0].amount=first/100;
    ingredients[1].amount=(total-first)/100;
  }
  const sugar=basis.sugar*factor;
  if (![sugar,factor,...ingredients.map(i=>i.amount)].every(Number.isFinite) || !(factor>0))
    return {error:"Проверьте указанный объём основы."};
  return {...basis, ingredients, sugar, factor};
}

// Даты: закладка + дни настаивания = процеживание, + дни отдыха = готово.
function addDays(isoDate, days) {
  const d = new Date(isoDate + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== isoDate) return "";
  const count = Number(days ?? 0);
  if (!Number.isSafeInteger(count) || count < 0) return "";
  d.setUTCDate(d.getUTCDate() + count);
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() > 9999) return "";
  return d.toISOString().slice(0, 10);
}

function tinctureSchedule(startDate, infuseDays, restDays) {
  const strain = infuseDays == null || infuseDays === "" ? "" : addDays(startDate, infuseDays);
  return { strain, ready: strain ? addDays(strain, restDays) : "" };
}

// Локальные дата и время. Из старой даты без часов не придумываем время.
// Считаем календарные дни без неявного перевода времени в UTC на устройстве.
function tnClock(now = new Date()) {
  return [now.getHours(),now.getMinutes()].map(n=>String(n).padStart(2,"0")).join(":");
}
function tnMoment(date, time="") {
  return addDays(date,0) && (!time || /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ? date+(time?"T"+time:"") : "";
}
function tnAdvance(date, minutes) {
  if (!date || !Number.isSafeInteger(minutes) || minutes<0) return "";
  const d=new Date((date.length===10 ? date+"T00:00" : date)+":00Z");
  d.setUTCMinutes(d.getUTCMinutes()+minutes);
  if(!Number.isFinite(d.getTime()) || d.getUTCFullYear()>9999)return "";
  return d.toISOString().slice(0, date.length===10 && minutes%1440===0 ? 10 : 16);
}
function bottleEvents(b) {
  const start=tnMoment(b.startDate,b.startTime);
  const known=b.strainAt || b.infuseMinutes!=null || b.infuseDays!=null && b.infuseDays!=="";
  const rest=Number(b.restDays??0);
  const delay=b.infuseMinutes!=null ? b.infuseMinutes : Number(b.infuseDays)*1440;
  let strain=known ? tnAdvance(start,delay) : "";
  if(b.strainAt){
    const value=String(b.strainAt);
    strain=value.length===16 ? tnMoment(value.slice(0,10),value.slice(11)) : "";
  }
  const actual=b.strained && b.strainedOn ? tnMoment(b.strainedOn,b.strainedTime) : "";
  const origin=actual || strain;
  const ready=origin ? tnAdvance(origin,rest*1440) : "";
  const valid=!!start && (!known || !!strain && strain>=start) && Number.isSafeInteger(rest) && rest>=0 &&
    (!origin || !!ready) && (b.infuseMinutes!=null || b.infuseDays==null || Number.isSafeInteger(Number(b.infuseDays)));
  return {start,strain,ready,actual,valid};
}
function bottleStage(bottle, today, time=tnClock()) {
  const {start,strain,ready,valid}=bottleEvents(bottle);
  const now=tnMoment(today,time);
  if (!valid || !now) return "invalid";
  for (const mark of ["strained","finished"]) {
    const date=bottle[mark+"On"], stamp=tnMoment(date,bottle[mark+"Time"]);
    if(bottle[mark] && date && (!stamp || stamp<start.slice(0,stamp.length) || stamp>now)) return "invalid";
  }
  if (bottle.strained && bottle.finished && bottle.finishedOn && bottle.strainedOn) {
    const precise=!!bottle.finishedTime && !!bottle.strainedTime;
    if (tnMoment(bottle.finishedOn,precise?bottle.finishedTime:"")<tnMoment(bottle.strainedOn,precise?bottle.strainedTime:""))return "invalid";
  }
  if (start>now) return bottle.strained || bottle.finished ? "invalid" : "planned";
  if (bottle.finished) return "finished";
  if (bottle.strained) return !ready ? "undated" : now < ready ? "resting" : "ready";
  return !strain ? "undated" : now < strain ? "infusing" : "strain-due";
}

function bottleReadyDate(bottle) {
  return bottleEvents(bottle).ready.slice(0,10);
}

// Формулы калькулятора используют одну исходную пропорцию и фактическую
// крепость. В заметки пользователя оценки никогда не записываются.
function mixtureForVolume(basis, volume, abv) {
  if (!basis || !(basis.spiritVolume>0 && volume>0 && abv>0)) return {error:"Введите объём и крепость основы для расчёта."};
  const ratio=volume/basis.spiritVolume;
  const values={...basis, spiritVolume:volume, spiritAbv:abv};
  for (const key of ["syrupSugar","syrupWater","juice","berries","water"]) values[key]=(basis[key]||0)*ratio;
  const result=mixTincture(values);
  return result.error ? result : {values, result};
}
