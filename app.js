(function (root) {
  'use strict';

  const DB_NAME = 'NandyGestorDB';
  const DB_VERSION = 1;
  const STORE_BUDGETS = 'budgets';
  const STORE_SETTINGS = 'settings';
  const TEMPLATE_KEY = 'cellTemplate';
  const BCV_CACHE_KEY = 'bcvHistory';
  const BCV_API_URL = 'https://ve.dolarapi.com/v1/historicos/dolares/oficial';
  const BCV_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const PAGE_SIZE = 150;

  const FIELD_LABELS = {
    codigo: 'Código / ID',
    obra: 'Obra',
    cliente: 'Contratante / Cliente',
    ubicacion: 'Ubicación',
    fecha: 'Fecha',
    estado: 'Estado',
    monto: 'Monto Total',
    vendedor: 'Vendedor',
  };

  // --- Normalization & Parsing Helpers ---

  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function fileNameToBudgetName(fileName) {
    return String(fileName || '')
      .replace(/\.[^.]+$/, '')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeStatus(raw) {
    const s = stripAccents(raw);
    if (!s) return 'cancelado';
    if (/(aprobad|aceptad|autorizad|ganad|confirmad|\bok\b|\bsi\b)/.test(s)) return 'aprobado';
    if (/(rechazad|negad|denegad|perdid|declinad|\bno\b)/.test(s)) return 'rechazado';
    if (/(cancelad|anulad|suspendid|pendient)/.test(s)) return 'cancelado';
    return 'cancelado';
  }

  function parseAmount(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.round(raw * 100) / 100;
    }
    if (raw == null) return null;
    let s = String(raw).trim();
    if (!s) return null;
    s = s.replace(/[^\d.,-]/g, '');
    if (!s || !/\d/.test(s)) return null;

    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');

    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (lastComma > -1) {
      const decimals = s.length - lastComma - 1;
      if (decimals === 1 || decimals === 2) {
        s = s.replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (lastDot > -1) {
      const dotCount = (s.match(/\./g) || []).length;
      if (dotCount > 1) {
        s = s.replace(/\./g, '');
      }
    }

    const num = Number(s);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
  }

  function excelSerialToISO(serial) {
    if (typeof serial !== 'number' || serial < 20000 || serial > 80000) return '';
    const ms = Math.round((serial - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  }

  function parseDateISO(raw) {
    if (raw == null || raw === '') return '';
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      return raw.toISOString().slice(0, 10);
    }
    if (typeof raw === 'number') {
      return excelSerialToISO(raw);
    }
    const s = String(raw).trim();
    if (!s) return '';

    let m = s.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (m) {
      let year = m[3];
      if (year.length === 2) year = Number(year) >= 70 ? `19${year}` : `20${year}`;
      const day = Number(m[1]);
      const month = Number(m[2]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    const months = {
      ene: '01', feb: '02', mar: '03', abr: '04', may: '05', jun: '06',
      jul: '07', ago: '08', sep: '09', set: '09', oct: '10', nov: '11', dic: '12',
    };
    const norm = stripAccents(s);
    m = norm.match(/\b(\d{1,2})\s+(?:de\s+)?([a-z]{3,})\s+(?:de[l]?\s+)?(\d{4})\b/);
    if (m && months[m[2].slice(0, 3)]) {
      return `${m[3]}-${months[m[2].slice(0, 3)]}-${m[1].padStart(2, '0')}`;
    }
    return '';
  }

  function colIndexToLetter(col) {
    let letter = '';
    let n = col + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      letter = String.fromCharCode(65 + rem) + letter;
      n = Math.floor((n - 1) / 26);
    }
    return letter;
  }

  function letterToColIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function parseCellAddr(addr) {
    const m = String(addr || '').toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (!m) return null;
    return { c: letterToColIndex(m[1]), r: Number(m[2]) - 1 };
  }

  // --- Full-bounds Workbook Reader (handles old .xls with incomplete !ref) ---

  function computeTrueRange(ws, XLSXLib) {
    let maxR = -1;
    let maxC = -1;
    if (ws['!ref']) {
      const refRange = XLSXLib.utils.decode_range(ws['!ref']);
      maxR = Math.max(maxR, refRange.e.r);
      maxC = Math.max(maxC, refRange.e.c);
    }
    for (const key of Object.keys(ws)) {
      if (key[0] === '!') continue;
      const pos = parseCellAddr(key);
      if (!pos) continue;
      if (pos.r > maxR) maxR = pos.r;
      if (pos.c > maxC) maxC = pos.c;
    }
    return { maxR, maxC };
  }

  function workbookToSheets(workbook, XLSXLib) {
    let totalRows = 0;
    let totalCells = 0;
    let uncachedFormulas = 0;

    const sheets = workbook.SheetNames.map((name) => {
      const ws = workbook.Sheets[name];
      const { maxR, maxC } = computeTrueRange(ws, XLSXLib);
      if (maxR < 0 || maxC < 0) return { name, rows: [], merges: [] };

      const rows = [];
      for (let r = 0; r <= maxR; r++) {
        const row = [];
        for (let c = 0; c <= maxC; c++) {
          const addr = XLSXLib.utils.encode_cell({ r, c });
          const cell = ws[addr];
          if (!cell) {
            row.push(null);
          } else {
            totalCells++;
            const hasValue = cell.v !== undefined && cell.v !== null && cell.v !== '';
            if (cell.f && !hasValue) uncachedFormulas++;
            const entry = {
              v: cell.v !== undefined ? cell.v : '',
              w: cell.w !== undefined ? String(cell.w) : (hasValue ? String(cell.v) : ''),
              t: cell.t || 's',
            };
            if (cell.f) entry.f = cell.f;
            row.push(entry);
          }
        }
        rows.push(row);
      }
      totalRows += rows.length;

      const merges = (ws['!merges'] || [])
        .filter((m) => m.s.r <= maxR && m.s.c <= maxC)
        .map((m) => ({
          sr: m.s.r,
          sc: m.s.c,
          er: Math.min(m.e.r, maxR),
          ec: Math.min(m.e.c, maxC),
        }));
      return { name, rows, merges };
    });

    sheets.integrity = {
      totalSheets: sheets.length,
      totalRows,
      totalCells,
      uncachedFormulas,
      computedFallback: false,
    };
    return sheets;
  }

  function getCellFromSheets(sheets, sheetName, addr) {
    const pos = parseCellAddr(addr);
    if (!pos) return null;
    const sheet = sheets.find((s) => s.name === sheetName) || sheets[0];
    if (!sheet) return null;
    const row = sheet.rows[pos.r];
    if (!row) return null;
    return row[pos.c] || null;
  }

  function rowTextList(row) {
    return (row || [])
      .map((cell) => (cell ? String(cell.w || cell.v || '').trim() : ''))
      .filter(Boolean);
  }

  // --- BCV Historical Exchange Rate Lookup ---

  function lookupBcvRate(history, targetIsoDate) {
    if (!Array.isArray(history) || history.length === 0 || !targetIsoDate) return null;
    let best = null;
    for (const item of history) {
      if (!item || !item.fecha || typeof item.promedio !== 'number') continue;
      if (item.fecha === targetIsoDate) {
        return { rate: item.promedio, date: item.fecha, exact: true };
      }
      if (item.fecha < targetIsoDate) {
        if (!best || item.fecha > best.fecha) best = item;
      }
    }
    if (best) {
      return { rate: best.promedio, date: best.fecha, exact: false };
    }
    return null;
  }

  // --- Sheet Classification & Section Detection ---

  function classifySheet(sheet) {
    const name = stripAccents(sheet.name);
    if (name.includes('presupuesto')) return 'presupuesto';
    if (name.includes('apu') || name.includes('analisis')) return 'apu';
    if (name.includes('material')) return 'materiales';
    if (name.includes('equipo')) return 'equipos';
    if (name.includes('mano')) return 'mano_obra';

    let hasPresupuesto = false;
    let hasApu = false;
    let hasMateriales = false;
    let hasEquipos = false;
    let hasManoObra = false;

    for (let r = 0; r < sheet.rows.length; r++) {
      const texts = rowTextList(sheet.rows[r]).map(stripAccents);
      if (texts.length === 0) continue;
      const joined = texts.join(' | ');
      if (
        texts.some((t) => t === 'presupuesto' || t.startsWith('presupuesto ')) ||
        joined.includes('total presupuesto') ||
        (joined.includes('part no') && joined.includes('precio unitario'))
      ) {
        hasPresupuesto = true;
      }
      if (joined.includes('analisis de precio unitario')) hasApu = true;
      if (r < 10 && texts.includes('materiales')) hasMateriales = true;
      if (r < 10 && texts.includes('equipos')) hasEquipos = true;
      if (r < 10 && texts.includes('mano de obra')) hasManoObra = true;
    }

    if (hasPresupuesto && (hasApu || hasMateriales || hasEquipos || hasManoObra)) return 'stacked';
    if (hasPresupuesto) return 'presupuesto';
    if (hasApu) return 'apu';
    if (hasMateriales) return 'materiales';
    if (hasEquipos) return 'equipos';
    if (hasManoObra) return 'mano_obra';
    return 'other';
  }

  function findPresupuestoRange(rows) {
    let headerIdx = -1;
    for (let r = rows.length - 1; r >= 0; r--) {
      const texts = rowTextList(rows[r]).map(stripAccents);
      if (texts.some((t) => t === 'presupuesto' || t.startsWith('presupuesto '))) {
        headerIdx = r;
        break;
      }
    }
    if (headerIdx === -1) {
      for (let r = rows.length - 1; r >= 0; r--) {
        if (isPartidaTableHeaderRow(rows[r])) {
          headerIdx = r;
          break;
        }
      }
    }
    if (headerIdx === -1) return { start: 0, end: rows.length - 1 };
    return { start: Math.max(0, headerIdx - 5), end: rows.length - 1 };
  }

  // --- MAPREX Uncached Formula Fallback Calculator ---

  function detectCatalogColumns(headerRow) {
    const cols = { ref: -1, desc: -1, und: -1, precio: -1, desp: -1, cop: -1, jornal: -1, bono: -1 };
    for (let c = 0; c < (headerRow || []).length; c++) {
      const t = stripAccents(headerRow[c]?.w || headerRow[c]?.v || '');
      if (!t) continue;
      if (t.includes('referencia') || t === 'codigo') cols.ref = c;
      else if (t.includes('descripcion')) cols.desc = c;
      else if (t.includes('unidad') || t === 'und' || t === 'und.') cols.und = c;
      else if (t.includes('precio')) cols.precio = c;
      else if (t.includes('desperdicio') || t.includes('desp')) cols.desp = c;
      else if (t.includes('cop') || t.includes('dep')) cols.cop = c;
      else if (t.includes('jornal')) cols.jornal = c;
      else if (t.includes('bono')) cols.bono = c;
    }
    return cols;
  }

  function parseCatalogMaps(classified, presEntry) {
    const materiales = new Map();
    const equipos = new Map();
    const manoObra = new Map();

    const scanCatalog = (rows, kind) => {
      let cols = null;
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        const texts = rowTextList(row).map(stripAccents);
        if (!cols) {
          if (texts.some((t) => t.includes('referencia')) && texts.some((t) => t.includes('descripcion'))) {
            cols = detectCatalogColumns(row);
          }
          continue;
        }
        if (texts.length === 1 && (texts[0] === 'equipos' || texts[0] === 'mano de obra' || texts[0].includes('analisis'))) break;
        const refIdx = cols.ref >= 0 ? cols.ref : 1;
        const ref = row[refIdx] ? String(row[refIdx].w || row[refIdx].v || '').trim() : '';
        if (!ref) continue;
        const getNum = (idx, def = 0) => (idx >= 0 ? (parseAmount(row[idx]?.v) ?? parseAmount(row[idx]?.w) ?? def) : def);
        const getStr = (idx) => (idx >= 0 ? String(row[idx]?.w || row[idx]?.v || '').trim() : '');
        if (kind === 'materiales') {
          materiales.set(ref, { desc: getStr(cols.desc), und: getStr(cols.und), precio: getNum(cols.precio, 0), desp: getNum(cols.desp, 0) });
        } else if (kind === 'equipos') {
          equipos.set(ref, { desc: getStr(cols.desc), precio: getNum(cols.precio, 0), cop: getNum(cols.cop, 1) });
        } else if (kind === 'mano_obra') {
          manoObra.set(ref, { desc: getStr(cols.desc), jornal: getNum(cols.jornal, 0), bono: getNum(cols.bono, 0) });
        }
      }
    };

    if (presEntry && presEntry.kind === 'stacked') {
      const rows = presEntry.sheet.rows;
      let mode = '';
      let cols = null;
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        const texts = rowTextList(row).map(stripAccents);
        if (texts.length === 1 && texts[0] === 'materiales') { mode = 'mat_wait'; cols = null; continue; }
        if (texts.length === 1 && texts[0] === 'equipos') { mode = 'eq_wait'; cols = null; continue; }
        if (texts.length === 1 && texts[0] === 'mano de obra') { mode = 'mo_wait'; cols = null; continue; }
        if (texts.some((t) => t.includes('analisis de precio unitario')) || texts.some((t) => t === 'presupuesto')) { mode = ''; cols = null; continue; }
        if (mode.endsWith('_wait') && texts.some((t) => t.includes('referencia'))) {
          mode = mode.replace('_wait', '');
          cols = detectCatalogColumns(row);
          continue;
        }
        if (!cols) continue;
        const refIdx = cols.ref >= 0 ? cols.ref : 1;
        const ref = row[refIdx] ? String(row[refIdx].w || row[refIdx].v || '').trim() : '';
        if (!ref) continue;
        const getNum = (idx, def = 0) => (idx >= 0 ? (parseAmount(row[idx]?.v) ?? parseAmount(row[idx]?.w) ?? def) : def);
        const getStr = (idx) => (idx >= 0 ? String(row[idx]?.w || row[idx]?.v || '').trim() : '');
        if (mode === 'mat') {
          materiales.set(ref, { desc: getStr(cols.desc), und: getStr(cols.und), precio: getNum(cols.precio, 0), desp: getNum(cols.desp, 0) });
        } else if (mode === 'eq') {
          equipos.set(ref, { desc: getStr(cols.desc), precio: getNum(cols.precio, 0), cop: getNum(cols.cop, 1) });
        } else if (mode === 'mo') {
          manoObra.set(ref, { desc: getStr(cols.desc), jornal: getNum(cols.jornal, 0), bono: getNum(cols.bono, 0) });
        }
      }
    } else {
      const mat = classified.find((x) => x.kind === 'materiales');
      const eq = classified.find((x) => x.kind === 'equipos');
      const mo = classified.find((x) => x.kind === 'mano_obra');
      if (mat) scanCatalog(mat.sheet.rows, 'materiales');
      if (eq) scanCatalog(eq.sheet.rows, 'equipos');
      if (mo) scanCatalog(mo.sheet.rows, 'mano_obra');
    }

    return { materiales, equipos, manoObra };
  }

  function computeMaprexTotalsIfMissing(classified, presEntry, apuEntries) {
    const sources = [];
    if (Array.isArray(apuEntries) && apuEntries.length > 0) {
      for (const a of apuEntries) sources.push({ rows: a.sheet.rows, stacked: false });
    } else if (presEntry && presEntry.kind === 'stacked') {
      sources.push({ rows: presEntry.sheet.rows, stacked: true });
    }
    if (sources.length === 0) return null;

    const catalogs = parseCatalogMaps(classified, presEntry);
    if (catalogs.materiales.size === 0 && catalogs.equipos.size === 0 && catalogs.manoObra.size === 0) {
      return null;
    }

    const apus = new Map();
    let cur = null;
    let section = '';

    const finalizeApu = (a) => {
      if (!a || !a.refCode) return;
      const rend = a.rendimiento > 0 ? a.rendimiento : 1;
      const cuEq = a.totalEq / rend;
      const prest = a.totalJornal * (a.fcasPct / 100);
      const cuMo = (a.totalJornal + prest + a.totalBono) / rend;
      const subA = a.totalMat + cuEq + cuMo;
      const admin = subA * (a.adminPct / 100);
      const subB = subA + admin;
      const util = subB * (a.utilPct / 100);
      const subC = subB + util;
      const fin = subC * (a.finPct / 100);
      const puSinIva = subC + fin;
      const puConIva = puSinIva * (1 + a.ivaPct / 100);
      a.puSinIva = Math.round(puSinIva * 100) / 100;
      a.puConIva = Math.round(puConIva * 100) / 100;
      a.totalSinIva = Math.round(a.puSinIva * a.cantidad * 100) / 100;
      apus.set(a.refCode, a);
    };

    for (const src of sources) {
      const rows = src.rows;
      let endRow = rows.length;
      if (src.stacked) {
        for (let r = rows.length - 1; r >= 0; r--) {
          const texts = rowTextList(rows[r]).map(stripAccents);
          if (texts.some((t) => t === 'presupuesto' || t.startsWith('presupuesto '))) {
            endRow = r;
            break;
          }
        }
      }

      for (let r = 0; r < endRow; r++) {
        const row = rows[r] || [];
        const texts = rowTextList(row).map(stripAccents);
        if (texts.length === 0) continue;

        if (texts.some((t) => t.includes('analisis de precio unitario'))) {
          if (cur) finalizeApu(cur);
          cur = {
            refCode: '', partNo: '', codigo: '', desc: '', unidad: '',
            cantidad: 0, rendimiento: 1,
            totalMat: 0, totalEq: 0, totalJornal: 0, totalBono: 0,
            fcasPct: 0, adminPct: 0, utilPct: 0, finPct: 0, ivaPct: 16,
          };
          section = 'header';
          continue;
        }
        if (!cur) continue;

        const joined = texts.join(' | ');
        if (texts[0] === 'materiales' && !joined.includes('total')) { section = 'mat'; continue; }
        if (texts[0] === 'equipos' && !joined.includes('total')) { section = 'eq'; continue; }
        if (texts[0] === 'mano de obra' && !joined.includes('total')) { section = 'mo'; continue; }

        if (section === 'header') {
          const col0 = String(row[0]?.w || row[0]?.v || '').trim();
          const col1 = stripAccents(row[1]?.w || row[1]?.v || '');
          if (col0 && col1.startsWith('descripcion')) {
            cur.refCode = col0;
            cur.desc = String(row[2]?.w || row[2]?.v || '').trim();
          }
          for (let c = 0; c < row.length; c++) {
            const label = stripAccents(row[c]?.w || row[c]?.v || '');
            const next = row[c + 1];
            if (!next) continue;
            if (label.startsWith('part. no') || label.startsWith('part no')) cur.partNo = String(next.w || next.v || '').trim();
            else if (label.startsWith('rendimiento')) cur.rendimiento = parseAmount(next.v) ?? parseAmount(next.w) ?? 1;
            else if (label.startsWith('codigo')) cur.codigo = String(next.w || next.v || '').trim();
            else if (label.startsWith('unidad')) cur.unidad = String(next.w || next.v || '').trim();
            else if (label.startsWith('cantidad')) cur.cantidad = parseAmount(next.v) ?? parseAmount(next.w) ?? 0;
          }
          continue;
        }

        if (joined.includes('prestaciones sociales')) {
          cur.fcasPct = parseAmount(row[2]?.v) ?? parseAmount(row[2]?.w) ?? 0;
          continue;
        }
        if (joined.includes('administracion y gastos generales')) {
          cur.adminPct = parseAmount(row[2]?.v) ?? parseAmount(row[2]?.w) ?? 0;
          continue;
        }
        if (joined.includes('imprevisto utilidad')) {
          cur.utilPct = parseAmount(row[4]?.v) ?? parseAmount(row[4]?.w) ?? 0;
          continue;
        }
        if (joined.includes('financiamiento')) {
          cur.finPct = parseAmount(row[4]?.v) ?? parseAmount(row[4]?.w) ?? 0;
          continue;
        }
        if (joined.includes('impuesto (i.v.a.)')) {
          cur.ivaPct = parseAmount(row[4]?.v) ?? parseAmount(row[4]?.w) ?? 16;
          continue;
        }

        const itemRef = String(row[0]?.w || row[0]?.v || '').trim();
        if (!itemRef) continue;

        if (section === 'mat') {
          const m = catalogs.materiales.get(itemRef);
          const cant = parseAmount(row[4]?.v) ?? parseAmount(row[4]?.w) ?? 0;
          if (m && cant) cur.totalMat += cant * m.precio * (1 + (m.desp || 0) / 100);
        } else if (section === 'eq') {
          const e = catalogs.equipos.get(itemRef);
          const cant = parseAmount(row[4]?.v) ?? parseAmount(row[4]?.w) ?? 0;
          if (e && cant) cur.totalEq += cant * e.precio * (e.cop || 1);
        } else if (section === 'mo') {
          const mo = catalogs.manoObra.get(itemRef);
          const cant = parseAmount(row[3]?.v) ?? parseAmount(row[3]?.w) ?? 0;
          if (mo && cant) {
            cur.totalJornal += cant * mo.jornal;
            cur.totalBono += cant * mo.bono;
          }
        }
      }
      if (cur) { finalizeApu(cur); cur = null; }
    }

    if (apus.size === 0) return null;

    let subtotal = 0;
    let ivaPct = 16;
    for (const a of apus.values()) {
      subtotal += a.totalSinIva;
      ivaPct = a.ivaPct;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    const iva = Math.round(subtotal * (ivaPct / 100) * 100) / 100;
    const total = Math.round((subtotal + iva) * 100) / 100;

    // Populate blank/zero/error formula cells in PRESUPUESTO sheet for clean Excel preview
    const partidasList = [];
    for (const a of apus.values()) {
      partidasList.push({
        partNo: a.partNo,
        codigo: a.codigo,
        desc: a.desc,
        unidad: a.unidad,
        cantidad: a.cantidad,
        pu: a.puSinIva,
        total: a.totalSinIva,
      });
    }

    if (presEntry) {
      const pRows = presEntry.sheet.rows;
      const range = findPresupuestoRange(pRows);
      let totalColIdx = 7;
      for (let r = range.start; r <= range.end; r++) {
        if (isPartidaTableHeaderRow(pRows[r])) {
          const hdr = pRows[r] || [];
          for (let c = 0; c < hdr.length; c++) {
            const t = stripAccents(hdr[c]?.w || hdr[c]?.v || '');
            if (t.includes('total')) totalColIdx = c;
          }
          break;
        }
      }

      const isBlankOrError = (cell) => {
        if (!cell) return true;
        const s = String(cell.w ?? cell.v ?? '').trim();
        return s === '' || s === '0' || s === '0.00' || s === '0,00' || /^#(REF|NAME|VALUE|N\/A|DIV\/0)/.test(s);
      };

      for (let r = range.start; r <= range.end; r++) {
        const row = pRows[r];
        if (!row) continue;
        const refCode = String(row[0]?.w || row[0]?.v || '').trim();
        if (refCode && apus.has(refCode)) {
          const a = apus.get(refCode);
          const ensure = (idx, val, formatted) => {
            if (isBlankOrError(row[idx])) {
              row[idx] = { v: val, w: formatted !== undefined ? formatted : String(val), t: typeof val === 'number' ? 'n' : 's' };
            }
          };
          ensure(1, a.partNo);
          ensure(2, a.codigo);
          ensure(3, a.desc);
          ensure(4, a.unidad);
          ensure(5, a.cantidad);
          ensure(6, a.puSinIva, a.puSinIva.toLocaleString('es-VE', { minimumFractionDigits: 2 }));
          ensure(totalColIdx, a.totalSinIva, a.totalSinIva.toLocaleString('es-VE', { minimumFractionDigits: 2 }));
        } else {
          const normRow = rowTextList(row).map(stripAccents).join(' ');
          if (normRow.includes('subtotal bs') || normRow === 'subtotal') {
            if (isBlankOrError(row[totalColIdx])) {
              row[totalColIdx] = { v: subtotal, w: subtotal.toLocaleString('es-VE', { minimumFractionDigits: 2 }), t: 'n' };
            }
          } else if (normRow.includes('iva 16') || normRow.startsWith('iva ')) {
            if (isBlankOrError(row[totalColIdx])) {
              row[totalColIdx] = { v: iva, w: iva.toLocaleString('es-VE', { minimumFractionDigits: 2 }), t: 'n' };
            }
          } else if (normRow.includes('otros impuestos')) {
            if (isBlankOrError(row[totalColIdx])) {
              row[totalColIdx] = { v: 0, w: '0,00', t: 'n' };
            }
          } else if (normRow.includes('total presupuesto')) {
            if (isBlankOrError(row[totalColIdx])) {
              row[totalColIdx] = { v: total, w: total.toLocaleString('es-VE', { minimumFractionDigits: 2 }), t: 'n' };
            }
          }
        }
      }
    }

    return { subtotal, iva, total, apuCount: apus.size, partidasList };
  }

  // --- Field Rules & Non-Overlapping Extraction ---

  const FIELD_RULES = {
    codigo: {
      labels: ['codigo presupuesto', 'presupuesto n', 'cotizacion n', 'nro presupuesto', 'n presupuesto', 'no presupuesto', 'numero presupuesto', 'id presupuesto', 'codigo', 'cod', 'folio', 'referencia', 'ref', 'id'],
    },
    obra: {
      labels: ['obra', 'proyecto', 'nombre presupuesto', 'nombre'],
    },
    cliente: {
      labels: ['contratante', 'cliente', 'razon social', 'empresa', 'ente', 'para', 'atencion'],
    },
    ubicacion: {
      labels: ['ubicacion', 'direccion', 'lugar', 'localidad'],
    },
    fecha: {
      labels: ['fecha emision', 'fecha presupuesto', 'fecha', 'date', 'elaborado el'],
    },
    estado: {
      labels: ['estado', 'estatus', 'status', 'aprobacion', 'resultado', 'decision', 'condicion'],
    },
    monto: {
      labels: ['total presupuesto bs', 'total presupuesto', 'total general', 'gran total', 'monto total', 'total a pagar', 'total neto', 'total bs', 'total', 'monto', 'importe'],
    },
    vendedor: {
      labels: ['vendedor', 'asesor comercial', 'asesor', 'ejecutivo', 'comercial', 'representante', 'elaborado por', 'atendido por', 'responsable'],
    },
  };

  function matchLabel(text, labelList) {
    const norm = stripAccents(text).replace(/[:#°º.]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!norm || norm.length > 65) return -1;
    for (let i = 0; i < labelList.length; i++) {
      const kw = labelList[i];
      if (norm === kw) return i;
      if (norm.startsWith(kw + ' ') || norm.endsWith(' ' + kw)) return i + 0.5;
    }
    return -1;
  }

  function extractInlineLines(text, labelList) {
    const lines = String(text || '').split(/\r?\n/);
    let bestMatch = null;
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const left = line.slice(0, idx).trim();
      const right = line.slice(idx + 1).trim();
      if (!right) continue;
      const score = matchLabel(left, labelList);
      if (score >= 0 && (!bestMatch || score < bestMatch.score)) {
        bestMatch = { value: right, score };
      }
    }
    return bestMatch;
  }

  function findNeighborValue(rows, r, c, expectType) {
    const row = rows[r] || [];
    for (let dc = 1; dc <= 4; dc++) {
      const cell = row[c + dc];
      if (cell && String(cell.w || cell.v).trim() !== '') {
        if (expectType === 'monto' && parseAmount(cell.v) === null && parseAmount(cell.w) === null) continue;
        return { cell, r, c: c + dc };
      }
    }
    for (let dr = 1; dr <= 2; dr++) {
      const belowRow = rows[r + dr];
      if (!belowRow) continue;
      const cell = belowRow[c];
      if (cell && String(cell.w || cell.v).trim() !== '') {
        if (expectType === 'monto' && parseAmount(cell.v) === null && parseAmount(cell.w) === null) continue;
        return { cell, r: r + dr, c };
      }
    }
    return null;
  }

  function isPartidaTableHeaderRow(row) {
    const texts = rowTextList(row).map(stripAccents);
    return (
      (texts.includes('part no.') || texts.includes('part no') || texts.includes('codigo')) &&
      texts.some((t) => t.includes('descripcion')) &&
      texts.some((t) => t.includes('unidad') || t.includes('cantidad'))
    );
  }

  function scanRowsForFields(sheetName, rows, startRow, endRow, allowedFields, best, options = {}) {
    let tableHeaderRow = -1;
    if (options.stopCodigoAtTableHeader) {
      for (let r = startRow; r <= endRow; r++) {
        if (isPartidaTableHeaderRow(rows[r])) {
          tableHeaderRow = r;
          break;
        }
      }
    }

    for (let r = startRow; r <= endRow; r++) {
      const row = rows[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (!cell) continue;
        const text = String(cell.w || cell.v || '').trim();
        if (!text) continue;

        for (const field of allowedFields) {
          if (field === 'codigo' && tableHeaderRow !== -1 && r >= tableHeaderRow) continue;

          const rule = FIELD_RULES[field];
          if (!rule) continue;

          const inline = extractInlineLines(text, rule.labels);
          if (inline) {
            const val = applyCellValueToField(field, { v: inline.value, w: inline.value });
            if (isValidFieldValue(field, val)) {
              const score = inline.score + (options.priorityOffset || 0);
              if (!best[field] || score < best[field].score) {
                best[field] = {
                  val,
                  score,
                  sheet: sheetName,
                  addr: `${colIndexToLetter(c)}${r + 1}`,
                };
              }
            }
            continue;
          }

          const labelScore = matchLabel(text, rule.labels);
          if (labelScore >= 0) {
            const neighbor = findNeighborValue(rows, r, c, field);
            if (neighbor) {
              const val = applyCellValueToField(field, neighbor.cell);
              if (isValidFieldValue(field, val)) {
                const tieBreak = field === 'monto' ? -neighbor.r * 0.0001 : neighbor.r * 0.0001;
                const totalScore = labelScore + (options.priorityOffset || 0) + tieBreak;
                if (!best[field] || totalScore < best[field].score) {
                  best[field] = {
                    val,
                    score: totalScore,
                    sheet: sheetName,
                    addr: `${colIndexToLetter(neighbor.c)}${neighbor.r + 1}`,
                  };
                }
              }
            }
          }
        }
      }
    }
  }

  function extractPresupuestoMetrics(rows, startRow, endRow) {
    let tableStart = -1;
    let subtotal = null;
    let iva = null;
    let moneda = '';
    const capitulos = [];
    const partidasList = [];
    let partidasCount = 0;

    for (let r = startRow; r <= endRow; r++) {
      const row = rows[r];
      if (!row) continue;
      const texts = rowTextList(row);
      const normTexts = texts.map(stripAccents);

      if (!moneda) {
        if (normTexts.some((t) => /\bbs\.?\b/.test(t))) moneda = 'Bs.';
        else if (normTexts.some((t) => /\$|\busd\b/.test(t))) moneda = 'USD';
      }

      if (tableStart === -1 && isPartidaTableHeaderRow(row)) {
        tableStart = r + 1;
        continue;
      }

      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (!cell) continue;
        const norm = stripAccents(cell.w || cell.v);
        if (norm.startsWith('subtotal')) {
          const n = findNeighborValue(rows, r, c, 'monto');
          if (n) subtotal = parseAmount(n.cell.v) ?? parseAmount(n.cell.w);
        } else if (norm.startsWith('iva') || norm.includes('impuesto (i.v.a.)')) {
          const n = findNeighborValue(rows, r, c, 'monto');
          if (n) iva = parseAmount(n.cell.v) ?? parseAmount(n.cell.w);
        }
      }

      if (tableStart !== -1 && r >= tableStart) {
        const joined = normTexts.join(' ');
        if (joined.includes('subtotal bs') || joined.includes('total presupuesto')) {
          tableStart = -2;
          continue;
        }
        const col0 = row[0] ? String(row[0].w || row[0].v || '').trim() : '';
        const col1 = row[1] ? String(row[1].w || row[1].v || '').trim() : '';
        const col2 = row[2] ? String(row[2].w || row[2].v || '').trim() : '';
        const col3 = row[3] ? String(row[3].w || row[3].v || '').trim() : '';
        const col4 = row[4] ? String(row[4].w || row[4].v || '').trim() : '';
        const col5 = row[5] ? (parseAmount(row[5].v) ?? parseAmount(row[5].w)) : null;
        const col6 = row[6] ? (parseAmount(row[6].v) ?? parseAmount(row[6].w)) : null;
        const col7 = row[7] ? (parseAmount(row[7].v) ?? parseAmount(row[7].w)) : null;
        if (!col0 && col1 && !col2 && !/^\d+$/.test(col1)) {
          capitulos.push(col1);
        } else if (col0 || /^\d+$/.test(col1)) {
          partidasCount++;
          if (col3 || col7 != null) {
            partidasList.push({
              partNo: col1 || String(partidasCount),
              codigo: col2 || col0,
              desc: col3,
              unidad: col4,
              cantidad: col5,
              pu: col6,
              total: col7,
            });
          }
        }
      }
    }

    return { subtotal, iva, moneda: moneda || 'Bs.', capitulos, partidasCount, partidasList };
  }

  function countCatalogRows(rows) {
    let start = -1;
    let count = 0;
    for (let r = 0; r < rows.length; r++) {
      const texts = rowTextList(rows[r]).map(stripAccents);
      if (start === -1) {
        if (texts.includes('referencia') && texts.some((t) => t.includes('descripcion'))) {
          start = r + 1;
        }
        continue;
      }
      if (texts.includes('equipos') || texts.includes('mano de obra') || texts.includes('analisis de precio unitario')) {
        break;
      }
      if (texts.length >= 2) count++;
    }
    return count;
  }

  function countStackedCatalogs(rows) {
    let materiales = 0, equipos = 0, manoObra = 0;
    let mode = '';
    for (let r = 0; r < rows.length; r++) {
      const texts = rowTextList(rows[r]).map(stripAccents);
      if (texts.length === 0) continue;
      if (texts.length === 1 && texts[0] === 'materiales') { mode = 'mat_wait'; continue; }
      if (texts.length === 1 && texts[0] === 'equipos') { mode = 'eq_wait'; continue; }
      if (texts.length === 1 && texts[0] === 'mano de obra') { mode = 'mo_wait'; continue; }
      if (texts.some((t) => t.includes('analisis de precio unitario')) || texts.includes('presupuesto')) {
        mode = '';
        continue;
      }
      if (mode.endsWith('_wait') && texts.includes('referencia')) {
        mode = mode.replace('_wait', '');
        continue;
      }
      if (mode === 'mat' && texts.length >= 2) materiales++;
      else if (mode === 'eq' && texts.length >= 2) equipos++;
      else if (mode === 'mo' && texts.length >= 2) manoObra++;
    }
    return { materiales, equipos, manoObra };
  }

  function extractBudgetData(sheets, fileName, savedTemplate) {
    const result = {
      codigo: '',
      // Budget name ALWAYS comes from the Excel file name
      nombre: fileNameToBudgetName(fileName),
      obra: '',
      cliente: '',
      ubicacion: '',
      fecha: '',
      estado: 'cancelado',
      motivo: '',
      monto: null,
      moneda: 'Bs.',
      vendedor: '',
      cellMap: {},
      mainSheetName: sheets[0]?.name || '',
      mainStartRow: 0,
      integrity: sheets.integrity ? { ...sheets.integrity } : {
        totalSheets: sheets.length,
        totalRows: sheets.reduce((s, sh) => s + (sh.rows ? sh.rows.length : 0), 0),
        totalCells: 0,
        uncachedFormulas: 0,
        computedFallback: false,
      },
      metrics: {
        subtotal: null,
        iva: null,
        partidas: 0,
        partidasList: [],
        capitulos: [],
        materiales: 0,
        equipos: 0,
        manoObra: 0,
      },
    };

    const classified = sheets.map((s) => ({ sheet: s, kind: classifySheet(s) }));
    const presEntry = classified.find((x) => x.kind === 'presupuesto' || x.kind === 'stacked');
    const apuEntries = classified.filter((x) => x.kind === 'apu');
    const apuEntry = apuEntries[0] || null;
    const hasStructuredWorkbook = Boolean(presEntry || apuEntry);

    if (presEntry) {
      result.mainSheetName = presEntry.sheet.name;
      result.mainStartRow = findPresupuestoRange(presEntry.sheet.rows).start;
    }

    // 1. Apply saved cell template first if present
    if (savedTemplate && typeof savedTemplate === 'object') {
      for (const field of Object.keys(FIELD_LABELS)) {
        const ref = savedTemplate[field];
        if (!ref || !ref.addr) continue;
        const cell = getCellFromSheets(sheets, ref.sheet, ref.addr);
        if (!cell) continue;
        const applied = applyCellValueToField(field, cell);
        if (applied !== '' && applied !== null) {
          result[field] = applied;
          result.cellMap[field] = {
            sheet: sheets.find((s) => s.name === ref.sheet)?.name || sheets[0]?.name || '',
            addr: ref.addr,
          };
        }
      }
    }

    const best = {};
    const missing = (fields) => fields.filter((f) => !result.cellMap[f]);

    if (hasStructuredWorkbook) {
      if (presEntry) {
        const range = findPresupuestoRange(presEntry.sheet.rows);
        scanRowsForFields(
          presEntry.sheet.name,
          presEntry.sheet.rows,
          range.start,
          range.end,
          missing(['codigo', 'obra', 'cliente', 'ubicacion', 'fecha', 'estado', 'monto', 'vendedor']),
          best,
          { priorityOffset: 0, stopCodigoAtTableHeader: true }
        );
        const pm = extractPresupuestoMetrics(presEntry.sheet.rows, range.start, range.end);
        result.metrics.subtotal = pm.subtotal;
        result.metrics.iva = pm.iva;
        result.metrics.partidas = pm.partidasCount;
        result.metrics.partidasList = pm.partidasList;
        result.metrics.capitulos = pm.capitulos;
        result.moneda = pm.moneda;
      }

      const apuSource = apuEntry || (presEntry && presEntry.kind === 'stacked' ? presEntry : null);
      if (apuSource) {
        const apuEnd = Math.min(
          apuSource.sheet.rows.length - 1,
          presEntry && presEntry.kind === 'stacked' ? findPresupuestoRange(apuSource.sheet.rows).start : 120
        );
        scanRowsForFields(
          apuSource.sheet.name,
          apuSource.sheet.rows,
          0,
          apuEnd,
          missing(['obra', 'cliente', 'fecha', 'vendedor']),
          best,
          { priorityOffset: 50 }
        );
      }

      if (presEntry && presEntry.kind === 'stacked') {
        const counts = countStackedCatalogs(presEntry.sheet.rows);
        result.metrics.materiales = counts.materiales;
        result.metrics.equipos = counts.equipos;
        result.metrics.manoObra = counts.manoObra;
      } else {
        const mat = classified.find((x) => x.kind === 'materiales');
        const eq = classified.find((x) => x.kind === 'equipos');
        const mo = classified.find((x) => x.kind === 'mano_obra');
        if (mat) result.metrics.materiales = countCatalogRows(mat.sheet.rows);
        if (eq) result.metrics.equipos = countCatalogRows(eq.sheet.rows);
        if (mo) result.metrics.manoObra = countCatalogRows(mo.sheet.rows);
      }
    } else {
      for (const s of sheets) {
        scanRowsForFields(
          s.name,
          s.rows,
          0,
          s.rows.length - 1,
          missing(['codigo', 'obra', 'cliente', 'ubicacion', 'fecha', 'estado', 'monto', 'vendedor']),
          best,
          { priorityOffset: 0, stopCodigoAtTableHeader: true }
        );
        const pm = extractPresupuestoMetrics(s.rows, 0, s.rows.length - 1);
        if (pm.moneda) result.moneda = pm.moneda;
        if (pm.subtotal != null && result.metrics.subtotal == null) result.metrics.subtotal = pm.subtotal;
        if (pm.iva != null && result.metrics.iva == null) result.metrics.iva = pm.iva;
      }
    }

    for (const field of Object.keys(best)) {
      result[field] = best[field].val;
      result.cellMap[field] = { sheet: best[field].sheet, addr: best[field].addr };
    }

    // If MAPREX workbook had uncached formulas (monto null or 0), compute from catalogs + APUs
    if (hasStructuredWorkbook && (result.monto == null || result.monto === 0)) {
      const computed = computeMaprexTotalsIfMissing(classified, presEntry, apuEntries);
      if (computed) {
        result.monto = computed.total;
        result.metrics.subtotal = computed.subtotal;
        result.metrics.iva = computed.iva;
        if (!result.metrics.partidas) result.metrics.partidas = computed.apuCount;
        if (computed.partidasList && computed.partidasList.length > 0) {
          result.metrics.partidasList = computed.partidasList;
        }
        result.integrity.computedFallback = true;
      }
    }

    // Fallback status detection from filename or standalone status cell on main sheet
    if (!result.cellMap.estado) {
      const fromFile = normalizeStatus(fileName);
      if (fromFile === 'aprobado' || fromFile === 'rechazado') {
        result.estado = fromFile;
      } else {
        const targetSheet = sheets.find((s) => s.name === result.mainSheetName) || sheets[0];
        if (targetSheet) {
          outer: for (let r = 0; r < Math.min(targetSheet.rows.length, 200); r++) {
            for (let c = 0; c < targetSheet.rows[r].length; c++) {
              const cell = targetSheet.rows[r][c];
              if (!cell) continue;
              const s = stripAccents(cell.w || cell.v);
              if (s === 'aprobado' || s === 'aprobada' || s === 'rechazado' || s === 'rechazada' || s === 'negado' || s === 'negada' || s === 'cancelado' || s === 'cancelada') {
                result.estado = normalizeStatus(s);
                result.cellMap.estado = { sheet: targetSheet.name, addr: `${colIndexToLetter(c)}${r + 1}` };
                break outer;
              }
            }
          }
        }
      }
    }

    return result;
  }

  function applyCellValueToField(field, cell) {
    const rawW = cell && cell.w !== undefined ? String(cell.w).trim() : '';
    const rawV = cell && cell.v !== undefined ? cell.v : '';
    if (field === 'monto') {
      const p = parseAmount(rawV);
      return p !== null ? p : parseAmount(rawW);
    }
    if (field === 'fecha') {
      return parseDateISO(rawV) || parseDateISO(rawW);
    }
    if (field === 'estado') {
      return normalizeStatus(rawW || rawV);
    }
    return rawW || String(rawV || '').trim();
  }

  function isValidFieldValue(field, val) {
    if (field === 'monto') return typeof val === 'number' && Number.isFinite(val);
    if (field === 'fecha') return /^\d{4}-\d{2}-\d{2}$/.test(val);
    if (field === 'estado') return val === 'aprobado' || val === 'rechazado' || val === 'cancelado';
    return typeof val === 'string' && val.trim().length > 0;
  }

  const ParserAPI = {
    fileNameToBudgetName,
    normalizeStatus,
    parseAmount,
    parseDateISO,
    lookupBcvRate,
    classifySheet,
    workbookToSheets,
    extractBudgetData,
    applyCellValueToField,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ParserAPI;
    return;
  }

  // --- Storage Layer (MongoDB API when running via server.js, IndexedDB fallback) ---

  let useMongoApi = false;
  let mongoDbName = '';

  async function detectStorageBackend() {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') {
      useMongoApi = false;
      return;
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          useMongoApi = true;
          mongoDbName = data.db || 'lector_propuestas';
          return;
        }
      }
    } catch (_err) {
      // Fall back to IndexedDB
    }
    useMongoApi = false;
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_BUDGETS)) {
          db.createObjectStore(STORE_BUDGETS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGetAll(storeName) {
    if (useMongoApi && storeName === STORE_BUDGETS) {
      const res = await fetch('/api/budgets', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbLoadSheets(budgetId) {
    if (!useMongoApi) return null;
    const res = await fetch(`/api/budgets/${encodeURIComponent(budgetId)}/sheets`, { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.sheets) ? data.sheets : [];
  }

  async function dbPut(storeName, value) {
    if (useMongoApi) {
      if (storeName === STORE_BUDGETS) {
        const res = await fetch(`/api/budgets/${encodeURIComponent(value.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(value),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      }
      if (storeName === STORE_SETTINGS) {
        const res = await fetch(`/api/settings/${encodeURIComponent(value.key)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: value.value }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      }
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbDelete(storeName, key) {
    if (useMongoApi && storeName === STORE_BUDGETS) {
      const res = await fetch(`/api/budgets/${encodeURIComponent(key)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGet(storeName, key) {
    if (useMongoApi && storeName === STORE_SETTINGS) {
      const res = await fetch(`/api/settings/${encodeURIComponent(key)}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  // --- App State ---

  const state = {
    budgets: [],
    savedTemplate: null,
    bcvHistory: [],
    bcvUpdatedAt: 0,
    activeView: 'list',
    filterStatus: 'todos',
    filterSeller: '',
    search: '',
    sort: 'added_desc',
    activeId: null,
    activeSheetIndex: 0,
    excelPage: 0,
    pickingField: null,
    draftCellMap: {},
  };

  // --- DOM Refs ---

  const $ = (id) => document.getElementById(id);

  const els = {
    fileInput: $('file-input'),
    backupInput: $('backup-input'),
    btnUpload: $('btn-upload'),
    btnSyncBcv: $('btn-sync-bcv'),
    btnExportXlsx: $('btn-export-xlsx'),
    btnBackupExport: $('btn-backup-export'),
    btnBackupImport: $('btn-backup-import'),
    viewList: $('view-list'),
    viewMetrics: $('view-metrics'),
    dropzone: $('dropzone'),
    searchInput: $('search-input'),
    sellerFilter: $('seller-filter'),
    sortSelect: $('sort-select'),
    tbody: $('budget-tbody'),
    tableCount: $('table-count'),
    dbStatusBadge: $('db-status-badge'),
    bcvStatusBadge: $('bcv-status-badge'),
    templateBadge: $('template-badge'),
    kpiTotalCount: $('kpi-total-count'),
    kpiTotalAmount: $('kpi-total-amount'),
    kpiApprovedCount: $('kpi-approved-count'),
    kpiApprovedAmount: $('kpi-approved-amount'),
    kpiRejectedCount: $('kpi-rejected-count'),
    kpiRejectedAmount: $('kpi-rejected-amount'),
    kpiCanceledCount: $('kpi-canceled-count'),
    kpiCanceledAmount: $('kpi-canceled-amount'),
    metricsApprovalRate: $('metrics-approval-rate'),
    statusBar: $('status-bar'),
    statusLegend: $('status-legend'),
    metricsSellerCount: $('metrics-seller-count'),
    metricsSellerTbody: $('metrics-seller-tbody'),
    metricsClientCount: $('metrics-client-count'),
    metricsClientTbody: $('metrics-client-tbody'),
    modal: $('detail-modal'),
    modalTitle: $('modal-title'),
    modalSubtitle: $('modal-subtitle'),
    modalStatusBadge: $('modal-status-badge'),
    modalClose: $('modal-close'),
    modalExcelMetrics: $('modal-excel-metrics'),
    modalIntegrityBanner: $('modal-integrity-banner'),
    tabSummary: $('tab-summary'),
    tabExcel: $('tab-excel'),
    budgetForm: $('budget-form'),
    motivoWrapper: $('motivo-wrapper'),
    bcvDateTag: $('bcv-date-tag'),
    btnFetchBcvOne: $('btn-fetch-bcv-one'),
    breakdown: $('f-breakdown'),
    partidasSection: $('partidas-section'),
    partidasCountLabel: $('partidas-count-label'),
    partidasTbody: $('partidas-tbody'),
    btnSaveTemplate: $('btn-save-template'),
    btnRedetect: $('btn-redetect'),
    btnDeleteRecord: $('btn-delete-record'),
    pickerBanner: $('picker-banner'),
    pickerFieldName: $('picker-field-name'),
    pickerCancel: $('picker-cancel'),
    sheetTabs: $('sheet-tabs'),
    excelSearch: $('excel-search'),
    cellReadout: $('cell-readout'),
    excelPager: $('excel-pager'),
    excelPrevPage: $('excel-prev-page'),
    excelNextPage: $('excel-next-page'),
    excelPageInfo: $('excel-page-info'),
    excelGridWrap: $('excel-grid-wrap'),
    toast: $('toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3500);
  }

  function formatMoney(amount, currency) {
    const n = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
    const formatted = n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return currency === 'USD' ? `$${formatted}` : `${currency || 'Bs.'} ${formatted}`;
  }

  function formatBcvRate(rate) {
    if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—';
    return `Bs. ${rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  }

  function formatMixedTotals(list) {
    const byCur = {};
    for (const b of list) {
      if (typeof b.monto !== 'number' || !Number.isFinite(b.monto)) continue;
      const cur = b.moneda || 'Bs.';
      byCur[cur] = (byCur[cur] || 0) + b.monto;
    }
    const keys = Object.keys(byCur);
    if (keys.length === 0) return 'Bs. 0,00';
    return keys.map((cur) => formatMoney(byCur[cur], cur)).join(' · ');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return `b_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // --- BCV Sync & Cache ---

  function renderBcvBadge(errorMsg) {
    if (errorMsg) {
      els.bcvStatusBadge.textContent = `BCV: ${errorMsg}`;
      els.bcvStatusBadge.classList.add('bcv-warn');
      return;
    }
    if (state.bcvHistory.length === 0) {
      els.bcvStatusBadge.textContent = 'BCV: sin datos (clic en Sync BCV)';
      els.bcvStatusBadge.classList.add('bcv-warn');
      return;
    }
    const latest = state.bcvHistory[state.bcvHistory.length - 1];
    els.bcvStatusBadge.textContent = `BCV (${latest.fecha}): ${formatBcvRate(latest.promedio)}`;
    els.bcvStatusBadge.classList.remove('bcv-warn');
  }

  async function syncBcvHistory(force = false) {
    const fresh = !force && state.bcvHistory.length > 0 && (Date.now() - state.bcvUpdatedAt) < BCV_CACHE_TTL_MS;
    if (fresh) {
      renderBcvBadge();
      return true;
    }
    els.bcvStatusBadge.textContent = 'BCV: consultando...';
    try {
      const res = await fetch(BCV_API_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) throw new Error('Respuesta vacía');
      data.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      state.bcvHistory = data;
      state.bcvUpdatedAt = Date.now();
      await dbPut(STORE_SETTINGS, {
        key: BCV_CACHE_KEY,
        value: { history: data, updatedAt: state.bcvUpdatedAt },
      });

      // Backfill any existing budgets that have a fecha and missing tasaBcv
      let updatedCount = 0;
      for (const b of state.budgets) {
        if (b.fecha && (b.tasaBcv == null || force)) {
          const hit = lookupBcvRate(state.bcvHistory, b.fecha);
          if (hit) {
            b.tasaBcv = hit.rate;
            b.tasaBcvFecha = hit.date;
            await dbPut(STORE_BUDGETS, b);
            updatedCount++;
          }
        }
      }
      renderBcvBadge();
      if (updatedCount > 0) renderAll();
      if (force) showToast(`BCV actualizado (${data.length} días). ${updatedCount} presupuesto(s) actualizados.`);
      return true;
    } catch (err) {
      console.warn('No se pudo conectar al BCV:', err);
      renderBcvBadge(state.bcvHistory.length ? 'usando caché local' : 'sin conexión');
      if (force) showToast('No se pudo consultar la API del BCV. Verifica tu conexión.');
      return false;
    }
  }

  // --- Filtering & Rendering ---

  function getFilteredBudgets() {
    const q = stripAccents(state.search);
    const list = state.budgets.filter((b) => {
      if (state.filterStatus !== 'todos' && b.estado !== state.filterStatus) return false;
      if (state.filterSeller && (b.vendedor || '') !== state.filterSeller) return false;
      if (q) {
        const hay = stripAccents(`${b.codigo} ${b.nombre} ${b.obra} ${b.cliente} ${b.ubicacion} ${b.vendedor} ${b.motivo} ${b.fileName} ${b.notas}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.sort) {
        case 'date_desc': return (b.fecha || '').localeCompare(a.fecha || '');
        case 'date_asc': return (a.fecha || '').localeCompare(b.fecha || '');
        case 'amount_desc': return (b.monto || 0) - (a.monto || 0);
        case 'amount_asc': return (a.monto || 0) - (b.monto || 0);
        case 'name_asc': return (a.nombre || '').localeCompare(b.nombre || '', 'es');
        case 'added_desc':
        default:
          return (b.addedAt || 0) - (a.addedAt || 0);
      }
    });
    return list;
  }

  function renderKPIs() {
    const approved = state.budgets.filter((b) => b.estado === 'aprobado');
    const rejected = state.budgets.filter((b) => b.estado === 'rechazado');
    const canceled = state.budgets.filter((b) => b.estado === 'cancelado');

    els.kpiTotalCount.textContent = state.budgets.length;
    els.kpiTotalAmount.textContent = formatMixedTotals(state.budgets);
    els.kpiApprovedCount.textContent = approved.length;
    els.kpiApprovedAmount.textContent = formatMixedTotals(approved);
    els.kpiRejectedCount.textContent = rejected.length;
    els.kpiRejectedAmount.textContent = formatMixedTotals(rejected);
    els.kpiCanceledCount.textContent = canceled.length;
    els.kpiCanceledAmount.textContent = formatMixedTotals(canceled);
  }

  function renderMetricsView() {
    const total = state.budgets.length;
    const approved = state.budgets.filter((b) => b.estado === 'aprobado').length;
    const rejected = state.budgets.filter((b) => b.estado === 'rechazado').length;
    const canceled = state.budgets.filter((b) => b.estado === 'cancelado').length;
    const rate = total > 0 ? Math.round((approved / total) * 100) : 0;

    els.metricsApprovalRate.textContent = `Tasa de aprobación: ${rate}%`;

    if (total === 0) {
      els.statusBar.innerHTML = '';
      els.statusLegend.innerHTML = '<span class="muted">Sin presupuestos cargados.</span>';
    } else {
      const pApp = (approved / total) * 100;
      const pRej = (rejected / total) * 100;
      const pCan = (canceled / total) * 100;
      els.statusBar.innerHTML = `
        <div class="bar-seg-approved" style="width:${pApp}%"></div>
        <div class="bar-seg-rejected" style="width:${pRej}%"></div>
        <div class="bar-seg-canceled" style="width:${pCan}%"></div>
      `;
      els.statusLegend.innerHTML = `
        <span class="legend-item"><span class="legend-dot bar-seg-approved"></span>Aprobados: <strong>${approved}</strong> (${Math.round(pApp)}%)</span>
        <span class="legend-item"><span class="legend-dot bar-seg-rejected"></span>Rechazados: <strong>${rejected}</strong> (${Math.round(pRej)}%)</span>
        <span class="legend-item"><span class="legend-dot bar-seg-canceled"></span>Cancelados: <strong>${canceled}</strong> (${Math.round(pCan)}%)</span>
      `;
    }

    const bySeller = new Map();
    for (const b of state.budgets) {
      const key = (b.vendedor || '').trim() || 'Sin asignar';
      if (!bySeller.has(key)) bySeller.set(key, { name: key, list: [], app: 0, rej: 0, can: 0 });
      const g = bySeller.get(key);
      g.list.push(b);
      if (b.estado === 'aprobado') g.app++;
      else if (b.estado === 'rechazado') g.rej++;
      else g.can++;
    }
    const sellerRows = [...bySeller.values()].sort((a, b) => b.list.length - a.list.length);
    els.metricsSellerCount.textContent = `${sellerRows.length} vendedor(es)`;
    els.metricsSellerTbody.innerHTML = sellerRows.length === 0
      ? '<tr class="empty-row"><td colspan="7">Sin datos</td></tr>'
      : sellerRows.map((g) => {
          const pct = g.list.length > 0 ? `${Math.round((g.app / g.list.length) * 100)}%` : '—';
          return `
            <tr>
              <td>${escapeHtml(g.name)}</td>
              <td class="num">${g.list.length}</td>
              <td class="num">${g.app}</td>
              <td class="num">${g.rej}</td>
              <td class="num">${g.can}</td>
              <td class="num">${pct}</td>
              <td class="num">${escapeHtml(formatMixedTotals(g.list))}</td>
            </tr>`;
        }).join('');

    const byClient = new Map();
    for (const b of state.budgets) {
      const key = (b.cliente || '').trim() || 'Sin contratante';
      if (!byClient.has(key)) byClient.set(key, { name: key, list: [], app: 0, partidas: 0 });
      const g = byClient.get(key);
      g.list.push(b);
      if (b.estado === 'aprobado') g.app++;
      g.partidas += b.metrics?.partidas || 0;
    }
    const clientRows = [...byClient.values()].sort((a, b) => b.list.length - a.list.length);
    els.metricsClientCount.textContent = `${clientRows.length} contratante(s)`;
    els.metricsClientTbody.innerHTML = clientRows.length === 0
      ? '<tr class="empty-row"><td colspan="5">Sin datos</td></tr>'
      : clientRows.map((g) => `
          <tr>
            <td class="cell-ellipsis-sm" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</td>
            <td class="num">${g.list.length}</td>
            <td class="num">${g.app}</td>
            <td class="num">${g.partidas}</td>
            <td class="num">${escapeHtml(formatMixedTotals(g.list))}</td>
          </tr>`).join('');
  }

  function renderSellerFilter() {
    const sellers = [...new Set(state.budgets.map((b) => (b.vendedor || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const current = state.filterSeller;
    els.sellerFilter.innerHTML = '<option value="">Todos los vendedores</option>' +
      sellers.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    if (sellers.includes(current)) {
      els.sellerFilter.value = current;
    } else {
      state.filterSeller = '';
    }
  }

  function renderTemplateBadge() {
    if (state.savedTemplate && Object.keys(state.savedTemplate).length > 0) {
      const summary = Object.entries(state.savedTemplate)
        .map(([k, v]) => `${k}:${v.addr}`)
        .join(', ');
      els.templateBadge.textContent = `Plantilla activa (${summary})`;
      els.templateBadge.classList.remove('hidden');
    } else {
      els.templateBadge.classList.add('hidden');
    }
  }

  function renderTable() {
    const rows = getFilteredBudgets();
    els.tableCount.textContent = `${rows.length} de ${state.budgets.length} presupuestos`;

    if (rows.length === 0) {
      els.tbody.innerHTML = `
        <tr class="empty-row">
          <td colspan="10">${state.budgets.length === 0
            ? 'No hay presupuestos cargados aún. Sube uno o varios archivos Excel para comenzar.'
            : 'Ningún presupuesto coincide con los filtros actuales.'}</td>
        </tr>`;
      return;
    }

    els.tbody.innerHTML = rows.map((b) => {
      const bcvTitle = b.tasaBcvFecha
        ? `Tasa BCV del ${b.tasaBcvFecha}${b.fecha && b.tasaBcvFecha !== b.fecha ? ' (día hábil anterior)' : ''}`
        : 'Sin fecha o sin conexión BCV';
      const showMotivo = (b.estado === 'rechazado' || b.estado === 'cancelado') && b.motivo;
      return `
      <tr data-id="${escapeHtml(b.id)}">
        <td><strong>${escapeHtml(b.codigo || '—')}</strong></td>
        <td class="cell-ellipsis" title="${escapeHtml(b.nombre || b.fileName)}${b.obra ? ' — ' + escapeHtml(b.obra) : ''}">
          ${escapeHtml(b.nombre || 'Sin nombre')}
        </td>
        <td class="cell-ellipsis-sm" title="${escapeHtml(b.cliente || '')}">${escapeHtml(b.cliente || '—')}</td>
        <td>${escapeHtml(b.fecha || '—')}</td>
        <td class="num" title="${escapeHtml(bcvTitle)}">${escapeHtml(formatBcvRate(b.tasaBcv))}</td>
        <td>
          <span class="status-badge status-${escapeHtml(b.estado)}">${escapeHtml(b.estado)}</span>
          ${showMotivo ? `<span class="motivo-preview" title="${escapeHtml(b.motivo)}">${escapeHtml(b.motivo)}</span>` : ''}
        </td>
        <td class="num">${b.monto != null ? escapeHtml(formatMoney(b.monto, b.moneda)) : '<span class="muted">Sin monto</span>'}</td>
        <td class="cell-ellipsis-sm" title="${escapeHtml(b.vendedor || '')}">${escapeHtml(b.vendedor || '—')}</td>
        <td class="num">${b.metrics?.partidas ? b.metrics.partidas : '—'}</td>
        <td class="actions-col">
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-action="summary" data-id="${escapeHtml(b.id)}">Resumen</button>
            <button type="button" class="btn btn-primary btn-sm" data-action="excel" data-id="${escapeHtml(b.id)}">Ver Excel</button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  function renderAll() {
    renderKPIs();
    renderSellerFilter();
    renderTemplateBadge();
    renderTable();
    renderMetricsView();
  }

  // --- File Ingestion (with duplicate guard + BCV lookup) ---

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    if (state.bcvHistory.length === 0) {
      await syncBcvHistory(false);
    }

    let added = 0;
    let updated = 0;
    let firstId = null;

    for (const file of files) {
      try {
        const existing = state.budgets.find((b) => b.fileName.toLowerCase() === file.name.toLowerCase());
        if (existing) {
          const replace = confirm(`El archivo "${file.name}" ya está cargado. ¿Reemplazarlo para evitar datos duplicados?`);
          if (!replace) continue;
        }

        const buffer = await file.arrayBuffer();
        const workbook = root.XLSX.read(buffer, {
          type: 'array',
          cellDates: false,
          cellFormula: true,
          cellNF: true,
        });
        const sheets = workbookToSheets(workbook, root.XLSX);
        const extracted = extractBudgetData(sheets, file.name, state.savedTemplate);
        const bcvHit = extracted.fecha ? lookupBcvRate(state.bcvHistory, extracted.fecha) : null;

        const record = {
          id: existing ? existing.id : generateId(),
          fileName: file.name,
          fileSize: file.size,
          addedAt: Date.now(),
          codigo: extracted.codigo,
          nombre: extracted.nombre,
          obra: extracted.obra,
          cliente: extracted.cliente,
          ubicacion: extracted.ubicacion,
          fecha: extracted.fecha,
          tasaBcv: bcvHit ? bcvHit.rate : null,
          tasaBcvFecha: bcvHit ? bcvHit.date : '',
          estado: existing ? existing.estado : extracted.estado,
          motivo: existing ? (existing.motivo || '') : '',
          monto: extracted.monto,
          moneda: extracted.moneda || 'Bs.',
          vendedor: existing && existing.vendedor ? existing.vendedor : extracted.vendedor,
          notas: existing ? existing.notas : '',
          cellMap: extracted.cellMap,
          mainSheetName: extracted.mainSheetName,
          mainStartRow: extracted.mainStartRow || 0,
          integrity: extracted.integrity,
          metrics: extracted.metrics,
          sheets,
        };

        await dbPut(STORE_BUDGETS, record);
        if (existing) {
          const idx = state.budgets.findIndex((b) => b.id === existing.id);
          state.budgets[idx] = record;
          updated++;
        } else {
          state.budgets.push(record);
          added++;
        }
        if (!firstId) firstId = record.id;
      } catch (err) {
        console.error('Error leyendo Excel:', file.name, err);
        showToast(`Error al leer "${file.name}"`);
      }
    }

    renderAll();

    if (added + updated === 1 && firstId) {
      showToast(updated ? 'Archivo actualizado sin duplicar.' : 'Archivo cargado y verificado.');
      openModal(firstId, 'summary');
    } else if (added + updated > 1) {
      showToast(`Cargados: ${added} nuevos, ${updated} actualizados.`);
    }
  }

  // --- Detail Modal & Tabs ---

  function getActiveRecord() {
    return state.budgets.find((b) => b.id === state.activeId) || null;
  }

  function switchModalTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isTarget = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isTarget);
      btn.setAttribute('aria-selected', String(isTarget));
    });
    els.tabSummary.classList.toggle('hidden', tabName !== 'summary');
    els.tabExcel.classList.toggle('hidden', tabName !== 'excel');

    if (tabName === 'excel') {
      renderExcelViewer();
    } else {
      cancelPickerMode();
    }
  }

  function updateCellTags() {
    for (const field of Object.keys(FIELD_LABELS)) {
      const tag = $(`cell-${field}`);
      if (!tag) continue;
      const ref = state.draftCellMap[field];
      tag.textContent = ref ? `${ref.sheet}!${ref.addr}` : '';
    }
  }

  function updateMotivoVisibility(status) {
    const needsMotivo = status === 'rechazado' || status === 'cancelado';
    els.motivoWrapper.classList.toggle('hidden', !needsMotivo);
  }

  function updateModalStatusBadge(status) {
    els.modalStatusBadge.className = `status-badge status-${status}`;
    els.modalStatusBadge.textContent = status;
    updateMotivoVisibility(status);
  }

  function updateBreakdownLine(rec) {
    const m = rec?.metrics || {};
    const moneda = $('f-moneda').value || rec?.moneda || 'Bs.';
    const montoNum = parseFloat($('f-monto').value);
    const bcvNum = parseFloat($('f-bcv').value);
    const sub = m.subtotal != null ? formatMoney(m.subtotal, moneda) : '—';
    const iva = m.iva != null ? formatMoney(m.iva, moneda) : '—';
    let equiv = '—';
    if (Number.isFinite(montoNum) && Number.isFinite(bcvNum) && bcvNum > 0) {
      if (moneda === 'Bs.') equiv = formatMoney(montoNum / bcvNum, 'USD');
      else equiv = formatMoney(montoNum * bcvNum, 'Bs.');
    }
    els.breakdown.textContent = `Subtotal: ${sub} · IVA: ${iva} · Equiv.: ${equiv}`;
  }

  function renderModalMetricsStrip(rec) {
    const m = rec.metrics || {};
    const integ = rec.integrity || {};
    const chips = [];
    if (rec.mainSheetName) chips.push(`<span class="stat-chip">Hoja principal: <strong>${escapeHtml(rec.mainSheetName)}</strong></span>`);
    if (integ.totalRows) chips.push(`<span class="stat-chip">Carga completa: <strong>${integ.totalSheets || rec.sheets.length} hojas · ${integ.totalRows.toLocaleString('es-VE')} filas</strong></span>`);
    if (m.partidas) chips.push(`<span class="stat-chip">Partidas: <strong>${m.partidas}</strong></span>`);
    if (m.capitulos && m.capitulos.length) chips.push(`<span class="stat-chip">Capítulos: <strong>${m.capitulos.length}</strong></span>`);
    if (m.materiales) chips.push(`<span class="stat-chip">Materiales: <strong>${m.materiales}</strong></span>`);
    if (m.equipos) chips.push(`<span class="stat-chip">Equipos: <strong>${m.equipos}</strong></span>`);
    if (m.manoObra) chips.push(`<span class="stat-chip">Mano de obra: <strong>${m.manoObra}</strong></span>`);
    els.modalExcelMetrics.innerHTML = chips.join('');

    if (integ.computedFallback) {
      els.modalIntegrityBanner.textContent = 'Este Excel tenía fórmulas sin valores guardados en caché (común en exportaciones MAPREX). Se calcularon automáticamente Subtotal, IVA, Total y partidas desde Materiales, Equipos, Mano de Obra y APUs.';
      els.modalIntegrityBanner.classList.remove('hidden');
    } else if (integ.uncachedFormulas > 0 && rec.monto == null) {
      els.modalIntegrityBanner.textContent = `Aviso: se detectaron ${integ.uncachedFormulas} celdas con fórmulas sin resultado guardado en caché. Si falta un valor, abre el archivo en Excel y guárdalo, o asigna la celda manualmente.`;
      els.modalIntegrityBanner.classList.remove('hidden');
    } else {
      els.modalIntegrityBanner.classList.add('hidden');
    }
  }

  function renderModalPartidas(rec) {
    const list = rec?.metrics?.partidasList || [];
    if (list.length === 0) {
      els.partidasSection.classList.add('hidden');
      els.partidasTbody.innerHTML = '';
      return;
    }
    els.partidasCountLabel.textContent = list.length;
    els.partidasSection.classList.remove('hidden');
    els.partidasTbody.innerHTML = list.map((p) => `
      <tr>
        <td>${escapeHtml(p.partNo || '')}</td>
        <td><strong>${escapeHtml(p.codigo || '')}</strong></td>
        <td class="cell-ellipsis" title="${escapeHtml(p.desc || '')}">${escapeHtml(p.desc || '—')}</td>
        <td>${escapeHtml(p.unidad || '')}</td>
        <td class="num">${p.cantidad != null ? p.cantidad : '—'}</td>
        <td class="num">${p.pu != null ? escapeHtml(formatMoney(p.pu, rec.moneda)) : '—'}</td>
        <td class="num">${p.total != null ? escapeHtml(formatMoney(p.total, rec.moneda)) : '—'}</td>
      </tr>
    `).join('');
  }

  function applyBcvForDateInput(isoDate) {
    if (!isoDate) {
      els.bcvDateTag.textContent = '';
      return;
    }
    const hit = lookupBcvRate(state.bcvHistory, isoDate);
    if (hit) {
      $('f-bcv').value = hit.rate;
      els.bcvDateTag.textContent = hit.exact ? hit.date : `${hit.date} (hábil ant.)`;
    } else {
      els.bcvDateTag.textContent = 'Sin registro BCV';
    }
    updateBreakdownLine(getActiveRecord());
  }

  async function openModal(id, initialTab = 'summary') {
    const rec = state.budgets.find((b) => b.id === id);
    if (!rec) return;

    // Lazy-load Excel sheets from MongoDB when needed
    if (useMongoApi && (!Array.isArray(rec.sheets) || rec.sheets.length === 0)) {
      rec.sheets = await dbLoadSheets(rec.id);
    }
    if (!Array.isArray(rec.sheets)) rec.sheets = [];

    state.activeId = id;
    const mainIdx = rec.sheets.findIndex((s) => s.name === rec.mainSheetName);
    state.activeSheetIndex = mainIdx >= 0 ? mainIdx : 0;
    state.excelPage = rec.mainStartRow ? Math.floor(rec.mainStartRow / PAGE_SIZE) : 0;
    state.pickingField = null;
    state.draftCellMap = JSON.parse(JSON.stringify(rec.cellMap || {}));

    els.modalTitle.textContent = rec.nombre || rec.fileName;
    els.modalSubtitle.textContent = `${rec.fileName} · ${rec.sheets.length} hoja(s)`;
    updateModalStatusBadge(rec.estado);
    renderModalMetricsStrip(rec);
    renderModalPartidas(rec);

    $('f-codigo').value = rec.codigo || '';
    $('f-nombre').value = rec.nombre || '';
    $('f-obra').value = rec.obra || '';
    $('f-cliente').value = rec.cliente || '';
    $('f-ubicacion').value = rec.ubicacion || '';
    $('f-fecha').value = rec.fecha || '';
    $('f-estado').value = rec.estado || 'cancelado';
    $('f-motivo').value = rec.motivo || '';
    $('f-moneda').value = rec.moneda || 'Bs.';
    $('f-monto').value = rec.monto != null ? rec.monto : '';
    $('f-bcv').value = rec.tasaBcv != null ? rec.tasaBcv : '';
    els.bcvDateTag.textContent = rec.tasaBcvFecha
      ? (rec.fecha && rec.tasaBcvFecha !== rec.fecha ? `${rec.tasaBcvFecha} (hábil ant.)` : rec.tasaBcvFecha)
      : '';
    $('f-vendedor').value = rec.vendedor || '';
    $('f-notas').value = rec.notas || '';
    els.excelSearch.value = '';

    updateBreakdownLine(rec);
    updateCellTags();
    els.modal.classList.remove('hidden');
    switchModalTab(initialTab);
  }

  function closeModal() {
    cancelPickerMode();
    els.modal.classList.add('hidden');
    state.activeId = null;
  }

  // --- Excel Viewer & Cell Picker ---

  function startPickerMode(field) {
    state.pickingField = field;
    els.pickerFieldName.textContent = FIELD_LABELS[field] || field;
    els.pickerBanner.classList.remove('hidden');
    switchModalTab('excel');
  }

  function cancelPickerMode() {
    state.pickingField = null;
    els.pickerBanner.classList.add('hidden');
  }

  function renderExcelViewer() {
    const rec = getActiveRecord();
    if (!rec || !rec.sheets || rec.sheets.length === 0) {
      els.sheetTabs.innerHTML = '';
      els.excelPager.classList.add('hidden');
      els.excelGridWrap.innerHTML = '<p class="muted" style="padding:1rem;">Este archivo no tiene hojas visibles.</p>';
      return;
    }

    if (state.activeSheetIndex >= rec.sheets.length) state.activeSheetIndex = 0;

    els.sheetTabs.innerHTML = rec.sheets.map((s, idx) => {
      const isMain = s.name === rec.mainSheetName;
      return `
        <button type="button" class="sheet-tab ${idx === state.activeSheetIndex ? 'active' : ''} ${isMain ? 'is-main' : ''}" data-sheet-idx="${idx}" title="${isMain ? 'Hoja principal del presupuesto' : ''}">
          ${escapeHtml(s.name)} (${s.rows.length})
        </button>`;
    }).join('');

    const sheet = rec.sheets[state.activeSheetIndex];
    const rows = sheet.rows || [];
    const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);

    if (rows.length === 0 || maxCols === 0) {
      els.excelPager.classList.add('hidden');
      els.excelGridWrap.innerHTML = '<p class="muted" style="padding:1rem;">Hoja vacía.</p>';
      return;
    }

    const searchQ = stripAccents(els.excelSearch.value);
    let visibleRowIndices = [];
    if (searchQ) {
      for (let r = 0; r < rows.length; r++) {
        const hit = (rows[r] || []).some((cell) => cell && stripAccents(cell.w || cell.v).includes(searchQ));
        if (hit) visibleRowIndices.push(r);
      }
      els.excelPager.classList.add('hidden');
    } else {
      const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      if (state.excelPage >= totalPages) state.excelPage = totalPages - 1;
      const start = state.excelPage * PAGE_SIZE;
      const end = Math.min(rows.length, start + PAGE_SIZE);
      for (let r = start; r < end; r++) visibleRowIndices.push(r);

      if (totalPages > 1) {
        els.excelPager.classList.remove('hidden');
        els.excelPageInfo.textContent = `Filas ${start + 1}–${end} de ${rows.length} (Pág. ${state.excelPage + 1}/${totalPages})`;
        els.excelPrevPage.disabled = state.excelPage === 0;
        els.excelNextPage.disabled = state.excelPage >= totalPages - 1;
      } else {
        els.excelPager.classList.add('hidden');
      }
    }

    const mergeMaster = new Map();
    const mergeCovered = new Set();
    if (!searchQ && visibleRowIndices.length > 0) {
      const visibleSet = new Set(visibleRowIndices);
      for (const m of sheet.merges || []) {
        if (!visibleSet.has(m.sr)) continue;
        const clampedEr = Math.min(m.er, visibleRowIndices[visibleRowIndices.length - 1]);
        mergeMaster.set(`${m.sr},${m.sc}`, {
          rowspan: clampedEr - m.sr + 1,
          colspan: m.ec - m.sc + 1,
        });
        for (let r = m.sr; r <= clampedEr; r++) {
          for (let c = m.sc; c <= m.ec; c++) {
            if (r === m.sr && c === m.sc) continue;
            mergeCovered.add(`${r},${c}`);
          }
        }
      }
    }

    const mappedByAddr = new Map();
    for (const [field, ref] of Object.entries(state.draftCellMap)) {
      if (ref && ref.sheet === sheet.name) {
        mappedByAddr.set(ref.addr, FIELD_LABELS[field] || field);
      }
    }

    const isPicking = Boolean(state.pickingField);

    let html = '<table class="excel-grid"><thead><tr><th class="row-header"></th>';
    for (let c = 0; c < maxCols; c++) {
      html += `<th>${colIndexToLetter(c)}</th>`;
    }
    html += '</tr></thead><tbody>';

    for (const r of visibleRowIndices) {
      html += `<tr><th class="row-header">${r + 1}</th>`;
      const row = rows[r] || [];
      for (let c = 0; c < maxCols; c++) {
        const key = `${r},${c}`;
        if (mergeCovered.has(key)) continue;

        const addr = `${colIndexToLetter(c)}${r + 1}`;
        const cell = row[c];
        const text = cell ? (cell.w !== undefined && cell.w !== '' ? cell.w : (cell.v !== '' ? String(cell.v) : (cell.f ? `=${cell.f}` : ''))) : '';
        const span = mergeMaster.get(key);
        const attrs = [];
        if (span) {
          if (span.rowspan > 1) attrs.push(`rowspan="${span.rowspan}"`);
          if (span.colspan > 1) attrs.push(`colspan="${span.colspan}"`);
        }

        const classes = [];
        if (isPicking) classes.push('selectable');
        const mappedLabel = mappedByAddr.get(addr);
        if (mappedLabel) classes.push('cell-mapped');
        if (searchQ && stripAccents(text).includes(searchQ)) classes.push('cell-match');

        const title = mappedLabel ? `${addr} (Mapeado a: ${mappedLabel})` : (cell?.f ? `${addr} (Fórmula: =${cell.f})` : addr);
        html += `<td data-r="${r}" data-c="${c}" data-addr="${addr}" class="${classes.join(' ')}" title="${escapeHtml(title)}" ${attrs.join(' ')}>${escapeHtml(text)}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table>';
    els.excelGridWrap.innerHTML = html;
  }

  // --- Export & Backup ---

  function exportSummaryXlsx() {
    const rows = getFilteredBudgets();
    if (rows.length === 0) {
      showToast('No hay presupuestos para exportar.');
      return;
    }
    const data = rows.map((b) => {
      const equivUsd = b.moneda === 'Bs.' && b.monto != null && b.tasaBcv > 0
        ? Math.round((b.monto / b.tasaBcv) * 100) / 100
        : (b.moneda === 'USD' ? b.monto : '');
      return {
        'Código / ID': b.codigo || '',
        'Nombre del Presupuesto': b.nombre || '',
        'Obra': b.obra || '',
        'Contratante / Cliente': b.cliente || '',
        'Ubicación': b.ubicacion || '',
        'Fecha': b.fecha || '',
        'Tasa BCV (Bs./USD)': b.tasaBcv != null ? b.tasaBcv : '',
        'Fecha Tasa BCV': b.tasaBcvFecha || '',
        'Estado': b.estado || '',
        'Motivo (Rechazo/Cancelación)': b.motivo || '',
        'Moneda': b.moneda || 'Bs.',
        'Monto Total': b.monto != null ? b.monto : '',
        'Equiv. USD (BCV)': equivUsd,
        'Subtotal': b.metrics?.subtotal != null ? b.metrics.subtotal : '',
        'IVA': b.metrics?.iva != null ? b.metrics.iva : '',
        'Partidas': b.metrics?.partidas || 0,
        'Vendedor': b.vendedor || '',
        'Archivo Excel': b.fileName || '',
        'Notas': b.notas || '',
      };
    });
    const ws = root.XLSX.utils.json_to_sheet(data);
    const wb = root.XLSX.utils.book_new();
    root.XLSX.utils.book_append_sheet(wb, ws, 'Presupuestos');
    const stamp = new Date().toISOString().slice(0, 10);
    root.XLSX.writeFile(wb, `resumen_presupuestos_${stamp}.xlsx`);
    showToast('Resumen exportado a Excel.');
  }

  function exportBackupJson() {
    const payload = {
      version: 3,
      exportedAt: new Date().toISOString(),
      savedTemplate: state.savedTemplate,
      budgets: state.budgets,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lector_de_propuestas_respaldo_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Respaldo descargado.');
  }

  async function importBackupJson(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data.budgets)) throw new Error('Formato inválido');
      for (const b of data.budgets) {
        if (b && b.id) {
          if (b.estado === 'pendiente') b.estado = 'cancelado';
          await dbPut(STORE_BUDGETS, b);
        }
      }
      if (data.savedTemplate) {
        await dbPut(STORE_SETTINGS, { key: TEMPLATE_KEY, value: data.savedTemplate });
        state.savedTemplate = data.savedTemplate;
      }
      state.budgets = await dbGetAll(STORE_BUDGETS);
      renderAll();
      showToast(`Respaldo restaurado (${data.budgets.length} registros).`);
    } catch (err) {
      console.error(err);
      showToast('No se pudo restaurar el respaldo JSON.');
    }
  }

  // --- Event Listeners ---

  function bindEvents() {
    document.querySelectorAll('.view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        state.activeView = view;
        document.querySelectorAll('.view-tab').forEach((t) => {
          const active = t.dataset.view === view;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        els.viewList.classList.toggle('hidden', view !== 'list');
        els.viewMetrics.classList.toggle('hidden', view !== 'metrics');
      });
    });

    els.btnUpload.addEventListener('click', () => els.fileInput.click());
    els.btnSyncBcv.addEventListener('click', () => syncBcvHistory(true));
    els.fileInput.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });

    els.dropzone.addEventListener('click', () => els.fileInput.click());
    els.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.fileInput.click();
      }
    });
    els.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      els.dropzone.classList.add('drag-over');
    });
    els.dropzone.addEventListener('dragleave', () => els.dropzone.classList.remove('drag-over'));
    els.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      els.dropzone.classList.remove('drag-over');
      handleFiles(e.dataTransfer.files);
    });

    els.btnExportXlsx.addEventListener('click', exportSummaryXlsx);
    els.btnBackupExport.addEventListener('click', exportBackupJson);
    els.btnBackupImport.addEventListener('click', () => els.backupInput.click());
    els.backupInput.addEventListener('change', (e) => {
      importBackupJson(e.target.files[0]);
      e.target.value = '';
    });

    els.searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTable();
    });

    document.querySelectorAll('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        state.filterStatus = btn.dataset.status;
        renderTable();
      });
    });

    els.sellerFilter.addEventListener('change', (e) => {
      state.filterSeller = e.target.value;
      renderTable();
    });

    els.sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderTable();
    });

    els.tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        e.stopPropagation();
        openModal(btn.dataset.id, btn.dataset.action === 'excel' ? 'excel' : 'summary');
        return;
      }
      const tr = e.target.closest('tr[data-id]');
      if (tr) openModal(tr.dataset.id, 'summary');
    });

    els.modalClose.addEventListener('click', closeModal);
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.modal.classList.contains('hidden')) closeModal();
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchModalTab(btn.dataset.tab));
    });

    $('f-estado').addEventListener('change', (e) => updateModalStatusBadge(e.target.value));
    $('f-fecha').addEventListener('change', (e) => applyBcvForDateInput(e.target.value));
    $('f-monto').addEventListener('input', () => updateBreakdownLine(getActiveRecord()));
    $('f-moneda').addEventListener('change', () => updateBreakdownLine(getActiveRecord()));
    $('f-bcv').addEventListener('input', () => updateBreakdownLine(getActiveRecord()));

    els.btnFetchBcvOne.addEventListener('click', async () => {
      if (state.bcvHistory.length === 0) await syncBcvHistory(true);
      applyBcvForDateInput($('f-fecha').value);
    });

    document.querySelectorAll('.btn-pick').forEach((btn) => {
      if (!btn.dataset.pick) return;
      btn.addEventListener('click', () => startPickerMode(btn.dataset.pick));
    });
    els.pickerCancel.addEventListener('click', () => {
      cancelPickerMode();
      switchModalTab('summary');
    });

    els.sheetTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.sheet-tab');
      if (!btn) return;
      state.activeSheetIndex = Number(btn.dataset.sheetIdx);
      state.excelPage = 0;
      renderExcelViewer();
    });

    els.excelPrevPage.addEventListener('click', () => {
      if (state.excelPage > 0) {
        state.excelPage--;
        renderExcelViewer();
      }
    });

    els.excelNextPage.addEventListener('click', () => {
      state.excelPage++;
      renderExcelViewer();
    });

    els.excelSearch.addEventListener('input', () => {
      state.excelPage = 0;
      renderExcelViewer();
    });

    els.excelGridWrap.addEventListener('mouseover', (e) => {
      const td = e.target.closest('td[data-addr]');
      if (td) els.cellReadout.textContent = `Celda: ${td.dataset.addr}`;
    });

    els.excelGridWrap.addEventListener('click', (e) => {
      const td = e.target.closest('td[data-addr]');
      if (!td || !state.pickingField) return;
      const rec = getActiveRecord();
      if (!rec) return;

      const sheet = rec.sheets[state.activeSheetIndex];
      const r = Number(td.dataset.r);
      const c = Number(td.dataset.c);
      const cell = sheet.rows[r]?.[c] || { v: '', w: '' };
      const field = state.pickingField;
      const value = applyCellValueToField(field, cell);

      const input = $(`f-${field}`);
      if (field === 'monto') {
        input.value = value != null ? value : '';
      } else {
        input.value = value || '';
      }
      if (field === 'estado') updateModalStatusBadge(input.value);
      if (field === 'fecha') applyBcvForDateInput(input.value);
      if (field === 'monto') updateBreakdownLine(rec);

      state.draftCellMap[field] = { sheet: sheet.name, addr: td.dataset.addr };
      updateCellTags();
      cancelPickerMode();
      switchModalTab('summary');
      showToast(`${FIELD_LABELS[field]} asignado desde ${sheet.name}!${td.dataset.addr}`);
    });

    els.budgetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rec = getActiveRecord();
      if (!rec) return;

      rec.codigo = $('f-codigo').value.trim();
      rec.nombre = $('f-nombre').value.trim();
      rec.obra = $('f-obra').value.trim();
      rec.cliente = $('f-cliente').value.trim();
      rec.ubicacion = $('f-ubicacion').value.trim();
      rec.fecha = $('f-fecha').value;
      rec.estado = $('f-estado').value;
      rec.motivo = (rec.estado === 'rechazado' || rec.estado === 'cancelado') ? $('f-motivo').value.trim() : '';
      rec.moneda = $('f-moneda').value || 'Bs.';
      const montoVal = $('f-monto').value.trim();
      rec.monto = montoVal !== '' && Number.isFinite(Number(montoVal)) ? Number(montoVal) : null;
      const bcvVal = $('f-bcv').value.trim();
      rec.tasaBcv = bcvVal !== '' && Number.isFinite(Number(bcvVal)) ? Number(bcvVal) : null;
      const bcvHit = rec.fecha ? lookupBcvRate(state.bcvHistory, rec.fecha) : null;
      rec.tasaBcvFecha = bcvHit && rec.tasaBcv === bcvHit.rate ? bcvHit.date : (rec.tasaBcv != null ? (rec.tasaBcvFecha || rec.fecha) : '');
      rec.vendedor = $('f-vendedor').value.trim();
      rec.notas = $('f-notas').value.trim();
      rec.cellMap = JSON.parse(JSON.stringify(state.draftCellMap));

      await dbPut(STORE_BUDGETS, rec);
      renderAll();
      closeModal();
      showToast('Cambios guardados.');
    });

    els.btnSaveTemplate.addEventListener('click', async () => {
      if (Object.keys(state.draftCellMap).length === 0) {
        showToast('Primero selecciona al menos una celda del Excel.');
        return;
      }
      state.savedTemplate = JSON.parse(JSON.stringify(state.draftCellMap));
      await dbPut(STORE_SETTINGS, { key: TEMPLATE_KEY, value: state.savedTemplate });
      renderTemplateBadge();
      showToast('Plantilla guardada. Los próximos Excel usarán estas celdas.');
    });

    els.btnRedetect.addEventListener('click', async () => {
      const rec = getActiveRecord();
      if (!rec) return;
      const extracted = extractBudgetData(rec.sheets, rec.fileName, state.savedTemplate);
      rec.codigo = extracted.codigo || rec.codigo || '';
      rec.nombre = extracted.nombre || rec.nombre;
      rec.obra = extracted.obra || '';
      rec.cliente = extracted.cliente || '';
      rec.ubicacion = extracted.ubicacion || '';
      rec.fecha = extracted.fecha || '';
      rec.moneda = extracted.moneda || 'Bs.';
      rec.monto = extracted.monto;
      rec.vendedor = extracted.vendedor || rec.vendedor || '';
      rec.metrics = extracted.metrics;
      rec.mainSheetName = extracted.mainSheetName;
      rec.mainStartRow = extracted.mainStartRow || 0;
      rec.integrity = extracted.integrity;
      rec.cellMap = extracted.cellMap;

      $('f-codigo').value = rec.codigo;
      $('f-nombre').value = rec.nombre;
      $('f-obra').value = rec.obra;
      $('f-cliente').value = rec.cliente;
      $('f-ubicacion').value = rec.ubicacion;
      $('f-fecha').value = rec.fecha;
      $('f-moneda').value = rec.moneda;
      $('f-monto').value = rec.monto != null ? rec.monto : '';
      $('f-vendedor').value = rec.vendedor;
      renderModalMetricsStrip(rec);
      renderModalPartidas(rec);
      applyBcvForDateInput(rec.fecha);
      state.draftCellMap = JSON.parse(JSON.stringify(rec.cellMap));
      updateCellTags();
      await dbPut(STORE_BUDGETS, rec);
      renderAll();
      showToast('Datos re-detectados y guardados desde el Excel.');
    });

    els.btnDeleteRecord.addEventListener('click', async () => {
      const rec = getActiveRecord();
      if (!rec) return;
      if (!confirm(`¿Eliminar "${rec.nombre || rec.fileName}"?`)) return;
      await dbDelete(STORE_BUDGETS, rec.id);
      state.budgets = state.budgets.filter((b) => b.id !== rec.id);
      renderAll();
      closeModal();
      showToast('Presupuesto eliminado.');
    });
  }

  // --- Boot ---

  async function init() {
    try {
      await detectStorageBackend();
      if (els.dbStatusBadge) {
        els.dbStatusBadge.textContent = useMongoApi
          ? `MongoDB: ${mongoDbName}`
          : 'Local (IndexedDB)';
        els.dbStatusBadge.classList.toggle('bcv-warn', !useMongoApi);
      }

      const loaded = await dbGetAll(STORE_BUDGETS);
      const tpl = await dbGet(STORE_SETTINGS, TEMPLATE_KEY);
      state.savedTemplate = tpl ? tpl.value : null;

      // Migrate legacy states + auto-recalculate already-stored Excel records missing PRESUPUESTO values
      for (const b of loaded) {
        let dirty = false;
        if (b.estado !== 'aprobado' && b.estado !== 'rechazado' && b.estado !== 'cancelado') {
          b.estado = 'cancelado';
          dirty = true;
        }
        if (b.sheets && b.sheets.length > 0 && (b.monto == null || b.monto === 0 || !b.metrics?.partidasList?.length)) {
          const re = extractBudgetData(b.sheets, b.fileName, state.savedTemplate);
          if (re.monto != null && re.monto > 0) {
            b.monto = re.monto;
            b.moneda = re.moneda || b.moneda || 'Bs.';
            dirty = true;
          }
          if (!b.obra && re.obra) { b.obra = re.obra; dirty = true; }
          if (!b.cliente && re.cliente) { b.cliente = re.cliente; dirty = true; }
          if (!b.ubicacion && re.ubicacion) { b.ubicacion = re.ubicacion; dirty = true; }
          if (!b.fecha && re.fecha) { b.fecha = re.fecha; dirty = true; }
          if (re.metrics?.partidasList?.length) {
            b.metrics = re.metrics;
            b.integrity = re.integrity;
            b.mainSheetName = re.mainSheetName;
            b.mainStartRow = re.mainStartRow || 0;
            dirty = true;
          }
        }
        if (dirty) await dbPut(STORE_BUDGETS, b);
      }
      state.budgets = loaded;

      const bcvCache = await dbGet(STORE_SETTINGS, BCV_CACHE_KEY);
      if (bcvCache && bcvCache.value && Array.isArray(bcvCache.value.history)) {
        state.bcvHistory = bcvCache.value.history;
        state.bcvUpdatedAt = bcvCache.value.updatedAt || 0;
      }
    } catch (err) {
      console.error('Error cargando IndexedDB:', err);
    }
    bindEvents();
    renderAll();
    syncBcvHistory(false);
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);
