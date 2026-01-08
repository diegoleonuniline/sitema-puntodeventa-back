const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/usuarios/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const [rows] = await db.query(`SELECT u.*, s.nombre as sucursal_nombre FROM usuarios u LEFT JOIN sucursales s ON u.sucursal_id = s.sucursal_id WHERE u.empresa_id = ? AND u.activo = 'Y' ORDER BY u.nombre`, [req.params.empresaID]);
    res.json({ success: true, usuarios: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/usuarios
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('USR');
    await db.query(`INSERT INTO usuarios (usuario_id, empresa_id, sucursal_id, email, contrasena, nombre, rol, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, d.empresa_id, d.sucursal_id, d.email, d.contrasena, d.nombre, d.rol, d.activo || 'Y']);
    res.json({ success: true, id, usuario_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/usuarios/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    if (d.contrasena) {
      await db.query(`UPDATE usuarios SET nombre=?, contrasena=?, rol=?, sucursal_id=?, activo=? WHERE usuario_id=?`,
        [d.nombre, d.contrasena, d.rol, d.sucursal_id, d.activo, req.params.id]);
    } else {
      await db.query(`UPDATE usuarios SET nombre=?, rol=?, sucursal_id=?, activo=? WHERE usuario_id=?`,
        [d.nombre, d.rol, d.sucursal_id, d.activo, req.params.id]);
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/usuarios/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE usuarios SET activo = "N" WHERE usuario_id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
