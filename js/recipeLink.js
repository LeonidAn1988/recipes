// Генерируется командой node tools/build_recipe_photo_reader.cjs. Здесь вручную не редактировать.
(() => {
"use strict";
// Внешняя страница остаётся строкой. Не создаём DOM и не загружаем картинки,
// вложенные документы и скрипты. Вывод предназначен для value или textContent.
const { recipeFromHtml, recipeFromUrl } = (() => {
  const maxBytes = 2 * 1024 * 1024;
  const maxChars = 16000;
  const tip = "Скопируйте название, продукты и шаги со страницы и вставьте их как текст.";
  class ReadError extends Error {
    constructor(message) { super(message + " " + tip); }
  }
  const tooLarge = () => new ReadError("Страница слишком большая.");
  const entities = {
    nbsp:" ", thinsp:" ", amp:"&", lt:"<", gt:">", quot:'"', apos:"'",
    ndash:"–", mdash:"—", frac12:"½", frac14:"¼", frac34:"¾",
    laquo:"«", raquo:"»", deg:"°"
  };
  function plain(value) {
    if (typeof value !== "string") return "";
    return value.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z][a-z\d]{1,8});/gi, (whole, entity) => {
      if (entity[0] !== "#") return entities[entity.toLowerCase()] ?? whole;
      const code = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    }).replace(/<\/?\s*(?:br|p|li|div)\b[^<>]*>/gi, "\n")
      .replace(/<[^<>]*>/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim();
  }
  const line = text => text.replace(/\s+/g, " ").trim();
  const list = v => Array.isArray(v) ? v : [v];
  function portions(value) {
    for (const raw of list(value)) {
      const match = String(typeof raw === "number" ? raw : plain(raw))
        .match(/^([1-9]\d{0,2})(?:\s*(?:порци(?:я|и|й)|персон[ыа]?|человек(?:а)?|servings?))?$/i);
      if (!match) continue;
      const n = Number(match[1]), last = n % 10;
      const ending = n % 100 >= 11 && n % 100 <= 14 ? "й" : last === 1 ? "я" : last >= 2 && last <= 4 ? "и" : "й";
      return n + " порци" + ending;
    }
    return "";
  }
  function instructions(value, out, depth = 0) {
    if (depth > 12) throw new ReadError("Не удалось разделить шаги.");
    for (const item of list(value)) {
      if (!item) continue;
      if (item.itemListElement || Array.isArray(item)) {
        instructions(item.itemListElement || item, out, depth + 1);
        continue;
      }
      const text = plain(typeof item === "string" ? item : item.text || item.name);
      for (const step of text.split("\n")) {
        const action = line(step).replace(/^(?:шаг\s*)?\d{1,3}[.):]\s+/i, "");
        if (action) out.push(action);
      }
    }
  }
  function recipeText(recipe) {
    const products = list(recipe.recipeIngredient ?? recipe.ingredients)
      .flatMap(v => plain(v).split("\n")).map(line).filter(Boolean);
    if (!products.length) return "";
    const steps = [];
    instructions(recipe.recipeInstructions, steps);
    const title = line(plain(recipe.name));
    const result = [/\d|,/.test(title) ? "Название: " + title : title, portions(recipe.recipeYield), "Ингредиенты", ...products,
      steps.length ? "Как готовить" : "", ...steps.map((s, i) => (i + 1) + ". " + s)]
      .filter(Boolean).join("\n");
    if (result.length > maxChars) throw new ReadError("Рецепт слишком длинный.");
    return result;
  }
  function collect(value, recipes, depth = 0) {
    if (!value || typeof value !== "object" || depth > 12) return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item, recipes, depth + 1);
      return;
    }
    if (list(value["@type"]).some(t => typeof t === "string" && /^(?:https?:\/\/schema\.org\/)?Recipe$/i.test(t))) {
      const text = recipeText(value);
      if (text) recipes.add(text);
      if (recipes.size > 1) throw new ReadError("На странице несколько рецептов. Выберите один.");
      return;
    }
    for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
      collect(value[key], recipes, depth + 1);
    }
  }
  function recipeFromHtml(html) {
    if (typeof html !== "string") throw new ReadError("Нужна страница с рецептом.");
    if (html.length > maxBytes) throw tooLarge();
    const recipes = new Set();
    const open = /<!--|<script\b([^<>]{0,2048})>/gi;
    const close = /<\/script\s*>/gi;
    let tag;
    while ((tag = open.exec(html))) {
      if (tag[0] === "<!--") {
        const end = html.indexOf("-->", open.lastIndex);
        if (end < 0) break;
        open.lastIndex = end + 3;
        continue;
      }
      const begin = close.lastIndex = open.lastIndex;
      const end = close.exec(html);
      if (!end) break;
      open.lastIndex = close.lastIndex;
      if (!/\stype\s*=\s*["']?\s*application\/ld\+json(?=$|[\s"';])/i.test(tag[1])) continue;
      let data;
      try { data = JSON.parse(html.slice(begin, end.index).trim()); }
      catch { continue; } // Другой блок на той же странице может быть исправным.
      collect(data, recipes);
    }
    if (!recipes.size) throw new ReadError("Не удалось найти список продуктов на странице.");
    return recipes.values().next().value;
  }
  function publicUrl(raw) {
    const error = new ReadError("Нужна ссылка на общедоступный сайт с https:// в начале.");
    const source = typeof raw === "string" ? raw.trim() : "";
    if (source.length > 4096 || !/^https:\/\/[^/@?#\\]+(?:[/?#]|$)/i.test(source) || /[\s\\\u0000-\u001f]/.test(source)) throw error;
    let url;
    try { url = new URL(source); } catch { throw error; }
    // URL приводит числовые формы IP к единому виду. Прямые IP, одноуровневые
    // имена и локальные зоны не принимаем. DNS остаётся в ведении браузера.
    const host = url.hostname.replace(/\.$/, "");
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(host) ||
        /\.(?:localhost|local|localdomain|internal|lan|home|arpa|intranet|corp|localnet)$/i.test(host)) throw error;
    url.hash = "";
    return url.href;
  }
  async function recipeFromUrl(input, {signal} = {}) {
    const url = publicUrl(input);
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (signal?.aborted) throw new DOMException("Чтение отменено", "AbortError");
    signal?.addEventListener("abort", stop, {once:true});
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      /* READER-NET-BEGIN */
      const response = await fetch(url, {
        mode:"cors", credentials:"omit", cache:"no-store", redirect:"error",
        referrer:"", referrerPolicy:"no-referrer", signal:controller.signal
      });
      if (!response.ok || response.redirected) throw new ReadError("Сайт не открыл страницу.");
      const type = response.headers.get("content-type") || "";
      if (!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(type)) throw new ReadError("Нужна страница с рецептом.");
      if (Number(response.headers.get("content-length")) > maxBytes) throw tooLarge();
      const reader = response.body.getReader();
      const charset = type.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] || "utf-8";
      const decoder = new TextDecoder(charset, {fatal:true});
      let size = 0, html = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) throw tooLarge();
        html += decoder.decode(value, {stream:true});
      }
      return recipeFromHtml(html + decoder.decode());
      /* READER-NET-END */
    } catch (error) {
      if (signal?.aborted) throw new DOMException("Чтение отменено", "AbortError");
      if (error instanceof ReadError) throw error;
      if (controller.signal.aborted) throw new ReadError("Сайт долго не отвечает.");
      throw new ReadError("Не удалось прочитать страницу. Возможно, сайт ограничил доступ.");
    } finally {
      signal?.removeEventListener("abort", stop);
      clearTimeout(timer);
      controller.abort();
    }
  }
  return {recipeFromHtml, recipeFromUrl};
})();

window.recipeLink = Object.freeze({fromHtml:recipeFromHtml, fromUrl:recipeFromUrl});
})();
