import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const SQL_DIR = '/workspace/lite/sql';
// بنطبّق الملف الواحد 00_apply_all.sql (نفس اللي هيتلصق في ساب سيت مرة واحدة)
const files = ['00_apply_all.sql'];

const db = new PGlite();
const results = [];
let failures = 0;
function ok(name, cond, detail = '') {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  → ' + detail : ''}`);
  if (!cond) failures++;
}
async function q(sql, params) { const r = await db.query(sql, params); return r.rows; }
async function one(sql, params) { const r = await q(sql, params); return r[0]; }
async function as(userId, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${userId}', false);`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
async function expectError(name, fn, needle) {
  try { await fn(); ok(name, false, 'اتنفذت وكان المفروض ترفض'); }
  catch (e) { const m = String(e.message || e); ok(name, !needle || m.includes(needle), m.split('\n')[0].slice(0,120)); }
}

// ---- auth shim ----
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
`);
for (const f of files) {
  const sql = fs.readFileSync(path.join(SQL_DIR, f), 'utf8');
  try { await db.exec(sql); }
  catch (e) { console.error(`❌ ${f}: ${e.message}`); process.exit(1); }
}
ok('الملفات الثمانية اتطبقت على Postgres حقيقي', true);

// ---- users ----
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users (id,email) values ('${A}','a@test'),('${B}','b@test');`);
ok('trigger الملف الشخصي شغال', (await q('select count(*)::int c from profiles')).at(0).c === 2);

await as(A, async () => { await q('select create_first_factory($1)', ['مصنع ريتاج']); });
await as(B, async () => { await q('select create_first_factory($1)', ['مصنع تاني']); });
const factoryA = (await one('select factory_id from factory_memberships where user_id=$1', [A])).factory_id;

// ---- 1) موديل ----
let modelId;
await as(A, async () => {
  modelId = (await one(`insert into models (factory_id, code, name, selling_price) values ($1,'101','عباية كلاسيك',250) returning id`, [factoryA])).id;
  ok('1) موديل 101 بسعر 250 اتسجل', !!modelId);
  const acct = await one(`insert into money_accounts (factory_id,name,kind) values ($1,'خزينة المصنع','cash') returning id`, [factoryA]);
  globalThis.accountId = acct.id;
  const cust = await one(`insert into customers (factory_id,code,name) values ($1,'C-001','أحمد') returning id`, [factoryA]);
  globalThis.customerId = cust.id;
});

// ---- 2) قصة 200 ----
await as(A, async () => {
  await q(`select post_cut_to_ready($1,$2,$3,$4,$5,$6)`, [modelId, '2026-12-23', 200, 'CUT-001', 0, null]);
  const ready = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  const trace = await one('select actual_pieces, pieces_remaining from v_cutting_trace where document_number=$1', ['CUT-001']);
  ok('2) قصة 200 → مخزون 200', Number(ready.ready_pieces) === 200, `ready=${ready.ready_pieces}`);
  ok('2b) trace: 200 · متبقي 200', Number(trace.actual_pieces) === 200 && Number(trace.pieces_remaining) === 200);
});

// ---- 3) بيع 50×250 ----
let invoiceId, saleId, saleLineId;
await as(A, async () => {
  const res = await one(`select post_sale_and_invoice_v2($1,$2,$3::jsonb,$4,$5,$6) r`,
    ['INV-001','2026-12-23', JSON.stringify([{ model_id: modelId, quantity: 50, unit_price: 250 }]), globalThis.customerId, null, null]);
  invoiceId = res.r.invoice_id; saleId = res.r.sale_id;
  const inv = await one('select invoice_total from v_invoice_balances where invoice_id=$1', [invoiceId]);
  const ready = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  saleLineId = (await one('select id from sale_lines where sale_id=$1', [saleId])).id;
  ok('3) فاتورة 50×250 = 12,500', Number(inv.invoice_total) === 12500, `total=${inv.invoice_total}`);
  ok('3b) المخزون بقى 150', Number(ready.ready_pieces) === 150, `ready=${ready.ready_pieces}`);
});

// ---- 4) تحصيل 5,000 ----
await as(A, async () => {
  await q(`select post_customer_collection_account($1,$2,$3,$4,$5,$6)`,
    [globalThis.customerId, 5000, '2026-12-23', globalThis.accountId, 'RCPT-1', null]);
  const bal = await one('select billed_sales, collected, amount_due from v_customer_account_balances where customer_id=$1', [globalThis.customerId]);
  const stmt = await one(`select running_balance from v_customer_account_statement where customer_id=$1 order by event_date desc, event_rank desc, source_created_at desc, source_id desc limit 1`, [globalThis.customerId]);
  ok('4) كشف الحساب: 12,500 − 5,000 = 7,500', Number(bal.amount_due) === 7500, `amount_due=${bal.amount_due}`);
  ok('4b) آخر رصيد في الكشف = 7,500', Number(stmt.running_balance) === 7500, `running=${stmt.running_balance}`);
  const inv = await one('select paid_total, collected_total, outstanding_total from v_invoice_balances where invoice_id=$1', [invoiceId]);
  ok('4c) الفاتورة: مدفوع 5,000 · متبقي 7,500',
     Number(inv.paid_total) === 5000 && Number(inv.collected_total) === 5000 && Number(inv.outstanding_total) === 7500);
});

// ---- 5) trace بعد البيع ----
await as(A, async () => {
  const t = await one(`select pieces_sold, amount_sold, pieces_remaining from v_cutting_trace where document_number='CUT-001' and customer_name='أحمد'`);
  ok('5) trace: أحمد 50 · 12,500 · متبقي 150',
     Number(t.pieces_sold) === 50 && Number(t.amount_sold) === 12500 && Number(t.pieces_remaining) === 150,
     `${t.pieces_sold}/${t.amount_sold}/${t.pieces_remaining}`);
});

// ---- 6) مرتجع 10 ----
await as(A, async () => {
  await q(`select post_sale_return($1,$2,$3,$4::jsonb,$5)`,
    ['RET-001', saleId, '2026-12-23', JSON.stringify([{ sale_line_id: saleLineId, quantity: 10 }]), null]);
  const ready = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  const bal = await one('select return_credits, amount_due from v_customer_account_balances where customer_id=$1', [globalThis.customerId]);
  ok('6) مرتجع 10 → مخزون 160', Number(ready.ready_pieces) === 160, `ready=${ready.ready_pieces}`);
  ok('6b) دائن 2,500 · رصيد أحمد 5,000',
     Number(bal.return_credits) === 2500 && Number(bal.amount_due) === 5000, `${bal.return_credits}/${bal.amount_due}`);
});

// ---- 7) trace بعد المرتجع ----
await as(A, async () => {
  const t = await one(`select pieces_sold, pieces_returned, pieces_net, pieces_remaining from v_cutting_trace where document_number='CUT-001' and customer_name='أحمد'`);
  ok('7) trace: خد 50 · رجّع 10 · صافي 40 · متبقي 160',
     Number(t.pieces_sold) === 50 && Number(t.pieces_returned) === 10 &&
     Number(t.pieces_net) === 40 && Number(t.pieces_remaining) === 160,
     `${t.pieces_sold}/${t.pieces_returned}/${t.pieces_net}/${t.pieces_remaining}`);
});

// ---- 8) بيع 161 ----
await as(A, async () => {
  await expectError('8) بيع 161 مرفوض', () => q(`select post_sale_and_invoice_v2($1,$2,$3::jsonb,$4,$5,$6)`,
    ['INV-002','2026-12-23', JSON.stringify([{ model_id: modelId, quantity: 161, unit_price: 250 }]), globalThis.customerId, null, null]), 'أكبر من المتاح');
});

// ---- 9) مرتجع 41 ----
await as(A, async () => {
  await expectError('9) مرتجع 41 مرفوض', () => q(`select post_sale_return($1,$2,$3,$4::jsonb,$5)`,
    ['RET-002', saleId, '2026-12-23', JSON.stringify([{ sale_line_id: saleLineId, quantity: 41 }]), null]), 'أكبر من الصافي المباع');
});

// ---- 10) أرقام مكررة ----
await as(A, async () => {
  await expectError('10) قصة بنفس الرقم وبيانات مختلفة مرفوضة', () => q(`select post_cut_to_ready($1,$2,$3,$4,$5,$6)`,
    [modelId, '2026-12-24', 50, 'CUT-001', 0, null]), 'مستخدم بالفعل');
  const again = await one(`select post_cut_to_ready($1,$2,$3,$4,$5,$6) r`, [modelId, '2026-12-23', 200, 'CUT-001', 0, null]);
  const cnt = await one(`select count(*)::int c from cutting_operations where document_number='CUT-001'`);
  ok('10b) نفس الطلب بنفس الرقم = نفس المستند بدون تكرار', cnt.c === 1 && !!again.r);
  await expectError('10c) فاتورة بنفس الرقم مرفوضة', () => q(`select post_sale_and_invoice_v2($1,$2,$3::jsonb,$4,$5,$6)`,
    ['INV-001','2026-12-23', JSON.stringify([{ model_id: modelId, quantity: 5, unit_price: 250 }]), globalThis.customerId, null, null]), 'مستخدم بالفعل');
});

// ---- 11) تحصيل 8,000 ----
await as(A, async () => {
  await expectError('11) تحصيل 8,000 مرفوض (المستحق 5,000)', () => q(`select post_customer_collection_account($1,$2,$3,$4,$5,$6)`,
    [globalThis.customerId, 8000, '2026-12-23', globalThis.accountId, null, null]), 'أكبر من رصيد العميل');
});

// ---- 12) عزل المصنع التاني ----
await as(B, async () => {
  const rows = await q('select * from models');
  const custs = await q('select * from customers');
  const invs = await q('select * from invoices');
  const ready = await q('select * from v_ready_balances');
  const trace = await q('select * from v_cutting_trace');
  ok('12) مستخدم مصنع تاني مش شايف أي حاجة',
     rows.length === 0 && custs.length === 0 && invs.length === 0 && ready.length === 0 && trace.length === 0,
     `models=${rows.length} customers=${custs.length} invoices=${invs.length}`);
  await expectError('12b) مش قادر يكتب في مصنع غيره', () => q(`insert into models (factory_id,code,name) values ($1,'X','X')`, [factoryA]), 'غير مسموح');
});

// ---- 13) بيانات الفاتورة المطبوعة ----
await as(A, async () => {
  const inv = await one('select * from invoices where id=$1', [invoiceId]);
  const bal = await one('select * from v_invoice_balances where invoice_id=$1', [invoiceId]);
  const lines = await q('select model_id,quantity,unit_price,line_total,agreed_line_total from invoice_lines where invoice_id=$1', [invoiceId]);
  const sale = await one('select customer_id,external_customer_name,notes from sales where id=$1', [inv.sale_id]);
  const rets = await q('select id,return_number,return_date,notes from returns where sale_id=$1', [inv.sale_id]);
  const rls = await q('select return_id,quantity,financial_credit_amount from return_lines');
  ok('13) كل اللي الفاتورة المطبوعة بتقراه موجود',
     !!inv.invoice_number && bal.invoice_total !== undefined && bal.collected_total !== undefined &&
     lines.length === 1 && !!sale && rets.length === 1 && rls.length === 1,
     `lines=${lines.length} returns=${rets.length} return_lines=${rls.length}`);
});

// ---- إضافات: الإعداد الافتتاحي والخزنة ----
await as(A, async () => {
  await q(`select post_opening_balance('ready',$1,$2,$3,$4,$5,$6,$7,$8)`,
    ['2026-12-01', null, null, modelId, 100, 120, null, 'رصيد افتتاحي']);
  const ready = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  ok('+) رصيد افتتاحي جاهز 100 → المخزون 260', Number(ready.ready_pieces) === 260, `ready=${ready.ready_pieces}`);
  await q(`select post_opening_balance('cash',$1,$2,$3,$4,$5,$6,$7,$8)`,
    ['2026-12-01', globalThis.accountId, null, null, null, null, 50000, null]);
  const money = await one('select balance from v_money_balances where account_id=$1', [globalThis.accountId]);
  ok('+) الخزنة: 50,000 افتتاحي + 5,000 تحصيل = 55,000', Number(money.balance) === 55000, `balance=${money.balance}`);
  const ob = await one(`select id from opening_balances where kind='ready'`);
  const upd = await q(`select update_opening_balance($1,'ready',$2,$3,$4,$5,$6,$7,$8,$9)`,
    [ob.id,'2026-12-01',null,null,modelId,100,120,null,null]);
  ok('+) تعديل رصيد جاهز لسه مااتجرش مسموح', upd.length === 1);
  // نبيع 200: يستهلك 160 من قصة CUT-001 و40 من دفعة الرصيد الافتتاحي
  await q(`select post_sale_and_invoice_v2($1,$2,$3::jsonb,$4,$5,$6)`,
    ['INV-003','2026-12-23', JSON.stringify([{ model_id: modelId, quantity: 200, unit_price: 250 }]), globalThis.customerId, null, null]);
  const lots = await q(`select original_pieces, remaining_pieces from ready_lots where model_id=$1 order by created_at`, [modelId]);
  ok('+) التوزيع اشتغل على أقدم دفعة الأول',
     lots.some(l => Number(l.remaining_pieces) === 0) && lots.some(l => Number(l.remaining_pieces) === 60),
     lots.map(l => `${l.remaining_pieces}/${l.original_pieces}`).join(' , '));
  await expectError('+) تعديل رصيد جاهز اتُّجر مرفوض', () => q(`select update_opening_balance($1,'ready',$2,$3,$4,$5,$6,$7,$8,$9)`,
    [ob.id,'2026-12-01',null,null,modelId,100,120,null,null]), 'اتُّجر');
});

// ---- مرتجع الموديل (مستقل عن الفاتورة) ----
await as(A, async () => {
  const before = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  const dueBefore = await one('select amount_due from v_customer_account_balances where customer_id=$1', [globalThis.customerId]);
  await q(`select post_model_return($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    ['MRET-001', globalThis.customerId, modelId, 5, 250, '2026-12-23', 'resellable', 'مقاس غلط', null]);
  const after = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  const dueAfter = await one('select amount_due from v_customer_account_balances where customer_id=$1', [globalThis.customerId]);
  ok('M1) مرتجع موديل 5 قطع صالحة → المخزون +5',
     Number(after.ready_pieces) === Number(before.ready_pieces) + 5, `${before.ready_pieces} → ${after.ready_pieces}`);
  ok('M2) ورصيد العميل نقص 1,250',
     Number(dueAfter.amount_due) === Number(dueBefore.amount_due) - 1250, `${dueBefore.amount_due} → ${dueAfter.amount_due}`);

  const before2 = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  await q(`select post_model_return($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    ['MRET-002', globalThis.customerId, modelId, 3, 250, '2026-12-23', 'damaged', 'تالف', null]);
  const after2 = await one('select ready_pieces from v_ready_balances where model_id=$1', [modelId]);
  ok('M3) مرتجع تالف → المخزون مااتغيرش', Number(after2.ready_pieces) === Number(before2.ready_pieces),
     `${before2.ready_pieces} → ${after2.ready_pieces}`);

  const act = await one('select last_cut_date, last_sale_date, last_return_date, returns_count, pieces_sold from v_model_activity where model_id=$1', [modelId]);
  ok('M4) نشاط الموديل: آخر قص/بيع/مرتجع وعدد المرتجعات',
     !!act.last_cut_date && !!act.last_sale_date && !!act.last_return_date && Number(act.returns_count) >= 3,
     `cut=${act.last_cut_date} sale=${act.last_sale_date} ret=${act.last_return_date} count=${act.returns_count}`);

  const again = await one(`select post_model_return($1,$2,$3,$4,$5,$6,$7,$8,$9) r`,
    ['MRET-001', globalThis.customerId, modelId, 5, 250, '2026-12-23', 'resellable', 'مقاس غلط', null]);
  const cnt = await one(`select count(*)::int c from returns where return_number='MRET-001'`);
  ok('M5) نفس الطلب بنفس الرقم = نفس المستند', cnt.c === 1 && !!again.r);

  await expectError('M6) رقم مرتجع مكرر ببيانات مختلفة مرفوض', () => q(`select post_model_return($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    ['MRET-001', globalThis.customerId, modelId, 9, 250, '2026-12-23', 'resellable', null, null]), 'مستخدم بالفعل');

  // مرتجع أكبر من المباع مسموح (بضاعة راجعة من فترة سابقة) — قاعدة مقصودة
  const okBig = await one(`select post_model_return($1,$2,$3,$4,$5,$6,$7,$8,$9) r`,
    ['MRET-003', globalThis.customerId, modelId, 30, 240, '2026-12-23', 'resellable', 'بضاعة قديمة', null]);
  ok('M7) مرتجع أكبر من المباع مسموح (بدون سقف)', !!okBig.r);

  const linked = await q(`select id, customer_id, model_id, quantity, unit_price, credit_amount, condition, sale_id from returns where return_number in ('MRET-001','MRET-002')`);
  ok('M8) كل حقول المرتجع متسجلة', linked.length === 2 && linked.every((r) => r.customer_id && r.model_id && Number(r.quantity) > 0 && r.credit_amount !== null && r.condition),
     linked.map((r) => `${r.quantity}×${r.unit_price}=${r.credit_amount}/${r.condition}`).join(' , '));
});

console.log(results.join('\n'));
console.log(`\n${failures === 0 ? '✅ كل السيناريوهات نجحت' : '❌ فيه ' + failures + ' فشل'} (${results.length} فحص)`);
process.exit(failures === 0 ? 0 : 1);
