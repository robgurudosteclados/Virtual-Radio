// ============================================================
// AURA Micro Hi-Fi System XR-9 — service worker (offline)
// ============================================================

const CACHE_NAME = 'aura-radio-v1';

// Arquivos do "app shell" — tudo que o app precisa pra abrir sem internet.
// (As músicas em si NUNCA passam pelo service worker: elas são lidas
// diretamente do celular via seletor de arquivos, então não ocupam cache.)
const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// Instala e guarda o app shell em cache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// Ativa e limpa caches de versões antigas
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// Estratégia: "cache primeiro, com atualização em segundo plano"
// - Arquivos do app shell: respondem instantâneo do cache, e atualizam
//   o cache em segundo plano quando há internet.
// - Qualquer outra coisa (ex: fontes do Google Fonts): tenta rede
//   primeiro, cai pro cache se estiver offline.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;

  if (isSameOrigin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetchPromise = fetch(req).then((networkRes) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(req, networkRes.clone()));
          return networkRes;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    );
  } else {
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(req, networkRes.clone()));
          return networkRes;
        })
        .catch(() => caches.match(req))
    );
  }
});
