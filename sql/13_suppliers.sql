-- 13 — حسابات الموردين: دفتر فلوس بسيط (إضافة / دفعة) + كشف حساب + عكس مرقّم
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references public.factories(id) on delete cascade,
  code text,
  name text not null,
  phone text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists suppliers_factory_idx on public.suppliers (factory_id);

create table if not exists public.supplier_movements (
  id uuid primary key default gen_random_uuid(),
  factory_id uuid not null references public.factories(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  movement_date date not null default current_date,
  kind text not null check (kind in ('charge','payment')),
  amount numeric(16,2) not null check (amount > 0),
  description text,
  account_id uuid references public.money_accounts(id),
  payment_method text check (payment_method in ('cash','cheque')),
  document_number text,
  reversal_of_id uuid references public.supplier_movements(id),
  created_at timestamptz not null default now()
);
create index if not exists supplier_movements_supplier_idx on public.supplier_movements (supplier_id, movement_date);

alter table public.suppliers enable row level security;
alter table public.supplier_movements enable row level security;

drop policy if exists suppliers_rw on public.suppliers;
create policy suppliers_rw on public.suppliers for all to authenticated
  using (factory_id = private.current_factory_id() and private.is_factory_member(factory_id))
  with check (factory_id = private.current_factory_id() and private.is_factory_member(factory_id));

drop policy if exists supplier_movements_rw on public.supplier_movements;
create policy supplier_movements_rw on public.supplier_movements for all to authenticated
  using (factory_id = private.current_factory_id() and private.is_factory_member(factory_id))
  with check (factory_id = private.current_factory_id() and private.is_factory_member(factory_id));

grant select, insert, update on public.suppliers to authenticated;
grant select, insert on public.supplier_movements to authenticated;
revoke all on public.suppliers from anon;
revoke all on public.supplier_movements from anon;

-- أرصدة الموردين
create or replace view public.v_supplier_balances
with (security_invoker = true) as
select s.id as supplier_id, s.factory_id, s.code, s.name, s.phone, s.active,
       coalesce(sum(case when m.kind = 'charge' and m.reversal_of_id is null then m.amount
                         when m.kind = 'charge' and m.reversal_of_id is not null then -m.amount else 0 end), 0)::numeric(16,2) as charges,
       coalesce(sum(case when m.kind = 'payment' and m.reversal_of_id is null then m.amount
                         when m.kind = 'payment' and m.reversal_of_id is not null then -m.amount else 0 end), 0)::numeric(16,2) as payments,
       (coalesce(sum(case when m.kind = 'charge' and m.reversal_of_id is null then m.amount
                          when m.kind = 'charge' and m.reversal_of_id is not null then -m.amount else 0 end), 0)
        - coalesce(sum(case when m.kind = 'payment' and m.reversal_of_id is null then m.amount
                            when m.kind = 'payment' and m.reversal_of_id is not null then -m.amount else 0 end), 0))::numeric(16,2) as balance
from public.suppliers s
left join public.supplier_movements m on m.supplier_id = s.id
group by s.id, s.factory_id, s.code, s.name, s.phone, s.active;

-- كشف حساب مع رصيد بعد كل حركة
create or replace view public.v_supplier_statement
with (security_invoker = true) as
select m.id, m.factory_id, m.supplier_id, m.movement_date, m.kind, m.amount, m.description,
       m.document_number, m.reversal_of_id, m.account_id, m.payment_method, m.created_at,
       sum(case when m.kind = 'charge'
                 then (case when m.reversal_of_id is null then m.amount else -m.amount end)
                 else (case when m.reversal_of_id is null then -m.amount else m.amount end) end)
         over (partition by m.supplier_id order by m.movement_date, m.created_at, m.id
               rows between unbounded preceding and current row)::numeric(16,2) as running_balance
from public.supplier_movements m;

-- إضافة مورد
create or replace function public.post_supplier(p_name text, p_code text default null, p_phone text default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_factory uuid := private.current_factory_id(); v_id uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  if coalesce(btrim(p_name),'') = '' then raise exception 'اسم المورد مطلوب'; end if;
  insert into public.suppliers (factory_id, code, name, phone, notes)
  values (v_factory, nullif(btrim(coalesce(p_code,'')),''), btrim(p_name), nullif(btrim(coalesce(p_phone,'')),''), nullif(btrim(coalesce(p_notes,'')),''))
  returning id into v_id;
  return v_id;
end $function$;

-- حركة مورد: إضافة (مستحق) أو دفعة (تخرج من الخزنة)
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
      v_acc := private.ensure_cheque_account();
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

-- عكس حركة مورد بمستند مرقّم (مش تعديل صامت)
create or replace function public.reverse_supplier_movement(p_movement_id uuid, p_reason text default null, p_reverse_date date default current_date)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_m record; v_id uuid; v_count int; v_doc text;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  select * into v_m from public.supplier_movements where id = p_movement_id and factory_id = v_factory;
  if v_m.id is null then raise exception 'الحركة غير موجودة'; end if;
  if v_m.reversal_of_id is not null then raise exception 'الحركة دي مستند عكس أصلًا'; end if;
  if exists (select 1 from public.supplier_movements where reversal_of_id = p_movement_id) then
    raise exception 'الحركة دي اتعكست قبل كده';
  end if;

  select count(*) + 1 into v_count from public.supplier_movements where factory_id = v_factory;
  v_doc := 'SREV-' || lpad(v_count::text, 4, '0');

  insert into public.supplier_movements (factory_id, supplier_id, movement_date, kind, amount, description,
                                         account_id, payment_method, document_number, reversal_of_id)
  values (v_factory, v_m.supplier_id, p_reverse_date, v_m.kind, v_m.amount,
          'عكس ' || coalesce(v_m.document_number, '') || coalesce(' — ' || nullif(btrim(coalesce(p_reason,'')),''), ''),
          v_m.account_id, v_m.payment_method, v_doc, v_m.id)
  returning id into v_id;

  if v_m.kind = 'payment' and v_m.account_id is not null then
    insert into public.money_movements (factory_id, account_id, direction, amount, source_type, source_id,
                                        movement_date, reference, notes)
    values (v_factory, v_m.account_id, 'in', v_m.amount, 'adjustment', v_id, p_reverse_date, v_doc, 'عكس دفعة مورد');
  end if;

  return v_id;
end $function$;

grant execute on function public.post_supplier(text, text, text, text) to authenticated;
grant execute on function public.post_supplier_movement(uuid, text, numeric, date, text, uuid, text) to authenticated;
grant execute on function public.reverse_supplier_movement(uuid, text, date) to authenticated;
