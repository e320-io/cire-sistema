-- Estados de entrega de WhatsApp (sent/delivered/read/failed) que Meta manda al webhook de la función wa-estados.
-- Sirve para saber por qué un mensaje aceptado por la API no llegó (código de error en `error_code`).
create table if not exists wa_estados (
  id          bigserial primary key,
  wamid       text not null,
  estado      text not null,          -- sent | delivered | read | failed
  tel         text,
  error_code  int,
  error_msg   text,
  categoria   text,                   -- marketing | utility | service ...
  meta_ts     timestamptz,
  recibido_en timestamptz not null default now()
);
create index if not exists wa_estados_wamid_idx on wa_estados (wamid);
create index if not exists wa_estados_recibido_idx on wa_estados (recibido_en desc);
alter table wa_estados enable row level security;  -- sin políticas: solo la función (service role) lo usa
