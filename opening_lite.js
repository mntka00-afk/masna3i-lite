/* مصنعي لايت — opening_lite.js · أرصدة البداية (نقدية · بنك · رصيد عميل · جاهز) */
(() => {
  if (!document.getElementById('app')) return;

  const KIND_LABEL = {
    cash: 'نقدية', bank: 'بنك', customer_receivable: 'رصيد عميل', ready: 'بضاعة جاهزة',
    supplier_payable: 'رصيد مورد', cheques_under_collection: 'شيكات تحت التحصيل',
  };
  let editingId = null;

  function syncFields() {
    const kind = document.getElementById('obKind').value;
    const set = (id, show) => { const el = document.getElementById(id); if (el) el.style.display = show ? '' : 'none'; };
    set('obAccountWrap', kind === 'cash' || kind === 'bank');
    set('obCustomerWrap', kind === 'customer_receivable');
    set('obSupplierWrap', kind === 'supplier_payable');
    set('obModelWrap', kind === 'ready');
    set('obQtyWrap', kind === 'ready');
    set('obAmountWrap', kind !== 'ready');
    set('obCostWrap', kind === 'ready');
  }

  async function openingLiteView() {
    const [balances, accounts, customers, models, moneyAccounts] = await Promise.all([
      fetchOne('v_opening_balances', 'id,kind,effective_date,account_id,customer_id,model_id,supplier_id,quantity,unit_cost,amount,notes'),
      refAccounts(),
      refCustomers(),
      refModels(),
      fetchOne('v_money_balances', 'account_id,name,kind,balance'),
    ]);
    const suppliers = await fetchOne('v_supplier_balances', 'supplier_id,name,code,balance');
    const nameOf = (list, id) => list.find((x) => x.id === id)?.name || '—';
    const codeOf = (list, id) => {
      const row = list.find((x) => x.id === id);
      return row ? `${row.code || ''} ${row.name || ''}`.trim() : '—';
    };

    const rows = balances
      .slice()
      .sort((a, b) => String(b.effective_date).localeCompare(String(a.effective_date)))
      .map((r) => {
        const detail = r.kind === 'cash' || r.kind === 'bank'
          ? `${nameOf(accounts, r.account_id)}`
          : r.kind === 'customer_receivable'
            ? codeOf(customers, r.customer_id)
            : r.kind === 'supplier_payable'
              ? codeOf(suppliers.map((x) => ({ id: x.supplier_id, code: x.code, name: x.name })), r.supplier_id)
              : r.kind === 'cheques_under_collection'
                ? 'شيكات لسه بتتحصل'
                : `${codeOf(models, r.model_id)} · ${qty(r.quantity)} قطعة × ${money(r.unit_cost)}`;
        const value = r.kind === 'ready' ? money(Number(r.quantity || 0) * Number(r.unit_cost || 0)) : money(r.amount);
        return `<tr>
          <td>${typeof window.__fmtDate === 'function' ? window.__fmtDate(r.effective_date) : escapeHtml(r.effective_date || '—')}</td>
          <td><span class="status-pill neutral">${escapeHtml(KIND_LABEL[r.kind] || r.kind)}</span></td>
          <td>${escapeHtml(detail)}</td>
          <td><b>${value}</b></td>
          <td>${escapeHtml(r.notes || '—')}</td>
          <td>${(r.kind === 'supplier_payable' || r.kind === 'cheques_under_collection')
              ? '<span class="subtext">اتسجل كحركة — يتعكس من شاشة الموردين/التحصيلات</span>'
              : `<button class="table-button" data-ob-edit="${escapeHtml(r.id)}">تعديل</button> <button class="table-button" data-ob-delete="${escapeHtml(r.id)}">حذف</button>`}</td>
        </tr>`;
      });

    const moneyRows = moneyAccounts.map((m) => `<tr>
      <td>${escapeHtml(m.name)}</td>
      <td><span class="status-pill neutral">${m.kind === 'cash' ? 'نقدية' : 'بنك'}</span></td>
      <td><b>${moneyWithSign(m.balance)}</b></td>
    </tr>`);

    const accountOptions = accounts.filter((a) => a.active !== false)
      .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} — ${a.kind === 'cash' ? 'نقدية' : 'بنك'}</option>`).join('');
    const customerOptions = customers.map((c) => `<option value="${c.id}">${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`).join('');
    const modelOptions = models.map((m) => `<option value="${m.id}">${escapeHtml(m.code)} — ${escapeHtml(m.name)}</option>`).join('');

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>أرصدة البداية</h2><p>ابدأ من موقف المصنع الحقيقي: كاش، بنك، اللي على العملاء، والبضاعة الجاهزة.</p></div></div>
      <div class="panel">
        <div class="panel-head"><div><h3 id="obFormTitle">إضافة رصيد افتتاحي</h3><span>الحفظ يسجّل الحركة مرة واحدة. التعديل والحذف مسموحين طول ما الرصيد ماتحركش.</span></div></div>
        <form id="obForm" class="stack-form">
          <div class="form-grid">
            <label>النوع*<select id="obKind" required>
              <option value="cash">نقدية (خزينة)</option>
              <option value="bank">بنك</option>
              <option value="customer_receivable">رصيد عميل (عليه فلوس)</option>
              <option value="supplier_payable">رصيد مورد (عليه فلوس)</option>
              <option value="cheques_under_collection">شيكات لسه بتتحصل</option>
              <option value="ready">بضاعة جاهزة (قطع)</option>
            </select></label>
            <label>التاريخ*<input id="obDate" type="text" inputmode="numeric" maxlength="10" placeholder="يوم/شهر/سنة" required value="${today().slice(8,10)}/${today().slice(5,7)}/${today().slice(0,4)}" /></label>
          </div>
          <div class="form-grid" id="obAccountWrap">
            <label>الحساب*<select id="obAccount"><option value="">اختر الحساب</option>${accountOptions}</select></label>
            <div></div>
          </div>
          <div class="form-grid" id="obCustomerWrap" style="display:none">
            <label>العميل*<select id="obCustomer"><option value="">اختر العميل</option>${customerOptions}</select></label>
            <div></div>
          </div>
          <div class="form-grid" id="obSupplierWrap" style="display:none">
            <label>المورد*<select id="obSupplier"><option value="">اختر المورد</option>${(suppliers || []).map((x) => `<option value="${x.supplier_id}">${escapeHtml((x.code ? x.code + ' — ' : '') + x.name)}</option>`).join('')}</select></label>
            <div></div>
          </div>
          <div class="form-grid" id="obModelWrap" style="display:none">
            <label>الموديل*<select id="obModel"><option value="">اختر الموديل</option>${modelOptions}</select></label>
            <div></div>
          </div>
          <div class="form-grid">
            <label id="obAmountWrap">المبلغ*<input id="obAmount" type="number" min="0" step="0.01" placeholder="مثال: 50000" /></label>
            <label id="obQtyWrap" style="display:none">عدد القطع*<input id="obQty" type="number" min="1" step="1" placeholder="مثال: 100" /></label>
            <label id="obCostWrap" style="display:none">تكلفة القطعة*<input id="obCost" type="number" min="0" step="0.01" placeholder="مثال: 120" /></label>
          </div>
          <label>ملاحظات<input id="obNotes" maxlength="240" placeholder="اختياري" /></label>
          <div id="obStatus" class="modal-status"></div>
          <div class="modal-actions"><button type="button" class="button secondary" id="obReset">إلغاء التعديل</button><button type="submit" class="button" id="obSubmit">حفظ</button></div>
        </form>
      </div>
      <div class="panel">
        <div class="panel-head"><div><h3>أرصدة الخزنة والبنك</h3><span>الرصيد الحالي = الافتتاحي + التحصيلات.</span></div></div>
        ${table(['الحساب', 'النوع', 'الرصيد'], moneyRows, 'مفيش حسابات نقدية أو بنك بعد.')}
      </div>
      <div class="panel">
        <div class="panel-head"><div><h3>كل الإعدادات الافتتاحية</h3><span>أي سطر هنا بيتعدل أو بيتحذف طول ما ماتحركش.</span></div></div>
        ${table(['التاريخ', 'النوع', 'التفاصيل', 'القيمة', 'ملاحظات', ''], rows, 'مفيش إعداد افتتاحي مسجل.')}
      </div>`;
    bindInnerNav();

    const kindEl = document.getElementById('obKind');
    kindEl.onchange = syncFields;
    syncFields();

    const resetForm = () => {
      editingId = null;
      document.getElementById('obFormTitle').textContent = 'إضافة رصيد افتتاحي';
      document.getElementById('obSubmit').textContent = 'حفظ';
      document.getElementById('obForm').reset();
      document.getElementById('obDate').value = today();
      document.getElementById('obStatus').textContent = '';
      syncFields();
    };
    document.getElementById('obReset').onclick = resetForm;

    document.querySelectorAll('[data-ob-edit]').forEach((btn) => {
      btn.onclick = () => {
        const r = balances.find((x) => x.id === btn.dataset.obEdit);
        if (!r) return;
        editingId = r.id;
        document.getElementById('obFormTitle').textContent = 'تعديل رصيد افتتاحي';
        document.getElementById('obSubmit').textContent = 'حفظ التعديل';
        kindEl.value = r.kind;
        document.getElementById('obDate').value = r.effective_date || today();
        document.getElementById('obAccount').value = r.account_id || '';
        document.getElementById('obCustomer').value = r.customer_id || '';
        document.getElementById('obModel').value = r.model_id || '';
        document.getElementById('obAmount').value = r.amount ?? '';
        document.getElementById('obQty').value = r.quantity ?? '';
        document.getElementById('obCost').value = r.unit_cost ?? '';
        document.getElementById('obNotes').value = r.notes || '';
        syncFields();
        document.getElementById('obForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });

    document.querySelectorAll('[data-ob-delete]').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('تحذف السطر ده؟ الحركة المرتبطة بيه هتتشال كمان.')) return;
        const { error } = await client.rpc('delete_opening_balance', { p_opening_balance_id: btn.dataset.obDelete });
        if (error) { alert(`تعذر الحذف: ${error.message}`); return; }
        clearReadCache();
        renderRoute(true);
      };
    });

    document.getElementById('obForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = document.getElementById('obStatus');
      const submit = document.getElementById('obSubmit');
      const kind = kindEl.value;
      const amountRaw = document.getElementById('obAmount').value.trim();
      const qtyRaw = document.getElementById('obQty').value.trim();
      const costRaw = document.getElementById('obCost').value.trim();
      const payload = {
        p_kind: kind,
        p_effective_date: (() => {
          const raw = String(document.getElementById('obDate').value || '').trim();
          const m = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
          return m ? `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}` : raw;
        })(),
        p_account_id: (kind === 'cash' || kind === 'bank') ? (document.getElementById('obAccount').value || null) : null,
        p_customer_id: kind === 'customer_receivable' ? (document.getElementById('obCustomer').value || null) : null,
        p_model_id: kind === 'ready' ? (document.getElementById('obModel').value || null) : null,
        p_quantity: kind === 'ready' ? Number(qtyRaw) : null,
        p_unit_cost: kind === 'ready' ? Number(costRaw) : null,
        p_amount: kind === 'ready' ? null : (amountRaw === '' ? null : Number(amountRaw)),
        p_notes: document.getElementById('obNotes').value.trim() || null,
      };
      const supplierId = kind === 'supplier_payable' ? (document.getElementById('obSupplier')?.value || null) : null;
      if ((kind === 'cash' || kind === 'bank') && (!payload.p_account_id || payload.p_amount === null)) {
        status.className = 'modal-status error'; status.textContent = 'اختر الحساب واكتب المبلغ.'; return;
      }
      if (kind === 'customer_receivable' && (!payload.p_customer_id || payload.p_amount === null)) {
        status.className = 'modal-status error'; status.textContent = 'اختر العميل واكتب المبلغ.'; return;
      }
      if (kind === 'ready' && (!payload.p_model_id || !(payload.p_quantity > 0) || payload.p_unit_cost === null)) {
        status.className = 'modal-status error'; status.textContent = 'اختر الموديل واكتب عدد القطع وتكلفة القطعة.'; return;
      }
      if (kind === 'supplier_payable' && (!supplierId || payload.p_amount === null)) {
        status.className = 'modal-status error'; status.textContent = 'اختر المورد واكتب المبلغ.'; return;
      }
      if (kind === 'cheques_under_collection' && !(payload.p_amount > 0)) {
        status.className = 'modal-status error'; status.textContent = 'اكتب مبلغ الشيكات.'; return;
      }
      submit.disabled = true;
      status.className = 'modal-status info';
      status.textContent = 'جارٍ الحفظ…';
      const rpc = editingId ? 'update_opening_balance' : 'post_opening_balance_v2';
      const args = editingId
        ? { p_opening_balance_id: editingId, ...payload }
        : { ...payload, p_supplier_id: supplierId };
      const { error } = await client.rpc(rpc, args);
      submit.disabled = false;
      if (error) { status.className = 'modal-status error'; status.textContent = `تعذر الحفظ: ${error.message}`; return; }
      status.className = 'modal-status success';
      status.textContent = 'تم الحفظ.';
      clearReadCache();
      setTimeout(() => renderRoute(true), 500);
    });
  }

  window.openingLiteView = openingLiteView;
})();
