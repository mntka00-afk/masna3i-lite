(() => {
  const client = window.__masna3iClient || window.supabase?.createClient?.(
    'https://gxzktpjojmrgedtpulrs.supabase.co',
    'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH'
  );
  if (!client) return;
  window.__masna3iClient = client;

  const today = () => new Date().toISOString().slice(0, 10);
  const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#039;', '"':'&quot;' }[c]));

  async function loadReadyModels() {
    const [{ data: ready, error: re }, { data: models, error: me }] = await Promise.all([
      client.from('v_ready_balances').select('model_id,model_code,model_name,ready_pieces').gt('ready_pieces', 0).order('model_code'),
      client.from('models').select('id,code,name,selling_price').eq('active', true).order('code'),
    ]);
    if (re) throw re;
    if (me) throw me;
    const map = new Map((models || []).map((m) => [m.id, m]));
    return (ready || []).map((r) => ({ ...r, selling_price: map.get(r.model_id)?.selling_price ?? null }));
  }

  function lineTemplate(rows, index) {
    const options = rows.map((m) => `<option value="${m.model_id}" data-price="${m.selling_price ?? ''}">${esc(m.model_code)} — ${esc(m.model_name)} (الجاهز: ${m.ready_pieces})</option>`).join('');
    return `<div class="purchase-line sale-line" data-sale-line="${index}">
      <label>الموديل<select data-sale-model required><option value="">اختر الموديل من الجاهز للبيع</option>${options}</select></label>
      <label>الكمية<input data-sale-qty type="number" min="1" step="1" required placeholder="مثال: 2" /></label>
      <label>سعر البيع للقطعة<input data-sale-price type="number" min="0" step="0.01" required /></label>
      <button type="button" class="button secondary" data-remove-sale-line ${index === 0 ? 'disabled' : ''}>حذف</button>
    </div>`;
  }

  async function openSaleModal(mode = 'normal') {
    mode = 'normal'; // النسخة المختصرة: بيع عادي فقط (مفيش بيع تصفية)
    const clearance = mode === 'clearance';
    const title = clearance ? 'بيع تصفية' : 'بيع جديد';
    const description = clearance
      ? 'بيع تصفية من الجاهز للبيع فقط، مع حفظ سعر البيع الفعلي وقت العملية.'
      : 'البيع من الجاهز للبيع فقط، والبيع الجزئي ومتعدد الموديلات مسموح.';
    const submitLabel = clearance ? 'تسجيل بيع التصفية' : 'تسجيل البيع';
    const rpcName = clearance ? 'post_clearance_sale_and_invoice_v2' : 'post_sale_and_invoice_v2';

    let ready;
    try { ready = await loadReadyModels(); } catch (e) { alert(`تعذر تحميل الجاهز للبيع: ${e.message}`); return; }
    if (!ready.length) {
      alert('لا توجد قطع جاهزة للبيع متاحة للبيع حاليًا.');
      return;
    }

    document.querySelector('.modal-backdrop.sale-modal')?.remove();
    const { data: customers, error: customersError } = await client.from('customers').select('id,code,name').eq('active', true).order('name');
    if (customersError) { alert(`تعذر تحميل العملاء: ${customersError.message}`); return; }
    const optionsCustomers = (customers || []).map((c) => `<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop sale-modal';
    modal.innerHTML = `<div class="modal-card sale-modal-card" role="dialog" aria-modal="true">
      <div class="modal-head"><div><h3>${title}</h3><span>${description}</span></div><button type="button" class="modal-close" data-close-sale>×</button></div>
      <form id="saleForm" class="modal-form">
        <div class="form-grid">
          <label>رقم الفاتورة<input id="saleInvoice" required maxlength="80" placeholder="مثال: INV-001" /></label>
          <label>تاريخ البيع<input id="saleDate" type="date" value="${today()}" required /></label>
        </div>
        <div class="form-grid">
    <label>نوع العميل
      <select id="saleCustomerType">
        <option value="registered">عميل مسجل</option>
        <option value="external">عميل خارجي</option>
      </select>
    </label>
    <div id="registeredCustomerWrap" style="display:flex;gap:10px;align-items:end">
      <label style="flex:1">العميل
        <select id="saleCustomer"><option value="">بدون عميل محدد</option>${optionsCustomers}</select>
      </label>
      <button type="button" class="button secondary" id="addCustomerFromSale">＋ إضافة عميل</button>
    </div>
    <label id="externalCustomerWrap" style="display:none">اسم العميل الخارجي
      <input id="externalCustomerName" maxlength="160" placeholder="اكتب اسم العميل على الفاتورة" />
      <small class="field-help">لن يتم إنشاء حساب عميل تلقائيًا.</small>
    </label>
  </div>
        <div class="panel-subhead"><div><h4>الدفع</h4><span>النقدي بيعمل تحصيل تلقائي مربوط بالفاتورة. الآجل بيسيب المتبقي على حساب العميل.</span></div></div>
        <div class="form-grid">
          <label>نوع الدفع
            <select id="saleTerms"><option value="cash">نقدي</option><option value="credit">آجل</option></select>
          </label>
          <label id="saleMethodWrap">طريقة الدفع
            <select id="saleMethod"><option value="cash">كاش</option><option value="cheque">شيك</option></select>
          </label>
          <label id="salePaidWrap">المبلغ المدفوع
            <input id="salePaid" type="number" min="0" step="0.01" value="0" />
            <small class="field-help" id="salePaidHelp">بيتظبط لوحده على إجمالي الفاتورة، وتقدر تعدّله.</small>
          </label>
        </div>
        <div class="panel-subhead"><div><h4>بنود البيع</h4><span>كل بند يُخصم من الجاهز للبيع عند التسجيل.</span></div><button type="button" class="button secondary" id="addSaleLine">＋ إضافة موديل</button></div>
        <div id="saleLines">${lineTemplate(ready, 0)}</div>
        ${clearance ? `<label>الإجمالي المتفق عليه (اختياري)
          <input id="saleAgreedTotal" type="number" min="0" step="0.01" placeholder="مثال: 2000 — لو سيبته فاضي كل بند بسعره" />
          <small class="field-help">لو كتبت إجمالي، البرنامج يوزعه على البنود بنسبة التكلفة الأصلية لكل بند، والبند الأخير يظبط الكسر.</small>
        </label>` : ''}
        <label>ملاحظات<textarea id="saleNotes" rows="2" placeholder="اختياري"></textarea></label>
        <div id="saleStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-sale>إلغاء</button><button type="submit" class="button" id="saleSubmit">${submitLabel}</button></div>
      </form>
    </div>`;
    document.body.appendChild(modal);

    const close = () => modal.remove();
    const customerType = modal.querySelector('#saleCustomerType');
    const registeredWrap = modal.querySelector('#registeredCustomerWrap');
    const externalWrap = modal.querySelector('#externalCustomerWrap');
    const syncCustomerType = () => {
      const external = customerType.value === 'external';
      registeredWrap.style.display = external ? 'none' : 'flex';
      externalWrap.style.display = external ? 'block' : 'none';
    };
    customerType.addEventListener('change', syncCustomerType);
    syncCustomerType();

    /* ---- الدفع: نقدي/آجل + كاش/شيك + المبلغ ---- */
    const termsSel = modal.querySelector('#saleTerms');
    const methodWrap = modal.querySelector('#saleMethodWrap');
    const paidWrap = modal.querySelector('#salePaidWrap');
    const paidInput = modal.querySelector('#salePaid');
    const saleTotal = () => [...modal.querySelectorAll('[data-sale-line]')].reduce((sum, line) => {
      const q = Number(line.querySelector('[data-sale-qty]').value || 0);
      const pr = Number(line.querySelector('[data-sale-price]').value || 0);
      return sum + (q > 0 && pr > 0 ? q * pr : 0);
    }, 0);
    const syncPayment = () => {
      const cash = termsSel.value === 'cash';
      methodWrap.style.display = cash ? '' : 'none';
      paidWrap.style.display = cash ? '' : 'none';
      if (cash && (!paidInput.value || Number(paidInput.value) === 0)) {
        const t = saleTotal();
        if (t > 0) paidInput.value = t.toFixed(2);
      }
      if (cash && paidInput.dataset.touched !== 'true') {
        const t = saleTotal();
        if (t > 0) paidInput.value = t.toFixed(2);
      }
    };
    termsSel.addEventListener('change', syncPayment);
    paidInput.addEventListener('input', () => { paidInput.dataset.touched = 'true'; });
    modal.addEventListener('input', (e) => {
      if (e.target.matches('[data-sale-qty],[data-sale-price]')) syncPayment();
    });
    syncPayment();

    modal.querySelector('#addCustomerFromSale').onclick = () => {
      if (window.__openCustomerModal) window.__openCustomerModal();
    };
    modal.querySelectorAll('[data-close-sale]').forEach((b) => b.onclick = close);

    const lines = modal.querySelector('#saleLines');
    let lineCount = 1;
    const bindLine = (row) => {
      const model = row.querySelector('[data-sale-model]');
      const price = row.querySelector('[data-sale-price]');
      model.addEventListener('change', () => {
        const selected = model.selectedOptions[0];
        const raw = selected?.dataset?.price ?? '';
        price.value = raw === '' ? '' : raw;
      });
      row.querySelector('[data-remove-sale-line]')?.addEventListener('click', () => {
        if (lines.querySelectorAll('[data-sale-line]').length > 1) row.remove();
      });
    };
    lines.querySelectorAll('[data-sale-line]').forEach(bindLine);
    modal.querySelector('#addSaleLine').onclick = () => {
      lines.insertAdjacentHTML('beforeend', lineTemplate(ready, lineCount++));
      bindLine(lines.lastElementChild);
    };

    modal.querySelector('#saleForm').onsubmit = async (event) => {
      event.preventDefault();
      const submit = modal.querySelector('#saleSubmit');
      const status = modal.querySelector('#saleStatus');
      submit.disabled = true;
      status.className = 'modal-status info';
      status.textContent = 'جارٍ تسجيل البيع وإصدار الفاتورة…';

      try {
        const rows = [...lines.querySelectorAll('[data-sale-line]')];
        const pItems = rows.map((row) => ({
          model_id: row.querySelector('[data-sale-model]').value,
          quantity: Number(row.querySelector('[data-sale-qty]').value),
          unit_price: Number(row.querySelector('[data-sale-price]').value),
        }));
        if (pItems.some((x) => !x.model_id || !Number.isInteger(x.quantity) || x.quantity <= 0 || !Number.isFinite(x.unit_price) || x.unit_price < 0)) {
          throw new Error('راجع الموديل والكمية وسعر البيع في كل بند.');
        }
        const external = customerType.value === 'external';
        const externalName = modal.querySelector('#externalCustomerName').value.trim();
        if (external && !externalName) throw new Error('اكتب اسم العميل الخارجي.');
        const registeredCustomerId = external ? null : (modal.querySelector('#saleCustomer').value || null);

        const agreedField = modal.querySelector('#saleAgreedTotal');
        const agreedRaw = agreedField ? agreedField.value.trim() : '';
        const agreedTotal = agreedRaw === '' ? null : Number(agreedRaw);
        if (agreedTotal !== null && (!Number.isFinite(agreedTotal) || agreedTotal < 0)) {
          throw new Error('الإجمالي المتفق عليه لازم يكون رقم صفر أو أكبر.');
        }
        const useAgreed = clearance && agreedTotal !== null;

        /* الدفع: نقدي بيعمل تحصيل تلقائي، آجل بيسيب المتبقي على العميل */
        const terms = termsSel.value;
        const method = terms === 'cash' ? modal.querySelector('#saleMethod').value : null;
        const paidAmount = terms === 'cash' ? Number(paidInput.value || 0) : 0;
        const computedTotal = saleTotal();
        if (terms === 'cash') {
          if (!registeredCustomerId) throw new Error('التحصيل التلقائي يحتاج عميلًا مسجلًا. اختار عميل أو حوّل الفاتورة لآجل.');
          if (!(paidAmount > 0)) throw new Error('اكتب المبلغ المدفوع (أكبر من صفر) أو حوّل الفاتورة لآجل.');
          if (computedTotal > 0 && paidAmount > computedTotal + 0.004) throw new Error('المبلغ المدفوع أكبر من إجمالي الفاتورة.');
        }

        const { data, error } = useAgreed
          ? await client.rpc('post_clearance_sale_and_invoice_v3', {
              p_invoice_number: modal.querySelector('#saleInvoice').value.trim(),
              p_sale_date: modal.querySelector('#saleDate').value,
              p_items: pItems,
              p_customer_id: registeredCustomerId,
              p_external_customer_name: external ? externalName : null,
              p_notes: modal.querySelector('#saleNotes').value.trim() || null,
              p_agreed_total: agreedTotal,
            })
          : await client.rpc('post_sale_with_payment', {
              p_invoice_number: modal.querySelector('#saleInvoice').value.trim(),
              p_sale_date: modal.querySelector('#saleDate').value,
              p_items: pItems,
              p_customer_id: registeredCustomerId,
              p_external_customer_name: external ? externalName : null,
              p_notes: modal.querySelector('#saleNotes').value.trim() || null,
              p_payment_terms: terms,
              p_payment_method: method,
              p_paid_amount: paidAmount,
            });
        if (error) throw error;
        status.className = 'modal-status success';
        const payLine = terms === 'cash'
          ? ` — نقدي (${method === 'cheque' ? 'شيك تحت التحصيل' : 'كاش'}) بمبلغ ${Number(paidAmount).toLocaleString('ar-EG')} ج`
          : ' — آجل (المتبقي على حساب العميل)';
        status.textContent = useAgreed
          ? `تم تسجيل بيع التصفية بإجمالي متفق عليه ${agreedTotal} ج، موزع على البنود. رقم العملية: ${data?.invoice_id || 'تم الإنشاء'}`
          : `تم تسجيل البيع وإصدار الفاتورة بنجاح${payLine}. رقم العملية: ${data?.invoice_id || 'تم الإنشاء'}`;
        setTimeout(() => { close(); location.hash = 'sales'; clearReadCache(); renderRoute(true); }, 700);
      } catch (e) {
        status.className = 'modal-status error';
        status.textContent = `تعذر تسجيل البيع: ${e.message}`;
        submit.disabled = false;
      }
    };
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('.hero .button[data-sale-kind]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    openSaleModal(button.dataset.saleKind);
  }, true);

  async function salesView() {
    const invoices = await fetchOne('v_invoice_totals', 'invoice_id,invoice_number,invoice_date,customer_id,invoice_total');
    const customers = await fetchOne('customers', 'id,name');
    const tr = invoices.map((r) => `<tr><td>${escapeHtml(r.invoice_number)}</td><td>${escapeHtml(customers.find((c)=>c.id===r.customer_id)?.name || '—')}</td><td>${escapeHtml(r.invoice_date)}</td><td>${money(r.invoice_total)}</td><td><button class="table-button" data-invoice="${r.invoice_id}">الفاتورة</button></td></tr>`);
    document.getElementById('view').innerHTML = `<div class="hero"><div><h2>المبيعات</h2><p>البيع من الجاهز للبيع فقط — البيع الجزئي ومتعدد الموديلات.</p></div><div class="button-row"><button class="button" data-sale-kind="normal">＋ بيع جديد</button></div></div><div class="panel purchase-note"><b>قاعدة تشغيلية:</b> الفاتورة تُنشأ مع البيع، ويمكن أن تحتوي على أكثر من موديل.</div><div class="panel">${table(['الفاتورة','العميل','التاريخ','الإجمالي',''], tr, 'لا توجد مبيعات حتى الآن.')}</div>`;
    document.querySelectorAll('[data-invoice]').forEach((b)=>b.addEventListener('click',()=>{ location.hash='invoices'; state.invoiceId=b.dataset.invoice; renderRoute(); }));
  }
  window.salesView = salesView;
})();
