-- Automation Workflows: per-org settings + run log for scheduled/manual
-- automations (auto-verify deployed changes, scheduled GEO checks,
-- stale-content alerts).
create table public.automation_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  auto_verify boolean not null default false,
  geo_checks boolean not null default false,
  stale_alerts boolean not null default false,
  stale_days integer not null default 30,
  updated_at timestamptz not null default now()
);
alter table public.automation_settings enable row level security;
create policy "members read automation_settings" on public.automation_settings
  for select using (organization_id in (select public.user_org_ids()));
create policy "editors+ manage automation_settings" on public.automation_settings
  for all using (public.user_has_role(organization_id, array['OWNER','ADMIN','MANAGER','EDITOR']::org_role[]));

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  trigger text not null, -- 'CRON' | 'MANUAL'
  results jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.automation_runs (organization_id, created_at desc);
alter table public.automation_runs enable row level security;
create policy "members read automation_runs" on public.automation_runs
  for select using (organization_id in (select public.user_org_ids()));
create policy "editors+ insert automation_runs" on public.automation_runs
  for insert with check (public.user_has_role(organization_id, array['OWNER','ADMIN','MANAGER','EDITOR']::org_role[]));
