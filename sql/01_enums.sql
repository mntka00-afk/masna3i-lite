-- masna3i-lite · 01 · enums (6)
-- كل الملفات تُطبَّق بالترتيب 01 → 07. آمنة التكرار (idempotent).
do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type app_role as enum ('owner','manager','worker','accountant');
  end if;
  if not exists (select 1 from pg_type where typname = 'cutting_status') then
    create type cutting_status as enum ('posted','cancelled');
  end if;
  if not exists (select 1 from pg_type where typname = 'money_account_kind') then
    create type money_account_kind as enum ('cash','bank');
  end if;
  if not exists (select 1 from pg_type where typname = 'money_movement_dir') then
    create type money_movement_dir as enum ('in','out');
  end if;
  if not exists (select 1 from pg_type where typname = 'money_movement_source') then
    create type money_movement_source as enum ('collection','opening_balance','adjustment');
  end if;
  if not exists (select 1 from pg_type where typname = 'opening_balance_kind') then
    create type opening_balance_kind as enum ('cash','bank','customer_receivable','ready');
  end if;
end $$;
