-- قيم enum جديدة (لازم تتشغّل لوحدها قبل 10_payments.sql)
alter type public.money_account_kind add value if not exists 'cheque_under_collection';
alter type public.money_movement_source add value if not exists 'cheque_clearance';
