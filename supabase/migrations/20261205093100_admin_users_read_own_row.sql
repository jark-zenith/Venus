-- Lets a signed-in user learn only whether THEY are an admin (their own row). The admin list stays hidden.
grant select on public.admin_users to authenticated;
create policy "Users read own admin row" on public.admin_users for select to authenticated using (user_id = (select auth.uid()));
