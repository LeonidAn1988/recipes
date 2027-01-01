// Пошаговый режим оставляет те же поля и один черновик с обычной формой.
const recipeEntry = (() => {
  let step = -1, restoreStep;
  function guide() {
    const form = el("recipeForm"), modal = el("recipeModal");
    const groups = [...form.querySelectorAll(".recipe-basics, fieldset.recipe-section")];
    const headings = ["Название и категория", "Ингредиенты", "Приготовление"];
    const actions = ["К продуктам", "К шагам", "К проверке"];
    const submit = form.querySelector('button[type="submit"]');
    restoreStep = i => show(i,false);
    function show(i, focus = true) {
      step = i;
      const active = step >= 0;
      form.toggleAttribute("data-guided",active);
      groups.forEach((g,n) => {g.hidden = active && step !== n;});
      for (const id of ["guideHeader","guideNext","guideBack"]) el(id).hidden = !active;
      el("cancelModalBtn").hidden = submit.hidden = active;
      if (active) {
        el("guideTitle").textContent = `Шаг ${i+1} из ${groups.length}. ${headings[i]}`;
        el("guideNext").textContent = actions[i];
        el("guideBack").textContent = step ? "Назад" : "К форме";
      }
      if (!focus) return;
      if (modal.dataset.dirty) recipeDraft.schedule();
      const title = active ? el("guideTitle") : modal.querySelector(".modal-content");
      title.focus({preventScroll:true});
      modal.querySelector(".modal-content").scrollTop = 0;
    }
    function next() {
      const current = groups[step];
      if (!current) return;
      for (const [field,issue] of recipeFormIssues()) {
        if (!current.contains(field) || issue.advice) continue;
        field.dataset.visited = "1";
        showRecipeFeedback(field,issue);
        focusRecipeField(field);
        return;
      }
      if (step < groups.length-1) return show(step+1);
      show(-1);
      validateRecipeForm();
      if (!el("recipeFormErrors").classList.contains("hidden")) return;
      const status = el("photoAdded");
      status.textContent = "Проверьте рецепт. По желанию добавьте порции, фото и источник. Затем нажмите «Сохранить».";
      status.tabIndex = -1;
      status.focus({preventScroll:true});
    }
    el("recipeGuide").onclick = () => {
      if (el("recipeId").value) return;
      show(0);
    };
    el("guideBack").onclick = () => show(step-1);
    el("guideExit").onclick = () => show(-1);
    el("guideNext").onclick = next;
    form.addEventListener("keydown",event=>{
      if (step!==0 || event.key!=="Enter" || event.isComposing || event.defaultPrevented) return;
      if (event.target!==el("formTitle") && event.target!==el("formCategory")) return;
      event.preventDefault();
      if (event.target===el("formTitle") && !el("formCategory").value) focusRecipeField(el("formCategory"));
      else next();
    });
    form.addEventListener("submit",event=>{
      if (step<0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      next();
    },true);
    new MutationObserver(()=>{
      if (modal.classList.contains("hidden") && step>=0) show(-1,false);
    }).observe(modal,{attributes:true,attributeFilter:["class"]});
  }

  // Диктовка всегда запускается явным нажатием. Текст можно проверить и
  // исправить до разбора. Не запрашиваем микрофон при открытии или повторе.
  function dictation(available) {
    const raw=el("photoRaw"), button=el("photoVoice"), status=el("photoHearing");
    const api=available && (window.SpeechRecognition || window.webkitSpeechRecognition);
    const fallback="Нажмите в поле текста и выберите микрофон на клавиатуре или напечатайте рецепт.";
    el("photoMicHint").textContent=api ?
      "При диктовке браузер может передавать речь своей службе распознавания. Говорите «точка» между фразами." : fallback;
    button.hidden=!api;
    let active=null, timer;
    function finish(note) {
      clearTimeout(timer);
      active=null;
      raw.readOnly=false;
      el("photoParse").disabled=el("photoTextExample").disabled=false;
      button.textContent="Диктовать";
      status.textContent=note;
    }
    function cancel() {
      const old=active;
      finish("");
      try { old?.abort(); } catch {}
    }
    button.onclick=()=>{
      if (active) {
        const job=active;
        try {
          job.stop();
          if (job===active) timer=setTimeout(()=>{if(job===active)cancel();},4000);
        } catch { cancel(); }
        return;
      }
      if (!api) return;
      try {
        const job=active=new api();
        job.lang="ru-RU";
        job.continuous=true;
        job.interimResults=false;
        const seen=new Set();
        job.onresult=e=>{
          if (active!==job) return;
          for(let i=e.resultIndex||0;i<e.results.length;i++) {
            const result=e.results[i];
            if (!result.isFinal || seen.has(i)) continue;
            const phrase=result[0].transcript.trim();
            if (!phrase) continue;
            const text=[raw.value.trim(),phrase].filter(Boolean).join("\n");
            if (text.length>raw.maxLength) {
              cancel();
              status.textContent="Последняя фраза не поместилась. Сократите текст.";
              return;
            }
            seen.add(i);
            raw.value=text;
            raw.dispatchEvent(new Event("input",{bubbles:true}));
            raw.scrollTop=raw.scrollHeight;
          }
        };
        job.onerror=()=>{ if (active===job) finish("Диктовка прервалась. "+fallback); };
        job.onend=()=>{ if (active===job) finish(raw.value.trim()?"Проверьте текст и нажмите «Разобрать текст».":fallback); };
        raw.readOnly=true;
        el("photoParse").disabled=el("photoTextExample").disabled=true;
        button.textContent="Остановить";
        status.textContent="Слушаю. Скажите название, продукты и шаги.";
        job.start();
      } catch { finish("Не удалось включить диктовку. "+fallback); }
    };
    return cancel;
  }
  return {guide,dictation,step:()=>step,restoreStep:i=>restoreStep(i)};
})();

