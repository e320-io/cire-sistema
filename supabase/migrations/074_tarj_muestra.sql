-- Muestra aleatoria de validación de wallets: tarjetas que NO estaban "por revisar" (nivel estricto/alta) y que recepción debe confirmar
-- ("Está bien" / "Algo está mal") para medir qué tan confiable es el cálculo. Una fila por tarjeta; `lote` identifica la tanda.
create table if not exists tarj_muestra (
  tarj_id   uuid primary key references tarj_clientas(id) on delete cascade,
  sucursal  text not null,
  estrato   text not null check (estrato in ('estricto', 'alta', 'cita_proxima')),
  lote      text not null,
  creado_en timestamptz not null default now()
);
create index if not exists tarj_muestra_lote_idx on tarj_muestra (lote, sucursal);

alter table tarj_muestra enable row level security;
drop policy if exists tarj_muestra_leer on tarj_muestra;
create policy tarj_muestra_leer on tarj_muestra for select to anon, authenticated using (true);
revoke all on tarj_muestra from anon, authenticated;
grant select on tarj_muestra to anon, authenticated;
