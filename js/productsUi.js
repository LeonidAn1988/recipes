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
  el("addUnitBtn").addEventListener("click", () => addUnitRow());
  el("cancelProductBtn").addEventListener("click", () => closeModal(el("productModal")));
  el("deleteProductBtn").addEventListener("click", handleProductDelete);
  el("productForm").addEventListener("submit", handleProductSubmit);

  el("productNoGi").addEventListener("change", e => {
    const gi = el("productGi");
    gi.disabled = e.target.checked;
    if (e.target.checked) gi.value = "";
  });

  ["productProtein", "productFat", "productCarbs", "productKcal"].forEach(id => {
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
      return !q || productMatchIndex(p.name, q) >= 0;
    })
    .sort((a, b) => (a.category || "").localeCompare(b.category || "", "ru") || a.name.localeCompare(b.name, "ru"));
}

function productFiberValue(product) {
  const text = fiberText(product.fiber);
  const source = typeof product.fiberSource === "string" ? product.fiberSource.split("\n")[0] : "";
  if (!Number.isFinite(product.fiber) || !source) return { text, cls: "num" };
  let url;
  try { url = new URL(source); } catch { return { text, cls: "num" }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { text, cls: "num" };
  const link = document.createElement("a");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = text;
  link.setAttribute("aria-label", `Пищевые волокна, ${product.name}: ${text} г на 100 г. Источник`);
  if (product.fiberNote) link.title = product.fiberNote;
  return { node: link, cls: "num" };
}

function renderProductsView() {
  fillCategoryFilter();

  const tbody = el("productsTableBody");
  tbody.innerHTML = "";

  const list = getFilteredProducts();
  const query = norm(productSearch.trim());
  el("productsEmpty").classList.toggle("hidden", list.length > 0);

  list.forEach(product => {
    const nameCell = document.createElement("span");
    highlightMatch(nameCell, product.name, query, productMatchIndex(product.name, query));
    if (product.custom) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "своё";
      nameCell.append(" ", tag);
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

    tbody.appendChild(buildRow([
      { node: nameCell },
      { text: product.category, cls: "muted" },
      { text: Math.round(product.kcal), cls: "num" },
      { text: fmt(product.protein), cls: "num" },
      { text: fmt(product.fat), cls: "num" },
      { text: fmt(product.carbs), cls: "num" },
      productFiberValue(product),
      { text: product.gi ?? "—", cls: "num" },
      { text: ownUnits || "—", cls: "muted wrap" },
      { node: editBtn, cls: "actions" }
    ]));
  });
  labelTableCells(el("productsTableBody").closest("table"));
}

// --- Модалка продукта ---

function openProductModal(product) {
  const form = el("productForm");
  form.reset();
  el("productUnits").innerHTML = "";

  const isEditingCustom = Boolean(product && product.custom);
  form.dataset.builtinName = product && !isEditingCustom ? product.name : "";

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
    el("productKcal").value = product.kcal;
    el("productWaste").value = product.waste || "";
    el("productGi").value = product.gi ?? "";
    el("productNoGi").checked = product.gi === null || product.gi === undefined;
    Object.entries(product.units || {}).forEach(([unit, grams]) => addUnitRow(unit, grams));
  } else {
    el("productCategory").value = PRODUCT_CATEGORIES[0];
    el("productNoGi").checked = false;
  }
  el("productFiberNote").textContent = product?.fiberNote || "";
  el("productFiberNote").classList.toggle("hidden", !product?.fiberNote);

  el("productGi").disabled = el("productNoGi").checked;
  syncAtwaterHint();
  el("productModal").classList.remove("hidden");
}

function closeProductModal() {
  el("productModal").classList.add("hidden");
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
  const p = Number(el("productProtein").value) || 0;
  const f = Number(el("productFat").value) || 0;
  const c = Number(el("productCarbs").value) || 0;
  const kcal = Number(el("productKcal").value) || 0;
  const atwater = p * 4 + f * 9 + c * 4;

  const hint = el("atwaterHint");
  if (atwater === 0) {
    hint.textContent = "По Атуотеру ккал считаются как Б×4 + Ж×9 + У×4.";
    hint.classList.remove("hint-warn");
    return;
  }

  const diff = kcal > 0 ? Math.abs(kcal - atwater) / atwater : 0;
  hint.textContent = `По Атуотеру: ${Math.round(atwater)} ккал.` +
    (kcal > 0 && diff > 0.15 ? " Заметно расходится с введённым значением — проверьте БЖУ." : "");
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
  const name = el("productName").value.trim();
  if (!name) {
    el("productName").value = "";
    el("productName").reportValidity();
    return;
  }
  const existing = findProduct(name);
  const editingBuiltin = !existing?.custom && name === el("productForm").dataset.builtinName;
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
  const previous = originalName ? findProduct(originalName) : existing;
  const fiberSource = el("productFiberSource").value.trim();
  if (fiberSource) product.fiberSource = fiberSource;
  if (product.fiber === previous?.fiber && fiberSource === previous?.fiberSource && previous?.fiberNote) {
    product.fiberNote = previous.fiberNote;
  }
  const waste = clampWaste(el("productWaste").value);
  if (waste > 0) product.waste = waste;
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

  if (!upsertCustomProduct(product, originalName, nextRecipes, planner)) return;
  if (nextRecipes) recipes = nextRecipes;
  closeProductModal();
  render();
}

function handleProductDelete() {
  const name = el("productOriginalName").value;
  if (!name) return;

  const overridesBuiltin = BUILTIN_PRODUCTS.some(p => p.name === name);
  const used = recipes.filter(r => (r.ingredients || []).some(i => i.product === name));

  let message = `Удалить продукт «${name}» из своей базы?`;
  if (overridesBuiltin) {
    message += "\n\nВстроенный продукт с таким названием вернётся на место.";
  } else if (used.length > 0) {
    message += `\n\nОн используется в рецептах (${used.length}) — там перестанут считаться БЖУ и ГИ.`;
  }

  if (!confirm(message)) return;

  if (!deleteCustomProduct(name)) return;
  closeProductModal();
  render();
}
