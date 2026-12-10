// ============================================================
//  EDGE FUNCTION: OPERACIONES DE ADMIN SOBRE CUENTAS
// ============================================================
// Resetear una contraseña y eliminar una cuenta necesitan auth.admin.*, que
// exige la clave service_role. Esa clave saltea todas las policies RLS, así
// que no puede salir del servidor: si estuviera en el navegador, cualquiera
// que abra las herramientas de desarrollo tendría la base entera.
//
// Por eso vive acá. La función la lee de la variable de entorno que Supabase
// ya le inyecta a toda Edge Function; no se escribe en ningún archivo del
// repositorio.
//
// Cada llamada verifica por su cuenta que quien la hace sea un admin activo.
// No alcanza con que la app sólo le muestre los botones al admin: cualquiera
// puede llamar a la URL con su propio token.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';

const URL_PROYECTO = Deno.env.get('SUPABASE_URL')!;
const CLAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CLAVE_SERVICIO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// El navegador pide permiso antes del POST. Ajustar a tu dominio si querés
// cerrarlo más: con '*' cualquier página puede llamar, pero sin un token de
// admin no consigue nada.
// supabase-js no manda sólo authorization y content-type: agrega apikey y
// x-client-info, y entre versiones puede sumar otras. Si el preflight no las
// permite, pasa algo que engaña: el OPTIONS responde 200 y el navegador corta
// el POST antes de enviarlo. En los logs se ven OPTIONS sueltos sin ningún
// POST detrás, y la app recibe un error de red sin cuerpo, indistinguible de
// "la función no está desplegada".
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

/**
 * Contraseña temporal legible: la tiene que poder dictar por teléfono quien
 * la resetea. Sin caracteres que se confundan (l/1/I, O/0).
 */
function passTemporal() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

Deno.serve(async (req) => {
  // Devolver lo que el navegador pidió, en vez de una lista fija, evita que
  // esto se vuelva a romper si el cliente suma una cabecera.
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

  const autorizacion = req.headers.get('Authorization') || '';
  if (!autorizacion) return responder({ error: 'Falta la sesión.' }, 401);

  // Cliente con el token de quien llama: las policies se aplican tal cual, así
  // que sólo puede leer lo que le corresponde.
  const comoUsuario = createClient(URL_PROYECTO, CLAVE_ANON, {
    global: { headers: { Authorization: autorizacion } },
    auth: { persistSession: false },
  });

  const { data: sesion, error: errSesion } = await comoUsuario.auth.getUser();
  if (errSesion || !sesion?.user) return responder({ error: 'Sesión inválida.' }, 401);
  const quienLlama = sesion.user.id;

  const { data: perfil } = await comoUsuario
    .from('perfiles').select('rol, activo').eq('id', quienLlama).maybeSingle();

  // Un superadmin es también admin, igual que en es_admin() de la base y en
  // esAdmin() del navegador. Cuando se agregó ese rol esta función quedó sin
  // actualizar, así que la cuenta con más permisos era la única que no podía
  // resetear una contraseña: pedía ser admin y recibía un 403.
  const ROLES_ADMIN = ['admin', 'superadmin'];
  if (!perfil || !ROLES_ADMIN.includes(perfil.rol) || perfil.activo !== true) {
    return responder({ error: 'Hace falta ser administrador activo.' }, 403);
  }

  let cuerpo: { accion?: string; uid?: string };
  try {
    cuerpo = await req.json();
  } catch {
    return responder({ error: 'Cuerpo inválido.' }, 400);
  }
  const { accion, uid } = cuerpo;
  if (!uid) return responder({ error: 'Falta el usuario.' }, 400);

  const admin = createClient(URL_PROYECTO, CLAVE_SERVICIO, { auth: { persistSession: false } });

  // Resetear la contraseña de un superadmin es quedarse con su cuenta, y
  // eliminarla es sacarle a la base su único lector del historial. Un admin
  // común no puede hacer ninguna de las dos, por la misma razón por la que el
  // trigger de la base no lo deja otorgarse el rol: sería ascenderse solo.
  const { data: objetivo } = await admin
    .from('perfiles').select('rol').eq('id', uid).maybeSingle();
  if (objetivo?.rol === 'superadmin' && perfil.rol !== 'superadmin') {
    return responder(
      { error: 'Sólo un superadministrador puede tocar la cuenta de otro superadministrador.' },
      403,
    );
  }

  if (accion === 'reset') {
    const pass = passTemporal();
    const { error } = await admin.auth.admin.updateUserById(uid, { password: pass });
    if (error) return responder({ error: error.message }, 400);

    // Que la app lo obligue a cambiarla en el próximo ingreso.
    const { error: errPerfil } = await admin
      .from('perfiles').update({ pass_cambiada: false }).eq('id', uid);
    if (errPerfil) return responder({ error: errPerfil.message }, 400);

    return responder({ pass });
  }

  if (accion === 'eliminar') {
    // La misma regla que el trigger de la base, repetida acá para que el
    // mensaje sea claro en vez de un error de Postgres.
    if (uid === quienLlama) {
      return responder({ error: 'Un administrador no puede eliminar su propia cuenta.' }, 400);
    }
    // El perfil se va solo: perfiles.id referencia auth.users con on delete cascade.
    const { error } = await admin.auth.admin.deleteUser(uid);
    if (error) return responder({ error: error.message }, 400);
    return responder({ ok: true });
  }

  return responder({ error: `Acción desconocida: ${accion}` }, 400);
});
