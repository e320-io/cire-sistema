-- La agenda en línea (/agendar y /agendar-equipo) ofrece horarios un año hacia adelante (antes 21 días: solo el mes en curso).
alter table agenda_sucursales alter column dias_adelante set default 365;
update agenda_sucursales set dias_adelante = 365 where dias_adelante < 365;
