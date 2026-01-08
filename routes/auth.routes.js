const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const db = require('../db');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { usuario, email, password } = req.body;
    const loginEmail = email || usuario;
    if (!loginEmail || !password) return res.status(400).json({ success: false, error: 'Email y contraseña requeridos' });

    const [usuarios] = await db.query(`
      SELECT u.usuario_id, u.email, u.nombre, u.rol, u.contrasena, u.empresa_id, u.sucursal_id,
             e.nombre as empresa_nombre, e.activa as empresa_activa, s.nombre as sucursal_nombre,
             a.almacen_id, a.nombre as almacen_nombre
      FROM usuarios u
      JOIN empresas e ON u.empresa_id = e.empresa_id
      JOIN sucursales s ON u.sucursal_id = s.sucursal_id
      LEFT JOIN almacenes a ON a.sucursal_id = s.sucursal_id AND a.es_punto_venta = 'Y'
      WHERE u.email = ? AND u.activo = 'Y' LIMIT 1
    `, [loginEmail.toLowerCase().trim()]);

    if (usuarios.length === 0) return res.status(401).json({ success: false, error: 'Usuario no encontrado' });
    const user = usuarios[0];
    if (user.contrasena !== password) return res.status(401).json({ success: false, error: 'Contraseña incorrecta' });
    if (user.empresa_activa !== 'Y') return res.status(401).json({ success: false, error: 'Empresa inactiva' });

    const token = jwt.sign({
      usuario_id: user.usuario_id, email: user.email, nombre: user.nombre, rol: user.rol,
      empresa_id: user.empresa_id, sucursal_id: user.sucursal_id, almacen_id: user.almacen_id
    }, process.env.JWT_SECRET, { expiresIn: '24h' });

    db.query('UPDATE usuarios SET ultimo_acceso = NOW() WHERE usuario_id = ?', [user.usuario_id]);

    res.json({
      success: true, token, usuario: {
        id: user.usuario_id, email: user.email, nombre: user.nombre, rol: user.rol,
        empresa_id: user.empresa_id, empresa_nombre: user.empresa_nombre,
        sucursal_id: user.sucursal_id, sucursal_nombre: user.sucursal_nombre, almacen_id: user.almacen_id
      }
    });
  } catch (e) { console.error('Error login:', e); res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/auth/verificar
router.get('/verificar', async (req, res) => {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ success: false, error: 'Token requerido' });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    res.json({ success: true, usuario: decoded });
  } catch (e) { res.status(401).json({ success: false, error: 'Token inválido' }); }
});

// POST /api/auth/validar-admin
router.post('/validar-admin', async (req, res) => {
  try {
    const { empresa_id, password } = req.body;
    if (!password) return res.json({ success: false, error: 'Clave requerida' });

    const [admins] = await db.query(`
      SELECT usuario_id, nombre FROM usuarios 
      WHERE empresa_id = ? AND contrasena = ? AND rol IN ('SuperAdmin', 'Admin', 'Gerente', 'Supervisor') AND activo = 'Y' LIMIT 1
    `, [empresa_id, password]);

    if (admins.length > 0) return res.json({ success: true, admin: admins[0].nombre, usuario_id: admins[0].usuario_id });
    res.json({ success: false, error: 'Clave incorrecta' });
  } catch (e) { res.json({ success: false, error: 'Error del servidor' }); }
});

module.exports = router;
