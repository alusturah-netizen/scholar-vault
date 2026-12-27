begin;

create table if not exists public.class_board_scenes (
  class_id uuid primary key references public.classes(id) on delete cascade,
  updated_by uuid not null references public.profiles(id) on delete restrict,
  elements jsonb not null default '[]'::jsonb,
  files jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.class_board_scenes enable row level security;
grant select, insert, update, delete on public.class_board_scenes to authenticated;

drop policy if exists class_board_scenes_read_members on public.class_board_scenes;
create policy class_board_scenes_read_members on public.class_board_scenes
  for select to authenticated using (public.is_class_member(class_id));

drop policy if exists class_board_scenes_insert_members on public.class_board_scenes;
create policy class_board_scenes_insert_members on public.class_board_scenes
  for insert to authenticated with check (public.is_class_member(class_id) and updated_by = auth.uid());

drop policy if exists class_board_scenes_update_members on public.class_board_scenes;
create policy class_board_scenes_update_members on public.class_board_scenes
  for update to authenticated using (public.is_class_member(class_id))
  with check (public.is_class_member(class_id) and updated_by = auth.uid());

drop policy if exists class_board_scenes_delete_owner on public.class_board_scenes;
create policy class_board_scenes_delete_owner on public.class_board_scenes
  for delete to authenticated using (public.is_class_owner(class_id));

do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_board_scenes'
  ) then
    alter publication supabase_realtime add table public.class_board_scenes;
  end if;
end $$;

commit;
