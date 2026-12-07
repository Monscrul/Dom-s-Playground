create table public.workbench_owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.workbench_bank (
  id text primary key,
  version bigint not null,
  payload jsonb not null,
  next_deadline bigint
);

create table public.workbench_activity (
  id text primary key,
  version bigint not null,
  payload jsonb not null,
  next_deadline bigint
);

create table public.workbench_jobs (
  id text primary key,
  version bigint not null,
  payload jsonb not null,
  next_deadline bigint
);

create index workbench_activity_due_idx on public.workbench_activity (next_deadline)
  where next_deadline is not null;

alter table public.workbench_owners enable row level security;
alter table public.workbench_bank enable row level security;
alter table public.workbench_activity enable row level security;
alter table public.workbench_jobs enable row level security;

revoke all on public.workbench_owners, public.workbench_bank, public.workbench_activity, public.workbench_jobs from anon, authenticated;
grant select on public.workbench_owners to authenticated;
grant all on public.workbench_owners, public.workbench_bank, public.workbench_activity, public.workbench_jobs to service_role;

create policy "Account can read its owner membership" on public.workbench_owners
  for select to authenticated using ((select auth.uid()) = user_id);
