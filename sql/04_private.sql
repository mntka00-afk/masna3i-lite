-- masna3i-lite · 04 · الدوال الخاصة (5) في schema private
create schema if not exists private;
grant usage on schema private to authenticated;

-- 1) مصنع المستخدم الحالي
create or replace function private.current_factory_id()
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select m.factory_id
  from public.factory_memberships m
  where m.user_id = auth.uid() and m.active
  order by m.created_at
  limit 1
$$;

-- 2) عضوية
create or replace function private.is_factory_member(f uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.factory_memberships m
    where m.user_id = auth.uid() and m.factory_id = f and m.active
  )
$$;

-- 3) دور
create or replace function private.is_factory_role(f uuid, r app_role[])
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.factory_memberships m
    where m.user_id = auth.uid() and m.factory_id = f and m.active and m.role = any(r)
  )
$$;

-- 4) trigger: يضبط factory_id ويحمي من الكتابة في مصنع غير مصنع المستخدم
create or replace function private.set_factory_scope()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_factory uuid;
begin
  v_factory := private.current_factory_id();
  if v_factory is null then
    raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode = '42501';
  end if;
  if new.factory_id is null then
    new.factory_id := v_factory;
  end if;
  if new.factory_id <> v_factory then
    raise exception 'غير مسموح بالكتابة في مصنع آخر' using errcode = '42501';
  end if;
  return new;
end $$;

-- 5) نواة البيع + الفاتورة (تُستخدم من post_sale_and_invoice_v2)
create or replace function private.sale_and_invoice_core(
  p_invoice_number text,
  p_sale_date date,
  p_items jsonb,
  p_customer_id uuid,
  p_notes text,
  p_external_customer_name text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_sale_id uuid;
  v_invoice_id uuid;
  v_total numeric(16,2) := 0;
  v_requested_total numeric(16,2) := 0;
  v_item jsonb;
  v_model_id uuid;
  v_qty integer;
  v_price numeric(14,2);
  v_available integer;
  v_need integer;
  v_take integer;
  v_lot record;
  v_exist record;
  v_line_id uuid;
begin
  if v_factory is null then
    raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode = '42501';
  end if;
  if p_invoice_number is null or btrim(p_invoice_number) = '' then
    raise exception 'رقم الفاتورة مطلوب';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'لا توجد بنود في الفاتورة';
  end if;
  if p_customer_id is null and coalesce(btrim(p_external_customer_name), '') = '' then
    raise exception 'الفاتورة تحتاج عميلًا مسجلًا أو اسم عميل خارجي';
  end if;
  if p_customer_id is not null
     and not exists (select 1 from public.customers c where c.id = p_customer_id and c.factory_id = v_factory) then
    raise exception 'العميل غير موجود في هذا المصنع';
  end if;

  select coalesce(sum((x->>'quantity')::int * (x->>'unit_price')::numeric), 0)
    into v_requested_total
  from jsonb_array_elements(p_items) x;

  -- إعادة المحاولة بنفس الرقم والبيانات = نفس المستند (بدون تكرار)
  select i.id as invoice_id, i.sale_id, s.customer_id, s.external_customer_name,
         coalesce((select sum(il.line_total) from public.invoice_lines il where il.invoice_id = i.id), 0) as total
    into v_exist
  from public.invoices i
  join public.sales s on s.id = i.sale_id
  where i.factory_id = v_factory and i.invoice_number = btrim(p_invoice_number)
  limit 1;

  if v_exist.invoice_id is not null then
    if v_exist.customer_id is not distinct from p_customer_id
       and v_exist.external_customer_name is not distinct from nullif(btrim(coalesce(p_external_customer_name,'')), '')
       and v_exist.total = v_requested_total then
      return jsonb_build_object('invoice_id', v_exist.invoice_id, 'sale_id', v_exist.sale_id,
                                'invoice_number', btrim(p_invoice_number), 'total', v_exist.total, 'reused', true);
    end if;
    raise exception 'رقم الفاتورة % مستخدم بالفعل في مستند آخر', btrim(p_invoice_number);
  end if;

  insert into public.sales (factory_id, customer_id, external_customer_name, sale_date, sale_kind, notes)
  values (v_factory, p_customer_id, nullif(btrim(coalesce(p_external_customer_name,'')), ''), p_sale_date, 'normal_sale', p_notes)
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_model_id := (v_item->>'model_id')::uuid;
    v_qty := (v_item->>'quantity')::int;
    v_price := (v_item->>'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'الكمية في كل بند لازم تكون أكبر من صفر';
    end if;
    if v_price is null or v_price < 0 then
      raise exception 'سعر البيع لا يكون سالبًا';
    end if;
    if not exists (select 1 from public.models m where m.id = v_model_id and m.factory_id = v_factory) then
      raise exception 'الموديل غير موجود في هذا المصنع';
    end if;

    select coalesce(sum(r.remaining_pieces), 0) into v_available
    from public.ready_lots r
    where r.factory_id = v_factory and r.model_id = v_model_id and r.remaining_pieces > 0;

    if v_available < v_qty then
      raise exception 'الكمية المطلوبة (%) أكبر من المتاح في READY (%)', v_qty, v_available;
    end if;

    insert into public.sale_lines (factory_id, sale_id, model_id, quantity, unit_price)
    values (v_factory, v_sale_id, v_model_id, v_qty, v_price)
    returning id into v_line_id;

    v_need := v_qty;
    for v_lot in
      select r.id, r.remaining_pieces, r.unit_cost_snapshot
      from public.ready_lots r
      where r.factory_id = v_factory and r.model_id = v_model_id and r.remaining_pieces > 0
      order by r.created_at, r.id
      for update
    loop
      exit when v_need <= 0;
      v_take := least(v_lot.remaining_pieces, v_need);
      insert into public.sale_ready_allocations (factory_id, sale_line_id, ready_lot_id, quantity, unit_cost_snapshot)
      values (v_factory, v_line_id, v_lot.id, v_take, v_lot.unit_cost_snapshot);
      update public.ready_lots set remaining_pieces = remaining_pieces - v_take where id = v_lot.id;
      v_need := v_need - v_take;
    end loop;

    v_total := v_total + (v_qty * v_price);
  end loop;

  insert into public.invoices (factory_id, sale_id, invoice_number, invoice_date, agreed_total)
  values (v_factory, v_sale_id, btrim(p_invoice_number), p_sale_date, null)
  returning id into v_invoice_id;

  insert into public.invoice_lines (factory_id, invoice_id, model_id, quantity, unit_price)
  select v_factory, v_invoice_id, sl.model_id, sl.quantity, sl.unit_price
  from public.sale_lines sl where sl.sale_id = v_sale_id;

  return jsonb_build_object('invoice_id', v_invoice_id, 'sale_id', v_sale_id,
                            'invoice_number', btrim(p_invoice_number), 'total', v_total, 'reused', false);
end $$;
