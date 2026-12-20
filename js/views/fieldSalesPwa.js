/**
 * ArbaConnect ERP - Field Sales PWA Preview View
 * Features:
 * - Viewport Switcher: 390px Smartphone Frame vs Fullscreen layout
 * - Mobile Top Bar: Budi Santoso Profile, Network Status toggle (Online / Offline Queue)
 * - Step 1: Outdoor GPS Check-In (radius calculation & geofence verification) & Outlet Selector
 * - Step 2: Touch-friendly Product Order Catalog with big steppers (- and +) and category tabs
 * - Step 3: Payment terms & apoteker notes
 * - Sticky Bottom Checkout Bar (Total items & amount, submit button)
 * - 58mm Bluetooth Mobile Thermal Receipt Modal with WhatsApp sharing & print support
 */

(function () {
  'use strict';

  window.ArbaViews = window.ArbaViews || {};

  var state = {
    isPhoneFrame: false,
    activePwaTab: 'outlet',
    selectedOutletCode: 'AP-SLO-001',
    activeCategory: 'all',
    productSearch: '',
    cart: {
      'SKU-ARB-MDR500': 6,
      'SKU-ARB-HBT100': 4
    },
    selectedTerm: 'Konsinyasi (Titip Jual)',
    orderNotes: '',
    signatureDataUrl: null,
    shelfPhotoDataUrl: null,
    scannedQrBatches: [],
    isSubmitting: false,
    gpsCheckedIn: true,
    gpsDistance: 12,
    geofenceReason: '',
    checkinTime: '10:15 WIB',
    showEdDetails: false,
    showSlowDetails: false,
    showBagDetails: false,
    showRestockDetails: false,
    showAllOfflineQueue: false,
    soldAtOutletMap: {}
  };

  function formatQueueItemShort(q) {
    var p = (q && q.payload) || {};
    if (q && q.type === 'SUBMIT_ORDER' && p.order) {
      var ord = p.order;
      var totalQty = (ord.items || []).reduce(function (s, it) { return s + (Number(it.quantity) || 0); }, 0);
      return (ord.outletName || 'Outlet') + ' · ' + totalQty + ' unit';
    }
    if (q && q.type === 'SUBMIT_RETURN' && p.returnRecord) {
      var ret = p.returnRecord;
      return (ret.outletName || 'Outlet') + ' · Retur ' + (Number(ret.qty) || 0) + ' unit';
    }
    if (q && q.type === 'LOG_VISIT' && p.visitLog) {
      return (p.visitLog.outletName || 'Outlet') + ' · Kunjungan';
    }
    if (q && q.type === 'ADD_OUTLET' && p.outlet) {
      return (p.outlet.name || 'Outlet') + ' · Outlet baru';
    }
    if (q && q.type === 'RECORD_COLLECTION' && p.collection) {
      var col = p.collection;
      var amtTxt = window.ArbaUtils ? window.ArbaUtils.formatRupiah(col.amount || 0) : String(col.amount || 0);
      return (col.outletName || 'Outlet') + ' · Tagih ' + amtTxt;
    }
    return (q && (q.summary || ('#' + q.id))) || 'Transaksi lokal';
  }

  function renderFieldSalesPwa(container) {
    // Allow URL query override: ?pwa=full or ?pwa=phone
    var urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('pwa') === 'full') {
      state.isPhoneFrame = false;
    } else if (urlParams.get('pwa') === 'phone') {
      state.isPhoneFrame = true;
    }

    var appState = window.ArbaStore.getState();
    var products = appState.products;
    var outlets = appState.outlets;
    var isOnline = appState.isOnline;
    var offlineQueue = appState.offlineQueue;
    var selectedOutletId = appState.selectedOutletId;

    // Match initial outlet code from appState if not manually chosen
    if (selectedOutletId) {
      var matchOutlet = outlets.find(function (o) { return o.id === selectedOutletId || o.code === selectedOutletId; });
      if (matchOutlet && (!state.selectedOutletCode || state.selectedOutletCode === 'AP-SLO-001')) {
        state.selectedOutletCode = matchOutlet.code;
      }
    }

    var currentOutlet = outlets.find(function (o) { return o.code === state.selectedOutletCode; }) || outlets[0];

    // Sales rep aktif & progres harian (dihitung live dari log kunjungan)
    var salesTeam = appState.salesTeam || [];
    var isFieldSalesRole = appState.currentUser && appState.currentUser.role === 'field-sales';
    var currentRep = isFieldSalesRole
      ? (appState.currentUser.salesRepName || appState.currentUser.name)
      : (appState.currentSalesRep || 'Budi Santoso');
    var repInitials = currentRep.split(' ').map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
    var analytics = window.ArbaStore.getAnalytics();
    var repPerf = analytics.salesPerformance.find(function (s) { return s.name === currentRep; }) ||
      { visitsToday: 0, dailyVisitTarget: 0, ordersToday: 0, revenuePct: 0, revenueMonth: 0, monthlyRevenueTarget: 0 };

    // GPS check-in berlaku per outlet
    var isCheckedInHere = state.gpsCheckedIn && state.gpsOutletCode === currentOutlet.code;
    var isGeofenceOutOfRange = isCheckedInHere && Number(state.gpsDistance) > 200;

    // Smart Suggested Order berbasis histori & perputaran konsinyasi (Ide 3)
    var suggestedOrder = window.ArbaStore.getSuggestedOrderForOutlet
      ? window.ArbaStore.getSuggestedOrderForOutlet(currentOutlet.code)
      : null;

    // Riwayat order terakhir outlet (untuk fitur Repeat Order 1-tap)
    var lastOutletOrder = appState.orders.find(function (o) {
      return (o.outletId === currentOutlet.code || o.outletId === currentOutlet.id) && o.status !== 'REJECTED';
    });

    // Ringkasan konsinyasi, lambat laku, near-ED, piutang & manifest bawaan sales
    var consignmentItems = currentOutlet.consignmentItems || [];
    var consignmentSoldUnits = consignmentItems.reduce(function (s, c) { return s + (c.soldQty || 0); }, 0);
    var nearExpiryItems = consignmentItems.filter(function (c) { return c.nearExpiry; });
    var slowMovingItems = consignmentItems.filter(function (c) { return c.velocity === 'LAMA_TIDAK_LAKU'; });
    var hasDebt = (currentOutlet.creditUsed || 0) > 0;
    var hasSuggested = Boolean(suggestedOrder && suggestedOrder.items && suggestedOrder.items.length > 0);
    var soldConsignmentCount = consignmentItems.filter(function (ci) {
      return (ci.soldQty || 0) > 0 && products.some(function (p) { return p.sku === ci.sku && p.stock > 0; });
    }).length;
    var canRepeatRestock = soldConsignmentCount > 0 || Boolean(lastOutletOrder && lastOutletOrder.items && lastOutletOrder.items.length > 0);

    // Manifest Bawaan Sales (Anti-Fraud: Bawa Pagi vs Turun vs Sisa + Uang Ditarik)
    var activeLoad = (appState.salesLoadings || []).find(function (l) { return l.salesRep === currentRep; }) || null;
    var bagLoadedTotal = activeLoad ? (activeLoad.items || []).reduce(function (s, it) { return s + (Number(it.loadedQty) || 0); }, 0) : 0;
    var bagRemainingTotal = activeLoad ? (activeLoad.items || []).reduce(function (s, it) { return s + (Number(it.returnedQty) || 0); }, 0) : 0;
    var bagDiscrepancyTotal = activeLoad ? (activeLoad.items || []).reduce(function (s, it) { return s + (Number(it.discrepancy) || 0); }, 0) : 0;
    var bagCashCollected = activeLoad ? (Number(activeLoad.cashCollected) || 0) : 0;

    // Lini produk sales (Madu & Herbal vs Kosmetik & Perawatan)
    var repProfile = salesTeam.find(function (s) { return s.name === currentRep; });
    var repDivision = (repProfile && repProfile.division) || (isFieldSalesRole && appState.currentUser.division) || '';
    var isKosmetikLine = /Kosmetik/i.test(repDivision);
    var isHerbalLine = /Madu|Herbal/i.test(repDivision);

    function matchesRepLine(prod) {
      if (isKosmetikLine) return prod.category === 'Kosmetik Herbal' || prod.category === 'Minyak & Cairan';
      if (isHerbalLine) return prod.category !== 'Kosmetik Herbal';
      return true;
    }

    // Filter & prioritaskan produk: 1) Di Rak Toko, 2) Ada di Bawaan Sales, 3) Sesuai Lini
    var filteredProducts = products.filter(function (prod) {
      var onShelf = consignmentItems.some(function (c) { return c.sku === prod.sku; });
      var matchesCategory =
        state.activeCategory === 'all' ||
        (state.activeCategory === 'rak' && onShelf) ||
        (state.activeCategory === 'lini' && matchesRepLine(prod)) ||
        (state.activeCategory === 'madu' && prod.category === 'Madu Herbal') ||
        (state.activeCategory === 'kapsul' && prod.category === 'Kapsul Herbal') ||
        (state.activeCategory === 'minyak' && prod.category === 'Minyak & Cairan') ||
        (state.activeCategory === 'kosmetik' && prod.category === 'Kosmetik Herbal') ||
        (state.activeCategory === 'serbuk' && prod.category === 'Serbuk');

      var matchesSearch =
        prod.name.toLowerCase().indexOf(state.productSearch.toLowerCase()) !== -1 ||
        prod.sku.toLowerCase().indexOf(state.productSearch.toLowerCase()) !== -1;

      return matchesCategory && matchesSearch;
    }).sort(function (a, b) {
      var aShelf = consignmentItems.some(function (c) { return c.sku === a.sku; }) ? 4 : 0;
      var bShelf = consignmentItems.some(function (c) { return c.sku === b.sku; }) ? 4 : 0;
      var aBag = activeLoad && (activeLoad.items || []).some(function (li) { return li.sku === a.sku && li.returnedQty > 0; }) ? 2 : 0;
      var bBag = activeLoad && (activeLoad.items || []).some(function (li) { return li.sku === b.sku && li.returnedQty > 0; }) ? 2 : 0;
      var aLine = matchesRepLine(a) ? 1 : 0;
      var bLine = matchesRepLine(b) ? 1 : 0;
      return (bShelf + bBag + bLine) - (aShelf + aBag + aLine);
    });

    // Cart & Sold-at-Outlet totals
    var totalQuantity = Object.keys(state.cart).reduce(function (sum, sku) {
      return sum + (state.cart[sku] || 0);
    }, 0);

    var totalAmount = Object.keys(state.cart).reduce(function (sum, sku) {
      var prod = products.find(function (p) { return p.sku === sku; });
      var qty = state.cart[sku] || 0;
      return sum + (prod ? prod.unitPrice * qty : 0);
    }, 0);

    var totalSoldTracked = Object.keys(state.soldAtOutletMap).reduce(function (sum, sku) {
      return sum + (Number(state.soldAtOutletMap[sku]) || 0);
    }, 0);

    var totalSoldBillable = Object.keys(state.soldAtOutletMap).reduce(function (sum, sku) {
      var prod = products.find(function (p) { return p.sku === sku; });
      var sQty = Number(state.soldAtOutletMap[sku]) || 0;
      return sum + (prod ? prod.unitPrice * sQty : 0);
    }, 0);

    var isConsignmentTerm = /Konsinyasi/i.test(state.selectedTerm);

    // Validasi plafon kredit outlet (hanya untuk termin Jatuh Tempo non-Konsinyasi & non-COD)
    var isCreditTerm = /Net|Jatuh Tempo/i.test(state.selectedTerm);
    var overCredit = isCreditTerm && totalAmount > (currentOutlet.creditRemaining || 0);
    var isSuperAdminUser = appState.currentUser && appState.currentUser.role === 'super-admin';
    var canToggleFullscreen = isSuperAdminUser;
    var wrapperEl = document.querySelector('.app-wrapper');
    var isFullscreenMode = Boolean(wrapperEl && wrapperEl.classList.contains('pwa-mobile-only'));

    var html = `
      <div class="flex flex-col items-center w-full ${isFullscreenMode ? '' : 'pb-12'}">
        ${canToggleFullscreen && !isFullscreenMode ? `
          <!-- Viewport Control Bar (Super Admin Preview) -->
          <div class="w-full max-w-[420px] flex items-center justify-between mb-3 bg-surface-container-lowest p-2.5 rounded-xl border border-border-subtle/50 text-xs text-on-surface-variant">
            <div class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-primary text-[18px]">smartphone</span>
              <span class="font-semibold text-on-surface">Tampilan Mobile (420px)</span>
            </div>
            <button
              id="btn-viewport-full"
              class="px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors border-0 text-xs bg-primary text-white flex items-center gap-1"
              type="button"
            >
              <span class="material-symbols-outlined text-[14px]">fullscreen</span>
              <span>Layar Penuh</span>
            </button>
          </div>
        ` : ''}

        <!-- Field Sales Main Application Container -->
        <div
          id="field-sales-pwa-preview"
          class="w-full transition-all duration-200 max-w-[420px] bg-surface ${isFullscreenMode ? 'min-h-screen' : 'rounded-3xl border border-border-subtle/70 shadow-xl'}"
          style="max-width: 420px; overflow: clip;${isFullscreenMode ? ' min-height: 100dvh;' : ' border-radius: 28px;'}"
        >
          <!-- App Frame -->
          <div class="pwa-app-frame flex flex-col ${isFullscreenMode ? 'min-h-screen' : 'min-h-[680px] rounded-2xl'} bg-white text-slate-900 relative" style="position:relative; display:flex; flex-direction:column; background:#fff; min-height:${isFullscreenMode ? '100dvh' : '680px'};">
            <!-- Top Bar - Sales Profile & Sync Status -->
            <div class="bg-[#005c55] text-white px-4 py-3 sticky top-0 z-30 shadow-xs flex items-center justify-between gap-2" style="background:#005c55; color:#fff;">
              <button
                type="button"
                id="btn-pwa-top-profile"
                class="flex items-center gap-2.5 min-w-0 bg-transparent border-0 p-0 cursor-pointer"
                style="text-align:left; color:#fff;"
                title="Buka Akun & Profil"
              >
                <div class="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs text-white shrink-0" style="width:32px; height:32px; border-radius:50%; background:rgba(255,255,255,0.2); display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                  ${repInitials}
                </div>
                <div class="flex flex-col min-w-0">
                  ${isFieldSalesRole ? `
                    <span class="font-bold text-xs leading-tight text-white truncate">${currentRep}</span>
                    <span class="text-[11px] text-teal-100 font-medium truncate">${appState.currentUser.division || 'Sales Lapangan'}</span>
                  ` : `
                    <span class="font-bold text-xs leading-tight text-white truncate">${currentRep}</span>
                    <span class="text-[11px] text-teal-100 font-medium">Sales Lapangan · Solo Raya</span>
                  `}
                </div>
              </button>

              <div class="flex items-center gap-1.5 shrink-0">
                ${!isFieldSalesRole ? `
                  <select
                    id="pwa-rep-select"
                    aria-label="Pilih akun sales"
                    class="text-[11px] font-semibold cursor-pointer rounded-md border-0 px-1.5 py-1"
                    style="background:rgba(255,255,255,0.16); color:#fff; max-width:110px;"
                  >
                    ${salesTeam.map(function (s) {
                      return `<option value="${s.name}" style="color:#0f172a;" ${s.name === currentRep ? 'selected' : ''}>${s.name.split(' ')[0]}</option>`;
                    }).join('')}
                  </select>
                ` : ''}

                <!-- Network Sync Status Indicator Button -->
                <button
                  id="btn-pwa-online-toggle"
                  title="Status Koneksi & Sinkronisasi Data"
                  class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors border-0 ${
                    isOnline
                      ? 'bg-white/15 text-white hover:bg-white/25'
                      : 'bg-amber-400 text-slate-950 font-bold'
                  }"
                  style="${isOnline ? 'background:rgba(255,255,255,0.18); color:#fff;' : 'background:#fbbf24; color:#0f172a;'}"
                  type="button"
                >
                  <span
                    class="w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-300' : 'bg-amber-950'}"
                    style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${isOnline ? '#6ee7b7' : '#451a03'};"
                  ></span>
                  <span>${isOnline ? 'Tersinkron' : 'Lokal'}</span>
                  ${!isOnline && offlineQueue.length > 0 ? `
                    <span class="ml-0.5 px-1 bg-amber-900 text-amber-200 text-[10px] rounded">
                      ${offlineQueue.length}
                    </span>
                  ` : ''}
                </button>
                ${isFullscreenMode && isSuperAdminUser ? `
                  <button
                    id="btn-pwa-exit-fullscreen"
                    type="button"
                    title="Keluar Layar Penuh"
                    class="flex items-center justify-center p-1.5 rounded-lg cursor-pointer border-0"
                    style="background:rgba(255,255,255,0.18); color:#fff;"
                  >
                    <span class="material-symbols-outlined text-[16px]">fullscreen_exit</span>
                  </button>
                ` : ''}
              </div>
            </div>

            ${(state.activePwaTab === 'outlet' || state.activePwaTab === 'order') ? `
              <!-- Daily Target Progress Strip (live dari log kunjungan) -->
              <div class="pwa-kpi-strip" style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); background:#e6f4f2; color:#004d47; padding:0.4rem 0.5rem; border-bottom:1px solid #cce7e3; text-align:center;">
                <div class="flex flex-col items-center justify-center px-1" style="border-right:1px solid #cce7e3;">
                  <span class="text-[10px] font-medium leading-tight" style="color:#0f766e;">Kunjungan</span>
                  <b class="text-xs font-mono leading-tight mt-0.5">${repPerf.visitsToday}/${repPerf.dailyVisitTarget}</b>
                </div>
                <div class="flex flex-col items-center justify-center px-1" style="border-right:1px solid #cce7e3;">
                  <span class="text-[10px] font-medium leading-tight" style="color:#0f766e;">Order</span>
                  <b class="text-xs font-mono leading-tight mt-0.5">${repPerf.ordersToday}</b>
                </div>
                <div class="flex flex-col items-center justify-center px-1">
                  <span class="inline-flex items-center justify-center gap-0.5 text-[10px] font-medium leading-tight" style="color:#0f766e;">
                    <span>Omset Bln</span>
                    ${window.ArbaApp && window.ArbaApp.infoBtn ? window.ArbaApp.infoBtn('Omset bulan ini: ' + window.ArbaUtils.formatRupiah(repPerf.revenueMonth || 0) + ' dari target ' + window.ArbaUtils.formatRupiah(repPerf.monthlyRevenueTarget || 0) + '.', 'Informasi omset bulanan') : ''}
                  </span>
                  <b class="text-xs font-mono leading-tight mt-0.5">${repPerf.revenuePct}%</b>
                </div>
              </div>

              <!-- Bawaan Saya & Uang Ditarik Hari Ini (Kontrol Anti-Fraud Gudang vs Lapangan) -->
              ${activeLoad ? `
                <div style="background:${bagDiscrepancyTotal > 0 ? '#fff1f2' : '#f8fafc'}; border-bottom:1px solid ${bagDiscrepancyTotal > 0 ? '#fecdd3' : '#e2e8f0'};">
                  <button
                    type="button"
                    id="btn-pwa-toggle-bag"
                    aria-expanded="${state.showBagDetails ? 'true' : 'false'}"
                    class="w-full px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] cursor-pointer border-0 bg-transparent"
                    style="width:100%; color:${bagDiscrepancyTotal > 0 ? '#9f1239' : '#334155'}; text-align:left;"
                  >
                    <span class="flex items-center gap-1.5 min-w-0">
                      <span class="material-symbols-outlined text-[14px] shrink-0" style="color:${bagDiscrepancyTotal > 0 ? '#be123c' : '#005c55'};" aria-hidden="true">local_shipping</span>
                      <span class="truncate">Bawaan: <b class="font-mono">${bagRemainingTotal}/${bagLoadedTotal}</b> sisa${bagDiscrepancyTotal > 0 ? ' · <b style="color:#be123c;">Selisih ' + bagDiscrepancyTotal + '</b>' : ''}</span>
                    </span>
                    <span class="flex items-center gap-1 shrink-0 font-mono">
                      <span>Uang: <b>${window.ArbaUtils.formatRupiah(bagCashCollected)}</b></span>
                      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">${state.showBagDetails ? 'expand_less' : 'expand_more'}</span>
                    </span>
                  </button>
                  ${state.showBagDetails ? `
                    <div class="px-4 pb-2.5 pt-1 space-y-1 text-[10px]" style="border-top:1px solid #e2e8f0; background:#fff;">
                      ${(activeLoad.items || []).map(function (li) {
                        return `
                          <div class="flex items-center justify-between gap-2">
                            <span class="truncate text-slate-800 font-medium">${window.ArbaUtils.escapeHtml(li.name)}</span>
                            <span class="font-mono shrink-0 text-slate-600">
                              Bawa ${li.loadedQty} · Turun ${li.droppedQty} · <b style="color:${li.returnedQty === 0 ? '#b45309' : '#005c55'};">Sisa ${li.returnedQty}</b>${li.discrepancy > 0 ? ' <b style="color:#be123c;">(Selisih ' + li.discrepancy + ')</b>' : ''}
                            </span>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  ` : ''}
                </div>
              ` : `
                <div class="px-4 py-1 text-[10px] flex items-center justify-between" style="background:#f8fafc; border-bottom:1px solid #e2e8f0; color:#64748b;">
                  <span>Bawaan pagi belum dicatat gudang</span>
                  ${repDivision ? `<span class="font-semibold">${window.ArbaUtils.escapeHtml(repDivision)}</span>` : ''}
                </div>
              `}
            ` : ''}

            <!-- Single Offline & Sync Progress Banner -->
            ${(!isOnline || offlineQueue.length > 0 || state.syncBannerMessage) ? `
              <div id="pwa-sync-banner" class="px-3.5 py-2.5 text-xs" style="${
                state.syncBannerPhase === 'success'
                  ? 'background:#ecfdf5; border-bottom:1px solid #6ee7b7; color:#065f46;'
                  : state.syncBannerPhase === 'error'
                  ? 'background:#fff1f2; border-bottom:1px solid #fda4af; color:#9f1239;'
                  : state.syncBannerPhase === 'syncing'
                  ? 'background:#f0fdfa; border-bottom:1px solid #5eead4; color:#0f766e;'
                  : 'background:#fffbeb; border-bottom:1px solid #fde68a; color:#78350f;'
              } padding:0.6rem 0.9rem; position:relative; z-index:10;">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 font-bold text-[11px]">
                    <span class="material-symbols-outlined text-[16px]">${
                      state.syncBannerPhase === 'success' ? 'cloud_done'
                      : state.syncBannerPhase === 'syncing' ? 'sync'
                      : state.syncBannerPhase === 'error' ? 'sync_problem'
                      : 'cloud_off'
                    }</span>
                    <span>${
                      state.syncBannerPhase === 'syncing'
                        ? 'Menyinkronkan ke Pusat...'
                        : state.syncBannerPhase === 'success'
                        ? 'Sinkronisasi Sukses!'
                        : (!isOnline
                          ? `Mode Offline (${offlineQueue.length} antrean lokal)`
                          : `${offlineQueue.length} Antrean Lokal Menunggu Kirim`)
                    }</span>
                  </div>
                  ${state.syncBannerPhase !== 'success' ? `
                    <button
                      type="button"
                      id="btn-pwa-sync-now"
                      ${state.isManualSyncing ? 'disabled' : ''}
                      class="px-2.5 py-1 rounded-md text-[10px] font-bold cursor-pointer border-0 disabled:opacity-60"
                      style="background:#005c55; color:#fff; border-radius:6px; padding:0.3rem 0.65rem; position:relative; z-index:12; pointer-events:auto;"
                    >
                      ${state.isManualSyncing ? 'Mengirim...' : `Kirim ke Pusat (${offlineQueue.length})`}
                    </button>
                  ` : ''}
                </div>
                ${state.syncBannerPhase === 'syncing' || state.syncBannerPhase === 'success' ? `
                  <div style="width:100%; height:4px; background:rgba(15,118,110,0.16); border-radius:999px; overflow:hidden; margin-top:6px;">
                    <div style="height:100%; width:${state.syncBannerPhase === 'success' ? '100%' : '65%'}; background:#0f766e; border-radius:999px; transition:width 0.3s ease;"></div>
                  </div>
                ` : ''}
                ${state.syncBannerMessage ? `
                  <div class="mt-1 text-[10px] font-medium">${window.ArbaUtils.escapeHtml(state.syncBannerMessage)}</div>
                ` : offlineQueue.length > 0 ? `
                  <div class="mt-1.5 text-[10px] space-y-0.5" style="color:#92400e;">
                    ${(state.showAllOfflineQueue ? offlineQueue : offlineQueue.slice(0, 3)).map(function (q) {
                      return `<div class="truncate">&bull; ${window.ArbaUtils.escapeHtml(formatQueueItemShort(q))}</div>`;
                    }).join('')}
                    ${offlineQueue.length > 3 ? `
                      <button
                        type="button"
                        id="btn-pwa-toggle-queue"
                        aria-expanded="${state.showAllOfflineQueue ? 'true' : 'false'}"
                        class="mt-0.5 text-[10px] font-bold bg-transparent border-0 p-0 cursor-pointer"
                        style="color:#78350f; text-decoration:underline;"
                      >
                        ${state.showAllOfflineQueue ? 'Sembunyikan' : '+' + (offlineQueue.length - 3) + ' lainnya'}
                      </button>
                    ` : ''}
                  </div>
                ` : ''}
              </div>
            ` : ''}

            <!-- Main App Body -->
            <div class="pwa-app-body flex-1 p-3.5 space-y-3" style="flex:1 1 auto; padding:0.875rem;">
              ${state.activePwaTab === 'mitra' ? `
                <div id="pwa-mitra-mount"></div>
              ` : state.activePwaTab === 'akun' ? `
                <div id="pwa-akun-mount"></div>
              ` : state.activePwaTab === 'outlet' ? `
              <!-- Tab 1: Outdoor GPS Check-In & Outlet Card -->
              <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2.5 mb-3" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:0.75rem;">
                <div class="flex items-center justify-between mb-2">
                  <label for="pwa-outlet-select" class="text-[11px] uppercase tracking-wider font-bold text-slate-600">
                    Target Outlet Mitra
                  </label>
                  <!-- 1-Tap GPS Geofence Check-in Button -->
                  <button
                    type="button"
                    id="btn-gps-checkin"
                    class="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors border-0 ${
                      isGeofenceOutOfRange
                        ? 'bg-rose-100 text-rose-800'
                        : isCheckedInHere
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }"
                    style="background:${isGeofenceOutOfRange ? '#ffe4e6' : (isCheckedInHere ? '#d1fae5' : '#fef3c7')}; color:${isGeofenceOutOfRange ? '#9f1239' : (isCheckedInHere ? '#065f46' : '#92400e')};"
                  >
                    <span class="material-symbols-outlined text-[14px]">
                      ${isGeofenceOutOfRange ? 'wrong_location' : (isCheckedInHere ? 'pin_drop' : 'location_searching')}
                    </span>
                    <span>${isGeofenceOutOfRange ? `Luar Radius (${state.gpsDistance}m > 200m)` : (isCheckedInHere ? `GPS Valid (${state.gpsDistance}m)` : 'Check-in Lokasi')}</span>
                  </button>
                </div>

                ${isGeofenceOutOfRange ? `
                  <div class="p-2 rounded-lg text-[11px] space-y-1.5 mb-2" style="background:#fff1f2; border:1px solid #fda4af; color:#9f1239;">
                    <div class="font-bold flex items-center gap-1">
                      <span class="material-symbols-outlined text-[14px]">gpp_maybe</span>
                      <span>Peringatan Geofence Ketat (&gt; 200m dari Titik Apotek)</span>
                    </div>
                    <div class="text-[10px]">Aktivitas ini akan ditandai otomatis di Audit Log Pusat. Isi alasan singkat di bawah:</div>
                    <input
                      id="pwa-geofence-reason"
                      type="text"
                      value="${window.ArbaUtils.escapeHtml(state.geofenceReason || '')}"
                      placeholder="Contoh: Parkir di luar ruko / Apotek pindah alamat..."
                      class="w-full px-2 py-1 rounded bg-white text-slate-900 text-[11px] border border-rose-300"
                      style="width:100%; border:1px solid #fda4af;"
                    />
                  </div>
                ` : ''}

                <!-- Outlet Selector Dropdown + Quick Add Unlisted Outlet -->
                <div class="flex items-center gap-1.5 mb-2">
                  <select
                    id="pwa-outlet-select"
                    aria-label="Pilih Outlet Mitra"
                    class="flex-1 min-w-0 bg-white p-2.5 rounded-lg text-xs font-semibold text-slate-900 border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#005c55] cursor-pointer"
                    style="border:1px solid #e2e8f0; min-width:0;"
                  >
                    ${outlets.map(function (o) {
                      return `
                        <option value="${o.code}" ${o.code === state.selectedOutletCode ? 'selected' : ''}>
                          ${o.name} (${o.cityName})
                        </option>
                      `;
                    }).join('')}
                  </select>
                  <button
                    type="button"
                    id="btn-pwa-quick-add-outlet"
                    title="Tambah toko / apotek baru di lokasi saat ini"
                    class="px-2.5 py-2.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 flex items-center gap-1 whitespace-nowrap"
                    style="background:#fff; color:#005c55; border:1px solid #99f6e4;"
                  >
                    <span class="material-symbols-outlined text-[15px]" aria-hidden="true">add_business</span>
                    <span>+ Baru</span>
                  </button>
                </div>

                <!-- Outlet Metadata & Status Konsinyasi -->
                <div class="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1.5 border-t border-slate-200/60" style="border-top:1px solid #e2e8f0; padding-top:0.35rem;">
                  <div class="min-w-0">
                    <div class="text-[10px] text-slate-500">PIC</div>
                    <div class="font-semibold text-slate-800 truncate">${window.ArbaUtils.escapeHtml(currentOutlet.picName)}</div>
                    <div class="text-[10px] font-semibold text-teal-800">${window.ArbaUtils.escapeHtml(currentOutlet.terms)}</div>
                  </div>
                  <div class="text-right">
                    <span class="text-[10px] text-slate-500 block">Tagihan</span>
                    <span class="font-bold text-emerald-700 text-xs">
                      ${window.ArbaUtils.formatRupiah(currentOutlet.consignmentBillableAmount || 0)}
                    </span>
                  </div>
                </div>

                <!-- Peta Lokasi Nyata Geofence GPS Apotek Target (Leaflet + OpenStreetMap) -->
                ${(function () {
                  var coords = window.ArbaStore.getOutletCoordinates ? window.ArbaStore.getOutletCoordinates(currentOutlet) : { lat: currentOutlet.lat || -7.5682, lng: currentOutlet.lng || 110.8091 };
                  var gmapsUrl = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(coords.lat + ',' + coords.lng) + '&travelmode=driving';
                  return `
                    <div class="rounded-lg overflow-hidden border border-slate-200 bg-white mt-1.5" style="border:1px solid #cbd5e1; border-radius:10px;">
                      <div class="px-2.5 py-1.5 flex items-center justify-between text-[10px] bg-slate-100 border-b border-slate-200" style="background:#f1f5f9; border-bottom:1px solid #e2e8f0;">
                        <span class="font-bold text-slate-700 flex items-center gap-1">
                          <span class="material-symbols-outlined text-[13px] text-teal-700">my_location</span>
                          <span>Titik GPS: <b class="font-mono">${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}</b></span>
                        </span>
                        <div class="flex items-center gap-2">
                          <button type="button" id="btn-pwa-sim-out-radius" class="font-bold text-rose-700 hover:underline border-0 bg-transparent cursor-pointer p-0 text-[10px]" title="Simulasi Check-in di luar radius 200m">
                            Uji &gt;200m
                          </button>
                          <a href="${gmapsUrl}" target="_blank" rel="noreferrer" class="font-bold text-teal-800 hover:underline flex items-center gap-0.5" style="color:#005c55;">
                            <span class="material-symbols-outlined text-[13px]">directions</span>
                            <span>Navigasi</span>
                          </a>
                        </div>
                      </div>
                      <div
                        id="pwa-checkin-leaflet-map"
                        data-lat="${coords.lat}"
                        data-lng="${coords.lng}"
                        data-name="${window.ArbaUtils.escapeHtml(currentOutlet.name)}"
                        data-addr="${window.ArbaUtils.escapeHtml(currentOutlet.address + ', ' + currentOutlet.cityName)}"
                        style="width:100%; height:130px; z-index:1; background:#e2e8f0;"
                      ></div>
                    </div>
                  `;
                })()}

                <!-- 1. Ringkasan Konsinyasi, Piutang & Near-ED (Ringkas & Expandable) -->
                ${(consignmentItems.length > 0 || hasDebt) ? `
                  <div class="rounded-lg overflow-hidden bg-white" style="border:1px solid #e2e8f0; border-radius:10px; background:#fff; margin-top:0.5rem;">
                    ${consignmentItems.length > 0 ? `
                      <div class="px-3 py-2 flex items-center justify-between text-[11px]" style="color:#475569;">
                        <span>Titipan <b class="font-mono" style="color:#0f172a;">${currentOutlet.consignmentTotalUnits || 0}</b> unit</span>
                        <span>Laku <b class="font-mono" style="color:#0f172a;">${consignmentSoldUnits}</b> unit</span>
                      </div>
                    ` : ''}
                    ${hasDebt ? `
                      <div class="px-3 py-1.5 flex items-center justify-between text-[11px]" style="border-top:${consignmentItems.length > 0 ? '1px solid #f1f5f9' : '0'}; color:#92400e; background:#fffbeb;">
                        <span>Piutang aktif</span>
                        <b class="font-mono">${window.ArbaUtils.formatRupiah(currentOutlet.creditUsed)}</b>
                      </div>
                    ` : ''}
                    ${slowMovingItems.length > 0 ? `
                      <button
                        type="button"
                        id="btn-pwa-toggle-slow-details"
                        aria-expanded="${state.showSlowDetails ? 'true' : 'false'}"
                        class="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold cursor-pointer border-0"
                        style="width:100%; border-top:1px solid #fde68a; background:#fffbeb; color:#92400e; text-align:left;"
                      >
                        <span class="flex items-center gap-1.5 min-w-0">
                          <span class="material-symbols-outlined text-[14px] shrink-0" aria-hidden="true">hourglass_bottom</span>
                          <span class="truncate">${slowMovingItems.length} item lambat laku di rak</span>
                        </span>
                        <span class="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">${state.showSlowDetails ? 'expand_less' : 'expand_more'}</span>
                      </button>
                      ${state.showSlowDetails ? `
                        <div class="px-3 py-2 space-y-1 text-[11px]" style="background:#fffdf5; border-top:1px solid #fef3c7;">
                          ${slowMovingItems.map(function (c) {
                            return `
                              <div class="flex items-center justify-between gap-2">
                                <span class="truncate" style="color:#0f172a;">${window.ArbaUtils.escapeHtml(c.name)} <span style="color:#64748b;">(sisa ${c.remainingQty})</span></span>
                                <span class="font-mono text-[10px] shrink-0" style="color:#b45309;">${c.daysInOutlet || '-'} hr</span>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      ` : ''}
                    ` : ''}
                    ${nearExpiryItems.length > 0 ? `
                      <button
                        type="button"
                        id="btn-pwa-toggle-ed-details"
                        aria-expanded="${state.showEdDetails ? 'true' : 'false'}"
                        class="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold cursor-pointer border-0"
                        style="width:100%; border-top:1px solid #fecdd3; background:#fff1f2; color:#9f1239; text-align:left;"
                      >
                        <span class="flex items-center gap-1.5 min-w-0">
                          <span class="material-symbols-outlined text-[14px] shrink-0" aria-hidden="true">event_busy</span>
                          <span class="truncate">${nearExpiryItems.length} item mendekati ED${nearExpiryItems.length === 1 ? ' · ' + window.ArbaUtils.escapeHtml(nearExpiryItems[0].expiry) : ''}</span>
                        </span>
                        <span class="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">${state.showEdDetails ? 'expand_less' : 'expand_more'}</span>
                      </button>
                      ${state.showEdDetails ? `
                        <div class="px-3 py-2 space-y-1 text-[11px]" style="background:#fffafb; border-top:1px solid #ffe4e6;">
                          ${nearExpiryItems.map(function (c) {
                            return `
                              <div class="flex items-center justify-between gap-2">
                                <span class="truncate" style="color:#0f172a;">${window.ArbaUtils.escapeHtml(c.name)} <span style="color:#64748b;">(${c.remainingQty})</span></span>
                                <span class="font-mono text-[10px] shrink-0" style="color:#be123c;">${window.ArbaUtils.escapeHtml(c.expiry)}</span>
                              </div>
                            `;
                          }).join('')}
                          <div class="pt-1 flex justify-end">
                            <button
                              type="button"
                              id="btn-pwa-ed-return"
                              class="text-[11px] font-semibold bg-transparent border-0 cursor-pointer p-0"
                              style="color:#be123c;"
                            >
                              Tarik via Retur &rarr;
                            </button>
                          </div>
                        </div>
                      ` : ''}
                    ` : ''}
                  </div>
                ` : ''}

                <!-- 2. Aksi Outlet Terpadu (4 Tombol Bersih & Seragam) -->
                <div class="grid grid-cols-4 gap-1.5" style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:0.375rem; margin-top:0.5rem;">
                  <button
                    type="button"
                    id="btn-pwa-visit-only"
                    class="flex flex-col items-center justify-center gap-1 py-2 px-1 text-[11px] font-semibold cursor-pointer"
                    style="background:#fff; color:#334155; border:1px solid #e2e8f0; border-radius:10px; min-height:54px;"
                  >
                    <span class="material-symbols-outlined text-[18px]" style="color:#475569;" aria-hidden="true">where_to_vote</span>
                    <span class="truncate">Kunjungan</span>
                  </button>
                  <button
                    type="button"
                    id="btn-pwa-return-modal"
                    aria-label="${nearExpiryItems.length > 0 ? 'Retur (' + nearExpiryItems.length + ' item mendekati ED)' : 'Retur'}"
                    class="flex flex-col items-center justify-center gap-1 py-2 px-1 text-[11px] font-semibold cursor-pointer relative"
                    style="background:#fff; color:#334155; border:1px solid ${nearExpiryItems.length > 0 ? '#fecdd3' : '#e2e8f0'}; border-radius:10px; min-height:54px; position:relative;"
                  >
                    ${nearExpiryItems.length > 0 ? `<span aria-hidden="true" style="position:absolute; top:6px; right:8px; width:7px; height:7px; border-radius:50%; background:#e11d48;"></span>` : ''}
                    <span class="material-symbols-outlined text-[18px]" style="color:${nearExpiryItems.length > 0 ? '#be123c' : '#475569'};" aria-hidden="true">assignment_return</span>
                    <span class="truncate">Retur</span>
                  </button>
                  <button
                    type="button"
                    id="btn-pwa-collection-modal"
                    aria-label="${hasDebt ? 'Tagih piutang aktif' : 'Tagih'}"
                    class="flex flex-col items-center justify-center gap-1 py-2 px-1 text-[11px] font-semibold cursor-pointer relative"
                    style="background:#fff; color:#334155; border:1px solid ${hasDebt ? '#fde68a' : '#e2e8f0'}; border-radius:10px; min-height:54px; position:relative;"
                  >
                    ${hasDebt ? `<span aria-hidden="true" style="position:absolute; top:6px; right:8px; width:7px; height:7px; border-radius:50%; background:#d97706;"></span>` : ''}
                    <span class="material-symbols-outlined text-[18px]" style="color:${hasDebt ? '#b45309' : '#475569'};" aria-hidden="true">payments</span>
                    <span class="truncate">Tagih</span>
                  </button>
                  <button
                    type="button"
                    id="btn-pwa-tsp-route"
                    class="flex flex-col items-center justify-center gap-1 py-2 px-1 text-[11px] font-semibold cursor-pointer"
                    style="background:#fff; color:#334155; border:1px solid #e2e8f0; border-radius:10px; min-height:54px;"
                  >
                    <span class="material-symbols-outlined text-[18px]" style="color:#475569;" aria-hidden="true">route</span>
                    <span class="truncate">Rute</span>
                  </button>
                </div>

                <!-- 3. Satu Strip Restock Terpadu (Menggabungkan Restock & Saran Order) -->
                ${hasSuggested ? `
                  <div class="rounded-lg overflow-hidden" style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:10px; margin-top:0.5rem;">
                    <div class="px-3 py-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        id="btn-pwa-toggle-restock-details"
                        aria-expanded="${state.showRestockDetails ? 'true' : 'false'}"
                        class="flex items-center gap-1.5 min-w-0 flex-1 bg-transparent border-0 cursor-pointer p-0"
                        style="text-align:left;"
                      >
                        <div class="min-w-0">
                          <div class="text-[11px] font-bold flex items-center gap-1" style="color:#0f766e;">
                            <span>Saran restock</span>
                            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">${state.showRestockDetails ? 'expand_less' : 'expand_more'}</span>
                          </div>
                          <div class="text-[10px] font-mono" style="color:#115e59;">
                            ${suggestedOrder.items.length} SKU · ${window.ArbaUtils.formatRupiah(suggestedOrder.totalEstimated)}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        id="btn-pwa-apply-suggested"
                        class="px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border-0 shrink-0 whitespace-nowrap"
                        style="background:#005c55; color:#fff; border-radius:8px;"
                      >
                        Isi Order
                      </button>
                    </div>
                    ${state.showRestockDetails ? `
                      <div class="px-3 py-2 flex flex-wrap gap-1" style="border-top:1px solid #ccfbf1; background:#ffffff;">
                        ${suggestedOrder.items.map(function (it) {
                          return `<span class="px-2 py-0.5 rounded text-[10px] font-medium" style="background:#f8fafc; border:1px solid #e2e8f0; color:#0f172a;">${window.ArbaUtils.escapeHtml(it.name.split(' ').slice(0, 2).join(' '))} <b>&times;${it.suggestedQty}</b></span>`;
                        }).join('')}
                      </div>
                    ` : ''}
                  </div>
                ` : canRepeatRestock ? `
                  <div class="rounded-lg px-3 py-2 flex items-center justify-between gap-2" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; margin-top:0.5rem;">
                    <div class="min-w-0">
                      <div class="text-[11px] font-bold" style="color:#0f172a;">Restock ulang</div>
                      <div class="text-[10px]" style="color:#64748b;">
                        ${soldConsignmentCount > 0 ? soldConsignmentCount + ' SKU terjual' : 'Sesuai order terakhir'}
                      </div>
                    </div>
                    <button
                      type="button"
                      id="btn-pwa-repeat-order"
                      class="px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border-0 shrink-0 whitespace-nowrap"
                      style="background:#005c55; color:#fff; border-radius:8px;"
                    >
                      Isi Order
                    </button>
                  </div>
                ` : ''}
              </div>
              ` : `
              <!-- Tab 2: Cek Rak & Isi Ulang Konsinyasi -->
              <div class="space-y-2 mb-3">
                <div class="flex items-center justify-between gap-2 mb-1.5">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="text-xs font-bold text-slate-800 uppercase tracking-wider whitespace-nowrap">
                      Cek Rak &amp; Isi Ulang
                    </span>
                    ${repDivision ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold truncate" style="background:#f0fdfa; color:#0f766e; border:1px solid #99f6e4;">${window.ArbaUtils.escapeHtml(repDivision)}</span>` : ''}
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      id="btn-pwa-scan-qr"
                      class="px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer border-0 whitespace-nowrap"
                      style="background:#005c55; color:#ffffff;"
                    >
                      <span class="material-symbols-outlined text-[14px]">qr_code_scanner</span>
                      <span>Scan QR</span>
                    </button>
                    <span class="text-[11px] text-teal-800 font-semibold whitespace-nowrap" style="color:#005c55;">
                      ${totalQuantity} unit
                    </span>
                  </div>
                </div>

                <!-- Quick Category & Division Filter Bar -->
                <div class="flex items-center gap-1 overflow-x-auto pb-1 text-xs mb-2">
                  ${[
                    { id: 'all', label: 'Semua' },
                    consignmentItems.length > 0 ? { id: 'rak', label: 'Di Rak (' + consignmentItems.length + ')' } : null,
                    (isKosmetikLine || isHerbalLine) ? { id: 'lini', label: 'Lini Saya' } : null,
                    { id: 'madu', label: 'Madu' },
                    { id: 'kapsul', label: 'Kapsul' },
                    { id: 'minyak', label: 'Minyak' },
                    { id: 'kosmetik', label: 'Kosmetik' }
                  ].filter(Boolean).map(function (cat) {
                    var isCatActive = state.activeCategory === cat.id;
                    return `
                      <button
                        class="btn-pwa-cat px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap border-0 ${
                          isCatActive
                            ? 'bg-slate-900 text-white font-semibold'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }"
                        style="${isCatActive ? 'background:#0f172a; color:#fff;' : 'background:#f1f5f9; color:#475569;'}"
                        data-cat="${cat.id}"
                        type="button"
                      >
                        ${cat.label}
                      </button>
                    `;
                  }).join('')}
                </div>

                <!-- Quick Search -->
                <div class="relative mb-2" style="position:relative;">
                  <span class="material-symbols-outlined text-slate-400 absolute left-2.5 top-2 text-[16px] pointer-events-none" style="position:absolute; left:0.6rem; top:0.5rem; color:#475569;" aria-hidden="true">
                    search
                  </span>
                  <input
                    id="pwa-search-input"
                    type="text"
                    aria-label="Cari nama produk herbal atau SKU"
                    placeholder="Cari nama produk / SKU..."
                    value="${window.ArbaUtils.escapeHtml(state.productSearch)}"
                    class="w-full pl-8 pr-3 py-1.5 bg-slate-100 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none border-0"
                    style="background:#f1f5f9; padding-left:2rem; width:100%; border-radius:8px;"
                  />
                </div>

                <!-- Product List with Bawaan Saya, Shelf Sold Check & Touch Steppers -->
                <div class="space-y-2">
                  ${filteredProducts.map(function (prod) {
                    var qty = state.cart[prod.sku] || 0;
                    var isLow = prod.stock <= prod.rop;
                    var isExpiredBlocked = window.ArbaStore && window.ArbaStore.isProductExpired && window.ArbaStore.isProductExpired(prod);
                    var isNearEd = !isExpiredBlocked && window.ArbaStore && window.ArbaStore.isProductNearExpiry && window.ArbaStore.isProductNearExpiry(prod);
                    var atMax = qty >= prod.stock || isExpiredBlocked;
                    var consItem = consignmentItems.find(function (c) { return c.sku === prod.sku; });
                    var loadItem = activeLoad && (activeLoad.items || []).find(function (li) { return li.sku === prod.sku; });
                    var overBag = loadItem && qty > (loadItem.returnedQty || 0);
                    var isSlowItem = consItem && consItem.velocity === 'LAMA_TIDAK_LAKU';
                    var soldInputVal = state.soldAtOutletMap[prod.sku] !== undefined ? state.soldAtOutletMap[prod.sku] : '';

                    return `
                      <div
                        class="p-2.5 rounded-xl border transition-colors flex flex-col gap-2 mb-2 ${
                          isExpiredBlocked
                            ? 'bg-rose-50/70 border-rose-300 opacity-80'
                            : (qty > 0
                              ? 'bg-teal-50/50 border-teal-200'
                              : 'bg-white border-slate-200')
                        }"
                        style="border: 1px solid ${isExpiredBlocked ? '#fda4af' : (qty > 0 ? '#99f6e4' : '#e2e8f0')}; background:${isExpiredBlocked ? '#fff1f2' : (qty > 0 ? '#f0fdfa' : '#fff')}; border-radius:12px; padding:0.65rem;"
                      >
                        <div class="flex items-center justify-between gap-2.5">
                          <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-1 min-w-0">
                              <span class="font-semibold text-xs text-slate-900 truncate">
                                ${window.ArbaUtils.escapeHtml(prod.name)}
                              </span>
                              ${consItem ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0" style="background:#e0f2fe; color:#0369a1;">Di Rak</span>` : ''}
                              ${isSlowItem ? `<span class="px-1 py-0.5 rounded text-[9px] font-bold shrink-0" style="background:#fef3c7; color:#92400e;">Lambat</span>` : ''}
                            </div>
                            <div class="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                              <span class="font-mono font-semibold text-slate-800">
                                ${window.ArbaUtils.formatRupiah(prod.unitPrice)}
                              </span>
                              <span>·</span>
                              ${loadItem ? `
                                <span class="font-mono font-semibold" style="color:${loadItem.returnedQty === 0 ? '#b45309' : '#005c55'};">Bawaan: ${loadItem.returnedQty}</span>
                                <span class="font-mono text-[10px] text-slate-400">(Gudang ${prod.stock})</span>
                              ` : `
                                <span class="font-mono text-slate-500">Gudang: ${prod.stock}</span>
                              `}
                            </div>
                            ${isExpiredBlocked ? `
                              <div class="text-[10px] font-bold mt-0.5" style="color:#be123c;">⛔ Diblokir (Expired / Karantina)</div>
                            ` : isNearEd ? `
                              <div class="text-[10px] font-bold mt-0.5" style="color:#b45309;">⚠ Near-ED (${window.ArbaUtils.escapeHtml(prod.fefoDate)})</div>
                            ` : ''}
                            ${overBag ? `
                              <div class="text-[10px] font-semibold mt-0.5" style="color:#b45309;">Melebihi sisa bawaan (${loadItem.returnedQty} unit)</div>
                            ` : ''}
                            ${consItem ? `
                              <div class="text-[10px] font-semibold mt-0.5 truncate" style="color:${consItem.nearExpiry ? '#be185d' : '#0f766e'};">
                                Rak: sisa ${consItem.remainingQty} · tercatat laku ${consItem.soldQty}${consItem.nearExpiry ? ' · ED ' + window.ArbaUtils.escapeHtml(consItem.expiry) : ''}
                              </div>
                            ` : ''}
                            ${prod.stock === 0 ? `
                              <div class="text-[10px] font-semibold mt-0.5" style="color:#be123c;">Stok Habis</div>
                            ` : isLow ? `
                              <div class="text-[10px] font-semibold mt-0.5" style="color:#ea580c;">ROP (Min ${prod.rop})</div>
                            ` : (atMax && qty > 0 ? `
                              <div class="text-[10px] text-amber-700 font-medium mt-0.5">Maksimal stok</div>
                            ` : '')}
                          </div>

                          <!-- Touch-Friendly Steppers (Isi Ulang Qty) -->
                          <div class="flex flex-col items-end gap-0.5 shrink-0">
                            <span class="text-[9px] font-semibold uppercase text-slate-400">Isi ulang</span>
                            <div class="flex items-center gap-1 bg-slate-100 rounded-lg p-0.5" style="background:#f1f5f9; border-radius:8px; padding:2px;">
                              <button
                                type="button"
                                class="btn-stepper-minus w-10 h-10 rounded-md bg-white text-slate-700 flex items-center justify-center font-bold text-base shadow-2xs hover:bg-slate-200 active:scale-95 disabled:opacity-30 cursor-pointer border-0"
                                style="width:36px; height:36px; background:#fff; border-radius:6px; cursor:pointer;"
                                data-sku="${prod.sku}"
                                aria-label="Kurangi isi ulang ${window.ArbaUtils.escapeHtml(prod.name)}"
                                ${qty === 0 ? 'disabled' : ''}
                              >
                                -
                              </button>
                              <input
                                type="text"
                                inputmode="numeric"
                                pattern="[0-9]*"
                                class="input-stepper-qty font-bold text-xs font-mono text-slate-900"
                                style="width:44px; height:36px; text-align:center; background:${isExpiredBlocked || prod.stock === 0 ? '#f8fafc' : '#fff'}; border:1px solid #e2e8f0; border-radius:6px; padding:0 4px; outline:none;"
                                data-sku="${prod.sku}"
                                value="${qty}"
                                aria-label="Kuantitas isi ulang ${window.ArbaUtils.escapeHtml(prod.name)}"
                                ${isExpiredBlocked || prod.stock === 0 ? 'disabled' : ''}
                              />
                              <button
                                type="button"
                                class="btn-stepper-plus w-10 h-10 rounded-md bg-[#005c55] text-white flex items-center justify-center font-bold text-base shadow-2xs hover:bg-teal-800 active:scale-95 cursor-pointer border-0"
                                style="width:36px; height:36px; background:#005c55; color:#fff; border-radius:6px; cursor:pointer;"
                                data-sku="${prod.sku}"
                                aria-label="Tambah isi ulang ${window.ArbaUtils.escapeHtml(prod.name)}"
                                ${atMax ? 'disabled' : ''}
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        ${consItem && !isExpiredBlocked ? `
                          <div class="pt-1.5 flex items-center justify-between gap-2 text-[10px]" style="border-top:1px dashed #e2e8f0;">
                            <span class="text-slate-600 font-medium">Cek barang laku di rak ini (maks ${consItem.remainingQty}):</span>
                            <div class="flex items-center gap-1 shrink-0">
                              <input
                                type="text"
                                inputmode="numeric"
                                pattern="[0-9]*"
                                class="input-sold-qty font-mono font-bold text-slate-900 text-[11px]"
                                data-sku="${prod.sku}"
                                data-max-sold="${consItem.remainingQty || 0}"
                                value="${soldInputVal}"
                                placeholder="0"
                                aria-label="Jumlah laku di rak ${window.ArbaUtils.escapeHtml(prod.name)}"
                                style="width:42px; height:26px; text-align:center; background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:0 4px;"
                              />
                              <span class="text-slate-500">laku</span>
                            </div>
                          </div>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>

              <!-- Step 3: Skema Kuitansi, TTD Apoteker & Bukti Foto Etalase -->
              <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2.5 mb-2" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:0.75rem;">
                <div class="flex items-center justify-between text-xs mb-1">
                  <label for="pwa-term-select" class="font-semibold text-slate-700">Skema Kuitansi:</label>
                  <select
                    id="pwa-term-select"
                    aria-label="Pilih skema pembayaran kuitansi"
                    class="bg-white px-2.5 py-1 rounded-md text-xs font-semibold text-slate-800 border border-slate-200 cursor-pointer focus:outline-none"
                    style="border:1px solid #cbd5e1;"
                  >
                    <option value="Konsinyasi (Titip Jual)" ${state.selectedTerm === 'Konsinyasi (Titip Jual)' ? 'selected' : ''}>Konsinyasi (Titip Jual)</option>
                    <option value="Cash / Tunai di Awal" ${state.selectedTerm === 'Cash / Tunai di Awal' ? 'selected' : ''}>Cash / Tunai</option>
                    <option value="Jatuh Tempo (Net 14 Hari)" ${state.selectedTerm === 'Jatuh Tempo (Net 14 Hari)' ? 'selected' : ''}>Jatuh Tempo (Net 14 Hari)</option>
                  </select>
                </div>
                <input
                  id="pwa-notes-input"
                  type="text"
                  aria-label="Catatan tambahan apoteker"
                  value="${window.ArbaUtils.escapeHtml(state.orderNotes)}"
                  placeholder="Catatan tambahan apoteker (opsional)..."
                  class="w-full bg-white px-2.5 py-1.5 rounded-lg text-xs text-slate-800 border border-slate-200 placeholder:text-slate-400 focus:outline-none"
                  style="border:1px solid #cbd5e1; width:100%; border-radius:8px;"
                />

                <!-- Pad Tanda Tangan Digital Apoteker (HTML5 Canvas E-Signature) -->
                <div class="pt-1 border-t border-slate-200">
                  <div class="flex items-center justify-between mb-1">
                    <span class="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                      <span class="material-symbols-outlined text-[14px] text-teal-700">draw</span>
                      Tanda Tangan Apoteker (${currentOutlet.picName || 'PIC Outlet'})
                    </span>
                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        id="btn-pwa-clear-sign"
                        class="px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border-0"
                        style="background:#f1f5f9; color:#475569;"
                      >
                        Bersihkan TTD
                      </button>
                    </div>
                  </div>
                  <div style="background:#ffffff; border:1px dashed #94a3b8; border-radius:8px; overflow:hidden; position:relative;">
                    <canvas id="pwa-signature-canvas" width="320" height="76" style="width:100%; height:76px; display:block; touch-action:none; cursor:crosshair;"></canvas>
                    ${state.signatureDataUrl ? `
                      <span style="position:absolute; right:6px; bottom:4px; font-size:9px; font-weight:700; color:#059669; background:#ecfdf5; padding:1px 5px; border-radius:4px;">✓ TTD Tersimpan</span>
                    ` : `
                      <span id="pwa-sign-hint" style="position:absolute; left:8px; bottom:4px; font-size:9px; color:#94a3b8; pointer-events:none;">Goreskan tanda tangan di sini...</span>
                    `}
                  </div>
                </div>

                <!-- Bukti Foto Etalase Rak Herbal Offline-Ready -->
                <div class="pt-1 border-t border-slate-200 flex items-center justify-between gap-2">
                  <div class="text-[11px] text-slate-700">
                    <div class="font-bold flex items-center gap-1">
                      <span class="material-symbols-outlined text-[14px] text-teal-700">photo_camera</span>
                      Bukti Foto Etalase Rak
                    </div>
                    <div class="text-[10px] text-slate-500">
                      ${state.shelfPhotoDataUrl ? '✓ Foto etalase siap disinkronkan' : 'Opsional'}
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <label
                      for="pwa-shelf-file-input"
                      class="px-2.5 py-1 rounded-md text-[10px] font-bold cursor-pointer"
                      style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1;"
                    >
                      Pilih File
                    </label>
                    <input id="pwa-shelf-file-input" type="file" accept="image/*" capture="environment" style="display:none;" />
                    <button
                      type="button"
                      id="btn-pwa-capture-shelf"
                      class="px-2.5 py-1 rounded-md text-[10px] font-bold cursor-pointer border-0"
                      style="background:#005c55; color:#ffffff;"
                    >
                      ${state.shelfPhotoDataUrl ? 'Ganti Foto' : 'Ambil Foto Audit'}
                    </button>
                  </div>
                </div>
                ${window.ArbaUtils.safeImageDataUrl(state.shelfPhotoDataUrl) ? `
                  <div class="mt-1 rounded-lg overflow-hidden border border-slate-300">
                    <img src="${window.ArbaUtils.safeImageDataUrl(state.shelfPhotoDataUrl)}" alt="Bukti Foto Etalase" style="width:100%; height:72px; object-fit:cover; display:block;" />
                  </div>
                ` : ''}
              </div>
              `}
            </div>

            <!-- Sticky Bottom Dock: Settlement & Receipt Replacement (Isi Ulang Tab Only) + 4-Tab Navbar -->
            <div class="pwa-bottom-dock">
              ${state.activePwaTab === 'order' ? `
                <div class="bg-white px-3.5 py-2.5 flex items-center justify-between gap-3" style="border-bottom:1px solid #f1f5f9;">
                  <div>
                    <span class="text-[10px] text-slate-500 uppercase tracking-wider block font-medium">
                      ${isConsignmentTerm ? ('Isi ulang ' + totalQuantity + (totalSoldTracked > 0 ? ' · Laku ' + totalSoldTracked : '')) : ('Total ' + totalQuantity + ' Item')}
                    </span>
                    <span class="font-bold text-sm text-[#005c55]" style="color:${overCredit ? '#be123c' : '#005c55'};">
                      ${window.ArbaUtils.formatRupiah(totalAmount)}
                    </span>
                    ${isConsignmentTerm && totalSoldBillable > 0 && totalSoldBillable !== totalAmount ? `
                      <span class="text-[10px] font-semibold block" style="color:#0f766e;">Tagihan laku: ${window.ArbaUtils.formatRupiah(totalSoldBillable)}</span>
                    ` : ''}
                    ${overCredit ? `
                      <span class="text-[10px] font-semibold block" style="color:#be123c;">Melebihi sisa plafon</span>
                    ` : ''}
                  </div>

                  <button
                    id="btn-pwa-checkout"
                    ${state.isSubmitting || totalQuantity === 0 ? 'disabled' : ''}
                    class="flex-1 py-2.5 px-3 rounded-xl bg-[#005c55] hover:bg-teal-800 text-white font-bold text-xs shadow-md active:scale-95 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 transition-colors border-0"
                    style="background:#005c55; color:#fff; border-radius:12px; padding:0.7rem 0.85rem; cursor:pointer;"
                    type="button"
                  >
                    <span class="material-symbols-outlined text-[16px]">receipt_long</span>
                    <span>${state.isSubmitting ? 'Menyimpan...' : (isConsignmentTerm ? 'Terima Bayar &amp; Ganti Kuitansi' : 'Simpan &amp; Terbitkan Nota')}</span>
                  </button>
                </div>
              ` : ''}

              <nav class="pwa-bottom-nav" aria-label="Navigasi Aplikasi Sales">
                <button type="button" id="btn-pwa-nav-outlet" class="pwa-nav-item ${state.activePwaTab === 'outlet' ? 'active' : ''}" aria-current="${state.activePwaTab === 'outlet' ? 'page' : 'false'}">
                  <span class="material-symbols-outlined" aria-hidden="true">where_to_vote</span>
                  <span>Kunjungan</span>
                </button>
                <button type="button" id="btn-pwa-nav-order" class="pwa-nav-item ${state.activePwaTab === 'order' ? 'active' : ''}" aria-current="${state.activePwaTab === 'order' ? 'page' : 'false'}">
                  <span class="material-symbols-outlined" aria-hidden="true">inventory</span>
                  ${totalQuantity > 0 ? `<span class="pwa-nav-badge">${totalQuantity}</span>` : ''}
                  <span>Isi Ulang</span>
                </button>
                <button type="button" id="btn-pwa-nav-mitra" class="pwa-nav-item ${state.activePwaTab === 'mitra' ? 'active' : ''}" aria-current="${state.activePwaTab === 'mitra' ? 'page' : 'false'}">
                  <span class="material-symbols-outlined" aria-hidden="true">store</span>
                  <span>Mitra</span>
                </button>
                <button type="button" id="btn-pwa-nav-akun" class="pwa-nav-item ${state.activePwaTab === 'akun' ? 'active' : ''}" aria-current="${state.activePwaTab === 'akun' ? 'page' : 'false'}">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                  <span>Akun</span>
                </button>
              </nav>
            </div>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;

    // Mount Mitra or Akun sub-views cleanly when active
    if (state.activePwaTab === 'mitra' && window.ArbaViews.b2bCrmMobile) {
      var mitraMount = container.querySelector('#pwa-mitra-mount');
      if (mitraMount) {
        window.ArbaViews.b2bCrmMobile.renderMobileMitraTab(mitraMount, {
          currentRep: currentRep,
          onOpenQuickNewOutlet: function () {
            openQuickUnlistedOutletModal(currentRep, outlets, container, currentOutlet);
          },
          onSelectOutletForVisit: function (code) {
            state.selectedOutletCode = code;
            state.showEdDetails = false;
            state.showSlowDetails = false;
            state.showRestockDetails = false;
            state.soldAtOutletMap = {};
            state.activePwaTab = 'outlet';
            if (window.ArbaViews.b2bCrmMobile.resetDetail) {
              window.ArbaViews.b2bCrmMobile.resetDetail();
            }
            var matchO = outlets.find(function (o) { return o.code === code || o.id === code; });
            if (matchO && window.ArbaStore && window.ArbaStore.setSelectedOutletId) {
              window.ArbaStore.setSelectedOutletId(matchO.id);
            } else {
              renderFieldSalesPwa(container);
            }
          }
        });
      }
    } else if (state.activePwaTab === 'akun' && window.ArbaViews.renderMobileAccountTab) {
      var akunMount = container.querySelector('#pwa-akun-mount');
      if (akunMount) {
        window.ArbaViews.renderMobileAccountTab(akunMount);
      }
    }

    bindEvents(container, currentOutlet, products, totalAmount, {
      overCredit: overCredit,
      isCheckedInHere: isCheckedInHere,
      isGeofenceOutOfRange: isGeofenceOutOfRange,
      suggestedOrder: suggestedOrder,
      lastOutletOrder: lastOutletOrder,
      currentRep: currentRep
    });
  }

  function bindEvents(container, currentOutlet, products, totalAmount, ctx) {
    ctx = ctx || {};

    // Inisialisasi Peta Nyata Geofence GPS Apotek Target di PWA Sales
    var pwaMapEl = container.querySelector('#pwa-checkin-leaflet-map');
    if (pwaMapEl && typeof window.L !== 'undefined') {
      try {
        if (window.__arbaPwaCheckinMap) {
          try { window.__arbaPwaCheckinMap.remove(); } catch (e) {}
          window.__arbaPwaCheckinMap = null;
        }
        var pLat = Number(pwaMapEl.getAttribute('data-lat')) || -7.5682;
        var pLng = Number(pwaMapEl.getAttribute('data-lng')) || 110.8091;
        var pName = pwaMapEl.getAttribute('data-name') || currentOutlet.name;
        var pMap = window.L.map(pwaMapEl, {
          center: [pLat, pLng],
          zoom: 16,
          zoomControl: false
        });
        window.__arbaPwaCheckinMap = pMap;
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> • Powered by <a href="https://www.geoapify.com/" target="_blank">Geoapify</a>'
        }).addTo(pMap);

        // Radius Geofence Ketat 200m di sekitar titik Apotek
        window.L.circle([pLat, pLng], {
          color: ctx.isGeofenceOutOfRange ? '#be123c' : '#005c55',
          fillColor: ctx.isGeofenceOutOfRange ? '#f43f5e' : '#10b981',
          fillOpacity: 0.16,
          radius: 200,
          weight: 1.5
        }).addTo(pMap);

        var pIcon = window.L.divIcon({
          className: 'pwa-outlet-pin',
          html: '<div style="width:24px;height:24px;border-radius:50%;background:#005c55;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);">📍</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        window.L.marker([pLat, pLng], { icon: pIcon })
          .addTo(pMap)
          .bindPopup('<div style="font-size:11px;font-weight:700;">' + window.ArbaUtils.escapeHtml(pName) + '</div>');
        setTimeout(function () { pMap.invalidateSize(); }, 80);
      } catch (err) {}
    }

    // Top Profile tap -> jump to Akun tab
    var btnTopProfile = container.querySelector('#btn-pwa-top-profile');
    if (btnTopProfile) {
      btnTopProfile.addEventListener('click', function () {
        state.activePwaTab = 'akun';
        renderFieldSalesPwa(container);
      });
    }

    // 4-Tab Mobile Bottom Navbar (Kunjungan | Order | Mitra | Akun)
    var navMap = [
      { id: '#btn-pwa-nav-outlet', tab: 'outlet' },
      { id: '#btn-pwa-nav-order', tab: 'order' },
      { id: '#btn-pwa-nav-mitra', tab: 'mitra' },
      { id: '#btn-pwa-nav-akun', tab: 'akun' }
    ];
    navMap.forEach(function (item) {
      var btn = container.querySelector(item.id);
      if (btn) {
        btn.addEventListener('click', function () {
          if (item.tab === 'mitra' && state.activePwaTab === 'mitra' && window.ArbaViews.b2bCrmMobile && window.ArbaViews.b2bCrmMobile.resetDetail) {
            window.ArbaViews.b2bCrmMobile.resetDetail();
          }
          state.activePwaTab = item.tab;
          renderFieldSalesPwa(container);
        });
      }
    });

    // Sales rep account switch
    var repSelect = container.querySelector('#pwa-rep-select');
    if (repSelect) {
      repSelect.addEventListener('change', function (e) {
        state.gpsCheckedIn = false;
        window.ArbaStore.setCurrentSalesRep(e.target.value);
        window.ArbaApp.showToast('Masuk sebagai ' + e.target.value, 'badge');
      });
    }

    // Tagih Laku & Isi Ulang Konsinyasi (1-tap)
    var btnRepeat = container.querySelector('#btn-pwa-repeat-order');
    if (btnRepeat) {
      btnRepeat.addEventListener('click', function () {
        var newCart = {};
        if (currentOutlet.consignmentItems && currentOutlet.consignmentItems.length > 0) {
          currentOutlet.consignmentItems.forEach(function (ci) {
            var prod = products.find(function (p) { return p.sku === ci.sku; });
            if (prod && prod.stock > 0 && ci.soldQty > 0) {
              newCart[prod.sku] = Math.min(ci.soldQty, prod.stock);
            }
          });
        } else if (ctx.lastOutletOrder) {
          ctx.lastOutletOrder.items.forEach(function (it) {
            var norm = String(it.sku).toUpperCase().replace(/SKU-|ARB-|-/g, '');
            var prod = products.find(function (p) { return p.sku.toUpperCase().replace(/SKU-|ARB-|-/g, '') === norm; });
            if (prod && prod.stock > 0) newCart[prod.sku] = Math.min(it.quantity, prod.stock);
          });
        }
        state.cart = newCart;
        state.activePwaTab = 'order';
        window.ArbaApp.showToast('Keranjang diisi sesuai barang terjual di ' + currentOutlet.name, 'sync_saved_locally');
        renderFieldSalesPwa(container);
      });
    }

    // Expand/collapse Bawaan Saya & Uang Ditarik drawer
    var btnToggleBag = container.querySelector('#btn-pwa-toggle-bag');
    if (btnToggleBag) {
      btnToggleBag.addEventListener('click', function () {
        state.showBagDetails = !state.showBagDetails;
        renderFieldSalesPwa(container);
      });
    }

    // Expand/collapse Lambat Laku drawer
    var btnToggleSlow = container.querySelector('#btn-pwa-toggle-slow-details');
    if (btnToggleSlow) {
      btnToggleSlow.addEventListener('click', function () {
        state.showSlowDetails = !state.showSlowDetails;
        renderFieldSalesPwa(container);
      });
    }

    // Expand/collapse Near-ED detail drawer
    var btnToggleEd = container.querySelector('#btn-pwa-toggle-ed-details');
    if (btnToggleEd) {
      btnToggleEd.addEventListener('click', function () {
        state.showEdDetails = !state.showEdDetails;
        renderFieldSalesPwa(container);
      });
    }

    // Shortcut from Near-ED list straight to Return modal
    var btnEdReturn = container.querySelector('#btn-pwa-ed-return');
    if (btnEdReturn) {
      btnEdReturn.addEventListener('click', function () {
        openReturnModal(currentOutlet, products, ctx.currentRep);
      });
    }

    // Expand/collapse Suggested Restock SKU chips
    var btnToggleRestock = container.querySelector('#btn-pwa-toggle-restock-details');
    if (btnToggleRestock) {
      btnToggleRestock.addEventListener('click', function () {
        state.showRestockDetails = !state.showRestockDetails;
        renderFieldSalesPwa(container);
      });
    }

    // Visit-only (canvassing) log
    var btnVisitOnly = container.querySelector('#btn-pwa-visit-only');
    if (btnVisitOnly) {
      btnVisitOnly.addEventListener('click', function () {
        openVisitOnlyModal(currentOutlet, ctx.currentRep, ctx.isCheckedInHere);
      });
    }

    // Optimasi Rute TSP button
    var btnTspRoute = container.querySelector('#btn-pwa-tsp-route');
    if (btnTspRoute && window.ArbaAdvanced) {
      btnTspRoute.addEventListener('click', function () {
        window.ArbaAdvanced.openTspRouteOptimizerModal(ctx.currentRep, function (selectedCode) {
          state.selectedOutletCode = selectedCode;
          state.showEdDetails = false;
          state.showRestockDetails = false;
          renderFieldSalesPwa(container);
        });
      });
    }

    // Scan QR Batch button
    var btnScanQr = container.querySelector('#btn-pwa-scan-qr');
    if (btnScanQr && window.ArbaAdvanced) {
      btnScanQr.addEventListener('click', function () {
        window.ArbaAdvanced.openQrBatchModal({
          initialTab: 'scanner',
          onSelectProduct: function (scannedProd) {
            var currQty = state.cart[scannedProd.sku] || 0;
            state.cart[scannedProd.sku] = Math.min(scannedProd.stock, currQty + 2);
            if (state.scannedQrBatches.indexOf(scannedProd.activeBatch) === -1) {
              state.scannedQrBatches.push(scannedProd.activeBatch);
            }
            window.ArbaApp.showToast('QR Batch ' + scannedProd.activeBatch + ' diverifikasi & +2 ' + scannedProd.name + ' masuk keranjang!', 'qr_code_scanner');
            renderFieldSalesPwa(container);
          }
        });
      });
    }

    // HTML5 Canvas E-Signature Pad Apoteker
    var sigCanvas = container.querySelector('#pwa-signature-canvas');
    if (sigCanvas && sigCanvas.getContext) {
      var sigCtx = sigCanvas.getContext('2d');
      sigCtx.strokeStyle = '#0f172a';
      sigCtx.lineWidth = 2;
      sigCtx.lineCap = 'round';

      if (state.signatureDataUrl) {
        var img = new Image();
        img.onload = function () {
          sigCtx.drawImage(img, 0, 0);
        };
        img.src = state.signatureDataUrl;
      }

      var drawing = false;
      function getPos(evt) {
        var rect = sigCanvas.getBoundingClientRect();
        var clientX = evt.touches && evt.touches[0] ? evt.touches[0].clientX : evt.clientX;
        var clientY = evt.touches && evt.touches[0] ? evt.touches[0].clientY : evt.clientY;
        return {
          x: (clientX - rect.left) * (sigCanvas.width / rect.width),
          y: (clientY - rect.top) * (sigCanvas.height / rect.height)
        };
      }
      function startDraw(evt) {
        drawing = true;
        var p = getPos(evt);
        sigCtx.beginPath();
        sigCtx.moveTo(p.x, p.y);
        var hint = container.querySelector('#pwa-sign-hint');
        if (hint) hint.style.display = 'none';
      }
      function moveDraw(evt) {
        if (!drawing) return;
        if (evt.cancelable) evt.preventDefault();
        var p = getPos(evt);
        sigCtx.lineTo(p.x, p.y);
        sigCtx.stroke();
      }
      function endDraw() {
        if (!drawing) return;
        drawing = false;
        state.signatureDataUrl = sigCanvas.toDataURL('image/png');
      }

      sigCanvas.addEventListener('mousedown', startDraw);
      sigCanvas.addEventListener('mousemove', moveDraw);
      window.addEventListener('mouseup', endDraw);
      sigCanvas.addEventListener('touchstart', startDraw, { passive: false });
      sigCanvas.addEventListener('touchmove', moveDraw, { passive: false });
      sigCanvas.addEventListener('touchend', endDraw);

      var btnAutoSign = container.querySelector('#btn-pwa-auto-sign');
      if (btnAutoSign) {
        btnAutoSign.addEventListener('click', function () {
          sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
          sigCtx.strokeStyle = '#005c55';
          sigCtx.lineWidth = 2.2;
          sigCtx.beginPath();
          sigCtx.moveTo(35, 52);
          sigCtx.bezierCurveTo(65, 16, 95, 64, 130, 28);
          sigCtx.bezierCurveTo(155, 12, 175, 55, 220, 35);
          sigCtx.lineTo(275, 42);
          sigCtx.stroke();
          sigCtx.fillStyle = '#0f172a';
          sigCtx.font = 'bold 10px sans-serif';
          sigCtx.fillText((currentOutlet.picName || 'Apoteker APA') + ' • Terverifikasi', 35, 68);
          state.signatureDataUrl = sigCanvas.toDataURL('image/png');
          renderFieldSalesPwa(container);
        });
      }

      var btnClearSign = container.querySelector('#btn-pwa-clear-sign');
      if (btnClearSign) {
        btnClearSign.addEventListener('click', function () {
          sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
          state.signatureDataUrl = null;
          renderFieldSalesPwa(container);
        });
      }
    }

    // Bukti Foto Etalase Rak Herbal
    var btnCaptureShelf = container.querySelector('#btn-pwa-capture-shelf');
    if (btnCaptureShelf && window.ArbaAdvanced) {
      btnCaptureShelf.addEventListener('click', function () {
        state.shelfPhotoDataUrl = window.ArbaAdvanced.generateSampleShelfPhotoDataUrl(currentOutlet.name, ctx.currentRep);
        window.ArbaApp.showToast('Bukti foto etalase rak berhasil direkam untuk ' + currentOutlet.name, 'photo_camera');
        renderFieldSalesPwa(container);
      });
    }

    var shelfFileInput = container.querySelector('#pwa-shelf-file-input');
    if (shelfFileInput) {
      shelfFileInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
          state.shelfPhotoDataUrl = ev.target.result;
          window.ArbaApp.showToast('Foto etalase berhasil diunggah', 'photo_camera');
          renderFieldSalesPwa(container);
        };
        reader.readAsDataURL(file);
      });
    }
    // Fullscreen Mobile-Only Mode (hides header, aside, footer)
    var btnFull = container.querySelector('#btn-viewport-full');
    if (btnFull) {
      btnFull.addEventListener('click', function () {
        var wrapper = document.querySelector('.app-wrapper');
        if (wrapper) wrapper.classList.add('pwa-mobile-only');
        if (window.ArbaApp && window.ArbaApp.toggleFullscreen && !document.fullscreenElement) {
          window.ArbaApp.toggleFullscreen();
        }
        renderFieldSalesPwa(container);
      });
    }
    var btnExitFull = container.querySelector('#btn-pwa-exit-fullscreen');
    if (btnExitFull) {
      btnExitFull.addEventListener('click', function () {
        var wrapper = document.querySelector('.app-wrapper');
        if (wrapper) wrapper.classList.remove('pwa-mobile-only');
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(function () {});
        }
        renderFieldSalesPwa(container);
      });
    }

    // Online / Offline sync action
    var btnOnline = container.querySelector('#btn-pwa-online-toggle');
    if (btnOnline) {
      btnOnline.addEventListener('click', function () {
        var st = window.ArbaStore.getState();
        if (st.currentUser && st.currentUser.role === 'super-admin') {
          window.ArbaStore.toggleOnlineStatus();
        } else {
          window.ArbaStore.syncNow();
        }
      });
    }

    // Toggle fold/unfold for >3 offline queue items
    var btnToggleQueue = container.querySelector('#btn-pwa-toggle-queue');
    if (btnToggleQueue) {
      btnToggleQueue.addEventListener('click', function () {
        state.showAllOfflineQueue = !state.showAllOfflineQueue;
        renderFieldSalesPwa(container);
      });
    }

    // Sync Now button inside Offline Banner (selalu responsif + feedback progres & error)
    var btnSyncNow = container.querySelector('#btn-pwa-sync-now');
    if (btnSyncNow) {
      btnSyncNow.addEventListener('click', async function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (state.isManualSyncing) return;
        state.isManualSyncing = true;
        state.syncBannerPhase = 'syncing';
        state.syncBannerMessage = 'Mengirim antrean lokal ke Server Pusat...';
        renderFieldSalesPwa(container);
        try {
          var res = await window.ArbaStore.syncNow();
          state.isManualSyncing = false;
          if (res && res.error) {
            state.syncBannerPhase = 'error';
            state.syncBannerMessage = res.error;
          } else if (res && res.offline) {
            state.syncBannerPhase = 'offline';
            state.syncBannerMessage = 'Perangkat belum terhubung ke internet.';
          } else {
            state.syncBannerPhase = 'success';
            state.syncBannerMessage = (res && res.syncedCount > 0)
              ? 'Berhasil mengirim ' + res.syncedCount + ' transaksi ke Database Pusat!'
              : 'Data sudah sinkron dengan Server Pusat.';
            setTimeout(function () {
              state.syncBannerPhase = null;
              state.syncBannerMessage = null;
              var mainC = document.getElementById('main-view-container');
              if (mainC && window.ArbaStore.getState().currentPath === 'field-sales-pwa-preview') {
                renderFieldSalesPwa(mainC);
              }
            }, 3500);
          }
        } catch (err) {
          state.isManualSyncing = false;
          state.syncBannerPhase = 'error';
          state.syncBannerMessage = err && err.message ? err.message : 'Gagal mengirim data ke pusat.';
        }
        renderFieldSalesPwa(container);
      });
    }

    // 1-Tap GPS Check-in (mendukung Geolocation API asli + Geofence ketat 200m)
    var btnGps = container.querySelector('#btn-gps-checkin');
    if (btnGps) {
      btnGps.addEventListener('click', function () {
        var finishCheckin = function (dist, coordsText) {
          var now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
          state.gpsDistance = dist;
          state.gpsCoords = coordsText;
          state.gpsCheckedIn = true;
          state.gpsOutletCode = currentOutlet.code;
          state.checkinTime = now + ' WIB';
          if (dist > 200) {
            window.ArbaApp.showToast(`⚠ Peringatan Geofence: Anda berada ${dist}m (> 200m) dari ${currentOutlet.name}. Wajib isi alasan!`, 'warning');
          } else {
            state.geofenceReason = '';
            window.ArbaApp.showToast(`GPS Valid: ${dist}m dari ${currentOutlet.name} (${now} WIB)`, 'pin_drop');
          }
          renderFieldSalesPwa(container);
        };

        var targetCoords = window.ArbaStore.getOutletCoordinates
          ? window.ArbaStore.getOutletCoordinates(currentOutlet)
          : { lat: currentOutlet.lat || -7.5682, lng: currentOutlet.lng || 110.8091 };

        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            function (pos) {
              var lat = pos.coords.latitude;
              var lng = pos.coords.longitude;
              var realKm = window.ArbaStore.haversineKm
                ? window.ArbaStore.haversineKm(lat, lng, targetCoords.lat, targetCoords.lng)
                : 0.012;
              var distMeter = Math.max(4, Math.round(realKm * 1000));
              finishCheckin(distMeter, lat.toFixed(5) + ', ' + lng.toFixed(5) + ' (GPS Perangkat)');
            },
            function () {
              finishCheckin(Math.floor(8 + Math.random() * 12), targetCoords.lat.toFixed(4) + ', ' + targetCoords.lng.toFixed(4) + ' (Presisi GPS)');
            },
            { enableHighAccuracy: true, timeout: 2500, maximumAge: 60000 }
          );
        } else {
          finishCheckin(Math.floor(8 + Math.random() * 12), targetCoords.lat.toFixed(4) + ', ' + targetCoords.lng.toFixed(4) + ' (Presisi GPS)');
        }
      });
    }

    // Simulasi Uji Geofence >200m untuk keperluan demo & audit
    var btnSimOutRadius = container.querySelector('#btn-pwa-sim-out-radius');
    if (btnSimOutRadius) {
      btnSimOutRadius.addEventListener('click', function () {
        var now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        if (ctx.isGeofenceOutOfRange) {
          state.gpsDistance = 12;
          state.geofenceReason = '';
          window.ArbaApp.showToast('GPS kembali ke dalam radius valid (12m)', 'pin_drop');
        } else {
          state.gpsCheckedIn = true;
          state.gpsOutletCode = currentOutlet.code;
          state.gpsDistance = 385;
          state.checkinTime = now + ' WIB';
          window.ArbaApp.showToast('⚠ Simulasi Luar Radius aktif (385m > 200m). Aktivitas akan di-flag di Audit Log!', 'wrong_location');
        }
        renderFieldSalesPwa(container);
      });
    }

    var geoReasonInput = container.querySelector('#pwa-geofence-reason');
    if (geoReasonInput) {
      geoReasonInput.addEventListener('input', function (e) {
        state.geofenceReason = e.target.value;
      });
    }

    // Terapkan Smart Suggested Order (Ide 3)
    var btnApplySuggested = container.querySelector('#btn-pwa-apply-suggested');
    if (btnApplySuggested && ctx.suggestedOrder && ctx.suggestedOrder.items) {
      btnApplySuggested.addEventListener('click', function () {
        var nextCart = {};
        ctx.suggestedOrder.items.forEach(function (it) {
          nextCart[it.sku] = it.suggestedQty;
        });
        state.cart = nextCart;
        state.activePwaTab = 'order';
        window.ArbaApp.showToast('Saran restock (' + ctx.suggestedOrder.items.length + ' SKU) masuk ke keranjang', 'auto_awesome');
        renderFieldSalesPwa(container);
      });
    }

    // Buka Modal Retur CDOB (Ide 4)
    var btnReturnModal = container.querySelector('#btn-pwa-return-modal');
    if (btnReturnModal) {
      btnReturnModal.addEventListener('click', function () {
        openReturnModal(currentOutlet, products, ctx.currentRep);
      });
    }

    // Buka Modal Penagihan Piutang Lapangan (Ide 5)
    var btnCollectionModal = container.querySelector('#btn-pwa-collection-modal');
    if (btnCollectionModal) {
      btnCollectionModal.addEventListener('click', function () {
        openCollectionModal(currentOutlet, ctx.currentRep);
      });
    }

    // Quick Add Unlisted Outlet (+ Baru)
    var btnQuickAdd = container.querySelector('#btn-pwa-quick-add-outlet');
    if (btnQuickAdd) {
      btnQuickAdd.addEventListener('click', function () {
        var latestOutlets = (window.ArbaStore.getState && window.ArbaStore.getState().outlets) || [];
        openQuickUnlistedOutletModal(ctx.currentRep, latestOutlets, container, currentOutlet);
      });
    }

    // Outlet Select
    var outletSelect = container.querySelector('#pwa-outlet-select');
    if (outletSelect) {
      outletSelect.addEventListener('change', function (e) {
        state.selectedOutletCode = e.target.value;
        state.showEdDetails = false;
        state.showSlowDetails = false;
        state.showRestockDetails = false;
        state.soldAtOutletMap = {};
        renderFieldSalesPwa(container);
      });
    }

    // Category Tabs
    var catBtns = container.querySelectorAll('.btn-pwa-cat');
    catBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeCategory = btn.getAttribute('data-cat');
        renderFieldSalesPwa(container);
      });
    });

    // Product Search Input
    var searchInput = container.querySelector('#pwa-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        state.productSearch = e.target.value;
        renderFieldSalesPwa(container);
        var inputNow = container.querySelector('#pwa-search-input');
        if (inputNow) {
          inputNow.focus();
          inputNow.setSelectionRange(inputNow.value.length, inputNow.value.length);
        }
      });
    }

    // Steppers Minus
    var minusBtns = container.querySelectorAll('.btn-stepper-minus');
    minusBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sku = btn.getAttribute('data-sku');
        var curr = state.cart[sku] || 0;
        if (curr > 1) {
          state.cart[sku] = curr - 1;
        } else {
          delete state.cart[sku];
        }
        renderFieldSalesPwa(container);
      });
    });

    // Steppers Manual Qty Input
    var qtyInputs = container.querySelectorAll('.input-stepper-qty');
    qtyInputs.forEach(function (inp) {
      inp.addEventListener('focus', function () {
        inp.select();
      });
      inp.addEventListener('input', function () {
        inp.value = inp.value.replace(/\D/g, '');
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          inp.blur();
        }
      });
      inp.addEventListener('change', function () {
        var sku = inp.getAttribute('data-sku');
        var prodQty = products.find(function (p) { return p.sku === sku; });
        var raw = inp.value.replace(/\D/g, '');
        var val = raw ? parseInt(raw, 10) : 0;
        if (!prodQty || val <= 0) {
          delete state.cart[sku];
        } else if (val > prodQty.stock) {
          state.cart[sku] = prodQty.stock;
          window.ArbaApp.showToast('Stok gudang ' + prodQty.name + ' hanya tersisa ' + prodQty.stock + ' unit', 'inventory_2');
        } else {
          state.cart[sku] = val;
        }
        renderFieldSalesPwa(container);
      });
    });

    // Steppers Plus
    var plusBtns = container.querySelectorAll('.btn-stepper-plus');
    plusBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sku = btn.getAttribute('data-sku');
        var prodPlus = products.find(function (p) { return p.sku === sku; });
        var next = (state.cart[sku] || 0) + 1;
        if (prodPlus && next > prodPlus.stock) {
          window.ArbaApp.showToast('Stok gudang ' + prodPlus.name + ' hanya tersisa ' + prodPlus.stock + ' unit', 'inventory_2');
          return;
        }
        state.cart[sku] = next;
        renderFieldSalesPwa(container);
      });
    });

    // Cek barang laku di rak (soldAtOutlet) per SKU
    var soldInputs = container.querySelectorAll('.input-sold-qty');
    soldInputs.forEach(function (inp) {
      inp.addEventListener('focus', function () { inp.select(); });
      inp.addEventListener('input', function () {
        inp.value = inp.value.replace(/\D/g, '');
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
      });
      inp.addEventListener('change', function () {
        var sku = inp.getAttribute('data-sku');
        var maxSold = Number(inp.getAttribute('data-max-sold')) || 0;
        var raw = inp.value.replace(/\D/g, '');
        var val = raw ? parseInt(raw, 10) : 0;
        if (val <= 0) {
          delete state.soldAtOutletMap[sku];
        } else {
          state.soldAtOutletMap[sku] = maxSold > 0 ? Math.min(val, maxSold) : val;
        }
        renderFieldSalesPwa(container);
      });
    });

    // Terms Select
    var termSelect = container.querySelector('#pwa-term-select');
    if (termSelect) {
      termSelect.addEventListener('change', function (e) {
        state.selectedTerm = e.target.value;
        renderFieldSalesPwa(container);
      });
    }

    // Notes Input
    var notesInput = container.querySelector('#pwa-notes-input');
    if (notesInput) {
      notesInput.addEventListener('input', function (e) {
        state.orderNotes = e.target.value;
      });
    }

    // Checkout Submit Button
    var btnCheckout = container.querySelector('#btn-pwa-checkout');
    if (btnCheckout) {
      btnCheckout.addEventListener('click', function () {
        var totalQty = Object.keys(state.cart).reduce(function (s, sku) { return s + (state.cart[sku] || 0); }, 0);
        if (totalQty === 0) {
          window.ArbaApp.showToast('Pilih minimal satu produk herbal untuk dipesan', 'warning');
          return;
        }
        if (ctx.isGeofenceOutOfRange && !(state.geofenceReason || '').trim()) {
          state.activePwaTab = 'outlet';
          window.ArbaApp.showToast('Check-in di luar radius 200m: isi alasan lokasi terlebih dahulu!', 'wrong_location');
          renderFieldSalesPwa(container);
          return;
        }

        state.isSubmitting = true;
        renderFieldSalesPwa(container);

        var items = Object.keys(state.cart).map(function (sku) {
          var prod = products.find(function (p) { return p.sku === sku; });
          var qty = state.cart[sku];
          var rawSold = state.soldAtOutletMap[sku];
          var soldTracked = rawSold !== undefined ? Number(rawSold) : qty;
          return {
            sku: prod.sku.replace('SKU-', ''),
            name: prod.name,
            batch: 'Batch: ' + prod.activeBatch,
            expiry: prod.fefoDate,
            fefoPriority: 'FEFO Prioritas 1',
            quantity: qty,
            soldAtOutlet: Math.max(0, Math.min(qty, soldTracked)),
            soldTracked: soldTracked,
            unitPrice: prod.unitPrice,
            subtotal: prod.unitPrice * qty,
            allocated: true,
            remainingBatchStock: prod.stock
          };
        });

        setTimeout(function () {
          var activeRep = ctx.currentRep || window.ArbaStore.getState().currentSalesRep || 'Budi Santoso';
          var savedSignature = state.signatureDataUrl;
          var savedPhoto = state.shelfPhotoDataUrl;
          var savedNotes = state.orderNotes;
          var savedQrBatches = (state.scannedQrBatches || []).slice();

          state.isSubmitting = false;
          state.orderNotes = '';
          state.cart = {};
          state.soldAtOutletMap = {};
          state.signatureDataUrl = null;
          state.shelfPhotoDataUrl = null;
          state.scannedQrBatches = [];

          window.ArbaStore.submitFieldSalesOrder({
            outletId: currentOutlet.code,
            outletName: currentOutlet.name,
            address: currentOutlet.address,
            city: currentOutlet.cityName,
            salesRep: activeRep,
            terms: state.selectedTerm,
            totalAmount: totalAmount,
            gpsDistance: state.gpsDistance,
            geofenceValid: Boolean(ctx.isCheckedInHere && !ctx.isGeofenceOutOfRange),
            geofenceReason: state.geofenceReason || '',
            notes: savedNotes,
            signatureDataUrl: savedSignature,
            signerName: currentOutlet.picName || 'Apoteker Penanggung Jawab',
            shelfPhotoDataUrl: savedPhoto,
            scannedQrBatches: savedQrBatches,
            items: items
          });

          openThermalReceiptModal(currentOutlet, items, totalAmount, activeRep, savedSignature, savedPhoto);
        }, 400);
      });
    }
  }

  // Modal Tambah Toko / Apotek Baru di Lapangan (Auto-GPS + Foto Depan Toko, tanpa pin manual)
  function openQuickUnlistedOutletModal(salesRep, outlets, mainContainer, currentOutlet) {
    var cityFallback = {
      Solo: { lat: -7.5682, lng: 110.8091 },
      Sukoharjo: { lat: -7.6819, lng: 110.8408 },
      Karanganyar: { lat: -7.5965, lng: 110.9461 },
      Klaten: { lat: -7.7056, lng: 110.6015 },
      Boyolali: { lat: -7.5305, lng: 110.5964 },
      Sragen: { lat: -7.4272, lng: 111.0221 }
    };
    var defaultCity = (currentOutlet && currentOutlet.city) || 'Solo';
    var baseCoords = cityFallback[defaultCity] || cityFallback.Solo;
    var capturedLat = baseCoords.lat;
    var capturedLng = baseCoords.lng;
    var gpsLocked = false;
    var photoDataUrl = null;
    var confirmedWithoutPhoto = false;

    var modalHtml = `
      <div class="modal-dialog max-w-md" style="max-width:420px;">
        <div class="modal-header">
          <div class="flex items-center gap-2 text-on-surface">
            <span class="material-symbols-outlined text-primary text-[20px]">add_business</span>
            <h3 class="font-bold text-sm">Tambah Toko / Apotek Baru</h3>
          </div>
          <button class="icon-btn" type="button" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-pwa-quick-outlet">
          <div class="modal-body text-xs space-y-3">
            <!-- Auto-GPS Status Strip (No manual coordinate pinning) -->
            <div id="quick-gps-bar" class="px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-[11px]" style="background:#f0fdfa; border:1px solid #99f6e4; color:#0f766e;">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="material-symbols-outlined text-[15px] shrink-0">my_location</span>
                <span id="quick-gps-status" class="font-semibold truncate">Mengambil lokasi GPS perangkat...</span>
              </div>
              <button type="button" id="btn-quick-refresh-gps" class="px-2 py-0.5 rounded text-[10px] font-bold bg-white border-0 cursor-pointer shrink-0" style="color:#005c55;">
                Segarkan
              </button>
            </div>

            <!-- Nearby Duplicate Guard -->
            <div id="quick-dup-box" style="display:none; background:#fffbeb; border:1px solid #fde68a; color:#92400e;" class="p-2.5 rounded-lg text-[11px] space-y-1.5"></div>

            <!-- Store Name -->
            <div class="space-y-1">
              <label for="quick-outlet-name" class="font-semibold text-on-surface block">Nama Toko / Apotek *</label>
              <input id="quick-outlet-name" type="text" required placeholder="Contoh: Apotek Berkah Kartasura" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs font-semibold" />
            </div>

            <!-- City & Type -->
            <div class="grid grid-cols-2 gap-2">
              <div class="space-y-1">
                <label for="quick-outlet-city" class="font-semibold text-on-surface block">Kota / Wilayah</label>
                <select id="quick-outlet-city" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs">
                  <option value="Solo" ${defaultCity === 'Solo' ? 'selected' : ''}>Surakarta / Solo</option>
                  <option value="Sukoharjo" ${defaultCity === 'Sukoharjo' ? 'selected' : ''}>Sukoharjo</option>
                  <option value="Karanganyar" ${defaultCity === 'Karanganyar' ? 'selected' : ''}>Karanganyar</option>
                  <option value="Klaten" ${defaultCity === 'Klaten' ? 'selected' : ''}>Klaten</option>
                  <option value="Boyolali" ${defaultCity === 'Boyolali' ? 'selected' : ''}>Boyolali</option>
                  <option value="Sragen" ${defaultCity === 'Sragen' ? 'selected' : ''}>Sragen</option>
                </select>
              </div>
              <div class="space-y-1">
                <label for="quick-outlet-type" class="font-semibold text-on-surface block">Tipe Toko</label>
                <select id="quick-outlet-type" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs">
                  <option value="Apotek Mandiri">Apotek Mandiri</option>
                  <option value="Toko Obat / Herbal">Toko Obat / Herbal</option>
                  <option value="Minimarket">Minimarket / Ritel</option>
                </select>
              </div>
            </div>

            <!-- Courier-Style Storefront Photo (Strongly Prompted) -->
            <div id="quick-photo-box" class="p-2.5 rounded-xl space-y-2" style="background:#f8fafc; border:1.5px dashed #94a3b8;">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-bold text-slate-900 flex items-center gap-1 text-[11px]">
                    <span class="material-symbols-outlined text-[15px] text-teal-700">photo_camera</span>
                    <span>Foto Depan Toko / Etalase</span>
                  </div>
                  <div id="quick-photo-status" class="text-[10px] text-slate-500">Disarankan untuk verifikasi lokasi kunjungan</div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <label for="quick-outlet-photo-file" class="px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer" style="background:#005c55; color:#fff;">
                    Ambil Foto
                  </label>
                  <input id="quick-outlet-photo-file" type="file" accept="image/*" capture="environment" style="display:none;" />
                  <button type="button" id="btn-quick-outlet-sample-photo" class="px-2 py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer border-0" style="background:#e2e8f0; color:#334155;" title="Gunakan foto contoh (jika tanpa kamera)">
                    Contoh
                  </button>
                </div>
              </div>
              <div id="quick-photo-preview-wrap" style="display:none;" class="rounded-lg overflow-hidden border border-slate-200">
                <img id="quick-photo-preview-img" src="" alt="Foto Depan Toko" style="width:100%; height:96px; object-fit:cover; display:block;" />
              </div>
            </div>

            <div id="quick-photo-warn" style="display:none; background:#fffbeb; border:1px solid #fde68a; color:#92400e;" class="p-2 rounded-lg text-[11px] font-semibold">
              Belum ada foto depan toko. Ambil foto dulu untuk bukti lokasi, atau tap <b>Simpan &amp; Pilih Outlet</b> sekali lagi untuk lanjut tanpa foto.
            </div>

            <!-- Optional Advanced Details (Collapsed by default; Term defaults to Konsinyasi) -->
            <details class="rounded-lg p-2.5" style="background:#f8fafc; border:1px solid #e2e8f0;">
              <summary class="text-[11px] font-bold text-slate-700 cursor-pointer">Detail Lanjutan (Opsional)</summary>
              <div class="space-y-2 mt-2.5">
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label for="quick-outlet-pic" class="font-semibold text-on-surface block text-[11px] mb-0.5">PIC / Apoteker</label>
                    <input id="quick-outlet-pic" type="text" placeholder="Nama PIC" class="w-full p-2 rounded-lg border border-border-subtle bg-white text-xs" />
                  </div>
                  <div>
                    <label for="quick-outlet-phone" class="font-semibold text-on-surface block text-[11px] mb-0.5">No. WhatsApp</label>
                    <input id="quick-outlet-phone" type="tel" placeholder="08xxxxxxxxxx" class="w-full p-2 rounded-lg border border-border-subtle bg-white text-xs font-mono" />
                  </div>
                </div>
                <div>
                  <label for="quick-outlet-address" class="font-semibold text-on-surface block text-[11px] mb-0.5">Alamat / Patokan</label>
                  <input id="quick-outlet-address" type="text" placeholder="Jl. Raya / patokan sekitar..." class="w-full p-2 rounded-lg border border-border-subtle bg-white text-xs" />
                </div>
                <div>
                  <label for="quick-outlet-terms" class="font-semibold text-on-surface block text-[11px] mb-0.5">Skema Pembayaran</label>
                  <select id="quick-outlet-terms" class="w-full p-2 rounded-lg border border-border-subtle bg-white text-xs">
                    <option value="Konsinyasi (Titip Jual)" selected>Konsinyasi (Titip Jual)</option>
                    <option value="Net 14 Hari">Net 14 Hari</option>
                    <option value="Net 30 Hari">Net 30 Hari</option>
                    <option value="COD Cash">COD / Cash</option>
                  </select>
                </div>
              </div>
            </details>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="submit" id="btn-quick-outlet-submit" class="btn btn-primary">Simpan &amp; Pilih Outlet</button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var gpsStatusEl = document.getElementById('quick-gps-status');
      var dupBoxEl = document.getElementById('quick-dup-box');
      var nameEl = document.getElementById('quick-outlet-name');
      var cityEl = document.getElementById('quick-outlet-city');
      var photoFileEl = document.getElementById('quick-outlet-photo-file');
      var sampleBtn = document.getElementById('btn-quick-outlet-sample-photo');
      var photoBox = document.getElementById('quick-photo-box');
      var photoStatus = document.getElementById('quick-photo-status');
      var previewWrap = document.getElementById('quick-photo-preview-wrap');
      var previewImg = document.getElementById('quick-photo-preview-img');
      var photoWarn = document.getElementById('quick-photo-warn');
      var formEl = document.getElementById('form-pwa-quick-outlet');

      function updateDuplicateSuggestions() {
        if (!dupBoxEl) return;
        var qName = nameEl ? nameEl.value.trim().toLowerCase() : '';
        var matches = [];
        (outlets || []).forEach(function (o) {
          var coords = window.ArbaStore.getOutletCoordinates
            ? window.ArbaStore.getOutletCoordinates(o)
            : { lat: o.lat, lng: o.lng };
          var distM = null;
          if (gpsLocked && coords && coords.lat && coords.lng && window.ArbaStore.haversineKm) {
            distM = Math.round(window.ArbaStore.haversineKm(capturedLat, capturedLng, coords.lat, coords.lng) * 1000);
          }
          var nearDist = distM !== null && distM <= 150;
          var nameHit = qName.length >= 4 && o.name.toLowerCase().indexOf(qName) !== -1;
          if (nearDist || nameHit) {
            matches.push({ outlet: o, distM: distM });
          }
        });

        if (matches.length === 0) {
          dupBoxEl.style.display = 'none';
          dupBoxEl.innerHTML = '';
          return;
        }

        dupBoxEl.style.display = 'block';
        dupBoxEl.style.background = '#fffbeb';
        dupBoxEl.style.border = '1px solid #fde68a';
        dupBoxEl.style.color = '#92400e';
        dupBoxEl.innerHTML = '<div class="font-bold">Outlet sudah ada di dekat sini / mirip:</div>' +
          matches.slice(0, 2).map(function (m) {
            var distTxt = m.distM !== null ? (' (' + m.distM + 'm)') : '';
            return '<div class="flex items-center justify-between gap-2 pt-1">' +
              '<span class="truncate">' + window.ArbaUtils.escapeHtml(m.outlet.name) + distTxt + '</span>' +
              '<button type="button" class="btn-quick-pick-existing px-2 py-0.5 rounded font-bold border-0 cursor-pointer shrink-0" style="background:#005c55; color:#fff;" data-code="' + window.ArbaUtils.escapeHtml(m.outlet.code) + '">Pakai ini</button>' +
              '</div>';
          }).join('');

        dupBoxEl.querySelectorAll('.btn-quick-pick-existing').forEach(function (btn) {
          btn.onclick = function () {
            var pickedCode = btn.getAttribute('data-code');
            state.selectedOutletCode = pickedCode;
            state.showEdDetails = false;
            state.showRestockDetails = false;
            state.activePwaTab = 'outlet';
            if (window.ArbaViews.b2bCrmMobile && window.ArbaViews.b2bCrmMobile.resetDetail) {
              window.ArbaViews.b2bCrmMobile.resetDetail();
            }
            window.ArbaApp.closeModal();
            var matchO = (outlets || []).find(function (o) { return o.code === pickedCode; });
            if (matchO && window.ArbaStore.setSelectedOutletId) {
              window.ArbaStore.setSelectedOutletId(matchO.id);
            } else if (mainContainer) {
              renderFieldSalesPwa(mainContainer);
            }
          };
        });
      }

      function captureDeviceGps() {
        if (gpsStatusEl) gpsStatusEl.textContent = 'Mengambil lokasi GPS perangkat...';
        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            function (pos) {
              capturedLat = Number(pos.coords.latitude.toFixed(5));
              capturedLng = Number(pos.coords.longitude.toFixed(5));
              gpsLocked = true;
              if (gpsStatusEl) gpsStatusEl.textContent = 'GPS Terkunci (' + capturedLat.toFixed(4) + ', ' + capturedLng.toFixed(4) + ')';
              updateDuplicateSuggestions();
            },
            function () {
              var c = (cityEl && cityFallback[cityEl.value]) || baseCoords;
              capturedLat = c.lat;
              capturedLng = c.lng;
              gpsLocked = false;
              if (gpsStatusEl) gpsStatusEl.textContent = 'GPS perangkat nonaktif · pakai titik kota';
              updateDuplicateSuggestions();
            },
            { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
          );
        } else {
          if (gpsStatusEl) gpsStatusEl.textContent = 'GPS tidak tersedia · pakai titik kota';
        }
      }

      function applyCapturedPhoto(dataUrl, label) {
        photoDataUrl = dataUrl;
        confirmedWithoutPhoto = false;
        if (photoWarn) photoWarn.style.display = 'none';
        if (photoBox) {
          photoBox.style.border = '1.5px solid #6ee7b7';
          photoBox.style.background = '#ecfdf5';
        }
        if (photoStatus) photoStatus.textContent = label || '✓ Foto depan toko siap dilampirkan';
        var safeUrl = window.ArbaUtils.safeImageDataUrl(dataUrl);
        if (previewImg && previewWrap && safeUrl) {
          previewImg.src = safeUrl;
          previewWrap.style.display = 'block';
        }
      }

      captureDeviceGps();
      if (nameEl) {
        setTimeout(function () { nameEl.focus(); }, 40);
        nameEl.oninput = updateDuplicateSuggestions;
      }
      if (cityEl) {
        cityEl.onchange = function () {
          if (!gpsLocked) {
            var c = cityFallback[cityEl.value] || cityFallback.Solo;
            capturedLat = c.lat;
            capturedLng = c.lng;
          }
        };
      }

      var refreshBtn = document.getElementById('btn-quick-refresh-gps');
      if (refreshBtn) refreshBtn.onclick = captureDeviceGps;

      if (photoFileEl) {
        photoFileEl.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var r = new FileReader();
          r.onload = function (ev) {
            applyCapturedPhoto(ev.target.result, '✓ Foto toko terunggah');
          };
          r.readAsDataURL(f);
        };
      }

      if (sampleBtn && window.ArbaAdvanced) {
        sampleBtn.onclick = function () {
          var nm = (nameEl && nameEl.value.trim()) || 'Outlet Baru';
          applyCapturedPhoto(
            window.ArbaAdvanced.generateSampleShelfPhotoDataUrl(nm, salesRep),
            '✓ Foto contoh terlampir'
          );
        };
      }

      if (formEl) {
        formEl.onsubmit = function (e) {
          e.preventDefault();
          if (!photoDataUrl && !confirmedWithoutPhoto) {
            confirmedWithoutPhoto = true;
            if (photoWarn) photoWarn.style.display = 'block';
            return;
          }

          var nameVal = nameEl ? nameEl.value.trim() : '';
          if (!nameVal) return;
          var cityVal = cityEl ? cityEl.value : 'Solo';
          var typeEl = document.getElementById('quick-outlet-type');
          var picEl = document.getElementById('quick-outlet-pic');
          var phoneEl = document.getElementById('quick-outlet-phone');
          var addrEl = document.getElementById('quick-outlet-address');
          var termsEl = document.getElementById('quick-outlet-terms');
          var addrVal = (addrEl && addrEl.value.trim()) || (cityVal + ' (GPS: ' + capturedLat.toFixed(4) + ', ' + capturedLng.toFixed(4) + ')');

          window.ArbaStore.addOutlet({
            name: nameVal,
            type: typeEl ? typeEl.value : 'Apotek Mandiri',
            city: cityVal,
            cityName: cityVal === 'Solo' ? 'Surakarta' : cityVal,
            lat: capturedLat,
            lng: capturedLng,
            salesRep: salesRep,
            picName: (picEl && picEl.value.trim()) || 'PIC Toko',
            picPhone: (phoneEl && phoneEl.value.trim()) || '62812000000',
            address: addrVal,
            terms: (termsEl && termsEl.value) || 'Konsinyasi (Titip Jual)'
          });

          var latestOutlets = window.ArbaStore.getState().outlets || [];
          var created = latestOutlets[0];
          var now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
          if (created) {
            state.selectedOutletCode = created.code;
            state.gpsOutletCode = created.code;
          }
          state.gpsCheckedIn = true;
          state.gpsDistance = gpsLocked ? 5 : 12;
          state.gpsCoords = capturedLat.toFixed(5) + ', ' + capturedLng.toFixed(5) + (gpsLocked ? ' (GPS Perangkat)' : ' (Titik Kota)');
          state.checkinTime = now + ' WIB';
          state.geofenceReason = '';
          state.showEdDetails = false;
          state.showRestockDetails = false;
          state.activePwaTab = 'outlet';
          if (photoDataUrl) {
            state.shelfPhotoDataUrl = photoDataUrl;
          }
          if (window.ArbaViews.b2bCrmMobile && window.ArbaViews.b2bCrmMobile.resetDetail) {
            window.ArbaViews.b2bCrmMobile.resetDetail();
          }

          window.ArbaApp.closeModal();
          var mc = mainContainer || document.getElementById('main-view-container');
          if (mc) renderFieldSalesPwa(mc);
        };
      }
    }, 30);
  }

  // Modal Pencatatan Kunjungan Tanpa Order (Canvassing / Visit-Only Log)
  function openVisitOnlyModal(outlet, salesRep, isCheckedIn) {
    var labels = window.ArbaStore.visitOutcomeLabels || {
      NO_ORDER_STOCK_FULL: 'Stok Outlet Masih Penuh',
      COLLECTION: 'Penagihan Faktur Jatuh Tempo',
      FOLLOW_UP: 'Follow-up Minggu Depan',
      PIC_ABSENT: 'PIC/Apoteker Sedang Tidak di Tempat',
      DISPLAY_CHECK: 'Cek Display & Merchandising'
    };

    var optionsHtml = Object.keys(labels)
      .filter(function (k) { return k !== 'ORDER'; })
      .map(function (k) {
        return `<option value="${k}">${labels[k]}</option>`;
      })
      .join('');

    var visitPhotoUrl = null;
    var resolvedDist = isCheckedIn ? state.gpsDistance : null;

    var modalHtml = `
      <div class="modal-dialog max-w-md" style="max-width:420px;">
        <div class="modal-header">
          <div class="flex items-center gap-2 text-on-surface">
            <span class="material-symbols-outlined text-primary text-[20px]">where_to_vote</span>
            <h3 class="font-bold text-sm">Catat Kunjungan Tanpa Order (Canvassing)</h3>
          </div>
          <button class="icon-btn" type="button" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs space-y-3">
          <div class="bg-surface-container-low p-3 rounded-lg border border-border-subtle/60 space-y-1">
            <div class="font-semibold text-on-surface">${window.ArbaUtils.escapeHtml(outlet.name)} (${window.ArbaUtils.escapeHtml(outlet.cityName)})</div>
            <div class="text-on-surface-variant">Sales Rep: <b>${window.ArbaUtils.escapeHtml(salesRep)}</b> · GPS: <b id="visit-only-gps-label">${isCheckedIn ? state.gpsDistance + 'm (Terverifikasi)' : 'Mengambil GPS perangkat...'}</b></div>
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Hasil Kunjungan Lapangan</label>
            <select id="visit-only-outcome" class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs font-medium">
              ${optionsHtml}
            </select>
          </div>

          <!-- Bukti Foto Lokasi / Rak (Verifikasi Kunjungan) -->
          <div class="p-2.5 rounded-lg border border-border-subtle bg-surface-container-low space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-semibold text-on-surface flex items-center gap-1">
                  <span class="material-symbols-outlined text-[15px] text-primary">photo_camera</span>
                  <span>Foto Bukti Kunjungan</span>
                </div>
                <div id="visit-only-photo-status" class="text-[10px] text-on-surface-variant">Opsional · disarankan untuk verifikasi lokasi</div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <label for="visit-only-photo-file" class="px-2.5 py-1 rounded bg-primary text-white text-[10px] font-bold cursor-pointer">Ambil Foto</label>
                <input id="visit-only-photo-file" type="file" accept="image/*" capture="environment" style="display:none;" />
                <button type="button" id="btn-visit-only-sample-photo" class="px-2 py-1 rounded bg-surface-container text-on-surface text-[10px] font-semibold cursor-pointer border-0">Contoh</button>
              </div>
            </div>
            <div id="visit-only-photo-preview-wrap" style="display:none;" class="rounded-lg overflow-hidden border border-border-subtle">
              <img id="visit-only-photo-preview-img" src="" alt="Bukti Kunjungan" style="width:100%; height:84px; object-fit:cover; display:block;" />
            </div>
          </div>

          <div class="space-y-1">
            <label class="font-semibold text-on-surface block">Catatan Kunjungan / Temuan Rak &amp; Faktur</label>
            <textarea
              id="visit-only-notes"
              rows="2"
              placeholder="Contoh: Stok Madu Randu di etalase masih 18 botol, jadwal repeat order 5 hari lagi..."
              class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs"
            ></textarea>
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" class="px-3.5 py-2 rounded-lg bg-surface-container text-on-surface text-xs font-semibold cursor-pointer border-0" onclick="window.ArbaApp.closeModal()">
              Batal
            </button>
            <button type="button" id="btn-save-visit-only" class="px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer border-0 flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px]">check</span>
              <span>Simpan Log Kunjungan</span>
            </button>
          </div>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var gpsLabel = document.getElementById('visit-only-gps-label');
      if (!isCheckedIn && typeof navigator !== 'undefined' && navigator.geolocation) {
        var targetCoords = window.ArbaStore.getOutletCoordinates
          ? window.ArbaStore.getOutletCoordinates(outlet)
          : { lat: outlet.lat || -7.5682, lng: outlet.lng || 110.8091 };
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            var realKm = window.ArbaStore.haversineKm
              ? window.ArbaStore.haversineKm(pos.coords.latitude, pos.coords.longitude, targetCoords.lat, targetCoords.lng)
              : 0.012;
            resolvedDist = Math.max(4, Math.round(realKm * 1000));
            if (gpsLabel) gpsLabel.textContent = resolvedDist + 'm (GPS Perangkat)';
          },
          function () {
            resolvedDist = Math.floor(8 + Math.random() * 12);
            if (gpsLabel) gpsLabel.textContent = resolvedDist + 'm (Check-in Otomatis)';
          },
          { enableHighAccuracy: true, timeout: 2500, maximumAge: 60000 }
        );
      } else if (!isCheckedIn && gpsLabel) {
        resolvedDist = Math.floor(8 + Math.random() * 12);
        gpsLabel.textContent = resolvedDist + 'm (Check-in Otomatis)';
      }

      var photoFile = document.getElementById('visit-only-photo-file');
      var sampleBtn = document.getElementById('btn-visit-only-sample-photo');
      var photoStatus = document.getElementById('visit-only-photo-status');
      var previewWrap = document.getElementById('visit-only-photo-preview-wrap');
      var previewImg = document.getElementById('visit-only-photo-preview-img');

      function setVisitPhoto(url, text) {
        visitPhotoUrl = url;
        if (photoStatus) photoStatus.textContent = text || '✓ Foto bukti kunjungan siap dilampirkan';
        var safeUrl = window.ArbaUtils.safeImageDataUrl(url);
        if (previewImg && previewWrap && safeUrl) {
          previewImg.src = safeUrl;
          previewWrap.style.display = 'block';
        }
      }

      if (photoFile) {
        photoFile.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var r = new FileReader();
          r.onload = function (ev) {
            setVisitPhoto(ev.target.result, '✓ Foto bukti kunjungan terunggah');
          };
          r.readAsDataURL(f);
        };
      }

      if (sampleBtn && window.ArbaAdvanced) {
        sampleBtn.onclick = function () {
          setVisitPhoto(
            window.ArbaAdvanced.generateSampleShelfPhotoDataUrl('KUNJUNGAN ' + outlet.name, salesRep),
            '✓ Foto bukti contoh terlampir'
          );
        };
      }

      var btnSave = document.getElementById('btn-save-visit-only');
      if (btnSave) {
        btnSave.onclick = function () {
          var outcomeEl = document.getElementById('visit-only-outcome');
          var notesEl = document.getElementById('visit-only-notes');
          var dist = resolvedDist !== null ? resolvedDist : (isCheckedIn ? state.gpsDistance : Math.floor(8 + Math.random() * 12));
          state.gpsCheckedIn = true;
          state.gpsOutletCode = outlet.code;
          state.gpsDistance = dist;

          var rawNote = notesEl ? notesEl.value.trim() : '';
          var verificationSuffix = visitPhotoUrl ? ('[Foto Bukti Terlampir · GPS ' + dist + 'm]') : '';
          var finalNotes = rawNote
            ? (verificationSuffix ? rawNote + ' ' + verificationSuffix : rawNote)
            : verificationSuffix;

          window.ArbaStore.logFieldVisit({
            salesRep: salesRep,
            outletId: outlet.code,
            outletName: outlet.name,
            outcome: outcomeEl ? outcomeEl.value : 'NO_ORDER_STOCK_FULL',
            gpsDistance: dist,
            geofenceValid: dist <= 200,
            geofenceReason: state.geofenceReason || '',
            notes: finalNotes
          });

          window.ArbaApp.closeModal();
          var mainContainer = document.getElementById('main-view-container');
          if (mainContainer) renderFieldSalesPwa(mainContainer);
        };
      }
    }, 30);
  }

  // 58mm Mobile Thermal Receipt Modal (Kuitansi Pengganti Konsinyasi / Nota)
  function openThermalReceiptModal(outlet, items, totalAmount, salesRepName, signatureDataUrl, shelfPhotoDataUrl) {
    var appSt = window.ArbaStore.getState();
    var isOnline = appSt.isOnline;
    var activeSales = salesRepName || appSt.currentSalesRep || 'Budi Santoso';
    var isConsign = /Konsinyasi/i.test(state.selectedTerm);
    var repLoad = (appSt.salesLoadings || []).find(function (l) { return l.salesRep === activeSales; });
    var bagLeft = repLoad ? (repLoad.items || []).reduce(function (s, it) { return s + (Number(it.returnedQty) || 0); }, 0) : null;
    var soldAmount = items.reduce(function (s, it) {
      return s + (Number(it.soldTracked || 0) * Number(it.unitPrice || 0));
    }, 0);

    var modalHtml = `
      <div class="modal-dialog max-w-sm" style="max-width:380px;">
        <div class="modal-header">
          <div class="flex items-center gap-2 text-slate-900">
            <span class="material-symbols-outlined text-emerald-600 text-[20px]">check_circle</span>
            <h3 class="font-bold text-xs">${isConsign ? 'Kuitansi Konsinyasi Baru Diterbitkan' : 'Nota Berhasil Disimpan'}</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div class="modal-body text-xs">
          <!-- Clean Monospace Thermal Receipt Simulation -->
          <div class="bg-slate-50 p-3.5 rounded-xl border border-dashed border-slate-300 font-mono text-[11px] text-slate-800 space-y-1.5 leading-tight" style="background:#f8fafc; border:1px dashed #cbd5e1; font-family:monospace; padding:0.875rem;">
            <div class="text-center pb-1 border-b border-dashed border-slate-300 text-center" style="border-bottom:1px dashed #cbd5e1; padding-bottom:0.35rem;">
              <div class="font-bold text-xs">CV ARBA'IN SURAKARTA</div>
              <div class="text-[10px] text-slate-500">${isConsign ? 'KUITANSI PENGGANTI KONSINYASI' : 'Distributor Produk Herbal Solo Raya'}</div>
            </div>

            <div class="text-[10px] py-1 border-b border-dashed border-slate-300 space-y-0.5 text-slate-600" style="border-bottom:1px dashed #cbd5e1; padding:0.35rem 0;">
              <div>Outlet: <b>${window.ArbaUtils.escapeHtml(outlet.name)}</b></div>
              <div>Sales: ${window.ArbaUtils.escapeHtml(activeSales)} (${window.ArbaUtils.escapeHtml(state.checkinTime)})</div>
              <div>Status: ${isOnline ? 'Tersinkron ke Pusat' : 'Tersimpan Offline'}</div>
              <div>Skema: ${window.ArbaUtils.escapeHtml(state.selectedTerm)}</div>
              ${bagLeft !== null ? `<div>Sisa Bawaan Sales: <b>${bagLeft} unit</b></div>` : ''}
            </div>

            <div class="py-1 space-y-1" style="padding:0.35rem 0;">
              ${items.map(function (it) {
                var soldNote = (isConsign && it.soldTracked !== undefined && it.soldTracked !== it.quantity)
                  ? ' (laku ' + it.soldTracked + ')'
                  : '';
                return `
                  <div class="flex justify-between" style="display:flex; justify-content:space-between;">
                    <span class="truncate max-w-[180px]">${window.ArbaUtils.escapeHtml(it.name)} x${it.quantity}${soldNote}</span>
                    <span class="font-semibold">${window.ArbaUtils.formatRupiah(it.subtotal)}</span>
                  </div>
                `;
              }).join('')}
            </div>

            <div class="pt-1.5 border-t border-dashed border-slate-300 space-y-0.5 text-xs text-slate-900" style="border-top:1px dashed #cbd5e1; padding-top:0.35rem;">
              <div class="flex justify-between font-bold" style="display:flex; justify-content:space-between;">
                <span>${isConsign ? 'NILAI KUITANSI:' : 'TOTAL:'}</span>
                <span>${window.ArbaUtils.formatRupiah(totalAmount)}</span>
              </div>
              ${isConsign && soldAmount > 0 && soldAmount !== totalAmount ? `
                <div class="flex justify-between text-[10px] text-teal-800" style="display:flex; justify-content:space-between;">
                  <span>Tagihan Barang Laku:</span>
                  <span>${window.ArbaUtils.formatRupiah(soldAmount)}</span>
                </div>
              ` : ''}
            </div>

            ${window.ArbaUtils.safeImageDataUrl(signatureDataUrl) ? `
              <div class="pt-2 mt-1 border-t border-dashed border-slate-300 text-center">
                <div class="text-[9px] text-slate-500 uppercase">Tanda Tangan Digital Apoteker / PIC</div>
                <img src="${window.ArbaUtils.safeImageDataUrl(signatureDataUrl)}" alt="TTD Apoteker" style="max-height:48px; margin:2px auto; display:block;" />
                <div class="text-[10px] font-bold text-slate-700">${window.ArbaUtils.escapeHtml(outlet.picName || 'Apoteker APA')}</div>
              </div>
            ` : ''}
          </div>

          <!-- Action buttons: WhatsApp Share + Thermal Print -->
          <div class="flex flex-col gap-2 pt-1">
            <button
              id="btn-thermal-share-wa"
              type="button"
              class="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border-0"
              style="background:#059669; color:#fff;"
            >
              <span class="material-symbols-outlined text-[16px]">share</span>
              <span>Kirim Kuitansi via WhatsApp Apotek</span>
            </button>
            <div class="flex gap-2">
              <button
                id="btn-thermal-print"
                type="button"
                class="flex-1 py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer border-0"
              >
                <span class="material-symbols-outlined text-[15px]">print</span>
                <span>Cetak Kuitansi</span>
              </button>
              <button
                id="btn-thermal-done"
                type="button"
                class="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-semibold cursor-pointer border-0"
                style="background:#0f172a; color:#fff;"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var btnWa = document.getElementById('btn-thermal-share-wa');
      if (btnWa) {
        btnWa.onclick = function () {
          var itemsText = items.map(function (it) {
            var sTxt = (isConsign && it.soldTracked !== undefined && it.soldTracked !== it.quantity) ? ' (laku ' + it.soldTracked + ')' : '';
            return `• ${it.name}: isi ulang ${it.quantity} unit${sTxt} (${window.ArbaUtils.formatRupiah(it.subtotal)})`;
          }).join('%0A');

          var headerTitle = isConsign ? '*KUITANSI PENGGANTI KONSINYASI - CV ARBA\'IN*' : '*NOTA PENJUALAN - CV ARBA\'IN*';
          var msg = `${headerTitle}%0AOutlet: ${outlet.name}%0ATanggal: ${new Date().toLocaleDateString('id-ID')}%0ASales: ${activeSales}%0ASkema: ${state.selectedTerm}%0A%0A*Rincian:*%0A${itemsText}%0A%0A*Nilai Kuitansi: ${window.ArbaUtils.formatRupiah(totalAmount)}*`;
          window.open(`https://wa.me/?text=${msg}`, '_blank');
        };
      }

      var btnPrint = document.getElementById('btn-thermal-print');
      if (btnPrint) {
        btnPrint.onclick = function () {
          window.ArbaApp.showToast('Struk dicetak ke printer Bluetooth 58mm', 'print');
          window.print();
        };
      }

      var btnDone = document.getElementById('btn-thermal-done');
      if (btnDone) {
        btnDone.onclick = function () {
          state.cart = {};
          window.ArbaApp.closeModal();
          var container = document.getElementById('main-view-container');
          if (container) renderFieldSalesPwa(container);
        };
      }
    }, 50);
  }

  // Modal Pengajuan Retur Konsinyasi & Barang Rusak / Near-ED (Ide 4)
  function openReturnModal(outlet, products, salesRep) {
    var consItems = outlet.consignmentItems || [];
    var skuOptions = products.map(function (p) {
      var ci = consItems.find(function (c) { return c.sku === p.sku; });
      var labelSuffix = ci ? ` (Titipan sisa ${ci.remainingQty})` : '';
      return `<option value="${p.sku}" data-batch="${window.ArbaUtils.escapeHtml((ci && ci.batch) || p.activeBatch)}">${window.ArbaUtils.escapeHtml(p.name)}${labelSuffix}</option>`;
    }).join('');

    var retPhotoUrl = null;
    var retSigUrl = null;

    var modalHtml = `
      <div class="modal-dialog max-w-md" style="max-width:420px;">
        <div class="modal-header">
          <div class="flex items-center gap-2 text-on-surface">
            <span class="material-symbols-outlined text-rose-600 text-[20px]">assignment_return</span>
            <h3 class="font-bold text-sm">Ajukan Retur / Tarik Konsinyasi CDOB</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-pwa-return">
          <div class="modal-body text-xs space-y-3">
            <div class="bg-surface-container-low p-2.5 rounded-lg border border-border-subtle/60">
              <div class="font-bold text-on-surface">${window.ArbaUtils.escapeHtml(outlet.name)}</div>
              <div class="text-[11px] text-on-surface-variant">PIC: ${window.ArbaUtils.escapeHtml(outlet.picName)} · Sales: ${window.ArbaUtils.escapeHtml(salesRep)}</div>
            </div>

            <div class="space-y-1">
              <label class="font-semibold text-on-surface block">Produk SKU yang Diretur</label>
              <select id="ret-sku" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs">
                ${skuOptions}
              </select>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div class="space-y-1">
                <label class="font-semibold text-on-surface block">Nomor Batch</label>
                <input id="ret-batch" type="text" value="${window.ArbaUtils.escapeHtml((consItems[0] && consItems[0].batch) || (products[0] && products[0].activeBatch) || '')}" required class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface font-mono text-xs" />
              </div>
              <div class="space-y-1">
                <label class="font-semibold text-on-surface block">Qty Retur (Unit)</label>
                <input id="ret-qty" type="number" min="1" max="500" value="4" required class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface font-mono font-bold text-xs" />
              </div>
            </div>

            <div class="space-y-1">
              <label class="font-semibold text-on-surface block">Alasan Retur CDOB</label>
              <select id="ret-reason" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs">
                <option value="Mendekati ED (<30 Hari)">Mendekati ED (&lt;30 Hari)</option>
                <option value="Kemasan Rusak / Segel Bocor">Kemasan Rusak / Segel Bocor</option>
                <option value="Tarik Konsinyasi Lambat Laku">Tarik Konsinyasi Lambat Laku</option>
                <option value="Penarikan Batch Recall CDOB">Penarikan Batch Recall CDOB</option>
              </select>
            </div>

            <div class="space-y-1">
              <label class="font-semibold text-on-surface block">Catatan Kondisi Fisik</label>
              <input id="ret-note" type="text" placeholder="Contoh: Segel luar penyok / ditarik dari rak depan..." class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs" />
            </div>

            <div class="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle/40">
              <div>
                <div class="font-semibold text-on-surface">Foto Bukti Barang Retur</div>
                <div id="ret-photo-status" class="text-[10px] text-on-surface-variant">Opsional</div>
              </div>
              <div class="flex items-center gap-1.5">
                <label for="ret-photo-file" class="px-2.5 py-1 rounded bg-surface-container text-on-surface text-[10px] font-semibold cursor-pointer">Upload</label>
                <input id="ret-photo-file" type="file" accept="image/*" capture="environment" style="display:none;" />
                <button type="button" id="btn-ret-sample-photo" class="px-2.5 py-1 rounded bg-primary text-white text-[10px] font-semibold cursor-pointer border-0">Ambil Bukti</button>
              </div>
            </div>

            <div class="pt-1 border-t border-border-subtle/40">
              <div class="flex items-center justify-between mb-1">
                <span class="font-semibold text-on-surface">TTD Serah Terima Apoteker</span>
                <button type="button" id="btn-ret-clear-sig" class="text-[10px] text-primary font-semibold bg-transparent border-0 cursor-pointer">Hapus TTD</button>
              </div>
              <canvas id="ret-sig-canvas" width="320" height="64" style="width:100%; height:64px; border:1px dashed #94a3b8; border-radius:8px; background:#fff; touch-action:none;"></canvas>
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="submit" class="btn btn-primary">Kirim Retur ke QC Gudang</button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var skuSel = document.getElementById('ret-sku');
      var batchInp = document.getElementById('ret-batch');
      if (skuSel && batchInp) {
        skuSel.onchange = function () {
          var opt = skuSel.options[skuSel.selectedIndex];
          if (opt && opt.getAttribute('data-batch')) batchInp.value = opt.getAttribute('data-batch');
        };
      }

      var btnSamplePhoto = document.getElementById('btn-ret-sample-photo');
      var photoFile = document.getElementById('ret-photo-file');
      var photoStatus = document.getElementById('ret-photo-status');
      if (btnSamplePhoto && window.ArbaAdvanced) {
        btnSamplePhoto.onclick = function () {
          retPhotoUrl = window.ArbaAdvanced.generateSampleShelfPhotoDataUrl('RETUR ' + outlet.name, salesRep);
          if (photoStatus) photoStatus.textContent = '✓ Foto bukti retur terlampir';
        };
      }
      if (photoFile) {
        photoFile.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var r = new FileReader();
          r.onload = function (ev) {
            retPhotoUrl = ev.target.result;
            if (photoStatus) photoStatus.textContent = '✓ Foto bukti retur terunggah';
          };
          r.readAsDataURL(f);
        };
      }

      var canvas = document.getElementById('ret-sig-canvas');
      if (canvas && canvas.getContext) {
        var ctx2d = canvas.getContext('2d');
        ctx2d.strokeStyle = '#0f172a';
        ctx2d.lineWidth = 2;
        ctx2d.lineCap = 'round';
        var isDraw = false;
        var getP = function (ev) {
          var r = canvas.getBoundingClientRect();
          var cx = ev.touches && ev.touches[0] ? ev.touches[0].clientX : ev.clientX;
          var cy = ev.touches && ev.touches[0] ? ev.touches[0].clientY : ev.clientY;
          return { x: (cx - r.left) * (canvas.width / r.width), y: (cy - r.top) * (canvas.height / r.height) };
        };
        canvas.onmousedown = function (ev) { isDraw = true; var p = getP(ev); ctx2d.beginPath(); ctx2d.moveTo(p.x, p.y); };
        canvas.onmousemove = function (ev) { if (!isDraw) return; var p = getP(ev); ctx2d.lineTo(p.x, p.y); ctx2d.stroke(); };
        canvas.onmouseup = function () { if (isDraw) { isDraw = false; retSigUrl = canvas.toDataURL('image/png'); } };
        canvas.addEventListener('touchstart', function (ev) { isDraw = true; var p = getP(ev); ctx2d.beginPath(); ctx2d.moveTo(p.x, p.y); }, { passive: true });
        canvas.addEventListener('touchmove', function (ev) { if (!isDraw) return; if (ev.cancelable) ev.preventDefault(); var p = getP(ev); ctx2d.lineTo(p.x, p.y); ctx2d.stroke(); }, { passive: false });
        canvas.addEventListener('touchend', function () { if (isDraw) { isDraw = false; retSigUrl = canvas.toDataURL('image/png'); } });
        var btnClr = document.getElementById('btn-ret-clear-sig');
        if (btnClr) btnClr.onclick = function () { ctx2d.clearRect(0, 0, canvas.width, canvas.height); retSigUrl = null; };
      }

      var form = document.getElementById('form-pwa-return');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          window.ArbaStore.submitProductReturn({
            outletId: outlet.id || outlet.code,
            sku: document.getElementById('ret-sku').value,
            batch: document.getElementById('ret-batch').value.trim(),
            qty: Number(document.getElementById('ret-qty').value) || 1,
            reason: document.getElementById('ret-reason').value,
            conditionNote: document.getElementById('ret-note').value.trim(),
            signatureDataUrl: retSigUrl,
            photoDataUrl: retPhotoUrl,
            salesRep: salesRep
          });
          window.ArbaApp.closeModal();
          var mc = document.getElementById('main-view-container');
          if (mc) renderFieldSalesPwa(mc);
        };
      }
    }, 30);
  }

  // Modal Input Penagihan / Pelunasan Piutang Lapangan (Ide 5)
  function openCollectionModal(outlet, salesRep) {
    var outstanding = Number(outlet.creditUsed) || 0;
    var defaultPay = outstanding > 0 ? outstanding : 1000000;
    var proofUrl = null;

    var modalHtml = `
      <div class="modal-dialog max-w-md" style="max-width:420px;">
        <div class="modal-header">
          <div class="flex items-center gap-2 text-on-surface">
            <span class="material-symbols-outlined text-amber-600 text-[20px]">payments</span>
            <h3 class="font-bold text-sm">Input Pelunasan / Cicilan Piutang</h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-pwa-collection">
          <div class="modal-body text-xs space-y-3">
            <div class="bg-surface-container-low p-3 rounded-lg border border-border-subtle/60 space-y-1">
              <div class="flex items-center justify-between">
                <span class="font-bold text-on-surface">${window.ArbaUtils.escapeHtml(outlet.name)}</span>
                <span class="badge ${outlet.creditStatus === 'Overdue' ? 'badge-danger' : (outlet.creditStatus === 'Perhatian' ? 'badge-warning' : 'badge-success')}">${window.ArbaUtils.escapeHtml(outlet.creditStatus)}</span>
              </div>
              <div class="flex items-center justify-between text-[11px] text-on-surface-variant">
                <span>Sisa Piutang Berjalan:</span>
                <b class="font-mono text-sm ${outstanding > 0 ? 'text-rose-600' : 'text-emerald-700'}">${window.ArbaUtils.formatRupiah(outstanding)}</b>
              </div>
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <label class="font-semibold text-on-surface">Nominal Pembayaran (Rp)</label>
                ${outstanding > 0 ? `
                  <div class="flex items-center gap-1">
                    <button type="button" class="btn-col-pct px-2 py-0.5 rounded bg-surface-container text-[10px] font-bold cursor-pointer border-0" data-amt="${Math.round(outstanding * 0.5)}">50%</button>
                    <button type="button" class="btn-col-pct px-2 py-0.5 rounded bg-primary text-white text-[10px] font-bold cursor-pointer border-0" data-amt="${outstanding}">Lunas 100%</button>
                  </div>
                ` : ''}
              </div>
              <input id="col-amount" type="number" min="10000" step="1000" value="${defaultPay}" required class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface text-on-surface font-mono font-bold text-sm" />
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div class="space-y-1">
                <label class="font-semibold text-on-surface block">Metode Bayar</label>
                <select id="col-method" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs">
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="Tunai">Tunai (Cash Sales)</option>
                  <option value="QRIS">QRIS CV Arba'in</option>
                </select>
              </div>
              <div class="space-y-1">
                <label class="font-semibold text-on-surface block">No. Referensi / Struk</label>
                <input id="col-ref" type="text" value="PAY-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface font-mono text-xs" />
              </div>
            </div>

            <div class="space-y-1">
              <label class="font-semibold text-on-surface block">Catatan Penagihan</label>
              <input id="col-notes" type="text" placeholder="Contoh: Diterima oleh bagian keuangan apotek..." class="w-full p-2 rounded-lg border border-border-subtle bg-surface text-on-surface text-xs" />
            </div>

            <div class="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle/40">
              <div>
                <div class="font-semibold text-on-surface flex items-center gap-1">
                  <span>Bukti Transfer / Kuitansi</span>
                  ${window.ArbaApp.infoBtn('Opsional sebagai lampiran bukti. Pencatatan pembayaran ini otomatis mengurangi piutang dan membuka blokir kredit.', 'Informasi bukti bayar')}
                </div>
                <div id="col-photo-status" class="text-[10px] text-on-surface-variant">Opsional</div>
              </div>
              <div class="flex items-center gap-1.5">
                <label for="col-proof-file" class="px-2.5 py-1 rounded bg-surface-container text-on-surface text-[10px] font-semibold cursor-pointer">Upload</label>
                <input id="col-proof-file" type="file" accept="image/*" capture="environment" style="display:none;" />
                <button type="button" id="btn-col-sample-proof" class="px-2.5 py-1 rounded bg-primary text-white text-[10px] font-semibold cursor-pointer border-0">Foto Bukti</button>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="submit" class="btn btn-primary">Simpan Pelunasan Piutang</button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    setTimeout(function () {
      var amtInp = document.getElementById('col-amount');
      document.querySelectorAll('.btn-col-pct').forEach(function (btn) {
        btn.onclick = function () {
          if (amtInp) amtInp.value = btn.getAttribute('data-amt');
        };
      });

      var btnSample = document.getElementById('btn-col-sample-proof');
      var fileInp = document.getElementById('col-proof-file');
      var statusEl = document.getElementById('col-photo-status');
      if (btnSample && window.ArbaAdvanced) {
        btnSample.onclick = function () {
          proofUrl = window.ArbaAdvanced.generateSampleShelfPhotoDataUrl('BUKTI BAYAR ' + outlet.name, salesRep);
          if (statusEl) statusEl.textContent = '✓ Foto bukti bayar terlampir';
        };
      }
      if (fileInp) {
        fileInp.onchange = function (e) {
          var f = e.target.files && e.target.files[0];
          if (!f) return;
          var r = new FileReader();
          r.onload = function (ev) {
            proofUrl = ev.target.result;
            if (statusEl) statusEl.textContent = '✓ Bukti bayar berhasil diunggah';
          };
          r.readAsDataURL(f);
        };
      }

      var form = document.getElementById('form-pwa-collection');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          window.ArbaStore.recordDebtCollection({
            outletId: outlet.id || outlet.code,
            amount: Number(document.getElementById('col-amount').value) || 0,
            method: document.getElementById('col-method').value,
            referenceNo: document.getElementById('col-ref').value.trim(),
            notes: document.getElementById('col-notes').value.trim(),
            proofPhotoDataUrl: proofUrl,
            salesRep: salesRep,
            gpsDistance: state.gpsDistance
          });
          window.ArbaApp.closeModal();
          var mc = document.getElementById('main-view-container');
          if (mc) renderFieldSalesPwa(mc);
        };
      }
    }, 30);
  }

  window.ArbaViews.renderFieldSalesPwa = renderFieldSalesPwa;
  window.ArbaViews.setFieldSalesTab = function (tab) {
    if (['outlet', 'order', 'mitra', 'akun'].indexOf(tab) !== -1) {
      state.activePwaTab = tab;
      if (tab === 'mitra' && window.ArbaViews.b2bCrmMobile && window.ArbaViews.b2bCrmMobile.resetDetail) {
        window.ArbaViews.b2bCrmMobile.resetDetail();
      }
    }
  };
})();
