/* مصنعي لايت — فحص تطابق الكود مع القاعدة
   بيطبّق الـSQL على Postgres حقيقي (PGlite) وبعدين يتأكد إن كل جدول/عمود/view/RPC
   الواجهة بتستخدمه موجود فعلًا، وإن كل جدول عليه RLS، وإن كل دالة عليها search_path. */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/lite';
const SQL_FILES = ['01_enums.sql','02_tables.sql','03_indexes.sql','04_private.sql',
  '05_functions_a.sql','05_functions_b.sql','06_views.sql','07_rls.sql','08_model_returns.sql'];
const JS_FILES = ['shell.js','models_v1.js','ready_v1.js','sales_v1.js','invoices_v1.js','collections_v1.js',
  'customer_v1.js','customer_accounts_v1.js','account_statements_v1.js','printing_v1.js',
  'cutting_lite.js','cuts_trace.js','opening_lite.js','returns_lite.js'];

// مسارات خارج النطاق: الخصم وعكس المستندات. printing_v1.js بيقراها جوه try/catch
// فبتفشل بهدوء والفاتورة بتطلع من غير بلوك الخصم. مش جزء من النسخة المختصرة.
const OUT_OF_SCOPE_RELS = new Set(['sale_discounts','sale_discount_reversals','sale_return_reversals']);
const OUT_OF_SCOPE_RPCS = new Set(['post_sale_return_reversal','post_sale_discount_reversal']);

const db = new PGlite();
const results = [];
let failures = 0;
const ok = (n, c, d = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  → ' + d : ''}`); if (!c) failures++; };
const rows = async (sql, p) => (await db.query(sql, p)).rows;

await db.exec(`create role anon; create role authenticated; create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
for (const f of SQL_FILES) await db.exec(fs.readFileSync(path.join(ROOT, 'sql', f), 'utf8'));

// ---- كتالوج القاعدة ----
const cols = await rows(`select table_name, column_name from information_schema.columns where table_schema='public'`);
const columnsBy = new Map();
cols.forEach((c) => {
  if (!columnsBy.has(c.table_name)) columnsBy.set(c.table_name, new Set());
  columnsBy.get(c.table_name).add(c.column_name);
});
const rels = new Set(columnsBy.keys());
const funcs = await rows(`
  select p.proname, coalesce(pg_get_function_arguments(p.oid), '') as args, p.prosecdef,
         coalesce(array_to_string(p.proconfig, ','), '') as cfg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public','private')`);
const funcByName = new Map();
funcs.forEach((f) => { if (!funcByName.has(f.proname)) funcByName.set(f.proname, []); funcByName.get(f.proname).push(f); });

// ---- استخراج استخدامات الواجهة ----
const uses = [];   // {file, table, column?}
const rpcUses = []; // {file, name, params[]}
for (const f of JS_FILES) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const tableRe = /\.from\('([a-z_]+)'\)/g;
  let m;
  while ((m = tableRe.exec(src))) uses.push({ file: f, table: m[1], kind: 'table' });
  const fetchRe = /fetchOne\('([a-z_]+)',\s*'([^']*)'\)/g;
  while ((m = fetchRe.exec(src))) uses.push({ file: f, table: m[1], select: m[2] });
  const fetchRefRe = /fetchRef\('[^']+',\s*'([a-z_]+)',\s*'([^']*)'/g;
  while ((m = fetchRefRe.exec(src))) uses.push({ file: f, table: m[1], select: m[2] });
  const selRe = /\.from\('([a-z_]+)'\)\s*\n?\s*\.select\('([^']*)'\)/g;
  while ((m = selRe.exec(src))) uses.push({ file: f, table: m[1], select: m[2] });
  const rpcRe = /\.rpc\('([a-z_0-9]+)',\s*\{([^}]*)\}/g;
  while ((m = rpcRe.exec(src))) {
    const params = [...m[2].matchAll(/(p_[a-z_0-9]+)\s*:/g)].map((x) => x[1]);
    rpcUses.push({ file: f, name: m[1], params });
  }
}

// 1) كل جدول/view مستخدم موجود
const missingRels = [...new Set(uses.filter((u) => !rels.has(u.table) && !OUT_OF_SCOPE_RELS.has(u.table)).map((u) => `${u.file}: ${u.table}`))];
ok('كل جدول/view بيستخدمه الكود موجود', missingRels.length === 0, missingRels.join(', '));

// 2) كل عمود في select موجود (مع تجاهل التضمين المتداخل)
const badCols = [];
for (const u of uses) {
  if (!u.select || !columnsBy.has(u.table)) continue;
  let depth = 0, buf = '';
  const parts = [];
  for (const ch of u.select) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(buf); buf = ''; continue; }
    if (depth === 0) buf += ch;
  }
  parts.push(buf);
  for (let p of parts) {
    p = p.trim();
    if (!p || p.includes('(') || p.includes(')')) continue;
    if (p === '*') continue;
    const col = p.includes(':') ? p.split(':').pop().trim() : p.split(/\s+/)[0];
    if (!col || col === '*') continue;
    if (!columnsBy.get(u.table).has(col)) badCols.push(`${u.file}: ${u.table}.${col}`);
  }
}
ok('كل الأعمدة اللي الواجهة بتقراها موجودة', badCols.length === 0, [...new Set(badCols)].join(', '));

// 3) كل RPC موجود وبارامتراته مطابقة
const badRpcs = [];
for (const r of rpcUses) {
  if (OUT_OF_SCOPE_RPCS.has(r.name)) continue;
  const defs = funcByName.get(r.name);
  if (!defs) { badRpcs.push(`${r.file}: ${r.name} مش موجودة`); continue; }
  const def = defs[0];
  const defParams = new Set([...def.args.matchAll(/(p_[a-z_0-9]+)/g)].map((x) => x[1]));
  r.params.forEach((p) => { if (!defParams.has(p)) badRpcs.push(`${r.file}: ${r.name} مش بتاخد ${p}`); });
}
ok('كل RPC وبارامتراته مطابقة للدوال', badRpcs.length === 0, [...new Set(badRpcs)].join(', '));

// 4) RLS على كل الجداول
const noRls = await rows(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity = false`);
ok('كل الجداول عليها RLS', noRls.length === 0, noRls.map((r) => r.relname).join(', '));

// 5) search_path على كل الدوال (security definer)
const noPath = funcs.filter((f) => f.prosecdef && !f.cfg.includes('search_path'));
ok('كل دالة security definer عندها search_path', noPath.length === 0, noPath.map((f) => f.proname).join(', '));

// 6) views بـ security_invoker
const views = await rows(`select c.relname, coalesce(array_to_string(c.reloptions, ','), '') as opts
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v'`);
const noInvoker = views.filter((v) => !v.opts.includes('security_invoker=true'));
ok('كل الـviews عليها security_invoker', noInvoker.length === 0, noInvoker.map((v) => v.relname).join(', '));

// 7) العدد المتفق عليه
const tableCount = (await rows(`select count(*)::int c from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'`))[0].c;
const enumCount = (await rows(`select count(*)::int c from pg_type t join pg_namespace n on n.oid=t.typnamespace
  where n.nspname='public' and t.typtype='e'`))[0].c;
const pubFuncs = funcs.filter((f) => !['current_factory_id','is_factory_member','is_factory_role','set_factory_scope','sale_and_invoice_core'].includes(f.proname));
ok('19 جدول', tableCount === 19, `${tableCount}`);
ok('6 enums', enumCount === 6, `${enumCount}`);
ok('10 views', views.length === 10, `${views.length}`);
ok('16 دالة (11 عامة + 5 private)', pubFuncs.length === 11 && funcs.length === 16, `public=${pubFuncs.length} total=${funcs.length}`);

// 8) مفيش policy حذف على المستندات المرحّلة
const delPolicies = await rows(`select tablename, policyname from pg_policies
  where schemaname='public' and cmd='DELETE' and tablename in ('cutting_operations','invoices','sales','collections','returns')`);
ok('مفيش حذف على المستندات المرحّلة', delPolicies.length === 0, delPolicies.map((p) => p.policyname).join(', '));

console.log(results.join('\n'));
console.log(`\n${failures === 0 ? '✅ الكود والقاعدة متطابقين' : '❌ فيه ' + failures + ' فشل'} (${results.length} فحص)`);
process.exit(failures === 0 ? 0 : 1);
