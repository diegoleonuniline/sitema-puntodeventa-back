const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');

// GET /api/empresas/:id
router.get('/:id', async (req, res) => {
  try {
    const cacheKey = `empresa_${req.params.id}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, empresa: cached });

    const [rows] = await db.query('SELECT * FROM empresas WHERE empresa_id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ success: false, error: 'No encontrada' });

    cache.set(cacheKey, rows[0], 600);
    res.json({ success: true, empresa: rows[0] });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/empresas/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE empresas SET nombre=?, rfc=?, telefono=?, email=?, direccion=?, regimen_fiscal=?, codigo_postal=? WHERE empresa_id=?`,
      [d.nombre, d.rfc, d.telefono, d.email, d.direccion, d.regimen_fiscal, d.codigo_postal, req.params.id]);
    cache.invalidate(`empresa_${req.params.id}`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
