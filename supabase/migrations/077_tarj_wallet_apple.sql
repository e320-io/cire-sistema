-- Pases de Apple Wallet. `tarj_wallet_apple`: huella del contenido de cada pase y cuándo cambió por última vez (la usa Wallet para saber qué actualizar).
-- `tarj_wallet_apple_registros`: teléfonos que agregaron el pase (Apple los registra solos) y su token para avisarles por notificación push.
create table if not exists tarj_wallet_apple (
  clienta_id     uuid primary key references tarj_clientas(id) on delete cascade,
  huella         text not null,
  actualizado_en timestamptz not null default now()
);
create table if not exists tarj_wallet_apple_registros (
  dispositivo text not null,
  clienta_id  uuid not null references tarj_clientas(id) on delete cascade,
  push_token  text not null,
  creado_en   timestamptz not null default now(),
  primary key (dispositivo, clienta_id)
);
create index if not exists tarj_wallet_apple_reg_clienta on tarj_wallet_apple_registros (clienta_id);
alter table tarj_wallet_apple enable row level security;            -- sin políticas: solo las funciones (service role)
alter table tarj_wallet_apple_registros enable row level security;
