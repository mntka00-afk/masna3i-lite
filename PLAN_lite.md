# masna3i-lite — خطة التنفيذ النهائية

**الحالة:** خطة فقط. لا مشروع، لا repo، لا تنفيذ. آخر تحديث: 23 ديسمبر 2026.
**الأساس:** مشروع Supabase جديد + repo جديد على GitHub Pages. القديم لا يتلمس.
**النطاق:** **19 جدول** · 10 دوال عامة + 5 في `private` · 8 views · 10 شاشات.
**التقدير:** ~4.75 يوم عمل.

> **ملاحظة استرجاع**: مساحة العمل انمسحت (إعادة بناء البيئة). الـrepo اتنسخ تاني من GitHub (`4f63893`)، والخطة دي معادة كتابتها بالكامل ومحدّثة.

---

## 0. قواعد ثابتة لكل الملفات

- كل جدول فيه `factory_id uuid not null` + RLS + trigger `private.set_factory_scope`.
- كل دالة: `set search_path to 'public'` · `revoke execute from public, anon` · `grant execute to authenticated`.
- كل view: `security_invoker = true`.
- كل مستند: `document_number` فريد داخل المصنع، وإعادة المحاولة بنفس الرقم آمنة.
- مفيش تعديل ولا حذف لمستند مرحّل.
- التكلفة صفر → **الربح لا يُعرض** في أي شاشة.
- **المرتجع داخل النطاق** (قرار المستخدم 22 ديسمبر) · **الخصم مش داخل** (يُضاف لاحقًا).

---

## 1. SQL الخلق الكامل

### 1.1 الـenums

```sql
create type app_role              as enum ('owner','manager','worker','accountant');
create type cutting_status        as enum ('posted','cancelled');
create type money_account_kind    as enum ('cash','bank');
create type money_movement_dir    as enum ('in','out');
create type money_movement_source as enum ('collection','opening_balance','adjustment');
create type opening_balance_kind  as enum ('cash','bank','customer_receivable','ready');
```

### 1.2 الجداول (19)

```sql
-- 1) المصنع
create table factories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2) الملفات الشخصية
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, phone text,
  created_at timestamptz not null default now()
);

-- 3) العضوية
create table factory_memberships (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  user_id uuid not null references profiles(id),
  role app_role not null default 'owner',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, user_id)
);

-- 4) الحسابات النقدية
create table money_accounts (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  name text not null,
  kind money_account_kind not null default 'cash',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 5) الموديلات
create table models (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  code text not null, name text not null,
  selling_price numeric(14,2),
  sizes text[] not null default '{}', colors text[] not null default '{}',
  notes text, active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, code)
);

-- 6) القصات
create table cutting_operations (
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

-- 7) المخزون الجاهز — سطر لكل قصة
create table ready_lots (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  cutting_operation_id uuid not null references cutting_operations(id),   -- العمود اللي كان ناقص
  model_id uuid not null references models(id),
  original_pieces integer not null check (original_pieces > 0),
  remaining_pieces integer not null check (remaining_pieces >= 0),
  unit_cost_snapshot numeric(14,4) not null default 0,
  document_number text,
  created_at timestamptz not null default now(),
  check (remaining_pieces <= original_pieces)
);

-- 8) العملاء
create table customers (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  code text not null, name text not null,
  phone text, address text, notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (factory_id, code)
);

-- 9) البيع
create table sales (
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

-- 10) بنود البيع
create table sale_lines (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id) on delete cascade,
  model_id uuid not null references models(id),
  quantity integer not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(16,2) generated always as (quantity * unit_price) stored,
  created_at timestamptz not null default now()
);

-- 11) تخصيص البيع على الدفعات
create table sale_ready_allocations (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_line_id uuid not null references sale_lines(id) on delete cascade,
  ready_lot_id uuid not null references ready_lots(id),
  quantity integer not null check (quantity > 0),
  unit_cost_snapshot numeric(14,4) not null default 0,
  created_at timestamptz not null default now()
);

-- 12) الفواتير
create table invoices (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id) on delete cascade,
  invoice_number text not null,
  invoice_date date not null,
  agreed_total numeric(16,2),
  created_at timestamptz not null default now(),
  unique (factory_id, invoice_number)
);

-- 13) بنود الفاتورة
create table invoice_lines (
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

-- 14) التحصيلات
create table collections (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  customer_id uuid references customers(id),
  collection_date date not null,
  account_id uuid not null references money_accounts(id),
  amount numeric(16,2) not null check (amount > 0),
  reference text, notes text,
  created_at timestamptz not null default now()
);

-- 15) توزيع التحصيل على الفواتير
create table collection_allocations (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  collection_id uuid not null references collections(id) on delete cascade,
  invoice_id uuid not null references invoices(id),
  amount numeric(16,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

-- 16) حركة الخزنة
create table money_movements (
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

-- 17) الإعداد الافتتاحي
create table opening_balances (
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
    (kind in ('cash','bank')      and account_id  is not null and amount   is not null) or
    (kind = 'customer_receivable' and customer_id is not null and amount   is not null) or
    (kind = 'ready'               and model_id    is not null and quantity is not null and unit_cost is not null)
  )
);

-- 18) مرتجع العميل (رأس المستند) — نفس الاسم والأعمدة اللي كود الفاتورة بيقراها
create table returns (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references factories(id),
  sale_id uuid not null references sales(id),
  return_number text not null,
  return_date date not null,
  reason text, notes text,
  created_at timestamptz not null default now(),
  unique (factory_id, return_number)
);

-- 19) بنود المرتجع
create table return_lines (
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
```

> **ليه `returns` + `return_lines` مش جدول واحد `sale_returns`**: كود الفاتورة المعاد استخدامه
> (`printing_v1.js`) بيقرأ بالحرف `returns(id, sale_id, return_number, return_date, notes)` و
> `return_lines(return_id, quantity, financial_credit_amount)`. لو سمّينا الجداول غير كده، الفاتورة
> هتطلع **من غير بلوك المرتجعات** — يعني شكلها يتغيّر، وده ممنوع. كمان `v_customer_account_statement`
> بيقرأ نفس الأسماء.

### 1.3 الفهارس

```sql
create index on ready_lots (factory_id, model_id) where remaining_pieces > 0;
create index on ready_lots (cutting_operation_id);
create index on sale_ready_allocations (ready_lot_id);
create index on sale_ready_allocations (sale_line_id);
create index on sale_lines (sale_id);
create index on sales (factory_id, customer_id, sale_date);
create index on invoices (sale_id);
create index on invoice_lines (invoice_id);
create index on collections (factory_id, customer_id, collection_date);
create index on collection_allocations (collection_id);
create index on collection_allocations (invoice_id);
create index on money_movements (factory_id, account_id, movement_date);
create index on cutting_operations (factory_id, cutting_date desc);
create index on opening_balances (factory_id, kind);
create index on returns (sale_id);
create index on return_lines (return_id);
create index on return_lines (sale_line_id);
```

### 1.4 RLS + الصلاحيات (نمط واحد لكل جدول)

```sql
alter table <t> enable row level security;

create policy <t>_read on <t> for select to authenticated
  using (factory_id = private.current_factory_id());

create policy <t>_write on <t> for all to authenticated
  using (factory_id = private.current_factory_id())
  with check (factory_id = private.current_factory_id());

revoke all on <t> from anon;
grant select, insert, update, delete on <t> to authenticated;
```

استثناءات: `factories` (`id = private.current_factory_id()`) · `factory_memberships`
(`user_id = auth.uid()` للقراءة) · `profiles` (`id = auth.uid()`).
**مفيش policy `delete`** على `cutting_operations` · `invoices` · `sales` · `collections` · `returns`.

---

## 2. الدوال — التوقيعات والجداول

| # | الدالة | التوقيع | بتكتب في |
|---|---|---|---|
| 1 | `private.current_factory_id()` | `→ uuid` stable security definer | قراءة |
| 2 | `private.is_factory_member(f uuid)` | `→ boolean` | قراءة |
| 3 | `private.is_factory_role(f uuid, r app_role[])` | `→ boolean` | قراءة |
| 4 | `private.set_factory_scope()` | trigger before insert | يضبط `factory_id` |
| 5 | `private.sale_and_invoice_core(...)` | `(p_invoice_number text, p_sale_date date, p_items jsonb, p_customer_id uuid, p_notes text) → jsonb` | `sales` · `sale_lines` · `sale_ready_allocations` · `ready_lots` · `invoices` · `invoice_lines` |
| 6 | `public.post_cut_to_ready(...)` | `(p_model_id uuid, p_cutting_date date, p_actual_pieces int, p_document_number text, p_unit_cost numeric default 0, p_notes text default null) → uuid` | `cutting_operations` · `ready_lots` |
| 7 | `public.post_sale_and_invoice_v2(...)` | `(p_invoice_number text, p_sale_date date, p_items jsonb, p_customer_id uuid default null, p_external_customer_name text default null, p_notes text default null) → jsonb` | ينادي (5) |
| 8 | `public.post_customer_collection_account(...)` | `(p_customer_id uuid, p_amount numeric, p_collection_date date, p_account_id uuid, p_reference text default null, p_notes text default null) → uuid` | `collections` · `collection_allocations` · `money_movements` |
| 9 | `public.post_opening_balance(...)` | `(p_kind opening_balance_kind, p_effective_date date, p_account_id uuid default null, p_customer_id uuid default null, p_model_id uuid default null, p_quantity numeric default null, p_unit_cost numeric default null, p_amount numeric default null, p_notes text default null) → uuid` | `opening_balances` + (`money_movements` / `cutting_operations` وهمية + `ready_lots`) |
| 10 | `public.update_opening_balance(...)` | نفس (9) + `p_opening_balance_id uuid` | `opening_balances` |
| 11 | `public.delete_opening_balance(p_opening_balance_id uuid)` | `→ void` | `opening_balances` |
| 12 | `public.create_first_factory(p_name text)` | `→ uuid` | `factories` · `factory_memberships` |
| 13 | `public.handle_new_user()` | trigger على `auth.users` | `profiles` |
| 14 | `public.export_schema_ddl()` | `→ text` | قراءة |
| 15 | `public.post_sale_return(...)` | `(p_return_number text, p_sale_id uuid, p_return_date date, p_lines jsonb, p_notes text default null) → uuid` | `returns` · `return_lines` · `ready_lots` (إرجاع) |

**قواعد المرتجع (`post_sale_return`)**:
- `p_lines` = `[{sale_line_id, quantity}]`.
- يتحقق إن الكمية ≤ المباع − المرتجع سابقًا لنفس البند.
- يرجّع القطع لـ`ready_lots.remaining_pieces` **بس لو** الدفعة الأصلية موجودة و`remaining_pieces + qty <= original_pieces`؛ غير كده يرفض برسالة واضحة.
- `financial_credit_amount = quantity × sale_lines.unit_price`.
- رقم مستند فريد داخل المصنع، وإعادة المحاولة بنفس الرقم آمنة.
- **مفيش فلوس بتتحرك** — المرتجع قيد دائن على حساب العميل بس (الفلوس بترجع بالتحصيل بالسالب أو بتسوية، وده خارج النطاق دلوقتي).

---

## 3. الـviews الثمانية

```sql
-- 1) مخزون جاهز
create view v_ready_balances with (security_invoker = true) as
select r.factory_id, r.model_id, m.code as model_code, m.name as model_name,
       sum(r.remaining_pieces)::int as ready_pieces
from ready_lots r join models m on m.id = r.model_id
group by 1,2,3,4;

-- 2) تتبّع القصات — «كل قصة، كل عميل خد كام، ورجّع كام»
create view v_cutting_trace with (security_invoker = true) as
with sold as (
  select rl.cutting_operation_id, s.customer_id,
         sum(sra.quantity)::int as pieces_sold,
         sum(sra.quantity * sl.unit_price)::numeric(16,2) as amount_sold,
         min(s.sale_date) as first_sale, max(s.sale_date) as last_sale
  from ready_lots rl
  join sale_ready_allocations sra on sra.ready_lot_id = rl.id
  join sale_lines sl on sl.id = sra.sale_line_id
  join sales s on s.id = sl.sale_id
  group by 1,2),
returned as (
  select rl.cutting_operation_id, s.customer_id,
         sum(rln.quantity)::int as pieces_returned,
         sum(rln.financial_credit_amount)::numeric(16,2) as amount_returned
  from return_lines rln
  join returns r on r.id = rln.return_id
  join sales s on s.id = r.sale_id
  join sale_lines sl on sl.id = rln.sale_line_id
  join ready_lots rl on rl.id = rln.ready_lot_id
  group by 1,2)
select co.factory_id, co.id as cutting_id, co.document_number, co.cutting_date,
       co.actual_pieces, m.code as model_code, m.name as model_name,
       coalesce(sd.customer_id, rt.customer_id) as customer_id,
       coalesce(c.name, 'عميل غير مسجل') as customer_name,
       coalesce(sd.pieces_sold,0)      as pieces_sold,
       coalesce(sd.amount_sold,0)      as amount_sold,
       coalesce(rt.pieces_returned,0)  as pieces_returned,
       coalesce(rt.amount_returned,0)  as amount_returned,
       (coalesce(sd.pieces_sold,0) - coalesce(rt.pieces_returned,0)) as pieces_net,
       sd.first_sale, sd.last_sale,
       (select coalesce(sum(rl2.remaining_pieces),0)::int
          from ready_lots rl2 where rl2.cutting_operation_id = co.id) as pieces_remaining
from cutting_operations co
join models m on m.id = co.model_id
left join sold sd     on sd.cutting_operation_id = co.id
left join returned rt on rt.cutting_operation_id = co.id and rt.customer_id = sd.customer_id
left join customers c on c.id = coalesce(sd.customer_id, rt.customer_id)
where co.status = 'posted';

-- 3) أرصدة العملاء (المرتجع بيدخل كدائن)
create view v_customer_account_balances with (security_invoker = true) as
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
  select s.customer_id, sum(rln.financial_credit_amount)::numeric(16,2) as return_credits
  from return_lines rln join returns r on r.id = rln.return_id
  join sales s on s.id = r.sale_id where s.customer_id is not null group by 1)
select c.id as customer_id, c.code, c.name,
       coalesce(o.opening_receivable,0) as opening_receivable,
       coalesce(b.billed_sales,0)       as billed_sales,
       coalesce(p.collected,0)          as collected,
       coalesce(cr.return_credits,0)    as return_credits,
       (coalesce(o.opening_receivable,0) + coalesce(b.billed_sales,0)
        - coalesce(p.collected,0) - coalesce(cr.return_credits,0))::numeric(16,2) as amount_due
from customers c
left join opening o  on o.customer_id  = c.id
left join billed  b  on b.customer_id  = c.id
left join paid    p  on p.customer_id  = c.id
left join credits cr on cr.customer_id = c.id;

-- 4) كشف الحساب — نفس القديم + إصلاحان:
--    (أ) مدين البيع = COALESCE(il.agreed_line_total, il.line_total)   ⬅ باج التصفية
--    (ب) المرتجع rank=40: 'مرتجع عميل' · credit = financial_credit_amount
--    والأعمدة: customer_id, event_date, event_rank, source_created_at, event_type,
--              event_label, reference, notes, debit_amount, credit_amount, running_balance

-- 5) أرصدة الفواتير
create view v_invoice_balances with (security_invoker = true) as
select i.id as invoice_id, i.invoice_number, i.invoice_date, i.factory_id,
       s.customer_id, s.sale_kind,
       coalesce(sum(il.line_total),0)::numeric(16,2) as invoice_total,
       coalesce((select sum(ca.amount) from collection_allocations ca where ca.invoice_id = i.id),0)::numeric(16,2) as paid_total,
       (coalesce(sum(il.line_total),0) - coalesce((select sum(ca.amount) from collection_allocations ca where ca.invoice_id = i.id),0))::numeric(16,2) as outstanding_total
from invoices i join sales s on s.id = i.sale_id
left join invoice_lines il on il.invoice_id = i.id
group by 1,2,3,4,5,6;

-- 6) إجماليات الفواتير: invoice_id, invoice_number, invoice_date, customer_id, invoice_total, sale_kind

-- 7) تقرير المبيعات
create view v_sales_report with (security_invoker = true) as
select i.id as invoice_id, i.invoice_number, i.invoice_date, s.id as sale_id,
       s.customer_id, s.sale_kind,
       coalesce(sum(il.quantity),0)::int as pieces,
       coalesce(sum(coalesce(il.agreed_line_total, il.line_total)),0)::numeric(16,2) as sales_amount
from invoices i join sales s on s.id = i.sale_id
left join invoice_lines il on il.invoice_id = i.id
group by 1,2,3,4,5,6;

-- 8) أرصدة الخزنة
create view v_money_balances with (security_invoker = true) as
select a.id as account_id, a.name, a.kind,
       coalesce(sum(case when m.direction='in' then m.amount else -m.amount end),0)::numeric(16,2) as balance
from money_accounts a left join money_movements m on m.account_id = a.id
group by 1,2,3;
```

---

## 4. الملفات

| الملف | جديد/معاد استخدامه | الدور |
|---|---|---|
| `index.html` | **جديد** | `#app` · `#view` · تحميل supabase-js + الستايلات + الملفات |
| `shell.js` | **جديد** | العميل + الدخول + الملاحة + الراوتر + المساعدين + كاش المرجعيات |
| `cutting_lite.js` | **جديد** | شاشة القصة: موديل + عدد قطع + تاريخ + حفظ |
| `cuts_trace.js` | **جديد** | «القصات»: القائمة + توزيع القصة (خد كام / رجّع كام / متبقي) |
| `opening_lite.js` | **جديد** | الإعداد الافتتاحي (نقدية · بنك · رصيد عميل · جاهز) |
| `returns_lite.js` | **جديد** | المرتجع + **بيعرّف `window.openSaleDiscountReturn({invoiceId,onDone})`** عشان زرار «مرتجع» جوه الفاتورة المطبوعة يشتغل من غير تعديل `printing_v1.js` |
| `models_v1.js` | معاد استخدامه | الموديلات |
| `ready_v1.js` | معاد استخدامه | جاهز للبيع |
| `sales_v1.js` | معاد استخدامه | البيع + الفاتورة |
| `invoices_v1.js` | معاد استخدامه | الفواتير |
| `collections_v1.js` | معاد استخدامه | التحصيلات |
| `customer_v1.js` | معاد استخدامه | العملاء |
| `customer_accounts_v1.js` | معاد استخدامه | حساب العميل + التحصيل |
| `account_statements_v1.js` | معاد استخدامه (نسخة مُصلحة) | كشف الحساب |
| `printing_v1.js` | معاد استخدامه **بالكامل** | الفاتورة — نفس الشكل، وبلوك المرتجعات بيقرأ `returns`/`return_lines` زي القديم |
| الستايلات | معاد استخدامها | `styles.css` · `g7_pc_cohesion.css` · `cutting_v1.css` · `printing_v1.css` · `brand_v1.css` |

**`shell.js` لازم يعرّف**: `escapeHtml` · `money` · `moneyWithSign` · `qty` · `unitLabel` · `statCard(icon,label,value,meta)` · `table(headers,rows,empty)` · `fetchOne(table,select)` · `bindInnerNav()` · `clearReadCache()` · `renderRoute(push)` · `setStatus()` · `client`.

**⚠️ `opening_v1.js` مش هيتعاد استخدامه** — بيعتمد على `materials`/`suppliers`/`wip` (مش في النطاق).
**⚠️ `discount_return_v1.js` مش هيتعاد استخدامه** — بيعتمد على 10 جداول مش في النطاق. بدالها `returns_lite.js` + تعريف `window.openSaleDiscountReturn`.

---

## 5. ترتيب التنفيذ

1. **القاعدة**: enums → الجداول → الفهارس → `private.*` → trigger → RLS → الصلاحيات. **اختبار**: قراءة/كتابة كمستخدم، ورفض لغيره.
2. **`post_opening_balance` + `opening_lite.js`**. **اختبار**: رصيد جاهز 100 → `v_ready_balances`.
3. **`post_cut_to_ready` + `cutting_lite.js`**. **اختبار**: قصة 200 → دفعة 200 → سطر في `v_cutting_trace`.
4. **`sale_and_invoice_core` + `post_sale_and_invoice_v2`** + `sales_v1.js` + `printing_v1.js`. **اختبار**: 50×250 = 12,500 + الفاتورة مطابقة.
5. **`post_customer_collection_account`** + التحصيلات + كشف الحساب. **اختبار**: تحصيل 5,000 → رصيد 7,500.
6. **`post_sale_return` + `returns_lite.js`**. **اختبار**: مرتجع 10 → مخزون 160 · دائن 2,500 · رصيد 5,000 · الفاتورة فيها بلوك مرتجع.
7. **`v_cutting_trace` + `cuts_trace.js`**. **اختبار**: خد 50 · رجّع 10 · صافي 40 · متبقي 160.
8. **مراجعة الأداء**.
9. **قبول نهائي** بالسيناريو الكامل.

---

## 6. خطة الاختبار (بالأرقام)

| # | العملية | المتوقع |
|---|---|---|
| 1 | موديل `101` بسعر 250 | يظهر في الموديلات |
| 2 | قصة `CUT-001` · 200 قطعة | مخزون 200 · trace: 200 · متبقي 200 |
| 3 | بيع `INV-001` · 50 × 250 لـ«أحمد» | فاتورة 12,500 · مخزون 150 |
| 4 | تحصيل 5,000 | كشف: 12,500 − 5,000 = **7,500** |
| 5 | trace للقصة | أحمد: 50 · 12,500 · متبقي 150 |
| 6 | **مرتجع 10 قطع** (`RET-001`) | مخزون **160** · دائن **2,500** · رصيد أحمد **5,000** |
| 7 | trace بعد المرتجع | أحمد: خد 50 · رجّع 10 · صافي 40 · متبقي 160 |
| 8 | بيع 161 (أكتر من المتبقي) | **مرفوض** |
| 9 | مرتجع 41 (أكتر من الصافي المباع) | **مرفوض** |
| 10 | رقم قصة/فاتورة/مرتجع مكرر | **مرفوض** |
| 11 | تحصيل 8,000 (أكتر من الرصيد 5,000) | **مرفوض** |
| 12 | مستخدم مصنع تاني | **مش شايف** أي حاجة |
| 13 | الفاتورة المطبوعة | نفس شكل القديم + بلوك مرتجع |

---

## 7. الأداء — قواعد ملزمة

1. **استعلام واحد لكل شاشة** (view واحد أو RPC واحد).
2. **المرجعيات تتحمل مرة عند الدخول**: الموديلات · العملاء · الحسابات.
3. **الرئيسية**: صفر استعلام أو RPC واحد مجمّع.
4. **عرض تدريجي**: هيكل فورًا + مؤشر تحميل.
5. **ملفين للشاشات** بدل 31 ملف.
6. **كاش دقايق** للمرجعيات، مش 4 ثواني.
7. **أي شاشة تعدّي استعلامين = عيب تصميم.**

---

## 8. خارج النطاق

الشراء · الموردين · المخزن الخام · WIP · المواد · **الخصم** · المصروفات · عكس المستندات · تكاليف الموديل · تقارير الربح.

**المرتجع داخل النطاق** (بضاعة، مش فلوس) — بقرار المستخدم 22 ديسمبر.
