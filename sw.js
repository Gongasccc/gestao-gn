// Service worker do Nós.
// Estratégia: rede primeiro (para receber sempre a versão mais recente) e cache como reserva offline.
const CACHE = 'ninho-shell-v40';
const SHELL = ['./', 'index.html', 'manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Só ficheiros da própria app (o Firebase tem a sua própria cache offline).
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    // 'no-cache': pergunta sempre ao servidor se há versão nova (sem isto o browser podia usar
    // ficheiros com até 10 minutos depois de uma atualização no GitHub Pages).
    fetch(request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('index.html'))),
  );
});

// Push (Firebase Cloud Messaging, mensagens só com dados): mostra sempre uma notificação
// (o iPhone exige-o). O tag é o mesmo da notificação local, por isso não aparece repetida.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { data: { texto: event.data?.text() || '' } }; }
  const dados = d.data || {};
  const n = d.notification || {};
  const titulo = dados.titulo || n.title || 'Nós';
  const corpo = dados.texto || n.body || 'Tens uma notificação nova.';
  event.waitUntil(self.registration.showNotification(titulo, {
    body: corpo,
    icon: 'assets/brand/nos-192.png',
    badge: 'assets/brand/nos-192.png',
    tag: dados.tag || undefined,
    data: { page: dados.page || 'menu-notificacoes' },
  }));
});

// Tocar numa notificação abre (ou foca) a app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const page = event.notification.data?.page;
      const open = list.find((c) => 'focus' in c);
      if (open) {
        if (page) open.postMessage({ type: 'navigate', page });
        return open.focus();
      }
      return self.clients.openWindow(page ? `./#${page}` : './');
    }),
  );
});
