#!/bin/sh
# يبني ملفين بس: JS واحد و CSS واحد — عشان الموبايل يفتح أسرع (طلبات أقل).
set -e
JS="shell.js models_v1.js ready_v1.js sales_v1.js invoices_v1.js collections_v1.js customer_v1.js customer_accounts_v1.js account_statements_v1.js printing_v1.js cutting_lite.js cuts_trace.js opening_lite.js returns_lite.js screens_list.js suppliers_lite.js"
CSS="styles.css g7_pc_cohesion.css cutting_v1.css printing_v1.css brand_v1.css mobile_v1.css"
: > app.bundle.js
for f in $JS; do printf '/* ===== %s ===== */\n' "$f" >> app.bundle.js; cat "$f" >> app.bundle.js; printf '\n' >> app.bundle.js; done
: > app.bundle.css
for f in $CSS; do printf '/* ===== %s ===== */\n' "$f" >> app.bundle.css; cat "$f" >> app.bundle.css; printf '\n' >> app.bundle.css; done
wc -c app.bundle.js app.bundle.css
