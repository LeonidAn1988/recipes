// Голосовое управление режимом готовки: «дальше», «назад», «повтори»,
// «таймер», «сколько муки?», «стоп». Распознавание — Web Speech API браузера
// (Chrome отправляет звук на серверы Google, Safari — Apple), ответы — синтез
// речи. Команды разбирает чистая функция parseVoiceCommand — её проверяют
// тесты (tests/voice.test.js), остальное — работа с микрофоном и динамиком.

// Распознавание может вернуть число словами, включая фразу из подсказки.
function spokenTime(text) {
  const numbers = ["ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять",
    "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать",
    "семнадцать", "восемнадцать", "девятнадцать"];
  const tens = ["двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
  const words = text.replace(/полчаса/g, "30 минут").replace(/полтора часа/g, "90 минут")
    .split(/\s+/).map(w => w === "одна" || w === "одну" ? "один" : w === "две" ? "два" : w);
  return words.map((word, i) => {
    const ten = tens.indexOf(word);
    if (ten >= 0) {
      const units = numbers.indexOf(words[i + 1]);
      if (units > 0 && units < 10) {
        words[i + 1] = "";
        return (ten + 2) * 10 + units;
      }
      return (ten + 2) * 10;
    }
    const n = numbers.indexOf(word);
    if (n >= 0) return n;
    if (word === "час" && ["на", "засеки", "засечь", "таймер"].includes(words[i - 1])) return "1 час";
    return word;
  }).join(" ");
}

// Разбор фразы в команду. ingredients — ингредиенты рецепта,
// для «сколько …» возвращаются номера найденных строк.
function parseVoiceCommand(text, ingredients) {
  const t = String(text || "").toLowerCase().replace(/ё/g, "е").replace(/[.!?,:;]+(?=\s|$)/g, "").trim();
  if (!t) return null;
  const has = re => re.test(t);
  if (has(/(^|\s)(сколько|скока|какое количество)(\s|$)/)) {
    const rest = t.replace(/.*?(сколько|скока|какое количество)/, "")
      .replace(/картошк\S*/g, "картофеля").replace(/яичек/g, "яиц");
    return { cmd: "howmuch", indices: ingredientsInStep(rest, ingredients) };
  }
  if (has(/(^|\s)(стоп|хватит|перестань|выключи микрофон|не слушай)/)) return { cmd: "stop" };
  if (has(/^(?:покажи |открой )?(?:весь рецепт|все шаги|план готовки)$/)) return { cmd: "list" };
  if (has(/^(?:покажи |открой )?на столе$/)) return { cmd: "ings" };
  if (has(/^(?:покажи |открой )?по шагам$/)) return { cmd: "steps" };
  if (has(/(таймер|засеки|засечь)/)) {
    const minutes = stepMinutes({ text: spokenTime(t) });
    // Нельзя молча подменять названное, но непонятное время длительностью шага.
    if (!minutes && /\d|мин|час|секунд|\sна\s/.test(t)) return { cmd: "timer", minutes: null };
    return { cmd: "timer", minutes };
  }
  if (has(/(^|\s)(назад|предыдущ\S*|вернись|верни)(\s|$)/)) return { cmd: "prev" };
  if (has(/(^|\s)(дальше|далее|следующ\S*|вперед|готово|сделал\S*)(\s|$)/)) return { cmd: "next" };
  if (has(/(повтори|прочитай|прочти|еще раз|что делать|какой шаг)/)) return { cmd: "repeat" };
  if (has(/(ингредиент|продукты|список)/)) return { cmd: "ings" };
  if (has(/(^|\s)(шаги|к шагам)(\s|$)/)) return { cmd: "steps" };
  return null;
}

// Количество для чтения вслух: «300 грамм», «2 столовые ложки», «5 штук».
// Формы: для 1, для 2–4, для 5 и больше, для дробного («1,5 столовой ложки»).
const SPOKEN_UNITS = {
  "г": ["грамм", "грамма", "грамм", "грамма"], "кг": ["килограмм", "килограмма", "килограмм", "килограмма"],
  "мл": ["миллилитр", "миллилитра", "миллилитров", "миллилитра"], "л": ["литр", "литра", "литров", "литра"],
  "шт": ["штука", "штуки", "штук", "штуки"], "ст.л.": ["столовая ложка", "столовые ложки", "столовых ложек", "столовой ложки"],
  "ч.л.": ["чайная ложка", "чайные ложки", "чайных ложек", "чайной ложки"], "стакан": ["стакан", "стакана", "стаканов", "стакана"],
  "зубчик": ["зубчик", "зубчика", "зубчиков", "зубчика"], "пучок": ["пучок", "пучка", "пучков", "пучка"],
  "щепотка": ["щепотка", "щепотки", "щепоток", "щепотки"]
};

function unitForm(n, forms) {
  if (!Number.isInteger(n)) return forms[3];
  const d = n % 10, dd = n % 100;
  if (d === 1 && dd !== 11) return forms[0];
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return forms[1];
  return forms[2];
}

function spokenAmount(ing) {
  if (ing.unit === "по вкусу") return "по вкусу";
  const n = Math.round((Number(ing.amount) || 0) * 100) / 100;
  const forms = SPOKEN_UNITS[ing.unit];
  return `${String(n).replace(".", ",")} ${forms ? unitForm(n, forms) : ing.unit}`;
}

function howMuchAnswer(indices, ingredients) {
  if (!indices.length) return "Не нашла такой продукт в рецепте.";
  return indices.map(i => `${ingredients[i].product}: ${spokenAmount(ingredients[i])}`).join(". ") + ".";
}

// --- Микрофон и речь ---

const voice = { on: false, rec: null, listening: false, speaking: false, restartTimer: null };

function voiceSupported() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function speak(text) {
  if (!("speechSynthesis" in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ru-RU";
  const ru = speechSynthesis.getVoices().find(v => /^ru/i.test(v.lang));
  if (ru) u.voice = ru;
  // Пока говорим — не слушаем, иначе приложение услышит само себя.
  voice.speaking = true;
  u.onend = u.onerror = () => { voice.speaking = false; };
  speechSynthesis.speak(u);
}

function setVoiceStatus(text) {
  const box = el("cookVoice");
  if (!box) return;
  box.classList.toggle("hidden", !voice.on);
  box.textContent = text;
}

function startVoice() {
  if (!voiceSupported() || voice.on) return;
  voice.on = true;
  updateVoiceButton();
  setVoiceStatus("Слушаю: «дальше», «назад», «повтори», «таймер», «сколько муки?», «стоп»");
  listen();
  if (voice.on) speak("Слушаю.");
}

function stopVoice(silent) {
  if (!voice.on) return;
  voice.on = false;
  clearTimeout(voice.restartTimer);
  if (voice.rec) { voice.rec.onend = null; try { voice.rec.abort(); } catch {} }
  voice.rec = null;
  voice.listening = false;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  voice.speaking = false;
  updateVoiceButton();
  setVoiceStatus("");
  if (!silent) announce("Голосовое управление выключено");
}

function listen() {
  if (!voice.on || voice.listening || !cook) return;
  clearTimeout(voice.restartTimer);
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Rec();
  rec.lang = "ru-RU";
  rec.continuous = true;
  rec.interimResults = false;
  rec.maxAlternatives = 3;
  rec.onresult = e => {
    const res = e.results[e.results.length - 1];
    if (voice.rec !== rec || !voice.on || !res.isFinal || voice.speaking) return;
    // Берём первый вариант, который похож на команду.
    const alts = Array.from(res, a => a.transcript);
    let command = null;
    const heard = alts.find(a => (command = parseVoiceCommand(a, cook && cook.recipe.ingredients))) || alts[0];
    handleVoice(command, heard);
  };
  rec.onerror = e => {
    if (voice.rec !== rec) return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      stopVoice(true);
      alert("Нет доступа к микрофону. Разрешите его для этого сайта в настройках браузера.");
    } else if (e.error !== "no-speech" && e.error !== "aborted") {
      stopVoice(true);
      alert("Не удалось распознать речь. Проверьте микрофон и соединение с интернетом.");
    }
  };
  // Браузер сам обрывает распознавание после паузы — перезапускаем,
  // пока режим готовки открыт и вкладка на экране.
  rec.onend = () => {
    if (voice.rec !== rec) return;
    voice.listening = false;
    if (!voice.on) return;
    voice.restartTimer = setTimeout(() => {
      if (voice.on && cook && document.visibilityState === "visible") listen();
    }, 300);
  };
  voice.rec = rec;
  try { rec.start(); voice.listening = true; } catch {
    stopVoice(true);
    alert("Не удалось включить голосовое управление.");
  }
}

// После возврата в приложение браузер уже оборвал распознавание — слушаем снова.
function resumeVoice() {
  if (voice.on && !voice.listening && cook) listen();
}

function handleVoice(command, heard) {
  if (!cook || cook.review || el("cookIngredientEditor")?.open) return;
  const steps = cook.recipe.steps || [];
  const say = (text, status) => { setVoiceStatus(`«${heard}» — ${status || text}`); speak(text); };
  if (!command) return setVoiceStatus(`«${heard}» — не поняла. Скажите «дальше», «назад», «повтори» или «сколько …?»`);
  if (!steps.length && ["steps", "list", "next", "prev", "repeat"].includes(command.cmd)) {
    return say("У этого рецепта нет шагов.");
  }
  switch (command.cmd) {
    case "next":
      if (onLastStep()) return say("Это последний шаг. Чтобы завершить, нажмите кнопку «Завершить».");
      cookGo(1);
      return say(stepSpeech());
    case "prev":
      if (cook.step === 0) return say("Это первый шаг.");
      cookGo(-1);
      return say(stepSpeech());
    case "repeat":
      return say(stepSpeech());
    case "howmuch":
      return say(howMuchAnswer(command.indices, cook.recipe.ingredients.map(ing => ingredientAt(ing, steps[cook.step]))));
    case "timer": {
      const minutes = command.minutes === 0 ? stepMinutes(steps[cook.step] || {}) : command.minutes;
      if (!minutes) return say("Скажите, на сколько минут: например, «таймер на пять минут».");
      const title = steps.length ? `${cook.recipe.title}, шаг ${cook.step + 1}` : cook.recipe.title;
      const stepId = command.minutes === 0 ? cookTimerId() : undefined;
      const active = stepId && timers.find(t => t.cookStep === stepId);
      if (active) return say(active.done ? "Таймер уже сработал." : active.pausedLeft != null ? "Таймер на паузе." : "Таймер уже идёт.");
      if (!startTimer(title, minutes, stepId)) return say("Укажите другую длительность таймера.");
      return say(`Таймер на ${String(minutes).replace(".", ",")} минут запущен.`);
    }
    case "list":
      cook.tab = "list";
      renderCook();
      return say(`Все шаги на экране. Сейчас шаг ${cook.step + 1}.`);
    case "ings":
      cook.tab = "ings";
      renderCook();
      return say("Список ингредиентов на экране.");
    case "steps":
      cook.tab = "steps";
      renderCook();
      return say(stepSpeech());
    case "stop":
      stopVoice(true);
      return speak("Микрофон выключен.");
  }
}

function stepSpeech() {
  const steps = cook.recipe.steps || [];
  const step = steps[cook.step];
  return step ? `Шаг ${cook.step + 1}. ${speechText(step.text)}` : "";
}

// Сокращения и диапазоны синтезатор читает плохо — раскрываем.
function speechText(text) {
  return String(text)
    .replace(/(\d+)\s*[–—-]\s*(\d+)/g, "от $1 до $2")
    .replace(/ст\.\s?л\./g, "столовые ложки")
    .replace(/ч\.\s?л\./g, "чайные ложки")
    .replace(/\s?°\s?C/g, " градусов");
}

function updateVoiceButton() {
  const btn = el("cookVoiceBtn");
  if (!btn) return;
  btn.setAttribute("aria-pressed", String(voice.on));
  btn.classList.toggle("active", voice.on);
  btn.setAttribute("aria-label", voice.on ? "Выключить голосовое управление" : "Включить голосовое управление");
}
