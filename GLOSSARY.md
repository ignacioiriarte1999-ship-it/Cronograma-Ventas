# Cronogramas

El armado de los turnos de los vendedores en los puntos de venta de la
empresa: quién trabaja qué día, en qué turno, y cómo se resuelve cuando eso
tiene que cambiar.

## Language

**Punto de venta**:
Una sucursal con su propio cronograma, su propio padrón y sus propias reglas
de armado. Hoy son dos.
_Avoid_: sucursal, local, sede

**Vendedor**:
Una persona que toma turnos en un **punto de venta**. Quién está en el padrón
cambia con el tiempo.
_Avoid_: empleado, usuario, agente

**Turno**:
Una jornada de trabajo de un **vendedor** en una fecha: mañana o tarde.
_Avoid_: horario, shift, franja

**Cronograma**:
El reparto de **turnos** entre los **vendedores** de un **punto de venta** a lo
largo de un período.
_Avoid_: planilla, grilla, calendario

**Semana**:
De lunes a domingo. Es la unidad en la que se mira el equilibrio del reparto y
en la que corren las reglas de armado.

**Feriado**:
Un día que cierra la jornada entera: no tiene **turnos**.

**Medio día**:
Un día que conserva la mañana y no tiene tarde. Es lo que pasa el 24 y el 31
de diciembre. No es un **feriado**.

**Día cerrado**:
Un día en que el **punto de venta** no abre por calendario, no por decisión:
los domingos.

**Carga**:
Cuántos **turnos** tiene un **vendedor**, y de qué tipo. El **feriado** y el
**día cerrado** no cuentan; el **medio día** cuenta su mañana; el sábado a la
mañana cuenta aparte de las mañanas de semana. Es el número con el que se
decide si el reparto quedó parejo y quién cubre un turno descubierto.
_Avoid_: estadísticas, stats, total de turnos

**Ausencia**:
Un tramo de fechas en que un **vendedor** no está disponible: vacaciones,
licencia o franco. Deja **turnos** descubiertos, que el admin cubre aprobando
**reemplazos** de a uno.

**Reemplazo**:
La propuesta de que otro **vendedor** tome un **turno** que una **ausencia**
dejó descubierto. Se prefiere a quien tenga menos **carga** esa **semana**.

**Pedido de intercambio**:
La solicitud de un **vendedor** de cambiar uno de sus **turnos** por el de un
compañero. El admin lo aprueba o lo rechaza.
_Avoid_: cambio de turno, swap, permuta

**Aviso**:
Lo que la app le notifica a un **vendedor**: que le cambiaron un **turno**, o
que hay novedades de un **pedido de intercambio**.
_Avoid_: notificación, alerta, push

**Invitación**:
El ofrecimiento, una sola vez por **vendedor**, de activar los **avisos** en
ese dispositivo. Quien la rechaza queda sin **avisos** hasta que los active
por su cuenta. En iPhone no se puede aceptar sin agregar antes la app a la
pantalla de inicio, así que ahí cerrarla no es un rechazo y se vuelve a
ofrecer al día siguiente.
_Avoid_: prompt, cartel, popup, onboarding
