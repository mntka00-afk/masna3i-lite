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
