/* ===== shell.js ===== */
/* مصنعي لايت — shell.js
   العميل + الدخول + الملاحة + المساعدين + كاش المرجعيات. */
const SUPABASE_URL = 'https://gxzktpjojmrgedtpulrs.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH';

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
window.__masna3iClient = client;
const app = document.getElementById('app');

const INITIAL_AUTH_URL = {
  hash: (typeof location !== 'undefined' ? location.hash : '') || '',
  search: (typeof location !== 'undefined' ? location.search : '') || '',
};
const RECOVERY_HASH = /type=recovery/.test(INITIAL_AUTH_URL.hash);
const RECOVERY_QUERY = /(^|[?&])reset=1(&|$)/.test(INITIAL_AUTH_URL.search);
const RECOVERY_LINK_ERROR = /error=/.test(INITIAL_AUTH_URL.hash) && /otp_expired|access_denied|invalid|expired/i.test(INITIAL_AUTH_URL.hash);
if (RECOVERY_HASH || RECOVERY_QUERY) window.__masna3iRecoveryMode = true;
if (RECOVERY_LINK_ERROR) { window.__masna3iRecoveryMode = true; window.__masna3iRecoveryError = true; }
try {
  const authCode = new URLSearchParams(INITIAL_AUTH_URL.search).get('code');
  if (authCode) { window.__masna3iRecoveryMode = true; client.auth.exchangeCodeForSession(authCode).catch(() => {}); }
} catch (_) {}

const NAV = [
  ['ready', '◈', 'جاهز للبيع'],
  ['sales', '▥', 'المبيعات'],
  ['invoices', '▤', 'الفواتير'],
  ['returns', '↩', 'المرتجعات'],
  ['collections', '▣', 'التحصيلات'],
  ['cutting', '✂', 'القص'],
  ['cuts', '◫', 'القصات'],
  ['models', '✦', 'الموديلات'],
  ['suppliers', '▦', 'الموردين'],
  ['opening', '◐', 'أرصدة البداية'],
  ['customers', '●', 'العملاء'],
];

const NAV_GROUPS = [
  { label: 'البيع والتحصيل', ids: ['ready', 'sales', 'customers', 'invoices', 'returns', 'collections'] },
  { label: 'الإنتاج', ids: ['cutting', 'cuts', 'models'] },
  { label: 'البيانات', ids: ['suppliers', 'opening'] },
];

const ROUTES = {
  ready: 'readyView',
  sales: 'salesView',
  invoices: 'invoicesView',
  returns: 'returnsLiteView',
  collections: 'collectionsView',
  cutting: 'cuttingLiteView',
  cuts: 'cutsTraceView',
  models: 'modelsView',
  opening: 'openingLiteView',
  suppliers: 'suppliersView',
  customers: 'customersView',
};

const state = { membership: null, factory: null, user: null, modelId: null, invoiceId: null };
let routeInFlight = null;
let renderToken = 0;

const READ_CACHE = new Map();
const READ_CACHE_TTL = 30 * 1000;      // شاشات: ٣٠ ثانية
const REF_CACHE = new Map();
const REF_CACHE_TTL = 5 * 60 * 1000;   // مرجعيات: ٥ دقايق

const currency = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const money = (value) => `${currency.format(Number(value || 0))} ج`;
const isNegativeMoney = (value) => Number(value || 0) < -0.004;
const moneyWithSign = (value) => isNegativeMoney(value)
  ? `<span class="amount-negative" title="رصيد سالب">⚠ ${money(value)}</span>`
  : money(value);
const qty = (value) => number.format(Number(value || 0));
const UNIT_LABELS = { meter: 'متر', piece: 'قطعة', kg: 'كيلو' };
const unitLabel = (unit) => UNIT_LABELS[unit] || unit || '';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);

function pageTitle(key) { return NAV.find(([id]) => id === key)?.[2] || 'مصنعي'; }

function setStatus(text, kind = '') {
  const node = document.querySelector('.global-status');
  if (!node) return;
  node.textContent = text || '';
  node.className = `global-status ${kind}`;
}

async function fetchOne(table, select = '*') {
  const key = `${table}|${select}`;
  const cached = READ_CACHE.get(key);
  const now = Date.now();
  if (cached && (now - cached.at) < READ_CACHE_TTL) return cached.data;
  const { data, error } = await client.from(table).select(select);
  if (error) throw error;
  const rows = data || [];
  READ_CACHE.set(key, { at: now, data: rows });
  return rows;
}

/* مرجعيات تتحمل مرة وتفضل في الكاش دقايق */
async function fetchRef(name, table, select, order) {
  const key = `${name}|${table}|${select}`;
  const cached = REF_CACHE.get(key);
  const now = Date.now();
  if (cached && (now - cached.at) < REF_CACHE_TTL) return cached.data;
  let q = client.from(table).select(select);
  if (order) q = q.order(order);
  const { data, error } = await q;
  if (error) throw error;
  const rows = data || [];
  REF_CACHE.set(key, { at: now, data: rows });
  return rows;
}
const refModels = () => fetchRef('models', 'models', 'id,code,name,selling_price,active', 'code');
const refCustomers = () => fetchRef('customers', 'customers', 'id,code,name,phone,address,active', 'name');
const refAccounts = () => fetchRef('accounts', 'money_accounts', 'id,name,kind,active', 'name');

function clearReadCache() { READ_CACHE.clear(); REF_CACHE.clear(); }

function statCard(icon, label, value, meta = '') {
  return `<div class="stat-card"><div class="stat-icon">${icon}</div><div><span>${label}</span><strong>${value}</strong><small>${meta}</small></div></div>`;
}

function table(headers, rows, empty = 'لا توجد حركات مسجلة حتى الآن.') {
  const body = Array.isArray(rows) ? rows.join('') : String(rows ?? '');
  if (!body) return `<div class="empty-state"><b>${empty}</b><span>البيانات ستظهر هنا عند تسجيل أول حركة فعلية.</span></div>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/* ---------- شاشات الدخول ---------- */
function loginScreen(message = '') {
  app.innerHTML = `
    <div class="auth-shell"><div class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت</small></div></div>
      <div class="global-status error">${escapeHtml(message)}</div>
      <h1>تسجيل الدخول</h1>
      <form id="loginForm" class="stack-form">
        <label>البريد الإلكتروني<input id="email" type="email" autocomplete="email" required /></label>
        <label>كلمة المرور<input id="password" type="password" autocomplete="current-password" required /></label>
        <button type="submit">دخول</button>
      </form>
      <button type="button" id="signupLink" class="button secondary" style="margin-top:14px;width:100%">إنشاء حساب جديد</button>
      <button type="button" id="forgotLink" class="link-button" style="margin-top:14px">نسيت كلمة المرور؟</button>
    </div></div>`;
  document.getElementById('signupLink').onclick = () => signupScreen();
  document.getElementById('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('جارٍ تسجيل الدخول…');
    const { error } = await client.auth.signInWithPassword({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value,
    });
    if (error) return setStatus(`تعذر تسجيل الدخول: ${error.message}`, 'error');
    await route();
  });
  document.getElementById('forgotLink').onclick = () => resetRequestScreen(document.getElementById('email').value.trim());
}

function signupScreen(message = '', kind = '') {
  app.innerHTML = `
    <div class="auth-shell"><div class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت</small></div></div>
      <h1>إنشاء حساب</h1>
      <p class="muted">حساب واحد للمصنع. بعد التسجيل هتكتب اسم المصنع وتبدأ.</p>
      <div class="global-status ${kind}">${escapeHtml(message)}</div>
      <form id="signupForm" class="stack-form">
        <label>البريد الإلكتروني<input id="suEmail" type="email" autocomplete="email" required /></label>
        <label>كلمة المرور<input id="suPw" type="password" autocomplete="new-password" minlength="8" required /></label>
        <label>تأكيد كلمة المرور<input id="suPw2" type="password" autocomplete="new-password" minlength="8" required /></label>
        <button type="submit">إنشاء الحساب</button>
      </form>
      <button type="button" id="backToLogin" class="link-button" style="margin-top:14px">عندي حساب — تسجيل الدخول</button>
    </div></div>`;
  document.getElementById('backToLogin').onclick = () => loginScreen();
  document.getElementById('signupForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('suEmail').value.trim();
    const p1 = document.getElementById('suPw').value;
    const p2 = document.getElementById('suPw2').value;
    if (!email) return setStatus('اكتب البريد الإلكتروني.', 'error');
    if (p1.length < 8) return setStatus('كلمة المرور لازم 8 حروف على الأقل.', 'error');
    if (p1 !== p2) return setStatus('الكلمتين مش متطابقتين.', 'error');
    const submit = document.querySelector('#signupForm button[type="submit"]');
    submit.disabled = true;
    setStatus('جارٍ إنشاء الحساب…');
    const { data, error } = await client.auth.signUp({ email, password: p1 });
    if (error) {
      submit.disabled = false;
      const msg = /already registered|already exists/i.test(error.message)
        ? 'الإيميل ده عليه حساب بالفعل — سجّل الدخول بدل ما تعمل حساب جديد.'
        : `تعذر إنشاء الحساب: ${error.message}`;
      return setStatus(msg, 'error');
    }
    if (data?.session) {
      setStatus('تم إنشاء الحساب. جارٍ الدخول…', 'info');
      await route();
      return;
    }
    signupScreen('تم إنشاء الحساب. بعتنا لينك تأكيد على بريدك — أكّده وبعدها سجّل الدخول.', 'info');
  });
}

function resetRequestScreen(prefillEmail = '', message = '', kind = '') {
  app.innerHTML = `
    <div class="auth-shell"><div class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت</small></div></div>
      <h1>استعادة كلمة المرور</h1>
      <p class="muted">اكتب إيميلك وهنبعتلك لينك تحدّد منه كلمة مرور جديدة.</p>
      <div class="global-status ${kind}">${escapeHtml(message)}</div>
      <form id="resetForm" class="stack-form">
        <label>البريد الإلكتروني<input id="resetEmail" type="email" autocomplete="email" required value="${escapeHtml(prefillEmail)}" /></label>
        <button type="submit">ابعتلي لينك الاستعادة</button>
      </form>
      <button type="button" id="backToLogin" class="link-button" style="margin-top:14px">رجوع لتسجيل الدخول</button>
    </div></div>`;
  document.getElementById('backToLogin').onclick = () => loginScreen();
  document.getElementById('resetForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('resetEmail').value.trim();
    if (!email) return;
    setStatus('جارٍ إرسال اللينك…');
    const redirectTo = `${location.origin}${location.pathname}?reset=1`;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) return setStatus(`تعذر إرسال اللينك: ${error.message}`, 'error');
    resetRequestScreen(email, 'لو الإيميل ده مسجل، هيوصلك لينك خلال دقيقة. راجع الوارد والسبام.', 'info');
  });
}

function newPasswordScreen(message = '') {
  app.innerHTML = `
    <div class="auth-shell"><div class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت</small></div></div>
      <h1>كلمة مرور جديدة</h1>
      <div class="global-status ${message ? 'error' : ''}">${escapeHtml(message)}</div>
      <form id="newPwForm" class="stack-form">
        <label>كلمة المرور الجديدة<input id="newPw" type="password" autocomplete="new-password" minlength="8" required /></label>
        <label>تأكيد كلمة المرور<input id="newPw2" type="password" autocomplete="new-password" minlength="8" required /></label>
        <button type="submit">حفظ كلمة المرور والدخول</button>
      </form>
    </div></div>`;
  document.getElementById('newPwForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const p1 = document.getElementById('newPw').value;
    const p2 = document.getElementById('newPw2').value;
    if (p1.length < 8) return setStatus('كلمة المرور لازم 8 حروف على الأقل.', 'error');
    if (p1 !== p2) return setStatus('الكلمتين مش متطابقتين.', 'error');
    setStatus('جارٍ حفظ كلمة المرور…');
    const { error } = await client.auth.updateUser({ password: p1 });
    if (error) return setStatus(`تعذر حفظ كلمة المرور: ${error.message}`, 'error');
    window.__masna3iPwSet = true;
    window.__masna3iRecoveryMode = false;
    window.__masna3iRecoveryError = false;
    try { history.replaceState(null, '', location.pathname); } catch (_) {}
    await route();
  });
}

function onboardingScreen() {
  app.innerHTML = `
    <div class="auth-shell"><div class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت</small></div></div>
      <h1>الإعداد الأول للمصنع</h1>
      <p class="muted">الحساب مسجل، ولا يوجد مصنع مرتبط به. اكتب اسم المصنع مرة واحدة.</p>
      <form id="factoryForm" class="stack-form">
        <label>اسم المصنع<input id="factoryName" required maxlength="120" placeholder="مثال: ريتاج" /></label>
        <button type="submit">إنشاء المصنع</button>
      </form>
      <button id="logout" class="button secondary">تسجيل الخروج</button>
      <div class="global-status"></div>
    </div></div>`;
  document.getElementById('factoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = document.getElementById('factoryName').value.trim();
    if (!name) return;
    setStatus('جارٍ إنشاء المصنع…');
    const { error } = await client.rpc('create_first_factory', { p_name: name });
    if (error) return setStatus(`تعذر إنشاء المصنع: ${error.message}`, 'error');
    await route();
  });
  document.getElementById('logout').onclick = async () => { await client.auth.signOut(); await route(); };
  const fsBtn = document.getElementById('factorySettings');
  if (fsBtn) fsBtn.onclick = () => openFactorySettings();
}

/* ---------- رصيد الخزنة + شيكات تحت التحصيل ---------- */
async function loadMoneyChip() {
  const cashEl = document.getElementById('cashBalance');
  const chequeEl = document.getElementById('chequeBalance');
  if (!cashEl) return;
  const { data, error } = await client.from('v_money_balances').select('kind,balance');
  if (error) { cashEl.textContent = '—'; return; }
  const sum = (kind) => (data || []).filter((r) => r.kind === kind)
    .reduce((a, r) => a + Number(r.balance || 0), 0);
  const cash = sum('cash');
  const cheque = sum('cheque_under_collection');
  const issued = Math.abs(sum('cheques_issued'));
  cashEl.textContent = money(cash);
  cashEl.classList.toggle('negative', cash < 0);
  chequeEl.textContent = cheque ? `شيكات واردة ${money(cheque)}` : '';
  chequeEl.style.display = cheque ? '' : 'none';
  const issuedEl = document.getElementById('chequeIssued');
  if (issuedEl) {
    issuedEl.textContent = issued ? `شيكات صادرة ${money(issued)}` : '';
    issuedEl.style.display = issued ? '' : 'none';
  }
}
window.refreshMoneyChip = loadMoneyChip;

/* ---------- بيانات المصنع (الاسم + رقم الفون) ---------- */
async function openFactorySettings() {
  if (!state.factory?.id) { setStatus('مفيش مصنع مرتبط بالحساب.', 'error'); return; }
  document.getElementById('factorySettingsModal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'factorySettingsModal';
  modal.className = 'modal-backdrop';
  modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
    <div class="modal-head"><div><h3>بيانات المصنع</h3><span>الاسم ورقم الفون اللي بيطلعوا في الفواتير.</span></div><button type="button" class="modal-close" data-close-fs>×</button></div>
    <form id="factorySettingsForm" class="modal-form">
      <label>اسم المصنع*<input name="name" required maxlength="160" value="${escapeHtml(state.factory.name || '')}" /></label>
      <label>رقم الفون (يُطبع أسفل الفاتورة)<input name="phone" maxlength="40" inputmode="tel" value="${escapeHtml(state.factory.phone || '')}" placeholder="01xxxxxxxxx" /></label>
      <div id="factorySettingsStatus" class="modal-status"></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-close-fs>إلغاء</button><button type="submit" class="button">حفظ</button></div>
    </form></div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelectorAll('[data-close-fs]').forEach((b) => b.onclick = close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.querySelector('#factorySettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const status = modal.querySelector('#factorySettingsStatus');
    const payload = {
      name: String(fd.get('name') || '').trim(),
      phone: String(fd.get('phone') || '').trim() || null,
    };
    if (!payload.name) { status.className = 'modal-status error'; status.textContent = 'اسم المصنع مطلوب.'; return; }
    status.className = 'modal-status info';
    status.textContent = 'جارٍ الحفظ…';
    const { error } = await client.from('factories').update(payload).eq('id', state.factory.id);
    if (error) { status.className = 'modal-status error'; status.textContent = `تعذر الحفظ: ${error.message}`; return; }
    state.factory = { ...state.factory, ...payload };
    writeFactoryCache(state.user?.id, state.membership, state.factory);
    const chip = document.querySelector('.factory-chip b');
    if (chip) chip.textContent = payload.name;
    close();
    setStatus('اتحفظت بيانات المصنع.', 'ok');
  });
}
window.openFactorySettings = openFactorySettings;

/* ---------- الهيكل ---------- */
async function buildShell() {
  const email = state.user?.email || '';
  const navMap = new Map(NAV.map((item) => [item[0], item]));
  const groupedNav = NAV_GROUPS.map((group, index) => {
    const items = group.ids.map((id) => navMap.get(id)).filter(Boolean)
      .map(([id, icon, label]) => `<button class="nav-item" data-nav="${id}"><span>${icon}</span><strong>${label}</strong></button>`).join('');
    return `<div class="nav-group${index > 0 ? ' with-divider' : ''}"><div class="nav-group-label">${group.label}</div>${items}</div>`;
  }).join('');
  const todayLabel = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium' }).format(new Date());

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="side-brand"><span class="brand-mark">م</span><div><b>مصنعي</b><small>لايت · إدارة أسهل</small></div></div>
        <nav>${groupedNav}</nav>
        <div class="side-footer"><button type="button" class="factory-chip" id="factorySettings" title="بيانات المصنع"><b>${escapeHtml(state.factory?.name || 'المصنع')}</b><span>${escapeHtml(state.membership?.role || '')}</span></button><button id="logout" class="logout">↪ تسجيل الخروج</button></div>
      </aside>
      <main class="content-shell">
        <header class="topbar"><div class="topbar-lead"><button id="navToggle" class="icon-button nav-toggle" aria-label="القائمة" title="القائمة">☰</button><div><span class="crumb">مصنعي /</span><h1 id="pageHeading">جاهز للبيع</h1></div></div><div class="top-actions"><div class="money-chip" id="moneyChip" title="رصيد الخزنة والشيكات تحت التحصيل"><span>الخزنة</span><b id="cashBalance">—</b><small id="chequeBalance"></small><small id="chequeIssued" class="issued"></small></div><button id="refresh" class="icon-button" title="تحديث">↻</button><div class="user-chip"><span class="avatar">${escapeHtml((email[0] || 'م').toUpperCase())}</span><div><b>${escapeHtml(email || 'المستخدم')}</b><small>${escapeHtml(todayLabel)}</small></div></div></div></header>
        <div class="global-status"></div>
        <section id="view" class="view"></section>
      </main>
      <div class="nav-backdrop" id="navBackdrop"></div>
    </div>`;

  bindNavigation();
  loadMoneyChip();
  document.getElementById('navToggle').onclick = () => document.body.classList.toggle('nav-open');
  document.getElementById('navBackdrop').onclick = () => document.body.classList.remove('nav-open');
  document.getElementById('refresh').onclick = () => { clearReadCache(); renderRoute(true); };
  document.getElementById('logout').onclick = async () => { await client.auth.signOut(); await route(); };
}

function setActiveNav(key) {
  document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.nav === key));
  const heading = document.getElementById('pageHeading');
  if (heading) heading.textContent = pageTitle(key);
}

async function renderRoute(force = false) {
  if (window.__masna3iRecoveryMode && !window.__masna3iPwSet) return;
  const token = ++renderToken;
  if (force) clearReadCache();
  const key = location.hash.replace('#', '') || 'ready';
  if (!document.getElementById('view')) await buildShell();
  if (token !== renderToken) return;
  const routeKey = key.startsWith('supplier-') ? 'suppliers' : key;
  setActiveNav(routeKey);
  loadMoneyChip();
  const loader = key.startsWith('supplier-') ? window.supplierStatementView : window[ROUTES[key]];
  if (typeof loader !== 'function') { setStatus(`الشاشة غير جاهزة: ${key}`, 'error'); return; }
  const view = document.getElementById('view');
  if (view) view.innerHTML = '<div class="panel empty-state"><b>جارٍ فتح الشاشة…</b><span>بنحمّل البيانات، استنى لحظة.</span></div>';
  try {
    setStatus('جارٍ تحميل البيانات…');
    await loader();
    if (token !== renderToken) return;
    if (!window.__viewMs) window.__viewMs = Math.round(performance.now());
    setStatus('');
  } catch (error) {
    if (token !== renderToken) return;
    console.error(error);
    setStatus(`تعذر تحميل الشاشة: ${error.message}`, 'error');
  }
}

function bindNavigation() {
  if (document.documentElement.dataset.navigationBound === 'true') return;
  document.documentElement.dataset.navigationBound = 'true';
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-nav]');
    if (!button) return;
    const key = button.dataset.nav;
    if (!key) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (location.hash !== '#' + key) location.hash = key; else renderRoute(true);
    document.body.classList.remove('nav-open');
  }, true);
}
function bindInnerNav() { bindNavigation(); }
window.renderRoute = renderRoute;
window.__masna3iState = state;

/* ---------- تعديل سريع للموديل / العميل ---------- */
async function openBasicEdit(kind, id) {
  document.getElementById('basicEditModal')?.remove();
  const isModel = kind === 'model';
  const tableName = isModel ? 'models' : 'customers';
  const { data, error } = await client.from(tableName).select('*').eq('id', id).single();
  if (error) { alert(`تعذر تحميل البيانات: ${error.message}`); return; }
  const modal = document.createElement('div');
  modal.id = 'basicEditModal';
  modal.className = 'modal-backdrop';
  modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
    <div class="modal-head"><div><h3>${isModel ? 'تعديل موديل' : 'تعديل عميل'}</h3><span>${escapeHtml(data.code || '')} — ${escapeHtml(data.name || '')}</span></div><button type="button" class="modal-close" data-close-basic>×</button></div>
    <form id="basicEditForm" class="modal-form">
      <div class="form-grid">
        <label>الكود*<input name="code" required maxlength="80" value="${escapeHtml(data.code || '')}" /></label>
        <label>الاسم*<input name="name" required maxlength="160" value="${escapeHtml(data.name || '')}" /></label>
      </div>
      ${isModel
        ? `<label>سعر البيع للقطعة<input name="selling_price" type="number" min="0" step="0.01" value="${data.selling_price ?? ''}" /></label>`
        : `<div class="form-grid"><label>الهاتف<input name="phone" maxlength="50" value="${escapeHtml(data.phone || '')}" /></label><label>العنوان<input name="address" maxlength="240" value="${escapeHtml(data.address || '')}" /></label></div>`}
      <label>ملاحظات<textarea name="notes" rows="2">${escapeHtml(data.notes || '')}</textarea></label>
      <div id="basicEditStatus" class="modal-status"></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-close-basic>إلغاء</button><button type="submit" class="button">حفظ</button></div>
    </form></div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelectorAll('[data-close-basic]').forEach((b) => b.onclick = close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.querySelector('#basicEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const status = modal.querySelector('#basicEditStatus');
    const payload = {
      code: String(fd.get('code') || '').trim(),
      name: String(fd.get('name') || '').trim(),
      notes: String(fd.get('notes') || '').trim() || null,
    };
    if (isModel) {
      const price = String(fd.get('selling_price') || '').trim();
      payload.selling_price = price === '' ? null : Number(price);
    } else {
      payload.phone = String(fd.get('phone') || '').trim() || null;
      payload.address = String(fd.get('address') || '').trim() || null;
    }
    status.className = 'modal-status info';
    status.textContent = 'جارٍ الحفظ…';
    const { error: updError } = await client.from(tableName).update(payload).eq('id', id);
    if (updError) { status.className = 'modal-status error'; status.textContent = `تعذر الحفظ: ${updError.message}`; return; }
    close();
    clearReadCache();
    renderRoute(true);
  });
}
window.__openBasicEdit = openBasicEdit;
document.addEventListener('click', (event) => {
  const btn = event.target.closest?.('[data-basic-edit]');
  if (!btn) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  openBasicEdit(btn.dataset.basicEdit, btn.dataset.editId);
}, true);

/* ---------- التشغيل ---------- */
/* كاش المصنع: يخلي الهيدر يظهر قبل ما نستنى القاعدة */
const FACTORY_CACHE_KEY = 'masna3i.factory.v1';
function readFactoryCache() {
  try { return JSON.parse(localStorage.getItem(FACTORY_CACHE_KEY) || 'null'); } catch { return null; }
}
function writeFactoryCache(userId, membership, factory) {
  try {
    localStorage.setItem(FACTORY_CACHE_KEY, JSON.stringify({ user_id: userId, membership, factory }));
  } catch { /* التخزين المحلى ممكن يكون مقفول */ }
}
function clearFactoryCache() {
  try { localStorage.removeItem(FACTORY_CACHE_KEY); } catch { /* ignore */ }
}
async function route() {
  if (window.__masna3iRecoveryMode && !window.__masna3iPwSet) {
    return newPasswordScreen(window.__masna3iRecoveryError ? 'اللينك ده انتهت صلاحيته أو اتستخدم قبل كده. اطلب لينك جديد.' : '');
  }
  if (routeInFlight) return routeInFlight;
  routeInFlight = (async () => {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return loginScreen();
    state.user = session.user;

    /* 1) الهيدر والقايمة يظهروا فورًا: اسم المصنع من الكاش المحلي لو موجود */
    const cached = readFactoryCache();
    if (cached && cached.user_id === session.user.id && cached.factory) {
      state.membership = cached.membership;
      state.factory = cached.factory;
    }
    await buildShell();
    window.__shellMs = Math.round(performance.now());

    /* 2) الشاشة الأولى تبدأ تحمّل في نفس لحظة التحقق من العضوية — توازي مش تسلسل */
    const firstScreen = renderRoute();

    /* 3) التحقق من العضوية والمصنع (استعلام واحد بدل اتنين) */
    let memberships = null;
    let error = null;
    ({ data: memberships, error } = await client.from('factory_memberships')
      .select('factory_id,role,active,factories(id,name,active,phone)').eq('user_id', session.user.id).eq('active', true));
    let factory = memberships?.[0]?.factories || null;
    if (error || (memberships?.length && !factory)) {
      /* لو القراءة المتداخلة مش مسموحة في RLS: نفس الاستعلامين القدام */
      ({ data: memberships, error } = await client.from('factory_memberships')
        .select('factory_id,role,active').eq('user_id', session.user.id).eq('active', true));
      if (error) { clearFactoryCache(); return loginScreen(`تعذر قراءة صلاحية المصنع: ${error.message}`); }
      if (!memberships?.length) { clearFactoryCache(); return onboardingScreen(); }
      const { data: factories, error: factoryError } = await client.from('factories')
        .select('id,name,active,phone').eq('id', memberships[0].factory_id).limit(1);
      if (factoryError) { clearFactoryCache(); return loginScreen(`تعذر قراءة المصنع: ${factoryError.message}`); }
      factory = factories?.[0] || null;
    }
    if (!memberships?.length) { clearFactoryCache(); return onboardingScreen(); }
    state.membership = memberships[0];
    state.factory = factory;
    writeFactoryCache(session.user.id, memberships[0], factory);
    const chip = document.querySelector('.factory-chip b');
    if (chip && factory?.name) chip.textContent = factory.name;
    await firstScreen;
  })();
  try { return await routeInFlight; } finally { routeInFlight = null; }
}
window.route = route;

/* كل المساعدين على window عشان أي ملف شاشة يقدر يستخدمهم من أي مكان */
Object.assign(window, {
  client, escapeHtml, money, moneyWithSign, qty, unitLabel, statCard, table,
  fetchOne, fetchRef, refModels, refCustomers, refAccounts, clearReadCache,
  setStatus, bindInnerNav, today, state, loginScreen, signupScreen,
});

window.addEventListener('hashchange', () => renderRoute());
client.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { window.__masna3iRecoveryMode = true; return newPasswordScreen(); }
  if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') route();
});

/* ===== models_v1.js ===== */
(() => {
  const appRoot = document.getElementById('app');
  if (!appRoot) return;

  function client() {
    return window.__masna3iClient || null;
  }


  async function modelsView() {
    // النسخة المختصرة: مفيش WIP ولا تكاليف موديل — الموديل + الجاهز للبيع بس.
    const [models, ready] = await Promise.all([
      fetchOne('models', 'id,code,name'),
      fetchOne('v_ready_balances', 'model_id,ready_pieces'),
    ]);

    const readyByModel = new Map(ready.map((row) => [row.model_id, Number(row.ready_pieces || 0)]));
    const viewNode = document.getElementById('view');
    const filterState = { query: '', filter: 'all' };
  
    const rowForModel = (m) => {
      const r = readyByModel.get(m.id) || 0;
      return `<tr>
        <td><b>${escapeHtml(m.code)}</b></td>
        <td>${escapeHtml(m.name)}</td>
        <td>${qty(r)}</td>
        <td><button class="table-button" data-nav="cutting">قص</button> <button class="table-button" data-basic-edit="model" data-edit-id="${m.id}">تعديل</button></td>
      </tr>`;
    };
  
    const renderModelRows = () => {
      const query = filterState.query.trim().toLocaleLowerCase('ar');
      const filtered = models.filter((m) => {
        const r = readyByModel.get(m.id) || 0;
        const haystack = `${m.code || ''} ${m.name || ''}`.toLocaleLowerCase('ar');
        const matchesQuery = !query || haystack.includes(query);
        const matchesFilter = filterState.filter === 'all' || (filterState.filter === 'ready' && r > 0);
        return matchesQuery && matchesFilter;
      });
  
      const body = document.getElementById('modelsTableBody');
      if (!body) return;
      body.innerHTML = filtered.length
        ? filtered.map(rowForModel).join('')
        : `<tr><td colspan="4"><div class="empty-state compact"><b>لا توجد نتائج مطابقة</b><span>غيّر كلمة البحث أو حالة العرض.</span></div></td></tr>`;
  
      viewNode.querySelectorAll('[data-model-filter]').forEach((button) => {
        const active = button.dataset.modelFilter === filterState.filter;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    };
  
    viewNode.innerHTML = `
      <div class="hero"><div><h2>الموديلات</h2><p>تعريف الموديلات وسعر البيع، وكل موديل عنده كام قطعة جاهزة.</p></div><button class="button">＋ إضافة موديل</button></div>
      <div class="toolbar">
        <input id="modelSearch" aria-label="البحث في الموديلات" placeholder="⌕ ابحث باسم الموديل أو الكود" autocomplete="off" />
        <div class="filter-chips" role="group" aria-label="تصفية الموديلات">
          <button type="button" class="chip active" data-model-filter="all" aria-pressed="true">الكل</button>
          <button type="button" class="chip" data-model-filter="ready" aria-pressed="false">عنده جاهز</button>
        </div>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table>
            <thead><tr><th>الكود</th><th>الموديل</th><th>جاهز للبيع</th><th>الإجراء</th></tr></thead>
            <tbody id="modelsTableBody"></tbody>
          </table>
        </div>
      </div>`;
  
    renderModelRows();
  
    viewNode.querySelector('#modelSearch')?.addEventListener('input', (event) => {
      filterState.query = event.currentTarget.value || '';
      renderModelRows();
    });
  
    viewNode.querySelectorAll('[data-model-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        filterState.filter = button.dataset.modelFilter || 'all';
        renderModelRows();
      });
    });
  
    viewNode.addEventListener('click', (event) => {
      const button = event.target.closest('[data-model]');
      if (!button) return;
      state.modelId = button.dataset.model;
      location.hash = 'model-detail';
    });
  }
  async function createModel(payload) {
    const c = client();
    if (!c) throw new Error('جلسة النظام غير جاهزة.');
    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    const user = sessionData?.session?.user;
    if (!user) throw new Error('انتهت الجلسة، سجل الدخول مرة أخرى.');

    const { data: memberships, error: memberError } = await c
      .from('factory_memberships')
      .select('factory_id')
      .eq('user_id', user.id)
      .eq('active', true)
      .limit(1);
    if (memberError) throw memberError;

    const factoryId = memberships?.[0]?.factory_id;
    if (!factoryId) throw new Error('لا يوجد مصنع مرتبط بالحساب.');

    const { data, error } = await c.from('models').insert({
      factory_id: factoryId,
      code: payload.code,
      name: payload.name,
      selling_price: payload.selling_price === '' ? null : Number(payload.selling_price),
      sizes: payload.sizes,
      colors: payload.colors,
      notes: payload.notes || null,
    }).select('id,code,name').single();

    if (error) throw error;
    return data;
  }

  function ensureClient() {
    if (window.__masna3iClient) return window.__masna3iClient;
    const createClient = window.supabase?.createClient;
    if (!createClient) return null;
    window.__masna3iClient = createClient(
      'https://gxzktpjojmrgedtpulrs.supabase.co',
      'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH',
    );
    return window.__masna3iClient;
  }

  function modal(onCreated) {
    if (document.getElementById('modelCreateModal')) return;

    const el = document.createElement('div');
    el.id = 'modelCreateModal';
    el.className = 'modal-backdrop';
    el.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modelCreateTitle">
      <div class="modal-head"><div><span class="eyebrow">بيانات أساسية</span><h3 id="modelCreateTitle">إضافة موديل</h3></div><button type="button" class="modal-close" data-close-model>×</button></div>
      <form id="modelCreateForm" class="modal-form">
        <div class="form-grid"><label>كود الموديل*<input name="code" required maxlength="80" placeholder="A-104" /></label><label>اسم الموديل*<input name="name" required maxlength="160" placeholder="اسم الموديل" /></label></div>
        <div class="form-grid"><label>سعر البيع للقطعة<input name="selling_price" type="number" min="0" step="0.01" placeholder="0" /></label><label>المقاسات<input name="sizes" placeholder="S, M, L, XL" /></label></div>
        <label>الألوان<input name="colors" placeholder="أسود, أبيض" /></label>
        <label>ملاحظات<textarea name="notes" rows="3" placeholder="ملاحظات اختيارية"></textarea></label>
        <div id="modelCreateStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-model>إلغاء</button><button type="submit" class="button">حفظ الموديل</button></div>
      </form>
    </div>`;

    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.closest('[data-close-model]')) el.remove();
    });

    el.querySelector('#modelCreateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const status = el.querySelector('#modelCreateStatus');
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      status.textContent = 'جارٍ حفظ الموديل…';
      status.className = 'modal-status info';

      try {
        const fd = new FormData(form);
        const split = (key) => String(fd.get(key) || '').split(',').map((x) => x.trim()).filter(Boolean);
        const created = await createModel({
          code: String(fd.get('code') || '').trim(),
          name: String(fd.get('name') || '').trim(),
          selling_price: String(fd.get('selling_price') || '').trim(),
          sizes: split('sizes'),
          colors: split('colors'),
          notes: String(fd.get('notes') || '').trim(),
        });
        status.textContent = 'تم حفظ الموديل بنجاح.';
        status.className = 'modal-status success';
        if (typeof onCreated === 'function') {
          setTimeout(() => { el.remove(); onCreated(created); }, 350);
          return;
        }
        setTimeout(() => {
          el.remove();
          location.hash = 'models';
          clearReadCache(); renderRoute(true);
        }, 350);
      } catch (err) {
        status.textContent = `تعذر الحفظ: ${err.message}`;
        status.className = 'modal-status error';
        submit.disabled = false;
      }
    });
  }

  window.modelsView = modelsView;
  window.openModelCreate = (onCreated) => {
    if (!ensureClient()) return;
    modal(onCreated);
  };

  // Event delegation keeps the action independent of render timing.
  document.addEventListener('click', (event) => {
    const addButton = event.target.closest('.hero .button');
    if (!addButton || !addButton.textContent.includes('إضافة موديل')) return;
    event.preventDefault();
    const c = ensureClient();
    if (!c) return;
    modal();
  }, true);
})();

/* ===== ready_v1.js ===== */
(() => {
  if (!document.getElementById('app')) return;

  async function readyView() {
  const rows = await fetchOne('v_ready_balances', 'model_id,model_code,model_name,ready_pieces');
  const tr = rows.map((r) => `<tr><td><b>${escapeHtml(r.model_code)}</b> — ${escapeHtml(r.model_name)}</td><td>${qty(r.ready_pieces)}</td><td><span class="status-pill ok">متاح للبيع</span></td><td><button class="table-button" data-nav="sales">بيع جزء</button></td></tr>`);
  document.getElementById('view').innerHTML = `<div class="hero"><div><h2>جاهز للبيع</h2><p>READY هو المصدر الوحيد القابل للبيع.</p></div></div><div class="stats-grid">${statCard('◈','إجمالي READY',qty(rows.reduce((s,r)=>s+Number(r.ready_pieces||0),0)),'قطعة جاهزة')}${statCard('✓','مصدر البيع','READY','لا يوجد بيع من WIP')}</div><div class="panel">${table(['الموديل','الكمية الجاهزة','الحالة',''], tr, 'لا توجد قطع جاهزة للبيع حتى الآن.')}</div>`;
  bindInnerNav();
}

  window.readyView = readyView;
})();
/* ===== sales_v1.js ===== */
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

/* ===== invoices_v1.js ===== */
(() => {
  if (!document.getElementById('app')) return;

  async function invoicesView() {
    const [balances, customers] = await Promise.all([
      fetchOne('v_invoice_balances', 'invoice_id,invoice_number,invoice_date,customer_id,invoice_total,sale_kind'),
      fetchOne('customers', 'id,name'),
    ]);

    const kind = (value) => value === 'clearance_sale'
      ? 'بيع تصفية'
      : value === 'return_redelivery'
        ? 'إعادة تسليم مرتجع'
        : 'بيع عادي';

    const rows = balances.map((r) => {
      const customer = customers.find((c) => c.id === r.customer_id)?.name || '—';
      return `<tr>
        <td><b>${escapeHtml(r.invoice_number)}</b></td>
        <td>${escapeHtml(customer)}</td>
        <td>${escapeHtml(r.invoice_date || '—')}</td>
        <td>${escapeHtml(kind(r.sale_kind))}</td>
        <td><b>${money(r.invoice_total)}</b></td>
        <td><button type="button" class="button secondary" data-print-invoice="${escapeHtml(r.invoice_id)}">عرض / طباعة</button></td>
      </tr>`;
    });

    document.getElementById('view').innerHTML = `
      <div class="hero"><div><h2>الفواتير</h2><p>سجل المستندات وفواتير البيع وتفاصيلها والطباعة.</p></div></div>
      <div class="panel invoice-rule"><b>قاعدة الحساب:</b> الفاتورة مستند للتنظيم والمراجعة، والتحصيل الفعلي يُسجل على حساب العميل.</div>
      <div class="panel">${table(['رقم الفاتورة','العميل','التاريخ','نوع البيع','الإجمالي','الإجراء'], rows, 'لا توجد فواتير حتى الآن.')}</div>`;

    document.querySelectorAll('[data-print-invoice]').forEach((button) => button.addEventListener('click', () => {
      const fn = window.__printMasna3iInvoice;
      if (typeof fn === 'function') fn(button.dataset.printInvoice);
      else setStatus('واجهة الفاتورة غير جاهزة حاليًا.', 'error');
    }));
  }

  window.invoicesView = invoicesView;
})();
/* ===== collections_v1.js ===== */
(() => {
  if (!document.getElementById('app')) return;

  async function collectionsView() {
  const [customerBalances, invoiceBalances, collections, accounts] = await Promise.all([
    fetchOne('v_customer_account_balances', 'customer_id,code,name,amount_due,customer_credit'),
    fetchOne('v_invoice_balances', 'invoice_id,invoice_number,invoice_date,customer_id,outstanding_total'),
    fetchOne('collections', 'id,collection_date,account_id,amount,reference,created_at,reversal_of_id'),
    fetchOne('money_accounts', 'id,name,kind,active'),
  ]);

  const debtors = customerBalances.filter((r) => Number(r.amount_due || 0) > 0);
  const unassignedOpenInvoices = invoiceBalances.filter(
    (r) => !r.customer_id && Number(r.outstanding_total || 0) > 0
  );
  const unassignedOutstanding = unassignedOpenInvoices.reduce(
    (s, r) => s + Number(r.outstanding_total || 0), 0
  );
  const totalOutstanding = debtors.reduce((s, r) => s + Number(r.amount_due || 0), 0);
  const totalCollected = collections.reduce((s, r) => s + Number(r.amount || 0), 0);
  const activeAccounts = accounts.filter((a) => a.active);

  const rows = collections
    .slice()
    .sort((a, b) => String(b.collection_date || b.created_at || '').localeCompare(String(a.collection_date || a.created_at || '')))
    .map((r) => `<tr>
      <td>${escapeHtml(r.collection_date || r.created_at?.slice(0, 10) || '—')}</td>
      <td>${escapeHtml(r.reference || '—')}</td>
      <td>${escapeHtml(accounts.find((a) => a.id === r.account_id)?.name || '—')}</td>
      <td><b>${money(r.amount)}</b></td>
      <td>${r.reversal_of_id ? '<span class="status-pill neutral">مستند إلغاء</span>' : '<span class="status-pill ok">مسجل</span>'}</td>
      <td>${r.reversal_of_id ? '—' : '<span class="subtext">موزّع تلقائيًا على أقدم فاتورة</span>'}</td>
    </tr>`);

  document.getElementById('view').innerHTML = `
    <div class="hero">
      <div><h2>التحصيلات</h2><p>ابدأ من حساب العميل وسجل التحصيل على حسابه مباشرة. الفواتير للمراجعة والتنظيم فقط.</p></div>
      <button class="button" data-open-customer-picker>＋ تحصيل من عميل</button>
    </div>
    ${!activeAccounts.length ? `<div class="panel note-panel">
      <h3>الحسابات النقدية / البنكية غير مُعدة</h3>
      <p>أنشئ خزينة أو حسابًا بنكيًا مرة واحدة. الحساب سيظهر بعدها تلقائيًا في التحصيلات والمدفوعات والمصروفات.</p>
      <button class="button" data-add-money-account>＋ إنشاء حساب نقدية / بنك</button>
    </div>` : ''}
    ${unassignedOpenInvoices.length ? `<div class="panel note-panel">
      <h3>تنبيه: فواتير بدون حساب عميل</h3>
      <p>يوجد ${qty(unassignedOpenInvoices.length)} فاتورة مستحقة بقيمة <b>${money(unassignedOutstanding)}</b> غير مرتبطة بعميل مسجل، لذلك لن تظهر داخل حساب عميل.</p>
      <button class="button secondary" data-nav="invoices">مراجعة فواتير بدون عميل</button>
    </div>` : ''}
    <div class="stats-grid">
      ${statCard('▣', 'إجمالي المستحق من العملاء', money(totalOutstanding), `${qty(debtors.length)} عميل عليه مستحق`)}
      ${statCard('✓', 'إجمالي التحصيلات', money(totalCollected), 'حركات فعلية مسجلة')}
      ${statCard('●', 'حسابات نقدية/بنك', qty(activeAccounts.length), 'متاحة للتحصيل')}
      ${statCard('↗', 'العملاء القابلون للتحصيل', qty(debtors.length), 'ابدأ من حساب العميل')}
    </div>
    <div class="panel">
      <div class="panel-head"><div><h3>حسابات العملاء المفتوحة</h3><span>التحصيل يتم على حساب العميل مباشرة، والفواتير تظهر داخل حسابه للمراجعة فقط.</span></div></div>
      ${table(['العميل','الكود','المستحق','لصالح العميل','الإجراء'], debtors.map((r) => `
        <tr>
          <td><b>${escapeHtml(r.name)}</b></td>
          <td>${escapeHtml(r.code || '—')}</td>
          <td><b>${money(r.amount_due)}</b></td>
          <td>${money(r.customer_credit)}</td>
          <td><button class="button" data-open-customer-account="${escapeHtml(r.customer_id)}">فتح الحساب</button><button class="table-button" data-collect-customer="${escapeHtml(r.customer_id)}">تحصيل</button></td>
        </tr>`), 'لا توجد حسابات عملاء عليها مستحقات حاليًا.')}
    </div>
    <div class="panel collection-panel">
      <div class="panel-head"><div><h3>آخر حركات التحصيل</h3><span>كل حركة مرتبطة بحساب نقدية أو بنك.</span></div></div>
      ${table(['التاريخ','المرجع','الحساب','القيمة','الحالة','إجراء'], rows, 'لا توجد تحصيلات حتى الآن.')}
    </div>
  `;
  bindInnerNav();
}

  window.collectionsView = collectionsView;
})();
/* ===== customer_v1.js ===== */
(() => {
  const URL = 'https://gxzktpjojmrgedtpulrs.supabase.co';
  const KEY = 'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH';

  function getClient() {
    if (window.__masna3iClient) return window.__masna3iClient;
    const createClient = window.supabase?.createClient;
    if (!createClient) return null;
    window.__masna3iClient = createClient(URL, KEY);
    return window.__masna3iClient;
  }

  async function factoryId(c) {
    const { data: sessionData, error: sessionError } = await c.auth.getSession();
    if (sessionError) throw sessionError;
    const user = sessionData?.session?.user;
    if (!user) throw new Error('انتهت الجلسة، سجل الدخول مرة أخرى.');
    const { data, error } = await c.from('factory_memberships')
      .select('factory_id')
      .eq('user_id', user.id)
      .eq('active', true)
      .limit(1);
    if (error) throw error;
    if (!data?.[0]?.factory_id) throw new Error('لا يوجد مصنع مرتبط بالحساب.');
    return data[0].factory_id;
  }

  function openCustomerModal() {
    if (document.getElementById('customerCreateModal')) return;
    const el = document.createElement('div');
    el.id = 'customerCreateModal';
    el.className = 'modal-backdrop';
    el.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="customerCreateTitle">
      <div class="modal-head"><div><span class="eyebrow">بيانات العملاء</span><h3 id="customerCreateTitle">إضافة عميل</h3></div><button type="button" class="modal-close" data-close-customer>×</button></div>
      <form id="customerCreateForm" class="modal-form">
        <div class="form-grid">
          <label>كود العميل*<input name="code" required maxlength="80" placeholder="C-001" /></label>
          <label>اسم العميل*<input name="name" required maxlength="160" placeholder="اسم العميل" /></label>
        </div>
        <div class="form-grid">
          <label>الهاتف<input name="phone" maxlength="50" placeholder="01xxxxxxxxx" /></label>
          <label>العنوان<input name="address" maxlength="240" placeholder="العنوان" /></label>
        </div>
        <label>ملاحظات<textarea name="notes" rows="3" placeholder="ملاحظات اختيارية"></textarea></label>
        <div id="customerCreateStatus" class="modal-status"></div>
        <div class="modal-actions"><button type="button" class="button secondary" data-close-customer>إلغاء</button><button type="submit" class="button">حفظ العميل</button></div>
      </form>
    </div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelectorAll('[data-close-customer]').forEach((b) => b.onclick = close);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });

    el.querySelector('#customerCreateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const status = el.querySelector('#customerCreateStatus');
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      status.className = 'modal-status info';
      status.textContent = 'جارٍ حفظ العميل…';
      try {
        const c = getClient();
        if (!c) throw new Error('جلسة النظام غير جاهزة.');
        const fid = await factoryId(c);
        const fd = new FormData(form);
        const payload = {
          factory_id: fid,
          code: String(fd.get('code') || '').trim(),
          name: String(fd.get('name') || '').trim(),
          phone: String(fd.get('phone') || '').trim() || null,
          address: String(fd.get('address') || '').trim() || null,
          notes: String(fd.get('notes') || '').trim() || null,
        };
        const { error } = await c.from('customers').insert(payload);
        if (error) throw error;
        status.className = 'modal-status success';
        status.textContent = 'تم حفظ العميل بنجاح.';
        setTimeout(() => { close(); location.hash = 'accounts'; clearReadCache(); renderRoute(true); }, 400);
      } catch (err) {
        status.className = 'modal-status error';
        status.textContent = `تعذر حفظ العميل: ${err.message}`;
        submit.disabled = false;
      }
    });
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-add-customer]');
    if (!button) return;
    event.preventDefault();
    openCustomerModal();
  }, true);

  window.__openCustomerModal = openCustomerModal;

  async function customersView() {
    const [customers, balances] = await Promise.all([
      fetchOne('customers', 'id,code,name,phone,address'),
      fetchOne('v_customer_account_balances', 'customer_id,amount_due,customer_credit'),
    ]);
    const balanceMap = new Map(balances.map((b) => [b.customer_id, b]));
    const rows = customers.map(c => {
      const b = balanceMap.get(c.id) || {};
      const due = Number(b.amount_due || 0);
      const credit = Number(b.customer_credit || 0);
      return `<tr>
        <td><b>${escapeHtml(c.code || '—')}</b></td>
        <td><b>${escapeHtml(c.name)}</b></td>
        <td>${escapeHtml(c.phone || '—')}</td>
        <td>${money(due)}</td>
        <td>${money(credit)}</td>
        <td>
          <button class="table-button" data-basic-edit="customer" data-edit-id="${escapeHtml(c.id)}">تعديل</button>
          <button class="table-button" data-account-statement="${escapeHtml(c.id)}" data-account-type="customer">فتح الحساب</button>
          ${due > 0 ? `<button class="table-button" data-collect-customer="${escapeHtml(c.id)}">تحصيل</button>` : ''}
        </td>
      </tr>`;
    });
    document.getElementById('view').innerHTML = `<div class="hero"><div><h2>العملاء</h2><p>حساب كل عميل يجمع فواتيره وتحصيلاته في مكان واحد.</p></div><button class="button" data-add-customer>＋ إضافة عميل</button></div><div class="panel">${table(['الكود','اسم العميل','الهاتف','المطلوب','لصالح العميل','الحساب'], rows, 'لا يوجد عملاء مسجلون حتى الآن.')}</div>`;
    bindInnerNav();
  }
  window.customersView = customersView;
})();

/* ===== customer_accounts_v1.js ===== */
(() => {
  function c() {
    if (window.__masna3iClient) return window.__masna3iClient;
    const createClient = window.supabase?.createClient;
    if (!createClient) return null;
    window.__masna3iClient = createClient(
      'https://gxzktpjojmrgedtpulrs.supabase.co',
      'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH',
    );
    return window.__masna3iClient;
  }
  if (!c()) return;

  const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (x) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&#34;'
  }[x]));
  const money = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(v || 0)) + ' ج';
  const qty = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number(v || 0));
  const today = () => new Date().toISOString().slice(0, 10);
  const kindLabel = (k) => k === 'cash' ? 'نقدية' : k === 'bank' ? 'بنك' : k || '—';

  async function openMoneyAccountModal(onCreated) {
    document.getElementById('moneyAccountModal')?.remove();
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'moneyAccountModal';
    modal.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="moneyAccountTitle">
        <div class="modal-head">
          <div><span class="eyebrow">الحسابات المالية</span><h3 id="moneyAccountTitle">إضافة حساب نقدية / بنك</h3><span>الحساب يبدأ برصيد صفر؛ الرصيد الافتتاحي له مسار منفصل.</span></div>
          <button type="button" class="modal-close" data-close-money-account>×</button>
        </div>
        <form id="moneyAccountForm" class="stack-form">
          <label>اسم الحساب<input id="moneyAccountName" required maxlength="120" placeholder="مثال: خزينة المصنع" /></label>
          <label>النوع<select id="moneyAccountKind" required><option value="cash">نقدية</option><option value="bank">بنك</option></select></label>
          <div id="moneyAccountStatus" class="modal-status"></div>
          <div class="modal-actions">
            <button type="button" class="button secondary" data-close-money-account>إلغاء</button>
            <button type="submit" class="button" id="saveMoneyAccount">حفظ الحساب</button>
          </div>
        </form>
      </div>`;
    document.body.appendChild(modal);

    const close = () => modal.remove();
    modal.querySelectorAll('[data-close-money-account]').forEach((b) => b.onclick = close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    modal.querySelector('#moneyAccountForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const submit = modal.querySelector('#saveMoneyAccount');
      const status = modal.querySelector('#moneyAccountStatus');
      const name = modal.querySelector('#moneyAccountName').value.trim();
      const kind = modal.querySelector('#moneyAccountKind').value;
      if (!name) return;
      submit.disabled = true;
      status.className = 'modal-status info';
      status.textContent = 'جارٍ إنشاء الحساب…';
      try {
        const { data, error } = await c().from('money_accounts')
          .insert({ name, kind, active: true })
          .select('id,name,kind,active')
          .single();
        if (error) throw error;
        status.className = 'modal-status success';
        status.textContent = 'تم إنشاء الحساب وتفعيله.';
        await new Promise((resolve) => setTimeout(resolve, 220));
        close();
        onCreated?.(data);
        window.renderRoute?.(true);
      } catch (err) {
        status.className = 'modal-status error';
        status.textContent = 'تعذر إنشاء الحساب: ' + err.message;
        submit.disabled = false;
      }
    });
  }

  async function openCustomerAccount(customerId, autoCollect = false) {
    document.getElementById('customerAccountModal')?.remove();
    const supabase = c();
    if (!supabase) return;

    const [
      { data: customers, error: customerError },
      { data: balances, error: balanceError },
      { data: invoiceBalances, error: invoiceError },
      { data: statement, error: statementError },
      { data: accounts, error: accountsError },
    ] = await Promise.all([
      supabase.from('customers').select('id,code,name,phone,address,notes').eq('id', customerId).limit(1),
      supabase.from('v_customer_account_balances').select('*').eq('customer_id', customerId).limit(1),
      supabase.from('v_invoice_balances').select('invoice_id,invoice_number,invoice_date,customer_id,invoice_total,collected_total,outstanding_total,sale_kind').eq('customer_id', customerId).order('invoice_date', { ascending: true }),
      supabase.from('v_customer_account_statement').select('event_date,event_type,event_label,reference,notes,debit_amount,credit_amount,running_balance').eq('customer_id', customerId).order('event_date', { ascending: true }),
      supabase.from('money_accounts').select('id,name,kind,active').order('name'),
    ]);

    if (customerError || balanceError || invoiceError || statementError || accountsError) {
      const err = customerError || balanceError || invoiceError || statementError || accountsError;
      alert('تعذر تحميل حساب العميل: ' + err.message);
      return;
    }

    const customer = customers?.[0];
    if (!customer) return;
    const balance = balances?.[0] || {};
    const invoices = invoiceBalances || [];
    const openInvoices = invoices.filter((x) => Number(x.outstanding_total || 0) > 0);
    const activeAccounts = (accounts || []).filter((x) => x.active);

    const modal = document.createElement('div');
    modal.id = 'customerAccountModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:1280px">
        <div class="modal-head">
          <div>
            <span class="eyebrow">حساب العميل</span>
            <h3>${esc(customer.name)} ${customer.code ? '— ' + esc(customer.code) : ''}</h3>
            <span>${esc(customer.phone || customer.address || 'حساب العميل والفواتير والحركات المالية')}</span>
          </div>
          <div class="modal-actions">
            <button type="button" class="button" id="customerAccountCollect">＋ تحصيل من العميل</button>
            <button type="button" class="modal-close" id="closeCustomerAccount">×</button>
          </div>
        </div>

        <div class="stats-grid three" style="margin-bottom:14px">
          <div class="stat-card"><div><span>المطلوب حاليًا</span><strong>${money(balance.amount_due)}</strong><small>بعد التحصيلات</small></div></div>
          <div class="stat-card"><div><span>إجمالي الفواتير</span><strong>${money(balance.billed_sales)}</strong><small>${qty(invoices.length)} فاتورة</small></div></div>
          <div class="stat-card"><div><span>التحصيلات</span><strong>${money(balance.collected)}</strong><small>من الحركات المسجلة</small></div></div>
        </div>

        <div id="customerCollectionPane" style="display:none;margin-bottom:14px"></div>

        <div class="panel" style="margin-bottom:14px">
          <div class="panel-head">
            <div><h3>الفواتير</h3><span>الفواتير مستندات للمراجعة، أما الرصيد الفعلي والتحصيل فيُحسبان على حساب العميل.</span></div>
          </div>
          <div id="customerInvoices"></div>
        </div>

        <div class="panel">
          <div class="panel-head"><div><h3>كشف الحساب</h3><span>كل حركة مالية مرتبة زمنيًا.</span></div></div>
          <div id="customerStatement"></div>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const close = () => modal.remove();
    modal.querySelector('#closeCustomerAccount').onclick = close;
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    const invoiceRows = invoices.map((r) => `
      <tr>
        <td><b>${esc(r.invoice_number)}</b></td>
        <td>${esc(r.invoice_date || '—')}</td>
        <td>${money(r.invoice_total)}</td>
        <td>${esc(r.sale_kind === 'clearance_sale' ? 'بيع تصفية' : r.sale_kind === 'return_redelivery' ? 'إعادة تسليم مرتجع' : 'بيع عادي')}</td>
      </tr>`).join('');
    modal.querySelector('#customerInvoices').innerHTML = invoiceRows
      ? `<div class="table-wrap"><table><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الإجمالي</th><th>نوع البيع</th></tr></thead><tbody>${invoiceRows}</tbody></table></div>`
      : '<div class="empty-state"><b>لا توجد فواتير لهذا العميل حتى الآن.</b><span>عند تسجيل بيع باسم العميل ستظهر الفاتورة هنا.</span></div>';

    const statementRows = (statement || []).map((r) => `<tr>
      <td>${esc(r.event_date || '—')}</td>
      <td><span class="status-pill neutral">${esc(r.event_label || r.event_type || '—')}</span></td>
      <td><b>${esc(r.reference || '—')}</b><br><span class="subtext">${esc(r.notes || '')}</span></td>
      <td>${money(r.debit_amount)}</td>
      <td>${money(r.credit_amount)}</td>
      <td><b>${money(r.running_balance)}</b></td>
    </tr>`).join('');
    modal.querySelector('#customerStatement').innerHTML = statementRows
      ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الحركة</th><th>المرجع / البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>${statementRows}</tbody></table></div>`
      : '<div class="empty-state"><b>لا توجد حركة مالية.</b><span>سيظهر كشف الحساب بعد أول عملية بيع أو تحصيل.</span></div>';

    const pane = modal.querySelector('#customerCollectionPane');
    const renderCollectionPane = () => {
      if (!activeAccounts.length) {
        pane.innerHTML = '<div class="panel note-panel"><h3>الحساب النقدي / البنكي غير جاهز</h3><p>لا يوجد حساب نشط لاستلام التحصيل. أنشئ الحساب هنا وسيظهر بعدها في نفس العملية.</p><button type="button" class="button" id="createAccountFromCustomerCollection">＋ إنشاء حساب نقدية / بنك</button></div>';
        modal.querySelector('#createAccountFromCustomerCollection').onclick = () => openMoneyAccountModal((created) => {
          activeAccounts.push(created);
          renderCollectionPane();
        });
        return;
      }

      const due = Math.max(Number(balance.amount_due || 0), 0);
      if (!(due > 0)) {
        pane.innerHTML = '<div class="panel note-panel"><h3>لا يوجد رصيد مستحق على هذا العميل</h3><p>الفواتير الظاهرة للحساب للمراجعة فقط.</p></div>';
        return;
      }

      pane.innerHTML = `
        <div class="panel" style="border:1px dashed #cbd5e1">
          <div class="panel-head"><div><h3>تحصيل من ${esc(customer.name)}</h3><span>اكتب الدفعة الفعلية على حساب العميل. لا تحتاج لاختيار فاتورة.</span></div><strong>${money(due)}</strong></div>
          <div class="form-grid">
            <label>مبلغ التحصيل<input id="customerCollectionAmount" type="number" min="0.01" max="${due}" step="0.01" placeholder="مثال: 1000" /></label>
            <label>الحساب المستلم<select id="customerCollectionAccount"><option value="">اختر الحساب</option>${activeAccounts.map(a => '<option value="' + esc(a.id) + '">' + esc(a.name) + ' — ' + kindLabel(a.kind) + '</option>').join('')}</select></label>
          </div>
          <div class="form-grid">
            <label>تاريخ التحصيل<input id="customerCollectionDate" type="date" value="${today()}" required /></label>
            <label>المرجع<input id="customerCollectionReference" maxlength="120" placeholder="رقم إيصال / تحويل (اختياري)" /></label>
          </div>
          <label>ملاحظات<input id="customerCollectionNotes" maxlength="300" placeholder="ملاحظات (اختياري)" /></label>
          <div class="allocation-total"><span>الرصيد بعد التحصيل</span><strong id="customerAfterCollection">${money(due)}</strong></div>
          <div class="modal-actions"><button type="button" class="button secondary" id="cancelCustomerCollection">إغلاق التحصيل</button><button type="button" class="button" id="saveCustomerCollection">حفظ التحصيل</button></div>
          <div id="customerCollectionStatus" class="modal-status"></div>
        </div>`;

      const amount = modal.querySelector('#customerCollectionAmount');
      const after = modal.querySelector('#customerAfterCollection');
      const status = modal.querySelector('#customerCollectionStatus');
      const save = modal.querySelector('#saveCustomerCollection');
      const refresh = () => {
        const n = Number(amount.value || 0);
        after.textContent = money(Math.max(due - n, 0));
        status.className = 'modal-status';
        status.textContent = n > due ? 'مبلغ التحصيل أكبر من رصيد العميل الحالي.' : '';
      };
      amount.addEventListener('input', refresh);
      modal.querySelector('#cancelCustomerCollection').onclick = () => { pane.style.display = 'none'; };

      save.onclick = async () => {
        const n = Number(amount.value || 0);
        const accountId = modal.querySelector('#customerCollectionAccount').value;
        if (!(n > 0)) return status.textContent = 'مبلغ التحصيل يجب أن يكون أكبر من صفر.';
        if (n > due) return status.textContent = 'مبلغ التحصيل أكبر من رصيد العميل الحالي.';
        if (!accountId) return status.textContent = 'اختر الحساب المستلم.';
        save.disabled = true;
        save.textContent = 'جارٍ الحفظ…';
        status.className = 'modal-status info';
        status.textContent = 'جارٍ تسجيل الحركة على حساب العميل…';
        try {
          const { error } = await supabase.rpc('post_customer_collection_account', {
            p_customer_id: customerId,
            p_amount: n,
            p_collection_date: modal.querySelector('#customerCollectionDate').value,
            p_account_id: accountId,
            p_reference: modal.querySelector('#customerCollectionReference').value.trim() || null,
            p_notes: modal.querySelector('#customerCollectionNotes').value.trim() || null
          });
          if (error) throw error;
          status.className = 'modal-status success';
          status.textContent = 'تم تسجيل التحصيل على حساب العميل الفعلي.';
          setTimeout(() => {
            modal.remove();
            clearReadCache();
            renderRoute(true);
          }, 350);
        } catch (err) {
          status.className = 'modal-status error';
          status.textContent = 'تعذر تسجيل التحصيل: ' + err.message;
          save.disabled = false;
          save.textContent = 'حفظ التحصيل';
        }
      };
    };
    modal.querySelector('#customerAccountCollect').onclick = () => {
      pane.style.display = pane.style.display === 'none' ? 'block' : 'none';
      if (pane.style.display === 'block') renderCollectionPane();
    };
    if (autoCollect) {
      pane.style.display = 'block';
      renderCollectionPane();
    }
  }

  function openCustomerPicker() {
    document.getElementById('customerPickerModal')?.remove();
    const supabase = c();
    supabase.from('customers').select('id,code,name').eq('active', true).order('name').then(async ({ data: customers, error }) => {
      if (error) return alert('تعذر تحميل العملاء: ' + error.message);
      const ids = (customers || []).map((x) => x.id);
      let balances = [];
      if (ids.length) {
        const res = await supabase.from('v_customer_account_balances').select('customer_id,code,name,amount_due,customer_credit').in('customer_id', ids);
        if (res.error) return alert('تعذر تحميل أرصدة العملاء: ' + res.error.message);
        balances = res.data || [];
      }
      const byId = new Map(balances.map((x) => [x.customer_id, x]));
      const debtors = (customers || []).map((customer) => ({ ...customer, ...(byId.get(customer.id) || {}) }))
        .filter((x) => Number(x.amount_due || 0) > 0);

      const modal = document.createElement('div');
      modal.id = 'customerPickerModal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:900px">
          <div class="modal-head"><div><span class="eyebrow">التحصيلات</span><h3>اختيار حساب العميل</h3><span>اختر العميل أولًا؛ الفواتير ستظهر داخل حسابه.</span></div><button type="button" class="modal-close" id="closeCustomerPicker">×</button></div>
          <div class="panel" style="margin:0">${debtors.length ? `
            <div class="table-wrap"><table><thead><tr><th>العميل</th><th>المستحق</th><th>الرصيد لصالحه</th><th>الإجراء</th></tr></thead><tbody>
              ${debtors.map((x) => `<tr><td><b>${esc(x.name)}</b><br><span class="subtext">${esc(x.code || '')}</span></td><td><b>${money(x.amount_due)}</b></td><td>${money(x.customer_credit)}</td><td><button type="button" class="button" data-pick-customer="${esc(x.customer_id)}">فتح الحساب</button></td></tr>`).join('')}
            </tbody></table></div>`
            : '<div class="empty-state"><b>لا توجد حسابات عملاء عليها مستحق حاليًا.</b><span>عند تسجيل فاتورة باسم عميل مسجل، سيظهر حسابه هنا.</span></div>'}
          </div>
        </div>`;
      document.body.appendChild(modal);
      modal.querySelector('#closeCustomerPicker').onclick = () => modal.remove();
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
      modal.querySelectorAll('[data-pick-customer]').forEach((b) => b.onclick = () => {
        modal.remove();
        openCustomerAccount(b.dataset.pickCustomer, true);
      });
    });
  }

  document.addEventListener('click', (event) => {
    const statementButton = event.target.closest('[data-account-statement][data-account-type="customer"]');
    if (statementButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openCustomerAccount(statementButton.dataset.accountStatement, false);
      return;
    }

    const openAccountButton = event.target.closest('[data-open-customer-account]');
    if (openAccountButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openCustomerAccount(openAccountButton.dataset.openCustomerAccount, false);
      return;
    }

    const collectButton = event.target.closest('[data-collect-customer]');
    if (collectButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openCustomerAccount(collectButton.dataset.collectCustomer, true);
      return;
    }

    const pickerButton = event.target.closest('[data-open-customer-picker]');
    if (pickerButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openCustomerPicker();
      return;
    }

    const addMoney = event.target.closest('[data-add-money-account]');
    if (addMoney) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openMoneyAccountModal();
      return;
    }

    const toggle = event.target.closest('[data-toggle-money-account]');
    if (toggle) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const id = toggle.dataset.toggleMoneyAccount;
      const next = toggle.dataset.nextActive === 'true';
      toggle.disabled = true;
      c().from('money_accounts').update({ active: next }).eq('id', id).then(({ error }) => {
        if (error) {
          alert('تعذر تغيير حالة الحساب: ' + error.message);
          toggle.disabled = false;
        } else {
          window.renderRoute?.(true);
        }
      });
    }
  }, true);

  window.__openCustomerAccount = openCustomerAccount;
  window.__openCustomerCollection = (customerId) => openCustomerAccount(customerId, true);
  window.__openMoneyAccountModal = openMoneyAccountModal;
})();
/* ===== account_statements_v1.js ===== */
(() => {
  const client = window.__masna3iClient || window.supabase?.createClient?.(
    'https://gxzktpjojmrgedtpulrs.supabase.co',
    'sb_publishable_h6e4jXQesydY1Tcuc7BkCg_yerKFVaH'
  );
  if (!client) return;
  window.__masna3iClient = client;

  const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&#34;'
  }[c]));
  const money = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(v || 0)) + ' ج';
  const dateLabel = (v) => v || '—';

  const kindLabel = {
    sale: 'بيع',
    clearance_sale: 'بيع تصفية',
    return_redelivery: 'إعادة تسليم مرتجع',
    collection: 'تحصيل',
    return: 'مرتجع عميل',
    opening_balance: 'رصيد افتتاحي',
    purchase: 'شراء',
    supplier_payment: 'دفعة للمورد',
    supplier_return: 'مرتجع شراء'
  };

  async function openStatement(type, id) {
    const customerMode = type === 'customer';
    const entityTable = customerMode ? 'customers' : 'suppliers';
    const balanceView = customerMode ? 'v_customer_account_balances' : 'v_supplier_account_balances';
    const statementView = customerMode ? 'v_customer_account_statement' : 'v_supplier_account_statement';
    const title = customerMode ? 'كشف حساب عميل' : 'كشف حساب مورد';

    document.getElementById('accountStatementModal')?.remove();

    const [{ data: entityRows, error: entityError }, { data: balances, error: balanceError }, { data: statement, error: statementError }] = await Promise.all([
      client.from(entityTable).select(customerMode ? 'id,code,name,phone,address' : 'id,name,phone').eq('id', id).limit(1),
      client.from(balanceView).select('*').eq(customerMode ? 'customer_id' : 'supplier_id', id).limit(1),
      client.from(statementView).select('event_date,event_type,event_label,reference,notes,debit_amount,credit_amount,running_balance').eq(customerMode ? 'customer_id' : 'supplier_id', id).order('event_date', { ascending: true })
    ]);

    if (entityError) return alert('تعذر تحميل الحساب: ' + entityError.message);
    if (balanceError) return alert('تعذر تحميل الرصيد: ' + balanceError.message);
    if (statementError) return alert('تعذر تحميل كشف الحساب: ' + statementError.message);

    const entity = entityRows?.[0];
    if (!entity) return;

    const balance = balances?.[0] || {};
    const lines = statement || [];

    const summary = customerMode
      ? [
          ['الرصيد الافتتاحي', money(balance.opening_receivable)],
          ['إجمالي الفواتير', money(balance.billed_sales)],
          ['التحصيلات', money(balance.collected)],
          ['المطلوب حاليًا', money(balance.amount_due)],
          ['رصيد لصالح العميل', money(balance.customer_credit)]
        ]
      : [
          ['الرصيد الافتتاحي', money(balance.opening_payable)],
          ['إجمالي المشتريات', money(balance.purchases)],
          ['مدفوع للمورد', money(balance.payments)],
          ['مرتجعات الشراء', money(balance.returns_total)],
          ['المستحق حاليًا', money(balance.payable_balance)]
        ];

    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'accountStatementModal';
    modal.innerHTML = [
      '<div class="modal-card" role="dialog" aria-modal="true" style="max-width:1240px">',
      '<div class="modal-head">',
      '<div><span class="eyebrow">' + esc(customerMode ? 'العملاء' : 'الموردين') + '</span><h3>' + title + '</h3><span>' + esc(entity.name) + (entity.code ? ' — ' + esc(entity.code) : '') + '</span></div>',
      '<button class="modal-close" id="closeAccountStatement">×</button>',
      '</div>',
      '<div class="stats-grid ' + (customerMode ? 'three' : '') + '" style="margin-bottom:14px">',
      summary.map((x) => '<div class="stat-card"><div><span>' + esc(x[0]) + '</span><strong>' + x[1] + '</strong></div></div>').join(''),
      '</div>',
      '<div class="toolbar" style="margin-bottom:12px">',
      '<label>من<input id="statementFrom" type="date"></label>',
      '<label>إلى<input id="statementTo" type="date"></label>',
      '<button class="button secondary" id="statementReset">إظهار الكل</button>',
      '</div>',
      '<div id="statementBody"></div>',
      '</div>'
    ].join('');
    document.body.appendChild(modal);

    const body = document.getElementById('statementBody');
    const render = () => {
      const from = document.getElementById('statementFrom').value;
      const to = document.getElementById('statementTo').value;
      const filtered = lines.filter((r) => (!from || r.event_date >= from) && (!to || r.event_date <= to));
      const rows = filtered.map((r) => [
        '<tr>',
        '<td>' + esc(dateLabel(r.event_date)) + '</td>',
        '<td><span class="status-pill neutral">' + esc(kindLabel[r.event_type] || r.event_label || r.event_type) + '</span></td>',
        '<td><b>' + esc(r.reference || '—') + '</b><br><span class="subtext">' + esc(r.notes || '') + '</span></td>',
        '<td>' + money(r.debit_amount) + '</td>',
        '<td>' + money(r.credit_amount) + '</td>',
        '<td><b>' + money(r.running_balance) + '</b></td>',
        '</tr>'
      ].join(''));

      body.innerHTML = typeof table === 'function'
        ? table(['التاريخ','الحركة','المرجع / البيان','مدين','دائن','الرصيد'], rows, 'لا توجد حركة في الفترة المحددة.')
        : '<div class="empty-state">لا توجد حركة في الفترة المحددة.</div>';
    };

    document.getElementById('closeAccountStatement').onclick = () => modal.remove();
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.getElementById('statementFrom').onchange = render;
    document.getElementById('statementTo').onchange = render;
    document.getElementById('statementReset').onclick = () => {
      document.getElementById('statementFrom').value = '';
      document.getElementById('statementTo').value = '';
      render();
    };
    render();
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-account-statement]');
    if (!button) return;
    event.preventDefault();
    openStatement(button.dataset.accountType, button.dataset.accountStatement);
  }, true);

  window.openAccountStatement = openStatement;
})();
/* ===== printing_v1.js ===== */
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

/* ===== cutting_lite.js ===== */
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

/* ===== cuts_trace.js ===== */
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

/* ===== opening_lite.js ===== */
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

/* ===== returns_lite.js ===== */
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

/* ===== screens_list.js ===== */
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

/* ===== suppliers_lite.js ===== */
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

