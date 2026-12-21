/**
 * ArbaConnect ERP - Offline-First Storage (IndexedDB) & Central Server Sync Engine
 * CV Arba'in Solo Raya
 *
 * Fitur Utama:
 * 1. IndexedDB Persistence (`ArbaConnectOfflineDB`):
 *    - Menyimpan antrean transaksi offline (`mutation_queue`) tanpa batas 5MB localStorage.
 *    - Menyimpan snapshot database pusat terakhir (`state_snapshot`).
 * 2. Sinkronisasi Batch Idempoten (`POST /api/sync`):
 *    - Mengirim seluruh antrean offline ke server pusat saat sinyal kembali online.
 *    - Menggunakan `mutationId` / `clientUuid` agar tidak terjadi pemotongan stok ganda.
 * 3. Real-Time Multi-Device Push (`GET /api/events` via Server-Sent Events):
 *    - Saat Sales di HP mengirim order, layar Direktur & Admin Gudang di kantor pusat
 *      langsung ter-update secara live detik itu juga tanpa refresh.
 * 4. Deteksi Sinyal Otomatis (`online` / `offline` browser events) + Mode Simulasi.
 */

window.ArbaOfflineSync = (function () {
  'use strict';

  const DB_NAME = 'ArbaConnectOfflineDB';
  const DB_VERSION = 1;
  const QUEUE_STORE = 'mutation_queue';
  const SNAPSHOT_STORE = 'state_snapshot';
  const CLIENT_ID_KEY = 'arbaconnect_client_device_id';
  const AUTH_TOKEN_KEY = 'arbaconnect_auth_session_token';

  let dbPromise = null;
  let sseConnection = null;
  let pollTimer = null;
  let isSyncing = false;
  let serverAvailable = false;
  let serverStorageMode = 'unknown';
  let lastKnownServerVersion = 0;
  let lastSyncTimestamp = null;
  let deferredInstallPrompt = null;
  let authTokenMemory = null;

  function emitSyncProgress(detail) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
      window.dispatchEvent(new CustomEvent('arba:sync-progress', {
        detail: Object.assign({
          timestamp: Date.now(),
          storageMode: serverStorageMode
        }, detail || {})
      }));
    } catch (e) {}
  }

  function setAuthToken(token) {
    authTokenMemory = token || null;
    try {
      if (token) {
        sessionStorage.setItem(AUTH_TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(AUTH_TOKEN_KEY);
      }
    } catch (e) {}
  }

  function getAuthToken() {
    if (authTokenMemory) return authTokenMemory;
    try {
      authTokenMemory = sessionStorage.getItem(AUTH_TOKEN_KEY) || null;
      return authTokenMemory;
    } catch (e) {
      return null;
    }
  }

  function getAuthHeaders(extra) {
    const headers = Object.assign({}, extra || {});
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }
    return headers;
  }

  function sanitizeStateForStorage(stateData) {
    if (!stateData || typeof stateData !== 'object') return stateData;
    const copy = Object.assign({}, stateData);
    if (Array.isArray(copy.users)) {
      copy.users = copy.users.map((u) => {
        if (!u || typeof u !== 'object') return u;
        const uc = Object.assign({}, u);
        if (uc.password && window.ArbaData && typeof window.ArbaData.hashCredential === 'function') {
          uc.passwordHash = window.ArbaData.hashCredential(uc.password);
        }
        if (uc.pin && window.ArbaData && typeof window.ArbaData.hashCredential === 'function') {
          uc.pinHash = window.ArbaData.hashCredential(uc.pin);
        }
        delete uc.password;
        delete uc.pin;
        return uc;
      });
    }
    if (copy.currentUser && typeof copy.currentUser === 'object') {
      const cu = Object.assign({}, copy.currentUser);
      delete cu.password;
      delete cu.pin;
      copy.currentUser = cu;
    }
    return copy;
  }

  function getClientId() {
    try {
      let cid = localStorage.getItem(CLIENT_ID_KEY);
      if (!cid) {
        cid = 'DEV-' + Math.random().toString(36).substring(2, 8).toUpperCase() + '-' + Date.now().toString(36).toUpperCase();
        localStorage.setItem(CLIENT_ID_KEY, cid);
      }
      return cid;
    } catch (e) {
      return 'DEV-LOCAL';
    }
  }

  const clientId = getClientId();

  // ---------------------------------------------------------------------------
  // 1. IndexedDB Wrapper
  // ---------------------------------------------------------------------------
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          const qStore = db.createObjectStore(QUEUE_STORE, { keyPath: 'mutationId' });
          qStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => {
        console.warn('IndexedDB gagal dibuka, fallback ke localStorage:', e.target.error);
        resolve(null);
      };
    });
    return dbPromise;
  }

  async function saveMutationToIDB(mutation) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        tx.objectStore(QUEUE_STORE).put(mutation);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function getAllQueuedMutationsFromIDB() {
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE, 'readonly');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const items = (req.result || []).sort((a, b) => a.createdAt - b.createdAt);
          resolve(items);
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  async function removeMutationsFromIDB(mutationIds) {
    const db = await openDB();
    if (!db || !mutationIds || !mutationIds.length) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE);
        mutationIds.forEach((id) => store.delete(id));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function clearIDBQueue() {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        tx.objectStore(QUEUE_STORE).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function saveSnapshotToIDB(stateData) {
    const db = await openDB();
    if (!db) return;
    const cleanState = sanitizeStateForStorage(stateData);
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).put({
          id: 'central_snapshot',
          state: cleanState,
          updatedAt: Date.now()
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function loadSnapshotFromIDB() {
    const db = await openDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE).get('central_snapshot');
        req.onsuccess = () => resolve(req.result ? req.result.state : null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Komunikasi ke Server Pusat (/api/state, /api/sync, /api/events)
  // ---------------------------------------------------------------------------
  function isHttpOrigin() {
    return typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
  }

  async function fetchCentralState() {
    if (!isHttpOrigin()) return null;
    try {
      const res = await fetch('/api/state', {
        method: 'GET',
        headers: getAuthHeaders({ 'Accept': 'application/json' }),
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) return null;
      const data = await res.json();
      serverAvailable = true;
      lastSyncTimestamp = Date.now();
      if (data && data.storageMode) serverStorageMode = data.storageMode;
      const remoteVer = Number((data && data.stateVersion) || (data && data.state && data.state.stateVersion) || 1);
      const localState = window.ArbaStore ? window.ArbaStore.getState() : null;
      const localVer = Number((localState && localState.stateVersion) || 1);

      // Anti-overwrite di Vercel Ephemeral: jika serverless container baru saja cold-start (versi 1)
      // sedangkan browser sudah memiliki data mutasi lokal lebih baru (localVer > 1), JANGAN timpa data lokal!
      if (serverStorageMode === 'serverless-ephemeral' && remoteVer <= 1 && localVer > 1) {
        return null;
      }

      if (data && data.state) {
        lastKnownServerVersion = remoteVer;
        await saveSnapshotToIDB(data.state);
        return data.state;
      }
    } catch (e) {
      serverAvailable = false;
    }
    return null;
  }

  let syncChain = Promise.resolve();

  /**
   * Mencatat aksi mutasi (Order, Kunjungan, Stok, Otorisasi, Realokasi, dll.).
   * - Jika sedang Offline: Disimpan ke IndexedDB `mutation_queue` + `offlineQueue` lokal.
   * - Jika sedang Online: Dikirim secara berurutan (sequential queue) ke Server Pusat (`POST /api/sync`)
   *   tanpa menimpa ulang state lokal yang baru saja dimutasi oleh pengguna.
   */
  async function recordOrSyncMutation(type, payload, summaryLabel) {
    const mutationId = (payload && (payload.clientUuid || payload.id)) ||
      `MUT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    const mutation = {
      mutationId,
      type,
      payload,
      summary: summaryLabel || type,
      createdAt: Date.now(),
      clientId
    };

    const storeState = window.ArbaStore ? window.ArbaStore.getState() : { isOnline: true };

    // Bila sedang mode Offline atau dibuka dari file:// tanpa server
    if (!storeState.isOnline || !isHttpOrigin()) {
      await saveMutationToIDB(mutation);
      if (window.ArbaStore && typeof window.ArbaStore.addOfflineQueueEntry === 'function') {
        window.ArbaStore.addOfflineQueueEntry(mutation);
      }
      const qCount = (window.ArbaStore && window.ArbaStore.getState().offlineQueue || []).length;
      emitSyncProgress({
        phase: 'offline',
        current: 0,
        total: qCount,
        message: `Mode Offline aktif — ${qCount} transaksi tersimpan aman di IndexedDB lokal.`
      });
      registerBackgroundSync();
      return { queuedOffline: true, mutationId };
    }

    // Antrekan request ke server secara berurutan agar tidak saling balapan (race condition)
    const runSync = async () => {
      try {
        emitSyncProgress({
          phase: 'syncing',
          current: 0,
          total: 1,
          message: `Menyinkronkan ke server pusat: ${mutation.summary || mutation.type}...`
        });
        const currentSnapshot = window.ArbaStore ? sanitizeStateForStorage(window.ArbaStore.getState()) : null;
        if (currentSnapshot) {
          await saveSnapshotToIDB(currentSnapshot);
        }
        const res = await fetch('/api/sync', {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'same-origin',
          body: JSON.stringify({
            clientId,
            mutations: [mutation]
          })
        });

        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (data && data.refreshedToken) {
          setAuthToken(data.refreshedToken);
        }
        if (data && data.storageMode) serverStorageMode = data.storageMode;
        if (data && data.stateVersion) lastKnownServerVersion = Number(data.stateVersion);
        if (data && data.state) {
          await saveSnapshotToIDB(data.state);
          if (window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function' && Array.isArray(data.state.auditLogs)) {
            const stNow = window.ArbaStore.getState();
            stNow.stateVersion = data.stateVersion || Date.now();
            stNow.auditLogs = data.state.auditLogs;
          }
        }
        serverAvailable = true;
        lastSyncTimestamp = Date.now();
        emitSyncProgress({
          phase: 'success',
          current: 1,
          total: 1,
          message: `Sinkronisasi sukses: ${mutation.summary || mutation.type}`
        });
        return { queuedOffline: false, synced: true, mutationId, serverResponse: data };
      } catch (err) {
        serverAvailable = false;
        await saveMutationToIDB(mutation);
        if (window.ArbaStore && typeof window.ArbaStore.addOfflineQueueEntry === 'function') {
          window.ArbaStore.addOfflineQueueEntry(mutation);
        }
        emitSyncProgress({
          phase: 'error',
          current: 0,
          total: 1,
          message: `Gagal terhubung ke server (${err.message}) — transaksi diamankan di antrean lokal IndexedDB.`
        });
        registerBackgroundSync();
        return { queuedOffline: true, mutationId, error: err.message };
      }
    };

    syncChain = syncChain.then(runSync, runSync);
    return syncChain;
  }

  /**
   * Mengirim seluruh antrean transaksi lokal (IndexedDB + state.offlineQueue)
   * ke Server Pusat secara batch & idempoten.
   */
  async function flushOfflineQueue(options) {
    options = options || {};
    if (isSyncing) {
      if (options.manual && window.ArbaStore && typeof window.ArbaStore.showToast === 'function') {
        window.ArbaStore.showToast('Sinkronisasi sedang berjalan, mohon tunggu sebentar...', 'sync');
      }
      return { syncedCount: 0, busy: true };
    }
    isSyncing = true;

    try {
      const idbQueue = await getAllQueuedMutationsFromIDB();
      const storeState = window.ArbaStore ? window.ArbaStore.getState() : { offlineQueue: [] };
      const memQueue = storeState.offlineQueue || [];

      // Gabungkan antrean IndexedDB dan memory berdasarkan mutationId/id unik
      const mergedMap = new Map();
      idbQueue.forEach((m) => mergedMap.set(m.mutationId, m));
      memQueue.forEach((m) => {
        const key = m.mutationId || m.id;
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, {
            mutationId: key,
            type: m.type || 'SUBMIT_ORDER',
            payload: m.payload || { orderId: m.id },
            summary: m.summary || `Pesanan #${m.id}`,
            createdAt: m.createdAt || Date.now(),
            clientId
          });
        }
      });

      const rawMutations = Array.from(mergedMap.values()).sort((a, b) => a.createdAt - b.createdAt);
      const isFieldSalesCaller = storeState && (storeState.currentRole === 'field-sales' || (storeState.currentUser && storeState.currentUser.role === 'field-sales'));
      // Migrasikan antrean lama ADD_OUTLET milik field-sales menjadi REQUEST_OUTLET agar lolos RBAC Maker-Checker
      const allMutations = rawMutations.map((m) => {
        if (isFieldSalesCaller && m && m.type === 'ADD_OUTLET' && m.payload && m.payload.outlet) {
          const legacyOutlet = m.payload.outlet;
          return Object.assign({}, m, {
            type: 'REQUEST_OUTLET',
            summary: 'Pengajuan Outlet ' + (legacyOutlet.name || 'Baru'),
            payload: {
              request: {
                id: 'REQ-OUT-' + (m.createdAt || Date.now()),
                status: 'PENDING',
                requestedBy: legacyOutlet.salesRep || (storeState.currentUser && storeState.currentUser.name) || 'Sales Lapangan',
                requestedAt: new Date(m.createdAt || Date.now()).toISOString(),
                outlet: legacyOutlet
              }
            }
          });
        }
        return m;
      });

      emitSyncProgress({
        phase: 'syncing',
        current: 0,
        total: Math.max(1, allMutations.length),
        message: allMutations.length > 0
          ? `Menyinkronkan ${allMutations.length} transaksi lokal ke Server Pusat...`
          : 'Memeriksa pembaruan data dari Server Pusat...'
      });

      if (!isHttpOrigin()) {
        // Jika dijalankan via file:// tanpa backend HTTP, bersihkan antrean di memori lokal
        await clearIDBQueue();
        isSyncing = false;
        emitSyncProgress({
          phase: 'success',
          current: Math.max(1, allMutations.length),
          total: Math.max(1, allMutations.length),
          message: `Sinkronisasi lokal selesai (${allMutations.length} transaksi).`
        });
        return { syncedCount: allMutations.length, localOnly: true };
      }

      // Meskipun antrean kosong, saat baru kembali online kita tetap tarik state terbaru dari pusat
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'same-origin',
        body: JSON.stringify({
          clientId,
          mutations: allMutations,
          fullSnapshotFallback: allMutations.length === 0 ? null : undefined
        })
      });

      if (!res.ok) {
        let serverErrMsg = 'Server merespons ' + res.status;
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) serverErrMsg = errJson.message;
        } catch (e) {}
        if (res.status === 401) {
          serverErrMsg = 'Sesi login kedaluwarsa (401) — silakan Logout & Login ulang untuk mengirim antrean.';
        }
        throw new Error(serverErrMsg);
      }
      const data = await res.json();
      serverAvailable = true;
      lastSyncTimestamp = Date.now();
      if (data && data.storageMode) serverStorageMode = data.storageMode;
      const remoteVer = Number((data && data.stateVersion) || (data && data.state && data.state.stateVersion) || 1);
      const localVer = Number((storeState && storeState.stateVersion) || 1);

      await removeMutationsFromIDB(allMutations.map((m) => m.mutationId));
      await clearIDBQueue();

      const shouldApplyServerState = !(
        serverStorageMode === 'serverless-ephemeral' &&
        allMutations.length === 0 &&
        remoteVer <= 1 &&
        localVer > 1
      );

      if (shouldApplyServerState && data && data.state && window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
        lastKnownServerVersion = remoteVer;
        await saveSnapshotToIDB(data.state);
        window.ArbaStore.applyServerState(data.state, {
          clearQueue: true,
          toastMessage: allMutations.length > 0
            ? `Sinkronisasi sukses! ${allMutations.length} transaksi lokal telah terintegrasi ke Database Pusat.`
            : (options.showToastIfEmpty ? 'Sinkronisasi sukses: Data telah mutakhir dengan Server Pusat.' : null)
        });
      } else if (window.ArbaStore && allMutations.length > 0) {
        // Pastikan antrean lokal dibersihkan meski server state tidak menimpa lokal
        const stNow = window.ArbaStore.getState();
        stNow.offlineQueue = [];
        window.ArbaStore.showToast(`Sinkronisasi sukses! ${allMutations.length} transaksi lokal telah dikirim ke pusat.`, 'cloud_done');
        window.ArbaStore.notify();
      }

      emitSyncProgress({
        phase: 'success',
        current: Math.max(1, allMutations.length),
        total: Math.max(1, allMutations.length),
        message: allMutations.length > 0
          ? `Sinkronisasi sukses! ${allMutations.length} transaksi terintegrasi ke pusat.`
          : 'Sinkronisasi sukses — seluruh data mutakhir.'
      });

      isSyncing = false;
      return { syncedCount: allMutations.length, serverResponse: data };
    } catch (err) {
      serverAvailable = false;
      isSyncing = false;
      emitSyncProgress({
        phase: 'error',
        current: 0,
        total: 1,
        message: `Gagal kirim: ${err.message}`
      });
      if (options.manual && window.ArbaStore && typeof window.ArbaStore.showToast === 'function') {
        window.ArbaStore.showToast(`Gagal mengirim ke pusat: ${err.message}`, 'sync_problem');
      }
      return { syncedCount: 0, error: err.message };
    }
  }

  function startPollingFallback() {
    if (pollTimer) clearInterval(pollTimer);
    if (!isHttpOrigin()) return;
    pollTimer = setInterval(async () => {
      const st = window.ArbaStore ? window.ArbaStore.getState() : null;
      if (!st || !st.isOnline || !st.currentUser || isSyncing) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      // Hanya poll jika ada antrean tertunda atau jika SSE tidak aktif (mis. di Vercel serverless)
      if (st.offlineQueue && st.offlineQueue.length > 0) {
        await flushOfflineQueue();
        return;
      }
      const centralState = await fetchCentralState();
      if (centralState && Number(centralState.stateVersion || 0) > Number(st.stateVersion || 0)) {
        if (window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
          window.ArbaStore.applyServerState(centralState, {
            toastMessage: 'Sinkronisasi otomatis: Pembaruan data dari perangkat lain diterima.'
          });
        }
      }
    }, 10000);
  }

  // ---------------------------------------------------------------------------
  // 3. Real-Time Server-Sent Events (SSE) untuk Multi-Device Live Sync
  // ---------------------------------------------------------------------------
  function connectRealtimeSSE() {
    if (!isHttpOrigin() || typeof EventSource === 'undefined') return;
    const st = window.ArbaStore ? window.ArbaStore.getState() : null;
    if (!st || !st.currentUser) return;
    if (sseConnection) {
      try { sseConnection.close(); } catch (e) {}
    }

    try {
      const tokenParam = getAuthToken() ? '&token=' + encodeURIComponent(getAuthToken()) : '';
      sseConnection = new EventSource('/api/events?clientId=' + encodeURIComponent(clientId) + tokenParam);

      sseConnection.addEventListener('connected', () => {
        serverAvailable = true;
      });

      sseConnection.addEventListener('state_updated', async (event) => {
        try {
          const packet = JSON.parse(event.data);
          // Abaikan jika event berasal dari perangkat kita sendiri atau jika kita sedang mode simulasi Offline
          const st = window.ArbaStore ? window.ArbaStore.getState() : null;
          if (!st || !st.isOnline) return;
          if (packet.sourceClientId === clientId) return;

          if (packet.state && window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
            lastSyncTimestamp = Date.now();
            await saveSnapshotToIDB(packet.state);
            window.ArbaStore.applyServerState(packet.state, {
              toastMessage: packet.summary
                ? `Live Sync Pusat: ${packet.summary}`
                : 'Data diperbarui secara real-time dari perangkat lain'
            });
          }
        } catch (err) {
          console.warn('Gagal memproses SSE event:', err);
        }
      });

      sseConnection.onerror = () => {
        serverAvailable = false;
      };
    } catch (e) {
      serverAvailable = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Service Worker Registration & PWA Install Prompt
  // ---------------------------------------------------------------------------
  const PWA_BANNER_DISMISSED_KEY = 'arbaconnect_pwa_banner_dismissed_at';

  function isStandaloneApp() {
    try {
      return (
        (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
        (typeof navigator !== 'undefined' && navigator.standalone === true)
      );
    } catch (e) {
      return false;
    }
  }

  function detectDevicePlatform() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isMobile = isIOS || isAndroid || /Mobile|Tablet/i.test(ua) || (typeof window !== 'undefined' && window.innerWidth <= 900);
    const isSafari = /Safari/i.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    const isFirefox = /Firefox|FxiOS/i.test(ua);
    return { isIOS, isAndroid, isMobile, isSafari, isFirefox };
  }

  function getActiveInstallPrompt() {
    if (deferredInstallPrompt) return deferredInstallPrompt;
    if (typeof window !== 'undefined' && window.__arbaDeferredInstallPrompt) {
      deferredInstallPrompt = window.__arbaDeferredInstallPrompt;
      return deferredInstallPrompt;
    }
    return null;
  }

  function updateInstallUI() {
    const headerBtn = document.getElementById('header-install-pwa-btn');
    const banner = document.getElementById('pwa-mobile-install-banner');
    const activePrompt = getActiveInstallPrompt();

    if (isStandaloneApp()) {
      if (headerBtn) headerBtn.classList.add('hidden');
      if (banner) banner.classList.add('hidden');
      if (document.body) document.body.classList.remove('has-pwa-banner');
      return;
    }

    // Tampilkan tombol & banner HANYA ketika native installer 1-klik benar-benar siap diunduh/dipasang
    if (headerBtn) {
      if (activePrompt) {
        headerBtn.classList.remove('hidden');
        headerBtn.setAttribute('title', 'Install Aplikasi ArbaConnect Sekali Klik (Bisa Offline)');
      } else {
        headerBtn.classList.add('hidden');
      }
    }

    if (banner) {
      let dismissedRecently = false;
      try {
        const ts = Number(localStorage.getItem(PWA_BANNER_DISMISSED_KEY) || 0);
        if (ts && (Date.now() - ts) < 3 * 24 * 60 * 60 * 1000) {
          dismissedRecently = true;
        }
      } catch (e) {}

      if (activePrompt && !dismissedRecently) {
        banner.classList.remove('hidden');
        if (document.body) document.body.classList.add('has-pwa-banner');
      } else {
        banner.classList.add('hidden');
        if (document.body) document.body.classList.remove('has-pwa-banner');
      }
    }
  }

  function registerServiceWorker() {
    if (!isHttpOrigin() || !('serviceWorker' in navigator)) {
      updateInstallUI();
      return;
    }

    // Ambil event beforeinstallprompt yang mungkin sudah tertangkap sejak <head>
    getActiveInstallPrompt();

    const doRegister = () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        console.log('[ArbaConnect PWA] Service Worker aktif:', reg.scope);
        updateInstallUI();
      }).catch((err) => {
        console.warn('[ArbaConnect PWA] Gagal mendaftarkan Service Worker:', err);
      });

      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'TRIGGER_OFFLINE_SYNC') {
          const st = window.ArbaStore ? window.ArbaStore.getState() : null;
          if (st && st.isOnline) {
            flushOfflineQueue();
          }
        }
      });
    };

    if (document.readyState === 'complete') {
      doRegister();
    } else {
      window.addEventListener('load', doRegister);
    }

    // Bind tombol di Floating Mobile Install Banner
    const bannerInstallBtn = document.getElementById('pwa-banner-install-btn');
    if (bannerInstallBtn) {
      bannerInstallBtn.addEventListener('click', () => {
        promptInstallPWA();
      });
    }
    const bannerDismissBtn = document.getElementById('pwa-banner-dismiss-btn');
    if (bannerDismissBtn) {
      bannerDismissBtn.addEventListener('click', () => {
        const banner = document.getElementById('pwa-mobile-install-banner');
        if (banner) banner.classList.add('hidden');
        if (document.body) document.body.classList.remove('has-pwa-banner');
        try {
          localStorage.setItem(PWA_BANNER_DISMISSED_KEY, String(Date.now()));
        } catch (e) {}
      });
    }

    // Tangkap event instalasi PWA untuk tombol Install App & Mobile Banner
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (typeof window !== 'undefined') window.__arbaDeferredInstallPrompt = e;
      updateInstallUI();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (typeof window !== 'undefined') window.__arbaDeferredInstallPrompt = null;
      updateInstallUI();
      if (window.ArbaApp && window.ArbaApp.showToast) {
        window.ArbaApp.showToast('Aplikasi ArbaConnect berhasil di-install & siap diakses secara offline!', 'install_mobile');
      }
    });

    updateInstallUI();
  }

  function registerBackgroundSync() {
    if (!('serviceWorker' in navigator) || !('SyncManager' in window)) return;
    navigator.serviceWorker.ready.then((reg) => {
      return reg.sync.register('arba-offline-sync');
    }).catch(() => {});
  }

  async function promptInstallPWA() {
    const promptEvent = getActiveInstallPrompt();
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    if (typeof window !== 'undefined') window.__arbaDeferredInstallPrompt = null;
    updateInstallUI();
    return choice.outcome === 'accepted';
  }

  // ---------------------------------------------------------------------------
  // 5. Bootstrap Awal & Listener Sinyal Jaringan Asli (`online` / `offline`)
  // ---------------------------------------------------------------------------
  async function init() {
    registerServiceWorker();
    await openDB();

    // Pantau sinyal jaringan asli perangkat (WiFi / Data Seluler Sales)
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (window.ArbaStore && typeof window.ArbaStore.setNetworkOnlineState === 'function') {
          window.ArbaStore.setNetworkOnlineState(true, { fromBrowserEvent: true });
        }
      });

      window.addEventListener('offline', () => {
        if (window.ArbaStore && typeof window.ArbaStore.setNetworkOnlineState === 'function') {
          window.ArbaStore.setNetworkOnlineState(false, { fromBrowserEvent: true });
        }
      });
    }

    // Pulihkan antrean yang tersimpan di IndexedDB jika ada
    const pendingIDB = await getAllQueuedMutationsFromIDB();
    if (pendingIDB.length > 0 && window.ArbaStore && typeof window.ArbaStore.restoreOfflineQueue === 'function') {
      window.ArbaStore.restoreOfflineQueue(pendingIDB);
    }

    // Jika sedang Online, sudah login, dan terhubung ke server HTTP, sinkronkan antrean & tarik state pusat
    const st = window.ArbaStore ? window.ArbaStore.getState() : { isOnline: true };
    if (st.isOnline && isHttpOrigin() && st.currentUser) {
      if (pendingIDB.length > 0 || (st.offlineQueue && st.offlineQueue.length > 0)) {
        await flushOfflineQueue();
      } else {
        const centralState = await fetchCentralState();
        if (centralState && window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
          window.ArbaStore.applyServerState(centralState, { silent: true });
        }
      }
      connectRealtimeSSE();
      startPollingFallback();
    } else if (!st.isOnline) {
      // Jika cold-boot dalam keadaan offline, muat snapshot terakhir dari IndexedDB bila ada
      const snap = await loadSnapshotFromIDB();
      if (snap && window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
        window.ArbaStore.applyServerState(snap, { silent: true, preserveLocalQueue: true });
      }
    }
  }

  async function onAuthenticated() {
    const st = window.ArbaStore ? window.ArbaStore.getState() : { isOnline: true };
    if (!st.isOnline || !isHttpOrigin()) return;
    const pendingIDB = await getAllQueuedMutationsFromIDB();
    if (pendingIDB.length > 0 || (st.offlineQueue && st.offlineQueue.length > 0)) {
      await flushOfflineQueue();
    } else {
      const centralState = await fetchCentralState();
      if (centralState && window.ArbaStore && typeof window.ArbaStore.applyServerState === 'function') {
        window.ArbaStore.applyServerState(centralState, { silent: true });
      }
    }
    connectRealtimeSSE();
    startPollingFallback();
  }

  async function clearAuthSession() {
    setAuthToken(null);
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (sseConnection) {
      try { sseConnection.close(); } catch (e) {}
      sseConnection = null;
    }
    try {
      const db = await openDB();
      if (db) {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).delete('central_snapshot');
      }
    } catch (e) {}
    if (isHttpOrigin()) {
      try {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      } catch (e) {}
    }
  }

  async function resetCentralServer() {
    await clearIDBQueue();
    if (isHttpOrigin()) {
      try {
        await fetch('/api/reset', {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'same-origin'
        });
      } catch (e) {}
    }
  }

  function getSyncDiagnostics() {
    return {
      clientId,
      serverAvailable,
      serverStorageMode,
      lastKnownServerVersion,
      isSyncing,
      lastSyncTimestamp,
      canInstallPWA: !!deferredInstallPrompt
    };
  }

  return {
    init,
    getClientId: () => clientId,
    setAuthToken,
    getAuthToken,
    onAuthenticated,
    clearAuthSession,
    recordOrSyncMutation,
    flushOfflineQueue,
    fetchCentralState,
    connectRealtimeSSE,
    promptInstallPWA,
    resetCentralServer,
    getSyncDiagnostics
  };
})();
