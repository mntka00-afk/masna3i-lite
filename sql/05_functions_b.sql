-- masna3i-lite · 05b · الدوال العامة (2 من 2)

-- 5) تعديل إعداد افتتاحي (نفس المستند، مع إعادة بناء آثاره)
create or replace function public.update_opening_balance(
  p_opening_balance_id uuid,
  p_kind opening_balance_kind,
  p_effective_date date,
  p_account_id uuid default null,
  p_customer_id uuid default null,
  p_model_id uuid default null,
  p_quantity numeric default null,
  p_unit_cost numeric default null,
  p_amount numeric default null,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_doc text := 'OPN-' || p_opening_balance_id::text;
  v_lot record;
  v_cut_id uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if not exists (select 1 from public.opening_balances o where o.id = p_opening_balance_id and o.factory_id = v_factory) then
    raise exception 'الإعداد الافتتاحي غير موجود';
  end if;

  select r.original_pieces, r.remaining_pieces into v_lot
  from public.ready_lots r where r.factory_id = v_factory and r.document_number = v_doc limit 1;
  if v_lot.original_pieces is not null and v_lot.remaining_pieces <> v_lot.original_pieces then
    raise exception 'لا يمكن تعديل إعداد افتتاحي اتُّجر في جزء منه';
  end if;

  delete from public.money_movements
   where factory_id = v_factory and source_type = 'opening_balance' and source_id = p_opening_balance_id;
  delete from public.ready_lots where factory_id = v_factory and document_number = v_doc;
  delete from public.cutting_operations where factory_id = v_factory and document_number = v_doc;

  update public.opening_balances
     set kind = p_kind, effective_date = p_effective_date, account_id = p_account_id,
         customer_id = p_customer_id, model_id = p_model_id, quantity = p_quantity,
         unit_cost = p_unit_cost, amount = p_amount, notes = p_notes
   where id = p_opening_balance_id and factory_id = v_factory;

  if p_kind in ('cash','bank') then
    if p_account_id is null or p_amount is null then raise exception 'اختر الحساب واكتب المبلغ'; end if;
    insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                        source_id, movement_date, reference, notes)
    values (v_factory, p_account_id, 'in', p_amount, 'opening_balance', p_opening_balance_id,
            p_effective_date, 'OPENING', p_notes);
  elsif p_kind = 'ready' then
    if p_model_id is null or p_quantity is null or p_unit_cost is null then
      raise exception 'اختر الموديل واكتب الكمية وتكلفة القطعة';
    end if;
    insert into public.cutting_operations (factory_id, document_number, model_id, cutting_date,
                                           actual_pieces, status, variable_cost_per_piece_snapshot, notes)
    values (v_factory, v_doc, p_model_id, p_effective_date, p_quantity::int, 'posted',
            coalesce(p_unit_cost, 0), 'رصيد افتتاحي جاهز')
    returning id into v_cut_id;
    insert into public.ready_lots (factory_id, cutting_operation_id, model_id, original_pieces,
                                   remaining_pieces, unit_cost_snapshot, document_number)
    values (v_factory, v_cut_id, p_model_id, p_quantity::int, p_quantity::int,
            coalesce(p_unit_cost, 0), v_doc);
  end if;

  return p_opening_balance_id;
end $$;

-- 6) حذف إعداد افتتاحي
create or replace function public.delete_opening_balance(p_opening_balance_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_doc text := 'OPN-' || p_opening_balance_id::text;
  v_lot record;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if not exists (select 1 from public.opening_balances o where o.id = p_opening_balance_id and o.factory_id = v_factory) then
    raise exception 'الإعداد الافتتاحي غير موجود';
  end if;

  select r.original_pieces, r.remaining_pieces into v_lot
  from public.ready_lots r where r.factory_id = v_factory and r.document_number = v_doc limit 1;
  if v_lot.original_pieces is not null and v_lot.remaining_pieces <> v_lot.original_pieces then
    raise exception 'لا يمكن حذف إعداد افتتاحي اتُّجر في جزء منه';
  end if;

  delete from public.money_movements
   where factory_id = v_factory and source_type = 'opening_balance' and source_id = p_opening_balance_id;
  delete from public.ready_lots where factory_id = v_factory and document_number = v_doc;
  delete from public.cutting_operations where factory_id = v_factory and document_number = v_doc;
  delete from public.opening_balances where id = p_opening_balance_id and factory_id = v_factory;
end $$;

-- 7) إنشاء أول مصنع للمستخدم
create or replace function public.create_first_factory(p_name text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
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
  return v_factory;
end $$;

-- 8) trigger: ملف شخصي لكل مستخدم جديد
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

-- 9) تصدير بنية القاعدة كنص (للنسخ الاحتياطي)
create or replace function public.export_schema_ddl()
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  with tables as (
    select c.relname as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
  ),
  cols as (
    select table_name, column_name, data_type, is_nullable, column_default, ordinal_position
    from information_schema.columns where table_schema = 'public'
  ),
  table_ddl as (
    select 'create table ' || t.name || ' (' || string_agg(
             cols.column_name || ' ' || cols.data_type ||
             case when cols.is_nullable = 'NO' then ' not null' else '' end ||
             case when cols.column_default is not null then ' default ' || cols.column_default else '' end,
             ', ' order by cols.ordinal_position) || ');' as stmt
    from tables t join cols on cols.table_name = t.name
    group by t.name
  ),
  views_ddl as (
    select 'create or replace view ' || viewname || ' as ' || pg_get_viewdef(viewname::regclass, true) as stmt
    from pg_views where schemaname = 'public'
  ),
  funcs_ddl as (
    select pg_get_functiondef(p.oid) || ';' as stmt
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private')
  )
  select coalesce(string_agg(stmt, E'\n\n'), '') from (
    select stmt from table_ddl
    union all select stmt from views_ddl
    union all select stmt from funcs_ddl
  ) x
$$;

-- 10) مرتجع عميل (بضاعة، مش فلوس)
create or replace function public.post_sale_return(
  p_return_number text,
  p_sale_id uuid,
  p_return_date date,
  p_lines jsonb,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid;
  v_exist record;
  v_item jsonb;
  v_sale_line_id uuid;
  v_qty integer;
  v_sold integer;
  v_returned integer;
  v_price numeric(14,2);
  v_need integer;
  v_take integer;
  v_alloc record;
  v_lot record;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if coalesce(btrim(p_return_number), '') = '' then raise exception 'رقم مستند المرتجع مطلوب'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'لا توجد بنود في المرتجع';
  end if;
  if not exists (select 1 from public.sales s where s.id = p_sale_id and s.factory_id = v_factory) then
    raise exception 'الفاتورة الأصلية غير موجودة في هذا المصنع';
  end if;

  select r.id into v_exist
  from public.returns r
  where r.factory_id = v_factory and r.return_number = btrim(p_return_number)
  limit 1;
  if v_exist.id is not null then
    if exists (select 1 from public.returns r2 where r2.id = v_exist.id and r2.sale_id = p_sale_id) then
      return v_exist.id;  -- نفس الطلب: لا تكرار
    end if;
    raise exception 'رقم مستند المرتجع % مستخدم بالفعل', btrim(p_return_number);
  end if;

  insert into public.returns (factory_id, sale_id, return_number, return_date, notes)
  values (v_factory, p_sale_id, btrim(p_return_number), p_return_date, p_notes)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_lines)
  loop
    v_sale_line_id := (v_item->>'sale_line_id')::uuid;
    v_qty := (v_item->>'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'كمية المرتجع لازم تكون أكبر من صفر'; end if;

    select sl.quantity, sl.unit_price into v_sold, v_price
    from public.sale_lines sl
    where sl.id = v_sale_line_id and sl.factory_id = v_factory;
    if v_sold is null then raise exception 'بند البيع غير موجود في هذه الفاتورة'; end if;

    select coalesce(sum(rl.quantity), 0) into v_returned
    from public.return_lines rl where rl.sale_line_id = v_sale_line_id;

    if v_qty > v_sold - v_returned then
      raise exception 'الكمية المطلوب إرجاعها (%) أكبر من الصافي المباع (%)', v_qty, v_sold - v_returned;
    end if;

    v_need := v_qty;
    for v_alloc in
      select a.ready_lot_id, a.quantity
      from public.sale_ready_allocations a
      where a.sale_line_id = v_sale_line_id
      order by a.created_at desc, a.id desc
    loop
      exit when v_need <= 0;
      v_take := least(v_alloc.quantity, v_need);

      select r.original_pieces, r.remaining_pieces into v_lot
      from public.ready_lots r where r.id = v_alloc.ready_lot_id;
      if v_lot.original_pieces is null then raise exception 'الدفعة الأصلية غير موجودة'; end if;
      if v_lot.remaining_pieces + v_take > v_lot.original_pieces then
        raise exception 'مش ممكن نرجّع % قطعة للدفعة: المتبقي فيها % من أصل %',
          v_take, v_lot.remaining_pieces, v_lot.original_pieces;
      end if;

      update public.ready_lots set remaining_pieces = remaining_pieces + v_take where id = v_alloc.ready_lot_id;

      insert into public.return_lines (factory_id, return_id, sale_line_id, ready_lot_id,
                                       quantity, financial_credit_amount, notes)
      values (v_factory, v_id, v_sale_line_id, v_alloc.ready_lot_id, v_take,
              (v_take * v_price)::numeric(16,2), v_item->>'notes');

      v_need := v_need - v_take;
    end loop;

    if v_need > 0 then
      raise exception 'تعذر إرجاع % قطعة: مش موجودة في دفعات البيع', v_need;
    end if;
  end loop;

  return v_id;
end $$;
