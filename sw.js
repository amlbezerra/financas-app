// Guarda os arquivos do app para abrir rápido. Os dados sempre vêm do Supabase.
const VERSAO = "financas-v15";
const ARQUIVOS = ["./", "index.html", "style.css", "app.js", "logica.js", "config.js", "dados.js", "ui.js", "lancar.js", "detalhe.js",
  "leitura.js", "tela-inicio.js", "tela-gastos.js", "tela-orcamento.js", "tela-revisar.js", "tela-mais.js",
  "tela-importar.js", "tela-config.js", "tela-investimentos.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Mostra o que está guardado e atualiza em segundo plano (só arquivos do próprio app)
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSAO).then(async (cache) => {
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    const rede = fetch(e.request, { cache: "no-cache" }).then((r) => {
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    }).catch(() => guardado);
    return guardado || rede;
  }));
});
