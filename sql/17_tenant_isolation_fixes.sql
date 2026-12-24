-- 17 — إصلاحات عزل المستأجرين بعد اختبار العزل
-- (١) أي مصنع جديد لازم يبدأ بخزنة، وإلا البيع النقدي والتحصيل بيفشلوا
create or replace function public.create_first_factory(p_name text)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_user uuid := auth.uid();
  v_factory uuid;
begin
  if v_user is null then raise exception 'لازم تسجل الدخول الأول' using errcode='42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'اكتب اسم المصنع'; end if;

  select m.factory_id into v_factory
  from public.factory_memberships m
  where m.user_id = v_user and m.active
  limit 1;
  if v_factory is not null then return v_factory; end if;

  insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
  insert into public.factories (name) values (btrim(p_name)) returning id into v_factory;
  insert into public.factory_memberships (factory_id, user_id, role, active)
  values (v_factory, v_user, 'owner', true);

  /* خزنة افتراضية: من غيرها أي بيع نقدي أو تحصيل بيفشل */
  insert into public.money_accounts (factory_id, name, kind, active)
  values (v_factory, 'خزنة', 'cash', true);

  return v_factory;
end $function$;

-- (٢) تصدير تعريف المخطط مش محتاج يكون متاح لأي مستخدم مسجل
revoke execute on function public.export_schema_ddl() from authenticated;
revoke execute on function public.export_schema_ddl() from anon;
