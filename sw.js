// Troque a versão a cada deploy para forçar a atualização do cache
const CACHE = 'dinheiro-de-pinga-v5';
const FB = 'https://www.gstatic.com/firebasejs/10.13.0/';
const FA = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/';
const ASSETS = [
  './', './index.html', './resumo.js', './manifest.json', './favicon.png', './apple-touch-icon.png',
  './icon-192.png', './icon-512.png', './icon-512-maskable.png',
  FB + 'firebase-app.js', FB + 'firebase-auth.js', FB + 'firebase-firestore.js',
  'https://cdn.jsdelivr.net/npm/sweetalert2@11.26.28/dist/sweetalert2.all.min.js',
  'https://fonts.googleapis.com/css2?family=Barlow:wght@400;600;700&family=Big+Shoulders+Display:wght@800;900&display=swap',
  FA + 'css/all.min.css', FA + 'webfonts/fa-solid-900.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(ASSETS.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // nunca cachear chamadas do Firestore/Auth (dados em tempo real)
  if ((url.hostname.endsWith('googleapis.com') && url.hostname !== 'fonts.googleapis.com') || url.hostname.endsWith('firebaseapp.com')) return;

  // bibliotecas versionadas e fontes/ícones: cache primeiro
  if (url.origin !== location.origin) {
    event.respondWith(
      caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  // arquivos do app: rede primeiro; sem rede, ou se ela travar por 4 s, usa o que está guardado
  // no-cache: confere com o servidor, senão o navegador entrega por 10 min a versão antiga do GitHub Pages
  const daRede = fetch(req, { cache: 'no-cache' }).then((res) => {
    // Wi-Fi com tela de login responde página no lugar do .js: não guarda isso
    const trocado = url.pathname.endsWith('.js') && !(res.headers.get('content-type') || '').includes('javascript');
    if (trocado) throw new Error('resposta que não é o arquivo pedido');
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  const guardado = () => caches.match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
  const demorou = new Promise((ok) => setTimeout(ok, 4000)).then(guardado).then((hit) => hit || daRede);
  event.respondWith(
    Promise.race([daRede, demorou]).catch(() => guardado().then((hit) => hit || Response.error()))
  );
});
