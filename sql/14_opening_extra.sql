-- 14 — أرصدة البداية: رصيد مورد + شيكات لسه بتتحصل
alter table public.opening_balances
  add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;

create or replace function public.post_opening_balance_v2(
  p_kind opening_balance_kind,
  p_effective_date date,
  p_account_id uuid default null,
  p_customer_id uuid default null,
  p_model_id uuid default null,
  p_quantity numeric default null,
  p_unit_cost numeric default null,
  p_amount numeric default null,
  p_notes text default null,
  p_supplier_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid;
  v_acc uuid;
  v_doc text;
  v_count int;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;

  if p_kind in ('cash','bank','customer_receivable','ready') then
    return public.post_opening_balance(p_kind, p_effective_date, p_account_id, p_customer_id,
                                       p_model_id, p_quantity, p_unit_cost, p_amount, p_notes);
  end if;

  if p_kind = 'supplier_payable' then
    if p_supplier_id is null or p_amount is null then raise exception 'اختر المورد واكتب المبلغ'; end if;
    if p_amount <= 0 then raise exception 'المبلغ لازم يكون أكبر من صفر'; end if;
    if not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.factory_id = v_factory) then
      raise exception 'المورد غير موجود في هذا المصنع';
    end if;

    insert into public.opening_balances (factory_id, kind, effective_date, supplier_id, amount, notes)
    values (v_factory, p_kind, p_effective_date, p_supplier_id, p_amount, p_notes)
    returning id into v_id;

    select count(*) + 1 into v_count from public.supplier_movements where factory_id = v_factory;
    v_doc := 'SOPN-' || lpad(v_count::text, 4, '0');

    insert into public.supplier_movements (factory_id, supplier_id, movement_date, kind, amount,
                                           description, document_number)
    values (v_factory, p_supplier_id, p_effective_date, 'charge', p_amount,
            coalesce(nullif(btrim(coalesce(p_notes,'')),''), 'رصيد افتتاحي'), v_doc);
    return v_id;
  end if;

  if p_kind = 'cheques_under_collection' then
    if p_amount is null or p_amount <= 0 then raise exception 'اكتب مبلغ الشيكات'; end if;
    v_acc := private.ensure_cheque_account();
    insert into public.opening_balances (factory_id, kind, effective_date, account_id, amount, notes)
    values (v_factory, p_kind, p_effective_date, v_acc, p_amount, p_notes)
    returning id into v_id;

    insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                        source_id, movement_date, reference, notes)
    values (v_factory, v_acc, 'in', p_amount, 'opening_balance', v_id, p_effective_date,
            'OPENING', coalesce(nullif(btrim(coalesce(p_notes,'')),''), 'شيكات تحت التحصيل — رصيد افتتاحي'));
    return v_id;
  end if;

  raise exception 'نوع رصيد البداية غير معروف: %', p_kind;
end $function$;

grant execute on function public.post_opening_balance_v2(opening_balance_kind, date, uuid, uuid, uuid, numeric, numeric, numeric, text, uuid) to authenticated;

-- عمود المورد في عرض أرصدة البداية
create or replace view public.v_opening_balances
with (security_invoker = true) as
select o.id, o.factory_id, o.kind, o.effective_date, o.account_id, o.customer_id, o.model_id,
       o.quantity, o.unit_cost, o.amount, o.notes, o.created_at, o.supplier_id,
       s.name as supplier_name, c.name as customer_name, m.code as model_code, m.name as model_name
from public.opening_balances o
left join public.suppliers s on s.id = o.supplier_id
left join public.customers c on c.id = o.customer_id
left join public.models m on m.id = o.model_id;
