-- Segundo consentimiento (opcional): usar sus fotos de forma ANÓNIMA como caso de éxito en publicidad, redes sociales o el sitio web.
-- Se puede dar al subir la primera foto y cambiar después desde su tarjeta. Quien publique debe revisar uso_publicitario antes de usar una foto.
alter table tarj_fotos_consentimiento add column if not exists uso_publicitario boolean not null default false;
alter table tarj_fotos_consentimiento add column if not exists publicitario_en timestamptz;
alter table tarj_fotos_consentimiento add column if not exists publicitario_revocado_en timestamptz;
