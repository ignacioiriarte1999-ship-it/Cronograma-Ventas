-- ============================================================
--  HISTORIAL DE AVISOS
-- ============================================================
-- Una notificación push es algo que pasa y se desvanece. Si el teléfono estaba
-- apagado, si la persona todavía no activó las notificaciones, si las tiene
-- bloqueadas, o si la descartó de un manotazo sin leerla, no queda rastro de
-- que se le avisó. Esta tabla es ese rastro.
--
-- Se escribe siempre, haya o no un dispositivo al que entregar: lo que importa
-- registrar es que el aviso se produjo, no que haya sonado un teléfono. Por eso
-- vale aunque nadie tenga las notificaciones activadas — y de hecho ese es el
-- caso más útil, porque es cuando el push no sirve de nada.

create table if not exists avisos (
  id bigint generated always as identity primary key,
  perfil_id uuid not null references perfiles(id) on delete cascade,
  tipo text not null,
  titulo text not null,
  cuerpo text,
  link text,
  creado timestamptz not null default now(),
  leido_en timestamptz,
  constraint avisos_tipo_ck check (length(tipo) between 1 and 40),
  constraint avisos_titulo_ck check (length(titulo) between 1 and 200),
  constraint avisos_cuerpo_ck check (cuerpo is null or length(cuerpo) <= 600),
  -- Sólo rutas internas. El link termina en un location.href del navegador:
  -- si se aceptara un http:// cualquiera, un aviso sería un enlace a donde
  -- fuera, firmado por la app.
  constraint avisos_link_ck check (
    link is null or (link like '/%' and link not like '//%' and length(link) <= 300)
  )
);

-- La única consulta que se hace es "los míos, del más nuevo al más viejo".
create index if not exists avisos_perfil_creado_idx
  on avisos (perfil_id, creado desc);

alter table avisos enable row level security;

-- Cada uno ve los suyos y nada más. Ni siquiera el admin ve los ajenos: el
-- historial es una bandeja de entrada, no un registro de auditoría.
drop policy if exists "avisos propios" on avisos;
create policy "avisos propios"
  on avisos for select
  using (perfil_id = auth.uid());

-- No hay policy de insert ni de update a propósito. Los avisos los escribe la
-- Edge Function con service_role, que no pasa por estas policies, y marcar
-- leído va por la función de abajo. Con una policy de update, "marcar leído"
-- también habilitaría a reescribirse el título y el cuerpo de los avisos
-- propios: inofensivo hoy, pero es permiso regalado sin motivo.

-- ------------------------------------------------------------
--  MARCAR LEÍDOS
-- ------------------------------------------------------------
-- Todos de una, que es lo que hace la app al abrir la bandeja. No recibe ids:
-- así no hay forma de pedir que se marque el aviso de otra persona.
create or replace function marcar_avisos_leidos() returns void
language sql security definer set search_path = public, pg_temp as $$
  update avisos
     set leido_en = now()
   where perfil_id = auth.uid()
     and leido_en is null;
$$;

revoke all on function marcar_avisos_leidos() from public;
grant execute on function marcar_avisos_leidos() to authenticated;
