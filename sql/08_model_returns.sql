-- masna3i-lite · 08 · المرتجع على الموديل (مستقل عن الفاتورة) + حالة القطعة + نشاط الموديلات
-- آمن التكرار: بيتطبق على قاعدة مطبّقة وعلى قاعدة فاضية بنفس النتيجة.

-- 1) المرتجع مابقاش لازم يكون على فاتورة
alter table returns alter column sale_id drop not null;
alter table returns add column if not exists customer_id uuid references customers(id);
alter table returns add column if not exists model_id uuid references models(id);
alter table returns add column if not exists quantity integer;
alter table returns add column if not exists unit_price numeric(14,2);
alter table returns add column if not exists credit_amount numeric(16,2);
alter table returns add column if not exists condition text not null default 'resellable';
alter table returns drop constraint if exists returns_condition_check;
alter table returns add constraint returns_condition_check check (condition in ('resellable','damaged'));
alter table returns drop constraint if exists returns_quantity_check;
alter table returns add constraint returns_quantity_check check (quantity is null or quantity > 0);

-- 2) بنود المرتجع بقت اختيارية الربط
alter table return_lines alter column sale_line_id drop not null;
alter table return_lines alter column ready_lot_id drop not null;

-- 3) دفعة مخزون ناتجة عن مرتجع مالهاش قصة
alter table ready_lots alter column cutting_operation_id drop not null;

create index if not exists idx_returns_customer on returns (factory_id, customer_id, return_date);
create index if not exists idx_returns_model on returns (factory_id, model_id, return_date);
create unique index if not exists uq_ready_lots_return_doc on ready_lots (factory_id, document_number)
  where document_number is not null;

-- 4) نشاط الموديلات (الترتيب في شاشة المرتجع)
create or replace view v_model_activity with (security_invoker = true) as
select m.factory_id, m.id as model_id, m.code, m.name, m.active, m.selling_price,
       c.last_cut_date,
       s.last_sale_date,
       s.pieces_sold,
       r.last_return_date,
       coalesce(r.returns_count, 0) as returns_count,
       greatest(
         coalesce(c.last_cut_date, '-infinity'::date),
         coalesce(s.last_sale_date, '-infinity'::date),
         coalesce(r.last_return_date, '-infinity'::date)
       ) as last_activity_date
from models m
left join (
  select model_id, max(cutting_date) as last_cut_date
  from cutting_operations where status = 'posted' group by 1
) c on c.model_id = m.id
left join (
  select sl.model_id, max(s.sale_date) as last_sale_date, sum(sl.quantity)::int as pieces_sold
  from sale_lines sl join sales s on s.id = sl.sale_id group by 1
) s on s.model_id = m.id
left join (
  select model_id, max(return_date) as last_return_date, count(*)::int as returns_count
  from returns where model_id is not null group by 1
) r on r.model_id = m.id;

-- 4b) آخر سعر بيع لكل عميل على كل موديل (السعر الافتراضي في المرتجع)
create or replace view v_customer_model_last_price with (security_invoker = true) as
select s.customer_id, sl.model_id,
       (array_agg(sl.unit_price order by s.sale_date desc, sl.created_at desc))[1]::numeric(14,2) as last_price,
       max(s.sale_date) as last_sale_date
from sale_lines sl
join sales s on s.id = sl.sale_id
where s.customer_id is not null
group by 1,2;

-- 5) الدالة الجديدة: مرتجع على الموديل
create or replace function public.post_model_return(
  p_return_number text,
  p_customer_id uuid,
  p_model_id uuid,
  p_quantity integer,
  p_unit_price numeric,
  p_return_date date,
  p_condition text default 'resellable',
  p_reason text default null,
  p_sale_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid;
  v_exist record;
  v_lot record;
  v_lot_id uuid;
  v_cost numeric(14,4);
  v_credit numeric(16,2);
  v_sale_line uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if coalesce(btrim(p_return_number), '') = '' then raise exception 'رقم مستند المرتجع مطلوب'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'عدد القطع لازم يكون أكبر من صفر'; end if;
  if p_unit_price is null or p_unit_price < 0 then raise exception 'سعر القطعة لازم يكون صفر أو أكبر'; end if;
  if p_condition not in ('resellable','damaged') then raise exception 'حالة القطعة لازم تكون صالح أو تالف'; end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id and c.factory_id = v_factory) then
    raise exception 'العميل غير موجود في هذا المصنع';
  end if;
  if not exists (select 1 from public.models m where m.id = p_model_id and m.factory_id = v_factory) then
    raise exception 'الموديل غير موجود في هذا المصنع';
  end if;
  if p_sale_id is not null and not exists (select 1 from public.sales s where s.id = p_sale_id and s.factory_id = v_factory) then
    raise exception 'الفاتورة المرتبطة غير موجودة في هذا المصنع';
  end if;

  select r.id into v_exist
  from public.returns r
  where r.factory_id = v_factory and r.return_number = btrim(p_return_number)
  limit 1;
  if v_exist.id is not null then
    if exists (select 1 from public.returns r2
               where r2.id = v_exist.id and r2.customer_id = p_customer_id
                 and r2.model_id = p_model_id and r2.quantity = p_quantity) then
      return v_exist.id;  -- نفس الطلب: لا تكرار
    end if;
    raise exception 'رقم مستند المرتجع % مستخدم بالفعل', btrim(p_return_number);
  end if;

  v_credit := (p_quantity * p_unit_price)::numeric(16,2);

  insert into public.returns (factory_id, sale_id, customer_id, model_id, return_number, return_date,
                              quantity, unit_price, credit_amount, condition, reason, notes)
  values (v_factory, p_sale_id, p_customer_id, p_model_id, btrim(p_return_number), p_return_date,
          p_quantity, p_unit_price, v_credit, p_condition, p_reason, p_reason)
  returning id into v_id;

  -- القطعة التالفة مابترجعش للمخزون
  if p_condition = 'resellable' then
    select r.id, r.remaining_pieces, r.original_pieces into v_lot
    from public.ready_lots r
    where r.factory_id = v_factory and r.model_id = p_model_id
      and r.remaining_pieces + p_quantity <= r.original_pieces
    order by r.created_at desc, r.id desc
    limit 1;

    if v_lot.id is not null then
      update public.ready_lots set remaining_pieces = remaining_pieces + p_quantity where id = v_lot.id;
      v_lot_id := v_lot.id;
    else
      select r.unit_cost_snapshot into v_cost
      from public.ready_lots r
      where r.factory_id = v_factory and r.model_id = p_model_id
      order by r.created_at desc, r.id desc limit 1;
      insert into public.ready_lots (factory_id, cutting_operation_id, model_id, original_pieces,
                                     remaining_pieces, unit_cost_snapshot, document_number)
      values (v_factory, null, p_model_id, p_quantity, p_quantity, coalesce(v_cost, 0),
              'RET-' || btrim(p_return_number))
      returning id into v_lot_id;
    end if;
  end if;

  -- بند واحد لكل مرتجع: الفاتورة المطبوعة بتقراه
  if p_sale_id is not null then
    select sl.id into v_sale_line
    from public.sale_lines sl
    where sl.sale_id = p_sale_id and sl.model_id = p_model_id
    order by sl.created_at desc limit 1;
  end if;

  insert into public.return_lines (factory_id, return_id, sale_line_id, ready_lot_id, quantity,
                                   financial_credit_amount, notes)
  values (v_factory, v_id, v_sale_line, v_lot_id, p_quantity, v_credit, p_reason);

  return v_id;
end $$;

-- 6) post_sale_return القديمة: بتكتب نفس الأعمدة الجديدة (الفاتورة اختيارية برضه)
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
  v_model uuid;
  v_customer uuid;
  v_total_qty integer := 0;
  v_total_credit numeric(16,2) := 0;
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

  select s.customer_id, s.id into v_customer, v_sale_line_id
  from public.sales s where s.id = p_sale_id and s.factory_id = v_factory;
  if v_sale_line_id is null then raise exception 'الفاتورة الأصلية غير موجودة في هذا المصنع'; end if;

  select r.id into v_exist
  from public.returns r
  where r.factory_id = v_factory and r.return_number = btrim(p_return_number) limit 1;
  if v_exist.id is not null then
    if exists (select 1 from public.returns r2 where r2.id = v_exist.id and r2.sale_id = p_sale_id) then
      return v_exist.id;
    end if;
    raise exception 'رقم مستند المرتجع % مستخدم بالفعل', btrim(p_return_number);
  end if;

  insert into public.returns (factory_id, sale_id, customer_id, return_number, return_date, condition, notes)
  values (v_factory, p_sale_id, v_customer, btrim(p_return_number), p_return_date, 'resellable', p_notes)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_lines)
  loop
    v_sale_line_id := (v_item->>'sale_line_id')::uuid;
    v_qty := (v_item->>'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'كمية المرتجع لازم تكون أكبر من صفر'; end if;

    select sl.quantity, sl.unit_price, sl.model_id into v_sold, v_price, v_model
    from public.sale_lines sl where sl.id = v_sale_line_id and sl.factory_id = v_factory;
    if v_sold is null then raise exception 'بند البيع غير موجود في هذه الفاتورة'; end if;

    select coalesce(sum(rl.quantity), 0) into v_returned
    from public.return_lines rl where rl.sale_line_id = v_sale_line_id;
    if v_qty > v_sold - v_returned then
      raise exception 'الكمية المطلوب إرجاعها (%) أكبر من الصافي المباع (%)', v_qty, v_sold - v_returned;
    end if;

    v_need := v_qty;
    for v_alloc in
      select a.ready_lot_id, a.quantity from public.sale_ready_allocations a
      where a.sale_line_id = v_sale_line_id order by a.created_at desc, a.id desc
    loop
      exit when v_need <= 0;
      v_take := least(v_alloc.quantity, v_need);
      select r.original_pieces, r.remaining_pieces into v_lot from public.ready_lots r where r.id = v_alloc.ready_lot_id;
      if v_lot.original_pieces is null then raise exception 'الدفعة الأصلية غير موجودة'; end if;
      if v_lot.remaining_pieces + v_take > v_lot.original_pieces then
        raise exception 'مش ممكن نرجّع % قطعة للدفعة: المتبقي فيها % من أصل %', v_take, v_lot.remaining_pieces, v_lot.original_pieces;
      end if;
      update public.ready_lots set remaining_pieces = remaining_pieces + v_take where id = v_alloc.ready_lot_id;
      insert into public.return_lines (factory_id, return_id, sale_line_id, ready_lot_id, quantity,
                                       financial_credit_amount, notes)
      values (v_factory, v_id, v_sale_line_id, v_alloc.ready_lot_id, v_take,
              (v_take * v_price)::numeric(16,2), v_item->>'notes');
      v_need := v_need - v_take;
    end loop;
    if v_need > 0 then raise exception 'تعذر إرجاع % قطعة: مش موجودة في دفعات البيع', v_need; end if;

    v_total_qty := v_total_qty + v_qty;
    v_total_credit := v_total_credit + (v_qty * v_price)::numeric(16,2);
  end loop;

  update public.returns
     set quantity = v_total_qty, credit_amount = v_total_credit, model_id = v_model,
         unit_price = case when v_total_qty > 0 then (v_total_credit / v_total_qty)::numeric(14,2) else 0 end
   where id = v_id;

  return v_id;
end $$;

-- 7) الـviews اللي بتقرا المرتجع: بقت من returns مباشرة
create or replace view v_customer_account_balances with (security_invoker = true) as
with opening as (
  select customer_id, sum(amount)::numeric(16,2) as opening_receivable
  from opening_balances where kind = 'customer_receivable' group by 1),
billed as (
  select customer_id, sum(sales_amount)::numeric(16,2) as billed_sales
  from v_sales_report where customer_id is not null group by 1),
paid as (
  select customer_id, sum(amount)::numeric(16,2) as collected
  from collections where customer_id is not null group by 1),
credits as (
  select customer_id, sum(coalesce(credit_amount, 0))::numeric(16,2) as return_credits
  from returns where customer_id is not null group by 1)
select c.id as customer_id, c.code, c.name, c.factory_id,
       coalesce(o.opening_receivable, 0) as opening_receivable,
       coalesce(b.billed_sales, 0) as billed_sales,
       coalesce(p.collected, 0) as collected,
       coalesce(cr.return_credits, 0) as return_credits,
       (coalesce(o.opening_receivable, 0) + coalesce(b.billed_sales, 0)
        - coalesce(p.collected, 0) - coalesce(cr.return_credits, 0))::numeric(16,2) as amount_due,
       greatest(-(coalesce(o.opening_receivable, 0) + coalesce(b.billed_sales, 0)
        - coalesce(p.collected, 0) - coalesce(cr.return_credits, 0)), 0)::numeric(16,2) as customer_credit
from customers c
left join opening o on o.customer_id = c.id
left join billed b on b.customer_id = c.id
left join paid p on p.customer_id = c.id
left join credits cr on cr.customer_id = c.id;

create or replace view v_customer_account_statement with (security_invoker = true) as
with events as (
  select ob.customer_id, ob.effective_date as event_date, 10 as event_rank, ob.created_at as source_created_at,
         ob.id as source_id, 'opening_balance' as event_type, 'رصيد افتتاحي' as event_label,
         'OPENING' as reference, ob.notes,
         ob.amount::numeric(16,2) as debit_amount, 0::numeric(16,2) as credit_amount
  from opening_balances ob
  where ob.kind = 'customer_receivable' and ob.customer_id is not null

  union all

  select s.customer_id, i.invoice_date, 20, i.created_at, i.id,
         'sale', 'بيع', i.invoice_number, s.notes,
         coalesce(sum(coalesce(il.agreed_line_total, il.line_total)), 0)::numeric(16,2),
         0::numeric(16,2)
  from invoices i
  join sales s on s.id = i.sale_id
  left join invoice_lines il on il.invoice_id = i.id
  where s.customer_id is not null
  group by s.customer_id, i.invoice_date, i.created_at, i.id, i.invoice_number, s.notes

  union all

  select c.customer_id, c.collection_date, 30, c.created_at, c.id,
         'collection', 'تحصيل', coalesce(nullif(btrim(c.reference), ''), 'تحصيل'), c.notes,
         0::numeric(16,2), c.amount::numeric(16,2)
  from collections c
  where c.customer_id is not null and c.reversal_of_id is null

  union all

  select r.customer_id, r.return_date, 40, r.created_at, r.id,
         'return', 'مرتجع عميل', r.return_number, coalesce(r.reason, r.notes),
         0::numeric(16,2), coalesce(r.credit_amount, 0)::numeric(16,2)
  from returns r
  where r.customer_id is not null
)
select customer_id, event_date, event_rank, source_created_at, source_id, event_type, event_label,
       reference, notes, debit_amount, credit_amount,
       sum(debit_amount - credit_amount) over (
         partition by customer_id
         order by event_date, event_rank, source_created_at, source_id
         rows between unbounded preceding and current row
       )::numeric(16,2) as running_balance
from events;

create or replace view v_invoice_balances with (security_invoker = true) as
select i.id as invoice_id, i.invoice_number, i.invoice_date, i.factory_id,
       i.sale_id, s.customer_id, s.sale_kind,
       coalesce(g.gross, 0)::numeric(16,2) as invoice_total,
       coalesce(p.paid, 0)::numeric(16,2) as paid_total,
       coalesce(p.paid, 0)::numeric(16,2) as collected_total,
       coalesce(rt.credit, 0)::numeric(16,2) as return_credit,
       (coalesce(g.gross, 0) - coalesce(p.paid, 0) - coalesce(rt.credit, 0))::numeric(16,2) as outstanding_total
from invoices i
join sales s on s.id = i.sale_id
left join lateral (
  select sum(il.line_total) as gross from invoice_lines il where il.invoice_id = i.id
) g on true
left join lateral (
  select sum(ca.amount) as paid from collection_allocations ca where ca.invoice_id = i.id
) p on true
left join lateral (
  select sum(coalesce(r.credit_amount, 0)) as credit from returns r where r.sale_id = i.sale_id
) rt on true;

-- 8) الصلاحيات
revoke execute on function public.post_model_return(text,uuid,uuid,integer,numeric,date,text,text,uuid) from public;
revoke execute on function public.post_model_return(text,uuid,uuid,integer,numeric,date,text,text,uuid) from anon;
grant execute on function public.post_model_return(text,uuid,uuid,integer,numeric,date,text,text,uuid) to authenticated;
grant select on public.v_model_activity to authenticated;
grant select on public.v_customer_model_last_price to authenticated;
revoke all on public.v_customer_model_last_price from anon;
revoke all on public.v_model_activity from anon;
