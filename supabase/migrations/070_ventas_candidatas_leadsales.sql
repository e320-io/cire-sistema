-- Cruce con LeadSales: marca qué candidatas son leads "Importante" y cuáles además llegaron de un anuncio de Meta.
-- Lo llena Claude con el conector de LeadSales (cruce por teléfono); el panel muestra primero las marcadas.
alter table ventas_candidatas add column if not exists lead_importante boolean not null default false;
alter table ventas_candidatas add column if not exists lead_anuncio boolean not null default false;
alter table ventas_candidatas add column if not exists lead_id text;
alter table ventas_candidatas add column if not exists lead_etapa text;
