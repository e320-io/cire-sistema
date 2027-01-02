-- Cabinas adicionales donde solo caben servicios que NO son láser (facial, moldeo, HIFU, valoración...). Ver supabase/functions/_shared/cupo.ts.
-- 0 = la regla de siempre (cualquier evento ocupa un lugar de "capacidad").
-- Coapa se activa aparte, ya con las funciones publicadas:
--   update agenda_sucursales set cabinas_extra = 1 where slug = 'coapa';   (para regresar: = 0)
alter table agenda_sucursales add column if not exists cabinas_extra int not null default 0 check (cabinas_extra between 0 and 5);
