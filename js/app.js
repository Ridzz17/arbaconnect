/**
 * ArbaConnect ERP - Application Coordinator & Main Controller
 * Fully connects layout shell, search dropdown, notifications, modals, toasts,
 * and view lifecycle to window.ArbaStore.
 */

(function () {
  'use strict';

  window.ArbaApp = {
    init: function () {
      // Bersihkan cache Service Worker versi lama agar perubahan terbaru langsung dimuat
      if (typeof window !== 'undefined' && 'caches' in window) {
        window.caches.keys().then(function (keys) {
          keys.forEach(function (k) {
            if (k.indexOf('arbaconnect-pwa-') === 0 && k !== 'arbaconnect-pwa-v59') {
              window.caches.delete(k);
            }
          });
        }).catch(function () {});
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          regs.forEach(function (reg) { reg.update(); });
        }).catch(function () {});
      }
      this.initTheme();
      this.bindHeader();
      this.bindSidebar();
      this.bindGlobalKeyboard();
      this.bindInfoPopovers();
      this.bindSyncProgressBanner();
      this.subscribeStore();
      this.render();
      if (window.ArbaOfflineSync && typeof window.ArbaOfflineSync.init === 'function') {
        window.ArbaOfflineSync.init();
      }
      if (window.ArbaAuth && typeof window.ArbaAuth.init === 'function') {
        window.ArbaAuth.init();
      }
      if (window.ArbaCopilot && typeof window.ArbaCopilot.init === 'function') {
        window.ArbaCopilot.init();
      }
    },

    initTheme: function () {
      var state = window.ArbaStore.getState();
      if (state.isDarkMode) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    },

    toggleFullscreen: function () {
      var self = this;
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().then(function () {
            self.showToast('Mode Layar Penuh diaktifkan (Tekan ESC untuk keluar)', 'fullscreen');
          }).catch(function (err) {
            console.warn('Fullscreen request failed:', err);
          });
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().then(function () {
            self.showToast('Keluar dari mode layar penuh', 'fullscreen_exit');
          });
        }
      }
    },

    updateFullscreenIcon: function () {
      var fullscreenIcon = document.getElementById('header-fullscreen-icon');
      var fullscreenBtn = document.getElementById('header-fullscreen-btn');
      if (!fullscreenIcon) return;
      if (document.fullscreenElement) {
        fullscreenIcon.textContent = 'fullscreen_exit';
        if (fullscreenBtn) fullscreenBtn.setAttribute('title', 'Keluar Layar Penuh (ESC)');
      } else {
        fullscreenIcon.textContent = 'fullscreen';
        if (fullscreenBtn) fullscreenBtn.setAttribute('title', 'Mode Layar Penuh (Kiosk / F11)');
        var wrapper = document.querySelector('.app-wrapper');
        if (wrapper) wrapper.classList.remove('pwa-mobile-only');
      }
    },

    subscribeStore: function () {
      var self = this;
      window.ArbaStore.subscribe(function (state) {
        self.updateHeaderControls(state);
        self.updateSidebarBadges(state);
        self.renderCurrentView();
        if (window.ArbaCopilot && typeof window.ArbaCopilot.syncVisibility === 'function') {
          window.ArbaCopilot.syncVisibility(state);
        }
      });
    },

    navigate: function (path) {
      window.ArbaStore.setPath(path);
    },

    render: function () {
      var state = window.ArbaStore.getState();
      this.updateHeaderControls(state);
      this.updateSidebarBadges(state);
      this.renderCurrentView();
      if (window.ArbaCopilot && typeof window.ArbaCopilot.syncVisibility === 'function') {
        window.ArbaCopilot.syncVisibility(state);
      }
    },

    renderCurrentView: function () {
      var state = window.ArbaStore.getState();
      var container = document.getElementById('main-view-container');
      if (!container) return;

      if (window.ArbaAuth && typeof window.ArbaAuth.updateAppShellVisibility === 'function') {
        window.ArbaAuth.updateAppShellVisibility();
      }

      // Jika belum ada user yang login, tampilkan khusus halaman Login dan jangan render halaman internal
      var wrapperEl = document.querySelector('.app-wrapper');
      if (!state.currentUser) {
        if (wrapperEl) wrapperEl.classList.remove('pwa-mobile-only');
        container.innerHTML = '';
        if (window.ArbaAuth && typeof window.ArbaAuth.showLoginPortal === 'function') {
          window.ArbaAuth.showLoginPortal();
        }
        return;
      }

      // Strict Role-Based Access Control (RBAC): Hanya tampilkan halaman yang diizinkan untuk user aktif
      var allowedPaths = window.ArbaStore.getAllowedPathsForUser(state.currentUser);

      if (allowedPaths.indexOf(state.currentPath) === -1) {
        var fallback = (state.currentUser.defaultPath && allowedPaths.indexOf(state.currentUser.defaultPath) !== -1)
          ? state.currentUser.defaultPath
          : allowedPaths[0];
        state.currentPath = fallback || 'user-profile-settings';
      }

      var isRealFieldSalesUser = state.currentUser.role === 'field-sales';
      if (isRealFieldSalesUser) {
        if (wrapperEl) wrapperEl.classList.add('pwa-mobile-only');
        if (state.currentPath === 'b2b-crm-directory') {
          if (window.ArbaViews && window.ArbaViews.setFieldSalesTab) window.ArbaViews.setFieldSalesTab('mitra');
          state.currentPath = 'field-sales-pwa-preview';
          if (window.location && window.location.hash !== '#field-sales-pwa-preview') {
            window.location.hash = 'field-sales-pwa-preview';
          }
        } else if (state.currentPath === 'user-profile-settings') {
          if (window.ArbaViews && window.ArbaViews.setFieldSalesTab) window.ArbaViews.setFieldSalesTab('akun');
          state.currentPath = 'field-sales-pwa-preview';
          if (window.location && window.location.hash !== '#field-sales-pwa-preview') {
            window.location.hash = 'field-sales-pwa-preview';
          }
        }
      } else if (state.currentPath !== 'field-sales-pwa-preview') {
        if (wrapperEl) wrapperEl.classList.remove('pwa-mobile-only');
      }

      var navButtons = document.querySelectorAll('.nav-button');
      var activeRole = (state.currentUser && state.currentUser.role === 'super-admin')
        ? (state.currentRole || 'super-admin')
        : state.currentUser.role;

      // Sesuaikan nama menu navigasi dengan istilah kerja masing-masing role pengguna
      var roleNavLabels = {
        'super-admin': {
          'executive-dashboard': 'Dasbor Direksi & Omset',
          'inventory-stock-ledger': 'Gudang & Buku Besar Stok',
          'b2b-crm-directory': 'Data Apotek & Konsinyasi',
          'order-approval-queue': 'Verifikasi Faktur & Kirim',
          'field-sales-pwa-preview': 'Aplikasi Sales Lapangan',
          'user-management': 'Kelola Semua User & Akses',
          'user-profile-settings': 'Profil & Ganti Password'
        },
        'executive': {
          'executive-dashboard': 'Dasbor Direksi & Omset',
          'inventory-stock-ledger': 'Pantauan Stok & FEFO',
          'b2b-crm-directory': 'Mitra Apotek & Konsinyasi',
          'order-approval-queue': 'Persetujuan Faktur & Kirim',
          'field-sales-pwa-preview': 'Pantau Aplikasi Sales',
          'user-profile-settings': 'Profil Direksi & Password'
        },
        'inventory': {
          'inventory-stock-ledger': 'Stok Gudang & Batch FEFO',
          'order-approval-queue': 'Siapkan Barang & Surat Jalan',
          'user-profile-settings': 'Profil Gudang & Password'
        },
        'sales-ops': {
          'order-approval-queue': 'Verifikasi Faktur & Tagihan',
          'b2b-crm-directory': 'Data Apotek & Plafon Kredit',
          'field-sales-pwa-preview': 'Pantau Input Nota Sales',
          'user-profile-settings': 'Profil Admin & Password'
        },
        'field-sales': {
          'field-sales-pwa-preview': 'Input Nota & Absen GPS',
          'b2b-crm-directory': 'Apotek & Rute Kunjungan Saya',
          'user-profile-settings': 'Profil Sales & Password'
        }
      };

      var labelDict = roleNavLabels[activeRole] || roleNavLabels['executive'];

      navButtons.forEach(function (btn) {
        var path = btn.getAttribute('data-path');
        var isAllowed = allowedPaths.indexOf(path) !== -1;
        btn.style.display = isAllowed ? '' : 'none';
        var labelSpan = btn.querySelector('.nav-label');
        if (labelSpan && labelDict[path]) {
          labelSpan.textContent = labelDict[path];
          btn.setAttribute('title', labelDict[path]);
        }
        if (path === state.currentPath) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });

      this.renderRoleContextBanner(state, activeRole);

      // Render view module
      switch (state.currentPath) {
        case 'executive-dashboard':
          if (window.ArbaViews.renderExecutiveDashboard) {
            window.ArbaViews.renderExecutiveDashboard(container);
          }
          break;
        case 'inventory-stock-ledger':
          if (window.ArbaViews.renderInventoryLedger) {
            window.ArbaViews.renderInventoryLedger(container);
          }
          break;
        case 'b2b-crm-directory':
          if (window.ArbaViews.renderB2bCrm) {
            window.ArbaViews.renderB2bCrm(container);
          }
          break;
        case 'order-approval-queue':
          if (window.ArbaViews.renderOrderApproval) {
            window.ArbaViews.renderOrderApproval(container);
          }
          break;
        case 'field-sales-pwa-preview':
          if (window.ArbaViews.renderFieldSalesPwa) {
            window.ArbaViews.renderFieldSalesPwa(container);
          }
          break;
        case 'user-management':
          if (window.ArbaViews.renderUserManagement) {
            window.ArbaViews.renderUserManagement(container);
          }
          break;
        case 'user-profile-settings':
          if (window.ArbaViews.renderUserProfileSettings) {
            window.ArbaViews.renderUserProfileSettings(container);
          }
          break;
        default:
          if (window.ArbaViews.renderUserProfileSettings) {
            window.ArbaViews.renderUserProfileSettings(container);
          }
          break;
      }

      window.scrollTo(0, 0);
    },

    renderRoleContextBanner: function (state, activeRole) {
      var subtitleEl = document.getElementById('header-brand-subtitle');
      if (subtitleEl) {
        subtitleEl.textContent = "CV Arba'in Solo Raya";
      }
    },

    // Header interaction handling
    bindHeader: function () {
      var self = this;

      // Mobile header hamburger toggle button -> toggle sidebar drawer on mobile
      var mobileMenuBtn = document.getElementById('mobile-menu-toggle-btn');
      if (mobileMenuBtn) {
        mobileMenuBtn.addEventListener('click', function () {
          window.ArbaStore.toggleSidebar();
        });
      }

      // Brand Logo click -> Navigate to user's default permitted page
      var brand = document.getElementById('header-brand-logo');
      if (brand) {
        brand.addEventListener('click', function () {
          var st = window.ArbaStore.getState();
          var allowed = window.ArbaStore.getAllowedPathsForUser(st.currentUser);
          var target = (st.currentUser && st.currentUser.defaultPath && allowed.indexOf(st.currentUser.defaultPath) !== -1)
            ? st.currentUser.defaultPath
            : (allowed[0] || 'user-profile-settings');
          self.navigate(target);
        });
      }

      // Quick Search input & live dropdown
      var searchInput = document.getElementById('global-search-input');
      var searchDropdown = document.getElementById('global-search-dropdown');
      var clearBtn = document.getElementById('search-clear-btn');

      if (searchInput && searchDropdown) {
        searchInput.addEventListener('input', function (e) {
          var q = e.target.value.trim().toLowerCase();
          if (!q) {
            searchDropdown.classList.add('hidden');
            if (clearBtn) clearBtn.classList.add('hidden');
            return;
          }

          if (clearBtn) clearBtn.classList.remove('hidden');
          self.renderSearchDropdown(q, searchDropdown, searchInput);
        });

        searchInput.addEventListener('focus', function (e) {
          var q = e.target.value.trim().toLowerCase();
          if (q) {
            self.renderSearchDropdown(q, searchDropdown, searchInput);
          }
        });

        if (clearBtn) {
          clearBtn.addEventListener('click', function () {
            searchInput.value = '';
            searchDropdown.classList.add('hidden');
            clearBtn.classList.add('hidden');
            searchInput.focus();
          });
        }

        // Close search dropdown on click outside
        document.addEventListener('click', function (e) {
          if (!searchInput.contains(e.target) && !searchDropdown.contains(e.target)) {
            searchDropdown.classList.add('hidden');
          }
        });
      }

      // Role switcher dropdown
      var roleSelect = document.getElementById('role-perspective-select');
      if (roleSelect) {
        roleSelect.addEventListener('change', function (e) {
          var newRole = e.target.value;
          window.ArbaStore.setRole(newRole);
        });
      }

      // Online status indicator button
      var onlineBtn = document.getElementById('header-online-btn');
      if (onlineBtn) {
        onlineBtn.addEventListener('click', function () {
          var st = window.ArbaStore.getState();
          if (st.currentUser && st.currentUser.role === 'super-admin') {
            window.ArbaStore.toggleOnlineStatus();
          } else {
            window.ArbaStore.syncNow();
          }
        });
      }

      // Install PWA button
      var installBtn = document.getElementById('header-install-pwa-btn');
      if (installBtn) {
        installBtn.addEventListener('click', function () {
          if (window.ArbaOfflineSync && typeof window.ArbaOfflineSync.promptInstallPWA === 'function') {
            window.ArbaOfflineSync.promptInstallPWA();
          }
        });
      }

      // Fullscreen mode toggle button
      var fullscreenBtn = document.getElementById('header-fullscreen-btn');
      if (fullscreenBtn) {
        fullscreenBtn.addEventListener('click', function () {
          self.toggleFullscreen();
        });
        document.addEventListener('fullscreenchange', function () {
          self.updateFullscreenIcon();
        });
      }

      // Dark mode toggle button
      var darkBtn = document.getElementById('header-dark-btn');
      if (darkBtn) {
        darkBtn.addEventListener('click', function () {
          window.ArbaStore.toggleDarkMode();
          self.initTheme();
        });
      }

      // Notifications toggle & menu
      var notifBtn = document.getElementById('header-notif-btn');
      var notifMenu = document.getElementById('header-notif-menu');
      if (notifBtn && notifMenu) {
        notifBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          notifMenu.classList.toggle('hidden');
        });

        document.addEventListener('click', function (e) {
          if (!notifBtn.contains(e.target) && !notifMenu.contains(e.target)) {
            notifMenu.classList.add('hidden');
          }
        });

        // Notifications item links
        var notifOrder = document.getElementById('notif-item-order');
        if (notifOrder) {
          notifOrder.addEventListener('click', function () {
            self.navigate('order-approval-queue');
            notifMenu.classList.add('hidden');
          });
        }

        var notifRop = document.getElementById('notif-item-rop');
        if (notifRop) {
          notifRop.addEventListener('click', function () {
            self.navigate('inventory-stock-ledger');
            notifMenu.classList.add('hidden');
          });
        }

        var notifCdob = document.getElementById('notif-item-cdob');
        if (notifCdob) {
          notifCdob.addEventListener('click', function () {
            self.showToast('Audit Kepatuhan CDOB: 99.4% Kepatuhan FEFO tervalidasi!', 'verified');
            notifMenu.classList.add('hidden');
          });
        }
      }

      // User profile pill click -> Untuk user selain Super Admin, langsung masuk ke halaman user-profile-settings
      var profilePill = document.getElementById('header-profile-pill');
      if (profilePill) {
        profilePill.addEventListener('click', function () {
          var st = window.ArbaStore.getState();
          if (st.currentUser && st.currentUser.role !== 'super-admin') {
            self.navigate('user-profile-settings');
            return;
          }
          if (window.ArbaAuth && typeof window.ArbaAuth.openProfileModal === 'function') {
            window.ArbaAuth.openProfileModal();
          } else {
            self.navigate('user-profile-settings');
          }
        });
      }

      // Header Logout button -> Langsung Logout sesi & kembali ke Halaman Login Resmi
      var logoutBtn = document.getElementById('header-logout-btn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', function () {
          window.ArbaStore.logoutUser();
          if (window.ArbaAuth && typeof window.ArbaAuth.showLoginPortal === 'function') {
            window.ArbaAuth.showLoginPortal();
          }
        });
      }
    },

    renderSearchDropdown: function (query, dropdown, inputElem) {
      var self = this;
      var state = window.ArbaStore.getState();

      var matchedOutlets = state.outlets.filter(function (o) {
        return o.name.toLowerCase().indexOf(query) !== -1 || o.code.toLowerCase().indexOf(query) !== -1;
      }).slice(0, 3);

      var matchedProducts = state.products.filter(function (p) {
        return p.name.toLowerCase().indexOf(query) !== -1 || p.sku.toLowerCase().indexOf(query) !== -1;
      }).slice(0, 3);

      var matchedOrders = state.orders.filter(function (ord) {
        return ord.clientUuid.toLowerCase().indexOf(query) !== -1 || ord.outletName.toLowerCase().indexOf(query) !== -1;
      }).slice(0, 3);

      var hasResults = matchedOutlets.length > 0 || matchedProducts.length > 0 || matchedOrders.length > 0;

      if (!hasResults) {
        dropdown.innerHTML = `
          <div class="p-3 text-center text-xs text-on-surface-variant">
            Tidak ditemukan hasil untuk "${window.ArbaUtils.escapeHtml(query)}"
          </div>
        `;
        dropdown.classList.remove('hidden');
        return;
      }

      var html = '<div class="flex flex-col gap-2 text-xs">';

      if (matchedOutlets.length > 0) {
        html += `
          <div>
            <div class="search-section-title">Mitra B2B Outlet</div>
            ${matchedOutlets.map(function (o) {
              return `
                <div class="search-item search-outlet-item" data-outlet-id="${window.ArbaUtils.escapeHtml(o.id)}">
                  <div class="font-medium text-on-surface">${window.ArbaUtils.escapeHtml(o.name)}</div>
                  <span class="text-[11px] text-on-surface-variant">${window.ArbaUtils.escapeHtml(o.cityName)}</span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      if (matchedProducts.length > 0) {
        html += `
          <div>
            <div class="search-section-title">Produk &amp; SKU Herbal</div>
            ${matchedProducts.map(function (p) {
              return `
                <div class="search-item search-product-item" data-sku="${window.ArbaUtils.escapeHtml(p.sku)}">
                  <div class="font-medium text-on-surface">${window.ArbaUtils.escapeHtml(p.name)}</div>
                  <span class="text-[11px] font-mono text-primary font-semibold">Stok: ${window.ArbaUtils.escapeHtml(p.stock)}</span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      if (matchedOrders.length > 0) {
        html += `
          <div>
            <div class="search-section-title">Faktur Pesanan B2B</div>
            ${matchedOrders.map(function (ord) {
              return `
                <div class="search-item search-order-item" data-order-id="${window.ArbaUtils.escapeHtml(ord.id)}">
                  <div>
                    <span class="font-mono font-semibold text-primary">${window.ArbaUtils.escapeHtml(ord.clientUuid)}</span>
                    <span class="ml-2 text-on-surface-variant">${window.ArbaUtils.escapeHtml(ord.outletName)}</span>
                  </div>
                  <span class="font-semibold text-xs text-on-surface">${window.ArbaUtils.formatRupiah(ord.totalAmount)}</span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      html += '</div>';
      dropdown.innerHTML = html;
      dropdown.classList.remove('hidden');

      // Bind search items click
      dropdown.querySelectorAll('.search-outlet-item').forEach(function (el) {
        el.onclick = function () {
          var oId = el.getAttribute('data-outlet-id');
          window.ArbaStore.setSelectedOutletId(oId);
          self.navigate('b2b-crm-directory');
          dropdown.classList.add('hidden');
          inputElem.value = '';
        };
      });

      dropdown.querySelectorAll('.search-product-item').forEach(function (el) {
        el.onclick = function () {
          self.navigate('inventory-stock-ledger');
          dropdown.classList.add('hidden');
          inputElem.value = '';
        };
      });

      dropdown.querySelectorAll('.search-order-item').forEach(function (el) {
        el.onclick = function () {
          self.navigate('order-approval-queue');
          dropdown.classList.add('hidden');
          inputElem.value = '';
        };
      });
    },

    updateHeaderControls: function (state) {
      // Role switcher wrapper: Hanya ditampilkan untuk Super Admin
      var roleWrapper = document.getElementById('role-switcher-wrapper') || document.querySelector('.role-switcher-container');
      var roleSelect = document.getElementById('role-perspective-select');
      if (roleWrapper) {
        var isSuper = state.currentUser && state.currentUser.role === 'super-admin';
        roleWrapper.style.display = isSuper ? '' : 'none';
      }
      if (roleSelect && roleSelect.value !== state.currentRole) {
        roleSelect.value = state.currentRole;
      }
      var profilePill = document.getElementById('header-profile-pill');
      var profileAvatar = document.getElementById('header-profile-avatar');
      if (profilePill) {
        var roleLabelMap = {
          'super-admin': ['Farid Super Administrator', 'Super Administrator Sistem'],
          'executive': ['H. Ahmad Zaini, S.E.', 'Direktur Operasional & Manajemen'],
          'inventory': ['Slamet Riadi', 'Kepala Gudang & Logistik FEFO'],
          'sales-ops': ['Dewi Sartika, S.Ak.', 'Koordinator Administrasi Penjualan'],
          'field-sales': [state.currentSalesRep || 'Budi Santoso', 'Personel Distribusi Sales Lapangan']
        };
        var labels = state.currentUser
          ? [state.currentUser.name, state.currentUser.title]
          : (roleLabelMap[state.currentRole] || roleLabelMap['executive']);
        var spans = profilePill.querySelectorAll('span.text-xs, span.text-\\[11px\\]');
        if (spans.length >= 2) {
          spans[0].textContent = labels[0];
          spans[1].textContent = labels[1];
        }
        if (profileAvatar) {
          var initials = (state.currentUser && state.currentUser.avatarInitials) ||
            labels[0].split(' ').map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase();
          profileAvatar.textContent = initials;
          if (state.currentUser && state.currentUser.badgeColor) {
            profileAvatar.style.backgroundColor = state.currentUser.badgeColor;
            profileAvatar.style.color = '#ffffff';
          }
        }
      }

      // Online status indicator
      var statusDot = document.getElementById('header-online-dot');
      var statusText = document.getElementById('header-online-text');
      if (statusDot && statusText) {
        var qLen = (state.offlineQueue && state.offlineQueue.length) || 0;
        if (state.isOnline) {
          statusDot.className = 'status-dot online';
          statusText.textContent = qLen > 0 ? 'Sinkron (' + qLen + ')' : 'Tersinkron';
        } else {
          statusDot.className = 'status-dot offline';
          statusText.textContent = qLen > 0 ? 'Mode Offline (' + qLen + ')' : 'Mode Offline';
        }
      }
      this.syncOfflineBannerFromState(state);

      // Dark mode icon
      var darkIcon = document.getElementById('header-dark-icon');
      if (darkIcon) {
        darkIcon.textContent = state.isDarkMode ? 'light_mode' : 'dark_mode';
      }

      // Notification badge & dynamic items
      var analytics = window.ArbaStore.getAnalytics ? window.ArbaStore.getAnalytics() : {};
      var pendingCount = state.orders.filter(function (o) { return o.status === 'PENDING'; }).length;
      var isAdminNotif = state.currentRole !== 'field-sales' && state.currentRole !== 'inventory';
      var pendingOutletReqs = isAdminNotif ? (state.outletRequests || []).filter(function (r) { return r.status === 'PENDING'; }).length : 0;
      var ropCount = (analytics.orangeStockAlarms || []).length;
      var expCount = (analytics.pinkExpiryAlarms || []).length;
      var totalNotifs = pendingCount + pendingOutletReqs + ropCount + expCount;

      var notifBadge = document.getElementById('header-notif-badge');
      var notifCountLabel = document.getElementById('notif-pending-count-label');
      var notifContainer = document.getElementById('notif-items-container');

      if (notifBadge) {
        notifBadge.classList.toggle('hidden', totalNotifs === 0);
      }
      if (notifCountLabel) {
        notifCountLabel.textContent = totalNotifs + ' Aktif';
      }
      if (notifContainer) {
        var itemsHtml = '';
        if (pendingOutletReqs > 0) {
          itemsHtml += '<div data-notif-nav="b2b-crm-directory" data-notif-section="sec-crm-outlet-requests" class="search-item flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-surface-container-low transition-colors">' +
            '<span class="material-symbols-outlined text-primary text-[18px] shrink-0">add_business</span>' +
            '<div class="flex flex-col"><span class="font-medium text-on-surface">' + pendingOutletReqs + ' Pengajuan Outlet Baru</span>' +
            '<span class="text-[11px] text-on-surface-variant">Verifikasi di Direktori B2B CRM</span></div></div>';
        }
        if (pendingCount > 0) {
          itemsHtml += '<div data-notif-nav="order-approval-queue" class="search-item flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-surface-container-low transition-colors">' +
            '<span class="material-symbols-outlined text-primary text-[18px] shrink-0">shopping_bag</span>' +
            '<div class="flex flex-col"><span class="font-medium text-on-surface">' + pendingCount + ' Pesanan Menunggu</span>' +
            '<span class="text-[11px] text-on-surface-variant">Buka antrean verifikasi order</span></div></div>';
        }
        if (ropCount > 0) {
          itemsHtml += '<div data-notif-nav="inventory-stock-ledger" data-notif-filter="below-rop" class="search-item flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-surface-container-low transition-colors">' +
            '<span class="material-symbols-outlined text-amber-600 text-[18px] shrink-0">warning</span>' +
            '<div class="flex flex-col"><span class="font-medium text-on-surface">' + ropCount + ' SKU Di Bawah ROP</span>' +
            '<span class="text-[11px] text-on-surface-variant">Perlu restock gudang</span></div></div>';
        }
        if (expCount > 0) {
          itemsHtml += '<div data-notif-nav="inventory-stock-ledger" data-notif-filter="near-ed" class="search-item flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-surface-container-low transition-colors">' +
            '<span class="material-symbols-outlined text-rose-600 text-[18px] shrink-0">event_busy</span>' +
            '<div class="flex flex-col"><span class="font-medium text-on-surface">' + expCount + ' Batch Mendekati ED</span>' +
            '<span class="text-[11px] text-on-surface-variant">Prioritaskan mutasi FEFO</span></div></div>';
        }
        if (!itemsHtml) {
          itemsHtml = '<div class="p-3 text-center text-on-surface-variant text-xs">Tidak ada peringatan aktif</div>';
        }
        notifContainer.innerHTML = itemsHtml;
        var self = this;
        notifContainer.querySelectorAll('[data-notif-nav]').forEach(function (el) {
          el.addEventListener('click', function () {
            var target = el.getAttribute('data-notif-nav');
            var filter = el.getAttribute('data-notif-filter');
            var sectionId = el.getAttribute('data-notif-section');
            var menu = document.getElementById('header-notif-menu');
            if (menu) menu.classList.add('hidden');
            if (target) {
              self.navigate(target);
              if (sectionId) {
                setTimeout(function () {
                  var secEl = document.getElementById(sectionId);
                  if (secEl && typeof secEl.scrollIntoView === 'function') {
                    secEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }, 120);
              }
              if (target === 'inventory-stock-ledger' && filter && window.ArbaViews && typeof window.ArbaViews.focusInventorySection === 'function') {
                setTimeout(function () {
                  window.ArbaViews.focusInventorySection('sec-inv-catalog', filter);
                }, 60);
              }
            }
          });
        });
      }
    },

    // Sidebar interaction handling
    bindSidebar: function () {
      var self = this;
      var sidebar = document.getElementById('app-sidebar');
      var backdrop = document.getElementById('sidebar-backdrop');
      var toggleBtn = document.getElementById('sidebar-toggle-btn');
      var navButtons = document.querySelectorAll('.nav-button');

      // Nav item clicks
      navButtons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var path = btn.getAttribute('data-path');
          self.navigate(path);
          if (window.innerWidth < 1024) {
            var st = window.ArbaStore.getState();
            if (!st.isSidebarCollapsed) {
              window.ArbaStore.toggleSidebar();
            }
          }
        });
      });

      // Fold / Unfold Button
      if (toggleBtn) {
        toggleBtn.addEventListener('click', function () {
          window.ArbaStore.toggleSidebar();
        });
      }

      // Backdrop click folds sidebar
      if (backdrop) {
        backdrop.addEventListener('click', function () {
          window.ArbaStore.toggleSidebar();
        });
      }
    },

    updateSidebarBadges: function (state) {
      var sidebar = document.getElementById('app-sidebar');
      var backdrop = document.getElementById('sidebar-backdrop');
      var toggleBtn = document.getElementById('sidebar-toggle-btn');
      var contentWrapper = document.getElementById('app-content-wrapper') || document.querySelector('.app-content-wrapper');

      if (sidebar && toggleBtn) {
        if (state.isSidebarCollapsed) {
          sidebar.classList.remove('expanded');
          sidebar.classList.add('collapsed');
          if (backdrop) backdrop.classList.add('hidden');
          if (contentWrapper) contentWrapper.classList.remove('sidebar-open');
          toggleBtn.innerHTML = '<span class="material-symbols-outlined text-[18px]">chevron_right</span>';
          toggleBtn.title = 'Buka Menu Samping';
        } else {
          sidebar.classList.remove('collapsed');
          sidebar.classList.add('expanded');
          if (backdrop) backdrop.classList.remove('hidden');
          if (contentWrapper) contentWrapper.classList.add('sidebar-open');
          toggleBtn.innerHTML = `
            <span class="flex items-center gap-2">
              <span class="material-symbols-outlined text-[16px]">dock_to_left</span>
              <span>Lipat Menu</span>
            </span>
            <span class="material-symbols-outlined text-[16px]">chevron_left</span>
          `;
          toggleBtn.title = 'Lipat Menu Samping';
        }
      }

      // Update badge counts
      var pendingCount = state.orders.filter(function (o) { return o.status === 'PENDING'; }).length;
      var criticalStockCount = state.products.filter(function (p) {
        return p.status === 'below-rop' || p.status === 'critical-expiry';
      }).length;

      var invBadge = document.getElementById('badge-inventory');
      var ordBadge = document.getElementById('badge-orders');

      if (invBadge) {
        if (criticalStockCount > 0) {
          invBadge.textContent = criticalStockCount;
          invBadge.classList.remove('hidden');
        } else {
          invBadge.classList.add('hidden');
        }
      }

      if (ordBadge) {
        if (pendingOutletReqs > 0) {
          itemsHtml += '<div data-notif-nav="b2b-crm-directory" data-notif-section="sec-crm-outlet-requests" class="search-item flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-surface-container-low transition-colors">' +
            '<span class="material-symbols-outlined text-primary text-[18px] shrink-0">add_business</span>' +
            '<div class="flex flex-col"><span class="font-medium text-on-surface">' + pendingOutletReqs + ' Pengajuan Outlet Baru</span>' +
            '<span class="text-[11px] text-on-surface-variant">Verifikasi di Direktori B2B CRM</span></div></div>';
        }
        if (pendingCount > 0) {
          ordBadge.textContent = pendingCount;
          ordBadge.classList.remove('hidden');
        } else {
          ordBadge.classList.add('hidden');
        }
      }
    },

    bindGlobalKeyboard: function () {
      var self = this;
      document.addEventListener('keydown', function (e) {
        // Press Escape to close modal or search dropdown
        if (e.key === 'Escape') {
          self.closeModal();
          var sDrop = document.getElementById('global-search-dropdown');
          if (sDrop) sDrop.classList.add('hidden');
        }
      });

      // Browser forward/backward navigation via hashchange
      window.addEventListener('hashchange', function () {
        var h = window.location.hash.replace(/^#\/?/, '');
        if (h === 'login') {
          if (window.ArbaAuth && typeof window.ArbaAuth.showLoginPortal === 'function') {
            window.ArbaAuth.showLoginPortal();
          }
          return;
        }
        var validPaths = [
          'executive-dashboard',
          'inventory-stock-ledger',
          'b2b-crm-directory',
          'order-approval-queue',
          'field-sales-pwa-preview',
          'user-management',
          'user-profile-settings'
        ];
        if (h && validPaths.indexOf(h) !== -1) {
          if (h !== window.ArbaStore.getState().currentPath) {
            window.ArbaStore.setPath(h);
          }
        }
      });
    },

    // Global Offline Mode & Sync Progress Banner Controller
    bindSyncProgressBanner: function () {
      var self = this;
      var syncBtn = document.getElementById('global-sync-now-btn');
      if (syncBtn) {
        syncBtn.addEventListener('click', function () {
          if (window.ArbaStore && typeof window.ArbaStore.syncNow === 'function') {
            window.ArbaStore.syncNow();
          }
        });
      }

      window.addEventListener('arba:sync-progress', function (e) {
        var d = (e && e.detail) || {};
        self.renderSyncBanner(d);
      });
    },

    syncOfflineBannerFromState: function (state) {
      var b = document.getElementById('global-sync-status-banner');
      // Di halaman Field Sales PWA sudah ada 1 banner khusus — hindari double alert
      if (!state || !state.currentUser || state.currentPath === 'field-sales-pwa-preview' || state.currentUser.role === 'field-sales') {
        if (b) b.classList.add('hidden');
        return;
      }
      var qLen = (state.offlineQueue && state.offlineQueue.length) || 0;
      if (!state.isOnline) {
        this.renderSyncBanner({
          phase: 'offline',
          current: 0,
          total: qLen,
          message: 'Mode Offline Aktif — Anda sedang bekerja tanpa jaringan. ' +
            (qLen > 0 ? qLen + ' transaksi tersimpan aman di IndexedDB lokal.' : 'Transaksi akan disimpan di IndexedDB lokal.')
        });
      } else if (qLen > 0) {
        this.renderSyncBanner({
          phase: 'offline',
          current: 0,
          total: qLen,
          message: qLen + ' transaksi lokal menunggu sinkronisasi ke Server Pusat.'
        });
      } else if (this._lastSyncPhase === 'offline') {
        if (b) b.classList.add('hidden');
        this._lastSyncPhase = 'idle';
      }
    },

    renderSyncBanner: function (detail) {
      var banner = document.getElementById('global-sync-status-banner');
      var iconEl = document.getElementById('global-sync-icon');
      var msgEl = document.getElementById('global-sync-message');
      var pctEl = document.getElementById('global-sync-percent');
      var btnEl = document.getElementById('global-sync-now-btn');
      var trackEl = document.getElementById('global-sync-progress-track');
      var fillEl = document.getElementById('global-sync-progress-fill');
      if (!banner || !msgEl) return;

      var st = window.ArbaStore ? window.ArbaStore.getState() : null;
      if (!st || !st.currentUser || st.currentPath === 'field-sales-pwa-preview' || st.currentUser.role === 'field-sales') {
        banner.classList.add('hidden');
        return;
      }

      if (this._syncBannerHideTimer) {
        clearTimeout(this._syncBannerHideTimer);
        this._syncBannerHideTimer = null;
      }

      var phase = detail.phase || 'idle';
      this._lastSyncPhase = phase;
      banner.classList.remove('hidden', 'sync-offline', 'sync-syncing', 'sync-success', 'sync-error');

      var total = Math.max(1, Number(detail.total) || 1);
      var current = Math.max(0, Number(detail.current) || 0);

      if (phase === 'offline') {
        banner.classList.add('sync-offline');
        if (iconEl) iconEl.textContent = 'cloud_off';
        msgEl.textContent = detail.message || 'Mode Offline Aktif — Transaksi disimpan di IndexedDB lokal.';
        if (pctEl) pctEl.textContent = '';
        if (btnEl) btnEl.classList.remove('hidden');
        if (trackEl) trackEl.classList.add('hidden');
      } else if (phase === 'syncing') {
        banner.classList.add('sync-syncing');
        if (iconEl) iconEl.textContent = 'sync';
        msgEl.textContent = detail.message || 'Menyinkronkan data ke server pusat...';
        var pct = Math.min(95, Math.max(35, Math.round((current / total) * 100)));
        if (pctEl) pctEl.textContent = pct + '%';
        if (btnEl) btnEl.classList.add('hidden');
        if (trackEl) trackEl.classList.remove('hidden');
        if (fillEl) fillEl.style.width = pct + '%';
      } else if (phase === 'success') {
        banner.classList.add('sync-success');
        if (iconEl) iconEl.textContent = 'cloud_done';
        msgEl.textContent = detail.message || 'Sinkronisasi sukses!';
        if (pctEl) pctEl.textContent = '100%';
        if (btnEl) btnEl.classList.add('hidden');
        if (trackEl) trackEl.classList.remove('hidden');
        if (fillEl) fillEl.style.width = '100%';
        this._syncBannerHideTimer = setTimeout(function () {
          var stNow = window.ArbaStore ? window.ArbaStore.getState() : null;
          if (stNow && stNow.isOnline && (!stNow.offlineQueue || stNow.offlineQueue.length === 0)) {
            banner.classList.add('hidden');
          }
        }, 4000);
      } else if (phase === 'error') {
        banner.classList.add('sync-error');
        if (iconEl) iconEl.textContent = 'sync_problem';
        msgEl.textContent = detail.message || 'Sinkronisasi tertunda — data diamankan di IndexedDB lokal.';
        if (pctEl) pctEl.textContent = '';
        if (btnEl) btnEl.classList.remove('hidden');
        if (trackEl) trackEl.classList.add('hidden');
      } else {
        banner.classList.add('hidden');
      }
    },

    // Modal Manager
    openModal: function (html) {
      var container = document.getElementById('modal-container');
      if (!container) return;

      container.innerHTML = `
        <div class="modal-overlay" id="active-modal-overlay">
          ${html}
        </div>
      `;
      if (document.body) {
        document.body.classList.add('has-open-modal');
      }

      var overlay = document.getElementById('active-modal-overlay');
      if (overlay) {
        overlay.onclick = function (e) {
          if (e.target === overlay) {
            window.ArbaApp.closeModal();
          }
        };
      }
    },

    closeModal: function () {
      this.hideInfoPopover();
      var container = document.getElementById('modal-container');
      if (container) {
        container.innerHTML = '';
      }
      if (document.body) {
        document.body.classList.remove('has-open-modal');
      }
    },

    // Reusable tap-to-open info button HTML helper
    infoBtn: function (text, ariaLabel) {
      var esc = (window.ArbaUtils && window.ArbaUtils.escapeHtml) || function (s) { return String(s || ''); };
      var label = ariaLabel || 'Lihat informasi';
      return '<button type="button" class="arba-info-btn" data-info="' + esc(text) + '" aria-label="' + esc(label) + '" aria-expanded="false"><span class="material-symbols-outlined" aria-hidden="true">info</span></button>';
    },

    hideInfoPopover: function () {
      if (this._activeInfoBtn) {
        this._activeInfoBtn.setAttribute('aria-expanded', 'false');
        this._activeInfoBtn = null;
      }
      var pop = document.getElementById('arba-info-popover');
      if (pop) {
        pop.classList.add('hidden');
        pop.textContent = '';
      }
    },

    showInfoPopover: function (btn) {
      if (!btn) return;
      var text = btn.getAttribute('data-info');
      if (!text) return;

      if (this._activeInfoBtn === btn) {
        this.hideInfoPopover();
        return;
      }

      this.hideInfoPopover();

      var pop = document.getElementById('arba-info-popover');
      if (!pop) {
        pop = document.createElement('div');
        pop.id = 'arba-info-popover';
        pop.className = 'arba-info-popover hidden';
        pop.setAttribute('role', 'tooltip');
        document.body.appendChild(pop);
      }

      pop.textContent = text;
      pop.classList.remove('hidden');
      this._activeInfoBtn = btn;
      btn.setAttribute('aria-expanded', 'true');

      var rect = btn.getBoundingClientRect();
      var popRect = pop.getBoundingClientRect();
      var pad = 10;
      var gap = 6;

      var top = rect.bottom + gap;
      if (top + popRect.height > window.innerHeight - pad) {
        top = rect.top - popRect.height - gap;
      }
      if (top < pad) top = pad;

      var left = rect.left + (rect.width / 2) - (popRect.width / 2);
      if (left + popRect.width > window.innerWidth - pad) {
        left = window.innerWidth - popRect.width - pad;
      }
      if (left < pad) left = pad;

      pop.style.top = Math.round(top) + 'px';
      pop.style.left = Math.round(left) + 'px';
    },

    bindInfoPopovers: function () {
      if (this._infoPopoversBound) return;
      this._infoPopoversBound = true;
      var self = this;

      document.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.arba-info-btn') : null;
        if (btn) {
          e.preventDefault();
          e.stopPropagation();
          self.showInfoPopover(btn);
          return;
        }
        var inPop = e.target && e.target.closest ? e.target.closest('#arba-info-popover') : null;
        if (!inPop && self._activeInfoBtn) {
          self.hideInfoPopover();
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && self._activeInfoBtn) {
          self.hideInfoPopover();
        }
      });

      window.addEventListener('resize', function () {
        if (self._activeInfoBtn) self.hideInfoPopover();
      });

      window.addEventListener('scroll', function () {
        if (self._activeInfoBtn) self.hideInfoPopover();
      }, true);
    },

    // Toast Manager
    showToast: function (message, icon) {
      var toastContainer = document.getElementById('toast-container');
      if (!toastContainer) return;

      var esc = (window.ArbaUtils && window.ArbaUtils.escapeHtml) || function (s) { return String(s || ''); };
      var rawIcon = String(icon || 'check_circle').trim();
      var safeIcon = /^[a-z0-9_]+$/i.test(rawIcon) ? rawIcon : 'check_circle';
      toastContainer.innerHTML = `
        <div class="toast-popup">
          <span class="material-symbols-outlined text-[22px] text-emerald-400" style="color: #22c55e;">
            ${esc(safeIcon)}
          </span>
          <span class="font-medium text-xs">${esc(message)}</span>
        </div>
      `;

      if (this._toastTimer) {
        clearTimeout(this._toastTimer);
      }

      this._toastTimer = setTimeout(function () {
        toastContainer.innerHTML = '';
      }, 3200);
    }
  };

  // Launch on DOMContentLoaded
  document.addEventListener('DOMContentLoaded', function () {
    window.ArbaApp.init();
  });
})();
