-- Marca de dónde salió una ficha de `clientas`. 'calendario' = creada desde la pestaña Clientas a partir de una clienta del Google Calendar
-- que no tenía ficha (scripts/crear-fichas-calendario.mjs). Permite identificarlas, auditarlas y, si hiciera falta, deshacerlas.
alter table clientas add column if not exists ficha_origen text;
