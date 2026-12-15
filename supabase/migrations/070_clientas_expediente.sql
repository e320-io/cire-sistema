-- Datos del expediente en papel (hoja que llena la clienta): número de expediente, tickets/recibos anotados a mano y promo.
-- Todo opcional. Se llena con scripts/importar-expedientes-coapa.mjs.
alter table clientas
  add column if not exists expediente text,
  add column if not exists tickets_papel text[],
  add column if not exists promo_papel text;
