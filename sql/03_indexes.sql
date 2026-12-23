-- masna3i-lite · 03 · الفهارس (17)
create index if not exists idx_ready_lots_model_live on ready_lots (factory_id, model_id) where remaining_pieces > 0;
create index if not exists idx_ready_lots_cut on ready_lots (cutting_operation_id);
create index if not exists idx_sra_lot on sale_ready_allocations (ready_lot_id);
create index if not exists idx_sra_line on sale_ready_allocations (sale_line_id);
create index if not exists idx_sale_lines_sale on sale_lines (sale_id);
create index if not exists idx_sales_customer on sales (factory_id, customer_id, sale_date);
create index if not exists idx_invoices_sale on invoices (sale_id);
create index if not exists idx_invoice_lines_invoice on invoice_lines (invoice_id);
create index if not exists idx_collections_customer on collections (factory_id, customer_id, collection_date);
create index if not exists idx_coll_alloc_collection on collection_allocations (collection_id);
create index if not exists idx_coll_alloc_invoice on collection_allocations (invoice_id);
create index if not exists idx_money_movements_account on money_movements (factory_id, account_id, movement_date);
create index if not exists idx_cutting_date on cutting_operations (factory_id, cutting_date desc);
create index if not exists idx_opening_kind on opening_balances (factory_id, kind);
create index if not exists idx_returns_sale on returns (sale_id);
create index if not exists idx_return_lines_return on return_lines (return_id);
create index if not exists idx_return_lines_sale_line on return_lines (sale_line_id);
