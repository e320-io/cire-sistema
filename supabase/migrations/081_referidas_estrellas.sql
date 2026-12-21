-- Referidas con estrellitas: la clienta que recomienda a una amiga gana ⭐ cuando la amiga (nueva) compra un paquete.
-- 3 ⭐ = facial de regalo · 5 ⭐ = sesión de moldeo (ver supabase/functions/_shared/estrellas.ts). Las estrellas se gastan al canjear.
create table if not exists tarj_referidas (
  id            uuid primary key default gen_random_uuid(),
  referente_id  uuid not null references tarj_clientas(id) on delete cascade,   -- la que recomienda (gana la ⭐)
  nueva_id      uuid references tarj_clientas(id) on delete set null,           -- la amiga (tarjeta)
  nueva_tel     text not null,                                                  -- 10 dígitos: una amiga solo cuenta una vez
  nueva_nombre  text,
  sucursal      text,                                                           -- donde la amiga compró
  estado        text not null default 'pendiente' check (estado in ('pendiente','abonada','rechazada')),
  motivo        text,                                                           -- cómo se abonó (ticket / manual) o por qué se rechazó
  ticket_id     uuid,
  registrado_por text,
  creado_en     timestamptz not null default now(),
  abonada_en    timestamptz,
  unique (nueva_tel)
);
create index if not exists tarj_referidas_referente on tarj_referidas (referente_id, estado);
alter table tarj_referidas enable row level security;  -- sin políticas: solo las funciones (service role)

create table if not exists tarj_premios (
  id           uuid primary key default gen_random_uuid(),
  tarj_id      uuid not null references tarj_clientas(id) on delete cascade,
  tipo         text not null check (tipo in ('facial','moldeo')),
  estrellas    int not null,                    -- lo que costó
  creado_en    timestamptz not null default now(),
  canjeado_por text
);
create index if not exists tarj_premios_tarj on tarj_premios (tarj_id);
alter table tarj_premios enable row level security;
