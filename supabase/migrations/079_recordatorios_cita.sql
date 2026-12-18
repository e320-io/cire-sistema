-- Recordatorio de cita por WhatsApp (día antes) con botones "Confirmo" / "Quiero reagendar".
-- INACTIVO por defecto: agenda_sucursales.recordatorio_activo = false y las plantillas aún no se crean en Meta.
alter table agenda_sucursales add column if not exists recordatorio_activo boolean not null default false;

create table if not exists recordatorios_cita (
  id           uuid primary key default gen_random_uuid(),
  sucursal     text not null,                 -- slug de agenda_sucursales
  event_id     text not null,                 -- id del evento de Google Calendar
  inicio       timestamptz not null,
  tel          text not null,                 -- 10 dígitos
  nombre       text,
  servicio     text,
  estado       text not null default 'enviado' check (estado in ('enviado','confirmada','reagendar','error')),
  wamid        text,
  error        text,
  enviado_en   timestamptz not null default now(),
  respuesta_en timestamptz,
  unique (sucursal, event_id, inicio)
);
create index if not exists recordatorios_cita_estado on recordatorios_cita (sucursal, inicio desc);
alter table recordatorios_cita enable row level security;  -- sin políticas: solo las funciones (service role)
