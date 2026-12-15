-- Sincronización diaria de ventas_candidatas (citas rojas del mes en Google Calendar). 7:00 am México = 13:00 UTC.
-- Requiere pg_net (igual que los crons de sync-zettle).
select cron.schedule(
  'ventas-candidatas-diario',
  '0 13 * * *',
  $$
  select net.http_post(
    url     := 'https://jsiobnixoibpanhnbxvj.supabase.co/functions/v1/ventas-candidatas',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpzaW9ibml4b2licGFuaG5ieHZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMxODQ4ODQsImV4cCI6MjA4ODc2MDg4NH0.BC4H563Odhnb6ZJB89sRBaTSF4LE7SX7Oh6gkNjvT7w"}'::jsonb,
    body    := '{}'::jsonb
  );
  $$
);
