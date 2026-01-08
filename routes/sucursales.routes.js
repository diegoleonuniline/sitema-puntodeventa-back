const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/sucursales/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const cacheKey = `sucursales_${req.params.empresaID}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, sucursales: cached });

    const [rows] = await db.query('SELECT *, activa as activo FROM sucursales WHERE empresa_id = ? ORDER BY nombre', [req.params.empresaID]);
    cache.set(cacheKey, rows, 300);
    res.json({ success: true, sucursales: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/sucursales
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('SUC');
    await db.query(`INSERT INTO sucursales (sucursal_id, empresa_id, codigo, nombre, tipo, direccion, colonia, ciudad, estado, codigo_postal, telefono, email, responsable, horario_apertura, horario_cierre, dias_operacion, permite_venta, permite_compra, permite_traspaso, activa) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, d.empresa_id, d.codigo, d.nombre, d.tipo || 'TIENDA', d.direccion, d.colonia, d.ciudad, d.estado, d.codigo_postal, d.telefono, d.email, d.responsable, d.horario_apertura, d.horario_cierre, d.dias_operacion || 'L,M,X,J,V,S', d.permite_venta || 'Y', d.permite_compra || 'Y', d.permite_traspaso || 'Y', d.activo || 'Y']);
    cache.invalidate(`sucursales_${d.empresa_id}`);
    res.json({ success: true, id, sucursal_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/sucursales/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE sucursales SET codigo=?, nombre=?, tipo=?, direccion=?, colonia=?, ciudad=?, estado=?, codigo_postal=?, telefono=?, email=?, responsable=?, horario_apertura=?, horario_cierre=?, dias_operacion=?, permite_venta=?, permite_compra=?, permite_traspaso=?, activa=? WHERE sucursal_id=?`,
      [d.codigo, d.nombre, d.tipo, d.direccion, d.colonia, d.ciudad, d.estado, d.codigo_postal, d.telefono, d.email, d.responsable, d.horario_apertura, d.horario_cierre, d.dias_operacion, d.permite_venta, d.permite_compra, d.permite_traspaso, d.activo, req.params.id]);
    cache.invalidate('sucursales_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/sucursales/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE sucursales SET activa = "N" WHERE sucursal_id = ?', [req.params.id]);
    cache.invalidate('sucursales_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
