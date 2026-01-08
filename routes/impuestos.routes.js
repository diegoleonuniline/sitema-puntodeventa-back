const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/impuestos/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const cacheKey = `impuestos_${req.params.empresaID}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, impuestos: cached, data: cached });
    const [rows] = await db.query('SELECT * FROM impuestos WHERE empresa_id = ? AND activo = "Y" ORDER BY nombre', [req.params.empresaID]);
    cache.set(cacheKey, rows, 600);
    res.json({ success: true, impuestos: rows, data: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/impuestos/:empresaID/todos
router.get('/:empresaID/todos', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM impuestos WHERE empresa_id = ? ORDER BY nombre', [req.params.empresaID]);
    res.json({ success: true, impuestos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/impuestos
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('IMP');
    await db.query(`INSERT INTO impuestos (impuesto_id, empresa_id, nombre, tipo, valor, incluido_en_precio, aplica_ventas, aplica_compras, cuenta_contable, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.empresa_id, d.nombre, d.tipo || 'PORCENTAJE', d.valor || 0, d.incluido_en_precio || 'Y', d.aplica_ventas || 'Y', d.aplica_compras || 'Y', d.cuenta_contable]);
    cache.invalidate(`impuestos_${d.empresa_id}`);
    res.json({ success: true, id, impuesto_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/impuestos/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE impuestos SET nombre=?, tipo=?, valor=?, incluido_en_precio=?, aplica_ventas=?, aplica_compras=?, cuenta_contable=?, activo=? WHERE impuesto_id=?`,
      [d.nombre, d.tipo, d.valor, d.incluido_en_precio, d.aplica_ventas, d.aplica_compras, d.cuenta_contable, d.activo, req.params.id]);
    cache.invalidate('impuestos_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/impuestos/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE impuestos SET activo = "N" WHERE impuesto_id = ?', [req.params.id]);
    cache.invalidate('impuestos_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
