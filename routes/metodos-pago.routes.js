const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/metodos-pago/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const cacheKey = `metodos_${req.params.empresaID}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, metodos: cached });
    const [rows] = await db.query('SELECT * FROM metodos_pago WHERE empresa_id = ? AND activo = "Y" ORDER BY orden, nombre', [req.params.empresaID]);
    cache.set(cacheKey, rows, 600);
    res.json({ success: true, metodos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/metodos-pago/:empresaID/todos
router.get('/:empresaID/todos', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM metodos_pago WHERE empresa_id = ? ORDER BY orden, nombre', [req.params.empresaID]);
    res.json({ success: true, metodos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/metodos-pago
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('MP');
    await db.query(`INSERT INTO metodos_pago (metodo_pago_id, empresa_id, nombre, tipo, requiere_referencia, permite_cambio, comision_porcentaje, comision_fija, cuenta_contable, orden, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.empresa_id, d.nombre, d.tipo || 'EFECTIVO', d.requiere_referencia || 'N', d.permite_cambio || 'N', d.comision_porcentaje || 0, d.comision_fija || 0, d.cuenta_contable, d.orden || 0]);
    cache.invalidate(`metodos_${d.empresa_id}`);
    cache.invalidate(`pos_${d.empresa_id}`);
    res.json({ success: true, id, metodo_pago_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/metodos-pago/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE metodos_pago SET nombre=?, tipo=?, requiere_referencia=?, permite_cambio=?, comision_porcentaje=?, comision_fija=?, cuenta_contable=?, orden=?, activo=? WHERE metodo_pago_id=?`,
      [d.nombre, d.tipo, d.requiere_referencia, d.permite_cambio, d.comision_porcentaje, d.comision_fija, d.cuenta_contable, d.orden, d.activo, req.params.id]);
    cache.invalidate('metodos_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/metodos-pago/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE metodos_pago SET activo = "N" WHERE metodo_pago_id = ?', [req.params.id]);
    cache.invalidate('metodos_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
