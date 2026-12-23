-- 11 — تعليم الشيك كمتحصّل + تحديث دالة التحصيل
alter table public.collections
  add column if not exists cheque_cleared_at timestamptz;

create or replace function public.post_cheque_clearance(
  p_collection_id uuid,
  p_clearance_date date default current_date
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_factory uuid := private.current_factory_id();
  v_coll record;
  v_cash uuid;
begin
  if v_factory is null then raise exception 'لا يوجد مصنع مرتبط بالحساب' using errcode='42501'; end if;
  select * into v_coll from public.collections
   where id = p_collection_id and factory_id = v_factory and reversal_of_id is null;
  if v_coll.id is null then raise exception 'التحصيل غير موجود'; end if;
  if coalesce(v_coll.payment_method, 'cash') <> 'cheque' then
    raise exception 'التحصيل ده مش شيك';
  end if;
  if v_coll.cheque_cleared_at is not null then
    raise exception 'الشيك ده اتحصّل قبل كده';
  end if;

  select id into v_cash from public.money_accounts
   where factory_id = v_factory and kind = 'cash' and active order by created_at limit 1;
  if v_cash is null then raise exception 'مفيش حساب خزنة نشط'; end if;

  insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                      source_id, movement_date, reference, notes)
  values (v_factory, v_coll.account_id, 'out', v_coll.amount, 'cheque_clearance',
          p_collection_id, p_clearance_date, v_coll.reference, 'تحصيل شيك — خروج من شيكات تحت التحصيل');
  insert into public.money_movements (factory_id, account_id, direction, amount, source_type,
                                      source_id, movement_date, reference, notes)
  values (v_factory, v_cash, 'in', v_coll.amount, 'cheque_clearance',
          p_collection_id, p_clearance_date, v_coll.reference, 'تحصيل شيك — دخول الخزنة');

  update public.collections set cheque_cleared_at = now() where id = p_collection_id;

  return jsonb_build_object('collection_id', p_collection_id, 'amount', v_coll.amount,
                            'cash_account_id', v_cash, 'cleared_on', p_clearance_date);
end $function$;

grant execute on function public.post_cheque_clearance(uuid, date) to authenticated;
