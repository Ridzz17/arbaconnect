/**
 * =============================================================================
 * ArbaConnect ERP - User Profile Settings & Super Admin User Management View
 * CV Arba'in Solo Raya
 * =============================================================================
 *
 * Mencakup 2 Halaman Utama:
 * 1. `user-profile-settings` (Edit Detail User & Ganti Password - untuk semua user yang login)
 * 2. `user-management` (Manajemen Seluruh User, Hak Akses Modul & Reset Password - khusus Super Admin)
 */

(function () {
  'use strict';

  window.ArbaViews = window.ArbaViews || {};

  var ROLE_LABELS = {
    'super-admin': { label: 'Super Admin (Akses Penuh)', bg: '#ffe4e6', text: '#be123c', icon: 'admin_panel_settings' },
    'executive': { label: 'Direktur & Manajemen Puncak', bg: '#e6f4f1', text: '#005c55', icon: 'monitoring' },
    'inventory': { label: 'Admin Gudang & Logistik FEFO', bg: '#e0f2fe', text: '#0369a1', icon: 'warehouse' },
    'sales-ops': { label: 'Admin Penjualan & Piutang', bg: '#f3e8ff', text: '#6d28d9', icon: 'fact_check' },
    'field-sales': { label: 'Sales Lapangan (Kanvas)', bg: '#fef3c7', text: '#b45309', icon: 'smartphone' }
  };

  var ALL_MODULES = [
    { path: 'executive-dashboard', name: 'Dasbor Direksi & Pemantauan Bisnis', icon: 'dashboard', desc: 'Omset bulanan, peringatan stok & kedaluwarsa, serta perkiraan produksi pabrik' },
    { path: 'inventory-stock-ledger', name: 'Gudang & Buku Besar Stok FEFO', icon: 'inventory_2', desc: 'Stok fisik Gudang Kartasura, urutan batch kedaluwarsa terdekat, & cek bawaan sales' },
    { path: 'b2b-crm-directory', name: 'Data Apotek Mitra & Konsinyasi', icon: 'store', desc: 'Daftar pelanggan apotek, batas plafon kredit, & pantauan barang titip jual' },
    { path: 'order-approval-queue', name: 'Verifikasi Faktur & Pengiriman', icon: 'fact_check', desc: 'Pemeriksaan faktur pesanan dari sales, alokasi barang, & surat jalan armada' },
    { path: 'field-sales-pwa-preview', name: 'Aplikasi Kerja Sales Lapangan', icon: 'smartphone', desc: 'Absen lokasi GPS di apotek, input nota barang, tanda tangan apoteker & foto rak' },
    { path: 'user-management', name: 'Kelola Semua Akun Pegawai (Super Admin)', icon: 'manage_accounts', desc: 'Tambah/edit pegawai, reset password, & atur hak akses halaman tiap divisi' },
    { path: 'user-profile-settings', name: 'Profil Saya & Ganti Password', icon: 'person_edit', desc: 'Halaman pengaturan biodata pegawai, ganti password login & PIN offline' }
  ];

  var adminState = {
    searchQuery: '',
    roleFilter: 'ALL',
    showPasswords: false
  };
  var pendingRecoveryCodes = null;
  var pending2faSetup = null;

  // ===========================================================================
  // 1. HALAMAN EDIT DETAIL USER & GANTI PASSWORD (`user-profile-settings`)
  // ===========================================================================
  function renderUserProfileSettings(container) {
    var appState = window.ArbaStore.getState();
    var user = appState.currentUser;
    if (!user) {
      if (window.ArbaAuth && typeof window.ArbaAuth.showLoginPortal === 'function') {
        window.ArbaAuth.showLoginPortal();
      }
      return;
    }

    var roleInfo = ROLE_LABELS[user.role] || ROLE_LABELS['executive'];
    var allowedPaths = window.ArbaStore.getAllowedPathsForUser(user);

    var html = `
      <div class="flex flex-col w-full gap-space-lg pb-space-xl">
        <!-- Header Breadcrumb -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60">
          <div>
            <div class="flex items-center gap-2 text-xs text-on-surface-variant font-medium mb-1">
              <span class="text-primary font-semibold">Pengaturan Akun &amp; Keamanan</span>
              <span>·</span>
              <span>${roleInfo.label}</span>
            </div>
            <h1 class="text-2xl text-on-surface tracking-tight font-bold">
              Detail Profil Pengguna &amp; Ganti Password
            </h1>
            <p class="text-xs text-on-surface-variant mt-0.5">
              Perbarui informasi identitas kerja Anda serta kelola kata sandi login dan PIN Offline-First.
            </p>
          </div>
          <div class="flex items-center gap-2">
            ${user.role === 'super-admin' ? `
              <button
                id="btn-goto-user-mgmt"
                type="button"
                class="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer border-0 shadow-xs"
              >
                <span class="material-symbols-outlined text-[16px]">admin_panel_settings</span>
                <span>Kelola Semua User (Super Admin)</span>
              </button>
            ` : ''}
            <button
              id="btn-profile-page-logout"
              type="button"
              class="px-3.5 py-2 rounded-lg bg-surface-container-high hover:bg-rose-50 text-rose-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-rose-200"
            >
              <span class="material-symbols-outlined text-[16px]">logout</span>
              <span>Logout Sesi</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-space-lg">
          <!-- KOLOM KIRI (4 Kolom): Ringkasan Identitas & Hak Akses Modul -->
          <div class="lg:col-span-4 flex flex-col gap-4">
            <div class="bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60 flex flex-col items-center text-center">
              <div
                id="profile-preview-avatar"
                style="width:72px; height:72px; border-radius:20px; background:${window.ArbaUtils.safeHexColor(user.badgeColor, '#005c55')}; color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:800; box-shadow:0 10px 24px rgba(0,92,85,0.22); margin-bottom:12px;"
              >
                ${window.ArbaUtils.escapeHtml(user.avatarInitials || 'US')}
              </div>
              <span style="padding:3px 10px; border-radius:999px; font-size:11px; font-weight:800; background:${roleInfo.bg}; color:${roleInfo.text};">
                ${roleInfo.label.toUpperCase()}
              </span>
              <h2 class="text-lg font-bold text-on-surface mt-2">${window.ArbaUtils.escapeHtml(user.name)}</h2>
              <p class="text-xs text-on-surface-variant font-medium">${window.ArbaUtils.escapeHtml(user.title)} • ${window.ArbaUtils.escapeHtml(user.division)}</p>

              <div class="w-full mt-4 pt-4 border-t border-border-subtle text-left space-y-2 text-xs">
                <div class="flex justify-between">
                  <span class="text-on-surface-variant">ID Pegawai:</span>
                  <span class="font-mono font-bold text-primary">${window.ArbaUtils.escapeHtml(user.id)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-on-surface-variant">Username Login:</span>
                  <span class="font-mono font-semibold text-on-surface">@${window.ArbaUtils.escapeHtml(user.username)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-on-surface-variant">Email Resmi:</span>
                  <span class="font-semibold text-on-surface">${window.ArbaUtils.escapeHtml(user.email)}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-on-surface-variant">No. Telepon / WA:</span>
                  <span class="font-mono text-on-surface">${window.ArbaUtils.escapeHtml(user.phone || '-')}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- KOLOM KANAN (8 Kolom): Form Edit Detail User & Form Ganti Password -->
          <div class="lg:col-span-8 flex flex-col gap-6">
            <!-- Form 1: Edit Detail Profil User -->
            <div class="bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60">
              <div class="flex items-center gap-2.5 pb-4 mb-4 border-b border-border-subtle">
                <span class="material-symbols-outlined text-primary text-[22px]">badge</span>
                <div class="flex items-center gap-1">
                  <h3 class="text-base font-bold text-on-surface">Edit Detail Profil Pengguna</h3>
                  ${window.ArbaApp.infoBtn('Perubahan langsung tersimpan di perangkat lokal & disinkronkan ke Server SQL Pusat.', 'Informasi penyimpanan profil')}
                </div>
              </div>

              <form id="form-edit-own-profile" class="space-y-4 text-xs">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Nama Lengkap</label>
                    <input
                      type="text"
                      id="prof-name"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.name)}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-semibold"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Username Login</label>
                    <input
                      type="text"
                      id="prof-username"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.username)}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono font-semibold"
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Alamat Email Resmi</label>
                    <input
                      type="email"
                      id="prof-email"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.email)}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Nomor Telepon / WhatsApp</label>
                    <input
                      type="text"
                      id="prof-phone"
                      value="${window.ArbaUtils.escapeHtml(user.phone || '')}"
                      placeholder="Contoh: 081234567890"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono"
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Jabatan / Posisi</label>
                    <input
                      type="text"
                      id="prof-title"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.title)}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Divisi / Rayon Area Tugas</label>
                    <input
                      type="text"
                      id="prof-division"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.division)}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface"
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Inisial Avatar (Maks 2 Huruf)</label>
                    <input
                      type="text"
                      id="prof-initials"
                      maxlength="2"
                      required
                      value="${window.ArbaUtils.escapeHtml(user.avatarInitials || 'US')}"
                      class="w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Warna Badge Profil</label>
                    <input
                      type="color"
                      id="prof-color"
                      value="${window.ArbaUtils.safeHexColor(user.badgeColor, '#005c55')}"
                      class="w-full h-10 p-1 rounded-lg border border-border-subtle bg-surface-container-low cursor-pointer"
                    />
                  </div>
                </div>

                <div class="pt-2 flex justify-end">
                  <button
                    type="submit"
                    class="px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-white font-bold text-xs flex items-center gap-2 cursor-pointer border-0 shadow-xs"
                  >
                    <span class="material-symbols-outlined text-[18px]">save</span>
                    <span>Simpan Perubahan Detail User</span>
                  </button>
                </div>
              </form>
            </div>

            <!-- Form 2: Ganti Password & PIN Offline -->
            <div class="bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60">
              <div class="flex items-center justify-between pb-4 mb-4 border-b border-border-subtle">
                <div class="flex items-center gap-2.5">
                  <span class="material-symbols-outlined text-amber-600 text-[22px]">lock_reset</span>
                  <div class="flex items-center gap-1">
                    <h3 class="text-base font-bold text-on-surface">Ganti Password Login &amp; PIN Offline</h3>
                    ${window.ArbaApp.infoBtn('Gunakan kombinasi kata sandi baru yang kuat. Berlaku untuk login Online maupun Offline.', 'Informasi password')}
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-toggle-pw-fields"
                  class="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-on-surface-variant text-xs font-semibold flex items-center gap-1 cursor-pointer border border-border-subtle"
                >
                  <span class="material-symbols-outlined text-[15px]">visibility</span>
                  <span>Lihat Karakter</span>
                </button>
              </div>

              <div id="pw-change-alert" style="display:none;" class="p-3 rounded-lg text-xs font-semibold mb-4"></div>

              <form id="form-change-own-password" class="space-y-4 text-xs">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Password Saat Ini</label>
                    <input
                      type="password"
                      id="pw-current"
                      required
                      placeholder="Masukkan password Anda saat ini"
                      class="pw-field-toggle w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">PIN Offline 6 Digit Baru</label>
                    <input
                      type="password"
                      id="pw-new-pin"
                      maxlength="8"
                      value="${window.ArbaUtils.escapeHtml(user.pin || '123456')}"
                      placeholder="Contoh: 123456"
                      class="pw-field-toggle w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono"
                    />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Password Baru</label>
                    <input
                      type="password"
                      id="pw-new"
                      required
                      placeholder="Minimal 3 karakter"
                      class="pw-field-toggle w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono"
                    />
                  </div>
                  <div>
                    <label class="block font-bold text-on-surface mb-1">Konfirmasi Password Baru</label>
                    <input
                      type="password"
                      id="pw-confirm"
                      required
                      placeholder="Ulangi password baru"
                      class="pw-field-toggle w-full p-2.5 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono"
                    />
                  </div>
                </div>

                <div class="pt-2 flex justify-end">
                  <button
                    type="submit"
                    class="px-5 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-2 cursor-pointer border-0 shadow-xs"
                  >
                    <span class="material-symbols-outlined text-[18px]">key</span>
                    <span>Perbarui Password &amp; PIN</span>
                  </button>
                </div>
              </form>
            </div>

            <!-- Form 3: Keamanan Dua Langkah (2FA Authenticator) & Kebijakan Idle Timeout -->
            <div class="bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60">
              <div class="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-border-subtle">
                <div class="flex items-center gap-2.5">
                  <span class="material-symbols-outlined text-primary text-[22px]">verified_user</span>
                  <div>
                    <h3 class="text-base font-bold text-on-surface">Keamanan 2FA Authenticator &amp; Sesi Otomatis</h3>
                    <p class="text-xs text-on-surface-variant">Lindungi akun dengan kode 6-digit Google Authenticator / Authy (TOTP).</p>
                  </div>
                </div>
                <span class="px-2.5 py-1 rounded-full text-[11px] font-extrabold ${user.totpEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                  ${user.totpEnabled ? '2FA AKTIF' : '2FA BELUM AKTIF'}
                </span>
              </div>

              <div class="p-3 rounded-lg bg-surface-container-low border border-border-subtle/60 text-xs text-on-surface-variant mb-4 flex items-center justify-between gap-3 flex-wrap">
                <div class="flex items-center gap-2">
                  <span class="material-symbols-outlined text-[18px] text-primary">schedule</span>
                  <span>
                    Kebijakan Idle Timeout Peran Anda:
                    <b class="text-on-surface">
                      ${user.role === 'super-admin' || user.role === 'executive'
                        ? '20 menit tidak aktif → Auto-Logout'
                        : (user.role === 'field-sales' ? '6 jam tidak aktif → Kunci Layar PIN (Antrean Offline Aman)' : '45 menit tidak aktif → Auto-Logout')}
                    </b>
                  </span>
                </div>
              </div>

              <div id="twofa-alert" style="display:none;" class="p-3 rounded-lg text-xs font-semibold mb-4"></div>

              ${pendingRecoveryCodes && pendingRecoveryCodes.length ? `
                <div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200 mb-4 text-xs">
                  <div class="font-extrabold text-emerald-900 text-sm mb-1">2FA Berhasil Diaktifkan! Simpan Kode Pemulihan Ini</div>
                  <p class="text-emerald-800 mb-3">Gunakan salah satu kode di bawah ini jika HP/Authenticator Anda hilang. Setiap kode hanya berlaku 1 kali.</p>
                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                    ${pendingRecoveryCodes.map(function (rc) {
                      return `<div class="p-2 rounded-lg bg-white border border-emerald-200 font-mono font-bold text-center text-emerald-900">${window.ArbaUtils.escapeHtml(rc)}</div>`;
                    }).join('')}
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <button type="button" id="btn-copy-recovery-codes" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer border-0">
                      Salin Semua Kode
                    </button>
                    <button type="button" id="btn-dismiss-recovery-codes" class="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-bold cursor-pointer">
                      Saya Sudah Menyimpan Kode Ini
                    </button>
                  </div>
                </div>
              ` : ''}

              ${!user.totpEnabled ? `
                ${(user.role === 'super-admin' || user.role === 'executive' || user.role === 'inventory') ? `
                  <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold mb-4">
                    Direkomendasikan aktif untuk peran <b>${window.ArbaUtils.escapeHtml(roleInfo.label)}</b> guna melindungi data keuangan &amp; stok gudang.
                  </div>
                ` : ''}

                ${!pending2faSetup ? `
                  <button
                    type="button"
                    id="btn-start-2fa-setup"
                    class="px-4 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-white font-bold text-xs flex items-center gap-2 cursor-pointer border-0 shadow-xs"
                  >
                    <span class="material-symbols-outlined text-[18px]">qr_code_2</span>
                    <span>Aktifkan Authenticator (Google Authenticator / Authy)</span>
                  </button>
                ` : `
                  <div class="p-4 rounded-xl bg-surface-container-low border border-border-subtle space-y-4 text-xs">
                    <div class="flex flex-col sm:flex-row gap-4 items-center">
                      <div class="p-2 bg-white rounded-xl border border-border-subtle shrink-0">
                        ${window.ArbaUtils.generateQrSvg(pending2faSetup.otpauthUri, 200)}
                      </div>
                      <div class="space-y-2 flex-1">
                        <div class="font-bold text-on-surface text-sm">1. Scan QR Code dengan Aplikasi Authenticator</div>
                        <p class="text-on-surface-variant">Buka <b>Google Authenticator</b> atau <b>Authy</b>, pilih <i>Tambah akun → Pindai kode QR</i>. Jika tidak bisa scan, masukkan kode rahasia berikut secara manual:</p>
                        <div class="flex items-center gap-2 flex-wrap">
                          <code class="px-2.5 py-1.5 rounded-lg bg-white border border-border-subtle font-mono font-bold text-primary text-xs tracking-wider">${window.ArbaUtils.escapeHtml((pending2faSetup.secret || '').replace(/(.{4})/g, '$1 ').trim())}</code>
                          <button type="button" id="btn-copy-2fa-secret" class="px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high font-bold text-on-surface border border-border-subtle cursor-pointer">
                            Salin Secret
                          </button>
                        </div>
                      </div>
                    </div>

                    <form id="form-verify-enable-2fa" class="pt-3 border-t border-border-subtle flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                      <div class="flex-1">
                        <label class="block font-bold text-on-surface mb-1">2. Masukkan 6 Digit Kode dari Aplikasi</label>
                        <input
                          type="text"
                          id="input-enable-2fa-code"
                          required
                          maxlength="6"
                          inputmode="numeric"
                          placeholder="000000"
                          class="w-full p-2.5 rounded-lg border border-border-subtle bg-white text-on-surface font-mono font-bold text-center tracking-widest text-sm"
                        />
                      </div>
                      <div class="flex gap-2">
                        <button type="button" id="btn-cancel-2fa-setup" class="px-3.5 py-2.5 rounded-lg bg-white border border-border-subtle text-on-surface-variant font-bold cursor-pointer">
                          Batal
                        </button>
                        <button type="submit" class="px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer border-0">
                          Verifikasi &amp; Aktifkan
                        </button>
                      </div>
                    </form>
                  </div>
                `}
              ` : `
                <div class="text-xs text-on-surface-variant mb-4">
                  Authenticator 2FA aktif pada akun Anda. Sisa kode pemulihan cadangan: <b class="text-on-surface">${Number(user.totpRecoveryCount || 0)} kode</b>.
                </div>
                <form id="form-disable-2fa" class="p-4 rounded-xl bg-rose-50/60 border border-rose-200 space-y-3 text-xs">
                  <div class="font-bold text-rose-900">Nonaktifkan Autentikasi 2FA</div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label class="block font-bold text-on-surface mb-1">Password Saat Ini</label>
                      <input type="password" id="disable-2fa-pw" required placeholder="Password login Anda" class="w-full p-2 rounded-lg border border-border-subtle bg-white text-on-surface font-mono" />
                    </div>
                    <div>
                      <label class="block font-bold text-on-surface mb-1">Kode 6-Digit Authenticator / Pemulihan</label>
                      <input type="text" id="disable-2fa-code" required placeholder="000000" class="w-full p-2 rounded-lg border border-border-subtle bg-white text-on-surface font-mono" />
                    </div>
                  </div>
                  <div class="flex justify-end">
                    <button type="submit" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer border-0">
                      Nonaktifkan 2FA
                    </button>
                  </div>
                </form>
              `}
            </div>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;
    bindProfileSettingsEvents(container, user, function () {
      renderUserProfileSettings(container);
    });
  }

  function bindProfileSettingsEvents(container, user, reRenderFn) {
    var btnGotoMgmt = container.querySelector('#btn-goto-user-mgmt');
    if (btnGotoMgmt) {
      btnGotoMgmt.onclick = function () {
        window.ArbaApp.navigate('user-management');
      };
    }

    var btnLogout = container.querySelector('#btn-profile-page-logout');
    if (btnLogout) {
      btnLogout.onclick = function () {
        window.ArbaStore.logoutUser();
      };
    }

    container.querySelectorAll('.btn-jump-allowed-module').forEach(function (btn) {
      btn.onclick = function () {
        var p = btn.getAttribute('data-path');
        if (p) window.ArbaApp.navigate(p);
      };
    });

    var formProfile = container.querySelector('#form-edit-own-profile');
    if (formProfile) {
      formProfile.onsubmit = function (e) {
        e.preventDefault();
        window.ArbaStore.updateUserProfile(user.id, {
          name: document.getElementById('prof-name').value,
          username: document.getElementById('prof-username').value,
          email: document.getElementById('prof-email').value,
          phone: document.getElementById('prof-phone').value,
          title: document.getElementById('prof-title').value,
          division: document.getElementById('prof-division').value,
          avatarInitials: document.getElementById('prof-initials').value,
          badgeColor: document.getElementById('prof-color').value
        });
      };
    }

    var btnTogglePw = container.querySelector('#btn-toggle-pw-fields');
    if (btnTogglePw) {
      btnTogglePw.onclick = function () {
        var fields = container.querySelectorAll('.pw-field-toggle');
        var isHidden = fields[0] && fields[0].type === 'password';
        fields.forEach(function (f) {
          f.type = isHidden ? 'text' : 'password';
        });
      };
    }

    var formPw = container.querySelector('#form-change-own-password');
    var pwAlert = container.querySelector('#pw-change-alert');
    if (formPw) {
      formPw.onsubmit = function (e) {
        e.preventDefault();
        var curPw = document.getElementById('pw-current').value;
        var newPw = document.getElementById('pw-new').value;
        var confPw = document.getElementById('pw-confirm').value;
        var newPin = document.getElementById('pw-new-pin').value;

        if (newPw !== confPw) {
          if (pwAlert) {
            pwAlert.style.display = 'block';
            pwAlert.style.background = '#fef2f2';
            pwAlert.style.color = '#b91c1c';
            pwAlert.style.border = '1px solid #fecaca';
            pwAlert.textContent = 'Konfirmasi password baru tidak cocok dengan password baru!';
          }
          return;
        }

        var res = window.ArbaStore.changeUserPassword(user.id, curPw, newPw, newPin, false);
        if (!res.ok) {
          if (pwAlert) {
            pwAlert.style.display = 'block';
            pwAlert.style.background = '#fef2f2';
            pwAlert.style.color = '#b91c1c';
            pwAlert.style.border = '1px solid #fecaca';
            pwAlert.textContent = res.message;
          }
          return;
        }

        if (pwAlert) {
          pwAlert.style.display = 'block';
          pwAlert.style.background = '#dcfce7';
          pwAlert.style.color = '#166534';
          pwAlert.style.border = '1px solid #86efac';
          pwAlert.textContent = 'Password & PIN berhasil diperbarui! Gunakan password baru ini saat Anda login berikutnya.';
        }
        document.getElementById('pw-current').value = '';
        document.getElementById('pw-new').value = '';
        document.getElementById('pw-confirm').value = '';
      };
    }

    function show2faAlert(msg, isError) {
      var box = container.querySelector('#twofa-alert');
      if (!box) return;
      box.style.display = 'block';
      box.style.background = isError ? '#fef2f2' : '#dcfce7';
      box.style.color = isError ? '#b91c1c' : '#166534';
      box.style.border = isError ? '1px solid #fecaca' : '1px solid #86efac';
      box.textContent = msg;
    }

    var btnCopyRecovery = container.querySelector('#btn-copy-recovery-codes');
    if (btnCopyRecovery && pendingRecoveryCodes) {
      btnCopyRecovery.onclick = function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(pendingRecoveryCodes.join('\n')).catch(function () {});
        }
        window.ArbaApp.showToast('Kode pemulihan disalin ke clipboard.', 'content_copy');
      };
    }

    var btnDismissRecovery = container.querySelector('#btn-dismiss-recovery-codes');
    if (btnDismissRecovery) {
      btnDismissRecovery.onclick = function () {
        pendingRecoveryCodes = null;
        reRenderFn();
      };
    }

    var btnStart2fa = container.querySelector('#btn-start-2fa-setup');
    if (btnStart2fa) {
      btnStart2fa.onclick = async function () {
        if (!window.ArbaStore.getState().isOnline) {
          show2faAlert('Aktivasi 2FA membutuhkan koneksi online ke server pusat.', true);
          return;
        }
        try {
          var headers = window.ArbaOfflineSync && window.ArbaOfflineSync.getAuthHeaders
            ? window.ArbaOfflineSync.getAuthHeaders({ 'Content-Type': 'application/json' })
            : { 'Content-Type': 'application/json' };
          var res = await fetch('/api/auth/2fa/setup', { method: 'POST', headers: headers, credentials: 'same-origin' });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.otpauthUri) {
            show2faAlert(data.message || 'Gagal memulai setup 2FA.', true);
            return;
          }
          pending2faSetup = { secret: data.secret, otpauthUri: data.otpauthUri };
          reRenderFn();
        } catch (err) {
          show2faAlert('Terjadi kesalahan koneksi saat setup 2FA.', true);
        }
      };
    }

    var btnCopySecret = container.querySelector('#btn-copy-2fa-secret');
    if (btnCopySecret && pending2faSetup) {
      btnCopySecret.onclick = function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(pending2faSetup.secret).catch(function () {});
        }
        window.ArbaApp.showToast('Secret key disalin ke clipboard.', 'content_copy');
      };
    }

    var btnCancel2fa = container.querySelector('#btn-cancel-2fa-setup');
    if (btnCancel2fa) {
      btnCancel2fa.onclick = function () {
        pending2faSetup = null;
        reRenderFn();
      };
    }

    var formEnable2fa = container.querySelector('#form-verify-enable-2fa');
    if (formEnable2fa) {
      formEnable2fa.onsubmit = async function (e) {
        e.preventDefault();
        var code = (document.getElementById('input-enable-2fa-code') || {}).value || '';
        try {
          var headers = window.ArbaOfflineSync && window.ArbaOfflineSync.getAuthHeaders
            ? window.ArbaOfflineSync.getAuthHeaders({ 'Content-Type': 'application/json' })
            : { 'Content-Type': 'application/json' };
          var res = await fetch('/api/auth/2fa/enable', {
            method: 'POST',
            headers: headers,
            credentials: 'same-origin',
            body: JSON.stringify({ code: code.trim() })
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.user) {
            show2faAlert(data.message || 'Kode verifikasi tidak valid.', true);
            return;
          }
          pending2faSetup = null;
          pendingRecoveryCodes = data.recoveryCodes || [];
          window.ArbaStore.loginUser(data.user, { preservePath: true, silent: true });
          window.ArbaApp.showToast('Autentikasi 2FA berhasil diaktifkan!', 'verified_user');
          reRenderFn();
        } catch (err) {
          show2faAlert('Gagal mengaktifkan 2FA.', true);
        }
      };
    }

    var formDisable2fa = container.querySelector('#form-disable-2fa');
    if (formDisable2fa) {
      formDisable2fa.onsubmit = async function (e) {
        e.preventDefault();
        var pw = (document.getElementById('disable-2fa-pw') || {}).value || '';
        var code = (document.getElementById('disable-2fa-code') || {}).value || '';
        try {
          var headers = window.ArbaOfflineSync && window.ArbaOfflineSync.getAuthHeaders
            ? window.ArbaOfflineSync.getAuthHeaders({ 'Content-Type': 'application/json' })
            : { 'Content-Type': 'application/json' };
          var res = await fetch('/api/auth/2fa/disable', {
            method: 'POST',
            headers: headers,
            credentials: 'same-origin',
            body: JSON.stringify({ password: pw, code: code.trim() })
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.user) {
            show2faAlert(data.message || 'Gagal menonaktifkan 2FA.', true);
            return;
          }
          pendingRecoveryCodes = null;
          window.ArbaStore.loginUser(data.user, { preservePath: true, silent: true });
          window.ArbaApp.showToast('Autentikasi 2FA dinonaktifkan.', 'lock_open');
          reRenderFn();
        } catch (err) {
          show2faAlert('Gagal menghubungi server untuk menonaktifkan 2FA.', true);
        }
      };
    }
  }

  // ===========================================================================
  // 1B. MOBILE AKUN TAB (Dipakai oleh Field Sales Unified PWA Shell)
  // ===========================================================================
  function renderMobileAccountTab(container) {
    var appState = window.ArbaStore.getState();
    var user = appState.currentUser;
    if (!user) {
      if (window.ArbaAuth && typeof window.ArbaAuth.showLoginPortal === 'function') {
        window.ArbaAuth.showLoginPortal();
      }
      return;
    }

    var roleInfo = ROLE_LABELS[user.role] || ROLE_LABELS['field-sales'];
    var qLen = (appState.offlineQueue && appState.offlineQueue.length) || 0;

    var html = `
      <div class="space-y-3">
        <!-- Identity Header Card -->
        <div class="p-3.5 rounded-xl flex items-center gap-3" style="background:#f8fafc; border:1px solid #e2e8f0;">
          <div style="width:48px; height:48px; border-radius:14px; background:${window.ArbaUtils.safeHexColor(user.badgeColor, '#005c55')}; color:#fff; display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:800; flex-shrink:0;">
            ${window.ArbaUtils.escapeHtml(user.avatarInitials || 'US')}
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-bold text-sm text-slate-900 truncate">${window.ArbaUtils.escapeHtml(user.name)}</div>
            <div class="text-[11px] text-slate-600 truncate">${window.ArbaUtils.escapeHtml(user.title)} · ${window.ArbaUtils.escapeHtml(user.division)}</div>
            <div class="text-[10px] font-mono mt-0.5" style="color:#005c55;">@${window.ArbaUtils.escapeHtml(user.username)} · ${window.ArbaUtils.escapeHtml(user.id)}</div>
          </div>
        </div>

        <!-- Session, Sync & Idle Lock Info -->
        <div class="p-3 rounded-xl text-[11px] space-y-1.5" style="background:#fff; border:1px solid #e2e8f0;">
          <div class="flex items-center justify-between">
            <span class="text-slate-500">Status Koneksi</span>
            <span class="font-bold" style="color:${appState.isOnline ? '#15803d' : '#b45309'};">${appState.isOnline ? 'Online' : 'Offline'} (${qLen} antrean)</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-slate-500">Kunci Layar Otomatis</span>
            <span class="font-semibold text-slate-800">${user.role === 'field-sales' ? '6 jam → Kunci PIN' : 'Sesi Web'}</span>
          </div>
          ${qLen > 0 ? `
            <button type="button" id="btn-pwa-akun-sync" class="w-full py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border-0" style="background:#005c55; color:#fff; width:100%;">
              Sinkronkan ${qLen} Antrean Sekarang
            </button>
          ` : ''}
        </div>

        <!-- Form 1: Edit Profil -->
        <div class="p-3.5 rounded-xl space-y-2.5" style="background:#fff; border:1px solid #e2e8f0;">
          <div class="flex items-center gap-1 font-bold text-xs text-slate-900">
            <span class="material-symbols-outlined text-[16px]" style="color:#005c55;">badge</span>
            <span>Edit Profil</span>
            ${window.ArbaApp.infoBtn('Perubahan langsung tersimpan di perangkat lokal & disinkronkan ke Server SQL Pusat.', 'Informasi penyimpanan profil')}
          </div>
          <form id="form-edit-own-profile" class="space-y-2 text-xs">
            <div>
              <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Nama Lengkap</label>
              <input type="text" id="prof-name" required value="${window.ArbaUtils.escapeHtml(user.name)}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs" style="width:100%; border:1px solid #e2e8f0;" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Username</label>
                <input type="text" id="prof-username" required value="${window.ArbaUtils.escapeHtml(user.username)}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Telepon / WA</label>
                <input type="text" id="prof-phone" value="${window.ArbaUtils.escapeHtml(user.phone || '')}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
            </div>
            <div>
              <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Email Resmi</label>
              <input type="email" id="prof-email" required value="${window.ArbaUtils.escapeHtml(user.email)}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs" style="width:100%; border:1px solid #e2e8f0;" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Jabatan</label>
                <input type="text" id="prof-title" required value="${window.ArbaUtils.escapeHtml(user.title)}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Rayon / Divisi</label>
                <input type="text" id="prof-division" required value="${window.ArbaUtils.escapeHtml(user.division)}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Inisial</label>
                <input type="text" id="prof-initials" maxlength="2" required value="${window.ArbaUtils.escapeHtml(user.avatarInitials || 'US')}" class="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 font-mono font-bold uppercase text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Warna Badge</label>
                <input type="color" id="prof-color" value="${window.ArbaUtils.safeHexColor(user.badgeColor, '#005c55')}" class="w-full h-9 p-1 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
            </div>
            <button type="submit" class="w-full py-2 rounded-lg text-xs font-bold cursor-pointer border-0" style="background:#005c55; color:#fff; width:100%;">
              Simpan Perubahan Profil
            </button>
          </form>
        </div>

        <!-- Form 2: Password & PIN Offline -->
        <div class="p-3.5 rounded-xl space-y-2.5" style="background:#fff; border:1px solid #e2e8f0;">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1 font-bold text-xs text-slate-900">
              <span class="material-symbols-outlined text-[16px]" style="color:#d97706;">lock_reset</span>
              <span>Password &amp; PIN Offline</span>
              ${window.ArbaApp.infoBtn('Gunakan kombinasi kata sandi baru yang kuat. Berlaku untuk login Online maupun Offline.', 'Informasi password')}
            </div>
            <button type="button" id="btn-toggle-pw-fields" class="text-[11px] font-semibold px-2 py-1 rounded border-0 cursor-pointer" style="background:#f1f5f9; color:#334155;">Lihat</button>
          </div>
          <div id="pw-change-alert" style="display:none;" class="p-2.5 rounded-lg text-[11px] font-semibold"></div>
          <form id="form-change-own-password" class="space-y-2 text-xs">
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Password Saat Ini</label>
                <input type="password" id="pw-current" required class="pw-field-toggle w-full p-2 rounded-lg bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">PIN Offline</label>
                <input type="password" id="pw-new-pin" maxlength="8" value="${window.ArbaUtils.escapeHtml(user.pin || '123456')}" class="pw-field-toggle w-full p-2 rounded-lg bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Password Baru</label>
                <input type="password" id="pw-new" required class="pw-field-toggle w-full p-2 rounded-lg bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-0.5 text-[11px]">Ulangi Password</label>
                <input type="password" id="pw-confirm" required class="pw-field-toggle w-full p-2 rounded-lg bg-slate-50 text-slate-900 font-mono text-xs" style="width:100%; border:1px solid #e2e8f0;" />
              </div>
            </div>
            <button type="submit" class="w-full py-2 rounded-lg text-xs font-bold cursor-pointer border-0" style="background:#d97706; color:#fff; width:100%;">
              Perbarui Password &amp; PIN
            </button>
          </form>
        </div>

        <!-- Form 3: 2FA Authenticator -->
        <div class="p-3.5 rounded-xl space-y-2.5" style="background:#fff; border:1px solid #e2e8f0;">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1 font-bold text-xs text-slate-900">
              <span class="material-symbols-outlined text-[16px]" style="color:#005c55;">verified_user</span>
              <span>Autentikasi 2FA</span>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold" style="${user.totpEnabled ? 'background:#dcfce7; color:#166534;' : 'background:#fef3c7; color:#92400e;'}">
              ${user.totpEnabled ? '2FA AKTIF' : 'BELUM AKTIF'}
            </span>
          </div>
          <div id="twofa-alert" style="display:none;" class="p-2.5 rounded-lg text-[11px] font-semibold"></div>

          ${pendingRecoveryCodes && pendingRecoveryCodes.length ? `
            <div class="p-3 rounded-lg text-[11px] space-y-2" style="background:#ecfdf5; border:1px solid #6ee7b7; color:#065f46;">
              <div class="font-bold">Simpan Kode Pemulihan (1x pakai):</div>
              <div class="grid grid-cols-2 gap-1.5">
                ${pendingRecoveryCodes.map(function (rc) {
                  return `<div class="p-1.5 rounded bg-white text-center font-mono font-bold text-slate-900" style="border:1px solid #a7f3d0;">${window.ArbaUtils.escapeHtml(rc)}</div>`;
                }).join('')}
              </div>
              <div class="flex gap-1.5">
                <button type="button" id="btn-copy-recovery-codes" class="flex-1 py-1.5 rounded font-bold border-0 cursor-pointer" style="background:#059669; color:#fff;">Salin</button>
                <button type="button" id="btn-dismiss-recovery-codes" class="flex-1 py-1.5 rounded font-bold cursor-pointer" style="background:#fff; color:#065f46; border:1px solid #6ee7b7;">Sudah Disimpan</button>
              </div>
            </div>
          ` : ''}

          ${!user.totpEnabled ? `
            ${!pending2faSetup ? `
              <button type="button" id="btn-start-2fa-setup" class="w-full py-2 rounded-lg text-xs font-bold cursor-pointer border-0 flex items-center justify-center gap-1.5" style="background:#005c55; color:#fff; width:100%;">
                <span class="material-symbols-outlined text-[16px]">qr_code_2</span>
                <span>Aktifkan Authenticator</span>
              </button>
            ` : `
              <div class="space-y-2.5 text-xs">
                <div class="flex justify-center p-2 rounded-lg bg-white" style="border:1px solid #e2e8f0;">
                  ${window.ArbaUtils.generateQrSvg(pending2faSetup.otpauthUri, 184)}
                </div>
                <div class="flex items-center justify-between gap-2">
                  <code class="px-2 py-1 rounded bg-slate-100 font-mono text-[10px] font-bold truncate" style="color:#005c55;">${window.ArbaUtils.escapeHtml((pending2faSetup.secret || '').replace(/(.{4})/g, '$1 ').trim())}</code>
                  <button type="button" id="btn-copy-2fa-secret" class="px-2 py-1 rounded text-[10px] font-bold cursor-pointer shrink-0" style="background:#f1f5f9; border:1px solid #cbd5e1;">Salin Secret</button>
                </div>
                <form id="form-verify-enable-2fa" class="space-y-2">
                  <input type="text" id="input-enable-2fa-code" required maxlength="6" inputmode="numeric" placeholder="Kode 6 digit" class="w-full p-2 rounded-lg text-center font-mono font-bold text-sm" style="width:100%; border:1px solid #cbd5e1;" />
                  <div class="flex gap-2">
                    <button type="button" id="btn-cancel-2fa-setup" class="flex-1 py-2 rounded-lg font-bold cursor-pointer" style="background:#fff; color:#475569; border:1px solid #cbd5e1;">Batal</button>
                    <button type="submit" class="flex-1 py-2 rounded-lg font-bold cursor-pointer border-0" style="background:#059669; color:#fff;">Aktifkan</button>
                  </div>
                </form>
              </div>
            `}
          ` : `
            <div class="text-[11px] text-slate-600">Sisa kode pemulihan: <b>${Number(user.totpRecoveryCount || 0)} kode</b></div>
            <form id="form-disable-2fa" class="space-y-2 text-xs">
              <input type="password" id="disable-2fa-pw" required placeholder="Password saat ini" class="w-full p-2 rounded-lg font-mono text-xs" style="width:100%; border:1px solid #fecaca;" />
              <input type="text" id="disable-2fa-code" required placeholder="Kode 6-digit / pemulihan" class="w-full p-2 rounded-lg font-mono text-xs" style="width:100%; border:1px solid #fecaca;" />
              <button type="submit" class="w-full py-2 rounded-lg text-xs font-bold cursor-pointer border-0" style="background:#e11d48; color:#fff; width:100%;">Nonaktifkan 2FA</button>
            </form>
          `}
        </div>

        <!-- Logout -->
        <button
          id="btn-profile-page-logout"
          type="button"
          class="w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
          style="background:#fff1f2; color:#be123c; border:1px solid #fecdd3; width:100%;"
        >
          <span class="material-symbols-outlined text-[17px]">logout</span>
          <span>Keluar Sesi (Logout)</span>
        </button>
      </div>
    `;

    container.innerHTML = html;

    var btnSync = container.querySelector('#btn-pwa-akun-sync');
    if (btnSync) {
      btnSync.onclick = function () {
        if (window.ArbaStore && window.ArbaStore.syncNow) window.ArbaStore.syncNow();
      };
    }

    bindProfileSettingsEvents(container, user, function () {
      renderMobileAccountTab(container);
    });
  }

  // ===========================================================================
  // 2. HALAMAN SUPER ADMIN: MANAJEMEN SEMUA USER & HAK AKSES (`user-management`)
  // ===========================================================================
  function renderUserManagement(container) {
    var appState = window.ArbaStore.getState();
    var currentUser = appState.currentUser;
    if (!currentUser || currentUser.role !== 'super-admin') {
      window.ArbaApp.showToast('Halaman Manajemen User hanya dapat diakses oleh Super Admin!', 'lock');
      window.ArbaStore.setPath(currentUser ? currentUser.defaultPath : 'login');
      return;
    }

    var users = appState.users || [];
    var filteredUsers = users.filter(function (u) {
      var q = adminState.searchQuery.toLowerCase();
      var matchesSearch =
        !q ||
        u.name.toLowerCase().indexOf(q) !== -1 ||
        u.username.toLowerCase().indexOf(q) !== -1 ||
        u.email.toLowerCase().indexOf(q) !== -1 ||
        u.id.toLowerCase().indexOf(q) !== -1 ||
        (u.division || '').toLowerCase().indexOf(q) !== -1;

      var matchesRole = adminState.roleFilter === 'ALL' || u.role === adminState.roleFilter;
      return matchesSearch && matchesRole;
    });

    var activeCount = users.filter(function (u) { return u.active !== false; }).length;
    var salesCount = users.filter(function (u) { return u.role === 'field-sales'; }).length;
    var adminStaffCount = users.filter(function (u) { return u.role === 'inventory' || u.role === 'sales-ops'; }).length;

    var html = `
      <div class="flex flex-col w-full gap-space-lg pb-space-xl">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
          <h1 class="text-xl font-bold text-on-surface tracking-tight">
            Manajemen Pengguna
          </h1>
          <div class="flex flex-wrap items-center gap-2">
            <button
              id="btn-admin-add-user"
              type="button"
              class="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer border-0 shadow-xs"
            >
              <span class="material-symbols-outlined text-[16px]">person_add</span>
              <span>+ Tambah User</span>
            </button>
          </div>
        </div>

        <!-- 4 KPI Cards Ringkasan User -->
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div class="bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
            <div class="text-xs font-semibold uppercase text-on-surface-variant mb-1">Total Akun Terdaftar</div>
            <div class="text-2xl font-bold text-on-surface">${users.length} Akun</div>
            <div class="text-xs text-emerald-700 font-semibold mt-1">${activeCount} Aktif · ${users.length - activeCount} Nonaktif</div>
          </div>
          <div class="bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
            <div class="text-xs font-semibold uppercase text-on-surface-variant mb-1">Super Admin &amp; Direksi</div>
            <div class="text-2xl font-bold text-rose-700">${users.filter(function(u){return u.role === 'super-admin' || u.role === 'executive';}).length} Pejabat</div>
            <div class="text-xs text-on-surface-variant mt-1">Otoritas Penuh &amp; Eksekutif</div>
          </div>
          <div class="bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
            <div class="text-xs font-semibold uppercase text-on-surface-variant mb-1">Admin Gudang &amp; Penjualan</div>
            <div class="text-2xl font-bold text-primary">${adminStaffCount} Admin</div>
            <div class="text-xs text-on-surface-variant mt-1">Akses Terbatas Modul Operasional</div>
          </div>
          <div class="bg-surface-container-lowest p-5 rounded-xl border border-border-subtle/60">
            <div class="text-xs font-semibold uppercase text-on-surface-variant mb-1">Tim Field Sales (PWA)</div>
            <div class="text-2xl font-bold text-amber-600">${salesCount} Personel</div>
            <div class="text-xs text-on-surface-variant mt-1">Terkunci pada Rute &amp; Aplikasi PWA</div>
          </div>
        </div>

        <!-- Tabel Daftar Semua User -->
        <div class="bg-surface-container-lowest p-6 rounded-xl border border-border-subtle/60 flex flex-col gap-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-primary text-[20px]">group</span>
              <h2 class="font-bold text-base text-on-surface">Daftar Lengkap Akun Pengguna (${filteredUsers.length} dari ${users.length})</h2>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="flex items-center bg-surface-container-low px-3 py-1.5 rounded-lg border border-border-subtle/50">
                <span class="material-symbols-outlined text-on-surface-variant text-[18px] mr-1.5" aria-hidden="true">search</span>
                <input
                  type="text"
                  id="admin-user-search"
                  value="${window.ArbaUtils.escapeHtml(adminState.searchQuery)}"
                  aria-label="Cari nama, username, atau email pengguna"
                  placeholder="Cari nama, username, email..."
                  class="bg-transparent text-xs text-on-surface focus:outline-none border-0 w-48"
                />
              </div>
              <select
                id="admin-role-filter"
                aria-label="Filter berdasarkan role pengguna"
                class="bg-surface-container-low px-3 py-1.5 rounded-lg border border-border-subtle/50 text-xs font-semibold text-on-surface cursor-pointer"
              >
                <option value="ALL" ${adminState.roleFilter === 'ALL' ? 'selected' : ''}>Semua Role (${users.length})</option>
                <option value="super-admin" ${adminState.roleFilter === 'super-admin' ? 'selected' : ''}>Super Admin</option>
                <option value="executive" ${adminState.roleFilter === 'executive' ? 'selected' : ''}>Direktur &amp; Manajemen</option>
                <option value="inventory" ${adminState.roleFilter === 'inventory' ? 'selected' : ''}>Admin Gudang &amp; Stok</option>
                <option value="sales-ops" ${adminState.roleFilter === 'sales-ops' ? 'selected' : ''}>Admin Penjualan</option>
                <option value="field-sales" ${adminState.roleFilter === 'field-sales' ? 'selected' : ''}>Sales Lapangan (PWA)</option>
              </select>
            </div>
          </div>

          <div class="overflow-x-auto rounded-xl border border-border-subtle/40">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="bg-surface-container-low text-on-surface-variant uppercase tracking-wider text-[11px]">
                  <th class="py-3 px-4">Nama &amp; ID Pengguna</th>
                  <th class="py-3 px-3">Username &amp; Email</th>
                  <th class="py-3 px-3">Role &amp; Divisi</th>
                  <th class="py-3 px-3">Hak Akses Halaman</th>
                  <th class="py-3 px-3 text-center">Status</th>
                  <th class="py-3 px-4 text-right">Aksi Super Admin</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/40 text-on-surface">
                ${filteredUsers.map(function (u) {
                  var rMeta = ROLE_LABELS[u.role] || ROLE_LABELS['field-sales'];
                  var perms = window.ArbaStore.getAllowedPathsForUser(u);
                  var isActive = u.active !== false;
                  return `
                    <tr class="hover:bg-surface-container-low/40 transition-colors ${!isActive ? 'opacity-50' : ''}">
                      <td class="py-3 px-4">
                        <div class="flex items-center gap-2.5">
                          <div style="width:34px; height:34px; border-radius:9px; background:${window.ArbaUtils.safeHexColor(u.badgeColor, '#005c55')}; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:11px; flex-shrink:0;">
                            ${window.ArbaUtils.escapeHtml(u.avatarInitials || 'US')}
                          </div>
                          <div>
                            <div class="font-bold text-on-surface">${window.ArbaUtils.escapeHtml(u.name)}</div>
                            <div class="text-[11px] font-mono text-primary">${window.ArbaUtils.escapeHtml(u.id)} · ${window.ArbaUtils.escapeHtml(u.phone || '-')}</div>
                          </div>
                        </div>
                      </td>
                      <td class="py-3 px-3">
                        <div class="font-mono font-bold text-on-surface">@${window.ArbaUtils.escapeHtml(u.username)}</div>
                        <div class="text-[11px] text-on-surface-variant">${window.ArbaUtils.escapeHtml(u.email)}</div>
                      </td>
                      <td class="py-3 px-3">
                        <span style="display:inline-block; padding:3px 10px; border-radius:8px; font-size:10px; font-weight:800; line-height:1.35; background:${rMeta.bg}; color:${rMeta.text};">
                          ${rMeta.label}
                        </span>
                        <div class="text-[11px] text-on-surface-variant mt-1">${window.ArbaUtils.escapeHtml(u.title)} · ${window.ArbaUtils.escapeHtml(u.division)}</div>
                      </td>
                      <td class="py-3 px-3" style="min-width: 220px;">
                        <div class="flex flex-wrap gap-1">
                          ${perms.map(function (pKey) {
                            var mObj = ALL_MODULES.find(function (m) { return m.path === pKey; });
                            var shortName = mObj ? mObj.name.replace(' Preview', '').replace(' (Super Admin)', '') : pKey;
                            return `<span class="px-2 py-0.5 rounded bg-surface-container text-[10px] font-semibold text-on-surface whitespace-nowrap">${shortName}</span>`;
                          }).join('')}
                        </div>
                      </td>
                      <td class="py-3 px-3 text-center">
                        <button
                          type="button"
                          class="btn-admin-toggle-active px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border-0 ${
                            isActive ? 'bg-status-success-bg text-status-success-text' : 'bg-rose-100 text-rose-700'
                          }"
                          data-user-id="${u.id}"
                          aria-label="${isActive ? 'Nonaktifkan akun ' : 'Aktifkan akun '}${window.ArbaUtils.escapeHtml(u.name)}"
                          title="Klik untuk mengaktifkan / menonaktifkan akun"
                        >
                          ${isActive ? 'AKTIF' : 'NONAKTIF'}
                        </button>
                        ${u.totpEnabled ? `
                          <div class="mt-1">
                            <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold bg-emerald-100 text-emerald-800">
                              <span class="material-symbols-outlined text-[11px]">verified_user</span>
                              2FA
                            </span>
                          </div>
                        ` : ''}
                      </td>
                      <td class="py-3 px-4 text-right">
                        <div class="flex items-center justify-end gap-1.5 flex-wrap">
                          ${u.totpEnabled ? `
                            <button
                              type="button"
                              class="btn-admin-reset-2fa px-2 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer border border-amber-200"
                              data-user-id="${u.id}"
                              data-user-name="${window.ArbaUtils.escapeHtml(u.name)}"
                              title="Reset 2FA Authenticator (jika HP staf hilang)"
                            >
                              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">phonelink_erase</span>
                              <span>Reset 2FA</span>
                            </button>
                          ` : ''}
                          <button
                            type="button"
                            class="btn-admin-edit-user px-2.5 py-1.5 rounded-lg bg-primary text-white hover:bg-primary-container font-bold text-[11px] flex items-center gap-1 cursor-pointer border-0"
                            data-user-id="${u.id}"
                            aria-label="Edit detail profil, hak akses, dan password ${window.ArbaUtils.escapeHtml(u.name)}"
                            title="Edit Detail Profil, Hak Akses &amp; Ganti Password User Ini"
                          >
                            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">edit_square</span>
                            <span>Edit / Password</span>
                          </button>
                          <button
                            type="button"
                            class="btn-admin-impersonate px-2 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface font-semibold text-[11px] flex items-center gap-1 cursor-pointer border border-border-subtle"
                            data-user-id="${u.id}"
                            aria-label="Masuk sebagai ${window.ArbaUtils.escapeHtml(u.name)}"
                            title="Masuk / Uji Tampilan sebagai User Ini"
                          >
                            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">login</span>
                            <span>Masuk</span>
                          </button>
                          ${u.id !== 'USR-SUPER-01' ? `
                            <button
                              type="button"
                              class="btn-admin-delete-user p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer border border-rose-200"
                              data-user-id="${u.id}"
                              aria-label="Hapus akun ${window.ArbaUtils.escapeHtml(u.name)}"
                              title="Hapus Akun User"
                            >
                              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">delete</span>
                            </button>
                          ` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;

    // Bind events for Super Admin User Management
    var btnShowPw = container.querySelector('#btn-admin-toggle-pw-col');
    if (btnShowPw) {
      btnShowPw.onclick = function () {
        adminState.showPasswords = !adminState.showPasswords;
        renderUserManagement(container);
      };
    }

    var btnAddUser = container.querySelector('#btn-admin-add-user');
    if (btnAddUser) {
      btnAddUser.onclick = function () {
        openAdminUserModal(null, container);
      };
    }

    var searchInput = container.querySelector('#admin-user-search');
    if (searchInput) {
      searchInput.oninput = function (e) {
        adminState.searchQuery = e.target.value;
        renderUserManagement(container);
        var el = container.querySelector('#admin-user-search');
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      };
    }

    var roleSelect = container.querySelector('#admin-role-filter');
    if (roleSelect) {
      roleSelect.onchange = function (e) {
        adminState.roleFilter = e.target.value;
        renderUserManagement(container);
      };
    }

    container.querySelectorAll('.btn-admin-toggle-active').forEach(function (btn) {
      btn.onclick = function () {
        var uid = btn.getAttribute('data-user-id');
        if (uid === 'USR-SUPER-01') {
          window.ArbaApp.showToast('Akun Super Admin utama harus selalu aktif!', 'warning');
          return;
        }
        var target = users.find(function (u) { return u.id === uid; });
        if (target) {
          window.ArbaStore.updateUserProfile(uid, { active: target.active === false });
        }
      };
    });

    container.querySelectorAll('.btn-admin-edit-user').forEach(function (btn) {
      btn.onclick = function () {
        var uid = btn.getAttribute('data-user-id');
        var target = users.find(function (u) { return u.id === uid; });
        if (target) {
          openAdminUserModal(target, container);
        }
      };
    });

    container.querySelectorAll('.btn-admin-impersonate').forEach(function (btn) {
      btn.onclick = function () {
        var uid = btn.getAttribute('data-user-id');
        var target = users.find(function (u) { return u.id === uid; });
        if (target) {
          window.ArbaStore.loginUser(target);
        }
      };
    });

    container.querySelectorAll('.btn-admin-delete-user').forEach(function (btn) {
      btn.onclick = function () {
        var uid = btn.getAttribute('data-user-id');
        window.ArbaStore.deleteUser(uid);
      };
    });

    container.querySelectorAll('.btn-admin-reset-2fa').forEach(function (btn) {
      btn.onclick = async function () {
        var uid = btn.getAttribute('data-user-id');
        var uname = btn.getAttribute('data-user-name') || uid;
        if (typeof window.confirm === 'function' && !window.confirm('Reset 2FA Authenticator untuk ' + uname + '? Pengguna harus setup ulang 2FA setelah login berikutnya.')) {
          return;
        }
        try {
          var headers = window.ArbaOfflineSync && window.ArbaOfflineSync.getAuthHeaders
            ? window.ArbaOfflineSync.getAuthHeaders({ 'Content-Type': 'application/json' })
            : { 'Content-Type': 'application/json' };
          var res = await fetch('/api/auth/2fa/reset', {
            method: 'POST',
            headers: headers,
            credentials: 'same-origin',
            body: JSON.stringify({ userId: uid })
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            window.ArbaApp.showToast(data.message || 'Gagal mereset 2FA.', 'error');
            return;
          }
          if (data.user && currentUser && currentUser.id === data.user.id) {
            window.ArbaStore.loginUser(data.user, { preservePath: true, silent: true });
          } else if (data.user) {
            var st = window.ArbaStore.getState();
            var idx = (st.users || []).findIndex(function (x) { return x.id === data.user.id; });
            if (idx !== -1) st.users[idx] = Object.assign({}, st.users[idx], data.user);
          }
          window.ArbaApp.showToast('2FA milik ' + uname + ' berhasil direset.', 'phonelink_erase');
          renderUserManagement(container);
        } catch (err) {
          window.ArbaApp.showToast('Gagal menghubungi server untuk reset 2FA.', 'error');
        }
      };
    });
  }

  // Modal Super Admin: Edit Detail User / Ganti Password / Atur Hak Akses Halaman / Tambah User Baru
  function openAdminUserModal(editUser, parentContainer) {
    var isEdit = Boolean(editUser);
    var u = editUser || {
      name: '',
      username: '',
      email: '',
      phone: '0812',
      password: '123',
      pin: '123456',
      role: 'field-sales',
      title: 'Field Sales Representative',
      division: 'Divisi Madu & Herbal',
      badgeColor: '#005c55',
      defaultPath: 'field-sales-pwa-preview',
      permissions: ['field-sales-pwa-preview', 'b2b-crm-directory', 'user-profile-settings']
    };

    var currentPerms = isEdit ? window.ArbaStore.getAllowedPathsForUser(u) : u.permissions;

    var modalHtml = `
      <div class="modal-dialog max-w-2xl">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-primary text-[22px]">${isEdit ? 'manage_accounts' : 'person_add'}</span>
            <h3 class="font-bold text-sm text-on-surface">
              ${isEdit ? 'Edit Detail User, Hak Akses & Reset Password (' + window.ArbaUtils.escapeHtml(u.name) + ')' : 'Tambah Akun Pengguna Baru (RBAC)'}
            </h3>
          </div>
          <button class="icon-btn" onclick="window.ArbaApp.closeModal()">
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form id="form-admin-user-modal">
          <div class="modal-body text-xs space-y-3 max-h-[72vh] overflow-y-auto">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block font-bold text-on-surface mb-1">Nama Lengkap Pengguna</label>
                <input type="text" id="adm-u-name" required value="${window.ArbaUtils.escapeHtml(u.name)}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-semibold" />
              </div>
              <div>
                <label class="block font-bold text-on-surface mb-1">Username Login</label>
                <input type="text" id="adm-u-username" required value="${window.ArbaUtils.escapeHtml(u.username)}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono font-bold" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block font-bold text-on-surface mb-1">Email Resmi</label>
                <input type="email" id="adm-u-email" required value="${window.ArbaUtils.escapeHtml(u.email)}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface" />
              </div>
              <div>
                <label class="block font-bold text-on-surface mb-1">No. Telepon / WhatsApp</label>
                <input type="text" id="adm-u-phone" value="${window.ArbaUtils.escapeHtml(u.phone || '')}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-mono" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="block font-bold text-on-surface mb-1">Role Pengguna</label>
                <select id="adm-u-role" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface font-bold cursor-pointer">
                  <option value="super-admin" ${u.role === 'super-admin' ? 'selected' : ''}>Super Admin (All Access)</option>
                  <option value="executive" ${u.role === 'executive' ? 'selected' : ''}>Direktur &amp; Manajemen</option>
                  <option value="inventory" ${u.role === 'inventory' ? 'selected' : ''}>Admin Gudang &amp; Stok</option>
                  <option value="sales-ops" ${u.role === 'sales-ops' ? 'selected' : ''}>Admin Penjualan</option>
                  <option value="field-sales" ${u.role === 'field-sales' ? 'selected' : ''}>Sales Lapangan (PWA)</option>
                </select>
              </div>
              <div>
                <label class="block font-bold text-on-surface mb-1">Jabatan</label>
                <input type="text" id="adm-u-title" required value="${window.ArbaUtils.escapeHtml(u.title)}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface" />
              </div>
              <div>
                <label class="block font-bold text-on-surface mb-1">Divisi / Area</label>
                <input type="text" id="adm-u-division" required value="${window.ArbaUtils.escapeHtml(u.division)}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-low text-on-surface" />
              </div>
            </div>

            <!-- Target Sales Lapangan (khusus role field-sales) -->
            ${(function () {
              var stNow = window.ArbaStore.getState();
              var existingRep = (stNow.salesTeam || []).find(function (s) {
                return s.id === u.salesRepId || s.id === u.id || s.name === u.name;
              });
              var curVisit = (existingRep && existingRep.dailyVisitTarget) || 15;
              var curRev = (existingRep && existingRep.monthlyRevenueTarget) || 50000000;
              return `
                <div id="adm-sales-target-section" class="p-3 rounded-xl bg-surface-container-low border border-border-subtle space-y-2 ${u.role === 'field-sales' ? '' : 'hidden'}">
                  <div class="font-bold text-on-surface flex items-center gap-1.5">
                    <span class="material-symbols-outlined text-[16px] text-primary">track_changes</span>
                    <span>Target Kinerja Sales Lapangan</span>
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label for="adm-u-visit-target" class="block font-semibold text-on-surface mb-1">Target Kunjungan / Hari</label>
                      <input type="number" id="adm-u-visit-target" min="1" max="200" value="${curVisit}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-lowest text-on-surface font-mono font-bold" />
                    </div>
                    <div>
                      <label for="adm-u-revenue-target" class="block font-semibold text-on-surface mb-1">Target Omset Bulanan (IDR)</label>
                      <input type="number" id="adm-u-revenue-target" min="0" step="500000" value="${curRev}" class="w-full p-2 rounded-lg border border-border-subtle bg-surface-container-lowest text-on-surface font-mono font-bold" />
                    </div>
                  </div>
                </div>
              `;
            })()}

            <!-- Bagian Password & PIN -->
            <div class="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
              <div class="font-bold text-amber-900 flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">key</span>
                <span>Kredensial Login (Disimpan sebagai Hash SHA-256 Salted)</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">${isEdit ? 'Password Baru (Kosongkan jika tidak diubah)' : 'Password Login Awal'}</label>
                  <input type="password" id="adm-u-password" ${isEdit ? '' : 'required'} value="${isEdit ? '' : '123'}" placeholder="${isEdit ? '•••••• (Tetap gunakan hash saat ini)' : 'Masukkan password awal'}" class="w-full p-2 rounded-lg border border-amber-300 bg-white text-slate-900 font-mono font-bold" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">${isEdit ? 'PIN Offline Baru (Kosongkan jika tidak diubah)' : 'PIN Offline (6 Digit)'}</label>
                  <input type="password" id="adm-u-pin" ${isEdit ? '' : 'required'} value="${isEdit ? '' : '123456'}" placeholder="${isEdit ? '•••••• (Tetap gunakan hash saat ini)' : '123456'}" class="w-full p-2 rounded-lg border border-amber-300 bg-white text-slate-900 font-mono font-bold" />
                </div>
              </div>
            </div>

            <!-- Bagian Hak Akses Halaman (RBAC Checkboxes) -->
            <div class="p-3 rounded-xl bg-surface-container-low border border-border-subtle space-y-2">
              <div class="font-bold text-on-surface flex items-center justify-between">
                <span>Halaman yang Diizinkan untuk Diakses User Ini:</span>
                <span class="text-[10px] text-primary font-semibold">Centang sesuai kewenangan role</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${ALL_MODULES.map(function (mod) {
                  var checked = currentPerms.indexOf(mod.path) !== -1;
                  return `
                    <label class="flex items-center gap-2 p-2 rounded-lg bg-surface-container-lowest border border-border-subtle/50 cursor-pointer">
                      <input
                        type="checkbox"
                        class="adm-perm-checkbox w-4 h-4 accent-primary"
                        value="${mod.path}"
                        ${checked ? 'checked' : ''}
                      />
                      <div>
                        <div class="font-bold text-on-surface text-[11px]">${mod.name}</div>
                        <div class="text-[10px] text-on-surface-variant">${mod.desc}</div>
                      </div>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-outline" onclick="window.ArbaApp.closeModal()">Batal</button>
            <button type="submit" class="btn btn-primary">
              ${isEdit ? 'Simpan Perubahan User & Password' : 'Buat Akun User Baru'}
            </button>
          </div>
        </form>
      </div>
    `;

    window.ArbaApp.openModal(modalHtml);

    // Otomatis sesuaikan default checkbox permissions saat Role diubah di modal
    var roleSel = document.getElementById('adm-u-role');
    if (roleSel) {
      roleSel.onchange = function (e) {
        var r = e.target.value;
        var map = {
          'super-admin': ['executive-dashboard', 'inventory-stock-ledger', 'b2b-crm-directory', 'order-approval-queue', 'field-sales-pwa-preview', 'user-management', 'user-profile-settings'],
          'executive': ['executive-dashboard', 'inventory-stock-ledger', 'b2b-crm-directory', 'order-approval-queue', 'user-profile-settings'],
          'inventory': ['inventory-stock-ledger', 'order-approval-queue', 'user-profile-settings'],
          'sales-ops': ['order-approval-queue', 'b2b-crm-directory', 'user-profile-settings'],
          'field-sales': ['field-sales-pwa-preview', 'b2b-crm-directory', 'user-profile-settings']
        };
        var preset = map[r] || ['user-profile-settings'];
        document.querySelectorAll('.adm-perm-checkbox').forEach(function (cb) {
          cb.checked = preset.indexOf(cb.value) !== -1;
        });
        var targetSec = document.getElementById('adm-sales-target-section');
        if (targetSec) {
          targetSec.classList.toggle('hidden', r !== 'field-sales');
        }
      };
    }

    var form = document.getElementById('form-admin-user-modal');
    if (form) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var selectedPerms = [];
        document.querySelectorAll('.adm-perm-checkbox').forEach(function (cb) {
          if (cb.checked) selectedPerms.push(cb.value);
        });
        if (selectedPerms.indexOf('user-profile-settings') === -1) {
          selectedPerms.push('user-profile-settings');
        }

        var payload = {
          name: document.getElementById('adm-u-name').value,
          username: document.getElementById('adm-u-username').value,
          email: document.getElementById('adm-u-email').value,
          phone: document.getElementById('adm-u-phone').value,
          role: document.getElementById('adm-u-role').value,
          title: document.getElementById('adm-u-title').value,
          division: document.getElementById('adm-u-division').value,
          password: document.getElementById('adm-u-password').value,
          pin: document.getElementById('adm-u-pin').value,
          permissions: selectedPerms,
          defaultPath: selectedPerms[0] || 'user-profile-settings',
          dailyVisitTarget: Number((document.getElementById('adm-u-visit-target') || {}).value) || 15,
          monthlyRevenueTarget: Number((document.getElementById('adm-u-revenue-target') || {}).value) || 50000000
        };

        if (isEdit) {
          window.ArbaStore.updateUserProfile(editUser.id, payload);
          if (payload.role === 'field-sales' && typeof window.ArbaStore.updateSalesTarget === 'function') {
            window.ArbaStore.updateSalesTarget(editUser.salesRepId || editUser.id, {
              dailyVisitTarget: payload.dailyVisitTarget,
              monthlyRevenueTarget: payload.monthlyRevenueTarget
            });
          }
        } else {
          window.ArbaStore.createNewUser(payload);
        }
        window.ArbaApp.closeModal();
        if (parentContainer) renderUserManagement(parentContainer);
      };
    }
  }

  window.ArbaViews.renderUserProfileSettings = renderUserProfileSettings;
  window.ArbaViews.renderUserManagement = renderUserManagement;
  window.ArbaViews.renderMobileAccountTab = renderMobileAccountTab;
})();

