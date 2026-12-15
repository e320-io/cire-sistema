-- Revisión de wallets (tarjetas de sellos) desde Clientas → "Tarjeta por revisar".
-- Quien revisa marca cada tarjeta como "Está bien" o "Algo está mal" (con motivo y nota). Una fila por clienta (la última revisión);
-- se guarda también cómo se veía la tarjeta en ese momento (snapshot) para poder corregir el cálculo después aunque los datos cambien.
-- `resuelto` es para la segunda etapa: marcar qué errores ya se corrigieron.

create table if not exists tarj_revision (
  tarj_id       uuid primary key references tarj_clientas(id) on delete cascade,
  veredicto     text not null check (veredicto in ('bien', 'mal')),
  motivos       text[] not null default '{}',
  nota          text,
  snapshot      jsonb,
  revisado_por  text,
  revisado_en   timestamptz not null default now(),
  resuelto      boolean not null default false,
  resuelto_en   timestamptz,
  resuelto_nota text
);
create index if not exists tarj_revision_veredicto_idx on tarj_revision (veredicto, resuelto);

alter table tarj_revision enable row level security;
drop policy if exists tarj_revision_leer on tarj_revision;
create policy tarj_revision_leer on tarj_revision for select to anon, authenticated using (true);
drop policy if exists tarj_revision_insertar on tarj_revision;
create policy tarj_revision_insertar on tarj_revision for insert to anon, authenticated with check (true);
drop policy if exists tarj_revision_actualizar on tarj_revision;
create policy tarj_revision_actualizar on tarj_revision for update to anon, authenticated using (true) with check (true);
revoke all on tarj_revision from anon, authenticated;
grant select, insert, update on tarj_revision to anon, authenticated;
