-- Fotos de avance: la clienta sube una foto después de cada sesión desde su tarjeta (con consentimiento), con comentario.
-- Premio: 8 sesiones con foto válida = facial de regalo. Las fotos viven en un bucket PRIVADO (se leen con enlaces firmados de 1 h).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avances', 'avances', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

create table if not exists tarj_fotos (
  id           uuid primary key default gen_random_uuid(),
  tarj_id      uuid not null references tarj_clientas(id) on delete cascade,
  sesion_fecha date not null,                  -- sesión a la que corresponde la foto
  sesion_n     int,
  paquete      text,
  zona         text,                           -- no se piden zonas íntimas
  path         text not null,                  -- ruta en el bucket 'avances'
  comentario   text,
  estado       text not null default 'pendiente' check (estado in ('pendiente','valida','rechazada')),
  revisado_por text,
  revisado_en  timestamptz,
  creado_en    timestamptz not null default now()
);
create index if not exists tarj_fotos_tarj on tarj_fotos (tarj_id, sesion_fecha);
alter table tarj_fotos enable row level security;  -- sin políticas: solo las funciones (service role)

-- Consentimiento expreso (dato sensible): una fila por clienta; uso = solo interno (seguimiento de su avance), salvo permiso aparte
create table if not exists tarj_fotos_consentimiento (
  tarj_id     uuid primary key references tarj_clientas(id) on delete cascade,
  aceptado_en timestamptz not null default now(),
  version     text not null default 'v1-uso-interno'
);
alter table tarj_fotos_consentimiento enable row level security;

-- Los premios por fotos reusan tarj_premios (estrellas = 0, origen = 'fotos')
alter table tarj_premios add column if not exists origen text not null default 'estrellas';
