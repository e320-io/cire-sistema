-- La muestra de validación también puede incluir tarjetas en nivel "revisar" (para saber cuáles de esas dudas son errores reales).
alter table tarj_muestra drop constraint if exists tarj_muestra_estrato_check;
alter table tarj_muestra add constraint tarj_muestra_estrato_check check (estrato in ('estricto', 'alta', 'cita_proxima', 'revisar'));
