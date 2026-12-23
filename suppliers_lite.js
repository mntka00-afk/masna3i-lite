/* مصنعي لايت — suppliers_lite.js · الموردين: دفتر فلوس بسيط (إضافة / دفعة) + كشف حساب + عكس مرقّم */
(() => {
  if (!document.getElementById('app')) return;
  const client = window.__masna3iClient || window.supabase?.createClient?.(
    'https://gxzktpjojmrgedtpulrs.supabase.co',
    'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH'
  );
  if (!client) return;

  const money2 = (v) => money(v);
  const d = (v) => (typeof window.__fmtDate === 'function' ? window.__fmtDate(v) : (v || '—'));

  function toolbar(id) {
    return `<div class="list-toolbar">
      <input class="list-search" id="${id}-q" placeholder="⌕ ابحث باسم المورد أو الكود" autocomplete="off" />
      <select id="${id}-sort" class="list-sort">
        <option value="balance:desc">الأكثر مستحقًا</option>
        <option value="name:asc">الاسم</option>
        <option value="payments:desc">الأكثر دفعات</option>
      </select>
      <button type="button" class="button secondary" id="${id}-clear">مسح</button>
      <button type="button" class="button secondary" id="${id}-export">⤓ Excel</button>
    </div>`;
  }

  async function loadSuppliers() {
    const { data, error } = await client.from('v_supplier_balances')
      .select('supplier_id,code,name,phone,charges,payments,balance,active').order('name');
    if (error) throw error;
    return data || [];
  }

  function exportCsv(name, headers, rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  window.suppliersView = async function suppliersView() {
    const view = document.getElementById('view');
    let rows = [];
    let q = '', sort = 'balance:desc';
    view.innerHTML = `
      <div class="hero"><div><h2>الموردين</h2><p>دفتر فلوس: إضافة (مستحق للمورد) ودفعة (تخرج من الخزنة). الرصيد = الإضافات − الدفعات.</p></div>
        <button class="button" id="newSupplierBtn">＋ مورد جديد</button></div>
      <div class="panel">
        <div class="panel-head"><div><h3>كل الموردين</h3><span>اللي ليه فلوس عندنا الأول.</span></div></div>
        ${toolbar('sup')}
        <div id="sup-body"><div class="empty-state"><b>جارٍ التحميل…</b></div></div>
      </div>`;
    const body = document.getElementById('sup-body');

    const render = () => {
      const term = q.trim();
      let list = rows.filter((r) => !term || `${r.name} ${r.code || ''}`.toLowerCase().includes(term.toLowerCase()));
      const [col, dir] = sort.split(':');
      list.sort((a, b) => {
        const av = col === 'name' ? String(a.name) : Number(a[col] || 0);
        const bv = col === 'name' ? String(b.name) : Number(b[col] || 0);
        return dir === 'asc' ? (av > bv ? 1 : av < bv ? -1 : 0) : (av < bv ? 1 : av > bv ? -1 : 0);
      });
      body.innerHTML = '';
      if (term) body.insertAdjacentHTML('beforeend', `<div class="list-result-count">${qty(list.length)} نتيجة${term ? ` لـ«${escapeHtml(term)}»` : ''}</div>`);
      if (!list.length) {
        body.insertAdjacentHTML('beforeend', `<div class="empty-state"><b>${rows.length ? 'مفيش نتايج' : 'مفيش موردين مسجلين'}</b><span>${rows.length ? 'جرّب كلمة بحث تانية.' : 'ابدأ بـ«مورد جديد».'}</span></div>`);
        return;
      }
      const tr = list.map((r) => `<tr>
        <td><b>${escapeHtml(r.code || '—')}</b></td>
        <td><b>${escapeHtml(r.name)}</b>${r.phone ? `<span class="subtext" style="display:block">${escapeHtml(r.phone)}</span>` : ''}</td>
        <td>${money2(r.charges)}</td>
        <td>${money2(r.payments)}</td>
        <td><b>${money2(r.balance)}</b></td>
        <td><button class="table-button" data-sup-statement="${escapeHtml(r.supplier_id)}">كشف الحساب</button>
            <button class="table-button" data-sup-add="${escapeHtml(r.supplier_id)}" data-sup-name="${escapeHtml(r.name)}">＋ إضافة</button>
            <button class="table-button" data-sup-pay="${escapeHtml(r.supplier_id)}" data-sup-name="${escapeHtml(r.name)}">دفعة</button></td></tr>`).join('');
      body.insertAdjacentHTML('beforeend', table(['الكود', 'المورد', 'الإضافات', 'الدفعات', 'الرصيد', ''], tr, ''));
      body.insertAdjacentHTML('beforeend', `<div class="list-totals"><span>عدد الموردين: <b>${qty(list.length)}</b></span><span>إجمالي الإضافات: <b>${money2(list.reduce((a, r) => a + Number(r.charges || 0), 0))}</b></span><span>إجمالي الدفعات: <b>${money2(list.reduce((a, r) => a + Number(r.payments || 0), 0))}</b></span><span>إجمالي الرصيد: <b>${money2(list.reduce((a, r) => a + Number(r.balance || 0), 0))}</b></span></div>`);
      bindInnerNav();
    };

    const load = async () => {
      try { rows = await loadSuppliers(); } catch (e) { body.innerHTML = `<div class="modal-status error">تعذر تحميل الموردين: ${escapeHtml(e.message)}</div>`; return; }
      render();
    };

    document.getElementById('sup-q').addEventListener('input', (e) => { q = e.currentTarget.value; render(); });
    document.getElementById('sup-sort').addEventListener('change', (e) => { sort = e.currentTarget.value; render(); });
    document.getElementById('sup-clear').onclick = () => { q = ''; document.getElementById('sup-q').value = ''; render(); };
    document.getElementById('sup-export').onclick = () => exportCsv('الموردين', ['الكود', 'المورد', 'الهاتف', 'الإضافات', 'الدفعات', 'الرصيد'],
      rows.map((r) => [r.code || '', r.name, r.phone || '', r.charges, r.payments, r.balance]));
    document.getElementById('newSupplierBtn').onclick = () => openSupplierModal();
    body.addEventListener('click', (e) => {
      const st = e.target.closest('[data-sup-statement]');
      const ad = e.target.closest('[data-sup-add]');
      const py = e.target.closest('[data-sup-pay]');
      if (st) { location.hash = `supplier-${st.dataset.supStatement}`; }
      if (ad) openMovementModal(ad.dataset.supAdd, ad.dataset.supName, 'charge');
      if (py) openMovementModal(py.dataset.supPay, py.dataset.supName, 'payment');
    });
    await load();
  };

  function modalShell(id, title, sub, fieldsHtml, submitLabel) {
    document.getElementById(id)?.remove();
    const m = document.createElement('div');
    m.id = id; m.className = 'modal-backdrop';
    m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
      <div class="modal-head"><div><h3>${title}</h3><span>${escapeHtml(sub)}</span></div><button type="button" class="modal-close" data-close>×</button></div>
      <form class="modal-form">${fieldsHtml}
        <div class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close>إلغاء</button><button type="submit" class="button">${submitLabel}</button></div>
      </form></div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    m.querySelectorAll('[data-close]').forEach((b) => b.onclick = close);
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    return { m, form: m.querySelector('form'), status: m.querySelector('.modal-status'), close };
  }

  function openSupplierModal() {
    const { form, status, close } = modalShell('supNewModal', 'مورد جديد', 'اسم المورد وبس — الباقي اختياري.',
      `<label>اسم المورد*<input name="name" required maxlength="160" /></label>
       <div class="form-grid"><label>الكود<input name="code" maxlength="40" /></label><label>الهاتف<input name="phone" maxlength="40" inputmode="tel" /></label></div>`, 'حفظ');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      status.className = 'modal-status info'; status.textContent = 'جارٍ الحفظ…';
      const { error } = await client.rpc('post_supplier', {
        p_name: String(fd.get('name') || '').trim(),
        p_code: String(fd.get('code') || '').trim() || null,
        p_phone: String(fd.get('phone') || '').trim() || null,
        p_notes: null,
      });
      if (error) { status.className = 'modal-status error'; status.textContent = `تعذر الحفظ: ${error.message}`; return; }
      close(); clearReadCache(); renderRoute(true);
    });
  }

  function openMovementModal(supplierId, supplierName, kind) {
    const isPay = kind === 'payment';
    const { form, status, close } = modalShell('supMoveModal', isPay ? 'دفعة لمورد' : 'إضافة على المورد',
      `${supplierName} — ${isPay ? 'المبلغ هيخرج من الخزنة.' : 'مبلغ مستحق للمورد (بضاعة أو حساب).'}`,
      `<div class="form-grid">
         <label>المبلغ*<input name="amount" type="number" min="0.01" step="0.01" required /></label>
         <label>التاريخ<input name="date" type="text" inputmode="numeric" placeholder="يوم/شهر/سنة" value="${d(new Date().toISOString().slice(0,10))}" maxlength="10" /></label>
       </div>
       ${isPay ? `<label>طريقة الدفع<select name="method"><option value="cash">كاش</option><option value="cheque">شيك</option></select></label>` : ''}
       <label>وصف قصير<input name="desc" maxlength="160" placeholder="اختياري — مثال: توريد قماش" /></label>`, isPay ? 'تسجيل الدفعة' : 'تسجيل الإضافة');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const rawDate = String(fd.get('date') || '').trim();
      let iso = new Date().toISOString().slice(0, 10);
      if (rawDate) {
        const m = rawDate.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
        if (!m) { status.className = 'modal-status error'; status.textContent = 'التاريخ لازم يكون يوم/شهر/سنة.'; return; }
        iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      }
      status.className = 'modal-status info'; status.textContent = 'جارٍ التسجيل…';
      const { error } = await client.rpc('post_supplier_movement', {
        p_supplier_id: supplierId,
        p_kind: kind,
        p_amount: Number(fd.get('amount') || 0),
        p_movement_date: iso,
        p_description: String(fd.get('desc') || '').trim() || null,
        p_account_id: null,
        p_payment_method: isPay ? String(fd.get('method') || 'cash') : null,
      });
      if (error) { status.className = 'modal-status error'; status.textContent = `تعذر التسجيل: ${error.message}`; return; }
      close();
      if (typeof window.refreshMoneyChip === 'function') window.refreshMoneyChip();
      /* تحذير الخزنة السالبة زي باقي النظام: مسموح بس ظاهر */
      if (isPay) {
        try {
          const { data: bal } = await client.from('v_money_balances').select('kind,balance');
          const cash = (bal || []).filter((r) => r.kind === 'cash').reduce((a, r) => a + Number(r.balance || 0), 0);
          if (cash < 0) setStatus(`تنبيه: الخزنة بقت بالسالب (${cash.toLocaleString('ar-EG')} ج). الدفعة اتسجلت، راجع الخزنة.`, 'error');
        } catch (e) { /* التحذير مش حرج */ }
      }
      clearReadCache(); renderRoute(true);
    });
  }

  window.supplierStatementView = async function supplierStatementView() {
    const id = (location.hash || '').replace('#', '').replace('supplier-', '');
    const view = document.getElementById('view');
    view.innerHTML = '<div class="panel empty-state"><b>جارٍ فتح كشف الحساب…</b></div>';
    try { await renderStatement(id, view); }
    catch (err) { console.error(err); view.innerHTML = `<div class="panel modal-status error">تعذر فتح الكشف: ${escapeHtml(err.message)}</div>`; }
  };

  async function renderStatement(id, view) {
    const [{ data: sup, error: e1 }, { data: moves, error: e2 }] = await Promise.all([
      client.from('v_supplier_balances').select('*').eq('supplier_id', id).maybeSingle(),
      client.from('v_supplier_statement').select('*').eq('supplier_id', id).order('movement_date').order('created_at'),
    ]);
    if (e1 || e2) { view.innerHTML = `<div class="panel modal-status error">تعذر تحميل الكشف: ${escapeHtml((e1 || e2).message)}</div>`; return; }
    if (!sup) { view.innerHTML = '<div class="panel empty-state"><b>المورد غير موجود</b></div>'; return; }
    const rowsHtml = (moves || []).map((r) => `<tr>
      <td>${d(r.movement_date)}</td>
      <td>${escapeHtml(r.description || (r.kind === 'charge' ? 'إضافة' : 'دفعة'))}${r.reversal_of_id ? ' <span class="status-pill neutral">عكس</span>' : ''}</td>
      <td>${r.kind === 'charge' ? money2(r.amount) : '—'}</td>
      <td>${r.kind === 'payment' ? money2(r.amount) : '—'}</td>
      <td><b>${money2(r.running_balance)}</b></td>
      <td>${r.reversal_of_id ? '' : `<button class="table-button" data-sup-reverse="${escapeHtml(r.id)}">عكس</button>`}</td></tr>`).join('');
    view.innerHTML = `
      <div class="hero"><div><h2>${escapeHtml(sup.name)}</h2><p>كشف حساب المورد — الرصيد الحالي <b>${money2(sup.balance)}</b></p></div>
        <div class="button-row"><button class="button secondary" data-nav="suppliers">↩ رجوع للموردين</button>
          <button class="button" id="supAddBtn">＋ إضافة</button><button class="button secondary" id="supPayBtn">دفعة</button></div></div>
      <div class="stats-grid three">
        <div class="stat-card"><div><span>الإضافات</span><strong>${money2(sup.charges)}</strong></div></div>
        <div class="stat-card"><div><span>الدفعات</span><strong>${money2(sup.payments)}</strong></div></div>
        <div class="stat-card"><div><span>الرصيد</span><strong>${money2(sup.balance)}</strong></div></div>
      </div>
      <div class="panel"><div class="panel-head"><div><h3>الحركات</h3><span>الأقدم الأول — الرصيد بعد كل حركة.</span></div></div>
        ${(moves || []).length ? table(['التاريخ', 'الوصف', 'إضافة', 'دفعة', 'الرصيد بعد الحركة', ''], rowsHtml, '') : '<div class="empty-state"><b>مفيش حركات</b><span>ابدأ بإضافة أو دفعة.</span></div>'}
      </div>`;
    document.getElementById('supAddBtn').onclick = () => openMovementModal(sup.supplier_id, sup.name, 'charge');
    document.getElementById('supPayBtn').onclick = () => openMovementModal(sup.supplier_id, sup.name, 'payment');
    view.querySelectorAll('[data-sup-reverse]').forEach((b) => {
      b.onclick = async () => {
        const reason = prompt('سبب عكس الحركة (اختياري):') || '';
        b.disabled = true;
        const { error } = await client.rpc('reverse_supplier_movement', { p_movement_id: b.dataset.supReverse, p_reason: reason || null });
        if (error) { b.disabled = false; setStatus(`تعذر العكس: ${error.message}`, 'error'); return; }
        setStatus('اتسجل مستند عكس للحركة.', 'ok');
        if (typeof window.refreshMoneyChip === 'function') window.refreshMoneyChip();
        clearReadCache(); renderRoute(true);
      };
    });
    bindInnerNav();
  }
})();
