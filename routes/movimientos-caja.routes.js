const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/movimientos-caja/:turnoID
router.get('/:turnoID', async (req, res) => {
  try {
    const [rows] = await db.query(`SELECT m.movimiento_id, m.tipo, m.monto, m.concepto, m.referencia, m.notas, m.fecha_hora, u.nombre as usuario_nombre FROM movimientos_caja m JOIN usuarios u ON m.usuario_id = u.usuario_id WHERE m.turno_id = ? ORDER BY m.fecha_hora DESC`, [req.params.turnoID]);
    res.json({ success: true, movimientos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/movimientos-caja
router.post('/', async (req, res) => {
  try {
    const { turno_id, empresa_id, sucursal_id, usuario_id, tipo, monto, concepto, referencia, notas } = req.body;
    const [turnos] = await db.query('SELECT estado FROM turnos WHERE turno_id = ?', [turno_id]);
    if (turnos.length === 0 || turnos[0].estado !== 'ABIERTO') return res.status(400).json({ success: false, error: 'El turno no está abierto' });
    
    const id = generarID('MOV');
    await db.query(`INSERT INTO movimientos_caja (movimiento_id, turno_id, empresa_id, sucursal_id, usuario_id, tipo, monto, concepto, referencia, notas, fecha_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [id, turno_id, empresa_id, sucursal_id, usuario_id, tipo, monto, concepto, referencia || null, notas || null]);
    res.json({ success: true, movimiento_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
