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
