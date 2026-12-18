-- =====================================================================
-- HT Portage — v25 : CRM (pipeline des leads candidats)
-- À exécuter une fois dans Supabase › SQL Editor, APRÈS espace-v24.sql. Peut être relancé sans risque.
--
-- Un lead = une personne qu'on prospecte ou qui s'est manifestée (Boond, ancien collaborateur,
-- simulateur, contact, alerte missions, candidature, cooptation, LinkedIn…).
-- Étapes : à contacter → contacté → intéressé → simulation → dossier → contrat → signé (ou perdu).
-- Les 3 dernières avancent toutes seules : compte créé (dossier), contrat envoyé en signature (contrat),
-- consultant actif (signé). Réservé aux administrateurs.
-- =====================================================================

create table if not exists public.crm_leads (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  nom                 text not null check (length(trim(nom)) between 1 and 160),
  email               text check (email is null or length(email) <= 200),
  telephone           text check (telephone is null or length(telephone) <= 40),
  ville               text check (ville is null or length(ville) <= 100),
  metier              text check (metier is null or length(metier) <= 200),
  competences         text check (competences is null or length(competences) <= 2000),
  tjm                 integer check (tjm is null or tjm between 0 and 5000),
  disponibilite       date,
  source              text not null default 'boond'
                      check (source in ('boond', 'ancien_collaborateur', 'simulateur', 'contact', 'alerte', 'candidature', 'cooptation', 'linkedin', 'autre')),
  boond_ref           text check (boond_ref is null or length(boond_ref) <= 300),
  etape               text not null default 'a_contacter'
                      check (etape in ('a_contacter', 'contacte', 'interesse', 'simulation', 'dossier', 'contrat', 'signe', 'perdu')),
  motif_perte         text check (motif_perte is null or length(motif_perte) <= 300),
  responsable         uuid references auth.users (id) on delete set null,
  prochaine_action    text check (prochaine_action is null or length(prochaine_action) <= 300),
  prochaine_action_le date,
  ne_plus_contacter   boolean not null default false,
  profil_id           uuid references public.profils (id) on delete set null,
  origine_table       text,
  origine_id          uuid,
  notes               text check (notes is null or length(notes) <= 5000)
);
create unique index if not exists crm_leads_origine_uidx on public.crm_leads (origine_table, origine_id) where origine_id is not null;
create index if not exists crm_leads_email_idx on public.crm_leads (lower(email));
create index if not exists crm_leads_etape_idx on public.crm_leads (etape, prochaine_action_le);

create table if not exists public.crm_activites (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.crm_leads (id) on delete cascade,
  created_at  timestamptz not null default now(),
  auteur      uuid default auth.uid(),
  auteur_nom  text,
  type        text not null check (type in ('appel', 'email', 'sms', 'linkedin', 'rdv', 'note', 'etape')),
  resultat    text check (resultat is null or length(resultat) <= 100),
  contenu     text check (contenu is null or length(contenu) <= 4000)
);
create index if not exists crm_activites_lead_idx on public.crm_activites (lead_id, created_at desc);

alter table public.crm_leads enable row level security;
alter table public.crm_activites enable row level security;
revoke all on public.crm_leads, public.crm_activites from anon;
grant select, insert, update, delete on public.crm_leads, public.crm_activites to authenticated;
drop policy if exists "crm_leads_admin" on public.crm_leads;
create policy "crm_leads_admin" on public.crm_leads for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "crm_activites_admin" on public.crm_activites;
create policy "crm_activites_admin" on public.crm_activites for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Auteur des activités (nom affiché) et date de mise à jour du lead
create or replace function public.crm_activite_auteur()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.auteur := auth.uid();
  new.auteur_nom := coalesce(
    (select nullif(trim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from public.profils p where p.id = auth.uid()),
    (select email from auth.users where id = auth.uid()),
    'Automatique');
  update public.crm_leads set updated_at = now() where id = new.lead_id;
  return new;
end $$;
drop trigger if exists crm_activite_auteur on public.crm_activites;
create trigger crm_activite_auteur before insert on public.crm_activites for each row execute function public.crm_activite_auteur();

create or replace function public.crm_lead_maj()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.email is not null then new.email := lower(trim(new.email)); end if;
  return new;
end $$;
drop trigger if exists crm_lead_maj on public.crm_leads;
create trigger crm_lead_maj before insert or update on public.crm_leads for each row execute function public.crm_lead_maj();

-- Journal (actions des administrateurs)
drop trigger if exists journal_crm_leads on public.crm_leads;
create trigger journal_crm_leads after insert or update or delete on public.crm_leads for each row execute function public.journaliser();

-- ---------------------------------------------------------------------
-- Avancement automatique
-- ---------------------------------------------------------------------
create or replace function public.crm_avancer(p_lead uuid, p_etape text, p_texte text)
returns void language plpgsql security definer set search_path = public as $$
declare rang text[] := array['a_contacter', 'contacte', 'interesse', 'simulation', 'dossier', 'contrat', 'signe'];
        actuelle text;
begin
  select etape into actuelle from public.crm_leads where id = p_lead;
  if actuelle is null or actuelle = 'perdu' then return; end if;
  if array_position(rang, actuelle) >= array_position(rang, p_etape) then return; end if;
  update public.crm_leads set etape = p_etape where id = p_lead;
  insert into public.crm_activites (lead_id, type, resultat, contenu) values (p_lead, 'etape', p_etape, p_texte);
end $$;
revoke execute on function public.crm_avancer(uuid, text, text) from public, anon, authenticated;

-- Compte créé dans l'espace → lead relié, étape « dossier »
create or replace function public.crm_sur_profil()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if new.email is null then return new; end if;
  for l in select id from public.crm_leads where lower(email) = lower(new.email) and (profil_id is null or profil_id = new.id) loop
    update public.crm_leads set profil_id = new.id where id = l.id and profil_id is null;
    perform public.crm_avancer(l.id, 'dossier', 'Compte créé dans l''espace consultant');
    if new.statut = 'consultant' then perform public.crm_avancer(l.id, 'signe', 'Devenu consultant'); end if;
  end loop;
  return new;
end $$;
drop trigger if exists crm_sur_profil on public.profils;
create trigger crm_sur_profil after insert or update of statut, email on public.profils for each row execute function public.crm_sur_profil();

-- Contrat envoyé en signature → étape « contrat »
create or replace function public.crm_sur_document()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if new.yousign_sr_id is null or new.type not in ('cdi', 'annexe') then return new; end if;
  for l in select id from public.crm_leads where profil_id = new.user_id loop
    perform public.crm_avancer(l.id, 'contrat', 'Contrat envoyé en signature');
  end loop;
  return new;
end $$;
drop trigger if exists crm_sur_document on public.documents;
create trigger crm_sur_document after insert or update of yousign_sr_id on public.documents for each row execute function public.crm_sur_document();

-- ---------------------------------------------------------------------
-- Import des demandes reçues (simulations, contacts, alertes, candidatures, cooptations)
-- Ne crée que les leads absents (une demande n'est importée qu'une fois). Renvoie le nombre créé.
-- ---------------------------------------------------------------------
create or replace function public.crm_importer_demandes()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; k integer;
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs'; end if;

  insert into public.crm_leads (nom, email, telephone, tjm, source, etape, notes, origine_table, origine_id, created_at)
  select coalesce(nullif(trim(c.nom), ''), c.email, 'Contact'), c.email, c.telephone, c.tjm,
         case when c.type ilike '%simul%' then 'simulateur' when c.type ilike '%alerte%' or c.situation ilike 'Alerte missions%' then 'alerte' else 'contact' end,
         'a_contacter', left(concat_ws(E'\n', c.situation, c.message, case when c.net_estime is not null then 'Net estimé : ' || c.net_estime || ' €' end), 5000),
         'contacts', c.id, c.created_at
  from public.contacts c
  on conflict (origine_table, origine_id) where origine_id is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  insert into public.crm_leads (nom, email, telephone, tjm, source, etape, notes, origine_table, origine_id, created_at)
  select coalesce(nullif(trim(c.nom), ''), c.email, 'Candidat'), c.email, c.telephone, c.tjm_souhaite, 'candidature', 'a_contacter',
         left(concat_ws(E'\n', case when c.mission_ref is not null then 'Offre ' || c.mission_ref end, case when c.disponibilite is not null then 'Disponibilité : ' || c.disponibilite end, c.message), 5000),
         'candidatures', c.id, c.created_at
  from public.candidatures c
  on conflict (origine_table, origine_id) where origine_id is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  insert into public.crm_leads (nom, email, telephone, source, etape, notes, origine_table, origine_id, created_at)
  select coalesce(nullif(trim(r.contact_nom), ''), r.contact_email, 'Recommandé'), r.contact_email, r.contact_telephone, 'cooptation', 'a_contacter',
         left(concat_ws(E'\n', 'Recommandé par ' || coalesce(r.ambassadeur_nom, r.ambassadeur_email), r.details), 5000),
         'recommandations', r.id, r.created_at
  from public.recommandations r
  on conflict (origine_table, origine_id) where origine_id is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- relier les leads aux comptes existants (même e-mail)
  update public.crm_leads l set profil_id = p.id from public.profils p
   where l.profil_id is null and l.email is not null and lower(p.email) = l.email;
  return n;
end $$;
revoke execute on function public.crm_importer_demandes() from public, anon;
grant execute on function public.crm_importer_demandes() to authenticated;

select 'ok' as resultat;
