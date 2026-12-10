-- ============================================================
--  NOTIFICACIONES PUSH
-- ============================================================
-- Misma forma que en Sepelio Fleet, que ya tiene esto andando: una fila por
-- dispositivo, no por persona. La misma vendedora puede tener la app en el
-- teléfono y en la computadora del local, y las dos tienen que sonar; el
-- navegador entrega un endpoint distinto para cada una.
--
-- Lo que se guarda es lo que devuelve el navegador al suscribirse: una URL
-- del servicio de push (Google en Android, Apple en iPhone, Mozilla en
-- Firefox) y dos claves con las que se cifra el mensaje. El contenido viaja
-- cifrado de punta a punta: el servicio de push lo entrega sin poder leerlo.

create table if not exists suscripciones_push (
  id           bigint generated always as identity primary key,
  perfil_id    uuid not null references perfiles(id) on delete cascade,
  endpoint     text not null,
  p256dh       text not null,
  auth         text not null,
  -- Descripción corta ("Android · Chrome") para que la persona reconozca cuál
  -- está dando de baja. Sin datos personales.
  dispositivo  text,
  creada       timestamptz not null default now(),
  ultimo_envio timestamptz,

  constraint suscripciones_push_endpoint_ck
    check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  constraint suscripciones_push_claves_ck
    check (length(p256dh) between 20 and 200 and length(auth) between 8 and 100),
  constraint suscripciones_push_dispositivo_ck
    check (dispositivo is null or length(dispositivo) <= 120)
);

-- Un dispositivo pertenece a una sola persona a la vez. Unique y no un índice
-- común: si alguien reinstala la app, el navegador puede devolver el mismo
-- endpoint, y una fila duplicada haría sonar el teléfono dos veces por aviso.
create unique index if not exists suscripciones_push_endpoint_uq
  on suscripciones_push (endpoint);
create index if not exists suscripciones_push_perfil_idx
  on suscripciones_push (perfil_id);

alter table suscripciones_push enable row level security;

-- Cada uno ve sólo sus dispositivos. El admin no necesita ver los endpoints
-- de nadie: quien manda los avisos es la Edge Function, con service_role, que
-- no pasa por estas policies.
drop policy if exists "suscripciones propias" on suscripciones_push;
create policy "suscripciones propias"
  on suscripciones_push for select
  using (perfil_id = auth.uid());

-- Las altas y bajas van por las funciones de abajo, no por insert directo: el
-- caso del navegador que cambia de dueño no se puede resolver con una policy.

-- ------------------------------------------------------------
--  ALTA
-- ------------------------------------------------------------
-- Devuelve el id de la suscripción. Si el endpoint ya existía:
--   · es de la misma persona → actualiza las claves (el navegador las rota);
--   · es de otra            → se la queda la que está activando ahora, que es
--     quien tiene el navegador en la mano. Si no, la computadora del local le
--     seguiría avisando a quien la usó el mes pasado.
create or replace function registrar_suscripcion_push(
  p_endpoint text, p_p256dh text, p_auth text, p_dispositivo text default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id bigint;
  v_dueno uuid;
begin
  if v_uid is null or not exists (
    select 1 from perfiles where id = v_uid and activo
  ) then
    raise exception 'Necesitás una sesión activa para activar las notificaciones'
      using errcode = 'insufficient_privilege';
  end if;

  select id, perfil_id into v_id, v_dueno
    from suscripciones_push where endpoint = p_endpoint;

  if found then
    update suscripciones_push
       set perfil_id = v_uid,
           p256dh = p_p256dh,
           auth = p_auth,
           dispositivo = left(p_dispositivo, 120)
     where id = v_id;
    return v_id;
  end if;

  insert into suscripciones_push (perfil_id, endpoint, p256dh, auth, dispositivo)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_dispositivo, 120))
  returning id into v_id;
  return v_id;
end $$;

-- ------------------------------------------------------------
--  BAJA
-- ------------------------------------------------------------
create or replace function quitar_suscripcion_push(p_endpoint text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return; end if;
  delete from suscripciones_push
   where endpoint = p_endpoint and perfil_id = auth.uid();
end $$;

revoke all on function registrar_suscripcion_push(text, text, text, text) from public;
revoke all on function quitar_suscripcion_push(text) from public;
grant execute on function registrar_suscripcion_push(text, text, text, text) to authenticated;
grant execute on function quitar_suscripcion_push(text) to authenticated;
