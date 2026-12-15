-- Pasa a ventas_anuncios las candidatas de Calendar que LeadSales marca como lead Importante de anuncio (lead_anuncio) y que tienen precio.
-- Quedan con origen "No sé" y nota "Auto: …" para revisar paquete y origen en la tabla. Cita futura: solo cuenta el anticipo (pendiente);
-- si no hay anticipo conocido o falta el precio, se queda en el panel "Por revisar". La llama la función ventas-candidatas después de cada sincronización.
create or replace function promover_candidatas() returns int language plpgsql as $$
declare n int := 0; r record; nuevo uuid; hoy date := (now() at time zone 'America/Mexico_City')::date; futura boolean;
begin
  for r in select * from ventas_candidatas
           where estado = 'nueva' and lead_anuncio and coalesce(precio_sugerido,0) > 0
             and servicio in ('Láser CC','Bikini','Facial','HIFU 4D','Moldeo (drenaje)')
  loop
    futura := r.fecha > hoy;
    if futura and coalesce(r.anticipo_sugerido,0) <= 0 then continue; end if;
    insert into ventas_anuncios (nombre_clienta, fecha, sucursal, servicio, paquete, telefono, origen, notas, monto, anticipo, precio_total, liquidado, estado, fecha_liquidacion, creado_por)
    values (r.nombre, r.fecha, r.sucursal, r.servicio, coalesce(nullif(r.paquete,''),'Por revisar'), r.telefono, 'No sé', 'Auto: Calendar + LeadSales (revisar paquete y origen)',
            case when futura then least(r.anticipo_sugerido, r.precio_sugerido) else r.precio_sugerido end,
            least(coalesce(r.anticipo_sugerido,0), r.precio_sugerido), r.precio_sugerido,
            not futura, case when futura then 'pendiente' else 'liquidada' end, case when futura then null else r.fecha end, 'auto')
    returning id into nuevo;
    update ventas_candidatas set estado = 'agregada', venta_id = nuevo where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
