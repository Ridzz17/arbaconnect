/**
 * ArbaConnect ERP - Utility Functions & Exporters
 * CV Arba'in Solo Raya
 */

window.ArbaUtils = (function() {
  function formatRupiah(amount) {
    if (typeof amount !== 'number') amount = Number(amount) || 0;
    return 'Rp ' + amount.toLocaleString('id-ID');
  }

  function formatNumber(num) {
    if (typeof num !== 'number') num = Number(num) || 0;
    return num.toLocaleString('id-ID');
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeHexColor(val, fallback) {
    const fb = fallback || '#005c55';
    if (!val || typeof val !== 'string') return fb;
    const trimmed = val.trim();
    return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fb;
  }

  function safeImageDataUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  function safeCsvCell(val) {
    if (val === null || val === undefined) return '""';
    let s = String(val);
    if (/^[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function hashCredential(raw) {
    if (window.ArbaData && typeof window.ArbaData.hashCredential === 'function') {
      return window.ArbaData.hashCredential(raw);
    }
    return String(raw || '');
  }

  function sanitizeUserRecord(u) {
    if (!u || typeof u !== 'object') return u;
    const copy = Object.assign({}, u);
    if (copy.password) {
      copy.passwordHash = hashCredential(copy.password);
      delete copy.password;
    }
    if (copy.pin) {
      copy.pinHash = hashCredential(copy.pin);
      delete copy.pin;
    }
    return copy;
  }

  function downloadCsv(filename, content) {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function exportCrmToCsv(outlets) {
    const headers = [
      'Kode Outlet',
      'Nama Outlet',
      'Alamat',
      'Kota/Wilayah',
      'Tipe',
      'Apoteker / PJ',
      'WhatsApp / Telepon',
      'Sales Dedikasi',
      'Area Rute',
      'Termin Pembayaran',
      'Plafon Kredit (IDR)',
      'Pemakaian Kredit (IDR)',
      'Sisa Plafon (IDR)',
      'Status Kredit',
      'Order Terakhir',
      'Total Omset YTD (IDR)'
    ];

    const rows = outlets.map(o => [
      safeCsvCell(o.code),
      safeCsvCell(o.name),
      safeCsvCell(o.address),
      safeCsvCell(o.cityName),
      safeCsvCell(o.type),
      safeCsvCell(o.picName),
      safeCsvCell(o.picPhone),
      safeCsvCell(o.salesRep),
      safeCsvCell(o.salesArea),
      safeCsvCell(o.terms),
      Number(o.creditLimit) || 0,
      Number(o.creditUsed) || 0,
      Number(o.creditRemaining) || 0,
      safeCsvCell(o.creditStatus),
      safeCsvCell(o.lastOrderDate),
      Number(o.ytdTotal) || 0
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    downloadCsv(`ArbaConnect_CRM_Mitra_SoloRaya_${new Date().toISOString().slice(0, 10)}.csv`, csvContent);
  }

  function exportStockLedgerToCsv(ledger) {
    const headers = [
      'ID Transaksi',
      'Waktu',
      'Ref Dokumen',
      'Kode SKU',
      'Nama Produk',
      'Batch Terkait',
      'Tipe Mutasi',
      'Kuantitas',
      'Saldo Akhir',
      'Petugas/Operator',
      'Peran Operator',
      'SHA-256 Hash'
    ];

    const rows = ledger.map(l => [
      safeCsvCell(l.id),
      safeCsvCell(l.timestamp),
      safeCsvCell(l.docRef),
      safeCsvCell(l.skuCode),
      safeCsvCell(l.skuName),
      safeCsvCell(l.batch),
      safeCsvCell(l.type),
      Number(l.quantity) || 0,
      Number(l.finalStock) || 0,
      safeCsvCell(l.operator),
      safeCsvCell(l.operatorRole),
      safeCsvCell(l.hash)
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    downloadCsv(`ArbaConnect_BukuBesarStok_${new Date().toISOString().slice(0, 10)}.csv`, csvContent);
  }

  function exportExecutiveReportToCsv(orders, products, outlets) {
    const a = window.ArbaStore ? window.ArbaStore.getAnalytics() : null;
    const totalOmset = a ? a.revenueMonth : orders.reduce((sum, o) => sum + o.totalAmount, 0);
    const headers = ['METRIK EKSEKUTIF', 'NILAI', 'CATATAN'];
    const summaryRows = [
      ['Total Omset Bulan Berjalan', `Rp ${totalOmset.toLocaleString('id-ID')}`, a ? `Target Rp ${a.revenueTarget.toLocaleString('id-ID')} (${a.revenuePct}%)` : '-'],
      ['Total Mitra B2B Solo Raya', `${a ? a.totalOutlets : outlets.length} Outlet`, a ? `${a.apotekCount} Apotek, ${a.minimarketCount} Minimarket` : '-'],
      ['Kunjungan Sales Hari Ini', a ? `${a.visitsToday} / ${a.visitTargetToday}` : '-', a ? `Effective Call ${a.effectiveCallRate}%` : '-'],
      ['Total Saldo Fisik Gudang', `${products.reduce((acc, p) => acc + p.stock, 0)} Unit`, 'Gudang Utama Kartasura'],
      ['SKU di Bawah ROP', `${products.filter(p => p.stock <= p.rop).length} SKU`, 'Low-stock alert otomatis']
    ];

    const perfHeaders = ['Sales Rep', 'Area', 'Kunjungan Hari Ini', 'Target Harian', 'Kunjungan Bulan Ini', 'Omset Bulan Ini (IDR)', 'Target Omset (IDR)', 'Capaian (%)', 'Effective Call (%)'];
    const perfRows = a ? a.salesPerformance.map(s => [
      safeCsvCell(s.name), safeCsvCell(s.area), Number(s.visitsToday) || 0, Number(s.dailyVisitTarget) || 0, Number(s.visitsMonth) || 0, Number(s.revenueMonth) || 0, Number(s.monthlyRevenueTarget) || 0, Number(s.revenuePct) || 0, Number(s.effectiveCallRate) || 0
    ]) : [];

    const orderHeaders = ['', '', ''];
    const orderTableHeaders = ['Client UUID', 'Nama Outlet', 'Kota', 'Sales Rep', 'Total (IDR)', 'Termin', 'Status'];
    const orderRows = orders.map(o => [
      safeCsvCell(o.clientUuid),
      safeCsvCell(o.outletName),
      safeCsvCell(o.city),
      safeCsvCell(o.salesRep),
      Number(o.totalAmount) || 0,
      safeCsvCell(o.terms),
      safeCsvCell(o.status)
    ]);

    const csvContent = [
      headers.join(','),
      ...summaryRows.map(r => r.map(c => safeCsvCell(c)).join(',')),
      orderHeaders.join(','),
      ['PERFORMA TIM SALES', '', ''].join(','),
      perfHeaders.join(','),
      ...perfRows.map(r => r.join(',')),
      orderHeaders.join(','),
      ['DAFTAR PESANAN MASUK TERBARU', '', ''].join(','),
      orderTableHeaders.join(','),
      ...orderRows.map(r => r.join(','))
    ].join('\n');

    downloadCsv(`ArbaConnect_Laporan_Eksekutif_${new Date().toISOString().slice(0, 10)}.csv`, csvContent);
  }

  /**
   * Parser CSV ringan (RFC 4180): mendukung tanda kutip, koma di dalam kutip,
   * serta delimiter koma (,) atau titik koma (;) — format umum ekspor Excel Indonesia.
   * Mengembalikan array objek dengan key header (lowercase, spasi -> underscore).
   */
  function parseCsv(text) {
    if (!text) return [];
    text = String(text).replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/)[0] || '';
    const delimiter = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        rows.push(row); row = [];
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }

    const nonEmpty = rows.filter(r => r.some(c => String(c).trim() !== ''));
    if (nonEmpty.length < 2) return [];
    const headers = nonEmpty[0].map(h => String(h).trim().toLowerCase().replace(/\s+/g, '_'));
    return nonEmpty.slice(1).map(r => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = (r[idx] !== undefined ? String(r[idx]).trim() : ''); });
      return obj;
    });
  }

  /**
   * Generator QR Code SVG lokal (tanpa dependensi/jaringan eksternal)
   * Mendukung QR Model 2, Byte mode, EC Level L, Versi 1-10 (hingga 271 byte).
   */
  function generateQrSvg(text, size) {
    const pxSize = Number(size) || 180;
    const raw = String(text || '');
    const bytes = typeof TextEncoder !== 'undefined'
      ? Array.from(new TextEncoder().encode(raw))
      : raw.split('').map(c => c.charCodeAt(0) & 0xff);

    // Kapasitas data byte & ECC count untuk Level L, Versi 1..10
    const V_PARAMS = [
      null,
      { dataCw: 19, ecPerBlk: 7, g1: 1, d1: 19, g2: 0, d2: 0 },
      { dataCw: 34, ecPerBlk: 10, g1: 1, d1: 34, g2: 0, d2: 0 },
      { dataCw: 55, ecPerBlk: 15, g1: 1, d1: 55, g2: 0, d2: 0 },
      { dataCw: 80, ecPerBlk: 20, g1: 1, d1: 80, g2: 0, d2: 0 },
      { dataCw: 108, ecPerBlk: 26, g1: 1, d1: 108, g2: 0, d2: 0 },
      { dataCw: 136, ecPerBlk: 18, g1: 2, d1: 68, g2: 0, d2: 0 },
      { dataCw: 156, ecPerBlk: 20, g1: 2, d1: 78, g2: 0, d2: 0 },
      { dataCw: 194, ecPerBlk: 24, g1: 2, d1: 97, g2: 0, d2: 0 },
      { dataCw: 232, ecPerBlk: 30, g1: 2, d1: 116, g2: 0, d2: 0 },
      { dataCw: 274, ecPerBlk: 18, g1: 2, d1: 68, g2: 2, d2: 69 }
    ];

    let version = 1;
    for (; version <= 10; version++) {
      const p = V_PARAMS[version];
      const countBits = version >= 10 ? 16 : 8;
      const totalBits = 4 + countBits + bytes.length * 8;
      if (totalBits <= p.dataCw * 8) break;
    }
    if (version > 10) version = 10;
    const vp = V_PARAMS[version];

    // 1. Encode data bits (Byte mode 0100)
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, version >= 10 ? 16 : 8);
    bytes.forEach(b => pushBits(b, 8));
    const maxDataBits = vp.dataCw * 8;
    for (let i = 0; i < 4 && bits.length < maxDataBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byteVal = 0;
      for (let j = 0; j < 8; j++) byteVal = (byteVal << 1) | bits[i + j];
      dataCodewords.push(byteVal);
    }
    let padIdx = 0;
    while (dataCodewords.length < vp.dataCw) {
      dataCodewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx++;
    }

    // 2. GF(256) Reed-Solomon ECC
    const gfExp = new Array(512);
    const gfLog = new Array(256).fill(0);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      gfExp[i] = x;
      gfLog[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) gfExp[i] = gfExp[i - 255];
    const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : gfExp[gfLog[a] + gfLog[b]];

    const rsGeneratorPoly = (degree) => {
      let poly = [1];
      for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = gfExp[i];
        for (let j = 0; j < poly.length; j++) {
          next[j] ^= poly[j];
          next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
      }
      return poly;
    };

    const rsRemainder = (data, gen) => {
      const res = data.concat(new Array(gen.length - 1).fill(0));
      for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
          for (let j = 0; j < gen.length; j++) {
            res[i + j] ^= gfMul(gen[j], coef);
          }
        }
      }
      return res.slice(data.length);
    };

    const gen = rsGeneratorPoly(vp.ecPerBlk);
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < vp.g1 + vp.g2; b++) {
      const len = b < vp.g1 ? vp.d1 : vp.d2;
      const blk = dataCodewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, gen));
    }

    const interleaved = [];
    const maxDataLen = Math.max(vp.d1, vp.d2);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) interleaved.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < vp.ecPerBlk; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        interleaved.push(ecBlocks[b][i]);
      }
    }

    // 3. Matrix setup
    const dim = version * 4 + 17;
    const mat = Array.from({ length: dim }, () => new Array(dim).fill(null));
    const isFunc = Array.from({ length: dim }, () => new Array(dim).fill(false));

    const setMod = (r, c, dark, fn) => {
      if (r < 0 || r >= dim || c < 0 || c >= dim) return;
      mat[r][c] = dark ? 1 : 0;
      if (fn) isFunc[r][c] = true;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || r >= dim || c < 0 || c >= dim) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(r, c, dark, true);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, dim - 7);
    drawFinder(dim - 7, 0);

    // Timing patterns
    for (let i = 8; i < dim - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }

    // Alignment patterns
    const ALIGN_POS = [
      [],
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50]
    ];
    const ap = ALIGN_POS[version];
    for (let i = 0; i < ap.length; i++) {
      for (let j = 0; j < ap.length; j++) {
        const cr = ap[i], cc = ap[j];
        const overlapsFinder =
          (cr <= 8 && cc <= 8) ||
          (cr <= 8 && cc >= dim - 9) ||
          (cr >= dim - 9 && cc <= 8);
        if (overlapsFinder) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setMod(cr + dr, cc + dc, dark, true);
          }
        }
      }
    }

    // Reserve format & dark module
    setMod(dim - 8, 8, true, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        if (!isFunc[8][i]) { setMod(8, i, false, true); }
        if (!isFunc[i][8]) { setMod(i, 8, false, true); }
      }
    }
    for (let i = 0; i < 8; i++) {
      setMod(8, dim - 1 - i, false, true);
      if (i < 7) setMod(dim - 1 - i, 8, false, true);
    }

    // Version info for V7+
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const vBits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >>> i) & 1) === 1;
        const r = Math.floor(i / 3), c = dim - 11 + (i % 3);
        setMod(r, c, bit, true);
        setMod(c, r, bit, true);
      }
    }

    // 4. Place data bits (zig-zag)
    const allBits = [];
    interleaved.forEach(b => {
      for (let i = 7; i >= 0; i--) allBits.push((b >>> i) & 1);
    });
    let bitIdx = 0;
    let upward = true;
    for (let right = dim - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < dim; vert++) {
        const r = upward ? (dim - 1 - vert) : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            mat[r][c] = bitIdx < allBits.length ? allBits[bitIdx] : 0;
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    // 5. Evaluate 8 masks & pick lowest penalty
    const maskCond = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
      (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
      (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0
    ];

    const applyFormat = (grid, maskId) => {
      // EC Level L = 01
      const data5 = (0b01 << 3) | maskId;
      let rem = data5;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const fmt = ((data5 << 10) | rem) ^ 0x5412;
      for (let i = 0; i <= 5; i++) grid[8][i] = (fmt >>> (14 - i)) & 1;
      grid[8][7] = (fmt >>> 8) & 1;
      grid[8][8] = (fmt >>> 7) & 1;
      grid[7][8] = (fmt >>> 6) & 1;
      for (let i = 9; i < 15; i++) grid[14 - i][8] = (fmt >>> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) grid[8][dim - 1 - i] = (fmt >>> i) & 1;
      for (let i = 8; i < 15; i++) grid[dim - 15 + i][8] = (fmt >>> i) & 1;
      grid[dim - 8][8] = 1;
    };

    const scoreMask = (grid) => {
      let penalty = 0;
      for (let r = 0; r < dim; r++) {
        let run = 1;
        for (let c = 1; c < dim; c++) {
          if (grid[r][c] === grid[r][c - 1]) { run++; if (run === 5) penalty += 3; else if (run > 5) penalty++; }
          else run = 1;
        }
      }
      for (let c = 0; c < dim; c++) {
        let run = 1;
        for (let r = 1; r < dim; r++) {
          if (grid[r][c] === grid[r - 1][c]) { run++; if (run === 5) penalty += 3; else if (run > 5) penalty++; }
          else run = 1;
        }
      }
      return penalty;
    };

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const g = mat.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : (v ^ (maskCond[m](r, c) ? 1 : 0)))));
      applyFormat(g, m);
      const sc = scoreMask(g);
      if (sc < bestScore) {
        bestScore = sc;
        bestGrid = g;
      }
    }

    const quiet = 4;
    const totalDim = dim + quiet * 2;
    let rects = '';
    for (let r = 0; r < dim; r++) {
      for (let c = 0; c < dim; c++) {
        if (bestGrid[r][c] === 1) {
          rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="#0f172a"/>`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pxSize}" height="${pxSize}" viewBox="0 0 ${totalDim} ${totalDim}" shape-rendering="crispEdges" role="img" aria-label="QR Code Authenticator"><rect width="${totalDim}" height="${totalDim}" fill="#ffffff"/>${rects}</svg>`;
  }

  return {
    formatRupiah,
    formatNumber,
    escapeHtml,
    safeHexColor,
    safeImageDataUrl,
    safeCsvCell,
    hashCredential,
    sanitizeUserRecord,
    generateQrSvg,
    downloadCsv,
    parseCsv,
    exportCrmToCsv,
    exportStockLedgerToCsv,
    exportExecutiveReportToCsv
  };
})();
