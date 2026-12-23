/* مصنعي لايت — cuts_trace.js · «القصات»: كل قصة، كل عميل خد كام، ورجّع كام */
(() => {
  if (!document.getElementById('app')) return;

  async function cutsTraceView() {
    const rows = await fetchOne('v_cutting_trace',
      'cutting_id,document_number,cutting_date,actual_pieces,model_code,model_name,customer_id,customer_name,pieces_sold,amount_sold,pieces_returned,amount_returned,pieces_net,pieces_remaining,first_sale,last_sale');

    const byCut = new Map();
    rows.forEach((r) => {
      if (!byCut.has(r.cutting_id)) {
        byCut.set(r.cutting_id, {
          cutting_id: r.cutting_id, document_number: r.document_number, cutting_date: r.cutting_date,
          actual_pieces: Number(r.actual_pieces || 0), model_code: r.model_code, model_name: r.model_name,
          pieces_remaining: Number(r.pieces_remaining || 0), customers: [],
        });
      }
      const cut = byCut.get(r.cutting_id);
      cut.pieces_remaining = Number(r.pieces_remaining || 0);
      if (r.customer_id || Number(r.pieces_sold || 0) > 0 || Number(r.pieces_returned || 0) > 0) {
        cut.customers.push(r);
      }
    });
    const cuts = [...byCut.values()].sort((a, b) => String(b.cutting_date).localeCompare(String(a.cutting_date)));

    const totalPieces = cuts.reduce((s, c) => s + c.actual_pieces, 0);
    const totalRemaining = cuts.reduce((s, c) => s + c.pieces_remaining, 0);
    const totalSold = rows.reduce((s, r) => s + Number(r.pieces_sold || 0), 0);
    const totalReturned = rows.reduce((s, r) => s + Number(r.pieces_returned || 0), 0);

    const detailRows = (cut) => cut.customers.length
      ? cut.customers.map((c) => `<tr>
          <td>${escapeHtml(c.customer_name || 'عميل غير مسجل')}</td>
          <td>${qty(c.pieces_sold)}</td>
          <td>${money(c.amount_sold)}</td>
          <td>${qty(c.pieces_returned)}</td>
          <td>${money(c.amount_returned)}</td>
          <td><b>${qty(c.pieces_net)}</b></td>
          <td>${escapeHtml(c.last_sale || '—')}</td>
        </tr>`).join('')
      : `<tr><td colspan="7"><div class="empty-state compact"><b>القصة دي لسه ماتباعتش.</b><span>${qty(cut.pieces_remaining)} قطعة متبقية.</span></div></td></tr>`;

    const cards = cuts.map((cut) => `
      <div class="panel">
        <div class="panel-head">
          <div><h3>${escapeHtml(cut.document_number)} · ${escapeHtml(cut.model_code)} — ${escapeHtml(cut.model_name)}</h3>
          <span>${escapeHtml(cut.cutting_date || '—')} · مقصوص ${qty(cut.actual_pieces)} · متبقي <b>${qty(cut.pieces_remaining)}</b></span></div>
          <button type="button" class="button secondary" data-toggle-cut="${escapeHtml(cut.cutting_id)}">توزيع القصة</button>
        </div>
        <div id="cutDetail-${escapeHtml(cut.cutting_id)}" style="display:none">
          ${table(['العميل', 'خد كام', 'قيمتها', 'رجّع كام', 'قيمة المرتجع', 'صافي', 'آخر بيع'], detailRows(cut), 'مفيش عملاء على القصة دي.')}
        </div>
      </div>`).join('');

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>القصات</h2><p>كل قصة: كام قطعة، مين خد منها، رجّع كام، وفاضل كام.</p></div></div>
      <div class="stats-grid">
        ${statCard('✂', 'إجمالي القصص', qty(cuts.length), `${qty(totalPieces)} قطعة`)}
        ${statCard('▥', 'اتباع', qty(totalSold), 'قطعة')}
        ${statCard('↩', 'اترجّع', qty(totalReturned), 'قطعة')}
        ${statCard('◈', 'متبقي', qty(totalRemaining), 'قطعة جاهزة')}
      </div>
      ${cuts.length ? cards : '<div class="panel"><div class="empty-state"><b>لا توجد قصات مسجلة بعد.</b><span>ابدأ من شاشة «القص».</span></div></div>'}`;
    bindInnerNav();

    document.querySelectorAll('[data-toggle-cut]').forEach((btn) => {
      btn.onclick = () => {
        const box = document.getElementById(`cutDetail-${btn.dataset.toggleCut}`);
        if (!box) return;
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'توزيع القصة' : 'إغلاق';
      };
    });
  }

  window.cutsTraceView = cutsTraceView;
})();
