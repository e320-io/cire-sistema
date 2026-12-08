-- Reporte "Anuncios": qué creativos de Meta traen clientas y ventas (ROAS por creativo).
-- Versión de validación: el reporte es un HTML armado fuera del sistema y se guarda aquí tal cual para verlo en la pestaña Anuncios.
-- Pendiente: que se genere solo (atribución del anuncio de origen viene de LeadSales, que hoy solo da MCP, y del webhook de Meta).
--
-- Quién escribe: scripts/publicar-reporte-anuncios.mjs (con la clave de servicio, a mano).
-- Quién lee: el tablero (clave pública), solo la pestaña Anuncios (admin y socias).

create table if not exists reporte_anuncios (
  id             text primary key,                    -- 'trimestre' (un reporte por clave)
  html           text not null,
  nota           text,                                -- periodo y fuentes, ej. "1-oct a 22-dic · datos al 7-dic"
  actualizado_en timestamptz not null default now()
);

alter table reporte_anuncios enable row level security;
drop policy if exists reporte_anuncios_leer on reporte_anuncios;
create policy reporte_anuncios_leer on reporte_anuncios for select to anon, authenticated using (true);
revoke insert, update, delete on reporte_anuncios from anon, authenticated;
grant select on reporte_anuncios to anon, authenticated;
