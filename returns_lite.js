/* مصنعي لايت — returns_lite.js
   المرتجع مستقل عن الفاتورة: العميل · الموديل · عدد القطع · سعر القطعة · السبب · حالة القطعة.
   بيعرّف window.openSaleDiscountReturn عشان زرار «مرتجع» جوه الفاتورة المطبوعة يفتح نفس الفورم. */
(() => {
  if (!document.getElementById('app')) return;

  const CONDITION_LABEL = { resellable: 'صالح للبيع', damaged: 'تالف' };

  const fmtDate = (v) => {
    if (!v) return '—';
    const s = String(v).slice(0, 10);
    return s === '0001-01-01' ? '—' : s;
  };

  /* ---------- فورم المرتجع ---------- */
  async function openReturnModal({ invoiceId = null, onDone = null } = {}) {
    document.getElementById('returnModal')?.remove();
    const [customers, models] = await Promise.all([refCustomers(), refModels()]);
    if (!customers.length) { alert('مفيش عملاء مسجلين. أضف عميل الأول من شاشة العملاء.'); return; }
    if (!models.length) { alert('مفيش موديلات مسجلة. أضف موديل الأول من شاشة الموديلات.'); return; }

    // الفاتورة (اختياري): بنجيب بياناتها بس لو الفورم اتفتح من جوه فاتورة
    let linkedSale = null;
    let linkedInvoice = null;
    if (invoiceId) {
      const { data: inv } = await client.from('v_invoice_balances')
        .select('invoice_id,invoice_number,sale_id,customer_id').eq('invoice_id', invoiceId).limit(1);
      if (inv?.[0]) {
        linkedInvoice = { invoice_number: inv[0].invoice_number, customer_id: inv[0].customer_id };
        linkedSale = inv[0].sale_id;
      }
    }

    const activity = await fetchOne('v_model_activity',
      'model_id,code,name,active,selling_price,last_cut_date,last_sale_date,last_return_date,returns_count,pieces_sold,last_activity_date');
    const sorted = activity.slice().sort((a, b) => {
      const da = String(a.last_activity_date || '').replace('0001-01-01', '');
      const db = String(b.last_activity_date || '').replace('0001-01-01', '');
      if (da === db) return String(a.code).localeCompare(String(b.code));
      return da < db ? 1 : -1;
    });
    let nextNumber = 'RET-001';
    try {
      const { count } = await client.from('returns').select('id', { count: 'exact', head: true });
      nextNumber = 'RET-' + String((count || 0) + 1).padStart(3, '0');
    } catch (_) { /* لو العد فشل، الرقم الافتراضي بيكفي والمستخدم يقدر يعدله */ }

    const modal = document.createElement('div');
    modal.id = 'returnModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" style="max-width:980px">
      <div class="modal-head"><div><span class="eyebrow">مرتجع عميل</span><h3>تسجيل مرتجع</h3>
        <span>القطع الصالحة ترجع للمخزون، والقيمة تبقى دائن على حساب العميل. الفاتورة مش إجبارية.</span></div>
        <button type="button" class="modal-close" data-close-return>×</button></div>
      <div class="modal-form">
        <div class="form-grid">
          <label>رقم المستند*<input id="rtNumber" required maxlength="60" value="${escapeHtml(nextNumber)}" /></label>
          <label>التاريخ*<input id="rtDate" type="date" required value="${today()}" /></label>
        </div>
        <div class="form-grid">
          <label>العميل*<select id="rtCustomer" required><option value="">اختر العميل</option>${customers.map((c) => `<option value="${c.id}">${escapeHtml(c.code || '')} — ${escapeHtml(c.name)}</option>`).join('')}</select></label>
          <label>حالة القطعة*<select id="rtCondition"><option value="resellable">صالح للبيع (يرجع المخزون)</option><option value="damaged">تالف (مش بيرجع المخزون)</option></select></label>
        </div>

        <div class="panel-subhead"><div><h4>الموديل*</h4><span>الأحدث نشاطًا فوق — آخر قص · آخر بيع · عدد المرتجعات</span></div></div>
        <input id="rtModelSearch" placeholder="⌕ ابحث بالكود أو الاسم" autocomplete="off" style="margin-bottom:10px" />
        <div id="rtModelList" style="max-height:260px;overflow:auto;border:1px solid #e2e8f0;border-radius:10px"></div>

        <div class="form-grid" style="margin-top:12px">
          <label>عدد القطع*<input id="rtQty" type="number" min="1" step="1" required placeholder="مثال: 5" /></label>
          <label>سعر القطعة*<input id="rtPrice" type="number" min="0" step="0.01" required placeholder="0" /></label>
        </div>
        <div class="allocation-total"><span>قيمة المرتجع</span><strong id="rtTotal">0 ج</strong></div>
        <label>السبب / ملاحظات<input id="rtReason" maxlength="240" placeholder="مثال: مقاس غلط" /></label>
        ${linkedInvoice ? `<div class="panel" style="margin:10px 0 0"><b>مرتبط بفاتورة:</b> ${escapeHtml(linkedInvoice.invoice_number)}</div>` : ''}
        <div id="rtStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-return>إلغاء</button><button type="button" class="button" id="rtSave">حفظ المرتجع</button></div>
      </div>
    </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelectorAll('[data-close-return]').forEach((b) => b.onclick = close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    const customerSel = modal.querySelector('#rtCustomer');
    if (linkedInvoice?.customer_id) customerSel.value = linkedInvoice.customer_id;

    let pickedModelId = null;
    const priceEl = modal.querySelector('#rtPrice');
    const qtyEl = modal.querySelector('#rtQty');
    const totalEl = modal.querySelector('#rtTotal');
    const statusEl = modal.querySelector('#rtStatus');

    const recompute = () => {
      const q = Number(qtyEl.value || 0);
      const p = Number(priceEl.value || 0);
      totalEl.textContent = money(q * p);
    };
    qtyEl.addEventListener('input', recompute);
    priceEl.addEventListener('input', recompute);

    const renderModels = (filter = '') => {
      const q = filter.trim().toLocaleLowerCase('ar');
      const list = sorted.filter((m) => !q || `${m.code || ''} ${m.name || ''}`.toLocaleLowerCase('ar').includes(q));
      const box = modal.querySelector('#rtModelList');
      box.innerHTML = list.length ? list.map((m) => {
        const active = m.model_id === pickedModelId;
        const bits = [];
        bits.push(`آخر قص ${fmtDate(m.last_cut_date)}`);
        bits.push(`آخر بيع ${fmtDate(m.last_sale_date)}`);
        bits.push(`مرتجعات ${qty(m.returns_count)}`);
        return `<button type="button" data-pick-model="${escapeHtml(m.model_id)}"
          style="display:block;width:100%;text-align:right;padding:9px 12px;border:0;border-bottom:1px solid #eef2f7;background:${active ? '#eef4f0' : 'transparent'};cursor:pointer">
          <b>${escapeHtml(m.code)}</b> — ${escapeHtml(m.name)}
          <span class="subtext" style="display:block;font-size:12px;color:#64748b">${escapeHtml(bits.join(' · '))}</span>
        </button>`;
      }).join('') : '<div class="empty-state compact"><b>مفيش موديل مطابق</b><span>جرّب كود أو اسم تاني.</span></div>';

      box.querySelectorAll('[data-pick-model]').forEach((btn) => {
        btn.onclick = async () => {
          pickedModelId = btn.dataset.pickModel;
          renderModels(modal.querySelector('#rtModelSearch').value);
          await fillPrice();
        };
      });
    };

    const fillPrice = async () => {
      const cust = customerSel.value;
      const model = sorted.find((m) => m.model_id === pickedModelId);
      let price = model?.selling_price;
      if (cust && pickedModelId) {
        const { data } = await client.from('v_customer_model_last_price')
          .select('last_price,last_sale_date').eq('customer_id', cust).eq('model_id', pickedModelId).limit(1);
        if (data?.[0]?.last_price != null) price = data[0].last_price;
      }
      priceEl.value = price == null ? '' : price;
      recompute();
    };

    customerSel.addEventListener('change', fillPrice);
    modal.querySelector('#rtModelSearch').addEventListener('input', (e) => renderModels(e.currentTarget.value));
    renderModels();

    modal.querySelector('#rtSave').onclick = async () => {
      const btn = modal.querySelector('#rtSave');
      const doc = modal.querySelector('#rtNumber').value.trim();
      const qtyVal = Number(qtyEl.value || 0);
      const priceVal = Number(priceEl.value || 0);
      if (!customerSel.value) { statusEl.className = 'modal-status error'; statusEl.textContent = 'اختر العميل.'; return; }
      if (!pickedModelId) { statusEl.className = 'modal-status error'; statusEl.textContent = 'اختر الموديل من القايمة.'; return; }
      if (!doc) { statusEl.className = 'modal-status error'; statusEl.textContent = 'اكتب رقم المستند.'; return; }
      if (!Number.isInteger(qtyVal) || qtyVal <= 0) { statusEl.className = 'modal-status error'; statusEl.textContent = 'عدد القطع لازم يكون رقم صحيح أكبر من صفر.'; return; }
      if (!Number.isFinite(priceVal) || priceVal < 0) { statusEl.className = 'modal-status error'; statusEl.textContent = 'سعر القطعة لازم يكون صفر أو أكبر.'; return; }

      btn.disabled = true;
      statusEl.className = 'modal-status info';
      statusEl.textContent = 'جارٍ حفظ المرتجع…';
      const { error } = await client.rpc('post_model_return', {
        p_return_number: doc,
        p_customer_id: customerSel.value,
        p_model_id: pickedModelId,
        p_quantity: qtyVal,
        p_unit_price: priceVal,
        p_return_date: modal.querySelector('#rtDate').value,
        p_condition: modal.querySelector('#rtCondition').value,
        p_reason: modal.querySelector('#rtReason').value.trim() || null,
        p_sale_id: linkedSale,
      });
      if (error) {
        statusEl.className = 'modal-status error';
        statusEl.textContent = `تعذر الحفظ: ${error.message}`;
        btn.disabled = false;
        return;
      }
      statusEl.className = 'modal-status success';
      statusEl.textContent = 'تم تسجيل المرتجع.';
      clearReadCache();
      const done = onDone;
      setTimeout(() => { close(); if (typeof done === 'function') done(); else renderRoute(true); }, 600);
    };
  }

  window.openSaleDiscountReturn = (opts = {}) => openReturnModal(opts);

  /* ---------- شاشة المرتجعات ---------- */
  async function returnsLiteView() {
    const [{ data: rets, error }, customers, models] = await Promise.all([
      client.from('returns').select('id,return_number,return_date,customer_id,model_id,quantity,unit_price,credit_amount,condition,reason,notes,sale_id'),
      refCustomers(),
      refModels(),
    ]);
    if (error) throw error;
    const custName = (id) => customers.find((c) => c.id === id)?.name || '—';
    const modelLabel = (id) => {
      const m = models.find((x) => x.id === id);
      return m ? `${m.code} — ${m.name}` : '—';
    };
    const list = (rets || []).slice().sort((a, b) => String(b.return_date).localeCompare(String(a.return_date)));

    const rows = list.map((r) => `<tr>
      <td><b>${escapeHtml(r.return_number)}</b></td>
      <td>${escapeHtml(r.return_date || '—')}</td>
      <td>${escapeHtml(custName(r.customer_id))}</td>
      <td>${escapeHtml(modelLabel(r.model_id))}</td>
      <td>${qty(r.quantity)}</td>
      <td>${money(r.unit_price)}</td>
      <td><b>${money(r.credit_amount)}</b></td>
      <td><span class="status-pill ${r.condition === 'damaged' ? 'neutral' : 'ok'}">${escapeHtml(CONDITION_LABEL[r.condition] || r.condition || '—')}</span></td>
      <td>${escapeHtml(r.reason || r.notes || '—')}</td>
    </tr>`);

    const totalPieces = list.reduce((s, r) => s + Number(r.quantity || 0), 0);
    const totalCredit = list.reduce((s, r) => s + Number(r.credit_amount || 0), 0);
    const damaged = list.filter((r) => r.condition === 'damaged').length;

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>المرتجعات</h2><p>بضاعة رجعت من عميل. القطع الصالحة ترجع للمخزون، والقيمة تبقى دائن على حسابه.</p></div>
        <button class="button" id="newReturn">＋ مرتجع جديد</button></div>
      <div class="stats-grid">
        ${statCard('↩', 'عدد المرتجعات', qty(list.length), 'مستند')}
        ${statCard('◈', 'قطع راجعة', qty(totalPieces), `${qty(damaged)} مرتجع فيه تالف`)}
        ${statCard('●', 'إجمالي الدائن', money(totalCredit), 'على حسابات العملاء')}
      </div>
      <div class="panel">
        <div class="panel-head"><div><h3>كل المرتجعات</h3><span>مفيش فلوس بتتحرك هنا — التحصيل بيتسجل من شاشة التحصيلات.</span></div></div>
        ${table(['رقم المستند', 'التاريخ', 'العميل', 'الموديل', 'القطع', 'سعر القطعة', 'القيمة', 'حالة القطعة', 'السبب'], rows, 'مفيش مرتجعات مسجلة.')}
      </div>`;
    bindInnerNav();
    document.getElementById('newReturn').onclick = () => openReturnModal({});
  }

  window.returnsLiteView = returnsLiteView;
})();
