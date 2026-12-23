/* مصنعي لايت — cutting_lite.js · شاشة القصة: موديل + قطع + تاريخ → جاهز للبيع */
(() => {
  if (!document.getElementById('app')) return;

  async function cuttingLiteView() {
    const [trace, models] = await Promise.all([
      fetchOne('v_cutting_trace', 'cutting_id,document_number,cutting_date,actual_pieces,model_code,model_name,pieces_remaining'),
      refModels(),
    ]);
    const byDoc = new Map();
    trace.forEach((r) => {
      if (!byDoc.has(r.cutting_id)) byDoc.set(r.cutting_id, { ...r });
    });
    const cuts = [...byDoc.values()].sort((a, b) => String(b.cutting_date).localeCompare(String(a.cutting_date)));

    const modelOptions = models.filter((m) => m.active !== false)
      .map((m) => `<option value="${m.id}">${escapeHtml(m.code)} — ${escapeHtml(m.name)}</option>`).join('');

    const rows = cuts.map((c) => `<tr>
      <td><b>${escapeHtml(c.document_number)}</b></td>
      <td>${escapeHtml(c.cutting_date || '—')}</td>
      <td>${escapeHtml(c.model_code)} — ${escapeHtml(c.model_name)}</td>
      <td>${qty(c.actual_pieces)}</td>
      <td><b>${qty(c.pieces_remaining)}</b></td>
      <td><button class="table-button" data-nav="cuts">توزيع القصة</button></td>
    </tr>`);

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>القص</h2><p>سجّل القصة مرة واحدة: عدد القطع يدخل «جاهز للبيع» فورًا.</p></div></div>
      <div class="panel">
        <div class="panel-head"><div><h3>قصة جديدة</h3><span>كل قصة لها رقم مستند؛ إعادة الحفظ بنفس الرقم لا تكرر المستند.</span></div></div>
        <form id="cutForm" class="stack-form">
          <div class="form-grid">
            <label>رقم المستند*<input id="cutDoc" required maxlength="60" placeholder="CUT-001" value="CUT-${String(cuts.length + 1).padStart(3, '0')}" /></label>
            <label>تاريخ القص*<input id="cutDate" type="date" required value="${today()}" /></label>
          </div>
          <div class="form-grid">
            <label>الموديل*<select id="cutModel" required><option value="">اختر الموديل</option>${modelOptions}</select></label>
            <label>عدد القطع*<input id="cutPieces" type="number" min="1" step="1" required placeholder="مثال: 200" /></label>
          </div>
          <div class="form-grid">
            <label>تكلفة القطعة (اختياري)<input id="cutCost" type="number" min="0" step="0.01" placeholder="0" /></label>
            <label>ملاحظات<input id="cutNotes" maxlength="240" placeholder="اختياري" /></label>
          </div>
          <div id="cutStatus" class="modal-status"></div>
          <div class="modal-actions"><button type="submit" class="button" id="cutSubmit">حفظ القصة</button></div>
        </form>
      </div>
      <div class="panel">
        <div class="panel-head"><div><h3>آخر القصات</h3><span>القطع المتبقية من كل قصة بعد البيع والمرتجعات.</span></div></div>
        ${table(['رقم المستند', 'التاريخ', 'الموديل', 'قطع مقصوصة', 'متبقي', ''], rows, 'لا توجد قصات مسجلة بعد.')}
      </div>`;
    bindInnerNav();

    const form = document.getElementById('cutForm');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = document.getElementById('cutSubmit');
      const status = document.getElementById('cutStatus');
      const modelId = document.getElementById('cutModel').value;
      const pieces = Number(document.getElementById('cutPieces').value);
      const doc = document.getElementById('cutDoc').value.trim();
      if (!modelId) { status.className = 'modal-status error'; status.textContent = 'اختر الموديل.'; return; }
      if (!doc) { status.className = 'modal-status error'; status.textContent = 'اكتب رقم المستند.'; return; }
      if (!Number.isInteger(pieces) || pieces <= 0) { status.className = 'modal-status error'; status.textContent = 'عدد القطع لازم يكون رقم صحيح أكبر من صفر.'; return; }
      const costRaw = document.getElementById('cutCost').value.trim();
      submit.disabled = true;
      status.className = 'modal-status info';
      status.textContent = 'جارٍ حفظ القصة…';
      const { error } = await client.rpc('post_cut_to_ready', {
        p_model_id: modelId,
        p_cutting_date: document.getElementById('cutDate').value,
        p_actual_pieces: pieces,
        p_document_number: doc,
        p_unit_cost: costRaw === '' ? 0 : Number(costRaw),
        p_notes: document.getElementById('cutNotes').value.trim() || null,
      });
      if (error) {
        status.className = 'modal-status error';
        status.textContent = `تعذر الحفظ: ${error.message}`;
        submit.disabled = false;
        return;
      }
      status.className = 'modal-status success';
      status.textContent = `تم تسجيل القصة ${doc} — ${qty(pieces)} قطعة دخلت جاهز للبيع.`;
      clearReadCache();
      setTimeout(() => renderRoute(true), 600);
    });
  }

  window.cuttingLiteView = cuttingLiteView;
})();
