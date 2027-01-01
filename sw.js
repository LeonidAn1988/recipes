// deploy.sh обновляет эту версию и метки ресурсов в HTML одновременно.
// При отдельной выкладке версия должна совпадать с ?v= у css/style.css.
const SHELL_VERSION = "20261230190800";
const ROOT = new URL(self.registration.scope);
const INDEX = new URL("index.html", ROOT);
const TRANSFER = new URL("transfer.html", ROOT);
const MANIFEST = new URL("manifest.webmanifest", ROOT);
const SHELL_PREFIX = "recipes-shell:" + ROOT.href + ":";
const SHELL_CACHE = SHELL_PREFIX + SHELL_VERSION;
const IMAGE_CACHE = "recipes-images:" + ROOT.href;

function localPath(url) {
  if (url.origin === ROOT.origin && url.pathname.startsWith(ROOT.pathname)) {
    return url.pathname.slice(ROOT.pathname.length);
  }
  return null;
}

function shellAsset(url) {
  return /^(?:css|js|icons)\//.test(localPath(url) || "");
}

function freshResource(url) {
  return new Request(url, { cache: "reload", mode: "same-origin", redirect: "error" });
}

async function fetchAsset(url) {
  const response = await fetch(freshResource(url));
  const type = response.headers.get("Content-Type") || "";
  const expected = {
    css: /^text\/css\b/i,
    js: /^(?:application|text)\/(?:x-)?(?:java|ecma)script\b/i,
    icons: /^image\//i
  };
  if (!response.ok || !expected[localPath(url).split("/")[0]].test(type)) {
    throw new Error("Не удалось скачать ресурс " + url.pathname);
  }
  return response;
}

async function installShell() {
  // INDEX появляется в кэше последним. Уже сохранённый релиз переиспользуем.
  if (await caches.match(INDEX, { cacheName: SHELL_CACHE }) &&
      await caches.match(TRANSFER, { cacheName: SHELL_CACHE })) return;

  const [page, manifest, migration] = await Promise.all([ROOT, MANIFEST, TRANSFER].map(url => fetch(freshResource(url))));
  if (!page.ok || !manifest.ok || !migration.ok || !migration.headers.get("Content-Type")?.startsWith("text/html")) {
    throw new Error("Не удалось скачать оболочку книги и страницу переноса");
  }

  const html = await page.clone().text() + "\n" + await migration.clone().text();
  const icons = (await manifest.clone().json()).icons || [];
  // Сохраняем URL точно как в HTML, включая раздельные версии CSS и JS.
  const links = html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*(["'])([^"']+)\1/gi);
  const urls = [...Array.from(links, match => match[2]), ...icons.map(icon => icon.src)]
    .map(path => new URL(path, ROOT))
    .filter(shellAsset);
  const stylesheets = urls.filter(url => localPath(url) === "css/style.css");
  if (stylesheets.length < 2 || stylesheets.some(url => url.searchParams.get("v") !== SHELL_VERSION)) {
    throw new Error("Версии HTML и service worker не совпадают");
  }
  if (!urls.some(url => localPath(url) === "js/app.js") || !urls.some(url => localPath(url) === "js/transfer.js")) {
    throw new Error("В оболочке отсутствуют скрипты приложения или переноса");
  }

  const resources = [...new Set(urls.map(url => url.href))].map(url => new URL(url));
  const responses = await Promise.all(resources.map(fetchAsset));
  const cache = await caches.open(SHELL_CACHE);
  try {
    for (const [index, url] of resources.entries()) {
      await cache.put(url, responses[index]);
    }
    await cache.put(MANIFEST, manifest);
    await cache.put(TRANSFER, migration);
    await cache.put(INDEX, page);
  } catch (error) {
    await caches.delete(SHELL_CACHE);
    throw error;
  }
}

self.addEventListener("install", event => event.waitUntil(installShell()));

// Не обновляем открытые формы. Только отдельная страница проверки может
// по явному действию открыть установленную версию, не закрывая другие окна.
self.addEventListener("message", event => {
  const client = event.source;
  if (client?.type !== "window" || client.frameType === "nested" ||
      localPath(new URL(client.url)) !== "update.html") return;
  if (event.data?.type === "book-version") {
    event.ports[0]?.postMessage(SHELL_VERSION);
  } else if (event.data?.type === "open-book" && event.data.version === SHELL_VERSION) {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", event => event.waitUntil((async () => {
  // При ручном переходе оставляем ресурсы ещё открытых окон до следующей
  // обычной активации. Чужие кэши, фото и данные книги не затрагиваем.
  const windows = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
  const usingBook = windows.some(c => ["", "index.html", "transfer.html"].includes(localPath(new URL(c.url))));
  const names = await caches.keys();
  await Promise.all(names
    .filter(name => !usingBook && name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE)
    .map(name => caches.delete(name)));
  await self.clients.claim();
})()));

async function shellResponse(key, request) {
  const hit = await caches.match(key, { cacheName: SHELL_CACHE });
  if (hit) return hit;
  const url = new URL(request.url);
  const version = url.searchParams.get("v");
  if (shellAsset(url) && /^\d{14}$/.test(version) && version !== SHELL_VERSION) {
    const older = await caches.match(request, { cacheName: SHELL_PREFIX + version });
    if (older) return older;
  }
  return fetch(request);
}

function serveImage(event) {
  const { request } = event;
  const network = fetch(request);
  event.waitUntil(network.then(async response => {
    if (response.status !== 200 || response.redirected ||
        !response.headers.get("Content-Type")?.startsWith("image/")) return;
    const copy = response.clone();
    const cache = await caches.open(IMAGE_CACHE);
    await cache.put(request, copy);
  }).catch(() => {}));
  event.respondWith(network.catch(async error => {
    const stored = await caches.match(request, { cacheName: IMAGE_CACHE });
    if (stored) return stored;
    throw error;
  }));
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || request.cache === "no-store" ||
      request.headers.has("Authorization") || request.headers.has("Range")) return;

  const url = new URL(request.url);
  const path = localPath(url);
  if (path === null) return;
  if (request.mode === "navigate" && (path === "" || path === "index.html")) {
    event.respondWith(shellResponse(INDEX, request));
  } else if (request.mode === "navigate" && path === "transfer.html") {
    event.respondWith(shellResponse(TRANSFER, request));
  } else if (shellAsset(url) || url.href === MANIFEST.href) {
    event.respondWith(shellResponse(request, request));
  } else if (request.destination === "image" && path.startsWith("img/") && !url.search) {
    serveImage(event);
  }
});

// Касание уведомления таймера возвращает в книгу.
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const own = list.find(c => c.url.startsWith(self.registration.scope));
    if (own) return own.focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});
