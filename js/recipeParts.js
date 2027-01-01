
// В форме количества привязаны к строкам продуктов. Номер шага нужен только для показа.
const recipeParts = (() => {
  const steps = () => [...el("formSteps").children];
  const items = () => [...el("formIngredients").rows];
  const key = row => row.dataset.portionId;
  const text = row => row.querySelector(".step-text").value.trim();
  const field = (tr, cls) => tr.querySelector(".ing-" + cls);
  const name = tr => field(tr,"product").value.trim();
  const unit = tr => field(tr,"unit").value;
  const total = tr => parseAmount(field(tr,"amount").value);
  const label = (n, u) => u === "по вкусу" ? u : `${formatAmount(n)} ${u}`;
  function setupItem(tr, ing) {
    tr.portions = new Map((ing.stepAmounts || []).map(p => [p.stepId, formatAmount(p.amount, false)]));
    tr.portionUnit = ing.unit;
    tr.portionManual = tr.portions.size > 0;
  }
  function remaining(tr, exclude) {
    const max = total(tr);
    let used = 0;
    for (const [id,value] of tr.portions) {
      if (id !== exclude) used += parseAmount(value) || 0;
    }
    const result = max-used;
    const rounded = Number(result.toFixed(10));
    return Math.abs(result-rounded) <= 32*Number.EPSILON*Math.max(max,used) ? rounded : result;
  }
  function parts(tr) {
    return tr.portions.size ? {stepAmounts:[...tr.portions].map(([stepId,value]) => ({
      stepId, amount:unit(tr)==="по вкусу" ? 0 : parseAmount(value)
    }))} : {};
  }
  function add(row, step) {
    row.dataset.portionId = step.portionId || newId("step");
    row.keepPortionId = !!step.portionId;
    const panel = document.createElement("details");
    panel.className = "step-portions";
    panel.innerHTML = "<summary>Продукты шага</summary><div></div>";
    panel.addEventListener("toggle", () => {
      if(panel.open && !panel.querySelector(".portion-line:focus-within")) renderRow(row);
    });
    row.appendChild(panel);
  }
  function stepData(row) {
    return row.keepPortionId || items().some(tr => tr.portions.has(key(row))) ? {portionId:key(row)} : {};
  }
  function remove(row) {
    for(const tr of items()) {
      tr.portions.delete(key(row));
      tr.portionManual=tr.portions.size>0;
    }
  }
  const has = row => items().some(tr=>tr.portions.has(key(row)));
  function notify(row) {
    row.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function balance() {
    el("partReview")?.remove();
    const hints = [];
    for(const tr of items()) {
      if(!tr.portionManual || !name(tr) || unit(tr)==="по вкусу" || tr.portionUnit!==unit(tr))continue;
      const left = remaining(tr);
      if(left>0) hints.push(`${name(tr)} — осталось ${label(left,unit(tr))}`);
      if(left<0) hints.push(`${name(tr)} — указано лишних ${label(-left,unit(tr))}`);
    }
    const out=el("partBalance");
    out.hidden=!hints.length;
    out.textContent=hints.length ? hints.join(". ")+". Проверьте количества в шагах." : "";
  }
  function updateTitle(row) {
    const selected = items().filter(tr=>tr.portions.has(key(row))).map(tr=>{
      const v = tr.portions.get(key(row));
      const qty = tr.portionUnit==="по вкусу" || positiveAmount(v) ? label(parseAmount(v),tr.portionUnit) : "уточните количество";
      return name(tr)+" · "+qty;
    });
    row.querySelector(".step-portions summary").textContent=selected.length ?
      "Продукты шага · "+selected.join(", ") : "Продукты шага";
  }
  function refresh() {
    for(const row of steps()) {
      updateTitle(row);
      if(row.querySelector(".step-portions").open) renderRow(row);
    }
    balance();
  }
  function renderRow(row, edit) {
    const panel=row.querySelector(".step-portions > div");
    panel.replaceChildren();
    const id=key(row);
    const products=items().filter(tr=>name(tr));
    if(!products.length) panel.textContent="Сначала впишите продукты в разделе «Ингредиенты».";
    for (const tr of products) {
      const current=tr.portions.get(id);
      const u=unit(tr), taste=u==="по вкусу", free=remaining(tr,id);
      const line=document.createElement("div");
      line.className="portion-line";
      const head=document.createElement("strong");
      head.textContent=name(tr);
      line.append(head);
      panel.append(line);
      const note=message=>{
        const span=document.createElement("span");
        span.textContent=message;
        line.append(span);
        return span;
      };
      const button=(caption,click,action)=>{
        const btn=document.createElement("button");
        btn.type="button";
        btn.className="btn btn-secondary";
        btn.textContent=caption;
        btn.dataset.part=action;
        btn.addEventListener("click", click);
        line.append(btn);
        return btn;
      };
      function apply(next) {
        tr.portionManual=next!==null || tr.portions.size>1;
        if(next===null) tr.portions.delete(id);
        else {
          tr.portionUnit=u;
          tr.portions.set(id,next);
        }
        refresh();
        notify(row);
        const focus=panel.children[products.indexOf(tr)]?.querySelector("button") || row.querySelector(".step-portions summary");
        focus.focus({preventScroll:true});
        focus.scrollIntoView({block:"nearest"});
      }
      if(tr.portions.size && tr.portionUnit!==u) {
        note("Раньше было «"+tr.portionUnit+"». Верните единицу или уберите назначения.");
        button("Убрать со всех шагов",()=>{
          if(confirm(`Убрать «${name(tr)}» из всех шагов? Общее количество останется в рецепте.`)) {
            tr.portions.clear();tr.portionUnit=u;apply(null);
          }
        },"clear");
      } else if(!taste && !positiveAmount(field(tr,"amount").value)) {
        button("Указать общее количество",()=>focusRecipeField(field(tr,"amount")),"total");
      } else if(current!==undefined && !taste && (edit===tr || !positiveAmount(current) || remaining(tr)<0)) {
        const labelEl=document.createElement("label");
        labelEl.textContent=`Шаг ${steps().indexOf(row)+1}, ${u}`;
        const input=document.createElement("input");
        input.type="text";
        input.inputMode="decimal";
        input.placeholder="Например, 50";
        input.className="portion-value";
        input.value=current;
        input.setAttribute("aria-label",name(tr)+", "+labelEl.textContent);
        labelEl.append(input);line.append(labelEl);
        const live=note("");
        live.setAttribute("role","status");
        live.className="portion-result";
        const update=()=>{
          tr.portions.set(id,input.value);
          const left=remaining(tr);
          live.textContent=!positiveAmount(input.value) ? `Доступно ${label(Math.max(0,free),u)}` :
            left<0 ? `Уменьшите на ${label(-left,u)}` : left===0?"Использовано всё":`Останется ${label(left,u)}`;
          updateTitle(row);
          balance();
        };
        input.addEventListener("input", update);
        update();
        function commit() {
          if(!positiveAmount(input.value) || remaining(tr)<0) {
            live.textContent=!positiveAmount(input.value)?"Введите число больше нуля.":`Доступно ${label(Math.max(0,free),u)}. Исправьте количество.`;
            input.focus();return;
          }
          apply(input.value);
        }
        input.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();commit();}});
        button("Готово",commit,"done").className="btn btn-primary";
        button("Убрать",()=>apply(null),"remove");
        if(edit===tr) focusRecipeField(input);
      } else if (current!==undefined) {
        note(label(parseAmount(current),u));
        if(!taste) button("Изменить",()=>renderRow(row,tr),"edit");
        button("Убрать",()=>apply(null),"remove");
      } else if(!taste && free<=0) {
        for(const [k,s] of steps().entries()) if(tr.portions.has(key(s))) {
          button(`Шаг ${k+1} · ${label(parseAmount(tr.portions.get(key(s))),u)} · Изменить`,()=>{
            s.querySelector(".step-portions").open=true;
            renderRow(s,tr);
          },"earlier");
        }
      } else {
        const suffix=taste?"По вкусу":`Взять ${free===total(tr)?"все ":""}${label(free,u)}`;
        button(suffix,()=>apply(taste?"0":formatAmount(free,false)),"all");
        if(!taste) button("Указать часть",()=>{
          tr.portionUnit=u; tr.portionManual=true;
          tr.portions.set(id,"");
          renderRow(row,tr);
          notify(row);
        },"part");
      }
    }
  }
  function validate(error) {
    for(const tr of items()) {
      if(!tr.portions.size)continue;
      if(!name(tr))error(field(tr,"product"),"Продукт в шагах","Впишите название продукта или удалите строку.");
      if(unit(tr)!==tr.portionUnit) {
        error(field(tr,"unit"),name(tr),`В шагах указаны «${tr.portionUnit}». Верните эту единицу или уберите продукт из шагов.`);
        continue;
      }
      if(unit(tr)==="по вкусу")continue;
      for(const row of steps()) {
        const raw=tr.portions.get(key(row));
        if(raw===undefined)continue;
        if(!positiveAmount(raw) || remaining(tr)<0) {
          const btn=row.querySelector(".step-portions summary");
          const desc=!positiveAmount(raw)?"Укажите, сколько взять, или нажмите «Убрать».":
            `На ${label(-remaining(tr),unit(tr))} больше общего количества. Измените один из шагов.`;
          error(btn,`${row.querySelector(".step-number").textContent} · ${name(tr)}`,`${name(tr)}. ${desc}`);
        }
      }
    }
  }

  // Сохранение прерываем только при незавершённом ручном распределении.
  // Совпадение названий в тексте само по себе этого вопроса не вызывает.
  function reviewRemainder() {
    el("partReview")?.remove();
    for (const tr of items()) {
      if (!tr.portions.size || unit(tr)==="по вкусу") continue;
      const left = remaining(tr);
      const signature = JSON.stringify([name(tr), unit(tr), total(tr), ...tr.portions]);
      if (!(left>0) || tr.keepRemaining===signature) continue;
      const qty = label(left,unit(tr)).replace(" ","\u00a0");
      const panel = document.createElement("section");
      panel.id = "partReview";
      const title = document.createElement("strong");
      title.textContent = `${name(tr)}. Куда добавить ${qty}?`;
      title.tabIndex = -1;
      const note = document.createElement("p");
      note.textContent = "Выберите вариант и снова нажмите «Сохранить».";
      panel.append(title,note);
      function choice(caption, action) {
        const btn = document.createElement("button");
        btn.type="button";
        btn.className="btn btn-block btn-secondary";
        btn.textContent=caption;
        btn.addEventListener("click",()=>{
          action();
          refresh();
          notify(el("formSteps"));
          const target=el("partBalance");
          target.hidden=false;
          target.textContent=`${name(tr)} · ${caption}. Нажмите «Сохранить».`;
          target.tabIndex=-1;
          target.focus();
          target.scrollIntoView({block:"center"});
        });
        panel.append(btn);
      }
      steps().forEach((row,i)=>{
        if (!text(row)) return;
        const id=key(row);
        const value=(parseAmount(tr.portions.get(id) || "0") || 0)+left;
        const result=formatAmount(Number(value.toPrecision(14)),false);
        const action = text(row).length>60 ? text(row).slice(0,59)+"…" : text(row);
        const detail = tr.portions.has(id) ? `станет ${result}\u00a0${unit(tr)}` : qty;
        choice(`Шаг ${i+1}. ${action} · ${detail}`,()=>tr.portions.set(id,result));
      });
      choice(`Оставить ${qty} только в общем списке`,()=>{ tr.keepRemaining=signature; });
      el("partBalance").after(panel);
      title.focus({preventScroll:true});
      panel.scrollIntoView({block:"start"});
      return false;
    }
    return true;
  }
  return {setupItem,parts,add,stepData,has,refresh,remove,validate,reviewRemainder};
})();
