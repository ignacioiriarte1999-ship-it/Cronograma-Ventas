// ============================================================
//  EDGE FUNCTION: ENVÍO DE NOTIFICACIONES PUSH
// ============================================================
// El emisor es el mismo que el de Sepelio Fleet: la librería web-push, el
// mismo payload corto, el mismo manejo de dispositivos vencidos. Allá corre
// sobre Node; acá corre en Deno, que entiende paquetes npm.
//
// Vive en el servidor y no en la app por la clave privada VAPID: es la que
// firma cada envío y le demuestra al servicio de push (Google, Apple,
// Mozilla) que el aviso sale de esta app. En el navegador, cualquiera podría
// leerla y mandar notificaciones en nombre del cronograma.
//
// Qué dice cada aviso NO lo decide quien llama. El cliente manda un id y esta
// función lee de la base lo que pasó de verdad. Si el texto viniera del
// navegador, cualquiera con una sesión podría mandarle a toda la empresa un
// aviso que diga lo que se le ocurra, firmado por la app.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import webpush from 'npm:web-push@3.6.7';

const URL_PROYECTO = Deno.env.get('SUPABASE_URL')!;
const CLAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CLAVE_SERVICIO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const VAPID = {
  subject: Deno.env.get('VAPID_SUBJECT') || 'https://cronograma-ventas.vercel.app',
  publicKey: Deno.env.get('VAPID_PUBLIC_KEY')!,
  privateKey: Deno.env.get('VAPID_PRIVATE_KEY')!,
};

const CABECERAS = 'authorization, apikey, content-type, x-client-info';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': CABECERAS,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

const ROLES_ADMIN = ['admin', 'superadmin'];

// ------------------------------------------------------------
//  EL MENSAJE
// ------------------------------------------------------------
/**
 * Lo que muestra el service worker (public/sw.js). Claves de una letra: el
 * contenido viaja cifrado y con límite de tamaño.
 *   t = título, b = texto, u = ruta a abrir, g = id del aviso.
 */
function armarPayload(m: { titulo: string; cuerpo: string | null; link: string | null; tag: string }) {
  return JSON.stringify({
    t: m.titulo.slice(0, 120),
    b: (m.cuerpo ?? '').slice(0, 400),
    // Sólo rutas propias: un link a otro dominio convertiría el aviso en una
    // puerta de entrada para phishing firmada por la app.
    u: m.link && m.link.startsWith('/') && !m.link.startsWith('//') ? m.link : '/',
    g: m.tag,
  });
}

const TURNO_LARGO: Record<string, string> = { manana: 'mañana', tarde: 'tarde' };

/**
 * "vie 12/12". Las fechas son 'YYYY-MM-DD' sin hora: hay que leerlas en UTC.
 * Con la zona local, un 2026-12-12 en Argentina (UTC-3) se interpreta como
 * las 21:00 del 11 y el aviso nombra el día anterior.
 */
function fechaCorta(iso: string) {
  return new Intl.DateTimeFormat('es-AR', {
    weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`)).replace('.', '');
}

const describirTurno = (fecha: string, turno: string) =>
  `${fechaCorta(fecha)} a la ${TURNO_LARGO[turno] ?? turno}`;

// ------------------------------------------------------------
//  ENVÍO
// ------------------------------------------------------------
/**
 * Manda un aviso a todos los dispositivos de las personas indicadas.
 *
 * Una suscripción muere cuando alguien desinstala la app o limpia los datos
 * del sitio, y el servicio responde 404 o 410. Esa fila ya no sirve: si no se
 * borra, cada envío futuro arrastra un intento condenado a fallar.
 */
async function enviar(
  admin: ReturnType<typeof createClient>,
  perfiles: string[],
  mensaje: { titulo: string; cuerpo: string | null; link: string | null; tag: string },
) {
  const vacio = { enviadas: 0, borradas: 0, fallidas: 0 };
  if (!perfiles.length) return vacio;

  // El historial se escribe acá arriba, antes de saber si hay algún dispositivo
  // al que entregar, y a propósito: el caso donde más sirve es justamente aquel
  // en que el push no llega a ninguna parte —el teléfono apagado, las
  // notificaciones sin activar, el permiso denegado—, porque es el único rastro
  // que le queda a la persona de que se le avisó.
  //
  // El tipo sale del tag, que ya lo codifica ('turno-12', 'pedido-3'), así no
  // hay que repetirlo en cada punto de envío y no se pueden desincronizar.
  const { error: errAviso } = await admin.from('avisos').insert(
    perfiles.map((perfil_id) => ({
      perfil_id,
      tipo: mensaje.tag.split('-')[0],
      titulo: mensaje.titulo,
      cuerpo: mensaje.cuerpo,
      link: mensaje.link,
    })),
  );
  // Si el historial falla, el aviso se manda igual: quedarse sin registro es
  // molesto, no avisar es peor.
  if (errAviso) console.error('No se pudo guardar el historial:', errAviso.message);

  const { data: subs, error } = await admin
    .from('suscripciones_push')
    .select('id, endpoint, p256dh, auth')
    .in('perfil_id', perfiles);
  if (error) throw new Error(`No se pudieron leer las suscripciones: ${error.message}`);
  if (!subs?.length) return vacio;

  const payload = armarPayload(mensaje);
  const vencidas: number[] = [];
  const entregadas: number[] = [];
  let fallidas = 0;

  for (const s of subs as any[]) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        {
          vapidDetails: VAPID,
          TTL: 60 * 60 * 24,   // si el celular está apagado, se entrega hasta un día después
          urgency: 'high',
          timeout: 10_000,
        },
      );
      entregadas.push(s.id);
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404/410: el dispositivo se desuscribió o cambió. No tiene sentido reintentar.
      if (status === 404 || status === 410) {
        vencidas.push(s.id);
      } else {
        fallidas++;
        // El servicio explica el rechazo en el cuerpo (Apple manda
        // {"reason":"BadJwtToken"}). No trae datos personales.
        const motivo = String((e as { body?: unknown }).body ?? '').replace(/\s+/g, ' ').slice(0, 150);
        console.error(`push ${status ?? '?'} en suscripción ${s.id}${motivo ? `: ${motivo}` : ''}`);
      }
    }
  }

  if (vencidas.length) await admin.from('suscripciones_push').delete().in('id', vencidas);
  if (entregadas.length) {
    await admin.from('suscripciones_push')
      .update({ ultimo_envio: new Date().toISOString() }).in('id', entregadas);
  }
  return { enviadas: entregadas.length, borradas: vencidas.length, fallidas };
}

// ------------------------------------------------------------
//  A QUIÉN
// ------------------------------------------------------------
/** Perfiles activos de un vendedor, salvo el de quien provocó el cambio. */
async function perfilesDeVendedor(admin: any, vendedorId: number, excepto: string) {
  const { data } = await admin
    .from('perfiles').select('id').eq('vendedor_id', vendedorId).eq('activo', true);
  return (data ?? []).map((p: any) => p.id).filter((id: string) => id !== excepto);
}

async function perfilesAdmins(admin: any, excepto: string) {
  const { data } = await admin
    .from('perfiles').select('id').in('rol', ROLES_ADMIN).eq('activo', true);
  return (data ?? []).map((p: any) => p.id).filter((id: string) => id !== excepto);
}

const nombreVendedor = async (admin: any, id: number) => {
  const { data } = await admin.from('vendedores')
    .select('nombre, nombre_visible').eq('id', id).maybeSingle();
  return data?.nombre_visible || data?.nombre || 'Alguien';
};

Deno.serve(async (req) => {
  // Devolver lo que el navegador pidió, en vez de una lista fija, evita que
  // esto se rompa si supabase-js suma una cabecera (le pasó a admin-usuarios:
  // el OPTIONS respondía 200 y el POST moría antes de salir).
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: {
        ...CORS,
        'Access-Control-Allow-Headers':
          req.headers.get('Access-Control-Request-Headers') || CABECERAS,
      },
    });
  }
  if (req.method !== 'POST') return responder({ error: 'Método no permitido.' }, 405);
  if (!VAPID.publicKey || !VAPID.privateKey) {
    return responder({ error: 'Faltan las claves VAPID en la configuración.' }, 500);
  }

  const autorizacion = req.headers.get('Authorization') || '';
  if (!autorizacion) return responder({ error: 'Falta la sesión.' }, 401);

  // Quién llama, según su propio token. No se confía en ningún id del cuerpo.
  const comoUsuario = createClient(URL_PROYECTO, CLAVE_ANON, {
    global: { headers: { Authorization: autorizacion } },
  });
  const { data: { user } } = await comoUsuario.auth.getUser();
  if (!user) return responder({ error: 'Sesión inválida.' }, 401);

  const admin = createClient(URL_PROYECTO, CLAVE_SERVICIO);
  const { data: perfil } = await admin
    .from('perfiles').select('rol, activo, vendedor_id').eq('id', user.id).maybeSingle();
  if (!perfil || (perfil as any).activo !== true) {
    return responder({ error: 'Cuenta inactiva.' }, 403);
  }
  const esAdmin = ROLES_ADMIN.includes((perfil as any).rol);

  let cuerpo: any;
  try { cuerpo = await req.json(); } catch { return responder({ error: 'Cuerpo inválido.' }, 400); }

  // ----------------------------------------------------------
  //  TEMPORAL — BANCO DE PRUEBAS DE AVISOS
  // ----------------------------------------------------------
  // Tres de los cuatro avisos excluyen a propósito a quien los dispara: no te
  // avisan de lo que acabás de hacer vos. Correcto en el uso real, pero hace
  // imposible verlos uno mismo, y con un solo admin no hay otra persona que
  // los dispare.
  //
  // Con `simular` el aviso va a quien llama en lugar de a los destinatarios
  // reales. Lo único que cambia es a quién se le manda: el texto lo arma el
  // mismo código, sale por el mismo canal y deja la misma fila en el
  // historial. Sólo para admin, porque un vendedor no tiene nada que probar
  // acá y no hay motivo para darle el permiso.
  //
  // ESTO SE SACA cuando termine la prueba del flujo de notificaciones, junto
  // con la sección "Probar avisos" de Configuración.
  const simular = cuerpo.simular === true && esAdmin;
  const aQuien = (reales: string[]) => (simular ? [user.id] : reales);

  try {
    // --------------------------------------------------------
    //  PRUEBA — el botón "Enviar una prueba"
    // --------------------------------------------------------
    if (cuerpo.tipo === 'prueba') {
      return responder(await enviar(admin, [user.id], {
        titulo: '¡Listo! Cronogramas ya te avisa',
        cuerpo: 'Te vamos a avisar acá cuando te cambien un turno y cuando haya novedades de un pedido de intercambio.',
        link: '/',
        tag: `prueba-${Date.now()}`,
      }));
    }

    // --------------------------------------------------------
    //  CAMBIO DE TURNO → al vendedor afectado
    // --------------------------------------------------------
    if (cuerpo.tipo === 'turno') {
      if (!esAdmin) return responder({ error: 'Sólo un admin avisa cambios de turno.' }, 403);
      const cambios = Array.isArray(cuerpo.cambios) ? cuerpo.cambios.slice(0, 60) : [];
      if (!cambios.length) return responder({ enviadas: 0, borradas: 0, fallidas: 0 });

      // Un aviso por persona, no uno por casillero: mover a alguien de tres
      // turnos en una tanda tiene que hacer sonar el teléfono una sola vez.
      const porVendedor = new Map<number, any[]>();
      for (const c of cambios) {
        if (typeof c?.vendedorId !== 'number' || !c?.fecha || !c?.turno) continue;
        if (!porVendedor.has(c.vendedorId)) porVendedor.set(c.vendedorId, []);
        porVendedor.get(c.vendedorId)!.push(c);
      }

      const total = { enviadas: 0, borradas: 0, fallidas: 0 };
      for (const [vendedorId, suyos] of porVendedor) {
        const destinos = aQuien(await perfilesDeVendedor(admin, vendedorId, user.id));
        if (!destinos.length) continue;
        const r = await enviar(admin, destinos, {
          titulo: suyos.length === 1 ? 'Cambió tu turno' : `Cambiaron ${suyos.length} turnos tuyos`,
          cuerpo: suyos
            .map((c: any) => `${c.accion === 'quitado' ? 'Ya no trabajás el' : 'Entrás el'} ${describirTurno(c.fecha, c.turno)}`)
            .join('. '),
          link: '/',
          tag: `turno-${vendedorId}`,
        });
        total.enviadas += r.enviadas; total.borradas += r.borradas; total.fallidas += r.fallidas;
      }
      return responder(total);
    }

    // --------------------------------------------------------
    //  PEDIDOS DE INTERCAMBIO
    // --------------------------------------------------------
    if (cuerpo.tipo === 'intercambio-nuevo' || cuerpo.tipo === 'intercambio-resuelto') {
      const { data: pedido } = await admin
        .from('intercambios')
        .select('id, solicitante, vendedor_pide, fecha_pide, turno_pide, vendedor_recibe, fecha_recibe, turno_recibe, estado, nota_admin')
        .eq('id', cuerpo.pedidoId)
        .maybeSingle<any>();
      if (!pedido) return responder({ error: 'Ese pedido no existe.' }, 404);

      if (cuerpo.tipo === 'intercambio-nuevo') {
        // Sólo quien lo pidió puede anunciar su propio pedido.
        if (pedido.solicitante !== user.id) {
          return responder({ error: 'Ese pedido no es tuyo.' }, 403);
        }
        const quien = await nombreVendedor(admin, pedido.vendedor_pide);
        const otro = await nombreVendedor(admin, pedido.vendedor_recibe);
        return responder(await enviar(admin, aQuien(await perfilesAdmins(admin, user.id)), {
          titulo: 'Nuevo pedido de intercambio',
          cuerpo: `${quien} quiere cambiar su turno del ${describirTurno(pedido.fecha_pide, pedido.turno_pide)} por el de ${otro} del ${describirTurno(pedido.fecha_recibe, pedido.turno_recibe)}.`,
          link: '/',
          tag: `pedido-${pedido.id}`,
        }));
      }

      if (!esAdmin) return responder({ error: 'Sólo un admin resuelve pedidos.' }, 403);
      const aprobado = pedido.estado === 'aprobado';
      return responder(await enviar(admin, aQuien([pedido.solicitante].filter((id) => id !== user.id)), {
        titulo: aprobado ? 'Te aprobaron el intercambio' : 'Te rechazaron el intercambio',
        cuerpo: aprobado
          ? `Ahora trabajás el ${describirTurno(pedido.fecha_recibe, pedido.turno_recibe)} en lugar del ${describirTurno(pedido.fecha_pide, pedido.turno_pide)}.`
          : `Seguís con tu turno del ${describirTurno(pedido.fecha_pide, pedido.turno_pide)}.${pedido.nota_admin ? ` ${pedido.nota_admin}` : ''}`,
        link: '/',
        tag: `pedido-${pedido.id}`,
      }));
    }

    return responder({ error: 'Tipo de aviso desconocido.' }, 400);
  } catch (e) {
    console.error('notificar:', e);
    return responder({ error: (e as Error).message }, 500);
  }
});
