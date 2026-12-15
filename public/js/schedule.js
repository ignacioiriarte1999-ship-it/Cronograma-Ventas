// ============================================================
//  MÓDULO DE CRONOGRAMA (base compartida CC / LP)
// ============================================================
// En memoria el cronograma sigue siendo { fechaISO: {manana, tarde, holiday,
// closed} }, que es lo que consumen el render y el corrector. En la base, en
// cambio, cada turno asignado es una fila: editar una celda toca una fila, no
// el semestre entero, así que dos admins editando a la vez ya no se pisan.

import { sb, traducirDb } from './db.js';
import { avisarCambioDeTurnos, ACCION } from './push.js';
import { TURNOS, etiquetaTitulo } from './turno.js';
import { esAdmin, getSession } from './auth.js';
import { esqueletoSemestre, rangoDeFechas, domingoDe, feriadosDelRango } from './periodo.js';
import { toISO, fromISO, addDays, hoyISO, DIAS_LARGOS } from './utils.js';
import { carga, firma, tieneFeriado } from './consultas.js';
import { definirVisibles } from './alias.js';

const avisarError = (contexto, error) => {
  console.error(contexto, error);
  alert(`${contexto}\n\n${traducirDb(error)}`);
};

/**
 * Cuánto cronograma tiene que haber siempre por delante. Medio año permite
 * que un vendedor planifique vacaciones sin quedarse sin datos.
 */
export const HORIZONTE_MINIMO_DIAS = 180;

/** Hasta dónde conviene extender: fin del año que viene. */
export const objetivoDeCobertura = () =>
  `${new Date().getFullYear() + 1}-12-31`;

/** Días de cronograma que quedan por delante. */
export function diasRestantes(hastaISO) {
  if (!hastaISO) return 0;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  return Math.round((fromISO(hastaISO) - hoy) / 86400000);
}

/**
 * Renombres cargados, juntando los dos puntos de venta.
 *
 * El diccionario de alias es uno solo para toda la app, así que cada módulo
 * no puede publicar el suyo por separado: se rearma entero cada vez.
 */
const visiblesPorModulo = new Map();

function publicarVisibles() {
  const todo = {};
  for (const parcial of visiblesPorModulo.values()) Object.assign(todo, parcial);
  definirVisibles(todo);
}

/**
 * Cambia el nombre que se muestra. Con `visible = null` vuelve al original.
 *
 * No toca `vendedores.nombre`: ese es el identificador con el que están
 * escritas las reglas de ContacCenter, y cambiarlo rompería la generación.
 */
export async function renombrarVendedor(id, visible) {
  const { error } = await sb.from('vendedores')
    .update({ nombre_visible: visible || null }).eq('id', id);
  if (error) throw new Error(traducirDb(error));
}

/**
 * Baja con fecha, o reactivación con `desde = null`.
 *
 * Desde ese día el vendedor no puede tomar turnos nuevos; lo ya cargado antes
 * no se toca, para que el historial siga teniendo sentido.
 */
export async function bajaVendedor(id, desde) {
  const { error } = await sb.from('vendedores')
    .update({ baja_desde: desde, activo: desde === null }).eq('id', id);
  if (error) throw new Error(traducirDb(error));
}

export function crearModulo(config) {
  return {
    id: config.id,
    nombre: config.nombre,
    subtitulo: config.subtitulo,
    vendedores: config.vendedores,
    reglas: config.reglas,
    generar: config.generar,
    /**
     * Los problemas que las reglas del punto de venta encuentran en una semana.
     *
     * Las reglas trabajan sobre datos —{ cronograma, vendedores }—, no sobre
     * el módulo. Por defecto se les pasa éste, que ya tiene esa forma. Para
     * preguntar "¿qué pasaría si...?" se les pasa otro estado, y el de verdad
     * no se toca:
     *
     *     mod.detectarProblemas(sem, { cronograma: copia, vendedores: mod.vendedores })
     */
    detectarProblemas(sem, estado = this) {
      return config.detectarProblemas(estado, sem);
    },

    cronograma: {},
    feriados: {},
    mediosDias: {},
    desde: null,
    hasta: null,
    historial: [],
    revisiones: {},

    ausencias: [],

    /** nombre → id y id → nombre, para traducir entre la app y la base. */
    _idPorNombre: new Map(),
    _nombrePorId: new Map(),
    /** nombre → fila de vendedores, para mirar activo y baja_desde. */
    _metaPorNombre: new Map(),
    _canal: null,
    onCambio: null,

    // --------------------------------------------------------
    //  CARGA
    // --------------------------------------------------------
    async cargar() {
      const pv = this.id;
      const [vend, turnos, feriados, hist, revs] = await Promise.all([
        sb.from('vendedores').select('id, nombre, orden, activo, baja_desde, nombre_visible')
          .eq('punto_venta', pv).order('orden'),
        sb.from('turnos').select('fecha, turno, vendedor_id').eq('punto_venta', pv),
        sb.from('feriados').select('fecha, motivo, medio_dia').eq('punto_venta', pv),
        sb.from('historial').select('*').eq('punto_venta', pv).order('ts', { ascending: false }).limit(100),
        sb.from('revisiones').select('lunes, firma').eq('punto_venta', pv),
      ]);

      // Las ausencias se piden aparte porque cuelgan del vendedor, no del
      // punto de venta: hace falta saber primero quiénes son.

      for (const r of [vend, turnos, feriados, hist, revs]) {
        if (r.error) { avisarError(`No se pudo cargar ${this.nombre}.`, r.error); return false; }
      }

      this._idPorNombre.clear();
      this._nombrePorId.clear();
      this._metaPorNombre.clear();
      for (const v of vend.data) {
        this._idPorNombre.set(v.nombre, v.id);
        this._nombrePorId.set(v.id, v.nombre);
        this._metaPorNombre.set(v.nombre, v);
      }

      visiblesPorModulo.set(pv, Object.fromEntries(
        vend.data.filter((v) => v.nombre_visible).map((v) => [v.nombre, v.nombre_visible])));
      publicarVisibles();

      const faltantes = config.vendedores.filter((n) => !this._idPorNombre.has(n));
      if (faltantes.length) {
        console.warn(`${pv}: faltan vendedores en la base: ${faltantes.join(', ')}`);
      }

      // Las dos cosas viven en la misma tabla pero no son lo mismo: el feriado
      // cierra el día entero, el medio día sólo la tarde.
      this.feriados = Object.fromEntries(
        feriados.data.filter((f) => !f.medio_dia).map((f) => [f.fecha, f.motivo]));
      this.mediosDias = Object.fromEntries(
        feriados.data.filter((f) => f.medio_dia).map((f) => [f.fecha, f.motivo]));

      // El período sale de lo que hay cargado, no de una constante: así cada
      // punto de venta muestra su propio alcance sin semanas vacías al final.
      const fechas = turnos.data.map((t) => t.fecha).concat(feriados.data.map((f) => f.fecha));
      [this.desde, this.hasta] = rangoDeFechas(fechas);

      this.cronograma = esqueletoSemestre(this.feriados, this.desde, this.hasta, this.mediosDias);
      for (const t of turnos.data) {
        const celda = this.cronograma[t.fecha];
        if (!celda) continue;
        celda[t.turno] = this._nombrePorId.get(t.vendedor_id) || null;
      }

      this.historial = hist.data.map((h) => ({
        ts: new Date(h.ts).getTime(),
        regla: h.regla,
        estado: h.estado,
        descripcion: h.descripcion,
        diff: h.diff_antes ? { antes: h.diff_antes, despues: h.diff_despues } : null,
      })).reverse();

      this.revisiones = Object.fromEntries(revs.data.map((r) => [r.lunes, r.firma]));
      await this.cargarAusencias();

      console.info(`[${this.id}] cargado —`, {
        vendedores: vend.data.length,
        turnos: turnos.data.length,
        feriados: feriados.data.length,
        historial: hist.data.length,
      });
      return true;
    },

    /**
     * Tramos en los que alguien no puede tomar turnos.
     *
     * La tabla puede no existir todavía —si no corrió la migración de la
     * tarea 3.4—, así que un error acá no rompe la carga del cronograma: se
     * anota y se sigue sin ausencias.
     */
    async cargarAusencias() {
      const ids = [...this._nombrePorId.keys()];
      if (!ids.length) { this.ausencias = []; return; }

      const { data, error } = await sb
        .from('ausencias').select('id, vendedor_id, tipo, desde, hasta, nota')
        .in('vendedor_id', ids).order('desde');

      if (error) {
        console.warn(`[${this.id}] sin ausencias:`, error.message);
        this.ausencias = [];
        return;
      }
      this.ausencias = data.map((a) => ({
        ...a, vendedor: this._nombrePorId.get(a.vendedor_id) || null,
      }));
    },

    /**
     * ¿Este vendedor puede tomar un turno ese día?
     *
     * Tres motivos para que no: está de baja desde una fecha anterior, la
     * baja no tiene fecha y quedó inactivo, o hay una ausencia que cubre ese
     * día. La baja con fecha no toca el pasado a propósito.
     */
    disponible(vendedor, iso) {
      const v = this._metaPorNombre.get(vendedor);
      if (v) {
        if (v.baja_desde && iso >= v.baja_desde) return false;
        if (!v.baja_desde && v.activo === false) return false;
      }
      const id = this._idPorNombre.get(vendedor);
      return !this.ausencias.some((a) => a.vendedor_id === id && iso >= a.desde && iso <= a.hasta);
    },

    /** Los que pueden tomar un turno ese día, en el orden del padrón. */
    disponiblesEn(iso) {
      return this.vendedores.filter((v) => this.disponible(v, iso));
    },

    /** La ausencia que cubre ese día, si hay. Sirve para explicar el porqué. */
    ausenciaDe(vendedor, iso) {
      const id = this._idPorNombre.get(vendedor);
      return this.ausencias.find((a) => a.vendedor_id === id && iso >= a.desde && iso <= a.hasta) || null;
    },

    /** El id que tiene ese vendedor en la base. */
    idDe(vendedor) { return this._idPorNombre.get(vendedor) || null; },

    /** La fila de `vendedores`, para mirar activo y baja_desde. */
    metaDe(vendedor) { return this._metaPorNombre.get(vendedor) || null; },

    /** ¿La base está vacía para este punto de venta? */
    estaVacio() {
      return !Object.values(this.cronograma).some((c) => c.manana || c.tarde);
    },

    // --------------------------------------------------------
    //  REALTIME
    // --------------------------------------------------------
    suscribir() {
      if (this._canal) return;
      let pendiente = null;
      const recargar = () => {
        // Una corrección en cadena dispara decenas de eventos seguidos;
        // sin esto recargaríamos una vez por fila.
        clearTimeout(pendiente);
        pendiente = setTimeout(async () => {
          await this.cargar();
          this.onCambio?.(this);
        }, 250);
      };

      this._canal = sb.channel(`cronograma-${this.id}`)
        .on('postgres_changes',
          { event: '*', schema: 'public', table: 'turnos', filter: `punto_venta=eq.${this.id}` },
          recargar)
        .on('postgres_changes',
          { event: '*', schema: 'public', table: 'feriados', filter: `punto_venta=eq.${this.id}` },
          recargar)
        .subscribe();
    },

    desuscribir() {
      if (this._canal) { sb.removeChannel(this._canal); this._canal = null; }
    },

    // --------------------------------------------------------
    //  CONSULTAS
    // --------------------------------------------------------
    idxVendedor(v) { return this.vendedores.indexOf(v); },
    pillClass(v) {
      const i = this.idxVendedor(v);
      return i >= 0 ? `v${i % 12}` : '';
    },

    // Los dos siguientes quedan como métodos porque las reglas de los puntos
    // de venta los llaman por `this`, pero la cuenta vive en consultas.js:
    // el módulo ya tiene la forma { cronograma, vendedores } que esa costura
    // pide, así que se pasa a sí mismo.

    firmarSemana(sem) {
      return firma(this, sem);
    },

    statsSemana(sem) {
      return carga(this, { dias: sem.dias });
    },

    tieneFeriado(sem) {
      return tieneFeriado(this, sem);
    },

    // --------------------------------------------------------
    //  MUTACIONES
    // --------------------------------------------------------
    /** Traduce {iso, turno, vendedor} a las filas que hay que escribir o borrar. */
    _partirCambios(cambios) {
      const upserts = [];
      const borrados = [];
      for (const { iso, turno, vendedor } of cambios) {
        if (vendedor) {
          const id = this._idPorNombre.get(vendedor);
          if (!id) { console.warn(`Vendedor desconocido: ${vendedor}`); continue; }
          upserts.push({ punto_venta: this.id, fecha: iso, turno, vendedor_id: id });
        } else {
          borrados.push({ iso, turno });
        }
      }
      return { upserts, borrados };
    },

    /**
     * Aplica una tanda de cambios en memoria y en la base.
     *
     * `notificar: false` lo usa el intercambio aprobado, que manda su propio
     * aviso: si no, al vendedor le sonarían tres notificaciones por el mismo
     * movimiento (el turno que deja, el que toma, y la aprobación).
     */
    async aplicarCambios(cambios, { notificar = true } = {}) {
      // Quién estaba antes en cada casillero. Hace falta para avisarle que ya
      // no trabaja ese turno, y se pierde apenas se aplica el cambio en
      // memoria, en el for de acá abajo.
      const previos = cambios.map(({ iso, turno }) => this.cronograma[iso]?.[turno] ?? null);

      for (const { iso, turno, vendedor } of cambios) {
        if (this.cronograma[iso]) this.cronograma[iso][turno] = vendedor;
      }
      this.onCambio?.(this);
      if (!esAdmin()) return false;

      const { upserts, borrados } = this._partirCambios(cambios);
      if (upserts.length) {
        const { error } = await sb.from('turnos')
          .upsert(upserts, { onConflict: 'punto_venta,fecha,turno' });
        if (error) { avisarError('No se pudo guardar el cambio.', error); return false; }
      }
      for (const { iso, turno } of borrados) {
        const { error } = await sb.from('turnos').delete()
          .match({ punto_venta: this.id, fecha: iso, turno });
        if (error) { avisarError('No se pudo vaciar el turno.', error); return false; }
      }

      if (notificar) this._avisarCambios(cambios, previos);
      return true;
    },

    /**
     * Le avisa al que entra y al que sale. Se llama recién con todo guardado:
     * primero la base, después el teléfono. Al revés, un error de guardado
     * dejaría a alguien avisado de un turno que no existe.
     */
    _avisarCambios(cambios, previos) {
      const id = (n) => this._idPorNombre.get(n);
      const avisos = [];
      cambios.forEach(({ iso, turno, vendedor }, i) => {
        const previo = previos[i];
        if (previo === vendedor) return;
        if (previo && id(previo)) {
          avisos.push({ vendedorId: id(previo), fecha: iso, turno, accion: ACCION.QUITADO });
        }
        if (vendedor && id(vendedor)) {
          avisos.push({ vendedorId: id(vendedor), fecha: iso, turno, accion: ACCION.ASIGNADO });
        }
      });
      avisarCambioDeTurnos(avisos);
    },

    /**
     * Pone a un vendedor en un turno, o lo deja vacío con null.
     *
     * Antes esto rotaba al siguiente del padrón en cada clic. Con doce
     * vendedores en Laprida, corregir un turno podía costar once clics y era
     * fácil pasarse; ahora la interfaz abre un desplegable y elige directo.
     */
    asignarCelda(iso, turno, vendedor) {
      const c = this.cronograma[iso];
      if (!c || c.holiday || c.closed) return false;
      if (vendedor && !this.vendedores.includes(vendedor)) {
        console.warn(`Vendedor desconocido: ${vendedor}`);
        return false;
      }
      // El desplegable ya no los ofrece, pero la regla vive acá para que valga
      // también cuando el turno lo asigna el corrector o un reemplazo.
      if (vendedor && !this.disponible(vendedor, iso)) {
        const a = this.ausenciaDe(vendedor, iso);
        alert(a
          ? `${vendedor} está de ${a.tipo} del ${a.desde} al ${a.hasta}.`
          : `${vendedor} ya no está en la rotación en esa fecha.`);
        return false;
      }
      if ((c[turno] || null) === (vendedor || null)) return false;   // nada que hacer
      return this.aplicarCambios([{ iso, turno, vendedor: vendedor || null }]);
    },

    /**
     * Marca un día como feriado, o como medio día si `medioDia` es verdadero.
     *
     * El feriado cierra la jornada entera; el medio día deja la mañana como
     * está y sólo vacía la tarde, que es lo que pasa el 24 y el 31 de
     * diciembre.
     */
    async agregarFeriado(iso, motivo, medioDia = false) {
      const c = this.cronograma[iso];
      if (medioDia) {
        this.mediosDias[iso] = motivo;
        delete this.feriados[iso];
        if (c) { c.medioDia = true; c.holiday = false; c.tarde = null; }
      } else {
        this.feriados[iso] = motivo;
        delete this.mediosDias[iso];
        if (c) { c.holiday = true; c.medioDia = false; c.manana = null; c.tarde = null; }
      }
      this.onCambio?.(this);
      if (!esAdmin()) return;

      const { error } = await sb.from('feriados')
        .upsert({ punto_venta: this.id, fecha: iso, motivo, medio_dia: medioDia },
          { onConflict: 'punto_venta,fecha' });
      if (error) { avisarError('No se pudo guardar el feriado.', error); return; }

      // Se liberan los turnos que el día tuviera. Un feriado cierra la jornada
      // entera; un medio día sólo la tarde, así que borrar los dos le sacaría
      // la mañana a alguien que sí la trabaja.
      const baja = sb.from('turnos').delete().match(medioDia
        ? { punto_venta: this.id, fecha: iso, turno: 'tarde' }
        : { punto_venta: this.id, fecha: iso });
      const { error: errTurnos } = await baja;
      if (errTurnos) avisarError('No se pudieron liberar los turnos del día.', errTurnos);
    },

    async quitarFeriado(iso) {
      delete this.feriados[iso];
      delete this.mediosDias[iso];
      // No repone asignaciones: el admin edita a mano o regenera.
      const c = this.cronograma[iso];
      if (c) { c.holiday = false; c.medioDia = false; }
      this.onCambio?.(this);
      if (!esAdmin()) return;

      const { error } = await sb.from('feriados').delete()
        .match({ punto_venta: this.id, fecha: iso });
      if (error) avisarError('No se pudo quitar el feriado.', error);
    },

    /** Descarta todo y vuelve a aplicar las reglas por defecto. */
    async regenerar() {
      // Sin el padrón cargado no hay a quién asignarle los turnos, y el
      // resultado sería un cronograma vacío sin ningún aviso.
      if (this._idPorNombre.size === 0) {
        alert(`No hay vendedores cargados para ${this.nombre}.\n\n`
          + 'Falta correr supabase/schema.sql en el SQL Editor: es el que siembra el padrón.');
        return;
      }

      const nuevo = this.generar(this.feriados, this.desde, this.hasta, this.mediosDias);
      this.cronograma = nuevo;
      this.revisiones = {};
      this.onCambio?.(this);
      if (!esAdmin()) return;

      const filas = [];
      for (const [iso, c] of Object.entries(nuevo)) {
        for (const turno of TURNOS) {
          const id = c[turno] && this._idPorNombre.get(c[turno]);
          if (id) filas.push({ punto_venta: this.id, fecha: iso, turno, vendedor_id: id });
        }
      }

      const { error: errDel } = await sb.from('turnos').delete().eq('punto_venta', this.id);
      if (errDel) { avisarError('No se pudo limpiar el cronograma.', errDel); return; }
      await sb.from('revisiones').delete().eq('punto_venta', this.id);

      // En tandas: un insert de ~300 filas de una excede el límite de la URL.
      for (let i = 0; i < filas.length; i += 200) {
        const { error } = await sb.from('turnos').insert(filas.slice(i, i + 200));
        if (error) { avisarError('No se pudo guardar el cronograma regenerado.', error); return; }
      }
    },

    // --------------------------------------------------------
    //  EXTENSIÓN AUTOMÁTICA
    // --------------------------------------------------------
    /**
     * Continúa el cronograma hasta `hastaISO` sin tocar lo ya cargado.
     * La continuación se deriva de lo que hay —quién cerró el último sábado en
     * ContacCenter, cómo quedó la cola en Laprida—, así que respeta las
     * ediciones manuales en vez de recalcular todo desde las reglas.
     */
    async extenderHasta(hastaISO) {
      if (!esAdmin()) return { ok: false, motivo: 'Sólo un administrador puede extender el cronograma.' };
      if (!config.extender) return { ok: false, motivo: `${this.nombre} no sabe extenderse.` };
      if (!this.hasta) return { ok: false, motivo: 'El cronograma todavía no se cargó.' };

      const desde = toISO(addDays(fromISO(this.hasta), 1));
      const hasta = domingoDe(hastaISO);
      if (hasta <= this.hasta) return { ok: false, motivo: 'Ya está cubierto ese período.' };

      // Feriados calculables, sin pisar los que ya haya.
      //
      // Se revisa desde hoy y no desde el tramo nuevo: un feriado que caiga en
      // la cola del período viejo —justo donde empalman— quedaría sin marcar
      // para siempre, porque ninguna extensión posterior vuelve a mirar atrás.
      // Es lo que pasó con el 1° de enero al extender desde el 4.
      const desdeFeriados = hoyISO() > this.desde ? hoyISO() : this.desde;
      const feriadosNuevos = {};
      for (const [iso, motivo] of Object.entries(feriadosDelRango(desdeFeriados, hasta))) {
        if (!this.feriados[iso]) feriadosNuevos[iso] = motivo;
      }
      const feriadosTramo = { ...this.feriados, ...feriadosNuevos };

      const celdas = config.extender(this.cronograma, feriadosTramo, desde, hasta, this.vendedores);

      const filas = [];
      for (const [iso, c] of Object.entries(celdas)) {
        for (const turno of TURNOS) {
          const id = c[turno] && this._idPorNombre.get(c[turno]);
          if (id) filas.push({ punto_venta: this.id, fecha: iso, turno, vendedor_id: id });
        }
      }
      if (!filas.length) return { ok: false, motivo: 'No se generó ningún turno nuevo.' };

      const fechasFeriadas = Object.keys(feriadosNuevos);
      if (fechasFeriadas.length) {
        const { error } = await sb.from('feriados').upsert(
          Object.entries(feriadosNuevos).map(([fecha, motivo]) => ({ punto_venta: this.id, fecha, motivo })),
          { onConflict: 'punto_venta,fecha' });
        if (error) { avisarError('No se pudieron guardar los feriados.', error); return { ok: false, motivo: traducirDb(error) }; }

        // Un día que pasa a ser feriado no puede conservar turnos asignados:
        // quedarían invisibles en pantalla pero vivos en la base.
        const { error: errT } = await sb.from('turnos').delete()
          .eq('punto_venta', this.id).in('fecha', fechasFeriadas);
        if (errT) avisarError('No se pudieron liberar los turnos de los feriados nuevos.', errT);
      }

      // upsert y no insert: si dos admins entran a la vez, los dos calculan la
      // misma continuación a partir de los mismos datos, así que repetirla no
      // debe fallar ni duplicar.
      for (let i = 0; i < filas.length; i += 200) {
        const { error } = await sb.from('turnos')
          .upsert(filas.slice(i, i + 200), { onConflict: 'punto_venta,fecha,turno' });
        if (error) { avisarError('No se pudo guardar la extensión.', error); return { ok: false, motivo: traducirDb(error) }; }
      }

      await this.cargar();
      this.onCambio?.(this);
      return {
        ok: true, desde, hasta,
        turnos: filas.length,
        feriados: Object.keys(feriadosNuevos).length,
      };
    },

    // --------------------------------------------------------
    //  HISTORIAL Y REVISIONES
    // --------------------------------------------------------
    async registrarHistorial(entradas) {
      const lote = Array.isArray(entradas) ? entradas : [entradas];
      if (!lote.length) return;
      this.historial.push(...lote);
      if (!esAdmin()) return;
      const autor = getSession()?.uid || null;
      const { error } = await sb.from('historial').insert(lote.map((e) => ({
        punto_venta: this.id,
        regla: e.regla,
        estado: e.estado,
        descripcion: e.descripcion,
        diff_antes: e.diff?.antes || null,
        diff_despues: e.diff?.despues || null,
        autor,
      })));
      if (error) console.error('Historial:', error);
    },

    async limpiarHistorial() {
      this.historial = [];
      this.onCambio?.(this);
      if (!esAdmin()) return;
      const { error } = await sb.from('historial').delete().eq('punto_venta', this.id);
      if (error) avisarError('No se pudo limpiar el historial.', error);
    },

    /**
     * Deja de dar por revisada una semana.
     *
     * La firma guardada significa "esto ya se miró y no cambió desde
     * entonces". Si la semana tiene problemas sin resolver, esa afirmación
     * es falsa: hay que mirarla de nuevo la próxima vez.
     */
    async olvidarRevision(lunes) {
      if (this.revisiones[lunes] === undefined) return;
      delete this.revisiones[lunes];
      if (!esAdmin()) return;
      await sb.from('revisiones').delete().match({ punto_venta: this.id, lunes });
    },

    async guardarRevision(lunes, firma) {
      this.revisiones[lunes] = firma;
      if (!esAdmin()) return;
      await sb.from('revisiones')
        .upsert({ punto_venta: this.id, lunes, firma }, { onConflict: 'punto_venta,lunes' });
    },

    // --------------------------------------------------------
    //  EXPORTAR
    // --------------------------------------------------------
    exportarCSV() {
      const rows = [['Fecha', 'Día', ...TURNOS.map(etiquetaTitulo), 'Nota']];
      for (const iso of Object.keys(this.cronograma).sort()) {
        const c = this.cronograma[iso];
        const dia = DIAS_LARGOS[fromISO(iso).getDay()];
        let man = '', tar = '', nota = '';
        if (c.holiday) nota = `FERIADO: ${this.feriados[iso] || ''}`;
        else if (c.closed) nota = 'CERRADO';
        else { man = c.manana || ''; tar = c.tarde || ''; }
        rows.push([iso, dia, man, tar, nota]);
      }
      // BOM para que Excel en Windows respete los acentos.
      const csv = '﻿' + rows
        .map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','))
        .join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `cronograma_${this.id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    },
  };
}
