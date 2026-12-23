-- 10 — الدفع في فاتورة البيع (نقدي/آجل · كاش/شيك) + شيكات تحت التحصيل
-- ملاحظة: قيم الـenum بتتضاف في سكربت منفصل (sql/10a_enums.sql) لأنها ماينفعش تتستخدم في نفس المعاملة.

-- ١) أعمدة الدفع
alter table public.sales
  add column if not exists payment_terms text not null default 'credit'
    check (payment_terms in ('cash','credit'));
alter table public.sales
  add column if not exists payment_method text
    check (payment_method in ('cash','cheque'));

alter table public.collections
  add column if not exists payment_method text
    check (payment_method in ('cash','cheque'));
alter table public.collections
  add column if not exists sale_id uuid references public.sales(id) on delete set null;

create index if not exists collections_sale_id_idx on public.collections (sale_id);

-- ٢) حساب «شيكات تحت التحصيل» لكل مصنع (يتعمل عند أول شيك)
create or replace function private.ensure_cheque_account()
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  select id into v_id from public.money_accounts
   where factory_id = v_factory and kind = 'cheque_under_collection' and active
   order by created_at limit 1;
  if v_id is null then
    insert into public.money_accounts (factory_id, name, kind, active)
    values (v_factory, 'شيكات تحت التحصيل', 'cheque_under_collection', true)
    returning id into v_id;
  end if;
  return v_id;
end $function$;

-- ٣) بيع + دفع في خطوة واحدة
create or replace function public.post_sale_with_payment(
  p_invoice_number text,
  p_sale_date date,
  p_items jsonb,
  p_customer_id uuid default null,
  p_external_customer_name text default null,
  p_notes text default null,
  p_payment_terms text default 'credit',
  p_payment_method text default null,
  p_paid_amount numeric default 0
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_res jsonb;
  v_invoice_id uuid;
  v_sale_id uuid;
  v_total numeric(16,2);
  v_paid numeric(16,2);
  v_acc uuid;
  v_coll uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if p_payment_terms not in ('cash','credit') then
    raise exception 'نوع الدفع لازم يكون نقدي أو آجل';
  end if;

  v_res := private.sale_and_invoice_core(p_invoice_number, p_sale_date, p_items,
                                         p_customer_id, p_notes, p_external_customer_name);
  v_invoice_id := (v_res->>'invoice_id')::uuid;
  v_sale_id := (v_res->>'sale_id')::uuid;
  v_total := (v_res->>'total')::numeric;

  update public.sales
     set payment_terms = p_payment_terms,
         payment_method = case when p_payment_terms = 'cash' then p_payment_method else null end
   where id = v_sale_id;

  if p_payment_terms = 'cash' then
    if p_payment_method is null or p_payment_method not in ('cash','cheque') then
      raise exception 'الفاتورة النقدية تحتاج طريقة دفع: كاش أو شيك';
    end if;
    v_paid := coalesce(p_paid_amount, 0);
    if v_paid <= 0 then raise exception 'المبلغ المدفوع لازم يكون أكبر من صفر'; end if;
    if v_paid > v_total + 0.004 then
      raise exception 'المبلغ المدفوع (%) أكبر من إجمالي الفاتورة (%)', v_paid, v_total;
    end if;
    if p_customer_id is null then
      raise exception 'التحصيل التلقائي يحتاج عميلًا مسجلًا';
    end if;

    if p_payment_method = 'cash' then
      select id into v_acc from public.money_accounts
       where factory_id = v_factory and kind = 'cash' and active order by created_at limit 1;
      if v_acc is null then raise exception 'مفيش حساب خزنة نشط'; end if;
    else
      v_acc := private.ensure_cheque_account();
    end if;

    -- لو نفس الفاتورة اتعملت قبل كده بنفس الرقم: منعملش تحصيل مكرر
    select id into v_coll from public.collections
     where factory_id = v_factory and sale_id = v_sale_id and reversal_of_id is null limit 1;

    if v_coll is null then
      insert into public.collections (factory_id, customer_id, collection_date, account_id,
                                      amount, reference, notes, payment_method, sale_id)
      values (v_factory, p_customer_id, p_sale_date, v_acc,
              v_paid, 'دفعة فاتورة ' || btrim(p_invoice_number),
              case when p_payment_method = 'cheque' then 'شيك تحت التحصيل' else 'دفعة نقدية مع الفاتورة' end,
              p_payment_method, v_sale_id)
      returning id into v_coll;

      insert into public.collection_allocations (factory_id, collection_id, invoice_id, amount)
      values (v_factory, v_coll, v_invoice_id, v_paid);

      insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                          source_id, movement_date, reference, notes)
      values (v_factory, v_acc, 'in', v_paid, 'collection', v_coll, p_sale_date,
              'دفعة فاتورة ' || btrim(p_invoice_number),
              case when p_payment_method = 'cheque' then 'شيك تحت التحصيل' else 'دفعة نقدية' end);
    end if;
  end if;

  return v_res || jsonb_build_object('payment_terms', p_payment_terms,
                                     'payment_method', p_payment_method,
                                     'paid_amount', coalesce(v_paid, 0),
                                     'collection_id', v_coll);
end $function$;

grant execute on function public.post_sale_with_payment(text, date, jsonb, uuid, text, text, text, text, numeric) to authenticated;

-- ٤) تحصيل الشيك: من «شيكات تحت التحصيل» للخزنة
create or replace function public.post_cheque_clearance(
  p_collection_id uuid,
  p_clearance_date date default current_date
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_coll record;
  v_cash uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  select * into v_coll from public.collections
   where id = p_collection_id and factory_id = v_factory and reversal_of_id is null;
  if v_coll.id is null then raise exception 'التحصيل غير موجود'; end if;
  if coalesce(v_coll.payment_method, 'cash') <> 'cheque' then
    raise exception 'التحصيل ده مش شيك';
  end if;
  if exists (select 1 from public.money_movements m
              where m.factory_id = v_factory and m.source_type = 'cheque_clearance'
                and m.source_id = p_collection_id) then
    raise exception 'الشيك ده اتحصّل قبل كده';
  end if;

  select id into v_cash from public.money_accounts
   where factory_id = v_factory and kind = 'cash' and active order by created_at limit 1;
  if v_cash is null then raise exception 'مفيش حساب خزنة نشط'; end if;

  insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                      source_id, movement_date, reference, notes)
  values (v_factory, v_coll.account_id, 'out', v_coll.amount, 'cheque_clearance',
          p_collection_id, p_clearance_date, v_coll.reference, 'تحصيل شيك — خروج من شيكات تحت التحصيل');
  insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                      source_id, movement_date, reference, notes)
  values (v_factory, v_cash, 'in', v_coll.amount, 'cheque_clearance',
          p_collection_id, p_clearance_date, v_coll.reference, 'تحصيل شيك — دخول الخزنة');

  return jsonb_build_object('collection_id', p_collection_id, 'amount', v_coll.amount,
                            'cash_account_id', v_cash, 'cleared_on', p_clearance_date);
end $function$;

grant execute on function public.post_cheque_clearance(uuid, date) to authenticated;

-- ٥) أرصدة الخزنة (نقدية / شيكات تحت التحصيل)
create or replace view public.v_money_balances
with (security_invoker = true) as
select a.factory_id,
       a.id as account_id,
       a.name,
       a.kind,
       a.active,
       coalesce(sum(case when m.direction = 'in' then m.amount else -m.amount end), 0)::numeric(16,2) as balance
from public.money_accounts a
left join public.money_movements m on m.account_id = a.id
group by a.factory_id, a.id, a.name, a.kind, a.active;
