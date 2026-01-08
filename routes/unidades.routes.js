const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');

// GET /api/unidades/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const cacheKey = 'unidades_activas';
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, unidades: cached });
    const [rows] = await db.query('SELECT * FROM unidades_medida WHERE activo = "Y" ORDER BY nombre');
    cache.set(cacheKey, rows, 3600);
    res.json({ success: true, unidades: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/unidades/:empresaID/todos
router.get('/:empresaID/todos', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM unidades_medida ORDER BY nombre');
    res.json({ success: true, unidades: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
