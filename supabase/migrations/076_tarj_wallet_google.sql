-- Pases de Google Wallet ya creados (uno por clienta). `huella` = resumen del contenido enviado a Google: así la actualización diaria
-- solo parchea los pases que cambiaron (wallet-google, acción "actualizar").
create table if not exists tarj_wallet_google (
  clienta_id     uuid primary key references tarj_clientas(id) on delete cascade,
  objeto_id      text not null,
  huella         text not null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
alter table tarj_wallet_google enable row level security;  -- sin políticas: solo las funciones (service role)
