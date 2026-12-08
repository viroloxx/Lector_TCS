const assert = require('assert');
const XLSX = require('./vendor/xlsx.full.min.js');
const {
  fileNameToBudgetName,
  normalizeStatus,
  parseAmount,
  parseDateISO,
  lookupBcvRate,
  classifySheet,
  workbookToSheets,
  extractBudgetData,
} = require('./app.js');

// 1. Normalizers & filename
assert.strictEqual(fileNameToBudgetName('Presupuesto_Viviendas_2026.xlsx'), 'Presupuesto Viviendas 2026');
assert.strictEqual(normalizeStatus('APROBADO'), 'aprobado');
assert.strictEqual(normalizeStatus('Rechazada por cliente'), 'rechazado');
assert.strictEqual(normalizeStatus('Negado'), 'rechazado');
assert.strictEqual(normalizeStatus('Cancelado'), 'cancelado');
assert.strictEqual(normalizeStatus('Pendiente'), 'cancelado');
assert.strictEqual(normalizeStatus(''), 'cancelado');

assert.strictEqual(parseAmount('$1,250.50'), 1250.5);
assert.strictEqual(parseAmount('Bs 1.250,75'), 1250.75);
assert.strictEqual(parseDateISO('03/12/2026'), '2026-12-03');

// 2. BCV historical rate lookup (exact + prior business day)
const sampleBcv = [
  { fecha: '2026-12-02', promedio: 920.1 },
  { fecha: '2026-12-04', promedio: 930.5 },
  { fecha: '2026-12-07', promedio: 936.3518 },
];
assert.deepStrictEqual(lookupBcvRate(sampleBcv, '2026-12-04'), { rate: 930.5, date: '2026-12-04', exact: true });
assert.deepStrictEqual(lookupBcvRate(sampleBcv, '2026-12-06'), { rate: 930.5, date: '2026-12-04', exact: false });
assert.strictEqual(lookupBcvRate(sampleBcv, '2022-01-01'), null);

// 3. Simple commercial quote workbook
const wbSimple = XLSX.utils.book_new();
const wsSimple = XLSX.utils.aoa_to_sheet([
  ['PRESUPUESTO COMERCIAL', null, null, 'Código:', 'PRE-2024-089'],
  ['Cliente:', 'Distribuidora Los Andes C.A.', null, 'Fecha:', '15/03/2024'],
  ['Vendedor:', 'Carlos Pérez', null, 'Estado:', 'Aprobado'],
  [],
  ['Descripción', 'Cant.', 'Precio', 'Subtotal'],
  ['Servicio', 2, 400, 800],
  [null, null, 'Subtotal', 1250.5],
  [null, null, 'Total General', '$1,450.58'],
]);
XLSX.utils.book_append_sheet(wbSimple, wsSimple, 'Cotizacion');
const simpleRes = extractBudgetData(workbookToSheets(wbSimple, XLSX), 'Cotizacion_Los_Andes.xlsx', null);
assert.strictEqual(simpleRes.codigo, 'PRE-2024-089');
assert.strictEqual(simpleRes.nombre, 'Cotizacion Los Andes');
assert.strictEqual(simpleRes.cliente, 'Distribuidora Los Andes C.A.');
assert.strictEqual(simpleRes.fecha, '2024-03-15');
assert.strictEqual(simpleRes.estado, 'aprobado');
assert.strictEqual(simpleRes.monto, 1450.58);
assert.strictEqual(simpleRes.vendedor, 'Carlos Pérez');

// 4. MAPREX workbook with UNCACHED formulas (empty totals in PRESUPUESTO & APU)
const wbMaprex = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wbMaprex, XLSX.utils.aoa_to_sheet([
  [null, 'MATERIALES'],
  [],
  [null, 'Referencia', 'Descripción', 'Unidad', 'Precio Bs.', 'Desperdicio', 'Familias BCV', 'Proveedor'],
  [null, 'CEM041', 'CEMENTO GRIS', 'sco', 1000, 0, 'C.-Cementos', 'CHAPELLIN'],
]), 'MATERIALES');

XLSX.utils.book_append_sheet(wbMaprex, XLSX.utils.aoa_to_sheet([
  [null, 'EQUIPOS'],
  [],
  [null, 'Referencia', 'Descripción', 'Precio Bs.', 'COP/Dep', 'Proveedor'],
  [null, 'ALB001', 'CARRETON', 500, 1, 'DM'],
]), 'EQUIPOS');

XLSX.utils.book_append_sheet(wbMaprex, XLSX.utils.aoa_to_sheet([
  [null, 'MANO DE OBRA'],
  [],
  [null, 'Referencia', 'Descripción', 'Jornal Bs.', 'Bono Bs.', 'Agrupación'],
  [null, '1-1.1', 'OBRERO', 100, 50],
]), 'MANO DE OBRA');

XLSX.utils.book_append_sheet(wbMaprex, XLSX.utils.aoa_to_sheet([
  [null, 'ANALISIS DE PRECIO UNITARIO'],
  [],
  [null, 'Obra: DOS VIVIENDAS PAREADAS DE 55M2 C/U (110M2) ACABADO NORMAL'],
  [null, 'Contratante: ENTE PUBLICO'],
  [null, null, null, null, 'Part. No.:', 1, 'Fecha:', '03/12/2026'],
  ['EMT020', 'Descripción:', 'EXCAVACION EN TIERRA'],
  [],
  [null, null, null, null, null, null, 'Rendimiento:', 10],
  [null, 'Código:', 'E3111 S/C', null, 'Unidad:', 'm3', 'Cantidad:', 2],
  [null, 'MATERIALES'],
  [null, 'No.', 'Descripción', 'Und.', 'Cant.', 'Desp.', 'Precio Bs.', 'Total Bs.'],
  ['CEM041', 1, null, null, 1],
  [null, 'EQUIPOS'],
  ['ALB001', 1, null, null, 1],
  [null, 'MANO DE OBRA'],
  ['1-1.1', 1, null, 2],
  [null, null, 100, 'Prestaciones Sociales Bs.'],
  [null, null, 10, 'Administración y Gastos Generales Bs.'],
  [null, null, null, null, 10, 'Imprevisto Utilidad Bs.'],
  [null, null, null, null, 0, 'Financiamiento Bs.'],
  [null, null, null, null, 16, 'Impuesto (I.V.A.) Bs.'],
]), 'APU');

XLSX.utils.book_append_sheet(wbMaprex, XLSX.utils.aoa_to_sheet([
  [null, 'DATALAING INGENIERIA, C.A.'],
  [null, 'Obra: DOS VIVIENDAS PAREADAS DE 55M2 C/U (110M2) ACABADO NORMAL'],
  [null, 'Ubicación: AREA METROPOLITANA DE CARACAS\nContratante: ENTE PUBLICO'],
  [null, 'PRESUPUESTO'],
  [],
  [null, 'Part No.', 'Código', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario', 'Total Bs.'],
  [null, 'OBRAS PRELIMINARES'],
  ['EMT020'],
  [null, null, null, null, null, 'Subtotal Bs.'],
  [null, null, null, null, null, 'IVA 16 % Bs.'],
  [null, null, null, null, null, 'Total Presupuesto Bs.'],
]), 'PRESUPUESTO');

const maprexSheets = workbookToSheets(wbMaprex, XLSX);
assert.strictEqual(classifySheet(maprexSheets[4]), 'presupuesto');
const maprexRes = extractBudgetData(maprexSheets, 'Viviendas_Pareadas_2026.xlsx', null);

assert.strictEqual(maprexRes.nombre, 'Viviendas Pareadas 2026');
assert.strictEqual(maprexRes.obra, 'DOS VIVIENDAS PAREADAS DE 55M2 C/U (110M2) ACABADO NORMAL');
assert.strictEqual(maprexRes.cliente, 'ENTE PUBLICO');
assert.strictEqual(maprexRes.ubicacion, 'AREA METROPOLITANA DE CARACAS');
assert.strictEqual(maprexRes.fecha, '2026-12-03');
assert.strictEqual(maprexRes.estado, 'cancelado');
assert.strictEqual(maprexRes.integrity.computedFallback, true);
assert.ok(maprexRes.monto > 0, 'Debe calcular Total Presupuesto Bs. cuando Excel no tiene caché de fórmulas');
assert.strictEqual(maprexRes.codigo, '');
assert.strictEqual(maprexRes.metrics.partidas, 1);
assert.strictEqual(maprexRes.metrics.partidasList.length, 1);
assert.strictEqual(maprexRes.metrics.partidasList[0].codigo, 'E3111 S/C');

// 5. Stacked single-sheet CSV with 0 cached totals (like raw MAPREX CSV export)
const wbStacked = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wbStacked, XLSX.utils.aoa_to_sheet([
  [null, 'MATERIALES'],
  [null, 'Referencia', 'Descripción', 'Unidad', 'Precio Bs.', 'Desperdicio'],
  [null, 'CEM041', 'CEMENTO GRIS', 'sco', 1000, 5],
  [null, 'ANALISIS DE PRECIO UNITARIO'],
  [null, 'Obra: OBRA APILADA DE PRUEBA'],
  [null, 'Contratante: ENTE PUBLICO'],
  [null, null, null, null, 'Part. No.:', 1, 'Fecha:', '03/12/2026'],
  ['EMT020', 'Descripción:', 'EXCAVACION'],
  [null, null, null, null, null, null, 'Rendimiento:', 5],
  [null, 'Código:', 'E3111', null, 'Unidad:', 'm3', 'Cantidad:', 4],
  [null, 'MATERIALES'],
  ['CEM041', 1, null, null, 2],
  [null, null, null, null, 16, 'Impuesto (I.V.A.) Bs.'],
  [null, 'PRESUPUESTO'],
  [null, 'Part No.', 'Código', 'Descripción', 'Unidad', 'Cantidad', 'Precio Unitario', 'Total Bs.'],
  ['EMT020', null, null, null, null, null, 0, 0],
  [null, null, null, null, null, 'Subtotal Bs.', null, 0],
  [null, null, null, null, null, 'IVA 16 % Bs.', null, 0],
  [null, null, null, null, null, 'Total Presupuesto Bs.', null, 0],
]), 'Hoja1');
const stackedSheets = workbookToSheets(wbStacked, XLSX);
assert.strictEqual(classifySheet(stackedSheets[0]), 'stacked');
const stackedRes = extractBudgetData(stackedSheets, 'Prueba_Apilada.csv', null);
assert.strictEqual(stackedRes.nombre, 'Prueba Apilada');
assert.strictEqual(stackedRes.obra, 'OBRA APILADA DE PRUEBA');
assert.ok(stackedRes.mainStartRow > 0, 'Debe ubicar la fila de inicio de PRESUPUESTO');
assert.ok(stackedRes.monto > 0, 'Debe recalcular cuando Total Presupuesto Bs. viene en 0');
assert.strictEqual(stackedRes.metrics.partidasList.length, 1);

console.log('OK: todas las pruebas (cancelado, filename, BCV, MAPREX multi-hoja y apilado) pasaron.');
