-- masna3i-lite · 06 · الـviews الثمانية (security_invoker = true)

-- 1) مخزون جاهز
create or replace view v_ready_balances with (security_invoker = true) as
select r.factory_id, r.model_id, m.code as model_code, m.name as model_name,
       sum(r.remaining_pieces)::int as ready_pieces
from ready_lots r
join models m on m.id = r.model_id
group by 1,2,3,4;

-- 2) أرصدة الفواتير (الإجمالي · المدفوع · المرتجع · المتبقي)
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
  select sum(rl.financial_credit_amount) as credit
  from return_lines rl join returns r on r.id = rl.return_id
  where r.sale_id = i.sale_id
) rt on true;

-- 3) إجماليات الفواتير (شاشة المبيعات)
create or replace view v_invoice_totals with (security_invoker = true) as
select i.id as invoice_id, i.invoice_number, i.invoice_date, i.factory_id,
       i.sale_id, s.customer_id, s.sale_kind,
       coalesce(sum(il.line_total), 0)::numeric(16,2) as invoice_total
from invoices i
join sales s on s.id = i.sale_id
left join invoice_lines il on il.invoice_id = i.id
group by 1,2,3,4,5,6,7;

-- 4) تقرير المبيعات
create or replace view v_sales_report with (security_invoker = true) as
select i.id as invoice_id, i.invoice_number, i.invoice_date, i.factory_id,
       s.id as sale_id, s.customer_id, s.sale_kind,
       coalesce(sum(il.quantity), 0)::int as pieces,
       coalesce(sum(coalesce(il.agreed_line_total, il.line_total)), 0)::numeric(16,2) as sales_amount
from invoices i
join sales s on s.id = i.sale_id
left join invoice_lines il on il.invoice_id = i.id
group by 1,2,3,4,5,6,7;

-- 5) أرصدة العملاء (المرتجع بيدخل كدائن)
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
  select s.customer_id, sum(rl.financial_credit_amount)::numeric(16,2) as return_credits
  from return_lines rl
  join returns r on r.id = rl.return_id
  join sales s on s.id = r.sale_id
  where s.customer_id is not null group by 1)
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

-- 6) كشف حساب العميل (مدين البيع = المتفق عليه لو موجود)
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

  select s.customer_id, r.return_date, 40, r.created_at, rl.id,
         'return', 'مرتجع عميل', r.return_number, coalesce(rl.notes, r.notes),
         0::numeric(16,2), coalesce(rl.financial_credit_amount, 0)::numeric(16,2)
  from return_lines rl
  join returns r on r.id = rl.return_id
  join sales s on s.id = r.sale_id
  where s.customer_id is not null
)
select customer_id, event_date, event_rank, source_created_at, source_id, event_type, event_label,
       reference, notes, debit_amount, credit_amount,
       sum(debit_amount - credit_amount) over (
         partition by customer_id
         order by event_date, event_rank, source_created_at, source_id
         rows between unbounded preceding and current row
       )::numeric(16,2) as running_balance
from events;

-- 7) تتبّع القصات
create or replace view v_cutting_trace with (security_invoker = true) as
with sold as (
  select rl.cutting_operation_id, s.customer_id,
         sum(a.quantity)::int as pieces_sold,
         sum(a.quantity * sl.unit_price)::numeric(16,2) as amount_sold,
         min(s.sale_date) as first_sale, max(s.sale_date) as last_sale
  from ready_lots rl
  join sale_ready_allocations a on a.ready_lot_id = rl.id
  join sale_lines sl on sl.id = a.sale_line_id
  join sales s on s.id = sl.sale_id
  group by 1,2),
returned as (
  select rl.cutting_operation_id, s.customer_id,
         sum(rln.quantity)::int as pieces_returned,
         sum(rln.financial_credit_amount)::numeric(16,2) as amount_returned
  from return_lines rln
  join returns r on r.id = rln.return_id
  join sales s on s.id = r.sale_id
  join ready_lots rl on rl.id = rln.ready_lot_id
  group by 1,2)
select co.factory_id, co.id as cutting_id, co.document_number, co.cutting_date,
       co.actual_pieces, m.code as model_code, m.name as model_name,
       coalesce(sd.customer_id, rt.customer_id) as customer_id,
       coalesce(c.name, 'عميل غير مسجل') as customer_name,
       coalesce(sd.pieces_sold, 0) as pieces_sold,
       coalesce(sd.amount_sold, 0) as amount_sold,
       coalesce(rt.pieces_returned, 0) as pieces_returned,
       coalesce(rt.amount_returned, 0) as amount_returned,
       (coalesce(sd.pieces_sold, 0) - coalesce(rt.pieces_returned, 0)) as pieces_net,
       sd.first_sale, sd.last_sale,
       (select coalesce(sum(rl2.remaining_pieces), 0)::int
          from ready_lots rl2 where rl2.cutting_operation_id = co.id) as pieces_remaining
from cutting_operations co
join models m on m.id = co.model_id
left join sold sd on sd.cutting_operation_id = co.id
left join returned rt on rt.cutting_operation_id = co.id and rt.customer_id = sd.customer_id
left join customers c on c.id = coalesce(sd.customer_id, rt.customer_id)
where co.status = 'posted';

-- 8) أرصدة الخزنة
create or replace view v_money_balances with (security_invoker = true) as
select a.factory_id, a.id as account_id, a.name, a.kind, a.active,
       coalesce(sum(case when m.direction = 'in' then m.amount else -m.amount end), 0)::numeric(16,2) as balance
from money_accounts a
left join money_movements m on m.account_id = a.id
group by 1,2,3,4,5;
