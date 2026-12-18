-- HT Portage — espace v27 : rubrique « Formation commerciale » de l'administration.
-- Fiches en Markdown, éditables par les administrateurs : kit de prospection et livret d'accueil.
-- Le contenu vit en base (et non dans le dépôt public) : seuls les administrateurs le lisent.

create table if not exists public.ressources (
  id uuid primary key default gen_random_uuid(),
  categorie text not null check (categorie in ('prospection','onboarding')),
  ordre int not null default 100,
  titre text not null check (length(titre) between 1 and 200),
  contenu text not null default '' check (length(contenu) <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  maj_par uuid references auth.users(id) on delete set null,
  maj_par_nom text
);
alter table public.ressources enable row level security;
drop policy if exists ressources_admin on public.ressources;
create policy ressources_admin on public.ressources for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.ressources_maj() returns trigger language plpgsql security definer set search_path = public as $f$
begin
  new.updated_at := now();
  new.maj_par := auth.uid();
  select coalesce(nullif(trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')), ''), p.email) into new.maj_par_nom
    from public.profils p where p.id = auth.uid();
  return new;
end $f$;
drop trigger if exists ressources_maj on public.ressources;
create trigger ressources_maj before insert or update on public.ressources for each row execute function public.ressources_maj();

-- Les fiches de départ (kit de prospection, livret d'accueil) sont chargées directement en base :
-- contenu interne, il ne doit pas figurer dans ce dépôt public.
