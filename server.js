'use strict';

const path = require('path');
const express = require('express');
const { MongoClient } = require('mongodb');

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_DB = process.env.MONGODB_DB || 'lector_propuestas';

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));

let db;
let budgetsCol;
let sheetsCol;
let settingsCol;

async function connectMongo() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(MONGODB_DB);
  budgetsCol = db.collection('budgets');
  sheetsCol = db.collection('budget_sheets');
  settingsCol = db.collection('settings');

  // Indexes for fast filtering, sorting, and non-duplicate lookups
  await budgetsCol.createIndex({ id: 1 }, { unique: true });
  await budgetsCol.createIndex({ estado: 1 });
  await budgetsCol.createIndex({ fecha: -1 });
  await budgetsCol.createIndex({ vendedor: 1 });
  await sheetsCol.createIndex({ budgetId: 1 }, { unique: true });
  await settingsCol.createIndex({ key: 1 }, { unique: true });

  return client;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: MONGODB_DB });
});

// List all budgets (lightweight: without heavy sheets array)
app.get('/api/budgets', async (_req, res) => {
  try {
    const docs = await budgetsCol.find({}, { projection: { _id: 0 } }).toArray();
    res.json(docs);
  } catch (err) {
    console.error('GET /api/budgets error:', err);
    res.status(500).json({ error: 'Error consultando presupuestos' });
  }
});

// Lazy-load Excel sheets for a single budget
app.get('/api/budgets/:id/sheets', async (req, res) => {
  try {
    const doc = await sheetsCol.findOne(
      { budgetId: req.params.id },
      { projection: { _id: 0, sheets: 1 } }
    );
    res.json({ sheets: doc ? doc.sheets : [] });
  } catch (err) {
    console.error('GET /api/budgets/:id/sheets error:', err);
    res.status(500).json({ error: 'Error consultando hojas del Excel' });
  }
});

// Upsert a budget (flexible document: supports variable Excel fields + camposExtra)
app.put('/api/budgets/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = { ...(req.body || {}), id, updatedAt: Date.now() };
    const { sheets, ...meta } = body;

    await budgetsCol.replaceOne({ id }, meta, { upsert: true });

    if (Array.isArray(sheets)) {
      await sheetsCol.replaceOne(
        { budgetId: id },
        { budgetId: id, sheets, updatedAt: Date.now() },
        { upsert: true }
      );
    }

    res.json({ ok: true, id });
  } catch (err) {
    console.error('PUT /api/budgets/:id error:', err);
    res.status(500).json({ error: 'Error guardando presupuesto' });
  }
});

// Delete a budget and its Excel sheets
app.delete('/api/budgets/:id', async (req, res) => {
  try {
    const id = req.params.id;
    await Promise.all([
      budgetsCol.deleteOne({ id }),
      sheetsCol.deleteOne({ budgetId: id }),
    ]);
    res.json({ ok: true, id });
  } catch (err) {
    console.error('DELETE /api/budgets/:id error:', err);
    res.status(500).json({ error: 'Error eliminando presupuesto' });
  }
});

// Settings (cell template + BCV cache)
app.get('/api/settings/:key', async (req, res) => {
  try {
    const doc = await settingsCol.findOne(
      { key: req.params.key },
      { projection: { _id: 0 } }
    );
    res.json(doc || null);
  } catch (err) {
    console.error('GET /api/settings/:key error:', err);
    res.status(500).json({ error: 'Error consultando configuración' });
  }
});

app.put('/api/settings/:key', async (req, res) => {
  try {
    const key = req.params.key;
    const value = req.body ? req.body.value : null;
    await settingsCol.replaceOne({ key }, { key, value, updatedAt: Date.now() }, { upsert: true });
    res.json({ ok: true, key });
  } catch (err) {
    console.error('PUT /api/settings/:key error:', err);
    res.status(500).json({ error: 'Error guardando configuración' });
  }
});

// Fallback to index.html
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

if (require.main === module) {
  connectMongo()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Lector de propuestas corriendo en http://localhost:${PORT} (MongoDB: ${MONGODB_DB})`);
      });
    })
    .catch((err) => {
      console.error('No se pudo conectar a MongoDB en', MONGODB_URI, err.message);
      process.exit(1);
    });
}

module.exports = { app, connectMongo };
