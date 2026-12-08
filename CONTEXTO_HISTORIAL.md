# Contexto e Historial — Lector de propuestas

Este archivo registra el contexto del proyecto, cada requerimiento (prompt) recibido y los cambios implementados para mantener trazabilidad entre sesiones.

## 1. Propósito del proyecto

Sistema web local sin servidor para gestionar, revisar y organizar presupuestos históricos en Excel (anteriores a la migración a Odoo). Permite cargar archivos Excel, extraer los datos principales para métricas sin solapamientos, revisar cada presupuesto en su hoja original, clasificarlos (aprobado, rechazado, pendiente) y exportar resúmenes.

## 2. Arquitectura y archivos actuales

- `index.html`: Interfaz principal con KPIs, vistas **Presupuestos** y **Métricas**, carga múltiple drag & drop, filtros y modal de detalle con pestañas **Resumen y Mapeo** y **Vista del Excel**.
- `styles.css`: Estilos de la aplicación, badges de estado, vista de métricas y cuadrícula Excel con encabezados fijos sin solapamiento.
- `app.js`: Persistencia local en IndexedDB (`NandyGestorDB`), clasificador de hojas (`PRESUPUESTO`, `APU`, `MATERIALES`, `EQUIPOS`, `MANO DE OBRA`), extractor sin solapamientos, selector interactivo de celdas, plantilla guardable de mapeo, paginación para hojas grandes, exportación a `.xlsx` y respaldo/restauración JSON.
- `vendor/xlsx.full.min.js`: Librería SheetJS empaquetada localmente para funcionamiento 100% offline.
- `test_parser.js`: Pruebas automatizadas en Node.js (`node test_parser.js`) que verifican la extracción de datos en formatos simples y en libros multi-hoja tipo Datalaing/MAPREX.
- `CONTEXTO_HISTORIAL.md`: Este registro de contexto e historial de cambios.

---

## 3. Historial de prompts y cambios

### Prompt 1 — Creación de la interfaz base y gestión de presupuestos Excel
- **Fecha:** 2026-12-03
- **Solicitud:** Crear un sistema para gestionar archivos Excel viejos de presupuestos (pre-Odoo), revisarlos (aprobados/rechazados), mapear datos clave (nombre, código, fecha, estado, monto, vendedor) y contar con una pestaña para visualizar el Excel.
- **Decisiones acordadas:**
  - Al agregar un archivo se muestra un resumen con los datos principales y una pestaña para visualizar el Excel.
  - Mapeo de columnas/celdas del Excel a los campos clave.
  - App web local sin servidor (HTML/JS + IndexedDB), ejecutable directo en navegador.
- **Implementado:**
  - Empaquetado offline de SheetJS en `vendor/xlsx.full.min.js`.
  - Creación de `index.html`, `styles.css`, `app.js` y `test_parser.js`.
  - KPIs generales, tabla filtrable/ordenable, modal con pestañas **Resumen y Mapeo** y **Vista del Excel**, selector interactivo de celdas (`Elegir celda`), guardado de plantilla de celdas, exportación a Excel y respaldo JSON.
- **Verificación:** `node test_parser.js` aprobado.

### Prompt 2 — Adaptación al formato real Datalaing / MAPREX, métricas y prevención de solapamientos
- **Fecha:** 2026-12-07
- **Solicitud:** Leer el formato real de Excel compartido (hojas `MATERIALES`, `EQUIPOS`, `MANO DE OBRA`, `ANALISIS DE PRECIO UNITARIO` y `PRESUPUESTO`), extraer lo importante para métricas, priorizar la información principal y evitar solapamientos de datos y de interfaz.
- **Implementado:**
  - Clasificación de hojas en `app.js` priorizando `PRESUPUESTO` como hoja principal (tanto en libros multi-hoja como en CSV apilado).
  - Extracción multilínea para celdas combinadas (`Ubicación:\nContratante:`), detección de moneda (`Bs.` / `USD`), `Obra`, `Contratante`, `Ubicación`, `Subtotal`, `IVA`, `Total Presupuesto`, capítulos y conteo de partidas.
  - Aislamiento de datos: `MATERIALES`, `EQUIPOS` y `MANO DE OBRA` solo aportan conteos de métricas; `APU` solo aporta metadatos faltantes (`Fecha`, `Obra`, `Contratante`) sin contaminar `Código` ni `Monto`.
  - Prevención de archivos duplicados al volver a subir un mismo Excel.
  - Vista **Métricas** en `index.html` y `styles.css`: tasa de aprobación, barra de distribución por estado, tabla por vendedor y tabla por contratante/cliente.
  - Paginación de 150 filas por página en la **Vista del Excel** (abre directo en `PRESUPUESTO` marcado con `★`) y corrección de `z-index` y truncado de textos largos.
- **Verificación:** `node test_parser.js` ampliado con prueba completa de libro multi-hoja Datalaing/MAPREX; todas las pruebas pasaron.

### Prompt 3 — Archivo de contexto e historial de cambios
- **Fecha:** 2026-12-07
- **Solicitud:** Crear un archivo para guardar el contexto de cada prompt y dejar constancia de lo realizado.
- **Implementado:** Creación de `CONTEXTO_HISTORIAL.md` con propósito, arquitectura e historial cronológico de prompts.

### Prompt 4 — Cambio de nombre a "Lector de propuestas"
- **Fecha:** 2026-12-07
- **Solicitud:** Cambiar el nombre visible de la aplicación a "Lector de propuestas".
- **Implementado:** Actualización de título, encabezado e iniciales (`LP`) en `index.html`, nombre de archivo de respaldo en `app.js` (manteniendo `NandyGestorDB` en IndexedDB para conservar datos guardados) y actualización de `CONTEXTO_HISTORIAL.md`.

### Prompt 5 — Estado cancelado con motivo, nombre desde archivo, carga total + fallback MAPREX y tasa BCV
- **Fecha:** 2026-12-07
- **Solicitud:** Cambiar `pendiente` a `cancelado`, agregar campo de motivo para rechazados y cancelados, sacar el nombre del presupuesto del nombre del archivo Excel, verificar carga completa de los Excel y extraer la información faltante, y agregar columna con la tasa histórica del día del BCV según la fecha del Excel.
- **Implementado:**
  - `index.html` y `styles.css`: reemplazo de `pendiente` por `cancelado`, campo `Motivo de rechazo / cancelación` (visible para rechazados y cancelados), campo separado `Obra (detectada en Excel)`, columna `Tasa BCV` en tabla y modal (con equivalencia USD y botón `Sync BCV`), y banner de verificación de carga.
  - `app.js`: migración automática de registros previos `pendiente` -> `cancelado`; `nombre` siempre derivado del nombre de archivo (`fileNameToBudgetName`); lectura de rango real completo de cada hoja (`computeTrueRange` sin límite fijo de 5000 filas y leyendo `.xls/.xlsx/.xlsm/.xlsb/.csv` con `cellFormula: true`); cálculo automático de respaldo MAPREX (`computeMaprexTotalsIfMissing`) cuando las fórmulas del Excel vienen sin valores cacheados; integración con API histórica BCV (`https://ve.dolarapi.com/v1/historicos/dolares/oficial`) con caché en IndexedDB y búsqueda por fecha exacta o día hábil anterior.
- **Verificación:** `node test_parser.js` ampliado con pruebas de `cancelado`, nombre desde archivo, búsqueda BCV (exacta y fin de semana) y cálculo MAPREX sin caché de fórmulas.

### Prompt 6 — Corrección de caché de estado cancelado y visualización completa de datos de PRESUPUESTO
- **Fecha:** 2026-12-07
- **Solicitud:** Garantizar que no exista estado `pendiente` (solo `aprobado`, `rechazado`, `cancelado`) y resolver por qué no aparecían los datos de `PRESUPUESTO`.
- **Implementado:**
  - `index.html` y `styles.css`: parámetros de cache-busting (`?v=4`) para evitar que el navegador muestre la versión vieja con `pendiente`; nueva tabla **Datos del Presupuesto (partidas)** dentro del modal de resumen.
  - `app.js`: detección dinámica de columnas en catálogos, recálculo MAPREX también cuando `Total Presupuesto Bs.` viene en `0` o con error de fórmula (`#REF!`/`#VALUE!`), extracción de `partidasList` tanto con valores cacheados como recalculados, salto automático de página en **Vista del Excel** directo al inicio de `PRESUPUESTO` en archivos apilados, y normalización estricta en `init()` a los 3 estados válidos.
- **Verificación:** `node test_parser.js` aprobado (incluye prueba de archivo apilado con totales en `0`).

### Prompt 7 — Recálculo automático al iniciar para registros existentes y soporte multi-hoja APU
- **Fecha:** 2026-12-07
- **Solicitud:** Diagnosticar y plasmar los valores de `PRESUPUESTO` (`Subtotal Bs.`, `IVA 16 % Bs.`, `Total Presupuesto Bs.` y partidas) que aparecían en blanco en la vista del Excel pese a verse en Microsoft Excel.
- **Causa raíz:** Las exportaciones MAPREX guardan fórmulas sin valores cacheados (Excel las calcula al abrir, pero el archivo `.xlsx`/`.xls` no guarda los resultados), y los registros ya almacenados en IndexedDB no se recalculaban al recargar la página.
- **Implementado:**
  - `app.js`: recálculo automático en `init()` para registros guardados sin monto/partidas (actualizando IndexedDB al abrir); soporte para múltiples hojas APU; detección flexible de encabezados `MATERIALES`/`EQUIPOS`/`MANO DE OBRA`; relleno de fila `Otros Impuestos 0 % Bs.`; guardado inmediato en `Re-detectar`.
  - `index.html`: cache-busting actualizado a `?v=5`.
- **Verificación:** Fórmula APU verificada contra la captura real de Excel (Partida 57 `EST011`: Excel `237.204,26` vs calculado `237.204,27`) y `node test_parser.js` aprobado.

### Prompt 8 — Integración con MongoDB local (`server.js` + API REST)
- **Fecha:** 2026-12-08
- **Solicitud:** Crear el servidor y conectar la aplicación a MongoDB local (`lector_propuestas`), respetando la estructura flexible para Excel con campos variables, y explicar el paso a paso seguido.
- **Implementado:**
  - `package.json`: inicializado proyecto Node con `express` y `mongodb` (`npm start` → `node server.js`).
  - `server.js`: servidor Express + driver oficial `mongodb` conectado a `mongodb://127.0.0.1:27017` (DB `lector_propuestas`) con 3 colecciones e índices (`budgets`, `budget_sheets`, `settings`), soporte de documentos flexibles (`camposExtra` / `metrics`) y límite JSON de 50 MB.
  - `app.js` e `index.html` (`?v=6`): autodetección de backend vía `/api/health`, CRUD contra `/api/budgets`, carga diferida de hojas vía `/api/budgets/:id/sheets`, indicador de estado `MongoDB: lector_propuestas` en el pie de tabla, y respaldo automático en IndexedDB si se abre sin `server.js`.
- **Verificación:** `node test_parser.js` y prueba de integración real contra MongoDB local (`health`, `PUT`, `GET`, `GET sheets`, `DELETE`).

### Prompt 9 — Integración del logo de la empresa
- **Fecha:** 2026-12-08
- **Solicitud:** Agregar el logo de la empresa a la interfaz.
- **Implementado:** Guardado en `assets/logo.png` (198×65 px; las dos imágenes subidas eran idénticas). Agregado en el encabezado de `index.html` dentro de un contenedor oscuro (`.brand-logo-wrap` en `styles.css`) para dar contraste al texto blanco del logo, más favicon en la pestaña del navegador (`?v=7`).

---

## 4. Plantilla para próximos prompts

```markdown
### Prompt N — Título corto
- **Fecha:** YYYY-MM-DD
- **Solicitud:** Resumen del requerimiento.
- **Implementado:** Archivos modificados y cambios clave.
- **Verificación:** Comandos o pruebas ejecutadas.
```
