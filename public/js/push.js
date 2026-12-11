// ============================================================
//  NOTIFICACIONES PUSH
// ============================================================
// Portado del componente que ya funciona en Sepelio Fleet. Los casos raros de
// acá no son hipótesis: son los que aparecieron allá.
//
// Cómo funciona: el navegador pide permiso, se suscribe contra el servicio de
// push de su fabricante y devuelve un endpoint propio de ESE dispositivo. Lo
// guardamos y la Edge Function `notificar` manda el aviso cifrado a cada uno.
// Por eso activar en el teléfono no activa en la computadora: son dos altas.

import { sb } from './db.js';
import { VAPID_PUBLIC_KEY } from './config.js';

export const soportado = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const esIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** ¿La abrieron desde el ícono de la pantalla de inicio y no desde el navegador? */
export const instalada = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Descripción corta para reconocer el dispositivo en la lista. Sin datos personales. */
function describirDispositivo() {
  const ua = navigator.userAgent;
  const so = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Otro';
  const nav = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : 'Navegador';
  return `${so} · ${nav}`;
}

/** La clave VAPID viaja en base64url; `subscribe` la quiere en bytes. */
function claveABytes(b64) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/**
 * Una suscripción queda atada a la clave VAPID con la que se creó. Si el par
 * se regeneró, la vieja ya no sirve y hay que rehacerla, o los avisos se
 * mandan a un endpoint que los rechaza para siempre.
 */
function mismaClave(sub, clave) {
  const actual = sub.options?.applicationServerKey;
  if (!actual) return false;
  const a = new Uint8Array(actual);
  return a.length === clave.length && a.every((x, i) => x === clave[i]);
}

const guardar = (sub) => {
  const j = sub.toJSON();
  return sb.rpc('registrar_suscripcion_push', {
    p_endpoint: j.endpoint,
    p_p256dh: j.keys.p256dh,
    p_auth: j.keys.auth,
    p_dispositivo: describirDispositivo(),
  });
};

/**
 * Qué mostrarle a esta persona en este dispositivo:
 *   sin_config    · falta la clave VAPID
 *   sin_soporte   · el navegador no puede
 *   ios_instalar  · iPhone sin agregar a la pantalla de inicio (iOS 16.4+ lo exige)
 *   bloqueadas    · dijo que no, y el navegador no vuelve a preguntar
 *   inactivas     · se pueden activar
 *   activas       · ya llegan
 */
export async function estadoPush() {
  if (!VAPID_PUBLIC_KEY) return 'sin_config';
  if (!soportado()) return esIOS() && !instalada() ? 'ios_instalar' : 'sin_soporte';
  if (Notification.permission === 'denied') return 'bloqueadas';

  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted') {
    // Se reafirma para quien tiene la sesión abierta ahora. En la computadora
    // del local la app pasa de mano en mano: sin esto, el dispositivo le
    // seguiría avisando a quien lo usó la semana pasada.
    // Con try/catch y no con .catch(): lo que devuelve sb.rpc() tiene then pero
    // no catch, no es una promesa. Escrito con .catch esto tiraba un TypeError
    // acá mismo, justo cuando las notificaciones SÍ estaban activas, y el
    // panel terminaba diciendo que el navegador no podía mostrarlas.
    try { await guardar(sub); } catch { /* reafirmar es un lujo, no un requisito */ }
    return 'activas';
  }
  return 'inactivas';
}

export async function activar() {
  if (!VAPID_PUBLIC_KEY) return { ok: false, error: 'Faltan las claves de notificaciones.' };
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') {
      return {
        ok: false,
        error: permiso === 'denied'
          ? 'Las bloqueaste. Para recibirlas, permitilas en los ajustes del navegador.'
          : 'Quedaron sin activar.',
      };
    }

    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const clave = claveABytes(VAPID_PUBLIC_KEY);

    let sub = await reg.pushManager.getSubscription();
    if (sub && !mismaClave(sub, clave)) { await sub.unsubscribe(); sub = null; }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });

    const { error } = await guardar(sub);
    if (error) {
      // Si no se pudo guardar, la suscripción del navegador quedaría huérfana:
      // el celular esperando avisos que nadie sabe mandarle.
      await sub.unsubscribe();
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: 'No se pudieron activar. Revisá que el navegador tenga permiso para mostrar notificaciones.',
    };
  }
}

export async function desactivar() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return { ok: true };
  await sb.rpc('quitar_suscripcion_push', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
  return { ok: true };
}

// ------------------------------------------------------------
//  ENVÍO
// ------------------------------------------------------------
/**
 * Le pide a la Edge Function que mande un aviso.
 *
 * Nunca rompe lo que el usuario estaba haciendo: si el aviso falla, el cambio
 * de turno ya quedó guardado igual y lo único que se pierde es la
 * notificación. Por eso no se espera la respuesta ni se propaga el error.
 *
 * El cuerpo lleva ids, no textos: el texto lo arma la función leyendo la base.
 */
export function avisar(cuerpo) {
  sb.functions.invoke('notificar', { body: cuerpo })
    .then(({ data, error }) => {
      if (error || data?.error) console.warn('No se pudo avisar:', error || data.error);
    })
    .catch((e) => console.warn('No se pudo avisar:', e));
}

/** El botón "Enviar una prueba": acá sí interesa saber si llegó. */
export async function probar(variante = '') {
  const { data, error } = await sb.functions.invoke('notificar', {
    body: { tipo: 'prueba', variante },
  });
  if (error || data?.error) {
    return { ok: false, error: data?.error || 'No se pudo enviar la prueba.' };
  }
  if (!data?.enviadas) {
    return { ok: false, error: 'No hay ningún dispositivo activo para tu usuario.' };
  }
  return { ok: true };
}
