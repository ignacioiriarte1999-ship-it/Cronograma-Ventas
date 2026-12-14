// ============================================================
//  SERVICE WORKER
// ============================================================
// Cachea sólo lo estático y propio: el HTML, el CSS, los módulos y los
// íconos. Nada de Supabase.
//
// Eso último no es una preferencia, es la regla que hace que esto sea seguro.
// Las respuestas de Supabase llevan turnos, perfiles y sesiones: guardarlas en
// una caché del navegador significaría que el siguiente que abra la app en ese
// equipo vea los datos del anterior, y que un cambio del admin no llegue nunca.
// Como Supabase vive en otro origen, alcanza con no tocar nada que no sea del
// propio sitio.

const VERSION = 'cronogramas-v10';

// El armazón mínimo para que la app arranque. Las dependencias que vienen de
// esm.sh quedan afuera a propósito: son de otro origen y cambian solas.
const ESTATICOS = [
  '/',
  '/index.html',
  '/css/styles.css',
  '/manifest.webmanifest',
  '/iconos/icono-192.png',
  '/iconos/icono-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(
    caches.open(VERSION)
      // Si alguno falla, que no se caiga la instalación entera.
      .then((c) => Promise.allSettled(ESTATICOS.map((u) => c.add(u))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Otro origen —Supabase, esm.sh, la API de feriados— pasa de largo sin que
  // el service worker lo toque.
  if (url.origin !== self.location.origin) return;

  // Todo lo propio va primero a la red, y la caché queda sólo como respaldo
  // para cuando no hay conexión.
  //
  // La tentación es servir el CSS y los módulos desde la caché, que es más
  // rápido. El problema es que el HTML sí tiene que ir a la red —si no, un
  // deploy no se vería nunca— y entonces queda la peor combinación posible:
  // index.html nuevo pidiendo módulos viejos. Los archivos no llevan hash en
  // el nombre, así que nada avisaría del desfasaje. Esta app necesita red
  // igual para hablar con Supabase: ahorrarse un viaje no vale ese riesgo.
  ev.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp.ok) {
          const copia = resp.clone();
          caches.open(VERSION).then((c) => c.put(req, copia));
        }
        return resp;
      })
      .catch(() => caches.match(req).then(
        (r) => r || (req.mode === 'navigate' ? caches.match('/index.html') : undefined),
      )),
  );
});

// ============================================================
//  NOTIFICACIONES
// ============================================================
// El contenido lo arma la Edge Function `notificar` (supabase/functions).
// Claves de una letra porque el payload viaja cifrado y con límite de tamaño:
//   t = título, b = texto, u = ruta a abrir, g = id del aviso.
self.addEventListener('push', (ev) => {
  let d = {};
  try {
    d = ev.data ? ev.data.json() : {};
  } catch {
    d = { t: ev.data ? ev.data.text() : '' };
  }
  // Si la app está abierta en alguna pestaña, se le avisa para que el número
  // de la bandeja se actualice solo. Es un mensaje sin contenido: el texto del
  // aviso ya lo tiene el servidor, y la app lo lee de ahí.
  const avisarALaApp = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((cs) => cs.forEach((c) => c.postMessage({ tipo: 'aviso' })))
    .catch(() => undefined);

  ev.waitUntil(Promise.all([
    avisarALaApp,
    self.registration.showNotification(d.t || 'Cronogramas', {
      body: d.b || '',
      icon: '/iconos/icono-192.png',
      // El mismo aviso no se muestra dos veces: si al admin le llegan tres
      // cambios del mismo pedido, el último reemplaza al anterior.
      tag: d.g || undefined,
      lang: 'es-AR',
      data: {
        url: typeof d.u === 'string' && d.u.startsWith('/') && !d.u.startsWith('//') ? d.u : '/',
      },
    }),
  ]));
});

// Al tocarla: abre la app, reusando la ventana que ya esté abierta.
self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const destino = new URL((ev.notification.data && ev.notification.data.url) || '/', self.location.origin);
  if (destino.origin !== self.location.origin) return;
  ev.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const v of ventanas) {
        if (new URL(v.url).origin === self.location.origin && 'focus' in v) {
          await v.focus();
          if ('navigate' in v) await v.navigate(destino.href).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(destino.href);
    })(),
  );
});
