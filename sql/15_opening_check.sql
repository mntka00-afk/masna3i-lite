-- 15 — توسيع قيد أنواع أرصدة البداية للنوعين الجديدين
alter table public.opening_balances drop constraint if exists opening_balances_check;
alter table public.opening_balances add constraint opening_balances_check check (
  (kind in ('cash','bank') and account_id is not null and amount is not null)
  or (kind = 'customer_receivable' and customer_id is not null and amount is not null)
  or (kind = 'ready' and model_id is not null and quantity is not null and unit_cost is not null)
  or (kind = 'supplier_payable' and supplier_id is not null and amount is not null)
  or (kind = 'cheques_under_collection' and account_id is not null and amount is not null)
);
