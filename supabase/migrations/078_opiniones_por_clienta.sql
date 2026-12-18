-- Evaluación de la sesión ligada a la clienta: el enlace del pase / del mensaje lleva el código privado de su tarjeta
-- (/opinion/<sucursal>?t=<token>), así la opinión queda con su nombre, su celular y la fecha de su última sesión.
alter table opiniones add column if not exists tarj_id uuid references tarj_clientas(id) on delete set null;
alter table opiniones add column if not exists sesion_fecha date;
create index if not exists opiniones_tarj on opiniones (tarj_id, sesion_fecha);

-- Mensajes ya enviados al pase de Wallet (para no repetir el mismo aviso de una sesión): una fila por clienta + tipo + referencia (fecha de la sesión)
create table if not exists tarj_wallet_mensajes (
  clienta_id uuid not null references tarj_clientas(id) on delete cascade,
  tipo       text not null,
  referencia text not null,
  creado_en  timestamptz not null default now(),
  primary key (clienta_id, tipo, referencia)
);
alter table tarj_wallet_mensajes enable row level security;  -- sin políticas: solo las funciones (service role)
