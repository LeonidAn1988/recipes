// Калькулятор чистого выхода в карточке рецепта.
//
// Пользователь говорит, сколько у него есть одного продукта (обычно ещё
// неочищенного — «2 кг камбалы») или сколько нужно порций. Считаем чистый
// вес после очистки, коэффициент к рецепту и пересчитываем остальные
// ингредиенты: сколько нужно чистого веса и сколько взять до очистки.
//
// Количества в рецепте — чистый вес (нетто); отходы — процент от веса до
// очистки (см. ingredientWaste в nutrition.js).

let yieldState = { recipeId: null, base: null, amount: "", unit: "1000", mode: "gross" };

function initYieldUi() {
  el("yieldBase").addEventListener("change", e => {
    yieldState.base = e.target.value;
    syncYieldControls();
    computeYield();
  });
  el("yieldAmount").addEventListener("input", e => {
    yieldState.amount = e.target.value;
    computeYield();
  });
  el("yieldUnit").addEventListener("change", e => {
    yieldState.unit = e.target.value;
    computeYield();
  });
  document.querySelectorAll('input[name="yieldState"]').forEach(radio => {
    radio.addEventListener("change", e => {
      yieldState.mode = e.target.value;
      computeYield();
    });
  });
  el("yieldWaste").addEventListener("change", e => {
    setIngredientWaste(Number(yieldState.base), e.target.value);
  });
  el("yieldToMenuBtn").addEventListener("click", addYieldToMenu);
}

function yieldRecipe() {
  return recipes.find(r => r.id === yieldState.recipeId);
}

// Вызывается из renderDetail. Состояние калькулятора сбрасывается только при
// смене рецепта — иначе любое перерисовывание списка стирало бы ввод.
function renderYield(recipe) {
  if (recipe.id !== yieldState.recipeId) {
    yieldState = { recipeId: recipe.id, base: defaultYieldBase(recipe), amount: "", unit: "1000", mode: "gross" };
  }
  fillYieldBaseOptions(recipe);
  el("yieldAmount").value = yieldState.amount;
  el("yieldUnit").value = yieldState.unit;
  document.querySelectorAll('input[name="yieldState"]').forEach(r => { r.checked = r.value === yieldState.mode; });
  syncYieldControls();
  computeYield();
}

// Запас продукта один на все шаги. Для расчёта до очистки складываем
// нужный вес каждой части отдельно: у них могут быть разные отходы.
function yieldProducts(recipe, rows) {
  const products = new Map();
  (recipe.ingredients || []).forEach((ing, i) => {
    const grams = rows[i].grams;
    if (!(grams > 0)) return;
    const name = ing.product;
    const base = products.get(name) || {
      name, product: findProduct(name), key: String(i), indices: new Set(), grams: 0, gross: 0
    };
    base.indices.add(i);
    base.grams += grams;
    base.gross += grossFromNet(grams, ingredientWaste(ing, base.product));
    products.set(name, base);
  });
  return [...products.values()];
}

// По умолчанию считаем от главного продукта, который чистят: самого
// тяжёлого среди ингредиентов с отходами (рыба, мясо, овощи) — его обычно
// и покупают «грязным». Если отходов нет — от порций.
function defaultYieldBase(recipe) {
  const { rows } = calcRecipe(recipe);
  const bases = yieldProducts(recipe, rows);
  let best = null;
  for (const base of bases) {
    if (base.gross > base.grams && (!best || base.grams > best.grams)) best = base;
  }
  if (best) return best.key;
  if (parseServings(recipe.servings) > 0) return "servings";
  return bases[0]?.key ?? "servings";
}

function fillYieldBaseOptions(recipe) {
  const select = el("yieldBase");
  select.innerHTML = "";
  const { rows } = calcRecipe(recipe);
  const servings = parseServings(recipe.servings);

  if (servings > 0) {
    select.appendChild(new Option(`Порций (в рецепте ${servings})`, "servings"));
  }
  for (const base of yieldProducts(recipe, rows)) {
    select.appendChild(new Option(`${base.name} — в рецепте ${formatQuantity(base.product, base.grams)}`, base.key));
  }

  if (![...select.options].some(o => o.value === yieldState.base)) {
    yieldState.base = select.options.length ? select.options[0].value : null;
  }
  select.value = yieldState.base;
  el("yieldSection").classList.toggle("hidden", select.options.length === 0);
}

function syncYieldControls() {
  const byServings = yieldState.base === "servings";
  el("yieldUnit").classList.toggle("hidden", byServings);
  el("yieldUnitServings").classList.toggle("hidden", !byServings);
  el("yieldAmount").placeholder = byServings ? "например, 10" : "например, 2";
  el("yieldDirtyWrap").classList.toggle("hidden", byServings);
}

function kg(grams) {
  if (grams >= 1000) return `${ruNum(grams / 1000, 2)} кг`;
  return `${ruNum(grams, grams < 10 ? 1 : 0)} г`;
}

function ruNum(n, digits = 1) {
  return Number(n).toLocaleString("ru-RU", { maximumFractionDigits: digits });
}

// Количество в той мере, что и в рецепте: «3 шт (270 г)», «4,5 ст.л.».
function scaledAmountLabel(ing, factor, netGrams, product) {
  if (ing.unit === "по вкусу") return "по вкусу";
  const amount = (Number(ing.amount) || 0) * factor;
  if (!(amount > 0) || !ing.unit) return "не указано";
  if (netGrams <= 0) return `${formatAmount(amount)} ${ing.unit}`;
  if (ing.unit === "г" || ing.unit === "мл") return formatQuantity(product, netGrams);
  return `${formatAmount(amount)} ${ing.unit} (${kg(netGrams)})`;
}

function computeYield({ amountsOnly = false } = {}) {
  const recipe = yieldRecipe();
  const resultEl = el("yieldResult");
  if (!recipe || yieldState.base === null) {
    resultEl.classList.add("hidden");
    return;
  }

  const { rows, total } = calcRecipe(recipe);
  const servings = parseServings(recipe.servings);
  const amount = Number(yieldState.amount);
  const byServings = yieldState.base === "servings";

  let base = null;
  if (!byServings) {
    base = yieldProducts(recipe, rows).find(p => p.key === yieldState.base);
    if (!base) {
      resultEl.classList.add("hidden");
      return;
    }
    // У повторяющихся продуктов отходы меняют в строках таблицы.
    el("yieldWaste").closest("label").classList.toggle("hidden", base.indices.size > 1);
    el("yieldWaste").value = ingredientWaste(recipe.ingredients[Number(base.key)], base.product);
  }

  if (!(amount > 0) || !Number.isFinite(amount)) {
    resultEl.classList.add("hidden");
    return;
  }

  let factor;
  let summary;
  if (byServings) {
    factor = amount / servings;
    summary = `Порций — ${formatAmount(amount)}. Коэффициент к рецепту — ${ruNum(factor, 3)}.`;
  } else {
    const waste = (1 - base.grams / base.gross) * 100;
    const have = amount * Number(yieldState.unit);
    factor = have / (yieldState.mode === "gross" ? base.gross : base.grams);
    const net = factor * base.grams;

    summary = yieldState.mode === "gross" && waste > 0
      ? `Из ${kg(have)} после очистки (отходы ${ruNum(waste)} %) останется ${kg(net)} чистого веса. `
      : `Чистого веса — ${kg(net)}. `;
    summary += `В рецепте ${kg(base.grams)}. Коэффициент к рецепту — ${ruNum(factor, 3)}.`;
    if (servings > 0) {
      const out = servings * factor;
      summary += ` Порций ≈ ${formatAmount(out)}.`;
    }
  }
  if (!(factor > 0) || !Number.isFinite(factor * Math.max(1, total.grams, total.yieldGrams, servings))) {
    resultEl.classList.add("hidden");
    return;
  }
  const missingWeights = rows.some((r, i) => !(r.grams > 0) && recipe.ingredients[i].unit !== "по вкусу");
  summary += missingWeights ? ` Учтённый вес — ${kg(total.grams * factor)}. Часть продуктов без веса.`
    : ` Всего продуктов в блюде — ${kg(total.grams * factor)} чистого веса.`;
  if (total.yieldMeasured || (total.method !== "raw" && !missingWeights)) {
    summary += ` Готового блюда ${total.yieldMeasured ? "— " : "≈ "}${kg(total.yieldGrams * factor)}.`;
  }
  el("yieldSummary").textContent = summary;

  renderYieldTable(recipe, rows, factor, base, amountsOnly);

  const btn = el("yieldToMenuBtn");
  btn.classList.toggle("hidden", !(servings > 0));
  btn.disabled = false;
  if (servings > 0) {
    const count = byServings ? amount : servings * factor;
    btn.textContent = `Добавить в меню: ${formatAmount(count)} порц.`;
    btn.dataset.servings = String(count);
  }
  resultEl.classList.remove("hidden");
}

function renderYieldTable(recipe, rows, factor, base, amountsOnly) {
  const tbody = el("yieldTable");
  const reuse = amountsOnly && tbody.rows.length === rows.length;
  if (!reuse) tbody.replaceChildren();

  recipe.ingredients.forEach((ing, i) => {
    const product = findProduct(ing.product);
    const net = rows[i].grams * factor;
    const waste = ingredientWaste(ing, product);
    const netText = scaledAmountLabel(ing, factor, net, product);
    const grossText = net > 0 && waste > 0 ? formatQuantity(product, grossFromNet(net, waste)) : netText;
    const grossClass = "num" + (waste > 0 ? " yield-gross" : " muted");

    // change срабатывает до перехода фокуса в соседнее поле отходов.
    // Не удаляем это поле из DOM во время пересчёта.
    if (reuse) {
      const cells = tbody.rows[i].cells;
      cells[1].textContent = netText;
      const input = cells[2].querySelector("input");
      if (input) input.value = waste;
      cells[3].textContent = grossText;
      cells[3].className = grossClass;
      return;
    }

    const nameCell = document.createElement("span");
    nameCell.textContent = ing.product;
    if (base?.indices.has(i)) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "есть";
      nameCell.append(" ", tag);
    }

    let wasteNode;
    if (net > 0) {
      wasteNode = document.createElement("span");
      wasteNode.className = "yield-waste-cell";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.max = "95";
      input.step = "any";
      input.inputMode = "decimal";
      input.value = waste;
      input.setAttribute("aria-label", `Отходы для «${ing.product}», %`);
      input.addEventListener("change", () => setIngredientWaste(i, input.value));
      wasteNode.append(input, " %");
    } else {
      wasteNode = document.createTextNode("—");
    }

    const tr = buildRow([
      { node: nameCell },
      { text: netText, cls: "num" },
      { node: wasteNode, cls: "num" },
      { text: grossText, cls: grossClass }
    ]);
    // Подписи для карточного вида на телефоне, где шапки таблицы нет.
    ["", "чистый вес", "отходы", "взять"].forEach((label, k) => { tr.cells[k].dataset.label = label; });
    tbody.appendChild(tr);
  });
}

// Процент отходов, поправленный под свою разделку, запоминается в рецепте.
// Если он совпал с нормой продукта — поправка не нужна, убираем её.
function setIngredientWaste(index, value) {
  const recipe = yieldRecipe();
  if (!recipe) return;
  const ing = recipe.ingredients[index];
  if (!ing) return;
  const product = findProduct(ing.product);
  const waste = clampWaste(value);
  if (waste !== ingredientWaste(ing, product)) {
    const ingredients = [...recipe.ingredients];
    ingredients[index] = { ...ing };
    if (waste === clampWaste(product ? product.waste : 0)) delete ingredients[index].waste;
    else ingredients[index].waste = waste;
    const next = recipes.map(r => r === recipe ? withIngredientVersion(r, { ...r, ingredients, updatedAt: new Date().toISOString() }) : r);
    if (saveRecipes(next)) recipes = next;
  }
  computeYield({ amountsOnly: true });
}

function addYieldToMenu() {
  const recipe = yieldRecipe();
  const servings = Number(el("yieldToMenuBtn").dataset.servings);
  if (!recipe || !(servings > 0)) return;

  if (!addRecipeToMenu(recipe.id, servings)) return;

  const btn = el("yieldToMenuBtn");
  btn.textContent = "Добавлено в меню ✓";
  btn.disabled = true;
}
