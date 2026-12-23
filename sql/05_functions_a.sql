-- masna3i-lite · 05a · الدوال العامة (1 من 2)
-- القاعدة لكل دالة: search_path محدد · revoke من public/anon · grant لـ authenticated

-- 1) قصة → جاهز للبيع
create or replace function public.post_cut_to_ready(
  p_model_id uuid,
  p_cutting_date date,
  p_actual_pieces integer,
  p_document_number text,
  p_unit_cost numeric default 0,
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
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if coalesce(btrim(p_document_number), '') = '' then raise exception 'رقم مستند القصة مطلوب'; end if;
  if p_actual_pieces is null or p_actual_pieces <= 0 then raise exception 'عدد القطع لازم يكون أكبر من صفر'; end if;
  if not exists (select 1 from public.models m where m.id = p_model_id and m.factory_id = v_factory) then
    raise exception 'الموديل غير موجود في هذا المصنع';
  end if;

  select c.id, c.model_id, c.actual_pieces into v_exist
  from public.cutting_operations c
  where c.factory_id = v_factory and c.document_number = btrim(p_document_number)
  limit 1;

  if v_exist.id is not null then
    if v_exist.model_id = p_model_id and v_exist.actual_pieces = p_actual_pieces then
      return v_exist.id;  -- نفس الطلب: لا تكرار
    end if;
    raise exception 'رقم مستند القصة % مستخدم بالفعل في قصة أخرى', btrim(p_document_number);
  end if;

  insert into public.cutting_operations (factory_id, document_number, model_id, cutting_date,
                                         actual_pieces, status, variable_cost_per_piece_snapshot, notes)
  values (v_factory, btrim(p_document_number), p_model_id, p_cutting_date,
          p_actual_pieces, 'posted', coalesce(p_unit_cost, 0), p_notes)
  returning id into v_id;

  insert into public.ready_lots (factory_id, cutting_operation_id, model_id, original_pieces,
                                 remaining_pieces, unit_cost_snapshot, document_number)
  values (v_factory, v_id, p_model_id, p_actual_pieces, p_actual_pieces,
          coalesce(p_unit_cost, 0), btrim(p_document_number));

  return v_id;
end $$;

-- 2) بيع + فاتورة
create or replace function public.post_sale_and_invoice_v2(
  p_invoice_number text,
  p_sale_date date,
  p_items jsonb,
  p_customer_id uuid default null,
  p_external_customer_name text default null,
  p_notes text default null
) returns jsonb
language sql
security definer
set search_path to 'public'
as $$
  select private.sale_and_invoice_core(p_invoice_number, p_sale_date, p_items,
                                       p_customer_id, p_notes, p_external_customer_name)
$$;

-- 3) تحصيل على حساب العميل + توزيع تلقائي على أقدم فاتورة
create or replace function public.post_customer_collection_account(
  p_customer_id uuid,
  p_amount numeric,
  p_collection_date date,
  p_account_id uuid,
  p_reference text default null,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid;
  v_due numeric(16,2);
  v_left numeric(16,2);
  v_take numeric(16,2);
  v_inv record;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ التحصيل لازم يكون أكبر من صفر'; end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id and c.factory_id = v_factory) then
    raise exception 'العميل غير موجود في هذا المصنع';
  end if;
  if not exists (select 1 from public.money_accounts a where a.id = p_account_id and a.factory_id = v_factory and a.active) then
    raise exception 'الحساب النقدي غير موجود أو غير نشط';
  end if;

  select coalesce(b.amount_due, 0) into v_due
  from public.v_customer_account_balances b where b.customer_id = p_customer_id;

  if v_due is null then v_due := 0; end if;
  if p_amount > v_due + 0.004 then
    raise exception 'مبلغ التحصيل (%) أكبر من رصيد العميل الحالي (%)', p_amount, v_due;
  end if;

  insert into public.collections (factory_id, customer_id, collection_date, account_id, amount, reference, notes)
  values (v_factory, p_customer_id, p_collection_date, p_account_id, p_amount, p_reference, p_notes)
  returning id into v_id;

  -- توزيع تلقائي على أقدم فاتورة غير مسددة
  v_left := p_amount;
  for v_inv in
    select b.invoice_id, b.outstanding_total
    from public.v_invoice_balances b
    where b.customer_id = p_customer_id and b.outstanding_total > 0
    order by b.invoice_date, b.invoice_number
  loop
    exit when v_left <= 0;
    v_take := least(v_inv.outstanding_total, v_left);
    if v_take > 0 then
      insert into public.collection_allocations (factory_id, collection_id, invoice_id, amount)
      values (v_factory, v_id, v_inv.invoice_id, v_take);
      v_left := v_left - v_take;
    end if;
  end loop;

  insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                      source_id, movement_date, reference, notes)
  values (v_factory, p_account_id, 'in', p_amount, 'collection', v_id, p_collection_date, p_reference, p_notes);

  return v_id;
end $$;

-- 4) الإعداد الافتتاحي
create or replace function public.post_opening_balance(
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
  v_id uuid;
  v_cut_id uuid;
  v_doc text;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;

  if p_kind in ('cash','bank') then
    if p_account_id is null then raise exception 'اختر الحساب النقدي أو البنكي'; end if;
    if p_amount is null then raise exception 'اكتب المبلغ'; end if;
    if not exists (select 1 from public.money_accounts a where a.id = p_account_id and a.factory_id = v_factory) then
      raise exception 'الحساب غير موجود في هذا المصنع';
    end if;
  elsif p_kind = 'customer_receivable' then
    if p_customer_id is null or p_amount is null then raise exception 'اختر العميل واكتب المبلغ'; end if;
    if not exists (select 1 from public.customers c where c.id = p_customer_id and c.factory_id = v_factory) then
      raise exception 'العميل غير موجود في هذا المصنع';
    end if;
  elsif p_kind = 'ready' then
    if p_model_id is null or p_quantity is null or p_unit_cost is null then
      raise exception 'اختر الموديل واكتب الكمية وتكلفة القطعة';
    end if;
    if p_quantity <= 0 then raise exception 'الكمية لازم تكون أكبر من صفر'; end if;
    if not exists (select 1 from public.models m where m.id = p_model_id and m.factory_id = v_factory) then
      raise exception 'الموديل غير موجود في هذا المصنع';
    end if;
  end if;

  insert into public.opening_balances (factory_id, kind, effective_date, account_id, customer_id,
                                       model_id, quantity, unit_cost, amount, notes)
  values (v_factory, p_kind, p_effective_date, p_account_id, p_customer_id,
          p_model_id, p_quantity, p_unit_cost, p_amount, p_notes)
  returning id into v_id;

  if p_kind in ('cash','bank') then
    insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                        source_id, movement_date, reference, notes)
    values (v_factory, p_account_id, 'in', p_amount, 'opening_balance', v_id, p_effective_date,
            'OPENING', p_notes);
  elsif p_kind = 'ready' then
    v_doc := 'OPN-' || v_id::text;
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

  return v_id;
end $$;
