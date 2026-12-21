/**
 * ArbaConnect ERP - Executive Dashboard View
 * Summary-first progressive disclosure layout:
 * - 4 Interactive Live KPI Cards
 * - Collapsible Triage Panel (ROP, FEFO, Churn Radar, AR Aging & CDOB) with segmented tabs
 * - Collapsible Operations Panel (PWA Order Stream with inline row details + Sales Performance)
 * - Collapsible Planning Panel (Unified SKU Resilience & Production Forecast + Slow-Moving Consignment)
 * - PDF Executive Report modal & CSV export
 */

(function () {
  'use strict';

  window.ArbaViews = window.ArbaViews || {};

  var STORAGE_KEY = 'arba_exec_ui_v1';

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
        activeAlertTab: st.activeAlertTab,
        activeOpsTab: st.activeOpsTab,
        activePlanTab: st.activePlanTab
      }));
    } catch (e) {}
  }

  var persisted = loadPersistedUi();

  // View-local UI state
  var state = {
    periodFilter: 'month',
    streamFilter: 'ALL',   // 'ALL' | 'SYNCED' | 'PENDING'
    streamSearch: '',
    streamPage: 1,
    streamPageSize: 5,
    openSections: (persisted && persisted.openSections) ? persisted.openSections : {
      alerts: null,        // null = auto-open if urgent alerts exist
      operations: false,
      planning: false
    },
    activeAlertTab: (persisted && persisted.activeAlertTab) || 'rop',       // 'rop' | 'fefo' | 'churn' | 'ar'
    activeOpsTab: (persisted && persisted.activeOpsTab) || 'stream',        // 'stream' | 'sales'
    activePlanTab: (persisted && persisted.activePlanTab) || 'forecast',    // 'forecast' | 'slow'
    expandedOrderIds: {}
  };

  var lastContainer = null;

  function renderExecutiveDashboard(container) {
    lastContainer = container;
    var appState = window.ArbaStore.getState();
    var orders = appState.orders || [];
    var products = appState.products || [];
    var analytics = window.ArbaStore.getAnalytics();
    var esc = window.ArbaUtils.escapeHtml;

    var ropAlarms = analytics.orangeStockAlarms || [];
    var fefoAlarms = analytics.pinkExpiryAlarms || [];
    var dormantOutlets = analytics.dormantOutlets || [];
    var slowMoving = analytics.outletSlowMoving || [];
    var arAging = analytics.arAging || { totalReceivables: 0, d0_30: 0, d31_60: 0, d60_plus: 0 };

    var totalUrgentAlerts = ropAlarms.length + fefoAlarms.length + dormantOutlets.length;
    if (state.openSections.alerts === null) {
      state.openSections.alerts = totalUrgentAlerts > 0;
    }

    // Merge stockTurnover + productForecasting into one unified SKU resilience & forecast dataset
    var turnoverMap = {};
    (analytics.stockTurnover || []).forEach(function (st) {
      turnoverMap[st.sku] = st;
    });
    var mergedSkuPlanning = (analytics.productForecasting || []).map(function (pf) {
      var st = turnoverMap[pf.sku] || {};
      return {
        sku: pf.sku,
        name: pf.name,
        division: pf.division,
        stock: pf.stock,
        rop: pf.rop,
        belowRop: Boolean(st.belowRop || pf.stock <= pf.rop),
        daysOfCover: st.daysOfCover || 0,
        dailyDemand: st.dailyDemand || 0,
        turnoverRatio: st.turnoverRatio || 0,
        soldMonth: pf.soldMonth,
        forecastUnits: pf.forecastUnits,
        productionNeeded: pf.productionNeeded
      };
    });
    var totalProdNeeded = mergedSkuPlanning.reduce(function (acc, item) {
      return acc + (item.productionNeeded || 0);
    }, 0);

    // Filter orders in stream
    var pendingStreamCount = orders.filter(function (o) { return o.syncStatus === 'PENDING_WAREHOUSE'; }).length;
    var filteredOrders = orders.filter(function (order) {
      var q = state.streamSearch.toLowerCase();
      var matchesSearch = !q ||
        order.outletName.toLowerCase().indexOf(q) !== -1 ||
        order.clientUuid.toLowerCase().indexOf(q) !== -1 ||
        order.city.toLowerCase().indexOf(q) !== -1 ||
        order.salesRep.toLowerCase().indexOf(q) !== -1;

      var matchesStatus =
        state.streamFilter === 'ALL' ||
        (state.streamFilter === 'SYNCED' && order.syncStatus === 'SYNCED_DEDUCTED') ||
        (state.streamFilter === 'PENDING' && order.syncStatus === 'PENDING_WAREHOUSE');

      return matchesSearch && matchesStatus;
    });

    var totalStreamPages = Math.max(1, Math.ceil(filteredOrders.length / state.streamPageSize));
    if (state.streamPage > totalStreamPages) state.streamPage = totalStreamPages;
    var paginatedStreamOrders = filteredOrders.slice(
      (state.streamPage - 1) * state.streamPageSize,
      state.streamPage * state.streamPageSize
    );

    var isMonth = state.periodFilter === 'month';
    var allExpanded = Boolean(state.openSections.alerts && state.openSections.operations && state.openSections.planning);
    var cdobAttentionCount = (analytics.pendingReturnsCount || 0) + (analytics.quarantinedReturnsCount || 0) + (analytics.geofenceAlertsCount || 0);

    var html = `
      <div class="flex flex-col w-full gap-space-md pb-space-xl">
        <!-- Top Command & Filter Bar -->
        <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
          <div class="flex items-center gap-3 flex-wrap">
            <h1 class="text-xl text-on-surface tracking-tight font-bold">
              Dasbor Eksekutif
            </h1>
            <div class="flex items-center bg-surface-container-low px-2.5 py-1 rounded-lg border border-border-subtle/40 text-xs">
              <span class="material-symbols-outlined text-primary text-[16px] mr-1.5">calendar_today</span>
              <span class="text-on-surface font-semibold">
                ${isMonth ? 'Maret 2026' : 'Kuartal I 2026'}
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              id="btn-exec-toggle-all"
              class="flex items-center gap-1.5 bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold px-3 py-1.5 rounded-lg border border-border-subtle/50 transition-colors cursor-pointer"
              type="button"
            >
              <span class="material-symbols-outlined text-[16px]">${allExpanded ? 'unfold_less' : 'unfold_more'}</span>
              <span>${allExpanded ? 'Lipat Semua' : 'Buka Semua'}</span>
            </button>
            <button
              id="btn-export-excel"
              class="flex items-center gap-1.5 bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold px-3 py-1.5 rounded-lg border border-border-subtle/50 transition-colors cursor-pointer"
              type="button"
            >
              <span class="material-symbols-outlined text-[16px]">table_chart</span>
              <span>Ekspor CSV</span>
            </button>
            <button
              id="btn-download-pdf"
              class="flex items-center gap-1.5 bg-primary hover:bg-primary-container text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs border-0"
              type="button"
            >
              <span class="material-symbols-outlined text-[16px]">picture_as_pdf</span>
              <span>Cetak Laporan</span>
            </button>
          </div>
        </div>

        <!-- Section 1: KPI Stat Grid (Always Visible · Interactive Triggers) -->
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <!-- Card 1: Omset Bulanan -->
          <div class="bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                  Total Omset Bulanan
                </span>
                <span class="flex items-center gap-0.5 text-xs font-semibold text-emerald-700">
                  <span class="material-symbols-outlined text-[15px]">trending_up</span>
                  +14.8% MoM
                </span>
              </div>
              <div class="text-2xl text-on-surface tracking-tight font-bold mb-1">
                ${window.ArbaUtils.formatRupiah(analytics.revenueMonth)}
              </div>
              <div class="flex items-center justify-between text-xs text-on-surface-variant mb-2">
                <span>Target: ${window.ArbaUtils.formatRupiah(analytics.revenueTarget)}</span>
                <span class="font-semibold text-primary">${analytics.revenuePct}%</span>
              </div>
            </div>
            <div class="w-full bg-surface-container-high rounded-full h-1.5 overflow-hidden mt-1">
              <div class="bg-primary h-full rounded-full transition-all duration-700" style="width: ${Math.min(100, analytics.revenuePct)}%;"></div>
            </div>
          </div>

          <!-- Card 2: Outlet B2B Aktif -->
          <div id="kpi-exec-outlets" role="button" tabindex="0" class="kpi-interactive bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                  Outlet B2B Aktif
                </span>
                <span class="text-xs font-medium text-primary">
                  +${6 + analytics.newOutlets} Mitra Baru
                </span>
              </div>
              <div class="flex items-baseline gap-2 mb-1">
                <span class="text-2xl text-on-surface tracking-tight font-bold">
                  ${analytics.totalOutlets}
                </span>
                <span class="text-xs text-on-surface-variant font-medium">
                  Titik Distribusi
                </span>
              </div>
              <div class="flex items-center gap-1.5 text-xs text-on-surface-variant mt-2 mb-2">
                <span class="text-on-surface font-semibold">${analytics.apotekCount} Apotek (${analytics.apotekPct}%)</span>
                <span aria-hidden="true">·</span>
                <span class="text-on-surface font-semibold">${analytics.minimarketCount} Minimarket (${100 - analytics.apotekPct}%)</span>
              </div>
            </div>
            <div class="w-full flex rounded-full h-1.5 overflow-hidden bg-surface-container-high">
              <div class="bg-primary h-full" style="width: ${analytics.apotekPct}%;"></div>
              <div class="bg-secondary h-full" style="width: ${100 - analytics.apotekPct}%;"></div>
            </div>
          </div>

          <!-- Card 3: Kunjungan Sales Hari Ini -->
          <div id="kpi-exec-sales" role="button" tabindex="0" class="kpi-interactive bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                  Kunjungan Sales Hari Ini
                </span>
                <span class="flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                  ${analytics.visitPct}% Capaian
                </span>
              </div>
              <div class="flex items-baseline gap-1.5 mb-1">
                <span class="text-2xl text-on-surface tracking-tight font-bold">
                  ${analytics.visitsToday}
                </span>
                <span class="text-sm text-on-surface-variant font-medium">
                  / ${analytics.visitTargetToday} Target
                </span>
                <span class="text-xs text-primary font-semibold ml-1">
                  (EC: ${analytics.effectiveCallRate}%)
                </span>
              </div>
              <div class="flex items-center gap-1.5 text-xs text-on-surface-variant mt-2 mb-2">
                <span class="material-symbols-outlined text-[15px] text-primary">my_location</span>
                <span>${analytics.activeReps}/${analytics.totalReps} Sales Rep Aktif (GPS Valid)</span>
              </div>
            </div>
            <div class="w-full bg-surface-container-high rounded-full h-1.5 overflow-hidden">
              <div class="bg-emerald-600 h-full rounded-full transition-all duration-700" style="width: ${Math.min(100, analytics.visitPct)}%;"></div>
            </div>
          </div>

          <!-- Card 4: Integritas Stok & ROP -->
          <div id="kpi-exec-stock" role="button" tabindex="0" class="kpi-interactive bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                  Integritas Stok &amp; ROP
                </span>
                <span class="flex items-center gap-1 text-xs font-semibold ${analytics.criticalSkuCount > 0 ? 'text-amber-700' : 'text-emerald-700'}">
                  <span class="material-symbols-outlined text-[14px]">${analytics.criticalSkuCount > 0 ? 'warning' : 'verified'}</span>
                  ${analytics.criticalSkuCount > 0 ? 'Perlu Tindakan' : 'Stok Aman'}
                </span>
              </div>
              <div class="flex items-baseline gap-1.5 mb-1">
                <span class="text-2xl ${analytics.criticalSkuCount > 0 ? 'text-rose-600' : 'text-emerald-600'} tracking-tight font-bold">
                  ${analytics.criticalSkuCount}
                </span>
                <span class="text-xs text-on-surface-variant font-medium">
                  SKU Kritis
                </span>
              </div>
              <p class="text-xs text-on-surface-variant leading-tight mt-1 mb-2">
                <span class="font-semibold text-rose-600">${analytics.belowRop.length} di bawah ROP</span> ·
                <span class="font-semibold text-amber-700">${analytics.nearExpiry.length} batch near-ED</span>
              </p>
            </div>
            <button
              id="btn-goto-inventory"
              class="flex items-center justify-between bg-surface-container-low px-2.5 py-1.5 rounded-lg text-left hover:bg-surface-container transition-colors cursor-pointer border border-border-subtle/40"
              type="button"
            >
              <span class="text-xs text-on-surface font-medium truncate">
                ${analytics.belowRop[0] ? 'Prioritas ROP: ' + esc(analytics.belowRop[0].name) : 'Lihat Buku Besar Stok'}
              </span>
              <span class="material-symbols-outlined text-primary text-[16px]">chevron_right</span>
            </button>
          </div>
        </div>

        <!-- PANEL 1: Peringatan & Tindak Lanjut Mendesak (Collapsible Triage with 4 Segmented Tabs) -->
        <section id="sec-exec-rop-fefo" class="fold-section ${state.openSections.alerts ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-exec-fold"
            data-section="alerts"
            aria-expanded="${state.openSections.alerts ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] ${totalUrgentAlerts > 0 ? 'text-amber-600' : 'text-emerald-600'}">notifications_active</span>
              <h2 class="fold-title">Peringatan &amp; Tindak Lanjut</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge ${ropAlarms.length > 0 ? 'badge-warning' : 'badge-neutral'}">${ropAlarms.length} ROP</span>
                <span class="badge ${fefoAlarms.length > 0 ? 'badge-danger' : 'badge-neutral'}">${fefoAlarms.length} Near-ED</span>
                <span class="badge ${dormantOutlets.length > 0 ? 'badge-danger' : 'badge-neutral'}">${dormantOutlets.length} Apotek Dingin</span>
                <span class="badge badge-neutral">Piutang ${window.ArbaUtils.formatRupiah(arAging.totalReceivables || 0)}</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div id="sec-exec-churn-aging" class="fold-body">
            <!-- Segmented Tabs -->
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="seg-tabs" role="tablist">
                <button type="button" role="tab" class="seg-tab btn-exec-alert-tab ${state.activeAlertTab === 'rop' ? 'is-active' : ''}" data-tab="rop">
                  <span>Stok &amp; ROP</span>
                  <span class="seg-tab-count ${ropAlarms.length > 0 ? 'count-warning' : ''}">${ropAlarms.length}</span>
                </button>
                <button type="button" role="tab" class="seg-tab btn-exec-alert-tab ${state.activeAlertTab === 'fefo' ? 'is-active' : ''}" data-tab="fefo">
                  <span>Kedaluwarsa FEFO</span>
                  <span class="seg-tab-count ${fefoAlarms.length > 0 ? 'count-danger' : ''}">${fefoAlarms.length}</span>
                </button>
                <button type="button" role="tab" class="seg-tab btn-exec-alert-tab ${state.activeAlertTab === 'churn' ? 'is-active' : ''}" data-tab="churn">
                  <span>Apotek Dingin</span>
                  <span class="seg-tab-count ${dormantOutlets.length > 0 ? 'count-danger' : ''}">${dormantOutlets.length}</span>
                </button>
                <button type="button" role="tab" class="seg-tab btn-exec-alert-tab ${state.activeAlertTab === 'ar' ? 'is-active' : ''}" data-tab="ar">
                  <span>Piutang &amp; CDOB</span>
                  ${cdobAttentionCount > 0 ? `<span class="seg-tab-count count-warning">${cdobAttentionCount}</span>` : ''}
                </button>
              </div>
              ${state.activeAlertTab === 'rop' ? window.ArbaApp.infoBtn('Ambang titik pesan ulang (Reorder Point) dihitung proporsional berdasarkan volume distribusi bulanan tiap SKU.', 'Informasi ROP') : ''}
              ${state.activeAlertTab === 'fefo' ? window.ArbaApp.infoBtn('Memantau posisi batch dengan sisa masa simpan pendek di gudang maupun mitra apotek untuk prioritas distribusi lebih awal.', 'Informasi FEFO') : ''}
            </div>

            <!-- Tab Content -->
            ${renderAlertTabContent(state.activeAlertTab, {
              ropAlarms: ropAlarms,
              fefoAlarms: fefoAlarms,
              dormantOutlets: dormantOutlets,
              arAging: arAging,
              analytics: analytics
            })}
          </div>
        </section>

        <!-- PANEL 2: Aktivitas Lapangan & Pesanan Masuk (Folded by Default) -->
        <section id="sec-exec-stream" class="fold-section ${state.openSections.operations ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-exec-fold"
            data-section="operations"
            aria-expanded="${state.openSections.operations ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] text-primary">phonelink_ring</span>
              <h2 class="fold-title">Aktivitas Lapangan &amp; Pesanan Masuk</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge badge-primary">EC ${analytics.effectiveCallRate}%</span>
                <span class="badge ${pendingStreamCount > 0 ? 'badge-warning' : 'badge-success'}">
                  ${pendingStreamCount > 0 ? pendingStreamCount + ' Menunggu Gudang' : 'Semua Tersinkron'}
                </span>
                <span class="badge badge-neutral">${orders.length} Order</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div class="fold-body">
            <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div class="seg-tabs" role="tablist">
                <button type="button" role="tab" class="seg-tab btn-exec-ops-tab ${state.activeOpsTab === 'stream' ? 'is-active' : ''}" data-tab="stream">
                  <span>Pesanan Masuk (PWA)</span>
                  <span class="seg-tab-count">${filteredOrders.length}</span>
                </button>
                <button type="button" role="tab" class="seg-tab btn-exec-ops-tab ${state.activeOpsTab === 'sales' ? 'is-active' : ''}" data-tab="sales">
                  <span>Produktivitas Tim Sales</span>
                  <span class="seg-tab-count">${(analytics.salesPerformance || []).length}</span>
                </button>
              </div>

              ${state.activeOpsTab === 'stream' ? `
                <div class="flex flex-wrap items-center gap-2">
                  <div class="flex items-center bg-surface-container-low px-2.5 py-1.5 rounded-lg border border-border-subtle/40">
                    <span class="material-symbols-outlined text-on-surface-variant text-[16px] mr-1.5" aria-hidden="true">search</span>
                    <input
                      id="input-stream-search"
                      value="${esc(state.streamSearch)}"
                      aria-label="Cari outlet, sales, atau UUID pesanan"
                      class="bg-transparent text-xs text-on-surface focus:outline-none w-36 sm:w-44 placeholder:text-on-surface-variant border-0"
                      placeholder="Cari Outlet / UUID..."
                      type="text"
                    />
                  </div>
                  <div class="flex items-center bg-surface-container-low rounded-lg p-0.5 border border-border-subtle/40">
                    <button id="filter-stream-all" type="button" class="px-2.5 py-1 rounded text-[11px] transition-all cursor-pointer border-0 ${state.streamFilter === 'ALL' ? 'bg-surface-container-lowest text-primary font-bold shadow-xs' : 'bg-transparent text-on-surface-variant hover:text-on-surface'}">Semua</button>
                    <button id="filter-stream-synced" type="button" class="px-2.5 py-1 rounded text-[11px] transition-all cursor-pointer border-0 ${state.streamFilter === 'SYNCED' ? 'bg-surface-container-lowest text-primary font-bold shadow-xs' : 'bg-transparent text-on-surface-variant hover:text-on-surface'}">Sync Sukses</button>
                    <button id="filter-stream-pending" type="button" class="px-2.5 py-1 rounded text-[11px] transition-all cursor-pointer border-0 ${state.streamFilter === 'PENDING' ? 'bg-surface-container-lowest text-primary font-bold shadow-xs' : 'bg-transparent text-on-surface-variant hover:text-on-surface'}">Menunggu</button>
                  </div>
                </div>
              ` : `
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    id="btn-open-sales-target-modal"
                    type="button"
                    class="flex items-center gap-1.5 bg-primary hover:bg-primary-container text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-0 whitespace-nowrap shadow-xs"
                  >
                    <span class="material-symbols-outlined text-[15px]">track_changes</span>
                    <span>Atur Target Sales</span>
                  </button>
                </div>
              `}
            </div>

            ${state.activeOpsTab === 'stream'
              ? renderOrderStreamTable(paginatedStreamOrders, filteredOrders.length, totalStreamPages)
              : renderSalesPerformanceTable(analytics.salesPerformance || [])}
          </div>
        </section>

        <!-- PANEL 3: Ketahanan Stok, Proyeksi Produksi & Konsinyasi (Folded by Default) -->
        <section id="sec-exec-planning" class="fold-section ${state.openSections.planning ? 'is-open' : ''}">
          <button
            type="button"
            class="fold-header btn-exec-fold"
            data-section="planning"
            aria-expanded="${state.openSections.planning ? 'true' : 'false'}"
          >
            <div class="fold-header-left">
              <span class="material-symbols-outlined text-[20px] text-secondary">analytics</span>
              <h2 class="fold-title">Ketahanan Stok, Proyeksi &amp; Konsinyasi</h2>
            </div>
            <div class="fold-header-right">
              <div class="fold-summary-pills">
                <span class="badge badge-neutral">${products.length} SKU</span>
                <span class="badge badge-primary">Proyeksi +${window.ArbaUtils.formatNumber(totalProdNeeded)} unit</span>
                <span class="badge ${slowMoving.length > 0 ? 'badge-warning' : 'badge-neutral'}">${slowMoving.length} Konsinyasi Lambat</span>
              </div>
              <span class="fold-chevron">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </span>
            </div>
          </button>

          <div class="fold-body">
            <div class="seg-tabs" role="tablist">
              <button type="button" role="tab" class="seg-tab btn-exec-plan-tab ${state.activePlanTab === 'forecast' ? 'is-active' : ''}" data-tab="forecast">
                <span>Ketahanan &amp; Proyeksi SKU</span>
                <span class="seg-tab-count">${mergedSkuPlanning.length}</span>
              </button>
              <button type="button" role="tab" class="seg-tab btn-exec-plan-tab ${state.activePlanTab === 'slow' ? 'is-active' : ''}" data-tab="slow">
                <span>Konsinyasi Lambat Laku</span>
                <span class="seg-tab-count ${slowMoving.length > 0 ? 'count-warning' : ''}">${slowMoving.length}</span>
              </button>
            </div>

            ${state.activePlanTab === 'forecast'
              ? renderUnifiedSkuPlanningTable(mergedSkuPlanning)
              : renderSlowMovingList(slowMoving)}
          </div>
        </section>
      </div>
    `;

    container.innerHTML = html;
    bindEvents(container);
  }

  function renderAlertTabContent(activeTab, ctx) {
    var esc = window.ArbaUtils.escapeHtml;

    if (activeTab === 'rop') {
      if (ctx.ropAlarms.length === 0) {
        return `<div class="p-5 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-lg">Seluruh SKU berada di atas ambang Reorder Point (ROP).</div>`;
      }
      return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          ${ctx.ropAlarms.map(function (al) {
            return `
              <div class="p-3 rounded-lg bg-surface-container-low/70 border border-border-subtle/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div class="min-w-0 flex-1">
                  <div class="font-bold text-xs text-on-surface truncate">${esc(al.name)}</div>
                  <div class="text-[11px] text-on-surface-variant mt-0.5">
                    Saldo: <b class="text-amber-700 font-mono">${al.stock} unit</b> · ROP: <b class="font-mono">${al.rop}</b> (Defisit ${al.shortage})
                  </div>
                </div>
                <button
                  type="button"
                  class="btn-orange-alarm-restock px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-[11px] font-semibold cursor-pointer border-0 shrink-0 whitespace-nowrap"
                  data-sku="${esc(al.sku)}"
                  data-name="${esc(al.name)}"
                >
                  Pengadaan PO
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    if (activeTab === 'fefo') {
      if (ctx.fefoAlarms.length === 0) {
        return `<div class="p-5 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-lg">Tidak ada batch mendekati kedaluwarsa di gudang maupun mitra apotek.</div>`;
      }
      return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5 max-h-[320px] overflow-y-auto pr-1">
          ${ctx.fefoAlarms.slice(0, 8).map(function (pk) {
            var isApotek = pk.locationType === 'APOTEK_MITRA';
            return `
              <div class="p-3 rounded-lg bg-surface-container-low/70 border border-border-subtle/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="badge ${isApotek ? 'badge-warning' : 'badge-danger'}">${isApotek ? 'APOTEK' : 'GUDANG'}</span>
                    <span class="font-bold text-xs text-on-surface truncate">${esc(pk.locationName)}</span>
                  </div>
                  <div class="text-[11px] text-on-surface-variant mt-1">
                    <b class="text-on-surface">${esc(pk.productName)}</b> (${esc(pk.batch)}) · ED <b class="text-rose-600">${esc(pk.expiry)}</b> · ${pk.qty} unit
                  </div>
                </div>
                <button
                  type="button"
                  class="btn-pink-alarm-notify px-2.5 py-1.5 rounded-lg bg-surface-container-lowest hover:bg-primary hover:text-white text-on-surface text-[11px] font-semibold cursor-pointer border border-border-subtle shrink-0 whitespace-nowrap transition-colors"
                  data-location-type="${esc(pk.locationType || '')}"
                  data-outlet-id="${esc(pk.outletId || '')}"
                  data-sku="${esc(pk.sku || '')}"
                  data-location="${esc(pk.locationName)}"
                  data-product="${esc(pk.productName)}"
                  data-batch="${esc(pk.batch)}"
                  data-sales="${esc(pk.salesRep)}"
                >
                  Tindak Lanjut FEFO
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    if (activeTab === 'churn') {
      if (ctx.dormantOutlets.length === 0) {
        return `<div class="p-5 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-lg">Seluruh mitra aktif memesan sesuai siklus rutinnya.</div>`;
      }
      return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5 max-h-[320px] overflow-y-auto pr-1">
          ${ctx.dormantOutlets.slice(0, 6).map(function (dm) {
            var isCrit = dm.churnRisk === 'KRITIS';
            var cleanWa = String(dm.picPhone || '').replace(/\D/g, '').replace(/^0/, '62');
            var waMsg = encodeURIComponent("Assalamu'alaikum " + (dm.picName || 'Bapak/Ibu') + ", kami dari CV Arba'in Solo Raya ingin menanyakan kebutuhan restock produk herbal untuk " + dm.outletName + '. Ada pengiriman rute ' + dm.city + ' minggu ini.');
            return `
              <div class="p-3 rounded-lg bg-surface-container-low/70 border border-border-subtle/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="badge ${isCrit ? 'badge-danger' : 'badge-warning'}">${esc(dm.churnRisk)}</span>
                    <span class="font-bold text-on-surface truncate">${esc(dm.outletName)}</span>
                    <span class="text-[11px] text-on-surface-variant">(${esc(dm.city)})</span>
                  </div>
                  <div class="text-[11px] text-on-surface-variant mt-0.5">
                    Terakhir order <b>${dm.daysSinceOrder} hr lalu</b> (siklus ~${dm.expectedCycleDays} hr) · Risiko <b class="text-primary">${window.ArbaUtils.formatRupiah(dm.monthlyValueAtRisk)}/bln</b>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <a
                    href="https://wa.me/${cleanWa}?text=${waMsg}"
                    target="_blank"
                    rel="noreferrer"
                    class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold no-underline inline-flex items-center gap-1"
                  >
                    <span class="material-symbols-outlined text-[13px]">chat</span>
                    <span>WA</span>
                  </a>
                  <button
                    type="button"
                    class="btn-churn-schedule px-2.5 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-[11px] font-semibold cursor-pointer border-0"
                    data-outlet-id="${esc(dm.outletId)}"
                    data-outlet-name="${esc(dm.outletName)}"
                    data-sales-rep="${esc(dm.salesRep)}"
                    data-days="${dm.daysSinceOrder}"
                  >
                    Jadwalkan
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    // Tab: Piutang (AR Aging) & Kepatuhan CDOB
    var an = ctx.analytics;
    return `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div class="lg:col-span-7 p-3.5 rounded-xl bg-surface-container-low/70 border border-border-subtle/50 flex flex-col justify-between gap-3 text-xs">
          <div class="flex items-center justify-between">
            <span class="text-on-surface-variant font-semibold">Total Piutang Berjalan</span>
            <span class="font-mono font-bold text-sm text-on-surface">${window.ArbaUtils.formatRupiah(ctx.arAging.totalReceivables || 0)}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
            <div class="p-2.5 rounded-lg bg-status-success-bg/50 border border-border-subtle/40">
              <div class="text-[10px] font-bold text-status-success-text">0–30 Hari</div>
              <div class="font-mono font-bold text-xs text-on-surface mt-0.5">${window.ArbaUtils.formatRupiah(ctx.arAging.d0_30 || 0)}</div>
            </div>
            <div class="p-2.5 rounded-lg bg-status-warning-bg/40 border border-border-subtle/40">
              <div class="text-[10px] font-bold text-status-warning-text">31–60 Hari</div>
              <div class="font-mono font-bold text-xs text-on-surface mt-0.5">${window.ArbaUtils.formatRupiah(ctx.arAging.d31_60 || 0)}</div>
            </div>
            <div class="p-2.5 rounded-lg bg-status-danger-bg/30 border border-border-subtle/40">
              <div class="text-[10px] font-bold text-status-danger-text">&gt;60 Hari</div>
              <div class="font-mono font-bold text-xs text-on-surface mt-0.5">${window.ArbaUtils.formatRupiah(ctx.arAging.d60_plus || 0)}</div>
            </div>
          </div>
        </div>

        <div class="lg:col-span-5 flex flex-col justify-between gap-2.5">
          <div class="grid grid-cols-3 gap-2 text-xs">
            <div class="p-2.5 rounded-lg bg-surface-container-low/70 border border-border-subtle/50 text-center">
              <div class="font-bold text-base text-amber-700">${an.pendingReturnsCount || 0}</div>
              <div class="text-[10px] text-on-surface-variant font-semibold">Retur QC</div>
            </div>
            <div class="p-2.5 rounded-lg bg-surface-container-low/70 border border-border-subtle/50 text-center">
              <div class="font-bold text-base text-rose-700">${an.quarantinedReturnsCount || 0}</div>
              <div class="text-[10px] text-on-surface-variant font-semibold">Siap BAP</div>
            </div>
            <div class="p-2.5 rounded-lg bg-surface-container-low/70 border border-border-subtle/50 text-center">
              <div class="font-bold text-base ${(an.geofenceAlertsCount || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'}">${an.geofenceAlertsCount || 0}</div>
              <div class="text-[10px] text-on-surface-variant font-semibold">GPS &gt;200m</div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" id="btn-exec-goto-crm-aging" class="py-2 px-3 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface text-[11px] font-semibold border border-border-subtle/60 cursor-pointer">
              Kelola Piutang CRM
            </button>
            <button type="button" id="btn-exec-goto-returns" class="py-2 px-3 rounded-lg bg-primary hover:bg-primary-container text-white text-[11px] font-semibold border-0 cursor-pointer">
              Verifikasi Retur &amp; BAP
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderOrderStreamTable(paginatedOrders, totalFiltered, totalPages) {
    var esc = window.ArbaUtils.escapeHtml;
    return `
      <div class="overflow-x-auto rounded-lg border border-border-subtle/40">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-surface-container-low text-on-surface-variant uppercase tracking-wider text-[11px]">
              <th class="px-3 py-2.5 font-bold">Outlet &amp; Kota</th>
              <th class="px-3 py-2.5 font-bold">Sales Rep</th>
              <th class="px-3 py-2.5 font-bold">Waktu</th>
              <th class="px-3 py-2.5 font-bold text-right">Total Nilai</th>
              <th class="px-3 py-2.5 font-bold">Status</th>
              <th class="px-3 py-2.5 font-bold text-center">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle/40 text-on-surface">
            ${paginatedOrders.length === 0 ? `
              <tr><td colspan="6" class="p-6 text-center text-on-surface-variant">Tidak ada pesanan yang cocok dengan filter.</td></tr>
            ` : paginatedOrders.map(function (order) {
              var isSynced = order.syncStatus === 'SYNCED_DEDUCTED';
              var isExpanded = Boolean(state.expandedOrderIds[order.id]);
              return `
                <tr class="expandable-row ${isExpanded ? 'is-expanded' : ''} hover:bg-surface-container-low/50 transition-colors" data-expand-order="${esc(order.id)}">
                  <td class="px-3 py-2.5">
                    <div class="flex items-center gap-2">
                      <span class="expandable-row-chevron">
                        <span class="material-symbols-outlined text-[16px]">chevron_right</span>
                      </span>
                      <div class="min-w-0">
                        <div class="font-semibold text-on-surface truncate">${esc(order.outletName)}</div>
                        <div class="text-[11px] text-on-surface-variant">${esc(order.city)}</div>
                      </div>
                    </div>
                  </td>
                  <td class="px-3 py-2.5 font-medium">${esc(order.salesRep)}</td>
                  <td class="px-3 py-2.5 font-mono text-[11px] text-on-surface-variant whitespace-nowrap">${esc(order.orderTime)}</td>
                  <td class="px-3 py-2.5 text-right font-mono font-bold text-on-surface whitespace-nowrap">${window.ArbaUtils.formatRupiah(order.totalAmount)}</td>
                  <td class="px-3 py-2.5 whitespace-nowrap">
                    ${isSynced ? `
                      <span class="badge badge-success">Tersinkron</span>
                    ` : `
                      <span class="badge badge-warning">Menunggu Gudang</span>
                    `}
                  </td>
                  <td class="px-3 py-2.5 text-center whitespace-nowrap">
                    <div class="flex items-center justify-center gap-1">
                      <button
                        class="btn-inspect-order p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-primary transition-colors cursor-pointer border-0"
                        title="Lihat Detail Pesanan"
                        data-order-id="${esc(order.id)}"
                        type="button"
                      >
                        <span class="material-symbols-outlined text-[17px]">visibility</span>
                      </button>
                      <button
                        class="btn-goto-ledger-row p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-secondary transition-colors cursor-pointer border-0"
                        title="Buka di Buku Besar Stok"
                        type="button"
                      >
                        <span class="material-symbols-outlined text-[17px]">receipt_long</span>
                      </button>
                    </div>
                  </td>
                </tr>
                ${isExpanded ? `
                  <tr class="expanded-row-detail">
                    <td colspan="6">
                      <div class="expanded-detail-grid">
                        <div class="expanded-detail-item">
                          <span class="expanded-detail-label">Client UUID</span>
                          <span class="expanded-detail-value font-mono text-primary">${esc(order.clientUuid)}</span>
                        </div>
                        <div class="expanded-detail-item">
                          <span class="expanded-detail-label">ID Outlet</span>
                          <span class="expanded-detail-value font-mono">${esc(order.outletId)}</span>
                        </div>
                        <div class="expanded-detail-item">
                          <span class="expanded-detail-label">Metode / Termin</span>
                          <span class="expanded-detail-value">${esc(order.terms)}</span>
                        </div>
                        <div class="expanded-detail-item">
                          <span class="expanded-detail-label">Koordinat GPS</span>
                          <span class="expanded-detail-value font-mono">${esc(order.geofenceCoords || '-')}</span>
                        </div>
                        <div class="expanded-detail-item">
                          <span class="expanded-detail-label">Item Dipesan</span>
                          <span class="expanded-detail-value">${(order.items || []).length} SKU Herbal</span>
                        </div>
                      </div>
                    </td>
                  </tr>
                ` : `
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    id="btn-open-sales-target-modal"
                    type="button"
                    class="flex items-center gap-1.5 bg-primary hover:bg-primary-container text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-0 whitespace-nowrap shadow-xs"
                  >
                    <span class="material-symbols-outlined text-[15px]">track_changes</span>
                    <span>Atur Target Sales</span>
                  </button>
                </div>
              `}
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="flex flex-col sm:flex-row items-center justify-between gap-2 text-on-surface-variant text-xs">
        <span>Menampilkan ${paginatedOrders.length} dari ${totalFiltered} transaksi (Hal ${state.streamPage}/${totalPages})</span>
        <div class="flex items-center gap-1">
          <button id="btn-stream-prev" type="button" class="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface font-semibold cursor-pointer border-0 ${state.streamPage <= 1 ? 'opacity-40' : ''}">Sebelumnya</button>
          ${Array.from({ length: totalPages }, function (_, idx) {
            var pNum = idx + 1;
            var active = pNum === state.streamPage;
            return `<button type="button" class="btn-stream-page px-2.5 py-1 rounded-lg ${active ? 'bg-primary text-white font-bold' : 'bg-surface-container-low hover:bg-surface-container text-on-surface font-semibold'} cursor-pointer border-0" data-page="${pNum}">${pNum}</button>`;
          }).join('')}
          <button id="btn-stream-next" type="button" class="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface font-semibold cursor-pointer border-0 ${state.streamPage >= totalPages ? 'opacity-40' : ''}">Berikutnya</button>
        </div>
      </div>
    `;
  }

  function renderSalesPerformanceTable(salesPerformance) {
    var esc = window.ArbaUtils.escapeHtml;
    var stNow = window.ArbaStore.getState();
    var canEditTarget = !stNow.currentUser || stNow.currentUser.role === 'super-admin' || stNow.currentUser.role === 'executive';
    return `
      <div class="overflow-x-auto rounded-lg border border-border-subtle/40">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-surface-container-low text-on-surface-variant uppercase tracking-wider text-[11px]">
              <th class="px-3 py-2.5 font-bold">Sales Rep &amp; Rayon</th>
              <th class="px-3 py-2.5 font-bold text-center">Kunjungan Hari Ini</th>
              <th class="px-3 py-2.5 font-bold text-center">Effective Call</th>
              <th class="px-3 py-2.5 font-bold text-right">Realisasi / Target Bulan</th>
              <th class="px-3 py-2.5 font-bold text-right">Capaian</th>
              ${canEditTarget ? '<th class="px-3 py-2.5 font-bold text-right no-print">Aksi</th>' : ''}
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle/40 text-on-surface">
            ${salesPerformance.map(function (rep) {
              var badgeCls = rep.revenuePct >= 85 ? 'badge-success' : (rep.revenuePct >= 70 ? 'badge-warning' : 'badge-danger');
              return `
                <tr class="hover:bg-surface-container-low/50 transition-colors">
                  <td class="px-3 py-2.5">
                    <div class="font-semibold text-on-surface">${esc(rep.name)}</div>
                    <div class="text-[11px] text-on-surface-variant">${esc(rep.area)} · ${esc(rep.id)}</div>
                  </td>
                  <td class="px-3 py-2.5 text-center font-mono font-semibold">${rep.visitsToday} / ${rep.dailyVisitTarget}</td>
                  <td class="px-3 py-2.5 text-center">
                    <span class="font-semibold text-primary">${rep.ordersToday} order</span>
                    <span class="text-[11px] text-on-surface-variant">(${rep.effectiveCallRate}%)</span>
                  </td>
                  <td class="px-3 py-2.5 text-right font-mono">
                    <div class="font-semibold text-on-surface">${window.ArbaUtils.formatRupiah(rep.revenueMonth)}</div>
                    <div class="text-[10px] text-on-surface-variant">Target: ${window.ArbaUtils.formatRupiah(rep.monthlyRevenueTarget)}</div>
                  </td>
                  <td class="px-3 py-2.5 text-right">
                    <span class="badge ${badgeCls}">${rep.revenuePct}%</span>
                  </td>
                  ${canEditTarget ? `
                    <td class="px-3 py-2.5 text-right no-print">
                      <button
                        type="button"
                        class="btn-edit-sales-target px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-primary hover:text-white text-on-surface text-[11px] font-semibold border border-border-subtle cursor-pointer whitespace-nowrap transition-colors"
                        data-rep-id="${esc(rep.id)}"
                      >
                        Atur Target
                      </button>
                    </td>
                  ` : ''}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderUnifiedSkuPlanningTable(rows) {
    var esc = window.ArbaUtils.escapeHtml;
    return `
      <div class="overflow-x-auto rounded-lg border border-border-subtle/40">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-surface-container-low text-on-surface-variant uppercase tracking-wider text-[11px]">
              <th class="px-3 py-2.5 font-bold">Produk &amp; Divisi</th>
              <th class="px-3 py-2.5 font-bold">Saldo &amp; Ketahanan Hari</th>
              <th class="px-3 py-2.5 font-bold text-right">ITR / Demand</th>
              <th class="px-3 py-2.5 font-bold text-right">Realisasi Bln Ini</th>
              <th class="px-3 py-2.5 font-bold text-right">Proyeksi &amp; Kuota Produksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle/40 text-on-surface">
            ${rows.map(function (item, idx) {
              var barWidth = Math.min(100, Math.round((item.daysOfCover / 60) * 100));
              return `
                <tr class="hover:bg-surface-container-low/50 transition-colors">
                  <td class="px-3 py-2.5">
                    <div class="font-bold text-on-surface">#${idx + 1} · ${esc(item.name)}</div>
                    <div class="text-[11px] text-on-surface-variant font-mono">${esc(item.sku)} · ${esc(item.division)}</div>
                  </td>
                  <td class="px-3 py-2.5 min-w-[170px]">
                    <div class="flex items-center justify-between gap-2 mb-1 font-mono text-[11px]">
                      <span class="font-bold ${item.belowRop ? 'text-rose-600' : 'text-on-surface'}">${window.ArbaUtils.formatNumber(item.stock)} unit</span>
                      <span class="${item.belowRop ? 'text-rose-600 font-bold' : 'text-primary font-semibold'}">~${item.daysOfCover} hari</span>
                    </div>
                    <div class="w-full bg-surface-container-high rounded-full h-1.5 overflow-hidden">
                      <div class="${item.belowRop ? 'bg-rose-600' : 'bg-primary'} h-full rounded-full" style="width:${barWidth}%;"></div>
                    </div>
                  </td>
                  <td class="px-3 py-2.5 text-right font-mono">
                    <div class="font-semibold text-on-surface">${item.turnoverRatio}x/bln</div>
                    <div class="text-[10px] text-on-surface-variant">${item.dailyDemand} unit/hr</div>
                  </td>
                  <td class="px-3 py-2.5 text-right font-mono font-bold text-primary whitespace-nowrap">
                    ${window.ArbaUtils.formatNumber(item.soldMonth)} unit
                  </td>
                  <td class="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                    <div class="font-bold ${item.productionNeeded > 1000 ? 'text-rose-600' : 'text-emerald-700'}">+${window.ArbaUtils.formatNumber(item.productionNeeded)} unit</div>
                    <div class="text-[10px] text-on-surface-variant">Est. ${window.ArbaUtils.formatNumber(item.forecastUnits)} unit</div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSlowMovingList(slowMoving) {
    var esc = window.ArbaUtils.escapeHtml;
    if (slowMoving.length === 0) {
      return `<div class="p-5 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-lg">Tidak ada inventaris konsinyasi lambat laku saat ini.</div>`;
    }
    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
        ${slowMoving.slice(0, 8).map(function (sm) {
          return `
            <div class="p-3 rounded-lg bg-surface-container-low/70 border border-border-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div class="min-w-0 flex-1">
                <div class="font-bold text-on-surface truncate">${esc(sm.outletName)} (${esc(sm.city)})</div>
                <div class="text-[11px] text-on-surface-variant">${esc(sm.productName)} · Terjual <b>${sm.soldQty}/${sm.consignedQty}</b> · Sisa <b>${sm.remainingQty} unit</b></div>
                <div class="text-[10px] text-rose-600 font-semibold mt-0.5">Mengendap ${sm.daysInOutlet} hari · PIC: ${esc(sm.salesRep)}</div>
              </div>
              <button
                type="button"
                class="btn-slow-moving-rotate px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-surface-container-lowest hover:bg-primary hover:text-white text-on-surface shrink-0 whitespace-nowrap cursor-pointer border border-border-subtle transition-colors"
                data-outlet="${esc(sm.outletName)}"
                data-product="${esc(sm.productName)}"
                data-sales="${esc(sm.salesRep)}"
                data-qty="${sm.remainingQty}"
              >
                Realokasi Stok
              </button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindEvents(container) {
    // Expand / Collapse All
    var btnToggleAll = container.querySelector('#btn-exec-toggle-all');
    if (btnToggleAll) {
      btnToggleAll.addEventListener('click', function () {
        var nextOpen = !(state.openSections.alerts && state.openSections.operations && state.openSections.planning);
        state.openSections.alerts = nextOpen;
        state.openSections.operations = nextOpen;
        state.openSections.planning = nextOpen;
        savePersistedUi(state);
        renderExecutiveDashboard(container);
      });
    }

    // Individual Fold Section Toggles
    container.querySelectorAll('.btn-exec-fold').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-section');
        if (!key) return;
        state.openSections[key] = !state.openSections[key];
        savePersistedUi(state);
        renderExecutiveDashboard(container);
      });
    });

    // Segmented Tab Switchers
    container.querySelectorAll('.btn-exec-alert-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeAlertTab = btn.getAttribute('data-tab') || 'rop';
        savePersistedUi(state);
        renderExecutiveDashboard(container);
      });
    });
    container.querySelectorAll('.btn-exec-ops-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeOpsTab = btn.getAttribute('data-tab') || 'stream';
        savePersistedUi(state);
        renderExecutiveDashboard(container);
      });
    });
    container.querySelectorAll('.btn-exec-plan-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activePlanTab = btn.getAttribute('data-tab') || 'forecast';
        savePersistedUi(state);
        renderExecutiveDashboard(container);
      });
    });

    // Interactive KPI Cards
    var kpiOutlets = container.querySelector('#kpi-exec-outlets');
    if (kpiOutlets) {
      kpiOutlets.addEventListener('click', function () {
        window.ArbaApp.navigate('b2b-crm-directory');
      });
    }
    var kpiSales = container.querySelector('#kpi-exec-sales');
    if (kpiSales) {
      kpiSales.addEventListener('click', function () {
        focusExecutiveSection('sec-exec-stream', 'sales');
      });
    }
    var kpiStock = container.querySelector('#kpi-exec-stock');
    if (kpiStock) {
      kpiStock.addEventListener('click', function () {
        focusExecutiveSection('sec-exec-rop-fefo', 'rop');
      });
    }

    // Inline Expandable Order Rows
    container.querySelectorAll('[data-expand-order]').forEach(function (row) {
      row.addEventListener('click', function () {
        var orderId = row.getAttribute('data-expand-order');
        state.expandedOrderIds[orderId] = !state.expandedOrderIds[orderId];
        renderExecutiveDashboard(container);
      });
    });

    // ROP Restock action
    container.querySelectorAll('.btn-orange-alarm-restock').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sku = btn.getAttribute('data-sku');
        var name = btn.getAttribute('data-name');
        if (window.ArbaStore.quickRestockFromAlarm) {
          window.ArbaStore.quickRestockFromAlarm(sku);
        } else {
          window.ArbaApp.navigate('inventory-stock-ledger');
          window.ArbaApp.showToast('Membuka Buku Besar Stok untuk PO Restock: ' + name, 'local_mall');
        }
      });
    });

    // Slow-Moving Consignment Reallocate
    container.querySelectorAll('.btn-slow-moving-rotate').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.ArbaAdvanced && typeof window.ArbaAdvanced.openConsignmentRebalancerModal === 'function') {
          window.ArbaAdvanced.openConsignmentRebalancerModal();
          return;
        }
        var outlet = btn.getAttribute('data-outlet');
        var prod = btn.getAttribute('data-product');
        var sales = btn.getAttribute('data-sales');
        var qty = btn.getAttribute('data-qty');
        window.ArbaStore.scheduleSalesVisit({
          outletId: 'AP-SLO-001',
          outletName: outlet,
          salesRep: sales,
          scheduledDate: 'Besok Pagi (Prioritas Rotasi)',
          purpose: 'Tarik & Rotasi Stok Konsinyasi Lambat Laku',
          notes: 'Tarik ' + qty + ' unit ' + prod + ' untuk dipindahkan ke apotek berkecepatan tinggi.'
        });
        window.ArbaApp.showToast(
          'Instruksi Rotasi Stok dikirim ke ' + sales + ': Tarik ' + qty + ' unit ' + prod + ' dari ' + outlet,
          'published_with_changes'
        );
      });
    });

    var btnOpenTarget = container.querySelector('#btn-open-sales-target-modal');
    if (btnOpenTarget) {
      btnOpenTarget.addEventListener('click', function () {
        openSalesTargetModal(null);
      });
    }
    container.querySelectorAll('.btn-edit-sales-target').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openSalesTargetModal(btn.getAttribute('data-rep-id'));
      });
    });

    // FEFO Expiry Alarm Action
    container.querySelectorAll('.btn-pink-alarm-notify').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var locType = btn.getAttribute('data-location-type');
        var outletId = btn.getAttribute('data-outlet-id');
        var sku = btn.getAttribute('data-sku');
        var batch = btn.getAttribute('data-batch');
        if (window.ArbaStore.resolveExpiryAlarm) {
          window.ArbaStore.resolveExpiryAlarm({
            locationType: locType,
            outletId: outletId,
            sku: sku,
            batch: batch
          });
        }
      });
    });

    // Export CSV
    var btnExcel = container.querySelector('#btn-export-excel');
    if (btnExcel) {
      btnExcel.addEventListener('click', function () {
        var appState = window.ArbaStore.getState();
        window.ArbaUtils.exportExecutiveReportToCsv(appState.orders, appState.products, appState.outlets);
        window.ArbaApp.showToast('Berhasil mengunduh Rekap Eksekutif Omset & Penjualan B2B (.CSV)', 'table_chart');
      });
    }

    // Download PDF Modal
    var btnPdf = container.querySelector('#btn-download-pdf');
    if (btnPdf) {
      btnPdf.addEventListener('click', function () {
        openPdfModal();
      });
    }

    // Go to Inventory from KPI 4 button
    var btnInventory = container.querySelector('#btn-goto-inventory');
    if (btnInventory) {
      btnInventory.addEventListener('click', function (e) {
        e.stopPropagation();
        window.ArbaApp.navigate('inventory-stock-ledger');
      });
    }

    // Churn Radar Schedule
    container.querySelectorAll('.btn-churn-schedule').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var oId = btn.getAttribute('data-outlet-id');
        var oName = btn.getAttribute('data-outlet-name');
        var sRep = btn.getAttribute('data-sales-rep');
        var days = btn.getAttribute('data-days');
        window.ArbaStore.scheduleSalesVisit({
          outletId: oId,
          outletName: oName,
          salesRep: sRep,
          scheduledDate: 'Besok 09:30 WIB',
          purpose: 'Retensi Apotek Dingin (Churn Alert)',
          notes: 'Sudah ' + days + ' hari tidak order. Tawarkan restock paket produk fast-moving.'
        });
      });
    });

    // Quick jump to CRM AR Aging & Inventory Returns
    var btnExecCrm = container.querySelector('#btn-exec-goto-crm-aging');
    if (btnExecCrm) {
      btnExecCrm.addEventListener('click', function () {
        window.ArbaApp.navigate('b2b-crm-directory');
      });
    }
    var btnExecRet = container.querySelector('#btn-exec-goto-returns');
    if (btnExecRet) {
      btnExecRet.addEventListener('click', function () {
        window.ArbaApp.navigate('inventory-stock-ledger');
        setTimeout(function () {
          if (window.ArbaViews && typeof window.ArbaViews.focusInventorySection === 'function') {
            window.ArbaViews.focusInventorySection('sec-inv-returns');
          }
        }, 60);
      });
    }

    // Stream search input
    var searchInput = container.querySelector('#input-stream-search');
    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        state.streamSearch = e.target.value;
        state.streamPage = 1;
        renderExecutiveDashboard(container);
        var inputNow = container.querySelector('#input-stream-search');
        if (inputNow) {
          inputNow.focus();
          inputNow.setSelectionRange(inputNow.value.length, inputNow.value.length);
        }
      });
    }

    // Stream status filters
    var btnAll = container.querySelector('#filter-stream-all');
    var btnSynced = container.querySelector('#filter-stream-synced');
    var btnPending = container.querySelector('#filter-stream-pending');
    if (btnAll) {
      btnAll.addEventListener('click', function () {
        state.streamFilter = 'ALL';
        state.streamPage = 1;
        renderExecutiveDashboard(container);
      });
    }
    if (btnSynced) {
      btnSynced.addEventListener('click', function () {
        state.streamFilter = 'SYNCED';
        state.streamPage = 1;
        renderExecutiveDashboard(container);
      });
    }
    if (btnPending) {
      btnPending.addEventListener('click', function () {
        state.streamFilter = 'PENDING';
        state.streamPage = 1;
        renderExecutiveDashboard(container);
      });
    }

    // Order inspect buttons
    container.querySelectorAll('.btn-inspect-order').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var orderId = btn.getAttribute('data-order-id');
        var orders = window.ArbaStore.getState().orders;
        var order = orders.find(function (o) { return o.id === orderId; });
        if (order) openDetailModal(order);
      });
    });

    // Ledger row jump buttons
    container.querySelectorAll('.btn-goto-ledger-row').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        window.ArbaApp.navigate('inventory-stock-ledger');
        setTimeout(function () {
          if (window.ArbaViews && typeof window.ArbaViews.focusInventorySection === 'function') {
            window.ArbaViews.focusInventorySection('sec-inv-ledger');
          }
        }, 60);
      });
    });

    // Stream Pagination buttons
    var prevBtn = container.querySelector('#btn-stream-prev');
    var nextBtn = container.querySelector('#btn-stream-next');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (state.streamPage > 1) {
          state.streamPage--;
          renderExecutiveDashboard(container);
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        state.streamPage++;
        renderExecutiveDashboard(container);
      });
    }
    container.querySelectorAll('.btn-stream-page').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.streamPage = Number(btn.getAttribute('data-page')) || 1;
        renderExecutiveDashboard(container);
      });
    });
  }

  // Deep-link auto-unfold API (used by KPI cards, cross-view links, and ArbaCopilot)
  function focusExecutiveSection(sectionId, tabOverride) {
    if (sectionId === 'sec-exec-churn-aging') {
      state.openSections.alerts = true;
      state.activeAlertTab = tabOverride || 'churn';
    } else if (sectionId === 'sec-exec-rop-fefo') {
      state.openSections.alerts = true;
      state.activeAlertTab = tabOverride || 'rop';
    } else if (sectionId === 'sec-exec-stream') {
      state.openSections.operations = true;
      state.activeOpsTab = tabOverride || 'stream';
    } else if (sectionId === 'sec-exec-planning') {
      state.openSections.planning = true;
      state.activePlanTab = tabOverride || 'forecast';
    }
    savePersistedUi(state);
    if (lastContainer && document.body.contains(lastContainer)) {
      renderExecutiveDashboard(lastContainer);
      setTimeout(function () {
        var targetId = sectionId === 'sec-exec-churn-aging' ? 'sec-exec-rop-fefo' : sectionId;
        var el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
    }
  }

  // Quick Detail Modal
  function openDetailModal(order) {
    var esc = window.ArbaUtils.escapeHtml;
    var modalHtml = `
      <div class="modal-dialog max-w-xl">
        <div class="modal-header">
          <div>
            <span class="font-code-table text-xs text-primary font-semibold">${esc(order.clientUuid)}</span>
            <h3 class="font-title-sm text-title-sm text-on-surface font-bold">${esc(order.outletName)}</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div class="modal-body">
          <div class="grid grid-cols-2 gap-2 p-3 bg-surface-container-low rounded-lg text-xs">
            <div>
              <span class="text-on-surface-variant">Sales Rep:</span>
              <p class="font-semibold text-on-surface">${esc(order.salesRep)} (${esc(order.salesRepId)})</p>
            </div>
            <div>
              <span class="text-on-surface-variant">Termin Pembayaran:</span>
              <p class="font-semibold text-on-surface">${esc(order.terms)}</p>
            </div>
            <div>
              <span class="text-on-surface-variant">Koordinat GPS Outlet:</span>
              <p class="font-mono text-on-surface">${esc(order.geofenceCoords)}</p>
            </div>
            <div>
              <span class="text-on-surface-variant">Total Nilai Faktur:</span>
              <p class="font-bold text-primary text-sm">${window.ArbaUtils.formatRupiah(order.totalAmount)}</p>
            </div>
          </div>

          <div>
            <h4 class="font-semibold text-xs uppercase tracking-wider text-on-surface-variant mb-2">
              Daftar SKU Herbal Dipesan
            </h4>
            <div class="divide-y divide-border-subtle/40 border border-border-subtle/40 rounded-lg overflow-hidden">
              ${order.items.map(function (it) {
                return `
                  <div class="p-2.5 flex items-center justify-between text-xs bg-surface-container-lowest">
                    <div>
                      <div class="font-semibold text-on-surface">${esc(it.name)}</div>
                      <div class="text-[11px] text-on-surface-variant font-mono">${esc(it.batch)} • ${esc(it.fefoPriority)}</div>
                    </div>
                    <div class="text-right">
                      <div class="font-bold text-on-surface">${it.quantity} unit</div>
                      <div class="text-[11px] text-on-surface-variant">${window.ArbaUtils.formatRupiah(it.subtotal)}</div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
            Tutup
          </button>
          <button onclick="window.ArbaApp.closeModal(); window.ArbaApp.navigate('order-approval-queue');" class="btn btn-primary" type="button">
            Buka di Antrean Otorisasi
          </button>
        </div>
      </div>
    `;
    window.ArbaApp.openModal(modalHtml);
  }

  // Executive Strategic PDF Report Modal
  function openPdfModal() {
    var outlets = window.ArbaStore.getState().outlets;
    var analytics = window.ArbaStore.getAnalytics();
    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[24px]">picture_as_pdf</span>
            <h3 class="modal-title">Laporan Strategis Eksekutif CV Arba'in Solo Raya</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div class="modal-body">
          <div class="p-4 bg-white rounded-xl border border-slate-200 text-slate-800 space-y-4">
            <div class="flex justify-between items-start border-b pb-3">
              <div>
                <h2 class="text-xl font-bold text-teal-800">CV ARBA'IN SURAKARTA</h2>
                <p class="text-xs text-slate-500">Pusat Distribusi Produk Herbal Solo Raya</p>
                <p class="text-xs text-slate-500">Periode: Maret 2026 (Kuartal I 2026)</p>
              </div>
              <div class="text-right text-xs">
                <p class="text-slate-500 mt-1">Dicetak: ${new Date().toLocaleDateString('id-ID')}</p>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
              <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <span class="text-[11px] text-slate-500 uppercase font-semibold">Total Omset</span>
                <div class="text-lg font-bold text-teal-700">${window.ArbaUtils.formatRupiah(analytics.revenueMonth)}</div>
                <span class="text-[10px] text-emerald-600 font-semibold">${analytics.revenuePct}% dari Target</span>
              </div>
              <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <span class="text-[11px] text-slate-500 uppercase font-semibold">Mitra B2B Aktif</span>
                <div class="text-lg font-bold text-slate-800">${analytics.totalOutlets} Outlet</div>
                <span class="text-[10px] text-slate-500">${outlets.length} Terdaftar</span>
              </div>
              <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <span class="text-[11px] text-slate-500 uppercase font-semibold">SKU Kritis</span>
                <div class="text-lg font-bold text-amber-600">${analytics.orangeStockAlarms.length + analytics.pinkExpiryAlarms.length}</div>
                <span class="text-[10px] text-slate-500">ROP &amp; Kedaluwarsa</span>
              </div>
            </div>

            <div class="pt-3 border-t text-xs text-slate-500 flex justify-between">
              <span>Disahkan oleh: Direktur Operasional CV Arba'in</span>
              <span>Tanda Tangan Elektronik Terverifikasi</span>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button onclick="window.ArbaApp.closeModal()" class="btn btn-outline" type="button">
            Tutup
          </button>
          <button onclick="window.print(); window.ArbaApp.closeModal();" class="btn btn-primary" type="button">
            <span class="material-symbols-outlined text-[16px]">print</span>
            <span>Cetak Lembar Laporan</span>
          </button>
        </div>
      </div>
    `;
    window.ArbaApp.openModal(modalHtml);
  }

  function openSalesTargetModal(initialRepId) {
    var appState = window.ArbaStore.getState();
    var team = appState.salesTeam || [];
    if (!team.length) {
      window.ArbaApp.showToast('Belum ada data tim sales yang tersedia.', 'warning');
      return;
    }
    var selected = team.find(function (s) { return s.id === initialRepId; }) || team[0];
    var esc = window.ArbaUtils.escapeHtml;

    var modalHtml = `
      <div class="modal-dialog max-w-xl">
        <div class="modal-header">
          <div class="flex items-start gap-2.5 flex-1 min-w-0">
            <span class="material-symbols-outlined text-primary text-[24px] shrink-0">track_changes</span>
            <div class="min-w-0">
              <h3 class="modal-title">Atur Target Sales Lapangan</h3>
              <p class="text-xs text-on-surface-variant mt-0.5">Ubah target kunjungan harian &amp; target omset bulanan per personel sales.</p>
            </div>
          </div>
          <button class="icon-btn shrink-0" type="button" onclick="window.ArbaApp.closeModal()" aria-label="Tutup">
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form id="form-sales-target" class="modal-body text-xs space-y-3">
          <div>
            <label for="st-rep-select" class="block font-semibold text-on-surface mb-1">Pilih Sales Rep *</label>
            <select id="st-rep-select" class="form-select w-full font-semibold">
              ${team.map(function (s) {
                return `<option value="${esc(s.id)}" ${s.id === selected.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.id)} — ${esc(s.area || 'Solo Raya')})</option>`;
              }).join('')}
            </select>
          </div>

          <div class="form-grid-2">
            <div>
              <label for="st-visit-target" class="block font-semibold text-on-surface mb-1">Target Kunjungan Harian (Outlet/Hari) *</label>
              <input id="st-visit-target" type="number" min="1" max="200" required value="${Number(selected.dailyVisitTarget) || 15}" class="form-input w-full font-mono font-bold" />
            </div>
            <div>
              <label for="st-revenue-target" class="block font-semibold text-on-surface mb-1">Target Omset Bulanan (IDR) *</label>
              <input id="st-revenue-target" type="number" min="0" step="500000" required value="${Number(selected.monthlyRevenueTarget) || 0}" class="form-input w-full font-mono font-bold" />
              <div id="st-revenue-preview" class="text-[11px] text-primary font-semibold mt-1">${window.ArbaUtils.formatRupiah(selected.monthlyRevenueTarget || 0)}</div>
            </div>
          </div>

          <div>
            <label for="st-area" class="block font-semibold text-on-surface mb-1">Rayon / Wilayah Tugas</label>
            <input id="st-area" type="text" value="${esc(selected.area || '')}" class="form-input w-full" placeholder="Contoh: Solo Tengah &amp; Laweyan" />
          </div>

          <div class="modal-footer" style="padding: 0.75rem 0 0 0; border-top: 1px solid var(--color-border-subtle);">
            <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="submit" class="btn btn-primary">
              <span class="material-symbols-outlined text-[16px]">save</span>
              <span>Simpan Target Sales</span>
            </button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    var repSelect = document.getElementById('st-rep-select');
    var visitInput = document.getElementById('st-visit-target');
    var revInput = document.getElementById('st-revenue-target');
    var revPreview = document.getElementById('st-revenue-preview');
    var areaInput = document.getElementById('st-area');

    if (revInput && revPreview) {
      revInput.addEventListener('input', function () {
        revPreview.textContent = window.ArbaUtils.formatRupiah(Number(revInput.value) || 0);
      });
    }

    if (repSelect) {
      repSelect.addEventListener('change', function () {
        var nextRep = (window.ArbaStore.getState().salesTeam || []).find(function (s) { return s.id === repSelect.value; });
        if (!nextRep) return;
        if (visitInput) visitInput.value = Number(nextRep.dailyVisitTarget) || 15;
        if (revInput) revInput.value = Number(nextRep.monthlyRevenueTarget) || 0;
        if (revPreview) revPreview.textContent = window.ArbaUtils.formatRupiah(nextRep.monthlyRevenueTarget || 0);
        if (areaInput) areaInput.value = nextRep.area || '';
      });
    }

    var form = document.getElementById('form-sales-target');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var updated = window.ArbaStore.updateSalesTarget(repSelect ? repSelect.value : selected.id, {
          dailyVisitTarget: Number(visitInput && visitInput.value) || 15,
          monthlyRevenueTarget: Number(revInput && revInput.value) || 0,
          area: areaInput ? areaInput.value.trim() : undefined
        });
        if (updated) {
          window.ArbaApp.closeModal();
        }
      });
    }
  }

  window.ArbaViews.renderExecutiveDashboard = renderExecutiveDashboard;
  window.ArbaViews.focusExecutiveSection = focusExecutiveSection;
})();
