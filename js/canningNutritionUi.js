// Один виджет в карточках автоклава и в локальной таблице. Ввод живёт только на странице.
const CanningNutritionUi = (() => {
  "use strict";
  const {profiles, foods, indexes, calculate, giUrl, methodUrl} = CanningNutrition;
  const columns = [["per100g","На 100 г"], ["perServing","Порция"], ["total","Всего"]];
  const facts = [
    ["kcal","Калорийность"], ["protein","Белки"], ["fat","Жиры"], ["carbs","Усвояемые углеводы"],
    ["fiber","Пищевые волокна (клетчатка)"], ["totalCarbs","Все углеводы с клетчаткой"],
    ["sugars","Сахара"], ["saturated","Насыщенные жиры"],
    ["gi","Гликемический индекс (ГИ)"], ["gl","Гликемическая нагрузка (ГН)"]
  ];
  const decimals = new Intl.NumberFormat("ru-RU", {maximumFractionDigits:1});
  const integers = new Intl.NumberFormat("ru-RU", {maximumFractionDigits:0});
  function fmt(n, whole = false) {
    if (n == null) return "—";
    if (n > 0 && n < (whole ? 0.5 : 0.05)) return whole ? "<1" : "<0,1";
    return (whole ? integers : decimals).format(n);
  }
  function weight(n) { return fmt(n) + " г"; }
  function textFor(key, n) {
    if (n == null) return "—";
    if (key === "kcal") return fmt(n,true) + " ккал";
    if (key === "gi" || key === "gl") return fmt(n);
    return weight(n);
  }
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function link(label, url) {
    const a = node("a", "", label);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function button(label, fn) {
    const b = node("button","",label);
    b.type = "button";
    b.addEventListener("click",fn);
    return b;
  }
  function giLink(name) {
    const [gi, label, ref, url] = indexes[name];
    const p = node("p");
    p.append(label + " · ГИ " + gi + ". ", link(ref, url || giUrl));
    return p;
  }
  function sources(profile) {
    const box = node("details","cn-sources");
    box.append(node("summary","","Как считали и источники"));
    const p = node("p");
    p.append("На 100 г съедобной части по ", link("USDA FoodData Central","https://fdc.nal.usda.gov/download-datasets/"),
      ". Калорийность взята из таблицы. Из общих углеводов один раз вычтена клетчатка. ",
      link("Методика USDA","https://fdc.nal.usda.gov/Foundation_Foods_Documentation/"));
    box.append(p);
    if (profile.batch) box.append(node("p","","Исходные значения для ложек и чашек рассчитаны по весам порций USDA. Масса после очистки и слива должна быть фактической."));
    const list = node("ul","cn-foods");
    profile.parts.forEach((part,i) => {
      const food = foods[part.id];
      const row = node("li");
      const title = profile.ratio && !i ? "Помидоры" : part.label;
      row.append(node("b","",title), node("span","cn-contribution"),
        node("div","cn-food-name",food.title + ". "));
      row.append(link("FDC " + part.id,"https://fdc.nal.usda.gov/food-details/" + part.id + "/nutrients"));
      if (food.ndb) row.append(" · ",link("SR Legacy, NDB " + food.ndb,
        "https://fdc.nal.usda.gov/food-search/?query=" + food.ndb + "&type=SR+Legacy"));
      else row.append(" · FNDDS 2021–2023, " + food.fndds);
      list.append(row);
    });
    box.append(list);
    const method = node("p");
    method.append("ГН равна ГИ, умноженному на усвояемые углеводы в граммах и делённому на 100. В смеси ГИ взвешен по доле этих углеводов. ",
      link("Сиднейский университет",methodUrl)," · ",link("Таблицы ГИ",giUrl));
    box.append(method);
    for (const name of new Set(profile.parts.map(p=>p.gi).filter(Boolean))) box.append(giLink(name));
    return box;
  }

  function buildTable(status) {
    const table = node("table","cn-table");
    table.append(node("caption","visually-hidden","Расчёт пищевой ценности"));
    const head = table.createTHead().insertRow();
    const label = node("th","","Показатель");
    label.scope = "col";
    head.append(label);
    const controls = node("div","cn-columns");
    controls.setAttribute("role","group");
    controls.setAttribute("aria-label","Показать расчёт");
    const headings = {};
    let current = null;
    function announce() {
      if (!current) return;
      const col = controls.getClientRects().length ? table.dataset.column : "perServing";
      const values = current[col];
      if (!values) return;
      const name = col === "perServing" ? "На порцию" : col === "total" ? "Всего" : "На 100 г";
      status.textContent = name + (current.raw ? " сырой закладки" : "") + " " + textFor("kcal",values.kcal) +
        ", усвояемые углеводы " + weight(values.carbs) + ", клетчатка " + weight(values.fiber) + ".";
    }
    function choose(key) {
      table.dataset.column = key;
      for (const control of controls.children)
        control.setAttribute("aria-pressed",String(control.dataset.column === key));
      announce();
    }
    for (const [key, name] of columns) {
      const th = headings[key] = node("th","",name);
      th.dataset.column = key;
      th.scope = "col";
      head.append(th);
      const b = button(name,()=>choose(key));
      b.dataset.column = key;
      controls.append(b);
    }
    choose("perServing");
    const body = table.createTBody();
    const cells = {};
    for (const [key,name] of facts) {
      const row = body.insertRow();
      row.dataset.nutrient = key;
      const title = node("th","",name);
      title.scope = "row";
      row.append(title);
      cells[key] = {title};
      for (const [col] of columns) {
        const td = cells[key][col] = row.insertCell();
        td.dataset.column = col;
      }
    }
    function update(res) {
      const total = res.total;
      const partial = total.gi != null && total.gl == null;
      const applicable = total.carbs > 0 && total.gi != null;
      cells.gi.title.textContent = partial ? "ГИ учтённой части" : applicable ? "ГИ аналога" : "Гликемический индекс (ГИ)";
      cells.gl.title.textContent = partial ? "Учтённая ГН" : applicable ? "ГН по аналогу" : "Гликемическая нагрузка (ГН)";
      for (const [col,name] of columns) {
        const values = res[col];
        const amount = col !== "per100g" && values?.grams != null ? weight(values.grams) : "";
        headings[col].replaceChildren(name);
        if (amount) headings[col].append(node("span","",amount));
        for (const [key] of facts) {
          const value = !values ? null : key === "gi" ? total.gi :
            key === "gl" && partial ? values.glKnown : values[key];
          cells[key][col].textContent = textFor(key, value);
        }
      }
      current = res;
      const noYield = !res.per100g;
      controls.firstChild.disabled = noYield;
      if (noYield && table.dataset.column === "per100g") choose("perServing");
      else announce();
    }
    return {controls,table,update};
  }

  function describeGi(profile, result, target) {
    const {total} = result;
    target.replaceChildren();
    if (total.carbs === 0) {
      target.append("По данным образца усвояемых углеводов нет. ГИ неприменим, расчётная ГН равна нулю.");
    } else if (total.gi == null) {
      target.append("Для этого состава нет подтверждённого ГИ. Рассчитать ГН нельзя.");
      if (profile.compare) {
        target.append(" Для сравнения доступно измерение при другой обработке. В расчёт оно не входит.", giLink(profile.compare));
      }
    } else {
      const known = profile.parts.filter((p,i) => p.gi && result.rows[i].carbs > 0);
      if (total.gl == null) {
        const percent = total.giCoverage * 100;
        target.append("Данные ГИ есть для " + (percent >= 99.95 ? "более 99,9" : fmt(percent)) +
          "% усвояемых углеводов. Показана только их нагрузка. ГИ и ГН всей смеси неизвестны.");
      } else {
        target.append("Гликемический индекс (ГИ) измерен у аналога. Гликемическая нагрузка (ГН) зависит от веса порции. У домашней заготовки показатели могут отличаться.");
      }
      for (const name of new Set(known.map(p=>p.gi))) target.append(giLink(name));
    }
  }

  function render(recipe) {
    const options = profiles[recipe.id];
    const section = node("details","jr-nutrition");
    const summary = node("summary");
    const preview = node("span","cn-preview");
    summary.append(node("strong","","Пищевая ценность"), preview);
    section.append(summary);
    const inner = node("div","cn-inner");
    const form = node("div","cn-form");
    const workspace = node("div","cn-workspace");
    const basis = node("p","cn-basis");
    const note = node("p","cn-note");
    const fields = node("div","cn-fields");
    const feedback = node("p","cn-error");
    feedback.id = recipe.id + "-cn-error";
    feedback.setAttribute("role","status");
    const caution = node("p","cn-method");
    const status = node("p","visually-hidden");
    status.setAttribute("role","status");
    status.setAttribute("aria-atomic","true");
    const details = node("div","cn-details");
    const output = node("div","cn-output");
    const explanation = node("div","cn-explanation");
    const glycemic = node("div","cn-gi");
    const other = node("p","cn-variation");
    const {controls,table,update} = buildTable(status);
    output.append(controls,table);
    explanation.append(glycemic, other);
    const drafts = new Map();
    const inputs = new Map();
    let selected = 0, info;
    const variant = node("select","cn-variant");
    if (options.length > 1) {
      const label = node("label","cn-choice","Вариант расчёта");
      options.forEach((p,i)=>variant.add(new Option(p.label, String(i))));
      variant.addEventListener("change",()=>{
        const previous = selected;
        const previousData = drafts.get(previous);
        selected = Number(variant.value);
        if (!drafts.has(selected) && previousData) {
          const values = {servings:previousData.servings};
          if (!options[previous].batch && !options[selected].batch) Object.assign(values,previousData);
          drafts.set(selected, values);
        }
        draw();
      });
      label.append(variant);
      inner.append(label);
    }
    const reset = button("Сбросить расчёт",()=>{
      drafts.delete(selected);
      draw();
      status.textContent = "Расчёт сброшен. " + status.textContent;
      const first = inputs.get("p0");
      first.focus({preventScroll:true});
      first.scrollIntoView({block:"center"});
    });
    reset.className = "cn-reset";
    form.append(fields,feedback,caution,reset,status);
    workspace.append(form,output);
    inner.append(basis,note,workspace,explanation,details);
    section.append(inner);

    function field(key, label, initial, optional = false) {
      const input = node("input");
      const wrap = node("label","",label);
      const integer = key === "servings";
      input.type = "text";
      input.inputMode = integer ? "numeric" : "decimal";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.dataset.field = key;
      input.value = drafts.get(selected)?.[key] ?? (initial == null ? "" : String(initial).replace(".",","));
      if (!optional) input.required = true;
      if (initial == null) input.placeholder = optional ? "Если известен" : "Взвесьте";
      input.setAttribute("aria-describedby",feedback.id);
      wrap.append(input);
      fields.append(wrap);
      inputs.set(key,input);
    }
    function draw() {
      const p = options[selected];
      fields.replaceChildren();
      inputs.clear();
      basis.textContent = p.basis + (p.batch || p.raw ? "." : ". Ориентир по USDA.");
      note.textContent = [p.note, p.parts[1]?.optional ?
        "Оставьте 0 г, если не едите заливку." : ""].filter(Boolean).join(" ");
      note.hidden = !note.textContent;
      p.parts.forEach((x,i)=>{
        if (!p.ratio || i === 0) field("p" + i,x.label + ", г",x.amount,x.optional);
      });
      if (p.batch || p.raw) field("yieldGrams","Вес готовой партии, г",null,true);
      field("servings","Порций",1);
      info = sources(p);
      details.replaceChildren(info);
      refresh();
    }
    function refresh() {
      const p = options[selected];
      const data = Object.fromEntries([...inputs].map(([key,v])=>[key,v.value]));
      const res = calculate(p,data);
      drafts.set(selected,data);
      const {errors,missing,total} = res;
      for (const [key,field] of inputs) field.setAttribute("aria-invalid",String(errors.includes(key)));
      feedback.textContent = res.reason === "yield" ?
        "Выход меньше массы питательных веществ. Проверьте вес всей партии в граммах и исключите несъеденные остатки." :
        errors.length ? errors.includes("servings") ?
        "Укажите целое число порций от 1 до 10 000." :
        "Проверьте вес. Введите до 1 000 000 г, не более трёх знаков после запятой. Ноль допустим только для необязательной заливки." :
        missing.length ? "Заполните поле «" + inputs.get(missing[0]).parentNode.firstChild.textContent + "»." : "";
      feedback.hidden = !feedback.textContent;
      output.hidden = explanation.hidden = !total;
      const messages = [];
      if (p.batch || res.hasYield) {
        messages.push("Вес для расчёта не меняет рецепт. Укажите всю съедобную партию без тары. Потери при нагревании не измерены.");
        if (total && !res.per100g) messages.push("Чтобы увидеть значения на 100 г, взвесьте готовую партию.");
      }
      if (res.raw) messages.push("Пока выход не указан, значения относятся к сырой закладке.");
      if (p.raw && res.hasYield) messages.push("Оценка по сырью и выходу предполагает, что все нутриенты остались в партии. При очистке и сливе часть теряется.");
      caution.textContent = messages.join(" ");
      caution.hidden = !messages.length;
      info.querySelectorAll(".cn-contribution").forEach((el,i)=>{
        const row = res.rows?.[i];
        el.textContent = row ? " · " + weight(row.grams) + " · " + textFor("kcal",row.kcal) : "";
      });
      if (!total) {
        preview.textContent = feedback.textContent;
        status.textContent = "";
        return;
      }
      const basisTitle = res.raw ? "сырья" : p.batch || res.hasYield ? "по выходу" : "по USDA";
      preview.textContent = res.per100g ? textFor("kcal",res.per100g.kcal) + " на 100 г " + basisTitle :
        textFor("kcal",total.kcal) + " на всю партию";
      update(res);
      describeGi(p,res,glycemic);
      other.textContent = [
        total.sugars == null ? "Для этого состава в USDA нет полных данных о сахарах." : "",
        res.inconsistent ? "В USDA сахара и клетчатку определяют отдельно, а общие углеводы — по разности. Поэтому в одном из образцов сумма сахаров и клетчатки превышает общие углеводы. Значения сохранены как в источнике." : ""
      ].filter(Boolean).join(" ");
      other.hidden = !other.textContent;

    }
    fields.addEventListener("input",refresh);
    draw();
    return section;
  }
  return {render};
})();
