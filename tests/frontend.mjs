/* مصنعي لايت — فحص الواجهة محليًا (jsdom + عميل سوبابيز مزيّف)
   بيتأكد إن كل شاشة بتترسم من غير أخطاء، وإن الفاتورة المطبوعة فيها بلوك المرتجع. */
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/lite';
const SCRIPTS = ['shell.js','models_v1.js','ready_v1.js','sales_v1.js','invoices_v1.js','collections_v1.js',
  'customer_v1.js','customer_accounts_v1.js','account_statements_v1.js','printing_v1.js',
  'cutting_lite.js','cuts_trace.js','opening_lite.js','returns_lite.js','screens_list.js'];

const DATA = {
  factory_memberships: [{ factory_id: 'f1', user_id: 'u1', role: 'owner', active: true }],
  factories: [{ id: 'f1', name: 'ريتاج', active: true }],
  models: [{ id: 'm1', code: '101', name: 'عباية كلاسيك', selling_price: 250, active: true }],
  customers: [{ id: 'c1', code: 'C-001', name: 'أحمد', phone: '0100', address: 'القاهرة', active: true }],
  money_accounts: [{ id: 'a1', name: 'خزينة المصنع', kind: 'cash', active: true }],
  v_ready_balances: [{ factory_id: 'f1', model_id: 'm1', model_code: '101', model_name: 'عباية كلاسيك', ready_pieces: 160 }],
  v_invoice_totals: [{ invoice_id: 'inv1', invoice_number: 'INV-001', invoice_date: '2026-12-23', customer_id: 'c1', invoice_total: 12500 }],
  v_invoice_balances: [{ invoice_id: 'inv1', invoice_number: 'INV-001', invoice_date: '2026-12-23', factory_id: 'f1', customer_id: 'c1', sale_id: 'sale1', sale_kind: 'normal_sale', invoice_total: 12500, paid_total: 5000, collected_total: 5000, return_credit: 2500, outstanding_total: 5000 }],
  invoices: [{ id: 'inv1', sale_id: 'sale1', invoice_number: 'INV-001', invoice_date: '2026-12-23', agreed_total: null }],
  invoice_lines: [{ id: 'il1', invoice_id: 'inv1', model_id: 'm1', quantity: 50, unit_price: 250, line_total: 12500, agreed_line_total: null }],
  sales: [{ id: 'sale1', customer_id: 'c1', external_customer_name: null, notes: null, sale_kind: 'normal_sale' }],
  sale_lines: [{ id: 'sl1', sale_id: 'sale1', model_id: 'm1', quantity: 50, unit_price: 250 }],
  returns: [{ id: 'ret1', sale_id: 'sale1', customer_id: 'c1', model_id: 'm1', return_number: 'RET-001', return_date: '2026-12-23', quantity: 10, unit_price: 250, credit_amount: 2500, condition: 'resellable', reason: 'مقاس غلط', notes: 'مقاس غلط', return_lines: [{ sale_line_id: 'sl1', quantity: 10, financial_credit_amount: 2500 }] }],
  v_model_activity: [{ factory_id: 'f1', model_id: 'm1', code: '101', name: 'عباية كلاسيك', active: true, selling_price: 250, last_cut_date: '2026-12-22', last_sale_date: '2026-12-23', last_return_date: '2026-12-23', returns_count: 1, pieces_sold: 50, last_activity_date: '2026-12-23' }],
  v_customer_model_last_price: [{ customer_id: 'c1', model_id: 'm1', last_price: 250, last_sale_date: '2026-12-23' }],
  return_lines: [{ return_id: 'ret1', sale_line_id: 'sl1', quantity: 10, financial_credit_amount: 2500 }],
  collections: [{ id: 'col1', collection_date: '2026-12-23', account_id: 'a1', amount: 5000, reference: 'RCPT-1', created_at: '2026-12-23T10:00:00Z', reversal_of_id: null }],
  v_customer_account_balances: [{ customer_id: 'c1', code: 'C-001', name: 'أحمد', opening_receivable: 0, billed_sales: 12500, collected: 5000, return_credits: 2500, amount_due: 5000, customer_credit: 0 }],
  v_customer_account_statement: [
    { customer_id: 'c1', event_date: '2026-12-23', event_rank: 20, event_type: 'sale', event_label: 'بيع', reference: 'INV-001', notes: null, debit_amount: 12500, credit_amount: 0, running_balance: 12500 },
    { customer_id: 'c1', event_date: '2026-12-23', event_rank: 30, event_type: 'collection', event_label: 'تحصيل', reference: 'RCPT-1', notes: null, debit_amount: 0, credit_amount: 5000, running_balance: 7500 },
    { customer_id: 'c1', event_date: '2026-12-23', event_rank: 40, event_type: 'return', event_label: 'مرتجع عميل', reference: 'RET-001', notes: null, debit_amount: 0, credit_amount: 2500, running_balance: 5000 },
  ],
  v_cutting_trace: [{ factory_id: 'f1', cutting_id: 'cut1', document_number: 'CUT-001', cutting_date: '2026-12-22', actual_pieces: 200, model_code: '101', model_name: 'عباية كلاسيك', customer_id: 'c1', customer_name: 'أحمد', pieces_sold: 50, amount_sold: 12500, pieces_returned: 10, amount_returned: 2500, pieces_net: 40, pieces_remaining: 160, first_sale: '2026-12-23', last_sale: '2026-12-23' }],
  v_money_balances: [{ account_id: 'a1', name: 'خزينة المصنع', kind: 'cash', active: true, balance: 55000 }],
  v_supplier_balances: [{ supplier_id: 'sp1', code: 'SUP-1', name: 'مورد القماش', phone: null, charges: 5000, payments: 3000, balance: 2000, active: true }],
  v_supplier_statement: [],
  suppliers: [{ id: 'sp1', code: 'SUP-1', name: 'مورد القماش', active: true }],
  supplier_movements: [],
  opening_balances: [{ id: 'ob1', kind: 'cash', effective_date: '2026-12-01', account_id: 'a1', customer_id: null, model_id: null, quantity: null, unit_cost: null, amount: 50000, notes: null }],
  v_opening_balances: [{ id: 'ob1', kind: 'cash', effective_date: '2026-12-01', account_id: 'a1', customer_id: null, model_id: null, supplier_id: null, quantity: null, unit_cost: null, amount: 50000, notes: null }],
  profiles: [{ id: 'u1', full_name: null, phone: null }],
};

function fakeClient(log, session) {
  const builder = (table) => {
    const rows = DATA[table] ?? [];
    const b = {
      _rows: rows,
      select() { return b; }, eq() { return b; }, neq() { return b; }, gt() { return b; }, in() { return b; },
      or() { return b; }, gte() { return b; }, lte() { return b; }, ilike() { return b; },
      order() { return b; }, limit() { return b; }, update() { log.push(`update:${table}`); return b; },
      insert() { log.push(`insert:${table}`); return b; }, delete() { return b; },
      single() { return Promise.resolve({ data: b._rows[0] ?? null, error: null }); },
      then(res, rej) { return Promise.resolve({ data: b._rows, error: null }).then(res, rej); },
    };
    return b;
  };
  return {
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async () => ({ error: null }),
      signOut: async () => ({}),
      updateUser: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ error: null }),
      exchangeCodeForSession: async () => ({}),
      onAuthStateChange: () => ({}),
    },
    from: (table) => builder(table),
    rpc: async (name, args) => { log.push(`rpc:${name}:${JSON.stringify(args)}`); return { data: { invoice_id: 'inv1', sale_id: 'sale1' }, error: null }; },
  };
}

const results = [];
let failures = 0;
const ok = (name, cond, detail = '') => { results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  → ' + detail : ''}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(withSession = true) {
  const errors = [];
  const dom = new JSDOM('<!doctype html><html dir="rtl"><body><main id="app"></main></body></html>', { url: 'https://mntka00-afk.github.io/masna3i-lite/', runScripts: 'outside-only' });
  const w = dom.window;
  w.console.error = (...a) => errors.push(a.join(' '));
  const log = [];
  const session = withSession ? { user: { id: 'u1', email: 'owner@ritaj.test' } } : null;
  w.supabase = { createClient: () => fakeClient(log, session) };
  for (const f of SCRIPTS) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    try { w.eval(code); } catch (e) { errors.push(`${f}: ${e.message}`); }
  }
  return { w, errors, log };
}

// 1) شاشة الدخول
{
  const { w, errors } = await boot(false);
  await w.route();
  ok('الدخول بيظهر لما مفيش جلسة', !!w.document.querySelector('#loginForm'), errors.join('|').slice(0, 120));
}
// 2) الهيكل وكل الشاشات
{
  const { w, errors } = await boot(true);
  await w.route();
  await sleep(30);
  const navCount = w.document.querySelectorAll('.nav-item').length;
  ok('الهيكل فيه ١١ شاشة', navCount === 11, `nav=${navCount}`);

  const views = [
    ['ready', 'جاهز للبيع', '160'],
    ['sales', 'المبيعات', 'INV-001'],
    ['invoices', 'الفواتير', 'عرض / طباعة'],
    ['returns', 'المرتجعات', 'RET-001'],
    ['collections', 'التحصيلات', 'RCPT-1'],
    ['cutting', 'القص', 'CUT-'],
    ['cuts', 'القصات', 'CUT-001'],
    ['models', 'الموديلات', 'عباية كلاسيك'],
    ['opening', 'الإعداد الافتتاحي', '50,000'],
    ['customers', 'العملاء', 'أحمد'],
  ];
  for (const [key, heading, needle] of views) {
    w.location.hash = key;
    await w.renderRoute(true);
    await sleep(40);
    const html = w.document.getElementById('view')?.innerHTML || '';
    ok(`شاشة ${heading}`, html.includes(needle) && !html.includes('تعذر تحميل الشاشة'), html.slice(0, 90).replace(/\s+/g, ' '));
  }
  // موديلات: مفيش WIP ولا تكلفة
  w.location.hash = 'models';
  await w.renderRoute(true);
  const mHtml = w.document.getElementById('view').innerHTML;
  ok('شاشة الموديلات بلا WIP/تكاليف', !mHtml.includes('WIP') && !mHtml.includes('تكلفة القطعة الحالية'));

  // 3) الفاتورة: قالب A4 جوه iframe + الحراري جوه الصفحة
  await w.__printMasna3iInvoice('inv1');
  const root = w.document.getElementById('invoicePrintRoot');
  const inv = root?.innerHTML || '';
  ok('الفاتورة المطبوعة اترسمت', !!root);
  ok('A4 بقى قالب «أ» جوه iframe', !!root?.querySelector('#invoiceA4Frame[src="./invoice_A.html"]'));
  ok('الحراري فيه الإجمالي والمرتجع والصافي', inv.includes('12,500.00') && inv.includes('مرتجع') && inv.includes('الصافي'));
  ok('الحراري فيه المدفوع 5,000', inv.includes('5,000.00'));
  ok('زرار المرتجع جوه الفاتورة شغال', typeof w.openSaleDiscountReturn === 'function' && inv.includes('invoiceSaleReturn'));

  // 4) نافذة المرتجع بتفتح من الفاتورة
  await w.openSaleDiscountReturn({ invoiceId: 'inv1' });
  await sleep(60);
  const ret = w.document.getElementById('returnModal')?.innerHTML || '';
  ok('نافذة المرتجع بتفتح على الفاتورة', ret.includes('تسجيل مرتجع') && ret.includes('مرتبط بفاتورة'), ret.slice(0, 80));
  ok('قايمة الموديلات فيها سطر النشاط', ret.includes('آخر قص') && ret.includes('آخر بيع') && ret.includes('مرتجعات'));
  ok('فيه عدد القطع وسعر القطعة والإجمالي', ret.includes('عدد القطع') && ret.includes('سعر القطعة') && ret.includes('قيمة المرتجع'));
  ok('مفيش اختيار فاتورة إجباري في الفورم', !ret.includes('اختر الفاتورة'));
  w.document.getElementById('returnModal')?.remove();

  ok('مفيش أخطاء JS في الكونسول', errors.length === 0, errors.join(' | ').slice(0, 200));
}

// 4) قالب A4 نفسه: بيرسم البيانات الصح ويشيل بلوك المرتجع لما يبقى فاضي
{
  const html = fs.readFileSync(path.join(ROOT, 'invoice_A.html'), 'utf8');
  ok('القالب نضيف من بيانات الديمو', !html.includes('id="demo-data"') && !html.includes('أحمد المصري'));
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://x.test/invoice_A.html', pretendToBeVisual: true });
  const tw = dom.window;
  const data = {
    factory_phone: '0115 396 9767', invoice_number: 'INV-001', invoice_date: '2026-12-23', sale_kind: 'بيع عادي',
    customer_name: 'أحمد', customer_phone: '01000000000', pieces_total: 50, invoice_total: 12500,
    returns_total: 2500, net_total: 10000, paid_total: 5000, remaining_total: 5000, notes: '',
    items: [{ item_code: '101', item_model: 'عباية كلاسيك', item_qty: 50, item_price: 250, item_total: 12500 }],
    returns: [{ return_number: 'RET-001', return_date: '2026-12-23', return_qty: 10, return_amount: 2500 }],
  };
  tw.InvoiceTemplate.render(data, tw.document.getElementById('view'));
  const sheet = tw.document.querySelector('.sheet');
  const txt = (sheet?.textContent || '').replace(/\s+/g, ' ');
  ok('القالب بيرسم الفاتورة', !!sheet && txt.includes('INV-001') && txt.includes('أحمد'));
  ok('القالب بيعرض الإجمالي/المرتجع/الصافي/المدفوع/المتبقي',
     txt.includes('12,500') && txt.includes('2,500') && txt.includes('10,000') && txt.includes('5,000'));
  ok('القالب بيعرض سطر المرتجع RET-001', txt.includes('RET-001'));
  ok('سطر الصنف ظاهر بالكود والموديل', txt.includes('101') && txt.includes('عباية كلاسيك'));
  const retBlock = tw.document.querySelector('#returns-block');
  ok('بلوك المرتجع ظاهر لما فيه مرتجع', !!retBlock && retBlock.style.display !== 'none');
  tw.InvoiceTemplate.render({ ...data, returns: [], returns_total: 0, net_total: 12500, remaining_total: 7500 }, tw.document.getElementById('view'));
  const retBlock2 = tw.document.querySelector('#returns-block');
  ok('بلوك المرتجع بيتشال لما مفيش مرتجع', !!retBlock2 && retBlock2.style.display === 'none');
  ok('القالب بيطلع صفحة A4 واحدة', !!tw.document.querySelector('.sheet') && tw.document.querySelector('.sheet').offsetHeight <= 1130 + 40);
}

console.log(results.join('\n'));
console.log(`\n${failures === 0 ? '✅ الواجهة كلها سليمة' : '❌ فيه ' + failures + ' فشل'} (${results.length} فحص)`);
process.exit(failures === 0 ? 0 : 1);
