-- Lead magnet de ciredepilacion.com: personas que dejan su nombre y correo en el cuadrito del bono ($200) y reciben un código por correo.
-- La lista "oficial" para mandar campañas vive en Resend; esta tabla es la copia del sistema para verlas en Clientas → Lead magnet,
-- validar el código cuando escriben por WhatsApp y marcarlo como usado.
--
-- Quién escribe:
--   · la función lead-bono (service role), llamada por el sitio al registrarse y al darse de baja → inserta / actualiza.
--   · el tablero (clave pública) → solo puede leer y marcar "usado" (no puede crear ni borrar leads).

create table if not exists leads_bono (
  correo        text primary key check (correo = lower(correo) and correo like '%@%'),
  nombre        text not null,
  codigo        text,                                   -- CIRE200-XXXX (uno por correo; si se vuelve a registrar con bono vigente se reenvía el mismo)
  vence         date,                                   -- fecha de vencimiento del código (hora de CDMX)
  origen        text,                                   -- página del sitio donde se registró (/laser/cuerpo-completo …)
  fuente        text not null default 'bono_web',       -- bono_web · (después) tienda
  baja          boolean not null default false,         -- pidió no recibir promociones (el código sigue valiendo)
  baja_en       timestamptz,
  usado_en      timestamptz,                            -- el equipo marcó el bono como usado
  usado_por     text,
  usado_sucursal text,
  creado_en     timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists leads_bono_codigo_idx on leads_bono (codigo);
create index if not exists leads_bono_creado_idx on leads_bono (creado_en desc);

alter table leads_bono enable row level security;
drop policy if exists leads_bono_leer on leads_bono;
create policy leads_bono_leer on leads_bono for select to anon, authenticated using (true);
drop policy if exists leads_bono_marcar_usado on leads_bono;
create policy leads_bono_marcar_usado on leads_bono for update to anon, authenticated using (true) with check (true);
-- El tablero solo puede tocar las columnas de "usado" (los datos del lead los escribe la función).
revoke insert, update, delete on leads_bono from anon, authenticated;
grant select on leads_bono to anon, authenticated;
grant update (usado_en, usado_por, usado_sucursal) on leads_bono to anon, authenticated;

-- Vista para la pestaña: suma si ese correo ya es clienta (ficha del POS con el mismo correo).
create or replace view leads_bono_vista as
select l.*,
       c.id              as clienta_id,
       c.nombre          as clienta_nombre,
       c.sucursal_nombre as clienta_sucursal
from leads_bono l
left join lateral (
  select c.id, c.nombre, c.sucursal_nombre
  from clientas c
  where lower(trim(c.email)) = l.correo
  order by c.created_at desc nulls last
  limit 1
) c on true;
grant select on leads_bono_vista to anon, authenticated;
