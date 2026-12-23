-- 12 — «الرصيد السابق» على الفاتورة: صافي مستحق العميل قبل تاريخ الفاتورة دي
create or replace function public.customer_balance_before(p_customer_id uuid, p_invoice_id uuid)
returns numeric
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_date date;
  v_billed numeric(16,2) := 0;
  v_collected numeric(16,2) := 0;
  v_returned numeric(16,2) := 0;
  v_opening numeric(16,2) := 0;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if p_customer_id is null or p_invoice_id is null then return 0; end if;

  select i.invoice_date into v_date
    from public.invoices i
   where i.id = p_invoice_id and i.factory_id = v_factory;
  if v_date is null then raise exception 'الفاتورة غير موجودة في هذا المصنع'; end if;

  /* كل فواتير العميل قبل تاريخ الفاتورة دي (نفس اليوم لا يُحسب: الفاتورة والدفعة بتاعتها في نفس اليوم) */
  select coalesce(sum(coalesce(g.gross,0)), 0) into v_billed
    from public.invoices i
    join public.sales s on s.id = i.sale_id
    left join lateral (select sum(il.line_total) as gross from public.invoice_lines il where il.invoice_id = i.id) g on true
   where i.factory_id = v_factory
     and s.customer_id = p_customer_id
     and i.invoice_date < v_date;

  select coalesce(sum(c.amount), 0) into v_collected
    from public.collections c
   where c.factory_id = v_factory
     and c.customer_id = p_customer_id
     and c.reversal_of_id is null
     and c.collection_date < v_date;

  select coalesce(sum(coalesce(r.credit_amount,0)), 0) into v_returned
    from public.returns r
   where r.factory_id = v_factory
     and r.customer_id = p_customer_id
     and r.return_date < v_date;

  select coalesce(sum(o.amount), 0) into v_opening
    from public.opening_balances o
   where o.factory_id = v_factory
     and o.customer_id = p_customer_id
     and o.kind = 'customer_receivable';

  return round(v_opening + v_billed - v_collected - v_returned, 2);
end $function$;

grant execute on function public.customer_balance_before(uuid, uuid) to authenticated;

-- نضيف العمود للـview عشان الطباعة تقراه من نفس المصدر
create or replace view public.v_invoice_balances
with (security_invoker = true) as
 SELECT i.id AS invoice_id,
    i.invoice_number,
    i.invoice_date,
    i.factory_id,
    i.sale_id,
    s.customer_id,
    s.sale_kind,
    COALESCE(g.gross, 0::numeric)::numeric(16,2) AS invoice_total,
    COALESCE(p.paid, 0::numeric)::numeric(16,2) AS paid_total,
    COALESCE(p.paid, 0::numeric)::numeric(16,2) AS collected_total,
    COALESCE(rt.credit, 0::numeric)::numeric(16,2) AS return_credit,
    (COALESCE(g.gross, 0::numeric) - COALESCE(p.paid, 0::numeric) - COALESCE(rt.credit, 0::numeric))::numeric(16,2) AS outstanding_total,
    public.customer_balance_before(s.customer_id, i.id) AS previous_balance,
    (public.customer_balance_before(s.customer_id, i.id) + (COALESCE(g.gross, 0::numeric) - COALESCE(p.paid, 0::numeric) - COALESCE(rt.credit, 0::numeric)))::numeric(16,2) AS balance_after
   FROM invoices i
     JOIN sales s ON s.id = i.sale_id
     LEFT JOIN LATERAL ( SELECT sum(il.line_total) AS gross
           FROM invoice_lines il
          WHERE il.invoice_id = i.id) g ON true
     LEFT JOIN LATERAL ( SELECT sum(ca.amount) AS paid
           FROM collection_allocations ca
          WHERE ca.invoice_id = i.id) p ON true
     LEFT JOIN LATERAL ( SELECT sum(COALESCE(r.credit_amount, 0::numeric)) AS credit
           FROM returns r
          WHERE r.sale_id = i.sale_id) rt ON true;
