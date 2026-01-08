const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/almacenes/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const [almacenes] = await db.query(`SELECT a.almacen_id, a.codigo, a.nombre, a.tipo, a.es_punto_venta, a.permite_negativo, a.sucursal_id, s.nombre as sucursal_nombre, a.activo FROM almacenes a LEFT JOIN sucursales s ON a.sucursal_id = s.sucursal_id WHERE a.empresa_id = ? AND a.activo = 'Y' ORDER BY a.nombre`, [req.params.empresaID]);
    res.json({ success: true, almacenes });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/almacenes
router.post('/', async (req, res) => {
  try {
    const { empresa_id, sucursal_id, codigo, nombre, tipo } = req.body;
    const almacen_id = 'ALM' + Date.now();
    await db.query(`INSERT INTO almacenes (almacen_id, empresa_id, sucursal_id, codigo, nombre, tipo, activo) VALUES (?, ?, ?, ?, ?, ?, 'Y')`,
      [almacen_id, empresa_id, sucursal_id, codigo || null, nombre, tipo || 'PRINCIPAL']);
    res.json({ success: true, almacen_id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
