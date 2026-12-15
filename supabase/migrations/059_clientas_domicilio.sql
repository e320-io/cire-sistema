-- Base central de clientas: domicilio + geolocalización para el mapa del negocio (pestaña "Clientas").
-- Se extiende la tabla operativa `clientas` (no se crea otra). Todo es opcional/nullable.
alter table clientas
  add column if not exists email text,
  add column if not exists sexo text,
  add column if not exists fecha_ingreso date,
  add column if not exists direccion text,          -- texto original capturado
  add column if not exists colonia text,
  add column if not exists alcaldia text,           -- alcaldía (CDMX) o municipio (Edomex)
  add column if not exists estado text,
  add column if not exists cp text,
  add column if not exists lat numeric,
  add column if not exists lng numeric,
  -- exactitud del punto: 'calle' | 'colonia' | 'alcaldia' | 'sin_ubicar'
  add column if not exists geo_precision text,
  add column if not exists geo_fuente text,         -- 'nominatim' | 'manual'
  add column if not exists geo_actualizado timestamptz;

create index if not exists clientas_telefono_idx on clientas (telefono);
create index if not exists clientas_geo_idx on clientas (sucursal_id) where lat is not null;
