-- =====================================================================
-- HT Portage — v26 : CRM, un candidat Boond ne peut être qu'une fois dans le pipeline
-- (protège contre deux imports simultanés du même fichier). Après espace-v25.sql.
-- =====================================================================
create unique index if not exists crm_leads_boond_uidx on public.crm_leads (upper(boond_ref)) where boond_ref is not null;
select 'ok' as resultat;
