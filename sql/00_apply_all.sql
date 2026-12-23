-- masna3i-lite · ملف واحد كامل: enums → جداول → فهارس → private → دوال → views → RLS → مرتجع الموديل
-- الصقه كله في Supabase SQL Editor مرة واحدة. آمن التكرار، مفيش DROP.

-- ===================== 01_enums.sql =====================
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

-- ===================== 02_tables.sql =====================
-- masna3i-lite · 02 · 19 جدول
create table if not exists factories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, phone text,
  created_at timestamptz not null default now()
);

create table if not exists factory_memberships (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role app_role not null default 'owner',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, user_id)
);

create table if not exists money_accounts (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  name text not null,
  kind money_account_kind not null default 'cash',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists models (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  code text not null, name text not null,
  selling_price numeric(14,2),
  sizes text[] not null default '{}', colors text[] not null default '{}',
  notes text, active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, code)
);

create table if not exists cutting_operations (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  document_number text not null,
  model_id uuid not null references models(id),
  cutting_date date not null,
  actual_pieces integer not null check (actual_pieces > 0),
  status cutting_status not null default 'posted',
  variable_cost_per_piece_snapshot numeric(14,4) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  unique (factory_id, document_number)
);

create table if not exists ready_lots (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  cutting_operation_id uuid not null references cutting_operations(id),
  model_id uuid not null references models(id),
  original_pieces integer not null check (original_pieces > 0),
  remaining_pieces integer not null check (remaining_pieces >= 0),
  unit_cost_snapshot numeric(14,4) not null default 0,
  document_number text,
  created_at timestamptz not null default now(),
  check (remaining_pieces <= original_pieces)
);

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  code text not null, name text not null,
  phone text, address text, notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, code)
);

create table if not exists sales (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  customer_id uuid references customers(id),
  external_customer_name text,
  sale_date date not null,
  sale_kind text not null default 'normal_sale',
  notes text,
  created_at timestamptz not null default now(),
  check (customer_id is not null or external_customer_name is not null)
);

create table if not exists sale_lines (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id) on delete cascade,
  model_id uuid not null references models(id),
  quantity integer not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(16,2) generated always as (quantity * unit_price) stored,
  created_at timestamptz not null default now()
);

create table if not exists sale_ready_allocations (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_line_id uuid not null references sale_lines(id) on delete cascade,
  ready_lot_id uuid not null references ready_lots(id),
  quantity integer not null check (quantity > 0),
  unit_cost_snapshot numeric(14,4) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id) on delete cascade,
  invoice_number text not null,
  invoice_date date not null,
  agreed_total numeric(16,2),
  created_at timestamptz not null default now(),
  unique (factory_id, invoice_number)
);

create table if not exists invoice_lines (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  invoice_id uuid not null references invoices(id) on delete cascade,
  model_id uuid not null references models(id),
  quantity integer not null,
  unit_price numeric(14,2) not null,
  line_total numeric(16,2) generated always as (quantity * unit_price) stored,
  agreed_line_total numeric(16,2),
  created_at timestamptz not null default now()
);

create table if not exists collections (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  customer_id uuid references customers(id),
  collection_date date not null,
  account_id uuid not null references money_accounts(id),
  amount numeric(16,2) not null check (amount > 0),
  reference text, notes text,
  reversal_of_id uuid references collections(id),
  created_at timestamptz not null default now()
);

create table if not exists collection_allocations (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  collection_id uuid not null references collections(id) on delete cascade,
  invoice_id uuid not null references invoices(id),
  amount numeric(16,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table if not exists money_movements (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  account_id uuid not null references money_accounts(id),
  direction money_movement_dir not null,
  amount numeric(16,2) not null check (amount > 0),
  source_type money_movement_source not null,
  source_id uuid,
  movement_date date not null,
  reference text, notes text,
  created_at timestamptz not null default now()
);

create table if not exists opening_balances (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  kind opening_balance_kind not null,
  effective_date date not null,
  account_id uuid references money_accounts(id),
  customer_id uuid references customers(id),
  model_id uuid references models(id),
  quantity numeric(14,3), unit_cost numeric(14,2), amount numeric(16,2),
  notes text,
  created_at timestamptz not null default now(),
  check (
    (kind in ('cash','bank')       and account_id  is not null and amount   is not null) or
    (kind = 'customer_receivable'  and customer_id is not null and amount   is not null) or
    (kind = 'ready'                and model_id    is not null and quantity is not null and unit_cost is not null)
  )
);

create table if not exists returns (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id),
  return_number text not null,
  return_date date not null,
  reason text, notes text,
  created_at timestamptz not null default now(),
  unique (factory_id, return_number)
);

create table if not exists return_lines (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  return_id uuid not null references returns(id) on delete cascade,
  sale_line_id uuid not null references sale_lines(id),
  ready_lot_id uuid not null references ready_lots(id),
  quantity integer not null check (quantity > 0),
  financial_credit_amount numeric(16,2) not null check (financial_credit_amount >= 0),
  notes text,
  created_at timestamptz not null default now()
);

-- ===================== 03_indexes.sql =====================
-- masna3i-lite · 03 · الفهارس (17)
create index if not exists idx_ready_lots_model_live on ready_lots (factory_id, model_id) where remaining_pieces > 0;
create index if not exists idx_ready_lots_cut on ready_lots (cutting_operation_id);
create index if not exists idx_sra_lot on sale_ready_allocations (ready_lot_id);
create index if not exists idx_sra_line on sale_ready_allocations (sale_line_id);
create index if not exists idx_sale_lines_sale on sale_lines (sale_id);
create index if not exists idx_sales_customer on sales (factory_id, customer_id, sale_date);
create index if not exists idx_invoices_sale on invoices (sale_id);
create index if not exists idx_invoice_lines_invoice on invoice_lines (invoice_id);
create index if not exists idx_collections_customer on collections (factory_id, customer_id, collection_date);
create index if not exists idx_coll_alloc_collection on collection_allocations (collection_id);
create index if not exists idx_coll_alloc_invoice on collection_allocations (invoice_id);
create index if not exists idx_money_movements_account on money_movements (factory_id, account_id, movement_date);
create index if not exists idx_cutting_date on cutting_operations (factory_id, cutting_date desc);
create index if not exists idx_opening_kind on opening_balances (factory_id, kind);
create index if not exists idx_returns_sale on returns (sale_id);
create index if not exists idx_return_lines_return on return_lines (return_id);
create index if not exists idx_return_lines_sale_line on return_lines (sale_line_id);

-- ===================== 04_private.sql =====================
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

-- ===================== 05_functions_a.sql =====================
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

-- ===================== 05_functions_b.sql =====================
-- masna3i-lite · 05b · الدوال العامة (2 من 2)

-- 5) تعديل إعداد افتتاحي (نفس المستند، مع إعادة بناء آثاره)
create or replace function public.update_opening_balance(
  p_opening_balance_id uuid,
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
  v_doc text := 'OPN-' || p_opening_balance_id::text;
  v_lot record;
  v_cut_id uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if not exists (select 1 from public.opening_balances o where o.id = p_opening_balance_id and o.factory_id = v_factory) then
    raise exception 'الإعداد الافتتاحي غير موجود';
  end if;

  select r.original_pieces, r.remaining_pieces into v_lot
  from public.ready_lots r where r.factory_id = v_factory and r.document_number = v_doc limit 1;
  if v_lot.original_pieces is not null and v_lot.remaining_pieces <> v_lot.original_pieces then
    raise exception 'لا يمكن تعديل إعداد افتتاحي اتُّجر في جزء منه';
  end if;

  delete from public.money_movements
   where factory_id = v_factory and source_type = 'opening_balance' and source_id = p_opening_balance_id;
  delete from public.ready_lots where factory_id = v_factory and document_number = v_doc;
  delete from public.cutting_operations where factory_id = v_factory and document_number = v_doc;

  update public.opening_balances
     set kind = p_kind, effective_date = p_effective_date, account_id = p_account_id,
         customer_id = p_customer_id, model_id = p_model_id, quantity = p_quantity,
         unit_cost = p_unit_cost, amount = p_amount, notes = p_notes
   where id = p_opening_balance_id and factory_id = v_factory;

  if p_kind in ('cash','bank') then
    if p_account_id is null or p_amount is null then raise exception 'اختر الحساب واكتب المبلغ'; end if;
    insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                        source_id, movement_date, reference, notes)
    values (v_factory, p_account_id, 'in', p_amount, 'opening_balance', p_opening_balance_id,
            p_effective_date, 'OPENING', p_notes);
  elsif p_kind = 'ready' then
    if p_model_id is null or p_quantity is null or p_unit_cost is null then
      raise exception 'اختر الموديل واكتب الكمية وتكلفة القطعة';
    end if;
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

  return p_opening_balance_id;
end $$;

-- 6) حذف إعداد افتتاحي
create or replace function public.delete_opening_balance(p_opening_balance_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_factory uuid := private.current_factory_id();
  v_doc text := 'OPN-' || p_opening_balance_id::text;
  v_lot record;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if not exists (select 1 from public.opening_balances o where o.id = p_opening_balance_id and o.factory_id = v_factory) then
    raise exception 'الإعداد الافتتاحي غير موجود';
  end if;

  select r.original_pieces, r.remaining_pieces into v_lot
  from public.ready_lots r where r.factory_id = v_factory and r.document_number = v_doc limit 1;
  if v_lot.original_pieces is not null and v_lot.remaining_pieces <> v_lot.original_pieces then
    raise exception 'لا يمكن حذف إعداد افتتاحي اتُّجر في جزء منه';
  end if;

  delete from public.money_movements
   where factory_id = v_factory and source_type = 'opening_balance' and source_id = p_opening_balance_id;
  delete from public.ready_lots where factory_id = v_factory and document_number = v_doc;
  delete from public.cutting_operations where factory_id = v_factory and document_number = v_doc;
  delete from public.opening_balances where id = p_opening_balance_id and factory_id = v_factory;
end $$;

-- 7) إنشاء أول مصنع للمستخدم
create or replace function public.create_first_factory(p_name text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_factory uuid;
begin
  if v_user is null then raise exception 'لازم تسجل الدخول الأول' using errcode='42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'اكتب اسم المصنع'; end if;

  select m.factory_id into v_factory
  from public.factory_memberships m
  where m.user_id = v_user and m.active
  limit 1;
  if v_factory is not null then return v_factory; end if;

  insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
  insert into public.factories (name) values (btrim(p_name)) returning id into v_factory;
  insert into public.factory_memberships (factory_id, user_id, role, active)
  values (v_factory, v_user, 'owner', true);
  return v_factory;
end $$;

-- 8) trigger: ملف شخصي لكل مستخدم جديد
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

-- 9) تصدير بنية القاعدة كنص (للنسخ الاحتياطي)
create or replace function public.export_schema_ddl()
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  with tables as (
    select c.relname as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
  ),
  cols as (
    select table_name, column_name, data_type, is_nullable, column_default, ordinal_position
    from information_schema.columns where table_schema = 'public'
  ),
  table_ddl as (
    select 'create table ' || t.name || ' (' || string_agg(
             cols.column_name || ' ' || cols.data_type ||
             case when cols.is_nullable = 'NO' then ' not null' else '' end ||
             case when cols.column_default is not null then ' default ' || cols.column_default else '' end,
             ', ' order by cols.ordinal_position) || ');' as stmt
    from tables t join cols on cols.table_name = t.name
    group by t.name
  ),
  views_ddl as (
    select 'create or replace view ' || viewname || ' as ' || pg_get_viewdef(viewname::regclass, true) as stmt
    from pg_views where schemaname = 'public'
  ),
  funcs_ddl as (
    select pg_get_functiondef(p.oid) || ';' as stmt
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private')
  )
  select coalesce(string_agg(stmt, E'\n\n'), '') from (
    select stmt from table_ddl
    union all select stmt from views_ddl
    union all select stmt from funcs_ddl
  ) x
$$;

-- 10) مرتجع عميل (بضاعة، مش فلوس)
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
  if not exists (select 1 from public.sales s where s.id = p_sale_id and s.factory_id = v_factory) then
    raise exception 'الفاتورة الأصلية غير موجودة في هذا المصنع';
  end if;

  select r.id into v_exist
  from public.returns r
  where r.factory_id = v_factory and r.return_number = btrim(p_return_number)
  limit 1;
  if v_exist.id is not null then
    if exists (select 1 from public.returns r2 where r2.id = v_exist.id and r2.sale_id = p_sale_id) then
      return v_exist.id;  -- نفس الطلب: لا تكرار
    end if;
    raise exception 'رقم مستند المرتجع % مستخدم بالفعل', btrim(p_return_number);
  end if;

  insert into public.returns (factory_id, sale_id, return_number, return_date, notes)
  values (v_factory, p_sale_id, btrim(p_return_number), p_return_date, p_notes)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_lines)
  loop
    v_sale_line_id := (v_item->>'sale_line_id')::uuid;
    v_qty := (v_item->>'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'كمية المرتجع لازم تكون أكبر من صفر'; end if;

    select sl.quantity, sl.unit_price into v_sold, v_price
    from public.sale_lines sl
    where sl.id = v_sale_line_id and sl.factory_id = v_factory;
    if v_sold is null then raise exception 'بند البيع غير موجود في هذه الفاتورة'; end if;

    select coalesce(sum(rl.quantity), 0) into v_returned
    from public.return_lines rl where rl.sale_line_id = v_sale_line_id;

    if v_qty > v_sold - v_returned then
      raise exception 'الكمية المطلوب إرجاعها (%) أكبر من الصافي المباع (%)', v_qty, v_sold - v_returned;
    end if;

    v_need := v_qty;
    for v_alloc in
      select a.ready_lot_id, a.quantity
      from public.sale_ready_allocations a
      where a.sale_line_id = v_sale_line_id
      order by a.created_at desc, a.id desc
    loop
      exit when v_need <= 0;
      v_take := least(v_alloc.quantity, v_need);

      select r.original_pieces, r.remaining_pieces into v_lot
      from public.ready_lots r where r.id = v_alloc.ready_lot_id;
      if v_lot.original_pieces is null then raise exception 'الدفعة الأصلية غير موجودة'; end if;
      if v_lot.remaining_pieces + v_take > v_lot.original_pieces then
        raise exception 'مش ممكن نرجّع % قطعة للدفعة: المتبقي فيها % من أصل %',
          v_take, v_lot.remaining_pieces, v_lot.original_pieces;
      end if;

      update public.ready_lots set remaining_pieces = remaining_pieces + v_take where id = v_alloc.ready_lot_id;

      insert into public.return_lines (factory_id, return_id, sale_line_id, ready_lot_id,
                                       quantity, financial_credit_amount, notes)
      values (v_factory, v_id, v_sale_line_id, v_alloc.ready_lot_id, v_take,
              (v_take * v_price)::numeric(16,2), v_item->>'notes');

      v_need := v_need - v_take;
    end loop;

    if v_need > 0 then
      raise exception 'تعذر إرجاع % قطعة: مش موجودة في دفعات البيع', v_need;
    end if;
  end loop;

  return v_id;
end $$;

-- ===================== 06_views.sql =====================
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

-- ===================== 07_rls.sql =====================
-- masna3i-lite · 07 · RLS + الصلاحيات + triggers

-- الجداول اللي فيها factory_id
do $$
declare
  t text;
  tbls text[] := array[
    'money_accounts','models','cutting_operations','ready_lots','customers','sales','sale_lines',
    'sale_ready_allocations','invoices','invoice_lines','collections','collection_allocations',
    'money_movements','opening_balances','returns','return_lines'
  ];
  -- مستندات مرحّلة: مفيش حذف
  no_delete text[] := array['cutting_operations','invoices','sales','collections','returns'];
begin
  foreach t in array tbls loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (factory_id = private.current_factory_id())', t || '_read', t);

    execute format('drop policy if exists %I on public.%I', t || '_ins', t);
    execute format('create policy %I on public.%I for insert to authenticated
                    with check (factory_id = private.current_factory_id())', t || '_ins', t);

    execute format('drop policy if exists %I on public.%I', t || '_upd', t);
    execute format('create policy %I on public.%I for update to authenticated
                    using (factory_id = private.current_factory_id())
                    with check (factory_id = private.current_factory_id())', t || '_upd', t);

    if not (t = any(no_delete)) then
      execute format('drop policy if exists %I on public.%I', t || '_del', t);
      execute format('create policy %I on public.%I for delete to authenticated
                      using (factory_id = private.current_factory_id())', t || '_del', t);
    end if;

    execute format('drop trigger if exists set_factory_scope on public.%I', t);
    execute format('create trigger set_factory_scope before insert on public.%I
                    for each row execute function private.set_factory_scope()', t);

    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- المصانع
alter table public.factories enable row level security;
drop policy if exists factories_read on public.factories;
create policy factories_read on public.factories for select to authenticated
  using (id = private.current_factory_id());
drop policy if exists factories_upd on public.factories;
create policy factories_upd on public.factories for update to authenticated
  using (id = private.current_factory_id()) with check (id = private.current_factory_id());
grant select, update on public.factories to authenticated;
revoke all on public.factories from anon;

-- العضوية
alter table public.factory_memberships enable row level security;
drop policy if exists memberships_read on public.factory_memberships;
create policy memberships_read on public.factory_memberships for select to authenticated
  using (user_id = auth.uid());
grant select on public.factory_memberships to authenticated;
revoke all on public.factory_memberships from anon;

-- الملف الشخصي
alter table public.profiles enable row level security;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_upd on public.profiles;
create policy profiles_upd on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_ins on public.profiles;
create policy profiles_ins on public.profiles for insert to authenticated with check (id = auth.uid());
grant select, insert, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- الـviews: قراءة فقط للمستخدم المسجل (RLS الجداول تحتها بتشتغل بسبب security_invoker)
do $$
declare v text;
begin
  foreach v in array array[
    'v_ready_balances','v_invoice_balances','v_invoice_totals','v_sales_report',
    'v_customer_account_balances','v_customer_account_statement','v_cutting_trace','v_money_balances'
  ] loop
    execute format('grant select on public.%I to authenticated', v);
    execute format('revoke all on public.%I from anon', v);
  end loop;
end $$;

-- الدوال
do $$
declare f text;
begin
  foreach f in array array[
    'public.post_cut_to_ready(uuid,date,integer,text,numeric,text)',
    'public.post_sale_and_invoice_v2(text,date,jsonb,uuid,text,text)',
    'public.post_customer_collection_account(uuid,numeric,date,uuid,text,text)',
    'public.post_opening_balance(opening_balance_kind,date,uuid,uuid,uuid,numeric,numeric,numeric,text)',
    'public.update_opening_balance(uuid,opening_balance_kind,date,uuid,uuid,uuid,numeric,numeric,numeric,text)',
    'public.delete_opening_balance(uuid)',
    'public.create_first_factory(text)',
    'public.handle_new_user()',
    'public.export_schema_ddl()',
    'public.post_sale_return(text,uuid,date,jsonb,text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('revoke execute on function %s from anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  foreach f in array array[
    'private.current_factory_id()',
    'private.is_factory_member(uuid)',
    'private.is_factory_role(uuid,app_role[])',
    'private.set_factory_scope()',
    'private.sale_and_invoice_core(text,date,jsonb,uuid,text,text)'
  ] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- trigger على المستخدمين الجدد
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===================== 08_model_returns.sql =====================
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

