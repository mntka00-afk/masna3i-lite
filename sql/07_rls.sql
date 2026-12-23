-- masna3i-lite · 07 · RLS + الصلاحيات + triggers

-- الجداول اللي فيها factory_id
do $$
declare
  t text;
  tbls text[] := array[
    'money_accounts','models','cutting_operations','ready_lots','customers','sales','sale_lines',
    'sale_ready_allocations','invoices','invoice_lines','collections','collection_allocations',
    'money_movements','opening_balances','returns','return_lines'
  ];
  -- مستندات مرحّلة: مفيش حذف
  no_delete text[] := array['cutting_operations','invoices','sales','collections','returns'];
begin
  foreach t in array tbls loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (factory_id = private.current_factory_id())', t || '_read', t);

    execute format('drop policy if exists %I on public.%I', t || '_ins', t);
    execute format('create policy %I on public.%I for insert to authenticated
                    with check (factory_id = private.current_factory_id())', t || '_ins', t);

    execute format('drop policy if exists %I on public.%I', t || '_upd', t);
    execute format('create policy %I on public.%I for update to authenticated
                    using (factory_id = private.current_factory_id())
                    with check (factory_id = private.current_factory_id())', t || '_upd', t);

    if not (t = any(no_delete)) then
      execute format('drop policy if exists %I on public.%I', t || '_del', t);
      execute format('create policy %I on public.%I for delete to authenticated
                      using (factory_id = private.current_factory_id())', t || '_del', t);
    end if;

    execute format('drop trigger if exists set_factory_scope on public.%I', t);
    execute format('create trigger set_factory_scope before insert on public.%I
                    for each row execute function private.set_factory_scope()', t);

    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- المصانع
alter table public.factories enable row level security;
drop policy if exists factories_read on public.factories;
create policy factories_read on public.factories for select to authenticated
  using (id = private.current_factory_id());
drop policy if exists factories_upd on public.factories;
create policy factories_upd on public.factories for update to authenticated
  using (id = private.current_factory_id()) with check (id = private.current_factory_id());
grant select, update on public.factories to authenticated;
revoke all on public.factories from anon;

-- العضوية
alter table public.factory_memberships enable row level security;
drop policy if exists memberships_read on public.factory_memberships;
create policy memberships_read on public.factory_memberships for select to authenticated
  using (user_id = auth.uid());
grant select on public.factory_memberships to authenticated;
revoke all on public.factory_memberships from anon;

-- الملف الشخصي
alter table public.profiles enable row level security;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_upd on public.profiles;
create policy profiles_upd on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_ins on public.profiles;
create policy profiles_ins on public.profiles for insert to authenticated with check (id = auth.uid());
grant select, insert, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- الـviews: قراءة فقط للمستخدم المسجل (RLS الجداول تحتها بتشتغل بسبب security_invoker)
do $$
declare v text;
begin
  foreach v in array array[
    'v_ready_balances','v_invoice_balances','v_invoice_totals','v_sales_report',
    'v_customer_account_balances','v_customer_account_statement','v_cutting_trace','v_money_balances'
  ] loop
    execute format('grant select on public.%I to authenticated', v);
    execute format('revoke all on public.%I from anon', v);
  end loop;
end $$;

-- الدوال
do $$
declare f text;
begin
  foreach f in array array[
    'public.post_cut_to_ready(uuid,date,integer,text,numeric,text)',
    'public.post_sale_and_invoice_v2(text,date,jsonb,uuid,text,text)',
    'public.post_customer_collection_account(uuid,numeric,date,uuid,text,text)',
    'public.post_opening_balance(opening_balance_kind,date,uuid,uuid,uuid,numeric,numeric,numeric,text)',
    'public.update_opening_balance(uuid,opening_balance_kind,date,uuid,uuid,uuid,numeric,numeric,numeric,text)',
    'public.delete_opening_balance(uuid)',
    'public.create_first_factory(text)',
    'public.handle_new_user()',
    'public.export_schema_ddl()',
    'public.post_sale_return(text,uuid,date,jsonb,text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('revoke execute on function %s from anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  foreach f in array array[
    'private.current_factory_id()',
    'private.is_factory_member(uuid)',
    'private.is_factory_role(uuid,app_role[])',
    'private.set_factory_scope()',
    'private.sale_and_invoice_core(text,date,jsonb,uuid,text,text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- trigger على المستخدمين الجدد
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
