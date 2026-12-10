# notificar — envío de notificaciones push

Manda los avisos al celular cuando **cambia un turno** o cuando **se crea o se
resuelve un pedido de intercambio**, aunque la app esté cerrada.

El emisor es el mismo que el de Sepelio Fleet: la librería `web-push`, el
mismo payload corto (`t`, `b`, `u`, `g`) y el mismo manejo de dispositivos
vencidos. Allá corre sobre Node; acá, en Deno, que entiende paquetes npm.

## Por qué vive en el servidor

La clave privada VAPID firma cada envío y le demuestra al servicio de push
(Google, Apple, Mozilla) que el aviso sale de esta app. En el navegador,
cualquiera podría leerla y mandar notificaciones en nombre del cronograma.

Lo mismo vale para el texto: el cliente manda **ids**, nunca textos. La
función lee de la base lo que pasó de verdad y arma el mensaje. Si el texto
viniera del navegador, cualquiera con una sesión podría mandarle a toda la
empresa un aviso que diga lo que se le ocurra, firmado por la app.

## Antes de desplegar

1. **Correr la migración** `supabase/migrations/20261210_notificaciones.sql`
   en el SQL Editor del panel. Crea `suscripciones_push` y las dos funciones
   de alta y baja.

2. **Cargar los tres secretos** en Edge Functions → Secrets:

   | Secreto | Valor |
   |---|---|
   | `VAPID_PUBLIC_KEY` | La misma que está en `public/js/config.js` |
   | `VAPID_PRIVATE_KEY` | La privada del par (nunca va al repositorio) |
   | `VAPID_SUBJECT` | `https://cronograma-ventas.vercel.app` o un `mailto:` |

   Las dos primeras son un par: si alguna vez se regeneran, hay que cambiar
   las dos y también la de `config.js`. La app detecta el desfasaje sola y
   vuelve a suscribir cada dispositivo.

   Para generar un par nuevo: `npx web-push generate-vapid-keys`.

## Probar que anda

En la app: **Configuración → Notificaciones → Activar**, y después
**Enviar una prueba**. Ese botón llama acá con `{ tipo: 'prueba' }` y manda el
aviso a los dispositivos de uno mismo, sin tocar a nadie más.

Si no llega, los logs de la función dicen con qué respondió el servicio de
push. Apple contesta `{"reason":"BadJwtToken"}` cuando el `VAPID_SUBJECT` no
es una URL o un mailto válido.

## En iPhone hay un paso más

Las notificaciones web sólo funcionan con la app **agregada a la pantalla de
inicio** (iOS 16.4 o posterior). Desde Safari, sin instalar, el navegador ni
siquiera ofrece el permiso. La pantalla de Configuración detecta ese caso y
muestra los pasos.

En Android y en escritorio no hace falta instalar nada.

## Si el despliegue falla por `npm:web-push`

`web-push` usa `node:crypto` y `node:https`. La compatibilidad de Deno con
eso es buena, pero si alguna vez deja de funcionar, el reemplazo directo es
`npm:@pushforge/builder`, que hace lo mismo sobre WebCrypto sin dependencias
de Node. Cambia sólo la función `enviar()`: el payload, la tabla y todo el
cliente quedan igual.
