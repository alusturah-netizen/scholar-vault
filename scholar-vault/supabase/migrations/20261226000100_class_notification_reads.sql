begin;

create table if not exists public.class_notification_reads (
  class_id uuid not null references public.classes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  primary key (class_id, user_id)
);

create index if not exists class_notification_reads_user_idx on public.class_notification_reads (user_id);

alter table public.class_notification_reads enable row level security;

grant select, insert, update, delete on public.class_notification_reads to authenticated;
revoke all on public.class_notification_reads from anon;

drop policy if exists notification_reads_own_select on public.class_notification_reads;
create policy notification_reads_own_select on public.class_notification_reads
  for select to authenticated using (user_id = auth.uid() and public.is_class_member(class_id));

drop policy if exists notification_reads_own_insert on public.class_notification_reads;
create policy notification_reads_own_insert on public.class_notification_reads
  for insert to authenticated with check (user_id = auth.uid() and public.is_class_member(class_id));

drop policy if exists notification_reads_own_update on public.class_notification_reads;
create policy notification_reads_own_update on public.class_notification_reads
  for update to authenticated using (user_id = auth.uid() and public.is_class_member(class_id))
  with check (user_id = auth.uid() and public.is_class_member(class_id));

drop policy if exists notification_reads_own_delete on public.class_notification_reads;
create policy notification_reads_own_delete on public.class_notification_reads
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists portal_email_allowlist_restrictive on public.class_notification_reads;
create policy portal_email_allowlist_restrictive on public.class_notification_reads
  as restrictive for all to authenticated using (public.is_school_user()) with check (public.is_school_user());

do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_announcements'
  ) then
    alter publication supabase_realtime add table public.class_announcements;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_meetings'
  ) then
    alter publication supabase_realtime add table public.class_meetings;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_resources'
  ) then
    alter publication supabase_realtime add table public.class_resources;
  end if;
end $$;

commit;
