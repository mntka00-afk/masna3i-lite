(() => {
  const client = window.__masna3iClient || window.supabase?.createClient?.(
    'https://gxzktpjojmrgedtpulrs.supabase.co',
    'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH'
  );
  if (!client) return;
  window.__masna3iClient = client;
  const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;' }[c]));
  const money = (v) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v || 0)) + ' ج';
  const minus = (v) => '<bdi dir="ltr">−' + money(Math.abs(Number(v || 0))) + '</bdi>';
  const piecesLabel = (n) => (n === 1 ? 'قطعة' : n === 2 ? 'قطعتين' : n >= 3 && n <= 10 ? 'قطع' : 'قطعة');

  // صفوف الإجماليات بترتيب واحد للورق والشاشة: الإجمالي ← مرتجع ← خصم ← الصافي ← المدفوع ← المتبقي
  function totalsRows(t, previousBalance) {
    const rows = [];
    rows.push({ label: 'الرصيد السابق', value: money(Number(previousBalance || 0)) });
    rows.push({ label: 'الإجمالي', value: money(t.gross) });
    if (t.returnCredit > 0) rows.push({ label: 'مرتجع (' + String(t.returnPieces) + ' ' + piecesLabel(t.returnPieces) + ')', value: minus(t.returnCredit), cls: 'deduct' });
    if (t.discountAmount > 0) rows.push({ label: 'خصم على الفاتورة', value: minus(t.discountAmount), cls: 'deduct' });
    if (t.returnCredit > 0 || t.discountAmount > 0) rows.push({ label: 'الصافي', value: money(t.net), cls: 'strong' });
    if (t.paid > 0) rows.push({ label: 'المدفوع', value: money(t.paid) });
    rows.push({ label: 'المتبقي', value: money(t.remaining), cls: 'strong' });
    rows.push({ label: 'إجمالي المستحق بعد الفاتورة', value: money(Number(previousBalance || 0) + Number(t.remaining || 0)), cls: 'strong' });
    return rows;
  }

  const rowsHtml = (rows) => rows.map((r) => '<p' + (r.cls ? ' class="' + r.cls + '"' : '') + '><span>' + esc(r.label) + '</span><b>' + r.value + '</b></p>').join('');

  async function printInvoice(id) {
    const { data: inv, error: invError } = await client.from('invoices').select('id,sale_id,invoice_number,invoice_date,agreed_total').eq('id', id).single();
    /* الرصيد السابق محسوب في القاعدة (دالة customer_balance_before) */
    try {
      const { data: bal } = await client.from('v_invoice_balances').select('previous_balance,balance_after').eq('invoice_id', id).maybeSingle();
      inv.previous_balance = bal ? Number(bal.previous_balance || 0) : 0;
      inv.balance_after = bal ? Number(bal.balance_after || 0) : 0;
    } catch (e) { inv.previous_balance = 0; }
    if (invError) throw invError;
    if (!inv) throw new Error('الفاتورة غير موجودة');
    const [b, l, s, m, c] = await Promise.all([
      client.from('v_invoice_balances').select('*').eq('invoice_id', id).single(),
      client.from('invoice_lines').select('model_id,quantity,unit_price,line_total,agreed_line_total').eq('invoice_id', id),
      client.from('sales').select('customer_id,external_customer_name,notes').eq('id', inv.sale_id).single(),
      client.from('models').select('id,code,name'),
      client.from('customers').select('id,name,phone'),
    ]);
    if (b.error) throw b.error; if (l.error) throw l.error; if (s.error) throw s.error;
    const bal = b.data, sale = s.data, models = m.data || [], customers = c.data || [];
    const customer = sale?.external_customer_name || customers.find((x) => x.id === sale?.customer_id)?.name || 'عميل غير محدد';
    const kind = bal.sale_kind === 'clearance_sale' ? 'بيع تصفية / خصم' : bal.sale_kind === 'return_redelivery' ? 'إعادة تسليم مرتجع' : 'بيع عادي';
    const hasAgreed = (l.data || []).some((x) => x.agreed_line_total != null) || inv.agreed_total != null;
    const lineRows = (l.data || []).map((x, i) => {
      const md = models.find((z) => z.id === x.model_id);
      const lineAmt = hasAgreed && x.agreed_line_total != null ? '<b>' + money(x.agreed_line_total) + '</b>' : money(x.line_total);
      return '<tr><td>' + String(i + 1) + '</td><td>' + esc(md?.code) + ' — ' + esc(md?.name) + '</td><td>' + String(x.quantity) + '</td><td>' + money(x.unit_price) + '</td><td>' + lineAmt + '</td></tr>';
    }).join('');
    const agreedBlock = inv.agreed_total != null
      ? '<section class="invoice-total" style="margin-top:14px"><p><b>الإجمالي المتفق عليه:</b> <b>' + money(inv.agreed_total) + '</b></p><p>موزع على البنود بنسبة التكلفة الأصلية لكل بند.</p></section>'
      : '';

    // المرتجعات والخصومات: مستندان منفصلان، كل واحد بقيمته وباسمه
    let returnDocs = [], discounts = [];
    try {
      const rets = await client.from('returns').select('id,return_number,return_date,notes').eq('sale_id', inv.sale_id).order('return_date');
      returnDocs = rets.data || [];
      if (returnDocs.length) {
        const rl = await client.from('return_lines').select('return_id,quantity,financial_credit_amount').in('return_id', returnDocs.map((d) => d.id));
        const byDoc = new Map();
        (rl.data || []).forEach((row) => {
          const acc = byDoc.get(row.return_id) || { pieces: 0, credit: 0 };
          acc.pieces += Number(row.quantity || 0);
          acc.credit += Number(row.financial_credit_amount || 0);
          byDoc.set(row.return_id, acc);
        });
        returnDocs = returnDocs.map((d) => ({ ...d, pieces: byDoc.get(d.id)?.pieces || 0, credit: byDoc.get(d.id)?.credit || 0 }));
      }
    } catch (e) { /* العرض الأساسي يكمل حتى لو تعذر جلب المرتجعات */ }
    try {
      const ds = await client.from('sale_discounts').select('id,document_number,discount_date,amount,reason').eq('sale_id', inv.sale_id).order('discount_date');
      discounts = (ds.data || []).map((d) => ({ ...d, amount: Number(d.amount || 0) }));
    } catch (e) { /* العرض الأساسي يكمل حتى لو تعذر جلب الخصومات */ }

    // مستندات العكس (الخصم والمرتجع) — بتظهر كسطر منفصل، والأصل بيفضل زي ما هو
    let discountReversals = [], returnReversals = [];
    try {
      if (discounts.length) {
        const dr = await client.from('sale_discount_reversals').select('id,document_number,reversal_date,amount,reason,discount_id').in('discount_id', discounts.map((d) => d.id));
        discountReversals = dr.data || [];
      }
    } catch (e) { /* العرض يكمل */ }
    try {
      if (returnDocs.length) {
        const rr = await client.from('sale_return_reversals').select('id,document_number,reversal_date,amount,reason,return_id').in('return_id', returnDocs.map((d) => d.id));
        returnReversals = rr.data || [];
      }
    } catch (e) { /* العرض يكمل */ }
    const discountReversed = new Set(discountReversals.map((r) => r.discount_id));
    const returnReversed = new Set(returnReversals.map((r) => r.return_id));

    const t = {
      gross: Number(bal.invoice_total || 0),
      returnPieces: returnDocs.reduce((s2, d) => s2 + Number(d.pieces || 0), 0),
      returnCredit: returnDocs.reduce((s2, d) => s2 + Number(d.credit || 0), 0),
      discountAmount: discounts.reduce((s2, d) => s2 + Number(d.amount || 0), 0),
      paid: Number(bal.collected_total || 0),
    };
    t.net = Math.max(t.gross - t.returnCredit - t.discountAmount, 0);
    t.remaining = Math.max(t.net - t.paid, 0);
    const rows = totalsRows(t, Number(inv.previous_balance || 0));

    const returnBlock = returnDocs.length
      ? '<section class="invoice-total" style="margin-top:14px"><p><b>مرتجعات على هذه الفاتورة</b></p></section><table><thead><tr><th>رقم المستند</th><th>التاريخ</th><th>القطع</th><th>القيمة</th><th>السبب</th></tr></thead><tbody>'
        + returnDocs.map((d) => '<tr><td><b>' + esc(d.return_number) + '</b> ' + '' + '</td><td>' + esc(d.return_date || '—') + '</td><td>' + String(d.pieces) + '</td><td>' + money(d.credit) + '</td><td>' + esc(d.notes || '—') + '</td></tr>').join('')
        + '</tbody></table>'
      : '';
    const discountBlock = discounts.length
      ? '<section class="invoice-total" style="margin-top:14px"><p><b>خصومات على هذه الفاتورة</b></p></section><table><thead><tr><th>رقم المستند</th><th>التاريخ</th><th>القيمة</th><th>السبب</th></tr></thead><tbody>'
        + discounts.map((d) => '<tr><td><b>' + esc(d.document_number) + '</b> ' + (discountReversed.has(d.id) ? '<small class="rev-flag">(معكوس)</small>' : '<button type="button" class="inv-rev" data-rev-discount="' + esc(d.id) + '">عكس</button>') + '</td><td>' + esc(d.discount_date || '—') + '</td><td>' + money(d.amount) + '</td><td>' + esc(d.reason || '—') + '</td></tr>').join('')
        + '</tbody></table>'
      : '';

    const a4 = '<iframe id="invoiceA4Frame" class="invoice-a4-frame" src="./invoice_A.html" title="فاتورة A4"></iframe>';
      + '<section class="invoice-info"><div><small>العميل</small><b>' + esc(customer) + '</b></div><div><small>الإجمالي</small><b>' + money(t.gross) + '</b></div></section>'
      + '<table><thead><tr><th>#</th><th>الموديل</th><th>الكمية</th><th>سعر القطعة</th><th>الإجمالي</th></tr></thead><tbody>' + lineRows + '</tbody></table>'
      + agreedBlock + '<section class="invoice-total">' + rowsHtml(rows) + '</section>'
      + returnBlock + (returnReversals.length ? '<table style="margin-top:10px"><thead><tr><th>عكس مرتجع</th><th>التاريخ</th><th>القيمة</th><th>السبب</th></tr></thead><tbody>' + returnReversals.map((r) => '<tr><td><b>' + esc(r.document_number) + '</b></td><td>' + esc(r.reversal_date || '—') + '</td><td>' + money(r.amount) + '</td><td>' + esc(r.reason || '—') + '</td></tr>').join('') + '</tbody></table>' : '')
      + discountBlock + (discountReversals.length ? '<table style="margin-top:10px"><thead><tr><th>عكس خصم</th><th>التاريخ</th><th>القيمة</th><th>السبب</th></tr></thead><tbody>' + discountReversals.map((r) => '<tr><td><b>' + esc(r.document_number) + '</b></td><td>' + esc(r.reversal_date || '—') + '</td><td>' + money(r.amount) + '</td><td>' + esc(r.reason || '—') + '</td></tr>').join('') + '</tbody></table>' : '')
      + (sale?.notes ? '<div class="invoice-note"><b>ملاحظات:</b> ' + esc(sale.notes) + '</div>' : '')
      + '<footer>مصنعي — إعادة الطباعة لا تنشئ حركة جديدة. المرتجع والخصم مستندان منفصلان ومستقلان عن هذه الفاتورة.</footer></article>';

    const FACTORY_PHONE = String((window.__masna3iState && window.__masna3iState.factory && window.__masna3iState.factory.phone) || '').trim();
    const thermalRows = '<table class="th-lines"><thead><tr><th>الصنف</th><th>كمية</th><th>قيمة</th></tr></thead><tbody>'
      + (l.data || []).map((x) => {
        const md = models.find((z) => z.id === x.model_id);
        const amt = hasAgreed && x.agreed_line_total != null ? x.agreed_line_total : x.line_total;
        return '<tr><td>' + esc(md?.code || '—') + '</td><td>' + String(x.quantity) + '</td><td>' + money(amt) + '</td></tr>';
      }).join('') + '</tbody></table>';
    const thermal = '<article class="invoice-sheet thermal" dir="rtl"><header><img class="inv-logo th-logo" src="./ritaj-logo-mono.svg" alt="ريتاج" /><small>إدارة المصنع</small></header>'
      + '<div class="th-bc"><svg class="th-barcode"></svg></div>'
      + '<div class="th-meta"><p>فاتورة بيع رقم <b>' + esc(inv.invoice_number) + '</b></p><p>التاريخ: ' + esc(inv.invoice_date) + '</p><p>العميل: ' + esc(customer) + '</p></div>'
      + thermalRows
      + '<div class="th-totals">' + rowsHtml(rows) + '</div>'
      + '<footer>إعادة الطباعة لا تنشئ حركة جديدة.</footer>'
      + '<div class="th-approval"><img class="th-ad-mark" src="./khyoot_mark_small.svg" alt="" aria-hidden="true" /><img class="th-ad-word" src="./khyoot_wordmark_black.svg" alt="خيوط" />' + (FACTORY_PHONE ? '<span class="th-ad-ph">' + esc(FACTORY_PHONE) + '</span>' : '') + '</div></article>';

    document.getElementById('invoicePrintRoot')?.remove();
    document.body.classList.remove('view-thermal');
    document.body.insertAdjacentHTML('beforeend', '<div id="invoicePrintRoot" class="invoice-print-overlay"><div class="invoice-print-tools"><button id="closePrint">إغلاق</button><button id="invoiceSaleReturn">مرتجع</button><button id="invoiceSaleDiscount">خصم</button><button id="toggleThermal">معاينة حراري</button><button id="doPrint">طباعة A4</button><button id="doPrintThermal">طباعة حراري</button></div>' + a4 + thermal + '</div>');
    const root = document.getElementById('invoicePrintRoot');
    (() => {
      const svg = root.querySelector('.th-barcode');
      if (svg && window.JsBarcode) {
        try {
          window.JsBarcode(svg, String(inv.invoice_number), {
            format: 'CODE128', displayValue: true, fontSize: 9, textMargin: 0,
            height: 26, width: 1, margin: 0, background: '#ffffff', lineColor: '#000000'
          });
        } catch (e) { console.error('تعذر رسم باركود 80mm:', e); }
      }
    })();

    /* ===== A4: قالب «أ» جوه iframe مستقل (ستايلاته و@page بتاعته مايتعارضوش مع البرنامج) ===== */
    /* رقم المصنع من إعدادات المصنع (مش رقم ثابت) */
    const a4Data = {
      invoice_number: inv.invoice_number,
      invoice_date: inv.invoice_date,
      sale_kind: kind,
      customer_name: customer,
      customer_phone: (customers.find((x) => x.id === sale?.customer_id)?.phone) || '',
      pieces_total: (l.data || []).reduce((s2, x) => s2 + Number(x.quantity || 0), 0),
      invoice_total: t.gross,
      returns_total: t.returnCredit,
      net_total: t.net,
      paid_total: t.paid,
      remaining_total: t.remaining,
      notes: sale?.notes || '',
      factory_phone: FACTORY_PHONE,
      previous_balance: Number(inv.previous_balance || 0),
      balance_after: Number(inv.balance_after || (Number(inv.previous_balance || 0) + Number(t.remaining || 0))),
      items: (l.data || []).map((x) => {
        const md = models.find((z) => z.id === x.model_id);
        return {
          item_code: md?.code || '',
          item_model: md?.name || '',
          item_qty: Number(x.quantity || 0),
          item_price: Number(x.unit_price || 0),
          item_total: Number(hasAgreed && x.agreed_line_total != null ? x.agreed_line_total : (x.line_total || 0)),
        };
      }),
      returns: returnDocs.map((d) => ({
        return_number: d.return_number,
        return_date: d.return_date || '',
        return_qty: Number(d.pieces || 0),
        return_amount: Number(d.credit || 0),
      })),
    };
    const a4Frame = root.querySelector('#invoiceA4Frame');
    const paintA4 = (tries = 0) => {
      try {
        const w = a4Frame.contentWindow;
        const doc = a4Frame.contentDocument;
        if (w && w.InvoiceTemplate && doc && doc.getElementById('view')) {
          w.InvoiceTemplate.render(a4Data, doc.getElementById('view'));
          return;
        }
      } catch (e) { console.error('تعذر رسم قالب A4:', e); return; }
      if (tries < 30) setTimeout(() => paintA4(tries + 1), 150);
    };
    a4Frame.addEventListener('load', () => paintA4());
    paintA4();

    // Fit the A4 sheet to narrow screens so nothing is cut off on a phone.
    (() => {
      if (!a4Frame) return;
      const avail = (root.clientWidth || window.innerWidth) - 24;
      const scale = Math.min(1, avail / 794);
      a4Frame.style.transformOrigin = 'top center';
      if (scale < 1) {
        a4Frame.style.transform = 'scale(' + scale.toFixed(3) + ')';
        a4Frame.style.marginBottom = (-1123 * (1 - scale)) + 'px';
      }
    })();
    document.getElementById('closePrint').onclick = () => { document.body.classList.remove('view-thermal'); document.getElementById('invoicePrintRoot')?.remove(); };
    document.getElementById('invoiceSaleReturn').onclick = () => {
      if (typeof window.openSaleDiscountReturn !== 'function') { alert('شاشة المرتجع غير جاهزة.'); return; }
      document.getElementById('invoicePrintRoot')?.remove();
      window.openSaleDiscountReturn({ invoiceId: inv.id, onDone: () => printInvoice(id) });
    };
    document.getElementById('invoiceSaleDiscount').onclick = () => {
      if (typeof window.openSaleDiscount !== 'function') { alert('شاشة الخصم غير جاهزة.'); return; }
      document.getElementById('invoicePrintRoot')?.remove();
      window.openSaleDiscount({ invoiceId: inv.id, onDone: () => printInvoice(id) });
    };
    document.getElementById('toggleThermal').onclick = (e) => {
      const on = document.body.classList.toggle('view-thermal');
      e.currentTarget.textContent = on ? 'معاينة A4' : 'معاينة حراري';
    };
    root.querySelectorAll('[data-rev-return]').forEach((btn) => {
      btn.onclick = async () => {
        const num = prompt('رقم مستند عكس المرتجع:');
        if (!num) return;
        const reason = prompt('سبب عكس المرتجع (٣ حروف على الأقل):');
        if (!reason) return;
        const { error } = await client.rpc('post_sale_return_reversal', { p_return_id: btn.dataset.revReturn, p_document_number: num, p_reason: reason, p_reversal_date: new Date().toISOString().slice(0, 10) });
        if (error) { alert('مرفوض: ' + error.message); return; }
        printInvoice(id);
      };
    });
    root.querySelectorAll('[data-rev-discount]').forEach((btn) => {
      btn.onclick = async () => {
        const num = prompt('رقم مستند عكس الخصم:');
        if (!num) return;
        const reason = prompt('سبب عكس الخصم (٣ حروف على الأقل):');
        if (!reason) return;
        const { error } = await client.rpc('post_sale_discount_reversal', { p_discount_id: btn.dataset.revDiscount, p_document_number: num, p_reason: reason, p_reversal_date: new Date().toISOString().slice(0, 10) });
        if (error) { alert('مرفوض: ' + error.message); return; }
        printInvoice(id);
      };
    });
    const doPrint = (mode) => {
      if (mode === 'a4') {
        try { a4Frame.contentWindow.focus(); a4Frame.contentWindow.print(); } catch (e) { console.error(e); }
        return;
      }
      document.getElementById('invoicePageSize')?.remove();
      const st = document.createElement('style');
      st.id = 'invoicePageSize';
      if (mode === 'thermal') {
        document.body.classList.add('view-thermal');
        const th = document.querySelector('#invoicePrintRoot .invoice-sheet.thermal');
        const px = th ? th.getBoundingClientRect().height : 0;
        const hmm = Math.max(60, Math.ceil((px * 25.4) / 96) + 8);
        st.textContent = '@page{size:80mm ' + hmm + 'mm;margin:0}';
      } else {
        st.textContent = '@page{size:A4;margin:8mm}';
      }
      document.head.appendChild(st);
      document.body.classList.remove('printing-invoice', 'printing-thermal');
      document.body.classList.add(mode === 'thermal' ? 'printing-thermal' : 'printing-invoice');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-invoice', 'printing-thermal'), 400);
    };
    document.getElementById('doPrint').onclick = () => doPrint('a4');
    document.getElementById('doPrintThermal').onclick = () => doPrint('thermal');
  }
  window.__printMasna3iInvoice = printInvoice;
})();
