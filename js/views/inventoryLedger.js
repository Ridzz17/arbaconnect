/**
 * ArbaConnect ERP - Inventory & Stock Ledger View
 * Features:
 * - 4 Inventory KPI Cards (Total SKU, Di Bawah ROP, Peringatan FEFO, Ledger Sync SHA-256)
 * - 3 Visual Panels (SVG Donut FEFO chart, Safety stock progress bar, Kartasura warehouse banner)
 * - Section 1: Warehouse Stock Catalog & ROP Monitor with category & status filters, PO restock modal
 * - Section 2: Real-time Immutable Stock Ledger with mutation filter pills (ALL, MASUK, KELUAR, PENYESUAIAN, RETUR)
 * - Modals:
 *   1. + Penerimaan Batch (Inbound Batch Entry)
 *   2. Penyesuaian Opname (Stock Opname Reconciliation)
 *   3. PO Supplier List & Receipt Workflow
 *   4. Terbitkan PO ke Vendor Restock
 *   5. Pratinjau Berkas Cetak Laporan Opname Stok
 * - CSV Export
 */

(function () {
  'use strict';

  window.ArbaViews = window.ArbaViews || {};

  var STORAGE_KEY = 'arba_inv_ui_v1';

  function loadPersistedUi() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  function savePersistedUi(st) {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
        openSections: st.openSections,
        activeAuditTab: st.activeAuditTab
      }));
    } catch (e) {}
  }

  var persisted = loadPersistedUi();

  var state = {
    searchQuery: '',
    selectedCategory: 'all',
    selectedRopStatus: 'all', // 'all' | 'actionable' | 'below-rop' | 'near-ed' | 'safe' | 'empty'
    activeLedgerFilter: 'ALL',
    ledgerSearchQuery: '',
    ledgerPage: 1,
    ledgerPageSize: 8,
    auditSearchQuery: '',
    activeAuditFilter: 'ALL',
    auditPage: 1,
    auditPageSize: 8,
    catalogPage: 1,
    catalogPageSize: 6,
    openSections: (persisted && persisted.openSections) ? persisted.openSections : {
      catalog: true,
      manifests: null, // null = auto-open only if discrepancy exists
      returns: false,
      history: false
    },
    activeAuditTab: (persisted && persisted.activeAuditTab) || 'ledger', // 'ledger' | 'audit'
    expandedSkus: {},
    expandedManifestIds: {},
    expandedLedgerIds: {},
    toolsMenuOpen: false
  };

  var lastContainer = null;
  var _invDocListenerBound = false;

  function isNearEdProduct(p) {
    return p.fefoStatus === 'Kritis (<30 Hari)' || p.fefoStatus === 'Mendekati ED (<3 Bulan)';
  }

  function renderInventoryLedger(container) {
    lastContainer = container;
    var appState = window.ArbaStore.getState();
    var products = appState.products || [];
    var ledger = appState.ledger || [];
    var auditLogs = appState.auditLogs || [];
    var returnsList = appState.returns || [];
    var supplierPOs = appState.supplierPOs || [];
    var salesLoadings = appState.salesLoadings || [];
    var esc = window.ArbaUtils.escapeHtml;

    // Compute metrics
    var totalPhysicalUnits = products.reduce(function (acc, p) { return acc + p.stock; }, 0);
    var belowRopCount = products.filter(function (p) { return p.stock <= p.rop; }).length;
    var criticalExpiryCount = products.filter(function (p) { return p.fefoStatus === 'Kritis (<30 Hari)'; }).length;
    var warningExpiryCount = products.filter(function (p) { return p.fefoStatus === 'Mendekati ED (<3 Bulan)'; }).length;
    var nearEdCount = criticalExpiryCount + warningExpiryCount;
    var actionableCount = products.filter(function (p) { return p.stock <= p.rop || isNearEdProduct(p); }).length;

    var discrepancyCount = salesLoadings.filter(function (ld) {
      return ld.status === 'SELISIH_AUDIT' || (ld.items || []).some(function (i) { return i.discrepancy > 0; });
    }).length;
    var totalManifestCash = salesLoadings.reduce(function (acc, ld) { return acc + (ld.cashCollected || 0); }, 0);

    if (state.openSections.manifests === null) {
      state.openSections.manifests = discrepancyCount > 0;
    }

    var pendingQcCount = returnsList.filter(function (r) { return r.status === 'PENDING_QC'; }).length;
    var quarantinedCount = returnsList.filter(function (r) { return r.status === 'QUARANTINED_CREDIT_NOTE'; }).length;

    // Filter products
    var filteredProducts = products.filter(function (p) {
      var q = state.searchQuery.toLowerCase();
      var matchesSearch = !q ||
        p.name.toLowerCase().indexOf(q) !== -1 ||
        p.sku.toLowerCase().indexOf(q) !== -1 ||
        String(p.activeBatch || '').toLowerCase().indexOf(q) !== -1;

      var matchesCategory =
        state.selectedCategory === 'all' ||
        (state.selectedCategory === 'madu' && p.category === 'Madu Herbal') ||
        (state.selectedCategory === 'kapsul' && p.category === 'Kapsul Herbal') ||
        (state.selectedCategory === 'minyak' && p.category === 'Minyak & Cairan') ||
        (state.selectedCategory === 'kosmetik' && p.category === 'Kosmetik Herbal') ||
        (state.selectedCategory === 'serbuk' && p.category === 'Serbuk');

      var matchesStatus =
        state.selectedRopStatus === 'all' ||
        (state.selectedRopStatus === 'actionable' && (p.stock <= p.rop || isNearEdProduct(p))) ||
        (state.selectedRopStatus === 'safe' && p.stock > p.rop && !isNearEdProduct(p)) ||
        (state.selectedRopStatus === 'below-rop' && p.stock <= p.rop && p.stock > 0) ||
        (state.selectedRopStatus === 'near-ed' && isNearEdProduct(p)) ||
        (state.selectedRopStatus === 'empty' && p.stock === 0);

      return matchesSearch && matchesCategory && matchesStatus;
    });

    var totalCatalogPages = Math.max(1, Math.ceil(filteredProducts.length / state.catalogPageSize));
    if (state.catalogPage > totalCatalogPages) state.catalogPage = totalCatalogPages;
    var paginatedProducts = filteredProducts.slice(
      (state.catalogPage - 1) * state.catalogPageSize,
      state.catalogPage * state.catalogPageSize
    );

    // Filter & paginate ledger
    var ledgerQ = (state.ledgerSearchQuery || '').trim().toLowerCase();
    var filteredLedger = ledger.filter(function (entry) {
      if (state.activeLedgerFilter !== 'ALL' && entry.type !== state.activeLedgerFilter) return false;
      if (!ledgerQ) return true;
      return [entry.id, entry.docRef, entry.skuCode, entry.skuName, entry.batch, entry.operator]
        .some(function (v) { return String(v || '').toLowerCase().indexOf(ledgerQ) !== -1; });
    });
    var totalLedgerPages = Math.max(1, Math.ceil(filteredLedger.length / state.ledgerPageSize));
    if (state.ledgerPage > totalLedgerPages) state.ledgerPage = totalLedgerPages;
    var paginatedLedger = filteredLedger.slice(
      (state.ledgerPage - 1) * state.ledgerPageSize,
      state.ledgerPage * state.ledgerPageSize
    );

    // Filter & paginate audit logs
    var auditQ = (state.auditSearchQuery || '').trim().toLowerCase();
    var filteredAuditLogs = auditLogs.filter(function (al) {
      if (state.activeAuditFilter !== 'ALL' && al.action !== state.activeAuditFilter) return false;
      if (!auditQ) return true;
      return [al.id, al.action, al.actor, al.outletName, al.outletId, al.sku, al.productName, al.batch, al.docRef, al.details]
        .some(function (v) { return String(v || '').toLowerCase().indexOf(auditQ) !== -1; });
    });
    var totalAuditPages = Math.max(1, Math.ceil(filteredAuditLogs.length / state.auditPageSize));
    if (state.auditPage > totalAuditPages) state.auditPage = totalAuditPages;
    var paginatedAuditLogs = filteredAuditLogs.slice(
      (state.auditPage - 1) * state.auditPageSize,
      state.auditPage * state.auditPageSize
    );

    var allExpanded = Boolean(
      state.openSections.catalog &&
      state.openSections.manifests &&
      state.openSections.returns &&
      state.openSections.history
    );

    var html = `
      <div class="flex flex-col w-full gap-space-md pb-space-xl">
        <!-- Top Bar / Consolidated Action Center -->
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
          <div class="flex items-center gap-3 flex-wrap">
            <h1 class="text-xl text-on-surface tracking-tight font-bold">
              Stok &amp; Buku Besar
            </h1>
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-status-success-bg text-status-success-text text-[11px] font-semibold">
              <span class="material-symbols-outlined text-[13px]">thermostat</span>
              <span>Kartasura 22,4°C · RH 52%</span>
            </span>
          </div>

          <!-- Primary Actions + Overflow Dropdown -->
          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              id="btn-inbound-batch"
              class="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold whitespace-nowrap transition-colors shadow-xs active:scale-95 cursor-pointer border-0"
              type="button"
            >
              <span class="material-symbols-outlined text-[16px]">add_box</span>
              <span>+ Barang Masuk</span>
            </button>

            <button
              id="btn-adjust-opname"
              class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-border-subtle/50"
              type="button"
            >
              <span class="material-symbols-outlined text-[15px] text-on-surface-variant">tune</span>
              <span>Opname</span>
            </button>

            <button
              id="btn-supplier-po-list"
              class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-primary text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-border-subtle/50"
              type="button"
            >
              <span class="material-symbols-outlined text-[15px]">local_mall</span>
              <span>PO Supplier</span>
              ${supplierPOs.length > 0 ? `<span class="px-1.5 py-0.2 rounded-full bg-primary text-white text-[10px] font-bold">${supplierPOs.length}</span>` : ''}
            </button>

            <div class="action-dropdown" id="inv-tools-dropdown">
              <button
                id="btn-inv-tools-toggle"
                type="button"
                aria-expanded="${state.toolsMenuOpen ? 'true' : 'false'}"
                class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-border-subtle/50"
              >
                <span class="material-symbols-outlined text-[15px] text-on-surface-variant">more_horiz</span>
                <span>Alat &amp; Berkas</span>
                <span class="material-symbols-outlined text-[15px] text-on-surface-variant">expand_more</span>
              </button>
              <div id="inv-tools-menu" class="action-dropdown-menu ${state.toolsMenuOpen ? '' : 'hidden'}">
                <div class="action-dropdown-group-label">Kepatuhan CDOB &amp; Batch</div>
                <button id="btn-qr-batch-modal" type="button" class="action-dropdown-item">
                  <span class="material-symbols-outlined text-[16px] text-primary">qr_code_scanner</span>
                  <span>QR Batch &amp; Label</span>
                </button>
                <button id="btn-chain-audit-modal" type="button" class="action-dropdown-item">
                  <span class="material-symbols-outlined text-[16px] text-emerald-600">verified_user</span>
                  <span>Audit Rantai CDOB</span>
                </button>
                <button id="btn-batch-recall-modal" type="button" class="action-dropdown-item item-danger">
                  <span class="material-symbols-outlined text-[16px]">gpp_maybe</span>
                  <span>Batch Recall BPOM</span>
                </button>
                <div class="action-dropdown-divider"></div>
                <div class="action-dropdown-group-label">Data &amp; Cetak</div>
                <button id="btn-import-ledger-csv" type="button" class="action-dropdown-item">
                  <span class="material-symbols-outlined text-[16px] text-primary">upload_file</span>
                  <span>Impor Master CSV</span>
                </button>
                <button id="btn-export-ledger-csv" type="button" class="action-dropdown-item">
                  <span class="material-symbols-outlined text-[16px] text-on-surface-variant">table_chart</span>
                  <span>Ekspor Buku Besar CSV</span>
                </button>
                <button id="btn-print-opname" type="button" class="action-dropdown-item">
                  <span class="material-symbols-outlined text-[16px] text-on-surface-variant">print</span>
                  <span>Cetak Laporan Opname</span>
                </button>
              </div>
            </div>

            <button
              id="btn-inv-toggle-all"
              type="button"
              class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-border-subtle/50"
            >
              <span class="material-symbols-outlined text-[15px]">${allExpanded ? 'unfold_less' : 'unfold_more'}</span>
              <span>${allExpanded ? 'Lipat Semua' : 'Buka Semua'}</span>
            </button>
          </div>
        </div>

        <!-- KPI Cards Metric Grid (Interactive Click-to-Filter / Unfold) -->
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <!-- Card 1: Total SKU Aktif -->
          <div id="kpi-inv-all" role="button" tabindex="0" class="kpi-interactive ${state.selectedRopStatus === 'all' ? 'is-active-filter' : ''} bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div class="flex items-start justify-between">
              <div>
                <span class="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                  Total SKU Aktif
                </span>
                <div class="text-2xl text-on-surface mt-1 tracking-tight font-bold">
                  ${products.length} <span class="text-xs text-on-surface-variant font-normal">SKU</span>
                </div>
              </div>
              <div class="w-9 h-9 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
                <span class="material-symbols-outlined text-[20px]">medication</span>
              </div>
            </div>
            <div class="mt-4 pt-2.5 border-t border-border-subtle/40 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Total Saldo Fisik</span>
              <span class="font-mono font-semibold text-primary">${window.ArbaUtils.formatNumber(totalPhysicalUnits)} unit</span>
            </div>
          </div>

          <!-- Card 2: Di Bawah ROP -->
          <div id="kpi-inv-rop" role="button" tabindex="0" class="kpi-interactive ${state.selectedRopStatus === 'below-rop' ? 'is-active-filter' : ''} bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div class="flex items-start justify-between">
              <div>
                <div class="flex items-center gap-1.5">
                  <span class="text-xs text-amber-700 uppercase tracking-wider font-semibold">Di Bawah ROP</span>
                  <span class="w-2 h-2 rounded-full bg-amber-500 inline-block"></span>
                </div>
                <div class="text-2xl text-amber-700 mt-1 tracking-tight font-bold">
                  ${belowRopCount} <span class="text-xs text-on-surface-variant font-normal">SKU</span>
                </div>
              </div>
              <div class="w-9 h-9 rounded-lg bg-status-warning-bg flex items-center justify-center text-status-warning-text">
                <span class="material-symbols-outlined text-[20px]">production_quantity_limits</span>
              </div>
            </div>
            <div class="mt-4 pt-2.5 border-t border-border-subtle/40 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Buffer Pengaman 95%</span>
              <span class="font-semibold text-amber-700">${belowRopCount > 0 ? 'Filter ROP' : 'Aman'}</span>
            </div>
          </div>

          <!-- Card 3: Peringatan FEFO -->
          <div id="kpi-inv-fefo" role="button" tabindex="0" class="kpi-interactive ${state.selectedRopStatus === 'near-ed' ? 'is-active-filter' : ''} bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div class="flex items-start justify-between">
              <div>
                <span class="text-xs text-rose-700 uppercase tracking-wider font-semibold">Peringatan FEFO</span>
                <div class="text-2xl text-rose-700 mt-1 tracking-tight font-bold">
                  ${criticalExpiryCount} <span class="text-xs text-on-surface-variant font-normal">Kritis &lt;30 Hr</span>
                </div>
              </div>
              <div class="w-9 h-9 rounded-lg bg-status-danger-bg flex items-center justify-center text-status-danger-text">
                <span class="material-symbols-outlined text-[20px]">event_busy</span>
              </div>
            </div>
            <div class="mt-4 pt-2.5 border-t border-border-subtle/40 flex items-center justify-between text-xs text-on-surface-variant">
              <span>${warningExpiryCount} Batch &lt;90 Hari</span>
              <span class="font-semibold text-rose-700">Filter Near-ED</span>
            </div>
          </div>

          <!-- Card 4: Total Mutasi Ledger -->
          <div id="kpi-inv-ledger" role="button" tabindex="0" class="kpi-interactive bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div class="flex items-start justify-between">
              <div>
                <span class="text-xs text-primary uppercase tracking-wider font-semibold">Mutasi Buku Besar</span>
                <div class="text-2xl text-primary mt-1 tracking-tight font-bold">
                  ${ledger.length} <span class="text-xs text-on-surface-variant font-normal">Entri</span>
                </div>
              </div>
              <div class="w-9 h-9 rounded-lg bg-status-success-bg flex items-center justify-center text-status-success-text">
                <span class="material-symbols-outlined text-[20px]">receipt_long</span>
              </div>
            </div>
            <div class="mt-4 pt-2.5 border-t border-border-subtle/40 flex items-center justify-between text-xs text-on-surface-variant">
              <span>${auditLogs.length} Jejak Traceability</span>
              <span class="font-semibold text-primary">Buka Riwayat</span>
            </div>
          </div>
        </div>

        <!-- PANEL 1: Katalog Stok Gudang & ROP (Expanded by Default · 5 Core Columns + Inline Row Expansion) -->
        <section id="sec-inv-catalog" class="fold-section ${state.openSections.catalog ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-inv-fold"
            data-section="catalog"
            aria-expanded="${state.openSections.catalog ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] text-primary">inventory_2</span>
              <h2 class="fold-title">Katalog Stok Gudang &amp; ROP</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge badge-neutral">${products.length} SKU</span>
                <span class="badge ${belowRopCount > 0 ? 'badge-warning' : 'badge-success'}">${belowRopCount} Di Bawah ROP</span>
                <span class="badge ${nearEdCount > 0 ? 'badge-danger' : 'badge-neutral'}">${nearEdCount} Near-ED</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div class="fold-body">
            <!-- Filters -->
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <div class="relative">
                  <span class="material-symbols-outlined text-on-surface-variant absolute left-2.5 top-2 text-[17px]" aria-hidden="true">search</span>
                  <input
                    id="catalog-search"
                    value="${esc(state.searchQuery)}"
                    aria-label="Cari SKU, Nama Produk, atau Batch"
                    class="pl-8 pr-3 py-1.5 bg-surface-container-low rounded-lg text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:bg-surface-container w-52 sm:w-60 text-xs border border-border-subtle/50"
                    placeholder="Cari SKU / Produk / Batch..."
                    type="text"
                  />
                </div>
                <button
                  id="btn-catalog-actionable-chip"
                  type="button"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    state.selectedRopStatus === 'actionable'
                      ? 'bg-primary text-white border border-primary'
                      : 'bg-surface-container-low hover:bg-surface-container text-on-surface border border-border-subtle/50'
                  }"
                >
                  Perlu Tindakan (${actionableCount})
                </button>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <select
                  id="catalog-category-select"
                  aria-label="Filter Kategori Produk Herbal"
                  class="bg-surface-container-low text-on-surface px-2.5 py-1.5 rounded-lg cursor-pointer focus:outline-none text-xs border border-border-subtle/50"
                >
                  <option value="all" ${state.selectedCategory === 'all' ? 'selected' : ''}>Semua Kategori</option>
                  <option value="madu" ${state.selectedCategory === 'madu' ? 'selected' : ''}>Madu Herbal</option>
                  <option value="kapsul" ${state.selectedCategory === 'kapsul' ? 'selected' : ''}>Kapsul Herbal</option>
                  <option value="minyak" ${state.selectedCategory === 'minyak' ? 'selected' : ''}>Minyak &amp; Cairan</option>
                  <option value="kosmetik" ${state.selectedCategory === 'kosmetik' ? 'selected' : ''}>Kosmetik Herbal</option>
                  <option value="serbuk" ${state.selectedCategory === 'serbuk' ? 'selected' : ''}>Serbuk</option>
                </select>
                <select
                  id="catalog-rop-select"
                  aria-label="Filter Status Reorder Point (ROP)"
                  class="bg-surface-container-low text-on-surface px-2.5 py-1.5 rounded-lg cursor-pointer focus:outline-none text-xs border border-border-subtle/50"
                >
                  <option value="all" ${state.selectedRopStatus === 'all' ? 'selected' : ''}>Semua Status</option>
                  <option value="actionable" ${state.selectedRopStatus === 'actionable' ? 'selected' : ''}>Perlu Tindakan (ROP / ED)</option>
                  <option value="below-rop" ${state.selectedRopStatus === 'below-rop' ? 'selected' : ''}>Di Bawah ROP</option>
                  <option value="near-ed" ${state.selectedRopStatus === 'near-ed' ? 'selected' : ''}>Mendekati ED (FEFO)</option>
                  <option value="safe" ${state.selectedRopStatus === 'safe' ? 'selected' : ''}>Stok Optimal</option>
                  <option value="empty" ${state.selectedRopStatus === 'empty' ? 'selected' : ''}>Stok Habis</option>
                </select>
                ${window.ArbaApp.infoBtn('Klik baris produk untuk melihat rincian kategori, safety stock, formula ROP (Lead Time × Demand), dan NIE BPOM.', 'Informasi Katalog Stok')}
              </div>
            </div>

            <!-- 5-Column Scannable Table with Click-to-Expand Row Detail -->
            <div class="overflow-x-auto rounded-xl border border-border-subtle/40">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-surface-container-low/70 text-on-surface-variant uppercase tracking-wider text-[11px]">
                    <th class="py-2.5 px-3 font-bold">Produk &amp; SKU</th>
                    <th class="py-2.5 px-3 font-bold text-right">Saldo / ROP</th>
                    <th class="py-2.5 px-3 font-bold">Batch &amp; ED</th>
                    <th class="py-2.5 px-3 font-bold">Status</th>
                    <th class="py-2.5 px-3 font-bold text-center">Tindakan</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/40 text-on-surface">
                  ${paginatedProducts.length === 0 ? `
                    <tr><td colspan="5" class="p-6 text-center text-on-surface-variant">Tidak ada SKU yang cocok dengan filter.</td></tr>
                  ` : paginatedProducts.map(function (p) {
                    var isBelowRop = p.stock <= p.rop;
                    var isCriticalExp = p.fefoStatus === 'Kritis (<30 Hari)';
                    var isWarningExp = p.fefoStatus === 'Mendekati ED (<3 Bulan)';
                    var isExpanded = Boolean(state.expandedSkus[p.sku]);

                    var rowBgClass = 'hover:bg-surface-container-low/50 transition-colors';
                    if (isCriticalExp) rowBgClass = 'bg-status-danger-bg/20 hover:bg-status-danger-bg/30 transition-colors';
                    else if (isBelowRop) rowBgClass = 'bg-status-warning-bg/20 hover:bg-status-warning-bg/30 transition-colors';

                    var statusBadge = isCriticalExp
                      ? '<span class="badge badge-danger">Kritis &lt;30 Hr</span>'
                      : isWarningExp
                      ? '<span class="badge badge-warning">Near-ED &lt;90 Hr</span>'
                      : isBelowRop
                      ? '<span class="badge badge-warning">Di Bawah ROP</span>'
                      : '<span class="badge badge-success">Optimal</span>';

                    return `
                      <tr class="expandable-row ${isExpanded ? 'is-expanded' : ''} ${rowBgClass}" data-expand-sku="${esc(p.sku)}">
                        <td class="py-2.5 px-3">
                          <div class="flex items-center gap-2">
                            <span class="expandable-row-chevron">
                              <span class="material-symbols-outlined text-[16px]">chevron_right</span>
                            </span>
                            <div class="min-w-0">
                              <div class="font-semibold text-on-surface truncate">${esc(p.name)}</div>
                              <div class="font-mono text-[11px] text-on-surface-variant">${esc(p.sku)}</div>
                            </div>
                          </div>
                        </td>
                        <td class="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                          <div class="font-bold ${isCriticalExp ? 'text-rose-600' : isBelowRop ? 'text-amber-700' : 'text-on-surface'}">${window.ArbaUtils.formatNumber(p.stock)} unit</div>
                          <div class="text-[10px] text-on-surface-variant">ROP ${p.rop}</div>
                        </td>
                        <td class="py-2.5 px-3 font-mono whitespace-nowrap">
                          <div class="text-on-surface font-semibold">${esc(p.activeBatch)}</div>
                          <div class="text-[11px] ${isCriticalExp ? 'text-rose-600 font-bold' : isWarningExp ? 'text-amber-700 font-semibold' : 'text-on-surface-variant'}">ED ${esc(p.fefoDate)}</div>
                        </td>
                        <td class="py-2.5 px-3 whitespace-nowrap">${statusBadge}</td>
                        <td class="py-2.5 px-3 text-center whitespace-nowrap">
                          ${(isCriticalExp || isBelowRop) ? `
                            <button
                              class="btn-trigger-po inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${isCriticalExp ? 'bg-primary hover:bg-primary-container' : 'bg-badge-amber hover:bg-status-warning-text'} text-white text-[11px] font-semibold transition-colors cursor-pointer border-0"
                              data-sku="${esc(p.sku)}"
                              type="button"
                            >
                              <span class="material-symbols-outlined text-[15px]">shopping_cart_checkout</span>
                              <span>Restock PO</span>
                            </button>
                          ` : `
                            <span class="text-[11px] text-on-surface-variant font-medium">—</span>
                          `}
                        </td>
                      </tr>
                      ${isExpanded ? `
                        <tr class="expanded-row-detail">
                          <td colspan="5">
                            <div class="expanded-detail-grid">
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">Kategori</span>
                                <span class="expanded-detail-value">${esc(p.category)}</span>
                              </div>
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">Safety Stock</span>
                                <span class="expanded-detail-value font-mono">${p.safetyStock} unit</span>
                              </div>
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">Formula ROP</span>
                                <span class="expanded-detail-value font-mono">${esc(p.ropFormula || '-')}</span>
                              </div>
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">NIE BPOM</span>
                                <span class="expanded-detail-value font-mono">${esc(p.nieBpom || '-')}</span>
                              </div>
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">Harga Satuan</span>
                                <span class="expanded-detail-value font-mono">${window.ArbaUtils.formatRupiah(p.unitPrice || 0)}</span>
                              </div>
                              <div class="expanded-detail-item">
                                <span class="expanded-detail-label">Aksi Cepat</span>
                                <button
                                  type="button"
                                  class="btn-sku-view-ledger self-start px-2.5 py-1 rounded-md bg-surface-container hover:bg-primary hover:text-white text-primary text-[11px] font-semibold border border-border-subtle/60 cursor-pointer transition-colors"
                                  data-sku="${esc(p.sku)}"
                                >
                                  Lihat Mutasi SKU Ini
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ` : ''}
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>

            <!-- Table Pagination -->
            <div class="flex flex-col sm:flex-row items-center justify-between gap-2 text-on-surface-variant text-xs">
              <div>Menampilkan ${paginatedProducts.length} dari ${filteredProducts.length} SKU (Hal ${state.catalogPage}/${totalCatalogPages})</div>
              <div class="flex items-center gap-1">
                <button id="btn-catalog-prev" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.catalogPage <= 1 ? 'opacity-40' : ''}">&lt; Sebelumnya</button>
                ${Array.from({ length: totalCatalogPages }, function (_, idx) {
                  var pNum = idx + 1;
                  var active = pNum === state.catalogPage;
                  return `<button type="button" class="btn-catalog-page px-2.5 py-1 rounded ${active ? 'bg-primary text-white font-bold' : 'bg-surface-container-low hover:bg-surface-container text-on-surface font-semibold'} border-0 cursor-pointer" data-page="${pNum}">${pNum}</button>`;
                }).join('')}
                <button id="btn-catalog-next" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.catalogPage >= totalCatalogPages ? 'opacity-40' : ''}">Berikutnya &gt;</button>
              </div>
            </div>
          </div>
        </section>

        <!-- PANEL 2: Rekonsiliasi Manifest Armada Sales (Auto-Expanded Only If Discrepancy > 0) -->
        <section id="sec-inv-manifests" class="fold-section ${state.openSections.manifests ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-inv-fold"
            data-section="manifests"
            aria-expanded="${state.openSections.manifests ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] ${discrepancyCount > 0 ? 'text-rose-600' : 'text-primary'}">local_shipping</span>
              <h2 class="fold-title">Manifest Armada Sales</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge badge-neutral">${salesLoadings.length} Armada</span>
                <span class="badge ${discrepancyCount > 0 ? 'badge-danger' : 'badge-success'}">
                  ${discrepancyCount > 0 ? discrepancyCount + ' Selisih Audit' : 'Semua Sesuai'}
                </span>
                <span class="badge badge-neutral">Tagihan ${window.ArbaUtils.formatRupiah(totalManifestCash)}</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div class="fold-body">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-1.5 text-xs text-on-surface-variant">
                <span>Rekonsiliasi muatan keberangkatan, penyerahan outlet, dan pengembalian sore.</span>
                ${window.ArbaApp.infoBtn('Memverifikasi kesesuaian kuantitas fisik produk yang dibawa personel sales dengan bukti penyerahan outlet dan sisa pengembalian ke gudang.', 'Informasi Manifest Sales')}
              </div>
              <button
                id="btn-new-sales-load"
                type="button"
                class="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold cursor-pointer border-0 inline-flex items-center gap-1.5 shrink-0"
              >
                <span class="material-symbols-outlined text-[15px]">local_shipping</span>
                <span>+ Catat Manifest Sales</span>
              </button>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
              ${salesLoadings.map(function (ld) {
                var items = ld.items || [];
                var hasDiscrepancy = ld.status === 'SELISIH_AUDIT' || items.some(function (i) { return i.discrepancy > 0; });
                var isKlop = ld.status === 'TERVERIFIKASI_KLOP' && !hasDiscrepancy;
                var badgeCls = hasDiscrepancy ? 'badge-danger' : (isKlop ? 'badge-success' : 'badge-warning');
                var badgeLabel = hasDiscrepancy ? 'SELISIH AUDIT' : (isKlop ? 'SESUAI' : 'DALAM PERJALANAN');

                var totLoaded = items.reduce(function (s, i) { return s + (i.loadedQty || 0); }, 0);
                var totDropped = items.reduce(function (s, i) { return s + (i.droppedQty || 0); }, 0);
                var totReturned = items.reduce(function (s, i) { return s + (i.returnedQty || 0); }, 0);
                var isSkuListOpen = state.expandedManifestIds[ld.id] !== undefined
                  ? Boolean(state.expandedManifestIds[ld.id])
                  : hasDiscrepancy;

                return `
                  <div class="rounded-xl p-3.5 flex flex-col justify-between gap-2.5 bg-surface-container-low border border-border-subtle">
                    <div class="space-y-2">
                      <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <div class="font-bold text-sm text-on-surface truncate">${esc(ld.salesRep)}</div>
                          <div class="text-[11px] text-on-surface-variant truncate">${esc(ld.division)} · ${esc(ld.routeArea)}</div>
                        </div>
                        <span class="badge ${badgeCls} shrink-0">${badgeLabel}</span>
                      </div>

                      ${ld.auditNote ? `
                        <div class="p-2 rounded-lg text-[11px] font-semibold bg-status-danger-bg text-status-danger-text">
                          ${esc(ld.auditNote)}
                        </div>
                      ` : ''}

                      <div class="grid grid-cols-3 gap-1.5 text-center text-[11px] bg-surface-container-lowest rounded-lg p-2 border border-border-subtle/70">
                        <div>
                          <div class="text-[10px] text-on-surface-variant">Kuota</div>
                          <div class="font-mono font-bold text-on-surface">${totLoaded}</div>
                        </div>
                        <div>
                          <div class="text-[10px] text-on-surface-variant">Diserahkan</div>
                          <div class="font-mono font-bold text-emerald-700">${totDropped}</div>
                        </div>
                        <div>
                          <div class="text-[10px] text-on-surface-variant">Kembali</div>
                          <div class="font-mono font-bold ${hasDiscrepancy ? 'text-rose-600' : 'text-on-surface'}">${totReturned}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        class="manifest-fold-trigger btn-toggle-manifest-skus"
                        data-manifest-id="${esc(ld.id)}"
                        aria-expanded="${isSkuListOpen ? 'true' : 'false'}"
                      >
                        <span>Rincian ${items.length} SKU</span>
                        <span class="material-symbols-outlined text-[16px]">${isSkuListOpen ? 'expand_less' : 'expand_more'}</span>
                      </button>

                      ${isSkuListOpen ? `
                        <div class="bg-surface-container-lowest rounded-lg p-2 space-y-1.5 border border-border-subtle text-xs">
                          <div class="grid grid-cols-12 text-[10px] font-bold text-on-surface-variant uppercase pb-1 border-b border-border-subtle">
                            <span class="col-span-5">SKU</span>
                            <span class="col-span-2 text-center">Bawa</span>
                            <span class="col-span-2 text-center">Drop</span>
                            <span class="col-span-3 text-right">Kembali</span>
                          </div>
                          ${items.map(function (it) {
                            return `
                              <div class="grid grid-cols-12 items-center text-[11px] text-on-surface">
                                <span class="col-span-5 font-semibold truncate" title="${esc(it.name)}">${esc(it.name)}</span>
                                <span class="col-span-2 text-center font-mono font-bold">${it.loadedQty}</span>
                                <span class="col-span-2 text-center font-mono text-emerald-700 font-bold">${it.droppedQty}</span>
                                <span class="col-span-3 text-right font-mono font-bold ${it.discrepancy > 0 ? 'text-rose-600' : 'text-on-surface'}">
                                  ${it.returnedQty}${it.discrepancy > 0 ? ` (-${it.discrepancy})` : ''}
                                </span>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      ` : ''}
                    </div>

                    <div class="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle/60 text-xs">
                      <span class="text-on-surface-variant">Tagihan: <b class="text-on-surface font-mono">${window.ArbaUtils.formatRupiah(ld.cashCollected)}</b></span>
                      <button
                        type="button"
                        class="btn-reconcile-load px-2.5 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-[11px] font-semibold cursor-pointer border-0 whitespace-nowrap shrink-0"
                        data-load-id="${esc(ld.id)}"
                      >
                        ${hasDiscrepancy ? 'Rekonsiliasi' : 'Verifikasi'}
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </section>

        <!-- PANEL 3: Retur Konsinyasi, Credit Note & Karantina BAP CDOB (Folded by Default) -->
        <section id="sec-inv-returns" class="fold-section ${state.openSections.returns ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-inv-fold"
            data-section="returns"
            aria-expanded="${state.openSections.returns ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] ${pendingQcCount > 0 ? 'text-amber-600' : 'text-primary'}">assignment_return</span>
              <h2 class="fold-title">Retur Konsinyasi &amp; Karantina BAP CDOB</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge ${pendingQcCount > 0 ? 'badge-warning' : 'badge-neutral'}">${pendingQcCount} Menunggu QC</span>
                <span class="badge ${quarantinedCount > 0 ? 'badge-danger' : 'badge-neutral'}">${quarantinedCount} Siap BAP</span>
                <span class="badge badge-neutral">${returnsList.length} Total</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div class="fold-body">
            <div class="overflow-x-auto rounded-xl border border-border-subtle/40">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-surface-container-low/70 text-on-surface-variant uppercase tracking-wider text-[11px]">
                    <th class="py-2.5 px-3 font-bold">ID Retur &amp; Waktu</th>
                    <th class="py-2.5 px-3 font-bold">Outlet &amp; Sales</th>
                    <th class="py-2.5 px-3 font-bold">SKU, Batch &amp; Qty</th>
                    <th class="py-2.5 px-3 font-bold">Alasan &amp; Kondisi</th>
                    <th class="py-2.5 px-3 font-bold">Credit Note &amp; Status</th>
                    <th class="py-2.5 px-3 font-bold text-right">Aksi QC / CDOB</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/40 text-on-surface">
                  ${returnsList.length === 0 ? `
                    <tr><td colspan="6" class="py-6 text-center text-on-surface-variant text-xs">Belum ada pengajuan retur barang dari lapangan.</td></tr>
                  ` : returnsList.map(function (ret) {
                    var stBadge = 'badge-warning';
                    var stLabel = 'Menunggu QC';
                    if (ret.status === 'QUARANTINED_CREDIT_NOTE') {
                      stBadge = 'badge-danger';
                      stLabel = 'Karantina CDOB';
                    } else if (ret.status === 'DESTROYED_BAP') {
                      stBadge = 'badge-primary';
                      stLabel = 'Dimusnahkan (' + (ret.bapNo || 'BAP') + ')';
                    } else if (ret.status === 'RESTOCKED_GOOD') {
                      stBadge = 'badge-success';
                      stLabel = 'Layak Jual';
                    }
                    return `
                      <tr class="hover:bg-surface-container-low/40 transition-colors">
                        <td class="py-2.5 px-3 whitespace-nowrap">
                          <div class="font-mono font-bold text-on-surface">${esc(ret.id)}</div>
                          <div class="text-[10px] text-on-surface-variant">${esc(ret.createdAt || '-')}</div>
                        </td>
                        <td class="py-2.5 px-3">
                          <div class="font-semibold text-on-surface">${esc(ret.outletName)}</div>
                          <div class="text-[10px] text-on-surface-variant">Sales: ${esc(ret.salesRep)}</div>
                        </td>
                        <td class="py-2.5 px-3">
                          <div class="font-semibold text-on-surface">${esc(ret.productName)}</div>
                          <div class="font-mono text-[10px] text-on-surface-variant">${esc(ret.batch)} · <b>${ret.qty} unit</b></div>
                        </td>
                        <td class="py-2.5 px-3 max-w-[240px]">
                          <div class="font-semibold text-rose-700 text-[11px]">${esc(ret.reason)}</div>
                          <div class="text-[10px] text-on-surface-variant">${esc(ret.conditionNote || '-')}</div>
                        </td>
                        <td class="py-2.5 px-3">
                          <span class="badge ${stBadge}">${stLabel}</span>
                          <div class="font-mono text-[10px] text-on-surface mt-1">
                            ${ret.creditNoteNo ? `CN: <b>${esc(ret.creditNoteNo)}</b> · ` : ''}${window.ArbaUtils.formatRupiah(ret.creditNoteAmount || 0)}
                          </div>
                        </td>
                        <td class="py-2.5 px-3 text-right whitespace-nowrap">
                          ${ret.status === 'PENDING_QC' ? `
                            <div class="flex items-center justify-end gap-1">
                              <button type="button" class="btn-verify-ret-quarantine px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer border-0" data-ret-id="${esc(ret.id)}">Karantina &amp; CN</button>
                              <button type="button" class="btn-verify-ret-good px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer border-0" data-ret-id="${esc(ret.id)}">Layak Jual</button>
                            </div>
                          ` : (ret.status === 'QUARANTINED_CREDIT_NOTE' || ret.status === 'DESTROYED_BAP') ? `
                            <button type="button" class="btn-open-bap-modal px-2.5 py-1 rounded-lg bg-primary hover:bg-primary-container text-white text-[10px] font-bold cursor-pointer border-0 inline-flex items-center gap-1" data-ret-id="${esc(ret.id)}">
                              <span class="material-symbols-outlined text-[13px]">local_fire_department</span>
                              <span>${ret.status === 'DESTROYED_BAP' ? 'Lihat / Cetak BAP' : 'Proses &amp; Cetak BAP'}</span>
                            </button>
                          ` : `<span class="text-[10px] text-emerald-700 font-semibold">Selesai QC</span>`}
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- PANEL 4: Riwayat Mutasi & Jejak Audit (Combined Paginated Ledger + Traceability Tabs · Folded by Default) -->
        <section id="sec-inv-ledger" class="fold-section ${state.openSections.history ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-inv-fold"
            data-section="history"
            aria-expanded="${state.openSections.history ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] text-primary">receipt_long</span>
              <h2 class="fold-title">Riwayat Mutasi &amp; Jejak Audit</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge badge-primary">${ledger.length} Mutasi Stok</span>
                <span class="badge badge-neutral">${auditLogs.length} Jejak Audit</span>
                <span class="badge badge-success">Terkunci SHA-256</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div id="sec-inv-audit" class="fold-body">
            <!-- Tab Bar + Context Filters -->
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div class="seg-tabs" role="tablist">
                <button type="button" role="tab" class="seg-tab btn-inv-audit-tab ${state.activeAuditTab === 'ledger' ? 'is-active' : ''}" data-tab="ledger">
                  <span>Buku Besar Stok</span>
                  <span class="seg-tab-count">${filteredLedger.length}</span>
                </button>
                <button type="button" role="tab" class="seg-tab btn-inv-audit-tab ${state.activeAuditTab === 'audit' ? 'is-active' : ''}" data-tab="audit">
                  <span>Jejak Siklus Barang</span>
                  <span class="seg-tab-count">${filteredAuditLogs.length}</span>
                </button>
              </div>

              ${state.activeAuditTab === 'ledger' ? `
                <div class="flex flex-wrap items-center gap-2">
                  <div class="relative">
                    <span class="material-symbols-outlined text-on-surface-variant absolute left-2.5 top-2 text-[16px] pointer-events-none">search</span>
                    <input
                      id="ledger-search-input"
                      type="text"
                      value="${esc(state.ledgerSearchQuery)}"
                      placeholder="Cari SKU, Batch, Ref..."
                      class="pl-8 pr-3 py-1.5 rounded-lg bg-surface-container-low text-xs text-on-surface border border-border-subtle/50 focus:outline-none w-44"
                    />
                  </div>
                  <div class="flex flex-wrap items-center gap-1">
                    ${['ALL', 'MASUK', 'KELUAR', 'PENYESUAIAN', 'RETUR'].map(function (filter) {
                      var isActive = state.activeLedgerFilter === filter;
                      var label = filter === 'ALL' ? 'Semua' : (filter === 'MASUK' ? '+ Masuk' : (filter === 'KELUAR' ? '- Keluar' : (filter === 'PENYESUAIAN' ? 'Opname' : 'Retur')));
                      return `
                        <button
                          class="btn-ledger-filter px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border-0 ${isActive ? 'bg-primary text-white shadow-xs' : 'bg-surface-container-low hover:bg-surface-container text-on-surface'}"
                          data-filter="${filter}"
                          type="button"
                        >${label}</button>
                      `;
                    }).join('')}
                  </div>
                </div>
              ` : `
                <div class="flex flex-wrap items-center gap-2">
                  <div class="relative min-w-[200px]">
                    <span class="material-symbols-outlined text-on-surface-variant absolute left-2.5 top-2 text-[16px] pointer-events-none">search</span>
                    <input
                      id="audit-log-search"
                      type="text"
                      value="${esc(state.auditSearchQuery)}"
                      placeholder="Cari SKU, Batch, Sales, Outlet..."
                      class="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-container-low text-xs text-on-surface border border-border-subtle/50 focus:outline-none"
                    />
                  </div>
                  <select
                    id="audit-log-action-filter"
                    aria-label="Filter tipe aksi audit log"
                    class="px-2.5 py-1.5 rounded-lg bg-surface-container-low text-xs font-semibold text-on-surface border border-border-subtle/50 cursor-pointer"
                  >
                    <option value="ALL" ${state.activeAuditFilter === 'ALL' ? 'selected' : ''}>Semua Aktivitas (${auditLogs.length})</option>
                    <option value="INBOUND_BATCH" ${state.activeAuditFilter === 'INBOUND_BATCH' ? 'selected' : ''}>Barang Masuk (Inbound)</option>
                    <option value="ORDER_CREATED" ${state.activeAuditFilter === 'ORDER_CREATED' ? 'selected' : ''}>Order Baru</option>
                    <option value="ORDER_NEAR_ED_HELD" ${state.activeAuditFilter === 'ORDER_NEAR_ED_HELD' ? 'selected' : ''}>Order Near-ED Ditahan</option>
                    <option value="NEAR_EXPIRY_OVERRIDE" ${state.activeAuditFilter === 'NEAR_EXPIRY_OVERRIDE' ? 'selected' : ''}>Override Near-ED</option>
                    <option value="ORDER_APPROVED" ${state.activeAuditFilter === 'ORDER_APPROVED' ? 'selected' : ''}>Faktur Disetujui</option>
                    <option value="ORDER_DELIVERED" ${state.activeAuditFilter === 'ORDER_DELIVERED' ? 'selected' : ''}>Terkirim / POD</option>
                    <option value="ORDER_REJECTED" ${state.activeAuditFilter === 'ORDER_REJECTED' ? 'selected' : ''}>Order Ditolak</option>
                    <option value="BATCH_RECALL_QUARANTINE" ${state.activeAuditFilter === 'BATCH_RECALL_QUARANTINE' ? 'selected' : ''}>Karantina / Recall</option>
                    <option value="RETURN_REQUESTED" ${state.activeAuditFilter === 'RETURN_REQUESTED' ? 'selected' : ''}>Pengajuan Retur</option>
                    <option value="RETURN_VERIFIED_CREDIT_NOTE" ${state.activeAuditFilter === 'RETURN_VERIFIED_CREDIT_NOTE' ? 'selected' : ''}>Verifikasi Retur &amp; CN</option>
                    <option value="CDOB_DESTRUCTION_BAP" ${state.activeAuditFilter === 'CDOB_DESTRUCTION_BAP' ? 'selected' : ''}>Pemusnahan BAP</option>
                    <option value="DEBT_COLLECTION" ${state.activeAuditFilter === 'DEBT_COLLECTION' ? 'selected' : ''}>Penagihan Piutang</option>
                    <option value="GEOFENCE_ALERT" ${state.activeAuditFilter === 'GEOFENCE_ALERT' ? 'selected' : ''}>Alert Geofence &gt;200m</option>
                  </select>
                </div>
              `}
            </div>

            ${state.activeAuditTab === 'ledger' ? `
              <!-- Tab 1: Paginated Stock Ledger with Expandable Technical Metadata -->
              <div class="overflow-x-auto rounded-xl border border-border-subtle/40">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-surface-container-low/70 text-on-surface-variant uppercase tracking-wider text-[11px]">
                      <th class="py-2.5 px-3 font-bold">Transaksi &amp; Waktu</th>
                      <th class="py-2.5 px-3 font-bold">Produk &amp; Batch</th>
                      <th class="py-2.5 px-3 font-bold text-center">Tipe</th>
                      <th class="py-2.5 px-3 font-bold text-right">Kuantitas</th>
                      <th class="py-2.5 px-3 font-bold text-right">Saldo Akhir</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-border-subtle/40 text-on-surface">
                    ${paginatedLedger.length === 0 ? `
                      <tr><td colspan="5" class="py-6 text-center text-on-surface-variant">Tidak ada mutasi yang cocok dengan filter.</td></tr>
                    ` : paginatedLedger.map(function (entry) {
                      var badgeClass = 'badge-success';
                      var typeText = '+ MASUK';
                      var qtyClass = 'text-emerald-700 font-bold';
                      if (entry.type === 'KELUAR') {
                        badgeClass = 'badge-danger';
                        typeText = '- KELUAR';
                        qtyClass = 'text-rose-600 font-bold';
                      } else if (entry.type === 'PENYESUAIAN') {
                        badgeClass = 'badge-warning';
                        typeText = 'OPNAME';
                        qtyClass = 'text-amber-700 font-bold';
                      } else if (entry.type === 'RETUR') {
                        badgeClass = 'badge-primary';
                        typeText = 'RETUR';
                        qtyClass = 'text-primary font-bold';
                      }
                      var isExp = Boolean(state.expandedLedgerIds[entry.id]);
                      return `
                        <tr class="expandable-row ${isExp ? 'is-expanded' : ''} hover:bg-surface-container-low/50 transition-colors" data-expand-ledger="${esc(entry.id)}">
                          <td class="py-2.5 px-3 whitespace-nowrap">
                            <div class="flex items-center gap-2">
                              <span class="expandable-row-chevron">
                                <span class="material-symbols-outlined text-[16px]">chevron_right</span>
                              </span>
                              <div>
                                <div class="font-mono font-bold text-on-surface">${esc(entry.id)}</div>
                                <div class="text-[10px] text-on-surface-variant">${esc(entry.timestamp)}</div>
                              </div>
                            </div>
                          </td>
                          <td class="py-2.5 px-3">
                            <div class="font-semibold text-on-surface">${esc(entry.skuName)}</div>
                            <div class="font-mono text-[10px] text-on-surface-variant">${esc(entry.batch)}</div>
                          </td>
                          <td class="py-2.5 px-3 text-center whitespace-nowrap">
                            <span class="badge ${badgeClass}">${typeText}</span>
                          </td>
                          <td class="py-2.5 px-3 text-right font-mono whitespace-nowrap ${qtyClass}">
                            ${entry.quantity > 0 ? '+' + entry.quantity : entry.quantity} unit
                          </td>
                          <td class="py-2.5 px-3 text-right font-mono font-bold text-on-surface whitespace-nowrap">
                            ${window.ArbaUtils.formatNumber(entry.finalStock)} unit
                          </td>
                        </tr>
                        ${isExp ? `
                          <tr class="expanded-row-detail">
                            <td colspan="5">
                              <div class="expanded-detail-grid">
                                <div class="expanded-detail-item">
                                  <span class="expanded-detail-label">Ref Dokumen</span>
                                  <span class="expanded-detail-value font-mono text-secondary">${esc(entry.docRef || '-')}</span>
                                </div>
                                <div class="expanded-detail-item">
                                  <span class="expanded-detail-label">Petugas / Operator</span>
                                  <span class="expanded-detail-value">${esc(entry.operator)} (${esc(entry.operatorRole || '-')})</span>
                                </div>
                                <div class="expanded-detail-item">
                                  <span class="expanded-detail-label">Checksum SHA-256</span>
                                  <span class="expanded-detail-value font-mono text-on-surface-variant">${esc(entry.hash || '-')}</span>
                                </div>
                              </div>
                            </td>
                          </tr>
                        ` : ''}
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>

              <div class="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-on-surface-variant">
                <span>Menampilkan ${paginatedLedger.length} dari ${filteredLedger.length} mutasi (Hal ${state.ledgerPage}/${totalLedgerPages})</span>
                <div class="flex items-center gap-1">
                  <button id="btn-ledger-prev" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.ledgerPage <= 1 ? 'opacity-40' : ''}">&lt; Sebelumnya</button>
                  <button id="btn-ledger-next" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.ledgerPage >= totalLedgerPages ? 'opacity-40' : ''}">Berikutnya &gt;</button>
                </div>
              </div>
            ` : `
              <!-- Tab 2: Paginated Traceability Audit Log -->
              <div class="overflow-x-auto rounded-xl border border-border-subtle/40">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-surface-container-low/70 text-on-surface-variant uppercase tracking-wider text-[11px]">
                      <th class="py-2.5 px-3 font-bold">Waktu &amp; ID</th>
                      <th class="py-2.5 px-3 font-bold">Aksi</th>
                      <th class="py-2.5 px-3 font-bold">Pelaku</th>
                      <th class="py-2.5 px-3 font-bold">Produk &amp; Batch</th>
                      <th class="py-2.5 px-3 font-bold">Outlet &amp; Rincian</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-border-subtle/40 text-on-surface">
                    ${paginatedAuditLogs.length === 0 ? `
                      <tr><td colspan="5" class="py-6 text-center text-on-surface-variant">Tidak ada jejak audit yang cocok dengan filter.</td></tr>
                    ` : paginatedAuditLogs.map(function (al) {
                      var badgeCls = 'badge-neutral';
                      if (al.action === 'INBOUND_BATCH' || al.action === 'ORDER_DELIVERED') badgeCls = 'badge-success';
                      else if (al.action === 'ORDER_CREATED' || al.action === 'ORDER_APPROVED' || al.action === 'DEBT_COLLECTION' || al.action === 'RETURN_VERIFIED_CREDIT_NOTE') badgeCls = 'badge-primary';
                      else if (al.action === 'NEAR_EXPIRY_OVERRIDE' || al.action === 'ORDER_NEAR_ED_HELD' || al.action === 'RETURN_REQUESTED') badgeCls = 'badge-warning';
                      else if (al.action === 'ORDER_REJECTED' || al.action === 'BATCH_RECALL_QUARANTINE' || al.action === 'GEOFENCE_ALERT' || al.action === 'CDOB_DESTRUCTION_BAP') badgeCls = 'badge-danger';
                      return `
                        <tr class="hover:bg-surface-container-low/40 transition-colors">
                          <td class="py-2.5 px-3 whitespace-nowrap">
                            <div class="font-mono font-bold text-on-surface text-[11px]">${esc(al.id)}</div>
                            <div class="text-[10px] text-on-surface-variant">${esc(al.timestamp || al.isoTime)}</div>
                          </td>
                          <td class="py-2.5 px-3 whitespace-nowrap">
                            <span class="badge ${badgeCls}">${esc(al.action)}</span>
                          </td>
                          <td class="py-2.5 px-3">
                            <div class="font-semibold text-on-surface">${esc(al.actor)}</div>
                            <div class="text-[10px] text-on-surface-variant">${esc(al.actorRole)}</div>
                          </td>
                          <td class="py-2.5 px-3">
                            <div class="font-semibold text-on-surface">${esc(al.productName || al.sku || '-')}</div>
                            <div class="font-mono text-[10px] text-on-surface-variant">
                              ${al.batch ? esc(al.batch) : '-'}${al.qty !== null && al.qty !== undefined ? ' · Qty ' + esc(al.qty) : ''}
                            </div>
                          </td>
                          <td class="py-2.5 px-3 max-w-[300px]">
                            ${al.outletName ? `<div class="font-semibold text-on-surface">${esc(al.outletName)}</div>` : ''}
                            <div class="text-on-surface-variant text-[11px]">${esc(al.details || '-')}</div>
                            <div class="font-mono text-[10px] text-primary mt-0.5">Ref: ${esc(al.docRef || '-')} · #${esc(al.checksum || '')}</div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>

              <div class="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-on-surface-variant">
                <span>Menampilkan ${paginatedAuditLogs.length} dari ${filteredAuditLogs.length} jejak (Hal ${state.auditPage}/${totalAuditPages})</span>
                <div class="flex items-center gap-1">
                  <button id="btn-audit-prev" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.auditPage <= 1 ? 'opacity-40' : ''}">&lt; Sebelumnya</button>
                  <button id="btn-audit-next" type="button" class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface border-0 cursor-pointer ${state.auditPage >= totalAuditPages ? 'opacity-40' : ''}">Berikutnya &gt;</button>
                </div>
              </div>
            `}
          </div>
        </section>
      </div>
    `;

    container.innerHTML = html;
    bindEvents(container);
  }

  function closeToolsDropdown() {
    if (!state.toolsMenuOpen) return;
    state.toolsMenuOpen = false;
    var menu = document.getElementById('inv-tools-menu');
    var toggle = document.getElementById('btn-inv-tools-toggle');
    if (menu) menu.classList.add('hidden');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  function bindEvents(container) {
    // Global outside-click & Escape guard for Alat & Berkas dropdown
    if (!_invDocListenerBound) {
      _invDocListenerBound = true;
      document.addEventListener('click', function (e) {
        if (!state.toolsMenuOpen) return;
        var dd = document.getElementById('inv-tools-dropdown');
        if (dd && !dd.contains(e.target)) {
          closeToolsDropdown();
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && state.toolsMenuOpen) {
          closeToolsDropdown();
        }
      });
    }

    // Overflow Dropdown Toggle
    var btnTools = container.querySelector('#btn-inv-tools-toggle');
    if (btnTools) {
      btnTools.addEventListener('click', function (e) {
        e.stopPropagation();
        state.toolsMenuOpen = !state.toolsMenuOpen;
        var menu = container.querySelector('#inv-tools-menu');
        if (menu) menu.classList.toggle('hidden', !state.toolsMenuOpen);
        btnTools.setAttribute('aria-expanded', state.toolsMenuOpen ? 'true' : 'false');
      });
    }

    // Expand / Collapse All Sections
    var btnToggleAll = container.querySelector('#btn-inv-toggle-all');
    if (btnToggleAll) {
      btnToggleAll.addEventListener('click', function () {
        var nextOpen = !(state.openSections.catalog && state.openSections.manifests && state.openSections.returns && state.openSections.history);
        state.openSections.catalog = nextOpen;
        state.openSections.manifests = nextOpen;
        state.openSections.returns = nextOpen;
        state.openSections.history = nextOpen;
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    }

    // Individual Fold Section Toggles
    container.querySelectorAll('.btn-inv-fold').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-section');
        if (!key) return;
        state.openSections[key] = !state.openSections[key];
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    });

    // Interactive KPI Cards
    var kpiAll = container.querySelector('#kpi-inv-all');
    if (kpiAll) {
      kpiAll.addEventListener('click', function () {
        state.selectedRopStatus = 'all';
        state.catalogPage = 1;
        state.openSections.catalog = true;
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    }
    var kpiRop = container.querySelector('#kpi-inv-rop');
    if (kpiRop) {
      kpiRop.addEventListener('click', function () {
        state.selectedRopStatus = state.selectedRopStatus === 'below-rop' ? 'all' : 'below-rop';
        state.catalogPage = 1;
        state.openSections.catalog = true;
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    }
    var kpiFefo = container.querySelector('#kpi-inv-fefo');
    if (kpiFefo) {
      kpiFefo.addEventListener('click', function () {
        state.selectedRopStatus = state.selectedRopStatus === 'near-ed' ? 'all' : 'near-ed';
        state.catalogPage = 1;
        state.openSections.catalog = true;
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    }
    var kpiLedger = container.querySelector('#kpi-inv-ledger');
    if (kpiLedger) {
      kpiLedger.addEventListener('click', function () {
        focusInventorySection('sec-inv-ledger');
      });
    }

    // Quick Actionable Chip in Catalog
    var btnActionableChip = container.querySelector('#btn-catalog-actionable-chip');
    if (btnActionableChip) {
      btnActionableChip.addEventListener('click', function () {
        state.selectedRopStatus = state.selectedRopStatus === 'actionable' ? 'all' : 'actionable';
        state.catalogPage = 1;
        renderInventoryLedger(container);
      });
    }

    // Inline Expandable Catalog SKU Rows
    container.querySelectorAll('[data-expand-sku]').forEach(function (row) {
      row.addEventListener('click', function () {
        var sku = row.getAttribute('data-expand-sku');
        state.expandedSkus[sku] = !state.expandedSkus[sku];
        renderInventoryLedger(container);
      });
    });

    // Quick jump from expanded SKU row to Ledger filtered by that SKU
    container.querySelectorAll('.btn-sku-view-ledger').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var sku = btn.getAttribute('data-sku') || '';
        state.ledgerSearchQuery = sku;
        state.activeLedgerFilter = 'ALL';
        state.ledgerPage = 1;
        focusInventorySection('sec-inv-ledger');
      });
    });

    // Foldable SKU List inside Sales Manifest Cards
    container.querySelectorAll('.btn-toggle-manifest-skus').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mId = btn.getAttribute('data-manifest-id');
        var currentlyExpanded = btn.getAttribute('aria-expanded') === 'true';
        state.expandedManifestIds[mId] = !currentlyExpanded;
        renderInventoryLedger(container);
      });
    });

    // History & Audit Tab Switcher
    container.querySelectorAll('.btn-inv-audit-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeAuditTab = btn.getAttribute('data-tab') || 'ledger';
        savePersistedUi(state);
        renderInventoryLedger(container);
      });
    });

    // Inline Expandable Ledger Rows
    container.querySelectorAll('[data-expand-ledger]').forEach(function (row) {
      row.addEventListener('click', function () {
        var lId = row.getAttribute('data-expand-ledger');
        state.expandedLedgerIds[lId] = !state.expandedLedgerIds[lId];
        renderInventoryLedger(container);
      });
    });

    // Inbound Batch Button
    var btnInbound = container.querySelector('#btn-inbound-batch');
    if (btnInbound) {
      btnInbound.addEventListener('click', function () {
        openInboundModal();
      });
    }

    // Adjust Opname Button
    var btnAdjust = container.querySelector('#btn-adjust-opname');
    if (btnAdjust) {
      btnAdjust.addEventListener('click', function () {
        openAdjustModal();
      });
    }

    // Supplier PO List Button
    var btnPoList = container.querySelector('#btn-supplier-po-list');
    if (btnPoList) {
      btnPoList.addEventListener('click', function () {
        openPoListModal();
      });
    }

    // Dropdown Item Actions (close menu first)
    var btnImportCsv = container.querySelector('#btn-import-ledger-csv');
    if (btnImportCsv) {
      btnImportCsv.addEventListener('click', function () {
        closeToolsDropdown();
        openImportProductsModal();
      });
    }

    var btnCsv = container.querySelector('#btn-export-ledger-csv');
    if (btnCsv) {
      btnCsv.addEventListener('click', function () {
        closeToolsDropdown();
        var ledger = window.ArbaStore.getState().ledger;
        window.ArbaUtils.exportStockLedgerToCsv(ledger);
        window.ArbaApp.showToast('Berhasil mengunduh mutasi Stock Ledger (.CSV)', 'table_chart');
      });
    }

    var btnPrint = container.querySelector('#btn-print-opname');
    if (btnPrint) {
      btnPrint.addEventListener('click', function () {
        closeToolsDropdown();
        openPrintModal();
      });
    }

    var btnQrBatch = container.querySelector('#btn-qr-batch-modal');
    if (btnQrBatch && window.ArbaAdvanced) {
      btnQrBatch.addEventListener('click', function () {
        closeToolsDropdown();
        window.ArbaAdvanced.openQrBatchModal({ initialTab: 'labels' });
      });
    }

    var btnChainAudit = container.querySelector('#btn-chain-audit-modal');
    if (btnChainAudit && window.ArbaAdvanced) {
      btnChainAudit.addEventListener('click', function () {
        closeToolsDropdown();
        window.ArbaAdvanced.openLedgerChainAuditModal();
      });
    }

    var btnBatchRecall = container.querySelector('#btn-batch-recall-modal');
    if (btnBatchRecall && window.ArbaAdvanced && typeof window.ArbaAdvanced.openBatchRecallModal === 'function') {
      btnBatchRecall.addEventListener('click', function () {
        closeToolsDropdown();
        window.ArbaAdvanced.openBatchRecallModal();
      });
    }

    // Catalog Search & Filters
    var catSearch = container.querySelector('#catalog-search');
    if (catSearch) {
      catSearch.addEventListener('input', function (e) {
        state.searchQuery = e.target.value;
        state.catalogPage = 1;
        renderInventoryLedger(container);
        var inputNow = container.querySelector('#catalog-search');
        if (inputNow) {
          inputNow.focus();
          inputNow.setSelectionRange(inputNow.value.length, inputNow.value.length);
        }
      });
    }

    var catSelect = container.querySelector('#catalog-category-select');
    if (catSelect) {
      catSelect.addEventListener('change', function (e) {
        state.selectedCategory = e.target.value;
        state.catalogPage = 1;
        renderInventoryLedger(container);
      });
    }

    var ropSelect = container.querySelector('#catalog-rop-select');
    if (ropSelect) {
      ropSelect.addEventListener('change', function (e) {
        state.selectedRopStatus = e.target.value;
        state.catalogPage = 1;
        renderInventoryLedger(container);
      });
    }

    // Ledger Search & Filter
    var ledgerSearch = container.querySelector('#ledger-search-input');
    if (ledgerSearch) {
      ledgerSearch.addEventListener('input', function (e) {
        state.ledgerSearchQuery = e.target.value;
        state.ledgerPage = 1;
        renderInventoryLedger(container);
        var inputNow = container.querySelector('#ledger-search-input');
        if (inputNow) {
          inputNow.focus();
          inputNow.setSelectionRange(inputNow.value.length, inputNow.value.length);
        }
      });
    }

    container.querySelectorAll('.btn-ledger-filter').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeLedgerFilter = btn.getAttribute('data-filter');
        state.ledgerPage = 1;
        renderInventoryLedger(container);
      });
    });

    // Ledger Pagination
    var lPrev = container.querySelector('#btn-ledger-prev');
    var lNext = container.querySelector('#btn-ledger-next');
    if (lPrev) {
      lPrev.addEventListener('click', function () {
        if (state.ledgerPage > 1) {
          state.ledgerPage--;
          renderInventoryLedger(container);
        }
      });
    }
    if (lNext) {
      lNext.addEventListener('click', function () {
        state.ledgerPage++;
        renderInventoryLedger(container);
      });
    }

    // Audit Log Search, Filter & Pagination
    var auditSearch = container.querySelector('#audit-log-search');
    if (auditSearch) {
      auditSearch.addEventListener('input', function (e) {
        state.auditSearchQuery = e.target.value;
        state.auditPage = 1;
        renderInventoryLedger(container);
        var inputNow = container.querySelector('#audit-log-search');
        if (inputNow) {
          inputNow.focus();
          inputNow.setSelectionRange(inputNow.value.length, inputNow.value.length);
        }
      });
    }
    var auditFilterSel = container.querySelector('#audit-log-action-filter');
    if (auditFilterSel) {
      auditFilterSel.addEventListener('change', function (e) {
        state.activeAuditFilter = e.target.value;
        state.auditPage = 1;
        renderInventoryLedger(container);
      });
    }
    var aPrev = container.querySelector('#btn-audit-prev');
    var aNext = container.querySelector('#btn-audit-next');
    if (aPrev) {
      aPrev.addEventListener('click', function () {
        if (state.auditPage > 1) {
          state.auditPage--;
          renderInventoryLedger(container);
        }
      });
    }
    if (aNext) {
      aNext.addEventListener('click', function () {
        state.auditPage++;
        renderInventoryLedger(container);
      });
    }

    // Trigger Restock / PO buttons (stopPropagation so row doesn't toggle expand)
    container.querySelectorAll('.btn-trigger-po').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var sku = btn.getAttribute('data-sku');
        var products = window.ArbaStore.getState().products;
        var prod = products.find(function (p) { return p.sku === sku; });
        if (prod) openCreatePoModal(prod);
      });
    });

    // Sales Warehouse Loading Button
    var btnNewLoad = container.querySelector('#btn-new-sales-load');
    if (btnNewLoad) {
      btnNewLoad.addEventListener('click', function () {
        openSalesLoadingModal();
      });
    }

    // Reconcile Sales Return
    container.querySelectorAll('.btn-reconcile-load').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var loadId = btn.getAttribute('data-load-id');
        openReconcileLoadingModal(loadId);
      });
    });

    // Returns QC & BAP Actions
    container.querySelectorAll('.btn-verify-ret-quarantine').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var retId = btn.getAttribute('data-ret-id');
        window.ArbaStore.verifyProductReturn(retId, 'QUARANTINE_CREDIT_NOTE');
      });
    });
    container.querySelectorAll('.btn-verify-ret-good').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var retId = btn.getAttribute('data-ret-id');
        window.ArbaStore.verifyProductReturn(retId, 'RESTOCK_GOOD');
      });
    });
    container.querySelectorAll('.btn-open-bap-modal').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var retId = btn.getAttribute('data-ret-id');
        var ret = (window.ArbaStore.getState().returns || []).find(function (r) { return r.id === retId; });
        if (ret) openBapDestructionModal(ret);
      });
    });

    // Catalog Pagination
    var catPrev = container.querySelector('#btn-catalog-prev');
    var catNext = container.querySelector('#btn-catalog-next');
    if (catPrev) {
      catPrev.addEventListener('click', function () {
        if (state.catalogPage > 1) {
          state.catalogPage--;
          renderInventoryLedger(container);
        }
      });
    }
    if (catNext) {
      catNext.addEventListener('click', function () {
        state.catalogPage++;
        renderInventoryLedger(container);
      });
    }
    container.querySelectorAll('.btn-catalog-page').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.catalogPage = Number(btn.getAttribute('data-page')) || 1;
        renderInventoryLedger(container);
      });
    });
  }

  // Deep-link auto-unfold API (used by KPI cards, cross-view links, and ArbaCopilot)
  function focusInventorySection(sectionId, filterOverride) {
    if (sectionId === 'sec-inv-returns') {
      state.openSections.returns = true;
    } else if (sectionId === 'sec-inv-ledger') {
      state.openSections.history = true;
      state.activeAuditTab = 'ledger';
    } else if (sectionId === 'sec-inv-audit') {
      state.openSections.history = true;
      state.activeAuditTab = 'audit';
    } else if (sectionId === 'sec-inv-manifests') {
      state.openSections.manifests = true;
    } else if (sectionId === 'sec-inv-catalog') {
      state.openSections.catalog = true;
      if (filterOverride) {
        state.selectedRopStatus = filterOverride;
        state.catalogPage = 1;
      }
    }
    savePersistedUi(state);
    if (lastContainer && document.body.contains(lastContainer)) {
      renderInventoryLedger(lastContainer);
      setTimeout(function () {
        var targetId = sectionId === 'sec-inv-audit' ? 'sec-inv-ledger' : sectionId;
        var el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
    }
  }

  // Modal Rekonsiliasi Hitung Fisik Barang Bawaan Sales Sore Hari (Anti-Fraud)
  function openReconcileLoadingModal(loadId) {
    var appState = window.ArbaStore.getState();
    var loadRec = (appState.salesLoadings || []).find(function (l) { return l.id === loadId; });
    if (!loadRec) return;

    var modalHtml = `
      <div class="modal-dialog max-w-xl">
        <div class="modal-header">
          <div class="flex items-center gap-2.5">
            <span class="material-symbols-outlined text-primary text-[22px]">fact_check</span>
            <div>
              <div class="flex items-center gap-1">
                <h3 class="font-bold text-sm text-on-surface">Formulir Rekonsiliasi Pengembalian Manifest Sales</h3>
                ${window.ArbaApp.infoBtn('Masukkan kuantitas fisik produk yang dikembalikan ke gudang. Jika berbeda dari saldo seharusnya (Kuota Awal dikurangi Penyerahan Outlet), sistem otomatis mencatat status Selisih Audit.', 'Informasi rekonsiliasi manifest')}
              </div>
              <p class="text-[11px] text-on-surface-variant">${window.ArbaUtils.escapeHtml(loadRec.salesRep)} (${window.ArbaUtils.escapeHtml(loadRec.division)}) • ${window.ArbaUtils.escapeHtml(loadRec.id)}</p>
            </div>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-reconcile-loading">
          <div class="modal-body text-xs space-y-3">

            <div class="overflow-x-auto rounded-lg border border-border-subtle/50">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-surface-container-low text-on-surface-variant text-[10px] uppercase">
                    <th class="p-2">Produk Herbal</th>
                    <th class="p-2 text-center">Kuota Awal</th>
                    <th class="p-2 text-center">Diserahkan ke Outlet</th>
                    <th class="p-2 text-center">Saldo Seharusnya</th>
                    <th class="p-2 text-center">Fisik Kembali (Unit)</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/40">
                  ${loadRec.items.map(function (it) {
                    var expected = Math.max(0, it.loadedQty - it.droppedQty);
                    return `
                      <tr>
                        <td class="p-2 font-semibold text-on-surface">
                          <div>${window.ArbaUtils.escapeHtml(it.name)}</div>
                          <div class="text-[10px] font-mono text-on-surface-variant">${window.ArbaUtils.escapeHtml(it.sku)} • ${window.ArbaUtils.escapeHtml(it.batch)}</div>
                        </td>
                        <td class="p-2 text-center font-mono font-bold">${it.loadedQty}</td>
                        <td class="p-2 text-center font-mono font-bold text-primary">${it.droppedQty}</td>
                        <td class="p-2 text-center font-mono font-bold text-emerald-700">${expected}</td>
                        <td class="p-2 text-center">
                          <input
                            type="number"
                            class="reconcile-return-input w-20 p-1.5 rounded border border-border-subtle text-center font-mono font-bold text-on-surface bg-surface"
                            data-sku="${it.sku}"
                            data-expected="${expected}"
                            min="0"
                            max="${it.loadedQty}"
                            value="${it.returnedQty !== undefined ? it.returnedQty : expected}"
                          />
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="modal-footer flex items-center justify-between">
            <button
              type="button"
              id="btn-reconcile-auto-klop"
              class="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer border-0"
            >
              Verifikasi Seluruh Kuantitas Sesuai (100%)
            </button>
            <div class="flex items-center gap-2">
              <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan Hasil Rekonsiliasi</button>
            </div>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    var btnAutoKlop = document.getElementById('btn-reconcile-auto-klop');
    if (btnAutoKlop) {
      btnAutoKlop.onclick = function () {
        window.ArbaStore.reconcileSalesLoading(loadId);
        window.ArbaApp.closeModal();
      };
    }

    var form = document.getElementById('form-reconcile-loading');
    if (form) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var map = {};
        document.querySelectorAll('.reconcile-return-input').forEach(function (inp) {
          var sku = inp.getAttribute('data-sku');
          map[sku] = Number(inp.value) || 0;
        });
        window.ArbaStore.reconcileSalesLoading(loadId, map);
        window.ArbaApp.closeModal();
      };
    }
  }

  // Modal Kontrol Pengambilan Barang Bawaan Sales dari Gudang (Anti-Fraud)
  function openSalesLoadingModal() {
    var appState = window.ArbaStore.getState();
    var salesTeam = appState.salesTeam || [];
    var products = appState.products || [];

    var modalHtml = `
      <div class="modal-dialog max-w-lg">
        <div class="modal-header">
          <div class="flex items-center gap-2.5">
            <span class="material-symbols-outlined text-primary text-[20px]">local_shipping</span>
            <h3 class="font-bold text-sm text-on-surface">Pencatatan Pengeluaran Manifest Sales dari Gudang</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs space-y-3">
          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Pilih Sales Keliling</label>
            <select id="load-sales-select" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface">
              ${salesTeam.map(function (s) {
                return `<option value="${s.name}">${s.name} (${s.division} · ${s.area})</option>`;
              }).join('')}
            </select>
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Pilih Produk yang Dibawa dari Gudang</label>
            <select id="load-sku-select" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface">
              ${products.map(function (p) {
                return `<option value="${p.sku}">${p.name} (Stok Gudang: ${p.stock} unit)</option>`;
              }).join('')}
            </select>
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Jumlah Unit yang Dibawa Keliling</label>
            <input type="number" id="load-qty-input" value="15" min="1" max="500" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface font-mono font-bold" />
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" class="px-3.5 py-2 rounded-lg bg-surface-container text-on-surface font-semibold cursor-pointer border-0" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="button" id="btn-save-sales-load" class="px-4 py-2 rounded-lg bg-primary text-white font-semibold cursor-pointer border-0">Simpan Bawaan Sales</button>
          </div>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);
    setTimeout(function () {
      var btnSave = document.getElementById('btn-save-sales-load');
      if (btnSave) {
        btnSave.onclick = function () {
          var repEl = document.getElementById('load-sales-select');
          var skuEl = document.getElementById('load-sku-select');
          var qtyEl = document.getElementById('load-qty-input');
          window.ArbaStore.recordSalesWarehouseLoad({
            salesRep: repEl ? repEl.value : 'Budi Santoso',
            sku: skuEl ? skuEl.value : 'SKU-ARB-MDR500',
            loadedQty: qtyEl ? Number(qtyEl.value) : 15
          });
          window.ArbaApp.closeModal();
        };
      }
    }, 30);
  }

  // Modal 0: Migrasi / Impor Master Produk & Saldo Stok Awal (CSV)
  function openImportProductsModal() {
    var sampleCsv = [
      'sku,nama_produk,kategori,stok,safety_stock,rop,harga_satuan,batch_aktif,tanggal_ed',
      'SKU-ARB-KLM250,Madu Klanceng Asli Lawu 250g,Madu Herbal,260,60,110,92000,BATCH-2026-051,22 Nov 2027',
      'SKU-ARB-SRB100,Serbuk Jahe Merah Instan 100g,Serbuk,380,80,145,35000,BATCH-2026-060,10 Des 2027'
    ].join('\n');

    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <span class="material-symbols-outlined text-[20px]">upload_file</span>
            </div>
            <div class="flex items-center gap-1">
              <h3 class="font-bold text-sm text-on-surface">Migrasi Master SKU &amp; Saldo Stok Awal (.CSV)</h3>
              ${window.ArbaApp.infoBtn('Setiap SKU yang diimpor otomatis tercatat ke Buku Besar Stok (SALDO-AWAL / MIGRASI-CSV).', 'Informasi impor SKU')}
            </div>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low p-3 rounded-lg border border-border-subtle/50">
            <div class="text-on-surface-variant">
              Format Kolom: <code class="font-mono text-primary font-semibold">sku, nama_produk, kategori, stok, safety_stock, rop, harga_satuan, batch_aktif, tanggal_ed</code>
            </div>
            <button type="button" id="btn-download-prod-template" class="px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-semibold cursor-pointer border border-border-subtle/50 flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px]">download</span>
              <span>Unduh Template CSV</span>
            </button>
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Pilih Berkas CSV dari Komputer (.csv):</label>
            <input type="file" id="input-prod-csv-file" accept=".csv,text/csv" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-xs" />
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Atau Tempel / Edit Baris CSV Secara Langsung:</label>
            <textarea id="textarea-prod-csv" rows="5" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface font-mono text-[11px] text-on-surface">${sampleCsv}</textarea>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" class="px-3.5 py-2 rounded-lg bg-surface-container text-on-surface font-semibold cursor-pointer border-0" onclick="window.ArbaApp.closeModal()">
              Batal
            </button>
            <button type="button" id="btn-exec-prod-import" class="px-4 py-2 rounded-lg bg-primary text-white font-semibold cursor-pointer border-0 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">cloud_upload</span>
              <span>Proses Migrasi Stok</span>
            </button>
          </div>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var btnDl = document.getElementById('btn-download-prod-template');
      var fileInput = document.getElementById('input-prod-csv-file');
      var txtArea = document.getElementById('textarea-prod-csv');
      var btnExec = document.getElementById('btn-exec-prod-import');

      if (btnDl) {
        btnDl.onclick = function () {
          window.ArbaUtils.downloadCsv('Template_Migrasi_Stok_Produk_ArbaConnect.csv', sampleCsv);
        };
      }
      if (fileInput && txtArea) {
        fileInput.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = function (ev) {
            txtArea.value = String(ev.target.result || '');
          };
          reader.readAsText(f);
        };
      }
      if (btnExec && txtArea) {
        btnExec.onclick = function () {
          var rows = window.ArbaUtils.parseCsv(txtArea.value);
          if (!rows.length) {
            window.ArbaApp.showToast('Format CSV kosong atau tidak valid', 'warning');
            return;
          }
          window.ArbaStore.importProducts(rows);
          window.ArbaApp.closeModal();
        };
      }
    }, 30);
  }

  // Modal 1: Penerimaan Batch Masuk
  function openInboundModal() {
    var products = window.ArbaStore.getState().products;
    var nextBatch = 'BATCH-2026-0' + Math.floor(50 + Math.random() * 40);

    var modalHtml = `
      <div class="modal-dialog max-w-lg">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">input</span>
            <h3 class="modal-title">Penerimaan Barang (Batch Masuk)</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form id="form-inbound-batch">
          <div class="modal-body text-xs">
            <p class="text-on-surface-variant">
              Masukkan data batch manufaktur produk herbal baru CV Arba'in untuk dimasukkan langsung ke Stock Ledger.
            </p>

            <div class="flex flex-col gap-1">
              <label class="font-semibold text-on-surface">Pilih Produk SKU Herbal</label>
              <select id="inbound-sku" class="p-2.5 rounded-lg bg-surface-container-low border border-border-subtle/50 text-on-surface cursor-pointer">
                ${products.map(function (p) {
                  return `<option value="${p.sku}">${p.name} (${p.sku})</option>`;
                }).join('')}
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Nomor Batch Baru</label>
                <input id="inbound-batch" value="${nextBatch}" required type="text" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 font-mono text-on-surface" />
              </div>
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Kuantitas Masuk (Unit)</label>
                <input id="inbound-qty" value="250" min="1" required type="number" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 font-mono font-bold text-on-surface" />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Tanggal Kedaluwarsa (ED)</label>
                <input id="inbound-exp" value="2028-02-28" required type="date" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 text-on-surface cursor-pointer" />
              </div>
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Referensi Dokumen PO</label>
                <input id="inbound-ref" value="PO-2026-092" required type="text" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 font-mono text-on-surface" />
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
              Batal
            </button>
            <button type="submit" class="btn btn-primary">
              Simpan Mutasi Masuk
            </button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var form = document.getElementById('form-inbound-batch');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          var sku = document.getElementById('inbound-sku').value;
          var batch = document.getElementById('inbound-batch').value;
          var qty = Number(document.getElementById('inbound-qty').value);
          var exp = document.getElementById('inbound-exp').value;
          var ref = document.getElementById('inbound-ref').value;

          window.ArbaStore.addInboundBatch({
            sku: sku,
            batch: batch,
            qty: qty,
            expiryDate: exp,
            docRef: ref
          });

          window.ArbaApp.closeModal();
        };
      }
    }, 50);
  }

  // Modal 2: Penyesuaian Selisih Opname Fisik
  function openAdjustModal() {
    var products = window.ArbaStore.getState().products;

    var modalHtml = `
      <div class="modal-dialog max-w-lg">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-secondary text-[24px]">tune</span>
            <h3 class="modal-title">Penyesuaian Stok (Stock Opname Reconciliation)</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form id="form-adjust-opname">
          <div class="modal-body text-xs">
            <p class="text-on-surface-variant">
              Gunakan formulir ini untuk rekonsiliasi selisih hitung fisik saat audit opname berkala gudang. Setiap perubahan akan dicatat permanen dalam Stock Ledger.
            </p>

            <div class="flex flex-col gap-1">
              <label class="font-semibold text-on-surface">Pilih Produk SKU</label>
              <select id="adj-sku" class="p-2.5 rounded-lg bg-surface-container-low border border-border-subtle/50 text-on-surface cursor-pointer">
                ${products.map(function (p) {
                  return `<option value="${p.sku}">${p.name} (${p.sku}) — Stok saat ini: ${p.stock}</option>`;
                }).join('')}
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Batch Terkait</label>
                <input id="adj-batch" value="${products[0].activeBatch}" required type="text" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 font-mono text-on-surface" />
              </div>
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Selisih (+ / - Unit)</label>
                <input id="adj-delta" value="5" required type="number" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 font-mono font-bold text-on-surface" />
              </div>
            </div>

            <div class="flex flex-col gap-1">
              <label class="font-semibold text-on-surface">Alasan Penyesuaian Audit</label>
              <select id="adj-reason" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 text-on-surface cursor-pointer">
                <option value="Selisih fisik opname berkala gudang">Selisih fisik opname berkala gudang</option>
                <option value="Kerusakan kemasan / segel saat handling transit">Kerusakan kemasan / segel saat handling transit</option>
                <option value="Pengambilan sampel uji laboratorium QC">Pengambilan sampel uji laboratorium QC</option>
                <option value="Koreksi salah input nomor batch sebelumnya">Koreksi salah input nomor batch sebelumnya</option>
              </select>
            </div>

            <div class="flex flex-col gap-1">
              <label class="font-semibold text-on-surface">Nama Auditor / Penanggung Jawab</label>
              <input id="adj-auditor" value="Dewi Lestari (Chief Auditor)" required type="text" class="p-2 rounded-lg bg-surface-container-low border border-border-subtle/50 text-on-surface" />
            </div>
          </div>

          <div class="modal-footer">
            <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
              Batal
            </button>
            <button type="submit" class="btn btn-secondary">
              Simpan Penyesuaian ke Ledger
            </button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var selectSku = document.getElementById('adj-sku');
      if (selectSku) {
        selectSku.onchange = function (e) {
          var p = products.find(function (pr) { return pr.sku === e.target.value; });
          if (p) {
            document.getElementById('adj-batch').value = p.activeBatch;
          }
        };
      }

      var form = document.getElementById('form-adjust-opname');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          window.ArbaStore.adjustStock({
            sku: document.getElementById('adj-sku').value,
            batch: document.getElementById('adj-batch').value,
            quantityDelta: Number(document.getElementById('adj-delta').value),
            reason: document.getElementById('adj-reason').value,
            auditorName: document.getElementById('adj-auditor').value
          });
          window.ArbaApp.closeModal();
        };
      }
    }, 50);
  }

  // Modal 3: Monitoring PO Supplier Aktif
  function openPoListModal() {
    var supplierPOs = window.ArbaStore.getState().supplierPOs;

    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">local_mall</span>
            <h3 class="modal-title">Daftar Purchase Order (PO) Supplier Vendor CV Arba'in</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs">
          <div class="divide-y divide-border-subtle/30 border border-border-subtle/40 rounded-xl overflow-hidden">
            ${supplierPOs.map(function (po) {
              return `
                <div class="p-3 bg-surface-container-low/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="font-bold font-mono text-primary">${window.ArbaUtils.escapeHtml(po.id)}</span>
                      <span class="px-2 py-0.5 rounded-full ${po.status === 'DITERIMA' ? 'bg-status-success-bg text-status-success-text' : 'bg-status-warning-bg text-status-warning-text'} font-semibold">
                        ${window.ArbaUtils.escapeHtml(po.status)}
                      </span>
                    </div>
                    <div class="font-semibold text-on-surface mt-0.5">${window.ArbaUtils.escapeHtml(po.productName)}</div>
                    <div class="text-on-surface-variant">Vendor: ${window.ArbaUtils.escapeHtml(po.vendorName)} • Lead time: ${po.leadTimeDays} hari (Est: ${window.ArbaUtils.escapeHtml(po.expectedDate)})</div>
                  </div>
                  <div class="text-right">
                    <div class="font-bold text-sm text-on-surface">${po.quantity} Unit</div>
                    <div class="text-on-surface-variant font-mono">${window.ArbaUtils.formatRupiah(po.totalCost)}</div>
                    ${po.status === 'DITERIMA' ? `
                      <span class="inline-flex items-center gap-1 mt-1 px-2.5 py-1 rounded bg-status-success-bg text-status-success-text font-bold text-[11px]">
                        <span class="material-symbols-outlined text-[14px]">verified</span> Telah Masuk Gudang
                      </span>
                    ` : `
                      <button
                        class="btn-receive-po mt-1 px-2.5 py-1 rounded bg-primary text-white font-semibold text-[11px] cursor-pointer shadow-xs active:scale-95 border-0"
                        data-po-id="${po.id}"
                        data-po-sku="${po.sku}"
                        data-po-qty="${po.quantity}"
                        type="button"
                      >
                        Terima Barang Sekarang
                      </button>
                    `}
                  </div>
                </div>
              `;
            }).join('')}
            ${supplierPOs.length === 0 ? `
              <div class="p-8 text-center text-on-surface-variant">
                Tidak ada PO supplier aktif saat ini.
              </div>
            ` : ''}
          </div>
        </div>

        <div class="modal-footer">
          <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
            Tutup
          </button>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var btns = document.querySelectorAll('.btn-receive-po');
      btns.forEach(function (btn) {
        btn.onclick = function () {
          var poId = btn.getAttribute('data-po-id');
          var sku = btn.getAttribute('data-po-sku');
          var qty = Number(btn.getAttribute('data-po-qty'));

          window.ArbaStore.addInboundBatch({
            sku: sku,
            batch: 'BATCH-' + new Date().getFullYear() + '-' + Math.floor(100 + Math.random() * 900),
            qty: qty,
            expiryDate: '2028-06-30',
            docRef: poId
          });

          window.ArbaApp.showToast(`PO ${poId} telah diterima di loading dock & stok bertambah!`, 'inventory');
          window.ArbaApp.closeModal();
        };
      });
    }, 50);
  }

  // Modal 4: Terbitkan PO Restock ke Vendor
  function openCreatePoModal(product) {
    var defaultQty = Math.max(100, (product.rop - product.stock) + product.safetyStock);
    var unitPurchaseCost = Math.round(product.unitPrice * 0.65);

    var modalHtml = `
      <div class="modal-dialog max-w-lg">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">shopping_cart_checkout</span>
            <h3 class="modal-title">Terbitkan PO Supplier (Vendor Restock)</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form id="form-create-po">
          <div class="modal-body text-xs">
            <div class="p-3 bg-surface-container-low rounded-lg text-xs space-y-1 border border-border-subtle/30">
              <div class="font-bold text-sm text-on-surface">${window.ArbaUtils.escapeHtml(product.name)}</div>
              <div class="text-on-surface-variant font-mono">${window.ArbaUtils.escapeHtml(product.sku)} • Saldo Fisik: ${product.stock} unit (ROP: ${product.rop})</div>
              <div class="text-rose-600 font-semibold">Defisit Buffer: ${Math.max(0, product.rop - product.stock)} unit</div>
            </div>

            <div class="flex flex-col gap-1">
              <label class="font-semibold text-on-surface">Pilih Vendor Mitra Pabrik / Peternak</label>
              <select id="po-vendor" class="w-full bg-surface-container-low p-2.5 rounded-lg border border-border-subtle/40 font-medium cursor-pointer text-on-surface">
                <option value="CV Sumber Herbal Barokah Solo">CV Sumber Herbal Barokah Solo (Pabrik Ekstrak)</option>
                <option value="Kelompok Tani Lebah Rimba Boyolali">Kelompok Tani Lebah Rimba Boyolali (Madu Murni)</option>
                <option value="PT Kapsulindo Ekstrak Alami Karanganyar">PT Kapsulindo Ekstrak Alami Karanganyar</option>
                <option value="Importir Minyak Zaitun Al-Barokah Jakarta">Importir Minyak Zaitun Al-Barokah Jakarta</option>
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Kuantitas Pesan (Unit)</label>
                <input id="po-qty" value="${defaultQty}" min="10" required type="number" class="w-full bg-surface-container-low p-2 rounded-lg font-mono font-bold border border-border-subtle/40 text-on-surface" />
              </div>
              <div class="flex flex-col gap-1">
                <label class="font-semibold text-on-surface">Lead Time Produksi &amp; Kirim</label>
                <select id="po-leadtime" class="w-full bg-surface-container-low p-2 rounded-lg cursor-pointer border border-border-subtle/40 text-on-surface">
                  <option value="3">3 Hari (Express)</option>
                  <option value="7" selected>7 Hari (Standar L=7)</option>
                  <option value="14">14 Hari (Batch Besar)</option>
                </select>
              </div>
            </div>

            <div class="p-2.5 bg-surface-container-low rounded-lg flex items-center justify-between font-semibold border border-border-subtle/30">
              <span class="text-on-surface-variant">Estimasi Nilai PO Supplier:</span>
              <span id="po-total-est" class="text-primary font-bold text-sm">
                ${window.ArbaUtils.formatRupiah(defaultQty * unitPurchaseCost)}
              </span>
            </div>
          </div>

          <div class="modal-footer">
            <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
              Batal
            </button>
            <button type="submit" class="btn btn-primary">
              Kirim PO ke Vendor
            </button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var qtyInput = document.getElementById('po-qty');
      var estSpan = document.getElementById('po-total-est');
      if (qtyInput && estSpan) {
        qtyInput.oninput = function () {
          var q = Number(qtyInput.value) || 0;
          estSpan.textContent = window.ArbaUtils.formatRupiah(q * unitPurchaseCost);
        };
      }

      var form = document.getElementById('form-create-po');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          window.ArbaStore.createSupplierPO({
            sku: product.sku,
            productName: product.name,
            vendorName: document.getElementById('po-vendor').value,
            quantity: Number(document.getElementById('po-qty').value),
            unitPrice: unitPurchaseCost,
            leadTimeDays: Number(document.getElementById('po-leadtime').value)
          });
          window.ArbaApp.closeModal();
        };
      }
    }, 50);
  }

  // Modal 5: Printable Opname Sheet
  function openPrintModal() {
    var appState = window.ArbaStore.getState();
    var products = appState.products;
    var totalUnits = products.reduce(function (acc, p) { return acc + p.stock; }, 0);

    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">print</span>
            <h3 class="modal-title">Pratinjau Berkas Cetak Laporan Opname Stok CV Arba'in</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div class="modal-body">
          <div class="p-4 bg-surface-container-low/50 rounded-xl space-y-3 border border-border-subtle/40 text-on-surface">
            <div class="flex justify-between items-center border-b pb-2">
              <div>
                <h4 class="font-bold text-lg text-primary">CV ARBA'IN SURAKARTA</h4>
                <p class="text-xs text-on-surface-variant">Gudang Utama Kartasura • Sertifikasi CDOB &amp; ISO 9001:2015</p>
              </div>
              <div class="text-right text-xs">
                <p class="font-semibold">Kode Audit: OPN-2026-Q1-B</p>
                <p class="text-on-surface-variant">Tanggal: 28 Maret 2026</p>
              </div>
            </div>

            <div class="text-xs space-y-1">
              <p><strong>Total SKU Aktif:</strong> ${products.length} SKU</p>
              <p><strong>Total Saldo Fisik:</strong> ${window.ArbaUtils.formatNumber(totalUnits)} unit</p>
              <p><strong>Tingkat Kepatuhan FEFO:</strong> 99.4% Kepatuhan Strict</p>
            </div>

            <div class="overflow-x-auto rounded-lg border border-slate-300">
              <table class="w-full text-xs text-left border-collapse">
                <thead>
                  <tr class="bg-slate-200 text-slate-800 whitespace-nowrap">
                    <th class="border border-slate-300 p-1.5">SKU</th>
                    <th class="border border-slate-300 p-1.5">Nama Produk</th>
                    <th class="border border-slate-300 p-1.5 text-right">Saldo</th>
                    <th class="border border-slate-300 p-1.5 text-right">ROP</th>
                    <th class="border border-slate-300 p-1.5">Batch</th>
                    <th class="border border-slate-300 p-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${products.map(function (p) {
                    return `
                      <tr class="border-b border-slate-200">
                        <td class="border border-slate-300 p-1.5 font-mono whitespace-nowrap">${window.ArbaUtils.escapeHtml(p.sku)}</td>
                        <td class="border border-slate-300 p-1.5">${window.ArbaUtils.escapeHtml(p.name)}</td>
                        <td class="border border-slate-300 p-1.5 text-right font-bold whitespace-nowrap">${p.stock}</td>
                        <td class="border border-slate-300 p-1.5 text-right whitespace-nowrap">${p.rop}</td>
                        <td class="border border-slate-300 p-1.5 font-mono whitespace-nowrap">${window.ArbaUtils.escapeHtml(p.activeBatch)}</td>
                        <td class="border border-slate-300 p-1.5 whitespace-nowrap">${p.status === 'optimal' ? 'Aman' : 'Perlu PO'}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>

            <div class="pt-3 text-[11px] text-on-surface-variant flex justify-between">
              <div>Petugas Pemeriksa: <b>Dewi Lestari (Chief Auditor)</b></div>
              <div>Disetujui Oleh: <b>Direktur Operasional CV Arba'in</b></div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
            Tutup
          </button>
          <button onclick="window.print(); window.ArbaApp.closeModal();" class="btn btn-primary" type="button">
            <span class="material-symbols-outlined text-[18px]">print</span>
            <span>Cetak Lembar Dokumen</span>
          </button>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);
  }

  // Modal Berita Acara Pemusnahan (BAP) Obat/Herbal CDOB BPOM (Ide 4)
  function openBapDestructionModal(ret) {
    var bapNumber = ret.bapNo || `BAP-CDOB-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`;
    var isDone = ret.status === 'DESTROYED_BAP';

    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-rose-600 text-[24px]">local_fire_department</span>
            <h3 class="modal-title">Berita Acara Pemusnahan (BAP) Produk CDOB BPOM</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs space-y-3">
          <div class="p-4 bg-white rounded-xl border border-slate-300 text-slate-900 space-y-3">
            <div class="text-center border-b border-slate-300 pb-2">
              <div class="font-bold text-sm uppercase">CV ARBA'IN SOLO RAYA — GUDANG SENTRAL KARTASURA</div>
              <div class="text-[11px] font-bold text-rose-700 mt-0.5">BERITA ACARA PEMUSNAHAN BARANG KARANTINA (STANDAR CDOB BAB VIII)</div>
              <div class="font-mono text-[11px] text-slate-600 mt-0.5">No. Dokumen: <b>${window.ArbaUtils.escapeHtml(bapNumber)}</b> • Ref Retur: <b>${window.ArbaUtils.escapeHtml(ret.id)}</b> • Credit Note: <b>${window.ArbaUtils.escapeHtml(ret.creditNoteNo || '-')}</b></div>
            </div>

            <div class="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded border border-slate-200">
              <div><b>Asal Outlet:</b> ${window.ArbaUtils.escapeHtml(ret.outletName)}</div>
              <div><b>Tanggal Proses:</b> ${window.ArbaUtils.escapeHtml(ret.destroyedAt || new Date().toLocaleDateString('id-ID'))}</div>
              <div><b>Produk &amp; SKU:</b> ${window.ArbaUtils.escapeHtml(ret.productName)} (${window.ArbaUtils.escapeHtml(ret.sku)})</div>
              <div><b>Batch &amp; Kuantitas:</b> ${window.ArbaUtils.escapeHtml(ret.batch)} • <b>${ret.qty} Unit</b></div>
              <div><b>Nilai Credit Note:</b> ${window.ArbaUtils.formatRupiah(ret.creditNoteAmount || 0)}</div>
              <div><b>Alasan Karantina:</b> ${window.ArbaUtils.escapeHtml(ret.reason)}</div>
            </div>

            ${isDone ? `
              <div class="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 space-y-1">
                <div><b>Metode Pemusnahan:</b> ${window.ArbaUtils.escapeHtml(ret.destructionMethod || '-')}</div>
                <div><b>Saksi QA / Apoteker:</b> ${window.ArbaUtils.escapeHtml(ret.witnessName || '-')}</div>
                <div><b>Catatan Audit:</b> ${window.ArbaUtils.escapeHtml(ret.bapNotes || '-')}</div>
              </div>
            ` : `
              <div class="space-y-2">
                <div class="space-y-1">
                  <label class="font-semibold text-slate-800 block">Metode Pemusnahan CDOB</label>
                  <select id="bap-method" class="w-full p-2 rounded border border-slate-300 bg-white text-slate-900 text-xs">
                    <option value="Insinerasi &amp; Penghancuran Kemasan Primer (SOP CDOB Bab VIII)">Insinerasi &amp; Penghancuran Kemasan Primer (SOP CDOB Bab VIII)</option>
                    <option value="Pengenceran Cairan Herbal &amp; Penimbunan Limbah Non-B3">Pengenceran Cairan Herbal &amp; Penimbunan Limbah Non-B3</option>
                    <option value="Pengembalian ke Pabrik Prinsipal untuk Pemusnahan Terpusat">Pengembalian ke Pabrik Prinsipal untuk Pemusnahan Terpusat</option>
                  </select>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div class="space-y-1">
                    <label class="font-semibold text-slate-800 block">Nama Saksi (QA / Apoteker)</label>
                    <input id="bap-witness" type="text" value="apt. Dewi Lestari, S.Farm" class="w-full p-2 rounded border border-slate-300 bg-white text-slate-900 text-xs" />
                  </div>
                  <div class="space-y-1">
                    <label class="font-semibold text-slate-800 block">Catatan Berita Acara</label>
                    <input id="bap-notes" type="text" value="Kemasan dirusak agar tidak disalahgunakan kembali." class="w-full p-2 rounded border border-slate-300 bg-white text-slate-900 text-xs" />
                  </div>
                </div>
              </div>
            `}

            <div class="pt-3 border-t border-slate-300 grid grid-cols-2 gap-4 text-center text-[10px] text-slate-600">
              <div>
                <div>Pelaksana Gudang / Penanggung Jawab</div>
                <div class="mt-6 font-bold text-slate-900">${window.ArbaUtils.escapeHtml(ret.destroyedBy || ret.verifiedBy || 'Slamet Riadi')}</div>
              </div>
              <div>
                <div>Saksi QA / Pengawas CDOB</div>
                <div class="mt-6 font-bold text-slate-900">${window.ArbaUtils.escapeHtml(ret.witnessName || 'apt. Dewi Lestari, S.Farm')}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Tutup</button>
          ${isDone ? `
            <button type="button" onclick="window.print()" class="btn btn-primary">
              <span class="material-symbols-outlined text-[16px]">print</span>
              <span>Cetak Berita Acara (BAP)</span>
            </button>
          ` : `
            <button type="button" id="btn-confirm-destroy-bap" class="btn btn-primary">
              <span class="material-symbols-outlined text-[16px]">verified</span>
              <span>Sahkan Pemusnahan &amp; Cetak BAP</span>
            </button>
          `}
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    if (!isDone) {
      setTimeout(function () {
        var btnConfirm = document.getElementById('btn-confirm-destroy-bap');
        if (btnConfirm) {
          btnConfirm.onclick = function () {
            var methodEl = document.getElementById('bap-method');
            var witnessEl = document.getElementById('bap-witness');
            var notesEl = document.getElementById('bap-notes');
            window.ArbaStore.markReturnDestroyedBap(ret.id, {
              method: methodEl ? methodEl.value : undefined,
              witnessName: witnessEl ? witnessEl.value.trim() : undefined,
              bapNotes: notesEl ? notesEl.value.trim() : undefined
            });
            window.print();
            window.ArbaApp.closeModal();
          };
        }
      }, 30);
    }
  }

  window.ArbaViews.renderInventoryLedger = renderInventoryLedger;
  window.ArbaViews.focusInventorySection = focusInventorySection;
})();
