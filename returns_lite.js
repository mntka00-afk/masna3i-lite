/* مصنعي لايت — returns_lite.js
   المرتجع: بضاعة ترجع للمخزون، وقيد دائن على حساب العميل. مفيش فلوس بتتحرك.
   بيعرّف window.openSaleDiscountReturn عشان زرار «مرتجع» جوه الفاتورة المطبوعة يشتغل. */
(() => {
  if (!document.getElementById('app')) return;

  async function loadInvoiceContext(invoiceId) {
    const { data: inv, error: invError } = await client.from('invoices')
      .select('id,sale_id,invoice_number,invoice_date').eq('id', invoiceId).single();
    if (invError) throw invError;
    const [{ data: lines, error: linesError }, { data: rets, error: retsError }] = await Promise.all([
      client.from('sale_lines').select('id,model_id,quantity,unit_price').eq('sale_id', inv.sale_id),
      client.from('returns').select('id,return_number,return_lines(sale_line_id,quantity)').eq('sale_id', inv.sale_id),
    ]);
    if (linesError) throw linesError;
    if (retsError) throw retsError;
    const returnedByLine = new Map();
    (rets || []).forEach((r) => (r.return_lines || []).forEach((rl) => {
      returnedByLine.set(rl.sale_line_id, (returnedByLine.get(rl.sale_line_id) || 0) + Number(rl.quantity || 0));
    }));
    return { inv, lines: lines || [], returns: rets || [], returnedByLine };
  }

  async function openReturnModal({ invoiceId = null, onDone = null } = {}) {
    document.getElementById('returnModal')?.remove();
    const models = await refModels();
    const modelLabel = (id) => {
      const m = models.find((x) => x.id === id);
      return m ? `${m.code} — ${m.name}` : '—';
    };

    let targetInvoiceId = invoiceId;
    let invoices = [];
    let customers = [];
    if (!targetInvoiceId) {
      const [balances, custs] = await Promise.all([
        fetchOne('v_invoice_balances', 'invoice_id,invoice_number,invoice_date,customer_id,invoice_total,outstanding_total'),
        refCustomers(),
      ]);
      invoices = balances.slice().sort((a, b) => String(b.invoice_date).localeCompare(String(a.invoice_date)));
      customers = custs;
    }

    const modal = document.createElement('div');
    modal.id = 'returnModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" style="max-width:980px">
      <div class="modal-head"><div><span class="eyebrow">مرتجع عميل</span><h3>تسجيل مرتجع</h3><span>القطع ترجع للمخزون، والقيمة تبقى دائن على حساب العميل.</span></div><button type="button" class="modal-close" data-close-return>×</button></div>
      <div id="returnBody" class="modal-form"><div class="empty-state"><b>جارٍ التحميل…</b></div></div>
    </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelectorAll('[data-close-return]').forEach((b) => b.onclick = close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    const body = modal.querySelector('#returnBody');

    const renderInvoiceForm = async (id) => {
      body.innerHTML = '<div class="empty-state"><b>جارٍ تحميل الفاتورة…</b></div>';
      let ctx;
      try { ctx = await loadInvoiceContext(id); }
      catch (e) { body.innerHTML = `<div class="modal-status error">تعذر تحميل الفاتورة: ${escapeHtml(e.message)}</div>`; return; }
      const nextNumber = 'RET-' + String((ctx.returns.length || 0) + 1).padStart(3, '0');
      const rows = ctx.lines.map((l) => {
        const already = ctx.returnedByLine.get(l.id) || 0;
        const max = Number(l.quantity) - already;
        return `<tr>
          <td>${escapeHtml(modelLabel(l.model_id))}</td>
          <td>${qty(l.quantity)}</td>
          <td>${qty(already)}</td>
          <td><b>${qty(max)}</b></td>
          <td>${money(l.unit_price)}</td>
          <td><input type="number" min="0" max="${max}" step="1" value="0" data-return-qty="${escapeHtml(l.id)}" data-max="${max}" style="width:90px" ${max <= 0 ? 'disabled' : ''} /></td>
        </tr>`;
      }).join('');
      const priorDocs = ctx.returns.length
        ? `<div class="panel" style="margin-top:12px"><div class="panel-head"><div><h3>مرتجعات سابقة على الفاتورة</h3></div></div>${table(['رقم المستند', 'قطع'], ctx.returns.map((r) => `<tr><td><b>${escapeHtml(r.return_number)}</b></td><td>${qty((r.return_lines || []).reduce((s, x) => s + Number(x.quantity || 0), 0))}</td></tr>`), 'مفيش مرتجعات سابقة.')}</div>`
        : '';
      body.innerHTML = `
        <div class="form-grid">
          <label>رقم مستند المرتجع*<input id="returnDoc" required maxlength="60" value="${escapeHtml(nextNumber)}" /></label>
          <label>تاريخ المرتجع*<input id="returnDate" type="date" required value="${today()}" /></label>
        </div>
        <div class="panel" style="margin:0 0 12px">
          <div class="panel-head"><div><h3>فاتورة ${escapeHtml(ctx.inv.invoice_number)}</h3><span>${escapeHtml(ctx.inv.invoice_date || '')}</span></div></div>
          ${table(['الموديل', 'مباع', 'مرتجع قبل كده', 'المتاح للإرجاع', 'سعر القطعة', 'كمية المرتجع'], rows, 'الفاتورة ملهاش بنود.')}
        </div>
        <label>سبب / ملاحظات<input id="returnNotes" maxlength="240" placeholder="مثال: مقاس غلط" /></label>
        <div class="allocation-total"><span>قيمة المرتجع</span><strong id="returnTotal">0 ج</strong></div>
        <div id="returnStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-return>إلغاء</button><button type="button" class="button" id="saveReturn">حفظ المرتجع</button></div>
        ${priorDocs}`;
      modal.querySelectorAll('[data-close-return]').forEach((b) => b.onclick = close);

      const recompute = () => {
        let total = 0;
        modal.querySelectorAll('[data-return-qty]').forEach((input) => {
          const max = Number(input.dataset.max || 0);
          let v = Math.floor(Number(input.value || 0));
          if (!Number.isFinite(v) || v < 0) v = 0;
          if (v > max) v = max;
          if (String(v) !== input.value) input.value = v;
          const line = ctx.lines.find((l) => l.id === input.dataset.returnQty);
          total += v * Number(line?.unit_price || 0);
        });
        const el = modal.querySelector('#returnTotal');
        if (el) el.textContent = money(total);
        return total;
      };
      modal.querySelectorAll('[data-return-qty]').forEach((input) => input.addEventListener('input', recompute));

      modal.querySelector('#saveReturn').onclick = async () => {
        const status = modal.querySelector('#returnStatus');
        const btn = modal.querySelector('#saveReturn');
        const doc = modal.querySelector('#returnDoc').value.trim();
        const lines = [];
        modal.querySelectorAll('[data-return-qty]').forEach((input) => {
          const q = Math.floor(Number(input.value || 0));
          if (q > 0) lines.push({ sale_line_id: input.dataset.returnQty, quantity: q });
        });
        if (!doc) { status.className = 'modal-status error'; status.textContent = 'اكتب رقم مستند المرتجع.'; return; }
        if (!lines.length) { status.className = 'modal-status error'; status.textContent = 'اكتب كمية في بند واحد على الأقل.'; return; }
        btn.disabled = true;
        status.className = 'modal-status info';
        status.textContent = 'جارٍ حفظ المرتجع…';
        const { error } = await client.rpc('post_sale_return', {
          p_return_number: doc,
          p_sale_id: ctx.inv.sale_id,
          p_return_date: modal.querySelector('#returnDate').value,
          p_lines: lines,
          p_notes: modal.querySelector('#returnNotes').value.trim() || null,
        });
        if (error) {
          status.className = 'modal-status error';
          status.textContent = `تعذر الحفظ: ${error.message}`;
          btn.disabled = false;
          return;
        }
        status.className = 'modal-status success';
        status.textContent = 'تم تسجيل المرتجع.';
        clearReadCache();
        const done = onDone;
        setTimeout(() => { close(); if (typeof done === 'function') done(); else renderRoute(true); }, 600);
      };
      recompute();
    };

    if (targetInvoiceId) {
      await renderInvoiceForm(targetInvoiceId);
    } else {
      const options = invoices.map((r) => {
        const cust = customers.find((c) => c.id === r.customer_id)?.name || 'بدون عميل';
        return `<option value="${r.invoice_id}">${escapeHtml(r.invoice_number)} — ${escapeHtml(cust)} — ${money(r.invoice_total)}</option>`;
      }).join('');
      body.innerHTML = `
        <label>الفاتورة*<select id="returnInvoice"><option value="">اختر الفاتورة</option>${options}</select></label>
        <div id="returnStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-return>إلغاء</button><button type="button" class="button" id="returnPickNext">التالي</button></div>`;
      modal.querySelectorAll('[data-close-return]').forEach((b) => b.onclick = close);
      modal.querySelector('#returnPickNext').onclick = async () => {
        const id = modal.querySelector('#returnInvoice').value;
        if (!id) { modal.querySelector('#returnStatus').textContent = 'اختر الفاتورة الأول.'; return; }
        targetInvoiceId = id;
        await renderInvoiceForm(id);
      };
    }
  }

  window.openSaleDiscountReturn = (opts = {}) => openReturnModal(opts);

  async function returnsLiteView() {
    const [{ data: rets, error }, balances, customers] = await Promise.all([
      client.from('returns').select('id,return_number,return_date,notes,sale_id,created_at,return_lines(quantity,financial_credit_amount)'),
      fetchOne('v_invoice_balances', 'invoice_id,invoice_number,sale_id,customer_id'),
      refCustomers(),
    ]);
    if (error) throw error;
    const bySale = new Map(balances.map((b) => [b.sale_id, b]));
    const list = (rets || []).slice().sort((a, b) => String(b.return_date).localeCompare(String(a.return_date)));

    const rows = list.map((r) => {
      const pieces = (r.return_lines || []).reduce((s, x) => s + Number(x.quantity || 0), 0);
      const credit = (r.return_lines || []).reduce((s, x) => s + Number(x.financial_credit_amount || 0), 0);
      const inv = bySale.get(r.sale_id);
      const cust = customers.find((c) => c.id === inv?.customer_id)?.name || '—';
      return `<tr>
        <td><b>${escapeHtml(r.return_number)}</b></td>
        <td>${escapeHtml(r.return_date || '—')}</td>
        <td>${escapeHtml(inv?.invoice_number || '—')}</td>
        <td>${escapeHtml(cust)}</td>
        <td>${qty(pieces)}</td>
        <td><b>${money(credit)}</b></td>
        <td>${escapeHtml(r.notes || '—')}</td>
      </tr>`;
    });

    const totalPieces = list.reduce((s, r) => s + (r.return_lines || []).reduce((a, x) => a + Number(x.quantity || 0), 0), 0);
    const totalCredit = list.reduce((s, r) => s + (r.return_lines || []).reduce((a, x) => a + Number(x.financial_credit_amount || 0), 0), 0);

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>المرتجعات</h2><p>بضاعة رجعت من عميل. القطع ترجع للمخزون والقيمة تبقى دائن على حسابه.</p></div><button class="button" id="newReturn">＋ مرتجع جديد</button></div>
      <div class="stats-grid">
        ${statCard('↩', 'عدد المرتجعات', qty(list.length), 'مستند')}
        ${statCard('◈', 'قطع رجعت', qty(totalPieces), 'دخلت المخزون تاني')}
        ${statCard('●', 'إجمالي الدائن', money(totalCredit), 'على حسابات العملاء')}
      </div>
      <div class="panel">
        <div class="panel-head"><div><h3>كل المرتجعات</h3><span>مفيش فلوس بتتحرك هنا — التحصيل بيتسجل من شاشة التحصيلات.</span></div></div>
        ${table(['رقم المستند', 'التاريخ', 'الفاتورة', 'العميل', 'قطع', 'القيمة', 'ملاحظات'], rows, 'مفيش مرتجعات مسجلة.')}
      </div>`;
    bindInnerNav();
    document.getElementById('newReturn').onclick = () => openReturnModal({});
  }

  window.returnsLiteView = returnsLiteView;
})();
