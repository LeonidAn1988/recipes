// Раздел «Продукты»: просмотр базы и редактор своих продуктов.
//
// Встроенная база неизменяема. «Изменить» у встроенного продукта открывает
// форму с его значениями и сохраняет результат как пользовательский продукт
// с тем же именем — он перекроет встроенный во всех рецептах (см. store.js).

let productSearch = "";
let productCategory = "all";
let productOnlyCustom = false;

const RESERVED_UNITS = ["г", "по вкусу"];

function initProductsUi() {
  el("productSearch").addEventListener("input", e => {
    productSearch = e.target.value;
    renderProductsView();
    revealProductResults();
  });

  el("productCategoryFilter").addEventListener("change", e => {
    productCategory = e.target.value;
    renderProductsView();
  });

  el("productOnlyCustom").addEventListener("change", e => {
    productOnlyCustom = e.target.checked;
    renderProductsView();
  });

  el("addProductBtn").addEventListener("click", () => openProductModal(null));
  el("addLabelProductBtn").addEventListener("click", () => openProductModal(null, true));
  el("productLabelStart").addEventListener("click", () => {
    const form = el("productForm");
    const parent = PRODUCTS.find(p => p.name === form.dataset.builtinName);
    if (parent) {
      if (el("productModal").dataset.dirty && !confirm("Начать отдельную карточку с упаковки? Несохранённые изменения формы будут сброшены.")) return;
      openProductModal(parent, true);
    } else {
      setupLabelFields(true, null);
      el("productModalTitle").textContent = "Продукт с упаковки";
    }
    el("productBrand").focus();
  });
  el("productLabelBasis").addEventListener("change", () => {
    el("productLabelMass").value = "";
    el("productLabelEstimate").checked = false;
    syncLabelFields();
  });
  for (const id of ["productCarbMode", "productLabelEstimate"]) {
    el(id).addEventListener("change", syncLabelFields);
  }
  for (const id of ["productName", "productBrand", "productLabelMass"]) {
    el(id).addEventListener("input", syncLabelFields);
  }
  el("addUnitBtn").addEventListener("click", () => addUnitRow());
  el("cancelProductBtn").addEventListener("click", () => closeModal(el("productModal")));
  el("deleteProductBtn").addEventListener("click", handleProductDelete);
  el("productForm").addEventListener("submit", handleProductSubmit);

  el("productNoGi").addEventListener("change", e => {
    const gi = el("productGi");
    gi.disabled = e.target.checked;
    if (e.target.checked) gi.value = "";
  });

  ["productProtein", "productFat", "productCarbs", "productKcal", "productFiber"].forEach(id => {
    el(id).addEventListener("input", syncAtwaterHint);
  });

  fillCategoryFilter();
}

function fillCategoryFilter() {
  const select = el("productCategoryFilter");
  select.innerHTML = "";

  const categories = [...new Set([...PRODUCT_CATEGORIES, ...PRODUCTS.map(p => p.category).filter(Boolean)])];
  [["all", "Все категории"], ...categories.map(c => [c, c])].forEach(([value, label]) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    select.appendChild(opt);
  });
  if (!categories.includes(productCategory)) productCategory = "all";
  select.value = productCategory;
}

// --- Таблица ---

function revealProductResults() {
  const field = el("productSearch");
  const table = el("productsTableBody");
  table.closest(".table-scroll").scrollLeft = 0;
  const first = table.querySelector("td:first-child span") || el("productsEmpty");
  const top = (window.visualViewport?.offsetTop || 0) +
    (isMobile() ? document.querySelector(".app-header").offsetHeight : 0) + 6;
  const fieldTop = field.getBoundingClientRect().top;
  const bottom = (window.visualViewport?.offsetTop || 0) + (window.visualViewport?.height || innerHeight);
  if (fieldTop < top || first.getBoundingClientRect().bottom > bottom) {
    window.scrollBy(0, fieldTop - top);
  }
}

function getFilteredProducts() {
  const q = norm(productSearch.trim());
  return PRODUCTS
    .filter(p => {
      if (productOnlyCustom && !p.custom) return false;
      if (productCategory !== "all" && p.category !== productCategory) return false;
      return !q || productMatchIndex(p.name, q) >= 0 ||
        (typeof p.variantOf === "string" && productMatchIndex(p.variantOf, q) >= 0);
    })
    .sort((a, b) => (a.category || "").localeCompare(b.category || "", "ru") || a.name.localeCompare(b.name, "ru"));
}

function productSourceValue(product, field, text, label) {
  const source = typeof product[field + "Source"] === "string" ? product[field + "Source"].split("\n")[0] : "";
  if (!source || text === "—") return { text, cls: "num" };
  let url;
  try { url = new URL(source); } catch { return { text, cls: "num" }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { text, cls: "num" };
  const link = document.createElement("a");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = text;
  link.setAttribute("aria-label", `${label}, ${product.name}: ${text}. Источник`);
  if (product[field + "Note"]) link.title = product[field + "Note"];
  return { node: link, cls: "num" };
}

let productPageSize = 120;
let productPageKey;
function renderProductsView(expand = false) {
  fillCategoryFilter();

  const tbody = el("productsTableBody");
  tbody.innerHTML = "";

  const list = getFilteredProducts();
  const query = norm(productSearch.trim());
  el("productsEmpty").classList.toggle("hidden", list.length > 0);

  const pageKey = JSON.stringify([productSearch, productCategory, productOnlyCustom]);
  if (pageKey !== productPageKey) productPageSize = 120;
  productPageKey = pageKey;
  const more = el("moreProducts");
  more.hidden = list.length <= productPageSize;
  more.textContent = "Показать ещё · осталось " + Math.max(0, list.length - productPageSize);
  more.onclick = () => { productPageSize += 120; renderProductsView(true); };
  const rows = document.createDocumentFragment();
  list.slice(0, productPageSize).forEach(product => {
    const nameCell = document.createElement("span");
    highlightMatch(nameCell, product.name, query, productMatchIndex(product.name, query));
    if (product.nutritionVariant) {
      const variant = document.createElement("small");
      variant.className = "muted";
      variant.textContent = ` (${product.nutritionVariant})`;
      nameCell.appendChild(variant);
    }
    if (product.custom) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = product.labelInfo ? "с упаковки" : "своё";
      nameCell.append(" ", tag);
    }
    if (product.labelInfo?.estimatedMass) {
      const approx = document.createElement("small");
      approx.className = "muted";
      approx.textContent = " · 100 мл ≈ 100 г";
      nameCell.append(approx);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-small btn-inline";
    editBtn.textContent = "Изменить";
    editBtn.setAttribute("aria-label", `Изменить продукт «${product.name}»`);
    editBtn.addEventListener("click", () => openProductModal(product));

    const ownUnits = Object.entries(product.units || {})
      .map(([u, g]) => `${u} = ${g} г`)
      .join(", ");

    rows.appendChild(buildRow([
      { node: nameCell },
      { text: product.category, cls: "muted" },
      productSourceValue(product, "nutrition", fmt(product.kcal), "Калории на 100 г"),
      { text: fmt(product.protein), cls: "num" },
      { text: fmt(product.fat), cls: "num" },
      { text: fmt(product.carbs), cls: "num" },
      productSourceValue(product, "fiber", fiberText(product.fiber), "Пищевые волокна, г на 100 г"),
      productSourceValue(product, "gi", product.gi ?? "—", "Гликемический индекс"),
      { text: ownUnits || "—", cls: "muted wrap" },
      { node: editBtn, cls: "actions" }
    ]));
  });
  tbody.replaceChildren(rows);
  labelTableCells(tbody.closest("table"));
  if (expand) tbody.rows[productPageSize - 120]?.querySelector("button")?.focus();
}

// --- Модалка продукта ---

function openProductModal(product, fromLabel = false) {
  const form = el("productForm");
  form.reset();
  el("productUnits").innerHTML = "";

  // С упаковки создаём отдельный продукт. Даже при переходе из справочника
  // не переносим чужие значения, бытовые меры, отходы, ГИ и источники.
  const parent = fromLabel ? product : null;
  if (fromLabel) product = null;
  form.openedRecipeStorage = localStorage.getItem(STORAGE_KEYS.recipes);
  form.openedProduct = product && structuredClone(product);
  form.openedProductLinks = product && productLinks(product.name, recipes);
  delete form.dataset.conflictCopy;
  el("productConflict").hidden = true;
  const label = product?.labelInfo;
  const isEditingCustom = Boolean(product && product.custom);
  form.dataset.builtinName = product && !isEditingCustom ? product.name : "";
  form.dataset.labelParent = parent?.variantOf || parent?.name || product?.variantOf || "";

  el("productModalTitle").textContent = !product
    ? "Новый продукт"
    : product.custom ? "Изменить продукт" : "Своя версия продукта";

  el("productOriginalName").value = isEditingCustom ? product.name : "";
  el("deleteProductBtn").classList.toggle("hidden", !isEditingCustom);

  if (product) {
    el("productName").value = product.name;
    el("productCategory").value = product.category || "";
    el("productProtein").value = product.protein;
    el("productFat").value = product.fat;
    el("productCarbs").value = product.carbs;
    el("productFiber").value = product.fiber ?? "";
    el("productFiberSource").value = product.fiberSource || "";
    el("productNutritionSource").value = product.nutritionSource || "";
    el("productGiSource").value = product.giSource || "";
    el("productKcal").value = product.kcal;
    el("productWaste").value = product.waste || "";
    el("productGi").value = product.gi ?? "";
    el("productNoGi").checked = product.gi === null || product.gi === undefined;
    const automatic = labelUnitName(label?.basis);
    Object.entries(product.units || {}).forEach(([unit, grams]) => {
      if (unit !== automatic) addUnitRow(unit, grams);
    });
  } else {
    el("productName").value = parent?.name || "";
    el("productCategory").value = parent?.category || PRODUCT_CATEGORIES[0];
    el("productNoGi").checked = fromLabel;
  }
  for (const field of ["Nutrition", "Fiber", "Gi", "Unit", "Waste"]) {
    const key = field.toLowerCase();
    const note = el(`product${field}Note`);
    const text = product?.[key + "Note"];
    note.replaceChildren(document.createTextNode(text || ""));
    if (product?.[key + "Source"]) {
      const sources = product[key + "Source"].split("\n");
      for (const [index, source] of sources.entries()) {
        let url;
        try { url = new URL(source); } catch { continue; }
        if (url.protocol !== "https:" && url.protocol !== "http:") continue;
        const link = document.createElement("a");
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = sources.length > 1 ? `Источник ${index + 1}` : "Источник";
        note.append(" ", link);
      }
    }
    note.classList.toggle("hidden", !note.textContent);
  }

  if (fromLabel || label) el("productModalTitle").textContent = label ? "Изменить продукт с упаковки" : "Продукт с упаковки";
  el("productGi").disabled = el("productNoGi").checked;
  setupLabelFields(Boolean(fromLabel || label), label);
  el("productModal").classList.remove("hidden");
}

function closeProductModal() {
  el("productModal").classList.add("hidden");
}

function labelUnitName(basis) {
  return basis === "100ml" ? "мл" : basis === "portion" ? "порция" : null;
}

function setupLabelFields(active, label) {
  el("productBrand").disabled = !active;
  el("productBrandLabel").classList.toggle("hidden", !active);
  el("productLabelFields").classList.toggle("hidden", !active);
  el("productLabelChoice").classList.toggle("hidden", active || Boolean(el("productOriginalName").value));
  el("productOverrideHint").classList.toggle("hidden", !el("productForm").dataset.builtinName);
  el("productNutritionLegend").textContent = active ? "Данные с упаковки" : "Пищевая ценность на 100 г";
  if (label) {
    el("productName").value = label.baseName;
    el("productBrand").value = label.brand;
    el("productLabelBasis").value = label.basis;
    el("productCarbMode").value = label.carbMode;
    el("productLabelEstimate").checked = Boolean(label.estimatedMass);
    el("productLabelMass").value = label.basis === "100g" || label.estimatedMass ? "" : label.grams;
    for (const key of ["Protein", "Fat", "Carbs", "Kcal", "Fiber"]) {
      el("product" + key).value = label.declared[key.toLowerCase()] ?? "";
    }
    for (const key of ["Nutrition", "Fiber"]) {
      const source = el("product" + key + "Source");
      if (source.value === "Упаковка «" + label.brand + "»") source.value = "";
    }
  }
  syncLabelFields();
}

function labelProductName(base, brand) {
  return base + " «" + brand + "»";
}

function syncLabelFields() {
  const active = !el("productBrand").disabled;
  const basis = active ? el("productLabelBasis").value : "100g";
  const total = active && el("productCarbMode").value === "total";
  const volume = basis === "100ml";
  const estimate = volume && el("productLabelEstimate").checked;
  el("productLabelMassField").classList.toggle("hidden", basis === "100g" || estimate);
  el("productLabelMass").disabled = basis === "100g" || estimate;
  el("productLabelEstimateField").classList.toggle("hidden", !volume);
  el("productLabelMassCaption").textContent = volume ? "Сколько весят 100 мл, г" : "Масса порции, г";
  el("productCarbsCaption").textContent = total ? "Все углеводы, г" : "Усвояемые углеводы, г";
  el("productFiber").required = total;
  el("productFiber").max = basis === "100g" ? "100" : "";
  el("productFiberHint").textContent = total
    ? "Введите волокна, чтобы вычесть их из общих углеводов. Если количество неизвестно, уточните его у производителя."
    : "Оставьте поле пустым, если нет данных. Введите 0, если источник подтверждает отсутствие волокон.";
  el("productLabelUnitHint").classList.toggle("hidden", basis === "100g");
  el("productLabelUnitHint").textContent = volume ? "Миллилитры и литры добавятся автоматически." : "Единица «порция» добавится автоматически.";
  const brand = el("productBrand").value.trim();
  const base = el("productName").value.trim();
  el("productBrandPreview").textContent = brand && base
    ? "В книге — " + labelProductName(base, brand)
    : "Продукт сохранится отдельно. Добавьте марку только в это поле.";
  syncAtwaterHint();
}

// Сохраняем исходную разметку этикетки отдельно. При повторном открытии
// показываем именно её, а в расчёты передаём усвояемые углеводы на 100 г.
function readProductLabel() {
  const basis = el("productLabelBasis").value;
  const estimatedMass = basis === "100ml" && el("productLabelEstimate").checked;
  const grams = basis === "100g" || estimatedMass ? 100 : Number(el("productLabelMass").value);
  const carbMode = el("productCarbMode").value;
  const declared = {};
  for (const key of ["Protein", "Fat", "Carbs", "Kcal", "Fiber"]) {
    const raw = el("product" + key).value;
    declared[key.toLowerCase()] = raw === "" ? null : Number(raw);
  }
  const { protein, fat, carbs, fiber, kcal } = declared;
  if (!Number.isFinite(grams) || grams <= 0) return { error: "Укажите массу в граммах.", field: "productLabelMass" };
  if (carbMode === "total" && (fiber == null || (carbs != null && fiber > carbs))) {
    return { error: fiber == null ? "Нужно указать количество волокон." : "Волокна не могут превышать общие углеводы.", field: "productFiber" };
  }
  if ([protein, fat, carbs, kcal].includes(null)) return { error: "Заполните КБЖУ с упаковки.", field: "productKcal" };
  const available = carbMode === "total" ? carbs - fiber : carbs;
  if (Math.max(protein, fat, carbs, fiber ?? 0) > grams ||
      protein + fat + available + (fiber ?? 0) > grams + 2 || kcal > grams * 10) {
    return { error: "Значения превышают массу или возможную калорийность порции. Проверьте вес и КБЖУ.", field: "productProtein" };
  }
  const per100 = value => value == null ? null : value / grams * 100;
  const values = { kcal: per100(kcal), protein: per100(protein), fat: per100(fat), carbs: per100(available), fiber: per100(fiber) };
  const labelInfo = {
    brand: el("productBrand").value.trim(), baseName: el("productName").value.trim(),
    basis, grams, estimatedMass, carbMode, declared
  };
  return { values, labelInfo };
}

function addUnitRow(unit = "", grams = "") {
  const tr = document.createElement("tr");

  const unitInput = document.createElement("input");
  unitInput.type = "text";
  unitInput.className = "unit-name";
  unitInput.placeholder = "шт, стакан, банка";
  unitInput.setAttribute("aria-label", "Название единицы измерения");
  unitInput.value = unit;

  const gramsInput = document.createElement("input");
  gramsInput.type = "number";
  gramsInput.step = "any";
  gramsInput.min = "0";
  gramsInput.className = "unit-grams";
  gramsInput.placeholder = "г";
  gramsInput.setAttribute("aria-label", "Граммов в единице");
  gramsInput.value = grams;

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "btn-icon";
  removeBtn.textContent = "✕";
  removeBtn.title = "Удалить единицу";
  removeBtn.setAttribute("aria-label", "Удалить единицу измерения");
  removeBtn.addEventListener("click", () => {
    tr.remove();
    el("productModal").dataset.dirty = "1";
  });

  [unitInput, gramsInput, removeBtn].forEach(node => {
    const td = document.createElement("td");
    td.appendChild(node);
    tr.appendChild(td);
  });

  el("productUnits").appendChild(tr);
}

// Показывает расчёт по Атуотеру рядом с введённой калорийностью: расхождение
// больше 15% обычно означает опечатку в БЖУ.
function syncAtwaterHint() {
  const label = el("productBrand").disabled ? null : readProductLabel();
  const summary = el("productLabelSummary");
  const hint = el("atwaterHint");
  summary.classList.toggle("hidden", !label);
  hint.classList.toggle("hidden", Boolean(label?.error));
  if (label?.error) {
    summary.textContent = label.error;
    return;
  }
  if (label) {
    const v = label.values;
    const fiber = v.fiber == null ? "не указаны" : fmt(v.fiber, 2) + " г";
    summary.textContent = (label.labelInfo.estimatedMass ? "Примерно на 100 г" : "На 100 г") +
      " — " + fmt(v.kcal, 1) + " ккал, Б " + fmt(v.protein, 2) + " г, Ж " + fmt(v.fat, 2) +
      " г, У " + fmt(v.carbs, 2) + " г, волокна " + fiber + ".";
  }
  const p = Number(el("productProtein").value) || 0;
  const f = Number(el("productFat").value) || 0;
  const c = Number(el("productCarbs").value) || 0;
  const kcal = Number(el("productKcal").value) || 0;
  const fiber = Number(el("productFiber").value) || 0;
  const available = label?.labelInfo.carbMode === "total" ? c - fiber : c;
  const atwater = p * 4 + f * 9 + available * 4 + fiber * 2;

  if (atwater === 0) {
    hint.textContent = "Оценка энергии: Б×4 + Ж×9 + У×4 + волокна×2.";
    hint.classList.remove("hint-warn");
    return;
  }

  const diff = kcal > 0 ? Math.abs(kcal - atwater) / atwater : 0;
  const basis = label?.labelInfo.basis;
  const unit = basis === "100ml" ? " на 100 мл" : basis === "portion" ? " на порцию" : " на 100 г";
  hint.textContent = `По формуле${unit} получается ${Math.round(atwater)} ккал.` +
    (label && label.labelInfo.declared.fiber == null ? " Волокна не учтены." : "") +
    (kcal > 0 && diff > 0.15 ? " Табличное значение может отличаться из-за метода расчёта или состава продукта." : "");
  hint.classList.toggle("hint-warn", kcal > 0 && diff > 0.15);
}

function collectUnits() {
  const units = Object.create(null);
  const rows = [...el("productUnits").querySelectorAll("tr")];
  for (const tr of rows) {
    const name = tr.querySelector(".unit-name").value.trim();
    const rawGrams = tr.querySelector(".unit-grams").value;
    const grams = Number(rawGrams);
    if (!name && !rawGrams) continue;
    if (!name) throw new Error("Укажите название единицы измерения.");
    if (Object.hasOwn(units, name)) throw new Error(`Единица «${name}» указана дважды.`);
    if (RESERVED_UNITS.includes(name)) {
      throw new Error(`Единицу «${name}» задавать не нужно — она есть у каждого продукта.`);
    }
    if (!Number.isFinite(grams) || grams <= 0) {
      throw new Error(`Укажите вес единицы «${name}» в граммах.`);
    }
    units[name] = grams;
  }
  return units;
}

// Если удалить свою меру, она либо пропадёт совсем, либо получит другой
// вес из общей таблицы (например, столовая ложка). Оба случая меняют рецепт.
function confirmUnitRemoval(previous, product) {
  if (!previous) return true;
  const next = getUnitsForProduct(product);
  const removed = Object.keys(previous.units || {}).filter(unit =>
    !Object.hasOwn(product.units, unit) && previous.units[unit] !== next[unit]);
  if (!removed.length) return true;
  const used = new Set();
  const affected = recipes.filter(recipe => {
    let found = false;
    for (const ing of recipe.ingredients || []) {
      if (ing.product !== previous.name || !removed.includes(ing.unit)) continue;
      used.add(ing.unit);
      found = true;
    }
    return found;
  });
  if (!affected.length) return true;
  const details = [...used].map(unit => Object.hasOwn(next, unit)
    ? `«${unit}» — вместо ${previous.units[unit]} г будет ${next[unit]} г.`
    : `«${unit}» — вес и пищевая ценность перестанут рассчитываться.`);
  const titles = affected.slice(0, 3).map(r => `«${r.title}»`).join(", ");
  const rest = affected.length > 3 ? ` и ещё ${affected.length - 3}` : "";
  if (confirm(`В рецептах ${titles}${rest} используются эти меры продукта «${previous.name}».\n` +
      details.join("\n") + "\n\nУдалить и сохранить? «Отмена» вернёт меры в форму.")) return true;
  for (const unit of used) addUnitRow(unit, previous.units[unit]);
  el("productUnits").querySelector("tr:last-child .unit-name").focus();
  return false;
}

function handleProductSubmit(e) {
  e.preventDefault();

  let units;
  try {
    units = collectUnits();
  } catch (err) {
    alert(err.message);
    return;
  }

  const originalName = el("productOriginalName").value;
  let name = el("productName").value.trim();
  if (!name) {
    el("productName").value = "";
    el("productName").reportValidity();
    return;
  }
  const label = el("productBrand").disabled ? null : readProductLabel();
  if (label) {
    if (label.error) {
      alert(label.error);
      el(label.field).focus();
      return;
    }
    if (!label.labelInfo.brand) {
      el("productBrand").value = "";
      el("productBrand").reportValidity();
      return;
    }
    const { brand, basis, grams } = label.labelInfo;
    name = labelProductName(name, brand);
    const automatic = labelUnitName(basis);
    if (automatic && (Object.hasOwn(units, automatic) || (basis === "100ml" && Object.hasOwn(units, "л")))) {
      alert("Эта мера уже задана данными с упаковки. Уберите повтор в разделе «Свои единицы измерения».");
      return;
    }
    if (automatic) units[automatic] = basis === "100ml" ? grams / 100 : grams;
  }
  const revision = checkProductForm(name);
  if (!revision) return;
  const existing = PRODUCTS.find(p => p.name === name) ||
    (label ? PRODUCTS.find(p => p.name !== originalName && normalizedProductName(p.name) === normalizedProductName(name)) : null);
  const editingBuiltin = !label && !existing?.custom && name === el("productForm").dataset.builtinName;
  if (existing && name !== originalName && !editingBuiltin) {
    alert(`Продукт «${name}» уже есть в базе. Выберите другое название или откройте существующий продукт кнопкой «Изменить».`);
    el("productName").focus();
    return;
  }

  const product = {
    name,
    category: el("productCategory").value.trim() || PRODUCT_CATEGORIES[0],
    kcal: Number(el("productKcal").value) || 0,
    protein: Number(el("productProtein").value) || 0,
    fat: Number(el("productFat").value) || 0,
    carbs: Number(el("productCarbs").value) || 0,
    fiber: el("productFiber").value === "" ? null : Number(el("productFiber").value),
    gi: el("productNoGi").checked ? null : (el("productGi").value === "" ? null : Number(el("productGi").value)),
    units
  };
  const previous = el("productForm").openedProduct || existing;
  if (label) {
    Object.assign(product, label.values, { labelInfo: label.labelInfo });
    const base = findProduct(label.labelInfo.baseName);
    const parent = el("productForm").dataset.labelParent || base?.variantOf || base?.name;
    if (parent && parent !== name) product.variantOf = parent;
  } else if (previous?.variantOf) {
    product.variantOf = previous.variantOf;
  }
  for (const [field, values] of [["Nutrition", ["kcal", "protein", "fat", "carbs"]], ["Fiber", ["fiber"]], ["Gi", ["gi"]]]) {
    const key = field.toLowerCase();
    const source = el(`product${field}Source`).value.trim();
    const unchanged = values.every(value => product[value] === previous?.[value]);
    const sameSource = source === (previous?.[key + "Source"] || "");
    if (source && (unchanged || !sameSource || (previous?.custom && !previous?.[key + "Note"]))) product[key + "Source"] = source;
    if (unchanged && sameSource && previous?.[key + "Note"]) {
      product[key + "Note"] = previous[key + "Note"];
    }
  }
  if (label) {
    const source = "Упаковка «" + label.labelInfo.brand + "»";
    product.nutritionSource = el("productNutritionSource").value.trim() || source;
    if (product.fiber != null) product.fiberSource = el("productFiberSource").value.trim() || product.nutritionSource;
    else delete product.fiberSource;
  }
  const waste = clampWaste(el("productWaste").value);
  if (waste > 0) product.waste = waste;
  for (const [field, unchanged] of [["unit", JSON.stringify(units) === JSON.stringify(previous?.units || {})], ["waste", waste === (previous?.waste || 0)]]) {
    if (!unchanged) continue;
    for (const suffix of ["Source", "Note"]) {
      if (previous?.[field + suffix]) product[field + suffix] = previous[field + suffix];
    }
  }
  if (editingBuiltin && !confirm("Изменить «" + name + "» сразу во всех рецептах? Чтобы сохранить отдельный вариант, нажмите «Отмена» и укажите другое название.")) return;
  if (!confirmUnitRemoval(previous, product)) return;

  // Переименование и обновление ссылок сохраняются вместе. При отмене
  // оставляем форму открытой, чтобы не потерять связь с рецептами.
  let nextRecipes;
  let planner;
  if (originalName && originalName !== name) {
    const used = recipes.filter(r => (r.ingredients || []).some(i => i.product === originalName));
    if (used.length > 0) {
      if (!confirm(`Переименовать «${originalName}» в «${name}» и обновить рецепты (${used.length})?`)) return;
      const updatedAt = new Date().toISOString();
      nextRecipes = recipes.map(r => used.includes(r) ? withIngredientVersion(r, {
        ...r, updatedAt,
        ingredients: r.ingredients.map(i => i.product === originalName ? { ...i, product: name } : i)
      }) : r);
    }
    planner = loadSection("planner");
    if (planner.pantry.includes(originalName)) {
      planner.pantry = [...new Set(planner.pantry.map(n => n === originalName ? name : n))];
    }
    if (Object.hasOwn(planner.checked, originalName)) {
      planner.checked = { ...planner.checked, [name]: planner.checked[originalName] };
      delete planner.checked[originalName];
    }
  }

  if (!checkProductForm(name, revision) || !upsertCustomProduct(product, originalName, nextRecipes, planner)) return;
  if (nextRecipes) recipes = nextRecipes;
  closeProductModal();
  render();
}

function handleProductDelete() {
  const name = el("productOriginalName").value;
  if (!name) return;

  const revision = checkProductForm(name);
  if (!revision) return;
  const overridesBuiltin = BUILTIN_PRODUCTS.some(p => p.name === name);
  const used = recipes.filter(r => (r.ingredients || []).some(i => i.product === name));

  let message = `Удалить продукт «${name}» из своей базы?`;
  if (overridesBuiltin) {
    message += "\n\nВстроенный продукт с таким названием вернётся на место.";
  } else if (used.length > 0) {
    message += `\n\nОн используется в рецептах (${used.length}) — там перестанут считаться БЖУ и ГИ.`;
  }

  if (!confirm(message)) return;

  if (!checkProductForm(name, revision) || !deleteCustomProduct(name)) return;
  closeProductModal();
  render();
}

// Список рецептов нужен при переименовании. Не используем сохранённую при
// открытии копию всей книги, даже если изменился только другой продукт.
function productReferences(name, list) {
  return list.filter(r => (r.ingredients || []).some(i => i.product === name));
}
function productLinks(name, list) {
  const planner = loadSection("planner");
  return JSON.stringify([productReferences(name, list).map(r => [r.id, r.title, r.ingredients]),
    planner.pantry.includes(name), planner.checked[name]]);
}
function checkProductForm(targetName, revision) {
  const form = el("productForm");
  const before = form.openedProduct;
  const origin = before?.name || targetName;
  const fresh = readJson(STORAGE_KEYS.products, []);
  const latest = form.openedRecipeStorage === localStorage.getItem(STORAGE_KEYS.recipes) ? recipes : readJson(STORAGE_KEYS.recipes, recipes);
  if (JSON.stringify(fresh) !== JSON.stringify(customProducts)) {
    customProducts = fresh;
    PRODUCTS = buildProducts();
  }
  const after = PRODUCTS.find(p => p.name === origin);
  const links = productLinks(origin, latest);
  // Между вопросом о переименовании и ответом могла прийти ещё одна правка.
  const key = JSON.stringify([fresh, latest, loadSection("planner")]);
  if ((revision && revision !== key) || (before && !form.dataset.conflictCopy &&
      (JSON.stringify(before) !== JSON.stringify(after) || form.openedProductLinks !== links))) {
    showProductConflict(before, after, latest);
    return null;
  }
  if (form.dataset.conflictCopy && normalizedProductName(targetName) === normalizedProductName(origin)) {
    el("productName").focus();
    return null;
  }
  if (JSON.stringify(latest) !== JSON.stringify(recipes)) recipes = latest;
  return key;
}
function showProductConflict(before, after, latest) {
  const form = el("productForm");
  const box = el("productConflict");
  const text = s => { const p = document.createElement("p"); p.textContent = s; box.append(p); };
  const action = (label, run) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-secondary btn-small";
    b.textContent = label;
    b.onclick = run;
    box.append(b);
  };
  box.replaceChildren();
  box.hidden = false;
  text(after ? "Продукт или связанные записи изменились. Ваш ввод остался в форме." :
    "Продукт удалили или переименовали. Ваш ввод остался в форме.");
  for (const [label, p] of [["При открытии", before], ["Сейчас", after]]) {
    if (!p) continue;
    text(label + " · " + p.name + " · " + p.kcal + " ккал · Б " + p.protein + " · Ж " + p.fat +
      " · У " + p.carbs + " · клетчатка " + (p.fiber ?? "—") + " · ГИ " + (p.gi ?? "—") +
      " · отходы " + (p.waste || 0) + "% · " + Object.entries(p.units || {}).map(([u,g]) => u + " = " + g + " г").join(", ") +
      " · " + [...new Set([p.nutritionSource, p.fiberSource, p.giSource, p.unitSource, p.wasteSource].filter(Boolean))].join(" · "));
  }
  const names = new Set([before?.name, after?.name].filter(Boolean));
  const affected = [...new Set([...names].flatMap(n => [...productReferences(n, recipes), ...productReferences(n, latest)]).map(r => r.title))];
  text(affected.length ? "Затронутые рецепты · " + affected.join(", ") : "В рецептах связей нет.");
  if (after) action("Открыть текущую версию", () => {
    if (confirm("Заменить введённый текст в этой форме актуальной карточкой?")) openProductModal(after);
  });
  if (before) action("Сохранить под новым именем", () => {
    form.dataset.conflictCopy = "yes";
    el("productOriginalName").value = "";
    form.dataset.builtinName = "";
    el("deleteProductBtn").classList.add("hidden");
    el("productModalTitle").textContent = "Отдельный продукт";
    el("productName").focus();
    el("productName").select();
    box.textContent = "Введите другое название. Связи исходного продукта останутся прежними.";
  });
  box.focus();
}
