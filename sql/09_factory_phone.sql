-- 09 — رقم المصنع (يُطبع في سطر الاعتماد أسفل الفواتير)
-- الهدف: رقم واحد مسجّل في إعدادات المصنع، مش رقم ثابت في الكود.
alter table public.factories add column if not exists phone text;
comment on column public.factories.phone is 'رقم المصنع/واتساب — يظهر في سطر الاعتماد أسفل فاتورة A4 و80mm';
