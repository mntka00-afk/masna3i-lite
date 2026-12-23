# مصنعي — لايت

نظام إدارة مصنع عباية، نسخة مختصرة: **19 جدول · 15 دالة (10 عامة + 5 private) · 8 views · 10 شاشات**.
البيع من المخزون الجاهز بس، والقص بيدخّل قطع جاهزة، والمرتجع بيرجّع بضاعة ويسجّل دائن على العميل.
**التكلفة صفر → الربح مش معروض في أي شاشة.**

الخطة الكاملة في [`PLAN_lite.md`](./PLAN_lite.md). الاختلافات عن الخطة في [`docs/DEVIATIONS.md`](./docs/DEVIATIONS.md).

## التشغيل — خطوة واحدة

1. افتح مشروع ساب سيت **masna3i-lite** (`gxzktpjojmrgedtpulrs`) → **SQL Editor**.
2. الصق **`sql/00_apply_all.sql`** مرة واحدة (53 كيلو · الملفات الثمانية مدموجين بالترتيب).

   لو حبيت ملف ورا ملف، الترتيب: `01_enums` → `02_tables` → `03_indexes` → `04_private` → `05_functions_a` → `05_functions_b` → `06_views` → `07_rls`.
   كل ملف آمن التكرار (لو شغّلته مرتين مش هيبوظ حاجة)، ومفيش `DROP` لأي جدول.
3. Authentication → Users → **Add user** (إيميل + باسورد). أول دخول للتطبيق هيسأل اسم المصنع ويعمله.
4. Settings → API: الـpublishable key الحالي متسجل بالفعل في `shell.js` (`SUPABASE_URL` و `SUPABASE_PUBLISHABLE_KEY`).

## الملفات

| ملف | إيه ده |
|---|---|
| `sql/` | كل الـDDL والدوال والـviews والصلاحيات، مرتبة |
| `shell.js` | العميل + الدخول + الملاحة + المساعدين + كاش المرجعيات |
| `cutting_lite.js` | شاشة القص: موديل + قطع + تاريخ |
| `cuts_trace.js` | القصات: كل قصة، كل عميل خد كام ورجّع كام |
| `opening_lite.js` | الإعداد الافتتاحي: نقدية · بنك · رصيد عميل · بضاعة جاهزة |
| `returns_lite.js` | المرتجع + `window.openSaleDiscountReturn` اللي زرار «مرتجع» جوه الفاتورة بيستخدمه |
| `models_v1.js` · `ready_v1.js` · `sales_v1.js` · `invoices_v1.js` · `collections_v1.js` · `customer_v1.js` · `customer_accounts_v1.js` · `account_statements_v1.js` · `printing_v1.js` | الشاشات القديمة زي ما هي (الباتشات في `docs/DEVIATIONS.md`) |
| `styles.css` · `g7_pc_cohesion.css` · `cutting_v1.css` · `printing_v1.css` · `brand_v1.css` · `mobile_v1.css` | الستايلات |

## الاختبارات

الاختبارات بتشتغل محليًا على **Postgres حقيقي** (PGlite في WASM) + **jsdom** للواجهة:

```bash
npm install
npm test          # 60 فحص: 28 سيناريو SQL · 11 تطابق كود/قاعدة · 21 شاشة
npm run test:sql  # 28 فحص على القاعدة
npm run test:ui   # 21 فحص على الشاشات والفاتورة المطبوعة
```

`tests/sql.mjs` بيطبّق الـ8 ملفات على قاعدة فاضية وبيشغّل الـ13 سيناريو بالأرقام (بيع 50×250 = 12,500 · تحصيل 5,000 → 7,500 · مرتجع 10 → مخزون 160 ورصيد 5,000 · رفض بيع 161 · رفض مرتجع 41 · رفض تحصيل 8,000 · عزل مصنع تاني…).
`tests/frontend.mjs` بيرسم الـ10 شاشات والفاتورة المطبوعة بعميل مزيّف وبيتأكد إن بلوك المرتجع ظاهر فيها.
`tests/schema.mjs` بيتأكد إن كل جدول/عمود/RPC الواجهة بتستخدمه موجود فعلًا في القاعدة.

## النشر

مفيش ملف workflow في الريبو (توكن الـpush ماعندوش صلاحية `workflow`).
تفعيل Pages مرة واحدة: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)`**.
`index.html` في الجذر، فالموقع بيطلع على `https://mntka00-afk.github.io/masna3i-lite/`.

## الحالة (23 ديسمبر 2026)

- **القاعدة مطبّقة ومتحقّق منها** على مشروع `gxzktpjojmrgedtpulrs`: 19 جدول · 15 دالة (10 عامة + 5 private) · 8 views · 6 enums · RLS مفعّل على 19/19 · 65 policy · 8/8 views بـ`security_invoker` · trigger `on_auth_user_created` شغال (مستخدم جديد → صف في `profiles`).
- **الموقع شغّال**: https://mntka00-afk.github.io/masna3i-lite/ (Pages من فرع `main`).
- **مفيش مستخدمين ولا بيانات في المشروع** — أول مستخدم يتعمل من Authentication → Users، وأول دخول يسأل على اسم المصنع.
- ملاحظة إدارية: حذف مصنع فيه بيانات لازم بترتيب (الجداول المرجعية مش كلها `on delete cascade`)؛ العضوية بس بتتشال تلقائيًا مع المصنع أو مع المستخدم.

## التسجيل والدخول

- شاشة الدخول فيها **«إنشاء حساب جديد»**: إيميل + باسورد + تأكيد، وبعد التسجيل بيدخل على «الإعداد الأول للمصنع» على طول.
- إعدادات المشروع: Email signups **مفعّل** · **تأكيد الإيميل مقفول** (`mailer_autoconfirm = true`) عشان التسجيل مايقفش على إيميل، و`site_url` = لينك الموقع و`uri_allow_list` فيه نفس اللينك.
  لو حبيت ترجّع تأكيد الإيميل: لازم SMTP مخصص الأول (SMTP الافتراضي على الخطة المجانية بيبعت لأعضاء المشروع بس).
