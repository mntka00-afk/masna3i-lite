/* مصنعي لايت — screens_list.js
   بحث وفلترة وترتيب موحّد لكل شاشة فيها قايمة. الفلترة على القاعدة (PostgREST) مش في المتصفح.
   بيتحمّل بعد كل الملفات عشان يستبدل شاشات القوايم بشكل واحد. */
(() => {
  if (!document.getElementById('app')) return;

  const money2 = (v) => money(v);

  /* تاريخ واحد في كل حاجة: يوم/شهر/سنة */
  const fmtDate = (v) => {
    if (!v) return '—';
    const str = String(v).slice(0, 10);
    const d = new Date(str + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return String(v);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  };
  window.__fmtDate = fmtDate;

  /* تصدير CSV يفتح في Excel بالعربي */
  function exportCsv(name, headers, rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function toolbarHtml(id, { placeholder = '⌕ ابحث', sorts = [], hasDate = true } = {}) {
    return `<div class="list-toolbar" data-toolbar="${id}">
      <input class="list-search" id="${id}-q" placeholder="${escapeHtml(placeholder)}" autocomplete="off" />
      ${hasDate ? `<div class="list-dates"><label>من<input id="${id}-from" type="text" inputmode="numeric" placeholder="يوم/شهر/سنة" maxlength="10" autocomplete="off" /></label><label>إلى<input id="${id}-to" type="text" inputmode="numeric" placeholder="يوم/شهر/سنة" maxlength="10" autocomplete="off" /></label></div>` : ''}
      <select id="${id}-sort" class="list-sort">${sorts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <button type="button" class="button secondary" id="${id}-clear">مسح</button>
      <button type="button" class="button secondary" id="${id}-export" title="تصدير القايمة إلى Excel">⤓ Excel</button>
    </div>`;
  }

  function bindToolbar(id, state, refresh, getExport) {
    const q = document.getElementById(`${id}-q`);
    const from = document.getElementById(`${id}-from`);
    const to = document.getElementById(`${id}-to`);
    const sort = document.getElementById(`${id}-sort`);
    let t = null;
    const fire = () => { clearTimeout(t); t = setTimeout(refresh, 300); };
    if (q) q.addEventListener('input', (e) => { state.q = e.currentTarget.value; fire(); });
    const applyDate = (input, key) => {
      if (!input) return;
      const parsed = parseDateInput(input.value);
      input.classList.toggle('invalid', !parsed.ok);
      if (!parsed.ok) return;              /* تاريخ مش مفهوم: منفلترش بيه */
      state[key] = parsed.iso || '';
      refresh();
    };
    if (from) from.addEventListener('change', (e) => applyDate(e.currentTarget, 'from'));
    if (to) to.addEventListener('change', (e) => applyDate(e.currentTarget, 'to'));
    if (sort) sort.addEventListener('change', (e) => { state.sort = e.currentTarget.value; refresh(); });
    const exp = document.getElementById(`${id}-export`);
    if (exp) exp.onclick = () => { const e = getExport && getExport(); if (e) exportCsv(e.name, e.headers, e.rows); };
    document.getElementById(`${id}-clear`).onclick = () => {
      state.q = ''; state.from = ''; state.to = '';
      if (q) q.value = ''; if (from) from.value = ''; if (to) to.value = '';
      refresh();
    };
  }

  /* حقل التاريخ نصّي بشكل واحد: يوم/شهر/سنة → YYYY-MM-DD */
  function parseDateInput(v) {
    const t = String(v || '').trim();
    if (!t) return { iso: '', ok: true };
    const m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (!m) return { iso: null, ok: false };
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return { iso: null, ok: false };
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCDate() !== d || dt.getUTCMonth() !== mo - 1) return { iso: null, ok: false };
    return { iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, ok: true };
  }

  async function lookupRefIds(ref, term) {
    if (!ref) return [];
    const cols = ref.cols || ['name', 'code'];
    const ors = cols.map((c) => `${c}.ilike.%${term}%`).join(',');
    const { data, error } = await client.from(ref.table).select('id').or(ors).limit(200);
    if (error) return [];
    return (data || []).map((r) => r.id);
  }

  async function runQuery(spec, state) {
    let qy = client.from(spec.table).select(spec.select);
    const term = (state.q || '').trim();
    if (term) {
      const safe = term.replace(/[%,()*]/g, ' ').trim();
      const conds = safe ? spec.searchCols.map((c) => `${c}.ilike.%${safe}%`) : [];
      if (safe && spec.refSearch) {
        const ids = await lookupRefIds(spec.refSearch, safe);
        if (ids.length) conds.push(`${spec.refSearch.fk}.in.(${ids.join(',')})`);
      }
      if (conds.length) qy = qy.or(conds.join(','));
    }
    if (spec.dateCol) {
      if (state.from) qy = qy.gte(spec.dateCol, state.from);
      if (state.to) qy = qy.lte(spec.dateCol, state.to);
    }
    const [col, dir] = (state.sort || spec.defaultSort).split(':');
    qy = qy.order(col, { ascending: dir === 'asc', nullsFirst: false });
    const { data, error } = await qy.limit(500);
    if (error) throw error;
    return data || [];
  }

  function listScreen(spec) {
    return async function view() {
      const state = { q: '', from: '', to: '', sort: spec.defaultSort };
      const viewNode = document.getElementById('view');
      viewNode.innerHTML = `
        <div class="hero"><div><h2>${escapeHtml(spec.title)}</h2><p>${escapeHtml(spec.subtitle || '')}</p></div>${spec.actionHtml || ''}</div>
        <div class="panel">
          <div class="panel-head"><div><h3>${escapeHtml(spec.listTitle)}</h3><span>${escapeHtml(spec.listHint || '')}</span></div></div>
          ${toolbarHtml(spec.id, { placeholder: spec.placeholder, sorts: spec.sorts, hasDate: !!spec.dateCol })}
          <div id="${spec.id}-body"><div class="empty-state"><b>جارٍ التحميل…</b></div></div>
        </div>`;
      const body = document.getElementById(`${spec.id}-body`);
      let lastRows = [];

      const refresh = async () => {
        body.innerHTML = '<div class="empty-state"><b>جارٍ التحميل…</b></div>';
        let rows;
        try { rows = await runQuery(spec, state); }
        catch (e) { body.innerHTML = `<div class="modal-status error">تعذر تحميل البيانات: ${escapeHtml(e.message)}</div>`; return; }
        body.innerHTML = '';
        lastRows = rows;
        if (rows.length >= 500) {
          body.insertAdjacentHTML('afterbegin', `<div class="list-result-count warn">معروض أول ٥٠٠ نتيجة — استخدم البحث أو الفلتر لتضييق القايمة.</div>`);
        }
        if (state.q || state.from || state.to) {
          body.insertAdjacentHTML('afterbegin', `<div class="list-result-count">${qty(rows.length)} نتيجة${state.q ? ` لـ«${escapeHtml(state.q)}»` : ''}</div>`);
        }
        if (typeof spec.pre === 'function') { try { await spec.pre(rows); } catch (e) { /* refs only */ } }
        const html = spec.rows(rows);
        body.insertAdjacentHTML('beforeend', rows.length
          ? table(spec.headers, html, spec.empty)
          : `<div class="empty-state"><b>مفيش نتايج</b><span>${escapeHtml(spec.noResults || 'جرّب كلمة بحث تانية أو امسح الفلاتر.')}</span></div>`);
        if (rows.length && typeof spec.totals === 'function') {
          const t = spec.totals(rows);
          if (t) body.insertAdjacentHTML('beforeend', `<div class="list-totals">${t}</div>`);
        }
        if (typeof spec.after === 'function') spec.after(rows);
        bindInnerNav();
      };

      bindToolbar(spec.id, state, refresh, () => ({
        name: spec.exportName || spec.id,
        headers: spec.exportHeaders || spec.headers,
        rows: (spec.exportRow ? lastRows.map(spec.exportRow) : lastRows.map((r) => Object.values(r))),
      }));
      if (typeof spec.after === 'function') { /* بعد أول تحميل */ }
      await refresh();
    };
  }

  /* ============ الشاشات ============ */
  const KIND = (v) => (v === 'clearance_sale' ? 'بيع تصفية' : v === 'return_redelivery' ? 'إعادة تسليم مرتجع' : 'بيع عادي');

  // جاهز للبيع
  window.readyView = listScreen({
    id: 'ready', title: 'جاهز للبيع', subtitle: 'الجاهز للبيع هو المصدر الوحيد القابل للبيع.',
    listTitle: 'القطع الجاهزة', listHint: 'الكمية المتاحة للبيع لكل موديل.',
    table: 'v_ready_balances', select: 'model_id,model_code,model_name,ready_pieces',
    searchCols: ['model_code', 'model_name'], dateCol: null, defaultSort: 'ready_pieces:desc',
    sorts: [['ready_pieces:desc', 'الأكثر كمية'], ['model_code:asc', 'الكود']],
    placeholder: '⌕ ابحث بكود أو اسم الموديل',
    headers: ['الموديل', 'الكود', 'الجاهز', ''],
    empty: 'لا توجد قطع جاهزة للبيع حتى الآن.',
    rows: (rows) => rows.map((r) => `<tr>
      <td><b>${escapeHtml(r.model_name)}</b></td>
      <td>${escapeHtml(r.model_code)}</td>
      <td><b>${qty(r.ready_pieces)}</b></td>
      <td><button class="table-button" data-nav="sales">بيع</button></td></tr>`),
    totals: (rows) => `<span>عدد الموديلات: <b>${qty(rows.length)}</b></span><span>إجمالي الجاهز: <b>${qty(rows.reduce((a, r) => a + Number(r.ready_pieces || 0), 0))}</b></span>`,
    exportName: 'جاهز-للبيع',
    exportHeaders: ['الموديل', 'الكود', 'الجاهز'],
    exportRow: (r) => [r.model_name, r.model_code, r.ready_pieces],
  });

  // المبيعات
  window.salesView = listScreen({
    id: 'sales', title: 'المبيعات', subtitle: 'البيع من الجاهز للبيع فقط — البيع الجزئي ومتعدد الموديلات.',
    listTitle: 'الفواتير', listHint: 'الأحدث الأول افتراضيًا.',
    actionHtml: '<button class="button" data-sale-kind="normal">＋ بيع جديد</button>',
    table: 'v_invoice_totals', select: 'invoice_id,invoice_number,invoice_date,customer_id,invoice_total,sale_kind',
    searchCols: ['invoice_number'], refSearch: { table: 'customers', fk: 'customer_id', cols: ['name', 'code'] },
    dateCol: 'invoice_date', defaultSort: 'invoice_date:desc',
    sorts: [['invoice_date:desc', 'الأحدث'], ['invoice_total:desc', 'الأكبر مبلغًا'], ['invoice_number:asc', 'رقم الفاتورة']],
    placeholder: '⌕ ابحث برقم الفاتورة أو اسم العميل',
    headers: ['الفاتورة', 'العميل', 'التاريخ', 'النوع', 'الإجمالي', ''],
    empty: 'لا توجد مبيعات حتى الآن.',
    rows: (rows) => {
      const customers = window.__refCustomersCache || [];
      return rows.map((r) => `<tr>
        <td><b>${escapeHtml(r.invoice_number)}</b></td>
        <td>${escapeHtml(customers.find((c) => c.id === r.customer_id)?.name || '—')}</td>
        <td>${fmtDate(r.invoice_date)}</td>
        <td>${escapeHtml(KIND(r.sale_kind))}</td>
        <td><b>${money2(r.invoice_total)}</b></td>
        <td><button class="table-button" data-nav="invoices">الفاتورة</button></td></tr>`);
    },
    totals: (rows) => `<span>عدد الفواتير: <b>${qty(rows.length)}</b></span><span>إجمالي المبيعات: <b>${money2(rows.reduce((a, r) => a + Number(r.invoice_total || 0), 0))}</b></span>`,
    exportName: 'المبيعات',
    exportHeaders: ['الفاتورة', 'العميل', 'التاريخ', 'النوع', 'الإجمالي'],
    exportRow: (r) => [r.invoice_number,
      (window.__refCustomersCache || []).find((c) => c.id === r.customer_id)?.name || '',
      fmtDate(r.invoice_date), KIND(r.sale_kind), r.invoice_total],
    pre: async () => { window.__refCustomersCache = await refCustomers(); },
  });

  // الفواتير
  window.invoicesView = listScreen({
    id: 'invoices', title: 'الفواتير', subtitle: 'سجل المستندات وفواتير البيع وتفاصيلها والطباعة.',
    listTitle: 'كل الفواتير', listHint: 'الأحدث الأول افتراضيًا.',
    table: 'v_invoice_balances', select: 'invoice_id,invoice_number,invoice_date,customer_id,sale_kind,invoice_total,outstanding_total',
    searchCols: ['invoice_number'], refSearch: { table: 'customers', fk: 'customer_id', cols: ['name', 'code'] },
    dateCol: 'invoice_date', defaultSort: 'invoice_date:desc',
    sorts: [['invoice_date:desc', 'الأحدث'], ['outstanding_total:desc', 'الأكبر متبقي'], ['invoice_number:asc', 'رقم الفاتورة']],
    placeholder: '⌕ ابحث برقم الفاتورة أو اسم العميل',
    headers: ['الفاتورة', 'العميل', 'التاريخ', 'النوع', 'الإجمالي', 'المتبقي', ''],
    empty: 'لا توجد فواتير حتى الآن.',
    rows: (rows) => {
      const customers = window.__refCustomersCache2 || [];
      return rows.map((r) => `<tr>
        <td><b>${escapeHtml(r.invoice_number)}</b></td>
        <td>${escapeHtml(customers.find((c) => c.id === r.customer_id)?.name || '—')}</td>
        <td>${fmtDate(r.invoice_date)}</td>
        <td>${escapeHtml(KIND(r.sale_kind))}</td>
        <td><b>${money2(r.invoice_total)}</b></td>
        <td>${money2(r.outstanding_total)}</td>
        <td><button type="button" class="button secondary" data-print-invoice="${escapeHtml(r.invoice_id)}">عرض / طباعة</button></td></tr>`);
    },
    pre: async () => { window.__refCustomersCache2 = await refCustomers(); },
    totals: (rows) => `<span>عدد الفواتير: <b>${qty(rows.length)}</b></span><span>الإجمالي: <b>${money2(rows.reduce((a, r) => a + Number(r.invoice_total || 0), 0))}</b></span><span>المتبقي: <b>${money2(rows.reduce((a, r) => a + Number(r.outstanding_total || 0), 0))}</b></span>`,
    exportName: 'الفواتير',
    exportHeaders: ['الفاتورة', 'العميل', 'التاريخ', 'النوع', 'الإجمالي', 'المتبقي'],
    exportRow: (r) => [r.invoice_number,
      (window.__refCustomersCache2 || []).find((c) => c.id === r.customer_id)?.name || '',
      fmtDate(r.invoice_date), KIND(r.sale_kind), r.invoice_total, r.outstanding_total],
    after: async () => {
      document.querySelectorAll('[data-print-invoice]').forEach((b) => b.onclick = () => {
        const fn = window.__printMasna3iInvoice;
        if (typeof fn === 'function') fn(b.dataset.printInvoice);
        else setStatus('واجهة الفاتورة غير جاهزة حاليًا.', 'error');
      });
    },
  });

  // المرتجعات
  window.returnsLiteView = listScreen({
    id: 'returns', title: 'المرتجعات', subtitle: 'بضاعة رجعت من عميل: القطع الصالحة ترجع المخزون، والقيمة دائن على حسابه.',
    listTitle: 'كل المرتجعات', listHint: 'الأحدث الأول افتراضيًا.',
    actionHtml: '<button class="button" id="newReturnBtn">＋ مرتجع جديد</button>',
    table: 'returns', select: 'id,return_number,return_date,customer_id,model_id,quantity,unit_price,credit_amount,condition,reason,notes',
    searchCols: ['return_number', 'reason'], refSearch: { table: 'customers', fk: 'customer_id', cols: ['name', 'code'] },
    dateCol: 'return_date', defaultSort: 'return_date:desc',
    sorts: [['return_date:desc', 'الأحدث'], ['credit_amount:desc', 'الأكبر قيمة'], ['return_number:asc', 'رقم المستند']],
    placeholder: '⌕ ابحث برقم المستند أو السبب أو اسم العميل',
    headers: ['رقم المستند', 'التاريخ', 'العميل', 'الموديل', 'القطع', 'سعر القطعة', 'القيمة', 'الحالة', 'السبب'],
    empty: 'مفيش مرتجعات مسجلة.',
    rows: (rows) => {
      const customers = window.__refCustomersCache3 || [];
      const models = window.__refModelsCache3 || [];
      const label = (id) => { const m = models.find((x) => x.id === id); return m ? `${m.code} — ${m.name}` : '—'; };
      return rows.map((r) => `<tr>
        <td><b>${escapeHtml(r.return_number)}</b></td>
        <td>${fmtDate(r.return_date)}</td>
        <td>${escapeHtml(customers.find((c) => c.id === r.customer_id)?.name || '—')}</td>
        <td>${escapeHtml(label(r.model_id))}</td>
        <td>${qty(r.quantity)}</td>
        <td>${money2(r.unit_price)}</td>
        <td><b>${money2(r.credit_amount)}</b></td>
        <td><span class="status-pill ${r.condition === 'damaged' ? 'neutral' : 'ok'}">${r.condition === 'damaged' ? 'تالف' : 'صالح للبيع'}</span></td>
        <td>${escapeHtml(r.reason || r.notes || '—')}</td></tr>`);
    },
    totals: (rows) => `<span>عدد المرتجعات: <b>${qty(rows.length)}</b></span><span>القطع: <b>${qty(rows.reduce((a, r) => a + Number(r.quantity || 0), 0))}</b></span><span>القيمة: <b>${money2(rows.reduce((a, r) => a + Number(r.credit_amount || 0), 0))}</b></span>`,
    exportName: 'المرتجعات',
    exportHeaders: ['رقم المستند', 'التاريخ', 'العميل', 'الموديل', 'القطع', 'سعر القطعة', 'القيمة', 'الحالة', 'السبب'],
    exportRow: (r) => {
      const m = (window.__refModelsCache3 || []).find((x) => x.id === r.model_id);
      return [r.return_number,
        fmtDate(r.return_date),
        (window.__refCustomersCache3 || []).find((c) => c.id === r.customer_id)?.name || '',
        m ? `${m.code} — ${m.name}` : '',
        r.quantity, r.unit_price, r.credit_amount,
        r.condition === 'damaged' ? 'تالف' : 'صالح للبيع', r.reason || r.notes || ''];
    },
    pre: async () => {
      window.__refCustomersCache3 = await refCustomers();
      window.__refModelsCache3 = await refModels();
    },
    after: async () => {
      const b = document.getElementById('newReturnBtn');
      if (b) b.onclick = () => window.openSaleDiscountReturn({});
    },
  });

  // التحصيلات
  window.collectionsView = listScreen({
    id: 'coll', title: 'التحصيلات', subtitle: 'ابدأ من حساب العميل وسجل التحصيل على حسابه مباشرة.',
    listTitle: 'آخر حركات التحصيل', listHint: 'الأحدث الأول افتراضيًا.',
    actionHtml: '<button class="button" data-open-customer-picker>＋ تحصيل من عميل</button>',
    table: 'collections', select: 'id,collection_date,customer_id,account_id,amount,reference,created_at,reversal_of_id,payment_method,cheque_cleared_at,sale_id',
    searchCols: ['reference'], refSearch: { table: 'customers', fk: 'customer_id', cols: ['name', 'code'] },
    dateCol: 'collection_date', defaultSort: 'collection_date:desc',
    sorts: [['collection_date:desc', 'الأحدث'], ['amount:desc', 'الأكبر مبلغًا']],
    placeholder: '⌕ ابحث بالمرجع أو اسم العميل',
    headers: ['التاريخ', 'العميل', 'المرجع', 'طريقة الدفع', 'القيمة', 'الحالة', ''],
    empty: 'لا توجد تحصيلات حتى الآن.',
    rows: (rows) => {
      const customers = window.__refCustomersCache4 || [];
      const method = (r) => (r.payment_method === 'cheque'
        ? '<span class="status-pill warning">شيك</span>'
        : '<span class="status-pill neutral">كاش</span>');
      return rows.map((r) => {
        let action = '';
        if (r.payment_method === 'cheque' && !r.reversal_of_id) {
          action = r.cheque_cleared_at
            ? '<span class="status-pill ok">اتحصّل</span>'
            : `<button type="button" class="table-button" data-clear-cheque="${escapeHtml(r.id)}">تحصيل الشيك</button>`;
        }
        return `<tr>
        <td>${fmtDate(r.collection_date)}</td>
        <td>${escapeHtml(customers.find((c) => c.id === r.customer_id)?.name || '—')}</td>
        <td>${escapeHtml(r.reference || '—')}</td>
        <td>${method(r)}</td>
        <td><b>${money2(r.amount)}</b></td>
        <td>${r.reversal_of_id ? '<span class="status-pill neutral">مستند إلغاء</span>' : '<span class="status-pill ok">مسجل</span>'}</td>
        <td>${action}</td></tr>`;
      });
    },
    totals: (rows) => `<span>عدد الحركات: <b>${qty(rows.length)}</b></span><span>إجمالي التحصيل: <b>${money2(rows.reduce((a, r) => a + Number(r.amount || 0), 0))}</b></span>`,
    exportName: 'التحصيلات',
    exportHeaders: ['التاريخ', 'العميل', 'المرجع', 'طريقة الدفع', 'القيمة', 'الحالة'],
    exportRow: (r) => [fmtDate(r.collection_date),
      (window.__refCustomersCache4 || []).find((c) => c.id === r.customer_id)?.name || '',
      r.reference || '',
      r.payment_method === 'cheque' ? 'شيك' : 'كاش',
      r.amount,
      r.reversal_of_id ? 'مستند إلغاء' : (r.payment_method === 'cheque' && !r.cheque_cleared_at ? 'شيك تحت التحصيل' : 'مسجل')],
    pre: async () => {
      window.__refCustomersCache4 = await refCustomers();
      window.__refAccountsCache4 = await refAccounts();
    },
    after: async () => {
      bindInnerNav();
      document.querySelectorAll('[data-clear-cheque]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('تحصيل الشيك ده؟ المبلغ هيتحوّل من «شيكات تحت التحصيل» للخزنة.')) return;
          b.disabled = true;
          const { error } = await client.rpc('post_cheque_clearance', { p_collection_id: b.dataset.clearCheque });
          if (error) { b.disabled = false; setStatus(`تعذر تحصيل الشيك: ${error.message}`, 'error'); return; }
          setStatus('الشيك اتحصّل ودخل الخزنة.', 'ok');
          if (typeof window.refreshMoneyChip === 'function') window.refreshMoneyChip();
          renderRoute(true);
        };
      });
    },
  });

  // العملاء
  window.customersView = listScreen({
    id: 'cust', title: 'العملاء', subtitle: 'حساب كل عميل يجمع فواتيره وتحصيلاته ومرتجعاته.',
    listTitle: 'كل العملاء', listHint: 'اللي عليه مستحق الأول.',
    actionHtml: '<button class="button" data-add-customer>＋ إضافة عميل</button>',
    table: 'v_customer_account_balances', select: 'customer_id,code,name,amount_due,customer_credit,collected,billed_sales',
    searchCols: ['code', 'name'], dateCol: null, defaultSort: 'amount_due:desc',
    sorts: [['amount_due:desc', 'الأكثر مستحقًا'], ['name:asc', 'الاسم'], ['collected:desc', 'الأكثر تحصيلًا']],
    placeholder: '⌕ ابحث بالكود أو الاسم',
    headers: ['الكود', 'الاسم', 'المطلوب', 'لصالح العميل', 'التحصيلات', ''],
    empty: 'لا يوجد عملاء مسجلون حتى الآن.',
    rows: (rows) => rows.map((r) => `<tr>
      <td><b>${escapeHtml(r.code || '—')}</b></td>
      <td><b>${escapeHtml(r.name)}</b></td>
      <td>${money2(r.amount_due)}</td>
      <td>${money2(r.customer_credit)}</td>
      <td>${money2(r.collected)}</td>
      <td><button class="table-button" data-basic-edit="customer" data-edit-id="${escapeHtml(r.customer_id)}">تعديل</button>
        <button class="table-button" data-account-statement="${escapeHtml(r.customer_id)}" data-account-type="customer">فتح الحساب</button></td></tr>`),
    totals: (rows) => `<span>عدد العملاء: <b>${qty(rows.length)}</b></span><span>المطلوب: <b>${money2(rows.reduce((a, r) => a + Number(r.amount_due || 0), 0))}</b></span><span>لصالح العميل: <b>${money2(rows.reduce((a, r) => a + Number(r.customer_credit || 0), 0))}</b></span><span>التحصيلات: <b>${money2(rows.reduce((a, r) => a + Number(r.collected || 0), 0))}</b></span>`,
    exportName: 'العملاء',
    exportHeaders: ['الكود', 'الاسم', 'المطلوب', 'لصالح العميل', 'التحصيلات'],
    exportRow: (r) => [r.code || '', r.name, r.amount_due, r.customer_credit, r.collected],
    after: async () => { bindInnerNav(); },
  });

  // الموديلات — الأحدث نشاطًا
  window.modelsView = listScreen({
    id: 'models', title: 'الموديلات', subtitle: 'تعريف الموديلات وسعر البيع، وكل موديل عنده كام قطعة جاهزة.',
    listTitle: 'كل الموديلات', listHint: 'الأحدث نشاطًا فوق (آخر قص أو بيع أو مرتجع).',
    actionHtml: '<button class="button" id="addModelBtn">＋ إضافة موديل</button>',
    table: 'v_model_activity', select: 'model_id,code,name,selling_price,last_cut_date,last_sale_date,last_return_date,returns_count,pieces_sold,last_activity_date',
    searchCols: ['code', 'name'], dateCol: 'last_activity_date', defaultSort: 'last_activity_date:desc',
    sorts: [['last_activity_date:desc', 'الأحدث نشاطًا'], ['code:asc', 'الكود'], ['returns_count:desc', 'الأكثر مرتجعات']],
    placeholder: '⌕ ابحث بالكود أو الاسم',
    headers: ['الكود', 'الموديل', 'سعر البيع', 'آخر نشاط', 'مرتجعات', ''],
    empty: 'لا توجد موديلات بعد.',
    rows: (rows) => rows.map((r) => {
      const act = String(r.last_activity_date || '').replace('0001-01-01', '');
      return `<tr>
        <td><b>${escapeHtml(r.code)}</b></td>
        <td>${escapeHtml(r.name)}<span class="subtext" style="display:block">آخر قص ${fmtDate(r.last_cut_date)} · آخر بيع ${fmtDate(r.last_sale_date)}</span></td>
        <td>${r.selling_price == null ? '—' : money2(r.selling_price)}</td>
        <td>${act ? escapeHtml(act.slice(0, 10)) : 'مفيش نشاط'}</td>
        <td>${qty(r.returns_count)}</td>
        <td><button class="table-button" data-nav="cutting">قص</button> <button class="table-button" data-basic-edit="model" data-edit-id="${escapeHtml(r.model_id)}">تعديل</button></td></tr>`;
    }),
    after: async () => {
      const b = document.getElementById('addModelBtn');
      if (b) b.onclick = () => { if (window.openModelCreate) window.openModelCreate(); };
      bindInnerNav();
    },
  });

  // القصات
  window.cutsTraceView = listScreen({
    id: 'cuts', title: 'القصات', subtitle: 'كل قصة: كام قطعة، مين خد منها، رجّع كام، وفاضل كام.',
    listTitle: 'كل القصات', listHint: 'الأحدث الأول افتراضيًا.',
    table: 'v_cutting_trace', select: 'cutting_id,document_number,cutting_date,actual_pieces,model_code,model_name,customer_name,pieces_sold,pieces_returned,pieces_net,pieces_remaining',
    searchCols: ['document_number', 'model_code', 'model_name', 'customer_name'], dateCol: 'cutting_date', defaultSort: 'cutting_date:desc',
    sorts: [['cutting_date:desc', 'الأحدث'], ['pieces_remaining:desc', 'الأكثر متبقي']],
    placeholder: '⌕ ابحث برقم المستند أو الموديل أو العميل',
    headers: ['المستند', 'التاريخ', 'الموديل', 'مقصوص', 'اتباع', 'اترجّع', 'صافي', 'متبقي'],
    empty: 'لا توجد قصات مسجلة بعد.',
    rows: (rows) => rows.map((r) => `<tr>
      <td><b>${escapeHtml(r.document_number)}</b></td>
      <td>${fmtDate(r.cutting_date)}</td>
      <td>${escapeHtml(r.model_code)} — ${escapeHtml(r.model_name)}</td>
      <td>${qty(r.actual_pieces)}</td>
      <td>${qty(r.pieces_sold)}</td>
      <td>${qty(r.pieces_returned)}</td>
      <td><b>${qty(r.pieces_net)}</b></td>
      <td>${qty(r.pieces_remaining)}</td></tr>`),
    totals: (rows) => `<span>عدد القصات: <b>${qty(rows.length)}</b></span><span>مقصوص: <b>${qty(rows.reduce((a, r) => a + Number(r.actual_pieces || 0), 0))}</b></span><span>اتباع: <b>${qty(rows.reduce((a, r) => a + Number(r.pieces_sold || 0), 0))}</b></span><span>متبقي: <b>${qty(rows.reduce((a, r) => a + Number(r.pieces_remaining || 0), 0))}</b></span>`,
    exportName: 'القصات',
    exportHeaders: ['المستند', 'التاريخ', 'الموديل', 'مقصوص', 'اتباع', 'اترجّع', 'صافي', 'متبقي'],
    exportRow: (r) => [r.document_number, fmtDate(r.cutting_date), `${r.model_code} — ${r.model_name}`,
      r.actual_pieces, r.pieces_sold, r.pieces_returned, r.pieces_net, r.pieces_remaining],
  });
})();
