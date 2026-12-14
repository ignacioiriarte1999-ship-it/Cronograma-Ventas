// ============================================================
//  A QUIÉN SE LE OFRECEN LAS NOTIFICACIONES, Y CUÁNDO DE NUEVO
// ============================================================
// El permiso lo da cada persona en su propio teléfono: no hay forma de
// activárselas desde el servidor, y el botón vive dentro de Configuración,
// donde no entra nadie. Sin un empujón, la función existe para los dieciséis
// y la usa uno.
//
// La política es corta de decir y fácil de romper sin darse cuenta:
//
//   · A quien ya las tiene, o no puede tenerlas, no se le ofrece nada.
//   · A quien se le ofreció una vez, no se le vuelve a ofrecer nunca. Decir
//     que no es una respuesta y hay que respetarla; le queda Configuración.
//   · El iPhone es la excepción. Ahí no se puede activar sin agregar antes la
//     app a la pantalla de inicio, así que cerrar el cartel no es un "no", es
//     un "todavía no pude". A ése se le vuelve a ofrecer, pero una vez por
//     día: la app se abre muchas veces y un cartel en cada ingreso, por algo
//     que lleva varios pasos, se vuelve insoportable.
//
// Vive acá entera porque antes estaba repartida entre la función que abre el
// cartel, la que anota la respuesta, una variable mutable de módulo y dos
// claves de almacenamiento. Nada de eso se podía ejercitar sin un teléfono.
//
// La marca lleva el id de la persona porque la computadora del local pasa de
// mano en mano: si fuera una sola por dispositivo, al primero que cierre el
// cartel le ahorraría la pregunta a todos los demás.

const UN_DIA = 24 * 60 * 60 * 1000;

const marcaRespondido = (uid) => `avisoPush:${uid}`;
const marcaIOS = (uid) => `avisoPushIOS:${uid}`;

// El almacenamiento puede fallar —modo privado, cuota llena—, y no poder
// anotar una preferencia no es motivo para romperle el ingreso a nadie.
const leer = (clave) => { try { return localStorage.getItem(clave); } catch { return null; } };
const escribir = (clave, valor) => { try { localStorage.setItem(clave, valor); } catch { /* ignorar */ } };

/**
 * Qué ofrecerle a esta persona ahora mismo, o `null` si no hay que molestarla.
 *
 * `estado` es lo que devuelve estadoPush(). Devuelve la variante a mostrar,
 * que es también lo que hay que pasarle después a anotarRespuesta().
 */
export function queOfrecer(uid, estado, ahora = Date.now()) {
  if (!uid) return null;
  if (estado !== 'inactivas' && estado !== 'ios_instalar') return null;
  if (leer(marcaRespondido(uid))) return null;

  if (estado === 'ios_instalar') {
    const ultima = Number(leer(marcaIOS(uid))) || 0;
    if (ahora - ultima < UN_DIA) return null;
  }
  return estado;
}

/**
 * Anota que ya se le ofreció. Se llama al cerrarse el cartel, venga de donde
 * venga: el botón, Escape, un clic en el fondo u otro modal que se abra
 * encima. Si alguna vía no lo llamara, a esa persona se le volvería a
 * preguntar mañana.
 */
export function anotarRespuesta(uid, variante, ahora = Date.now()) {
  if (!uid) return;
  if (variante === 'ios_instalar') escribir(marcaIOS(uid), String(ahora));
  else escribir(marcaRespondido(uid), '1');
}

/** Para las pruebas y para quien quiera volver a ofrecérselas a alguien. */
export function olvidarRespuesta(uid) {
  try {
    localStorage.removeItem(marcaRespondido(uid));
    localStorage.removeItem(marcaIOS(uid));
  } catch { /* ignorar */ }
}

/**
 * Los pasos de iPhone, que se muestran en dos lugares: en el cartel y en
 * Configuración. Los dos primeros son iguales; el último cambia, porque desde
 * el cartel hay que ir a Configuración y desde Configuración hay que volver
 * ahí mismo.
 */
export function pasosIOS(ultimo) {
  return `<ol class="mt-4 mb-4">
        <li>Abrí esta página en <b>Safari</b>.</li>
        <li>Tocá <b>Compartir</b> (el cuadrado con la flecha) y elegí <b>Agregar a inicio</b>.</li>
        <li>${ultimo}</li>
      </ol>`;
}
