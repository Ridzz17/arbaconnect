/**
 * ArbaConnect ERP - Floating ArbaCopilot AI Drawer & Hybrid Intelligence Engine
 * Mendukung Quick Prompts sesuai peran (RBAC) + Tanya Jawab Bebas (Gemini API / Offline Fallback)
 */
(function () {
  'use strict';

  var isOpen = false;
  var isSending = false;
  var activeModeLabel = 'Hybrid Lokal';
  var lastRenderedRole = null;
  var lastUserId = null;
  var historyLoadedForUserId = null;
  var messages = [];

  var ROLE_QUICK_PROMPTS = {
    'executive': [
      { label: 'Briefing Hari Ini', prompt: 'Apa 3 hal paling mendesak di operasional CV Arba\'in hari ini?' },
      { label: 'Stok & Near-ED', prompt: 'Produk apa yang di bawah ROP atau mendekati ED <30 hari?' },
      { label: 'Piutang & Churn', prompt: 'Outlet mana yang piutangnya overdue atau berisiko churn dingin?' },
      { label: 'Draf WA Tagihan', prompt: 'Buatkan draf pesan WhatsApp penagihan yang sopan untuk apotek menunggak.' }
    ],
    'super-admin': [
      { label: 'Briefing Hari Ini', prompt: 'Apa 3 hal paling mendesak di operasional CV Arba\'in hari ini?' },
      { label: 'Stok & Near-ED', prompt: 'Produk apa yang di bawah ROP atau mendekati ED <30 hari?' },
      { label: 'Piutang & Churn', prompt: 'Outlet mana yang piutangnya overdue atau berisiko churn dingin?' },
      { label: 'Retur & Geofence', prompt: 'Bagaimana status retur CDOB, BAP pemusnahan, dan alert geofence >200m?' }
    ],
    'inventory': [
      { label: 'Alarm ROP Gudang', prompt: 'SKU mana saja yang stoknya di bawah ROP dan perlu PO restock?' },
      { label: 'Batch Near-ED', prompt: 'Cek batch produk yang mendekati tanggal kedaluwarsa atau dikarantina.' },
      { label: 'Retur & BAP CDOB', prompt: 'Berapa retur menunggu QC gudang dan karantina yang siap cetak BAP?' },
      { label: 'Ringkasan Gudang', prompt: 'Berikan ringkasan kondisi gudang Kartasura saat ini.' }
    ],
    'sales-ops': [
      { label: 'Order Tertahan', prompt: 'Ada berapa order pending dan order yang ditahan Near-ED saat ini?' },
      { label: 'Piutang Overdue', prompt: 'Daftar apotek dengan piutang overdue dan perlu penagihan segera.' },
      { label: 'Draf WA Tagihan', prompt: 'Buatkan draf pesan WhatsApp penagihan piutang untuk apotek.' },
      { label: 'Alert Geofence', prompt: 'Apakah ada transaksi sales di luar radius geofence >200m?' }
    ],
    'field-sales': [
      { label: 'Saran Order Outlet', prompt: 'Berikan rekomendasi saran order untuk outlet yang sedang saya pilih.' },
      { label: 'Piutang Wilayah', prompt: 'Cek sisa piutang dan status kredit outlet di rute saya.' },
      { label: 'Draf WA Follow-up', prompt: 'Buatkan draf pesan WhatsApp follow-up restock untuk apotek.' },
      { label: 'Panduan Retur CDOB', prompt: 'Bagaimana prosedur pengajuan retur barang rusak atau Near-ED di lapangan?' }
    ]
  };

  function getActiveRole(state) {
    if (!state || !state.currentUser) return 'executive';
    if (state.currentUser.role === 'super-admin') {
      return state.currentRole || 'super-admin';
    }
    return state.currentUser.role || 'executive';
  }

  function escapeText(str) {
    if (window.ArbaUtils && typeof window.ArbaUtils.escapeHtml === 'function') {
      return window.ArbaUtils.escapeHtml(str);
    }
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatRupiah(num) {
    if (window.ArbaUtils && typeof window.ArbaUtils.formatRupiah === 'function') {
      return window.ArbaUtils.formatRupiah(num);
    }
    return 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
  }

  function renderSafeMarkdown(rawText) {
    var safe = escapeText(rawText || '');
    var lines = safe.split('\n');
    var htmlParts = [];
    var inList = false;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var formatted = line
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');

      if (/^\s*[-*]\s+/.test(line)) {
        if (!inList) {
          htmlParts.push('<ul class="arba-copilot-list">');
          inList = true;
        }
        htmlParts.push('<li>' + formatted.replace(/^\s*[-*]\s+/, '') + '</li>');
      } else {
        if (inList) {
          htmlParts.push('</ul>');
          inList = false;
        }
        if (formatted.trim() === '') {
          htmlParts.push('<div class="arba-copilot-spacer"></div>');
        } else {
          htmlParts.push('<p class="arba-copilot-p">' + formatted + '</p>');
        }
      }
    }
    if (inList) htmlParts.push('</ul>');
    return htmlParts.join('');
  }

  function filterNavActionsForUser(actions, st) {
    var allowedPaths = (window.ArbaStore && typeof window.ArbaStore.getAllowedPathsForUser === 'function' && st && st.currentUser)
      ? window.ArbaStore.getAllowedPathsForUser(st.currentUser)
      : ['executive-dashboard', 'inventory-stock-ledger', 'b2b-crm-directory', 'order-approval-queue', 'field-sales-pwa-preview', 'user-profile-settings'];
    var seen = {};
    return (Array.isArray(actions) ? actions : []).filter(function (a) {
      if (!a || !a.path || allowedPaths.indexOf(a.path) === -1) return false;
      var k = a.path + '|' + (a.sectionId || '');
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    }).slice(0, 3);
  }

  function inferLocalNavActions(rawText, replyText, st) {
    var q = String((rawText || '') + ' ' + (replyText || '')).toLowerCase();
    var actions = [];
    if (/retur|bap|karantina|credit note/i.test(q)) {
      actions.push({ path: 'inventory-stock-ledger', sectionId: 'sec-inv-returns', label: 'Buka Retur & BAP CDOB' });
    } else if (/audit log|log audit|jejak barang|traceability/i.test(q)) {
      actions.push({ path: 'inventory-stock-ledger', sectionId: 'sec-inv-audit', label: 'Buka Audit Log Terpisah' });
    } else if (/rop|stok|gudang|buku besar|fefo|near-ed/i.test(q)) {
      actions.push({ path: 'inventory-stock-ledger', sectionId: 'sec-inv-ledger', label: 'Buka Stok & Buku Besar' });
    }
    if (/piutang|overdue|aging|kredit|crm|outlet/i.test(q)) {
      actions.push({ path: 'b2b-crm-directory', sectionId: 'sec-crm-aging', label: 'Buka Umur Piutang & CRM' });
    }
    if (/churn|dingin|dasbor|briefing|omset/i.test(q)) {
      actions.push({ path: 'executive-dashboard', sectionId: 'sec-exec-churn-aging', label: 'Buka Dasbor & Radar Churn' });
    }
    if (/verifikasi|faktur|order pending|geofence/i.test(q)) {
      actions.push({ path: 'order-approval-queue', sectionId: '', label: 'Buka Verifikasi Order' });
    }
    if (/pwa|sales lapangan|check-in|saran order/i.test(q)) {
      actions.push({ path: 'field-sales-pwa-preview', sectionId: '', label: 'Buka Field Sales PWA' });
    }
    if (/manajemen user|kelola user|pengguna|akun/i.test(q)) {
      actions.push({ path: 'user-management', sectionId: '', label: 'Buka Manajemen Pengguna' });
    }
    if (/profil|ganti password|2fa/i.test(q)) {
      actions.push({ path: 'user-profile-settings', sectionId: '', label: 'Buka Pengaturan Profil' });
    }
    return filterNavActionsForUser(actions, st);
  }

  function navigateToTarget(path, sectionId) {
    var st = window.ArbaStore ? window.ArbaStore.getState() : null;
    if (!path) return;
    if (window.ArbaStore && typeof window.ArbaStore.getAllowedPathsForUser === 'function' && st && st.currentUser) {
      var allowed = window.ArbaStore.getAllowedPathsForUser(st.currentUser);
      if (allowed.indexOf(path) === -1) {
        if (window.ArbaApp && window.ArbaApp.showToast) {
          window.ArbaApp.showToast('Akses ke halaman tujuan dibatasi oleh peran Anda', 'lock');
        }
        return;
      }
    }
    if (window.ArbaApp && typeof window.ArbaApp.navigate === 'function') {
      window.ArbaApp.navigate(path);
    } else if (window.ArbaStore && typeof window.ArbaStore.setPath === 'function') {
      window.ArbaStore.setPath(path);
    }

    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      isOpen = false;
      render();
    }

    if (sectionId) {
      setTimeout(function () {
        if (path === 'executive-dashboard' && window.ArbaViews && typeof window.ArbaViews.focusExecutiveSection === 'function') {
          window.ArbaViews.focusExecutiveSection(sectionId);
        } else if (path === 'inventory-stock-ledger' && window.ArbaViews && typeof window.ArbaViews.focusInventorySection === 'function') {
          window.ArbaViews.focusInventorySection(sectionId);
        }
        setTimeout(function () {
          var el = document.getElementById(sectionId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            el.classList.add('arba-copilot-target-highlight');
            setTimeout(function () {
              el.classList.remove('arba-copilot-target-highlight');
            }, 2200);
          }
        }, 60);
      }, 120);
    }
  }

  function generateLocalClientAiReply(rawText) {
    var store = window.ArbaStore;
    if (!store) {
      return 'Data ERP belum siap. Silakan muat ulang halaman.';
    }
    var st = store.getState();
    var analytics = store.getAnalytics ? store.getAnalytics() : {};
    var aging = store.getArAgingReport ? store.getArAgingReport() : { totalReceivables: 0, overdueOutletsCount: 0, rows: [] };
    var dormant = (analytics.dormantOutlets || []);
    var returnsList = st.returns || [];
    var q = String(rawText || '').toLowerCase();
    var userName = (st.currentUser && st.currentUser.name) || 'Pengguna';

    if (/saran order|rekomendasi|outlet.*pilih/i.test(q) && store.getSuggestedOrderForOutlet) {
      var sug = store.getSuggestedOrderForOutlet(st.selectedOutletId);
      if (sug) {
        var sugLines = ['**Saran Order Cerdas — ' + sug.outletName + ':**', sug.summaryReason];
        sug.items.forEach(function (it) {
          sugLines.push('- **' + it.name + '**: **' + it.suggestedQty + ' unit** (' + formatRupiah(it.subtotal) + ') — *' + it.reason + '*');
        });
        sugLines.push('- Estimasi Total: **' + formatRupiah(sug.totalEstimated) + '**');
        return sugLines.join('\n');
      }
    }

    if (/draft|pesan\s*wa|whatsapp|tagihan|follow-up/i.test(q)) {
      var targetOutlet = (st.outlets || []).find(function (o) { return o.creditStatus === 'Overdue'; }) ||
        (st.outlets || []).find(function (o) { return o.id === st.selectedOutletId; }) ||
        (st.outlets || [])[0];
      if (targetOutlet) {
        return [
          '**Draf Pesan WhatsApp untuk ' + targetOutlet.name + ':**',
          '',
          '"Assalamu\'alaikum ' + (targetOutlet.picName || 'Bapak/Ibu') + ', kami dari CV Arba\'in Solo Raya menginformasikan saldo tagihan berjalan sebesar **' + formatRupiah(targetOutlet.creditUsed || 0) + '** (' + (targetOutlet.terms || 'Net 30') + ') sekaligus menawarkan restock produk herbal terlaris untuk rute ' + (targetOutlet.cityName || 'Solo Raya') + '. Mohon konfirmasinya, terima kasih."',
          '',
          'Salin pesan di atas atau gunakan tombol **WA** di menu CRM / Radar Apotek Dingin.'
        ].join('\n');
      }
    }

    if (/rop|stok|gudang|menipis/i.test(q) && !/piutang|overdue|kredit|retur/i.test(q)) {
      var low = analytics.belowRop || [];
      var near = analytics.nearExpiry || [];
      var lines = ['**Status Stok Gudang Kartasura (Mode Offline):**'];
      if (low.length) {
        lines.push('- **Di Bawah ROP (' + low.length + ' SKU):**');
        low.forEach(function (p) {
          lines.push('  - `' + p.sku + '` **' + p.name + '**: sisa **' + p.stock + ' unit** (ROP: ' + p.rop + ')');
        });
      } else {
        lines.push('- Seluruh SKU aman di atas ROP.');
      }
      if (near.length) {
        lines.push('- **Near-ED / Karantina (' + near.length + ' SKU):** ' + near.map(function (p) { return p.name + ' (`' + p.activeBatch + '`)'; }).join(', '));
      }
      return lines.join('\n');
    }

    if (/ed\b|expired|kedaluwarsa|fefo|retur|bap|karantina|prosedur/i.test(q)) {
      var pQc = returnsList.filter(function (r) { return r.status === 'PENDING_QC'; }).length;
      var qCn = returnsList.filter(function (r) { return r.status === 'QUARANTINED_CREDIT_NOTE'; }).length;
      var dBap = returnsList.filter(function (r) { return r.status === 'DESTROYED_BAP'; }).length;
      return [
        '**Kepatuhan FEFO, Retur & BAP CDOB:**',
        '- **Produk Near-ED/Karantina:** ' + (analytics.nearExpiry || []).map(function (p) { return '**' + p.name + '** (' + p.fefoStatus + ')'; }).join(', '),
        '- **Siklus Retur Konsinyasi:** **' + pQc + '** menunggu QC, **' + qCn + '** dikarantina siap BAP, **' + dBap + '** selesai BAP pemusnahan.',
        '- **Prosedur Lapangan:** Sales buka PWA → klik **Retur CDOB** → pilih batch, alasan, foto & TTD Apoteker → Admin Gudang verifikasi ke Karantina + Credit Note otomatis.'
      ].join('\n');
    }

    if (/piutang|overdue|kredit|aging|wilayah|churn|dingin/i.test(q)) {
      var overRows = (aging.rows || []).filter(function (r) { return r.creditStatus === 'Overdue' || r.bucket === '>60'; });
      return [
        '**Ringkasan Piutang (AR Aging) & Churn Radar:**',
        '- Total Piutang Berjalan: **' + formatRupiah(aging.totalReceivables) + '** (Overdue: **' + aging.overdueOutletsCount + '** outlet)',
        '- Bucket: 0–30 hr **' + formatRupiah(aging.d0_30) + '** · 31–60 hr **' + formatRupiah(aging.d31_60) + '** · >60 hr **' + formatRupiah(aging.d60_plus) + '**',
        '- Outlet Overdue prioritas: ' + (overRows.map(function (r) { return '**' + r.outletName + '** (' + formatRupiah(r.balance) + ')'; }).join(', ') || 'Tidak ada'),
        '- **Radar Apotek Dingin:** **' + dormant.length + ' outlet** melewati siklus repeat order (' + dormant.slice(0, 3).map(function (d) { return d.outletName + ' ' + d.daysSinceOrder + ' hr'; }).join(', ') + ').'
      ].join('\n');
    }

    if (/order|geofence|alert|mendesak|briefing|hari ini|ringkasan/i.test(q)) {
      return [
        '**Morning Briefing ArbaConnect — ' + userName + ':**',
        '- **Stok Di Bawah ROP:** ' + (analytics.belowRop ? analytics.belowRop.length : 0) + ' SKU · **Near-ED:** ' + (analytics.nearExpiry ? analytics.nearExpiry.length : 0) + ' SKU',
        '- **Order Pending:** ' + (analytics.pendingOrders || 0) + ' faktur · **Alert Geofence (>200m):** ' + (analytics.geofenceAlertsCount || 0),
        '- **Retur QC Pending:** ' + (analytics.pendingReturnsCount || 0) + ' · **Karantina Siap BAP:** ' + (analytics.quarantinedReturnsCount || 0),
        '- **Piutang Berjalan:** ' + formatRupiah(aging.totalReceivables) + ' (' + aging.overdueOutletsCount + ' overdue)',
        '- **Apotek Dingin (Churn):** ' + dormant.length + ' mitra perlu follow-up.'
      ].join('\n');
    }

    return [
      'Halo **' + userName + '**, ArbaCopilot berjalan di **Mode Lokal / Offline** (0 biaya API).',
      'Saat ini terpantau **' + (st.products || []).length + ' SKU**, **' + (st.outlets || []).length + ' outlet**, dan **' + (analytics.pendingOrders || 0) + ' order pending**.',
      'Silakan pilih salah satu *Quick Prompts* di atas atau tanyakan tentang **stok ROP, Near-ED, piutang overdue, retur BAP, saran order, atau draf WA**.'
    ].join('\n');
  }

  function ensureWelcomeMessage(state) {
    if (messages.length > 0) return;
    var userName = (state && state.currentUser && state.currentUser.name) || 'Rekan Tim';
    messages.push({
      role: 'assistant',
      isWelcome: true,
      text: 'Halo **' + userName + '**! Saya **ArbaCopilot**, asisten AI operasional ArbaConnect ERP.\n\nPilih *Quick Prompt* di atas atau ketik pertanyaan bebas seputar stok FEFO, piutang, retur CDOB, draf WhatsApp, maupun pertanyaan umum.',
      mode: activeModeLabel
    });
  }

  function ensureContainer() {
    var root = document.getElementById('copilot-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'copilot-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function render() {
    var root = ensureContainer();
    var st = window.ArbaStore ? window.ArbaStore.getState() : null;
    if (!st || !st.currentUser) {
      root.innerHTML = '';
      return;
    }

    var role = getActiveRole(st);
    lastRenderedRole = role;
    ensureWelcomeMessage(st);
    var prompts = ROLE_QUICK_PROMPTS[role] || ROLE_QUICK_PROMPTS.executive;

    var roleLabelMap = {
      'super-admin': 'Super Admin',
      'executive': 'Direktur',
      'inventory': 'Admin Gudang',
      'sales-ops': 'Admin Penjualan',
      'field-sales': 'Sales Lapangan'
    };

    root.innerHTML = `
      <button
        id="arba-copilot-fab"
        type="button"
        class="arba-copilot-fab ${isOpen ? 'hidden' : ''}"
        aria-label="Buka ArbaCopilot AI"
        title="Tanya ArbaCopilot AI"
      >
        <span class="material-symbols-outlined text-[20px]">auto_awesome</span>
        <span>Copilot</span>
      </button>

      <aside
        id="arba-copilot-drawer"
        class="arba-copilot-drawer ${isOpen ? '' : 'hidden'}"
        aria-label="Asisten ArbaCopilot AI"
      >
        <div class="arba-copilot-header">
          <div class="flex items-center gap-2 min-w-0">
            <div class="arba-copilot-avatar">
              <span class="material-symbols-outlined text-[18px]">auto_awesome</span>
            </div>
            <div class="min-w-0">
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <span>ArbaCopilot AI</span>
                <span class="arba-copilot-mode-badge">${escapeText(activeModeLabel)}</span>
              </div>
              <div class="text-[10px] text-teal-100 truncate">Konteks Peran: ${escapeText(roleLabelMap[role] || role)}</div>
            </div>
          </div>
          <div class="flex items-center gap-1">
            <button id="btn-copilot-clear" type="button" class="arba-copilot-icon-btn" title="Bersihkan Percakapan" aria-label="Bersihkan Percakapan">
              <span class="material-symbols-outlined text-[17px]">delete_sweep</span>
            </button>
            <button id="btn-copilot-close" type="button" class="arba-copilot-icon-btn" title="Tutup Copilot" aria-label="Tutup Copilot">
              <span class="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        <div class="arba-copilot-chips">
          ${prompts.map(function (item, idx) {
            return `<button type="button" class="arba-copilot-chip" data-prompt-idx="${idx}">${escapeText(item.label)}</button>`;
          }).join('')}
        </div>

        <div id="copilot-messages" class="arba-copilot-messages">
          ${messages.map(function (m, idx) {
            var isUser = m.role === 'user';
            var actions = Array.isArray(m.actions) ? m.actions : [];
            return `
              <div class="arba-copilot-msg ${isUser ? 'arba-copilot-msg-user' : 'arba-copilot-msg-ai'}">
                <div class="arba-copilot-bubble">
                  ${isUser ? escapeText(m.text) : renderSafeMarkdown(m.text)}
                  ${!isUser && actions.length > 0 ? `
                    <div class="arba-copilot-actions">
                      ${actions.map(function (act) {
                        return `
                          <button
                            type="button"
                            class="btn-copilot-nav"
                            data-path="${escapeText(act.path)}"
                            data-section="${escapeText(act.sectionId || '')}"
                          >
                            <span class="material-symbols-outlined text-[13px]">open_in_new</span>
                            <span>${escapeText(act.label)}</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  ` : ''}
                </div>
                ${!isUser && idx > 0 ? `
                  <div class="arba-copilot-msg-meta">
                    <span>${escapeText(m.mode || activeModeLabel)}</span>
                    <button type="button" class="btn-copilot-copy" data-msg-idx="${idx}">Salin</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
          ${isSending ? `
            <div class="arba-copilot-msg arba-copilot-msg-ai">
              <div class="arba-copilot-bubble arba-copilot-typing">Sedang mengetik...</div>
            </div>
          ` : ''}
        </div>

        <form id="copilot-form" class="arba-copilot-input-bar">
          <input
            id="copilot-input"
            type="text"
            placeholder="Tanya stok, piutang, atau topik umum..."
            autocomplete="off"
            ${isSending ? 'disabled' : ''}
          />
          <button id="btn-copilot-send" type="submit" ${isSending ? 'disabled' : ''} aria-label="Kirim pesan">
            <span class="material-symbols-outlined text-[18px]">send</span>
          </button>
        </form>
      </aside>
    `;

    bindEvents(root, prompts);
    var msgContainer = document.getElementById('copilot-messages');
    if (msgContainer) {
      msgContainer.scrollTop = msgContainer.scrollHeight;
    }
  }

  function bindEvents(root, prompts) {
    var fab = root.querySelector('#arba-copilot-fab');
    if (fab) {
      fab.onclick = function () { open(); };
    }
    var btnClose = root.querySelector('#btn-copilot-close');
    if (btnClose) {
      btnClose.onclick = function () { close(); };
    }
    var btnClear = root.querySelector('#btn-copilot-clear');
    if (btnClear) {
      btnClear.onclick = function () {
        messages = [];
        render();
        var stNow = window.ArbaStore ? window.ArbaStore.getState() : null;
        var isHttp = typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
        if (stNow && stNow.isOnline && isHttp && typeof fetch === 'function') {
          var headers = {};
          if (window.ArbaOfflineSync && typeof window.ArbaOfflineSync.getAuthToken === 'function') {
            var tok = window.ArbaOfflineSync.getAuthToken();
            if (tok) headers['Authorization'] = 'Bearer ' + tok;
          }
          fetch('/api/ai/history/clear', {
            method: 'POST',
            headers: headers,
            credentials: 'same-origin'
          }).catch(function () {});
        }
      };
    }

    root.querySelectorAll('.arba-copilot-chip').forEach(function (chip) {
      chip.onclick = function () {
        var idx = Number(chip.getAttribute('data-prompt-idx'));
        var item = prompts[idx];
        if (item && item.prompt) {
          sendMessage(item.prompt);
        }
      };
    });

    root.querySelectorAll('.btn-copilot-nav').forEach(function (navBtn) {
      navBtn.onclick = function () {
        var targetPath = navBtn.getAttribute('data-path');
        var targetSection = navBtn.getAttribute('data-section');
        navigateToTarget(targetPath, targetSection);
      };
    });

    root.querySelectorAll('.btn-copilot-copy').forEach(function (btn) {
      btn.onclick = function () {
        var idx = Number(btn.getAttribute('data-msg-idx'));
        var msg = messages[idx];
        if (msg && msg.text && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(msg.text).then(function () {
            if (window.ArbaApp && window.ArbaApp.showToast) {
              window.ArbaApp.showToast('Jawaban ArbaCopilot disalin ke clipboard', 'content_copy');
            }
          }).catch(function () {});
        }
      };
    });

    var form = root.querySelector('#copilot-form');
    var input = root.querySelector('#copilot-input');
    if (form && input) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var text = String(input.value || '').trim();
        if (!text) return;
        input.value = '';
        sendMessage(text);
      };
    }
  }

  async function sendMessage(rawText) {
    var text = String(rawText || '').trim();
    if (!text || isSending) return;

    if (!isOpen) isOpen = true;
    messages.push({ role: 'user', text: text });
    isSending = true;
    render();

    var st = window.ArbaStore ? window.ArbaStore.getState() : { isOnline: false };
    var isHttp = typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
    var historyPayload = messages
      .slice(-5, -1)
      .filter(function (m) { return !m.isWelcome; })
      .map(function (m) { return { role: m.role, content: m.text }; });
    while (historyPayload.length > 0 && historyPayload[0].role === 'assistant') {
      historyPayload.shift();
    }

    if (st.isOnline && isHttp && typeof fetch === 'function') {
      try {
        var headers = { 'Content-Type': 'application/json' };
        if (window.ArbaOfflineSync && typeof window.ArbaOfflineSync.getAuthToken === 'function') {
          var tok = window.ArbaOfflineSync.getAuthToken();
          if (tok) headers['Authorization'] = 'Bearer ' + tok;
        }
        var res = await fetch('/api/ai/chat?stream=1', {
          method: 'POST',
          headers: headers,
          credentials: 'same-origin',
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            activePath: st.currentPath || '',
            selectedOutletId: st.selectedOutletId || '',
            stream: true
          })
        });
        if (res.status === 401) {
          activeModeLabel = 'Sesi Berakhir';
          messages.push({
            role: 'assistant',
            text: 'Sesi login Anda telah berakhir (401). Silakan Logout dan Login kembali.',
            mode: 'Sesi Berakhir',
            actions: []
          });
          isSending = false;
          render();
          return;
        }
        if (res.ok) {
          var contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType.indexOf('text/event-stream') !== -1 && res.body && typeof res.body.getReader === 'function') {
            var reader = res.body.getReader();
            var decoder = new TextDecoder('utf-8');
            var sseBuf = '';
            var streamMsg = { role: 'assistant', text: '', mode: 'Gemini AI · Streaming...', actions: [] };
            var msgAdded = false;
            var gotDone = false;

            function mapModeLabel(modeStr, fallbackReason) {
              var lbl = modeStr === 'gemini-ai'
                ? 'Gemini AI'
                : (modeStr === 'fast-nav'
                  ? 'Navigasi Cepat'
                  : (modeStr === 'local-fallback' ? 'Fallback Lokal' : 'Hybrid Lokal'));
              return fallbackReason ? lbl + ' · ' + fallbackReason : lbl;
            }

            while (true) {
              var chunk = await reader.read();
              if (chunk.done) break;
              sseBuf += decoder.decode(chunk.value, { stream: true });
              var parts = sseBuf.split('\n\n');
              sseBuf = parts.pop();
              for (var p = 0; p < parts.length; p++) {
                var block = parts[p];
                if (!block) continue;
                var evName = 'message';
                var evDataLines = [];
                var lines = block.split('\n');
                for (var l = 0; l < lines.length; l++) {
                  var line = lines[l];
                  if (line.indexOf('event:') === 0) {
                    evName = line.slice(6).trim();
                  } else if (line.indexOf('data:') === 0) {
                    evDataLines.push(line.slice(5).trim());
                  }
                }
                if (!evDataLines.length) continue;
                var payload = null;
                try {
                  payload = JSON.parse(evDataLines.join('\n'));
                } catch (parseErr) {
                  payload = null;
                }
                if (!payload) continue;

                if (evName === 'delta' && payload.text) {
                  if (!msgAdded) {
                    messages.push(streamMsg);
                    msgAdded = true;
                    isSending = false;
                  }
                  streamMsg.text += payload.text;
                  render();
                } else if (evName === 'done') {
                  gotDone = true;
                  var finalText = payload.reply || streamMsg.text || '';
                  activeModeLabel = payload.mode === 'gemini-ai'
                    ? 'Gemini AI'
                    : (payload.mode === 'fast-nav'
                      ? 'Navigasi Cepat'
                      : (payload.mode === 'local-fallback' ? 'Fallback Lokal' : 'Hybrid Lokal'));
                  var doneModeMeta = mapModeLabel(payload.mode, payload.fallbackReason);
                  var doneActions = filterNavActionsForUser(
                    Array.isArray(payload.actions) && payload.actions.length > 0
                      ? payload.actions
                      : inferLocalNavActions(text, finalText, st),
                    st
                  );
                  streamMsg.text = finalText;
                  streamMsg.mode = doneModeMeta;
                  streamMsg.actions = doneActions;
                  if (!msgAdded) {
                    messages.push(streamMsg);
                    msgAdded = true;
                  }
                  isSending = false;
                  render();
                }
              }
            }
            if (gotDone || msgAdded) {
              isSending = false;
              render();
              return;
            }
          } else {
            var data = await res.json();
            if (data && data.reply) {
              activeModeLabel = data.mode === 'gemini-ai'
                ? 'Gemini AI'
                : (data.mode === 'fast-nav'
                  ? 'Navigasi Cepat'
                  : (data.mode === 'local-fallback' ? 'Fallback Lokal' : 'Hybrid Lokal'));
              var msgModeMeta = data.fallbackReason
                ? activeModeLabel + ' · ' + data.fallbackReason
                : activeModeLabel;
              var safeActions = filterNavActionsForUser(
                Array.isArray(data.actions) && data.actions.length > 0 ? data.actions : inferLocalNavActions(text, data.reply, st),
                st
              );
              messages.push({ role: 'assistant', text: data.reply, mode: msgModeMeta, actions: safeActions });
              isSending = false;
              render();
              return;
            }
          }
        }
      } catch (err) {
        // Fallback ke mesin lokal di browser
      }
    }

    activeModeLabel = 'Mode Offline';
    var localReply = generateLocalClientAiReply(text);
    var localActions = inferLocalNavActions(text, localReply, st);
    messages.push({ role: 'assistant', text: localReply, mode: activeModeLabel, actions: localActions });
    isSending = false;
    render();
  }

  async function loadHistoryFromServer(userId, state) {
    if (!userId || !state || !state.isOnline) return;
    if (typeof window === 'undefined' || !/^https?:$/i.test(window.location.protocol)) return;
    if (typeof fetch !== 'function' || historyLoadedForUserId === userId) return;

    var tok = window.ArbaOfflineSync && typeof window.ArbaOfflineSync.getAuthToken === 'function'
      ? window.ArbaOfflineSync.getAuthToken()
      : null;
    if (!tok) return;

    historyLoadedForUserId = userId;
    try {
      var res = await fetch('/api/ai/history', {
        method: 'GET',
        headers: { 'Authorization': 'Bearer ' + tok },
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) return;
      var data = await res.json();
      if (lastUserId !== userId) return;
      if (data && Array.isArray(data.messages) && data.messages.length > 0) {
        var inFlightMsgs = messages.filter(function (m) { return !m.isWelcome; });
        messages = [];
        ensureWelcomeMessage(state);
        data.messages.forEach(function (hm) {
          messages.push({
            role: hm.role === 'user' ? 'user' : 'assistant',
            text: String(hm.text || ''),
            mode: hm.mode || 'Hybrid Lokal'
          });
        });
        inFlightMsgs.forEach(function (im) { messages.push(im); });
        render();
      }
    } catch (err) {
      // Abaikan jika offline/jaringan terputus
    }
  }

  function open() {
    isOpen = true;
    var st = window.ArbaStore ? window.ArbaStore.getState() : null;
    if (st && st.currentUser) {
      var uid = st.currentUser.id || st.currentUser.username || st.currentUser.name;
      loadHistoryFromServer(uid, st);
    }
    render();
    var inp = document.getElementById('copilot-input');
    if (inp) inp.focus();
  }

  function close() {
    isOpen = false;
    render();
  }

  function toggle() {
    if (isOpen) close(); else open();
  }

  function syncVisibility(state) {
    var root = ensureContainer();
    if (!state || !state.currentUser) {
      isOpen = false;
      isSending = false;
      messages = [];
      lastUserId = null;
      historyLoadedForUserId = null;
      lastRenderedRole = null;
      activeModeLabel = 'Hybrid Lokal';
      root.innerHTML = '';
      return;
    }
    var currentUid = state.currentUser.id || state.currentUser.username || state.currentUser.name;
    var nextRole = getActiveRole(state);
    if (currentUid !== lastUserId) {
      messages = [];
      isSending = false;
      lastUserId = currentUid;
      historyLoadedForUserId = null;
      lastRenderedRole = nextRole;
      activeModeLabel = 'Hybrid Lokal';
      render();
      loadHistoryFromServer(currentUid, state);
      return;
    }
    if (historyLoadedForUserId !== currentUid) {
      loadHistoryFromServer(currentUid, state);
    }
    if (!root.innerHTML || nextRole !== lastRenderedRole) {
      render();
    }
  }

  function init() {
    var st = window.ArbaStore ? window.ArbaStore.getState() : null;
    syncVisibility(st);
  }

  window.ArbaCopilot = {
    init: init,
    open: open,
    close: close,
    toggle: toggle,
    sendMessage: sendMessage,
    syncVisibility: syncVisibility
  };
})();
