-- 16 — (١) الرصيد السابق/المستحق بعد الفاتورة يبقوا لحظة واحدة (الحاضر) · (٢) فصل شيكات صادرة عن واردة

-- ===== (١) رصيد العميل الآن =====
create or replace function public.customer_balance_now(p_customer_id uuid)
returns numeric language plpgsql security definer set search_path to 'public' as $function$
declare v_factory uuid := private.current_factory_id(); v numeric(16,2);
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if p_customer_id is null then return 0; end if;
  select coalesce(b.amount_due, 0) into v
    from public.v_customer_account_balances b where b.customer_id = p_customer_id;
  return coalesce(v, 0);
end $function$;
grant execute on function public.customer_balance_now(uuid) to authenticated;

drop view if exists public.v_invoice_balances;
create view public.v_invoice_balances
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
    /* كل المستحق على العميل دلوقتي ما عدا هذه الفاتورة */
    (public.customer_balance_now(s.customer_id) - (COALESCE(g.gross, 0::numeric) - COALESCE(p.paid, 0::numeric) - COALESCE(rt.credit, 0::numeric)))::numeric(16,2) AS previous_balance,
    public.customer_balance_now(s.customer_id)::numeric(16,2) AS balance_after
   FROM invoices i
     JOIN sales s ON s.id = i.sale_id
     LEFT JOIN LATERAL ( SELECT sum(il.line_total) AS gross FROM invoice_lines il WHERE il.invoice_id = i.id) g ON true
     LEFT JOIN LATERAL ( SELECT sum(ca.amount) AS paid FROM collection_allocations ca WHERE ca.invoice_id = i.id) p ON true
     LEFT JOIN LATERAL ( SELECT sum(COALESCE(r.credit_amount, 0::numeric)) AS credit FROM returns r WHERE r.sale_id = i.sale_id) rt ON true;

-- ===== (٢) سلة شيكات صادرة منفصلة =====
create or replace function private.ensure_cheque_issued_account()
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_factory uuid := private.current_factory_id(); v_id uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  select id into v_id from public.money_accounts
   where factory_id = v_factory and kind = 'cheques_issued' and active order by created_at limit 1;
  if v_id is null then
    insert into public.money_accounts (factory_id, name, kind, active)
    values (v_factory, 'شيكات صادرة (التزام)', 'cheques_issued', true) returning id into v_id;
  end if;
  return v_id;
end $function$;

-- دفعة المورد بالشيك تروح سلة الشيكات الصادرة (التزام) مش سلة الواردة
create or replace function public.post_supplier_movement(
  p_supplier_id uuid, p_kind text, p_amount numeric, p_movement_date date default current_date,
  p_description text default null, p_account_id uuid default null, p_payment_method text default null
) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_id uuid; v_acc uuid; v_doc text; v_count int; v_bal numeric(16,2);
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if p_kind not in ('charge','payment') then raise exception 'نوع الحركة لازم إضافة أو دفعة'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'المبلغ لازم يكون أكبر من صفر'; end if;
  if not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.factory_id = v_factory) then
    raise exception 'المورد غير موجود في هذا المصنع';
  end if;

  if p_kind = 'payment' then
    if p_payment_method is null or p_payment_method not in ('cash','cheque') then
      raise exception 'الدفعة تحتاج طريقة: كاش أو شيك';
    end if;
    if p_payment_method = 'cash' then
      select id into v_acc from public.money_accounts where factory_id = v_factory and kind = 'cash' and active order by created_at limit 1;
      if v_acc is null then raise exception 'مفيش حساب خزنة نشط'; end if;
    else
      v_acc := private.ensure_cheque_issued_account();
    end if;
  else
    v_acc := null;
  end if;

  select count(*) + 1 into v_count from public.supplier_movements where factory_id = v_factory;
  v_doc := case when p_kind = 'charge' then 'SUP-' else 'SPAY-' end || lpad(v_count::text, 4, '0');

  insert into public.supplier_movements (factory_id, supplier_id, movement_date, kind, amount, description,
                                         account_id, payment_method, document_number)
  values (v_factory, p_supplier_id, p_movement_date, p_kind, p_amount, nullif(btrim(coalesce(p_description,'')),''),
          v_acc, case when p_kind = 'payment' then p_payment_method else null end, v_doc)
  returning id into v_id;

  if p_kind = 'payment' then
    insert into public.money_movements (factory_id, account_id, direction, amount, source_type, source_id,
                                        movement_date, reference, notes)
    values (v_factory, v_acc, 'out', p_amount, 'adjustment', v_id, p_movement_date, v_doc,
            'دفعة مورد' || coalesce(' — ' || nullif(btrim(coalesce(p_description,'')),''), ''));
  end if;

  select balance into v_bal from public.v_supplier_balances where supplier_id = p_supplier_id;
  return v_id;
end $function$;

grant execute on function public.post_supplier_movement(uuid, text, numeric, date, text, uuid, text) to authenticated;
