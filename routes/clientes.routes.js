const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/clientes/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT cliente_id, nombre, telefono, email, tipo_precio, permite_credito, limite_credito, saldo, activo FROM clientes WHERE empresa_id = ? AND activo = "Y" ORDER BY nombre', [req.params.empresaID]);
    res.json({ success: true, clientes: rows, data: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/clientes/detalle/:id
router.get('/detalle/:id', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM clientes WHERE cliente_id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ success: false, error: 'No encontrado' });
    res.json({ success: true, data: rows[0] });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/clientes/:clienteID/puntos
router.get('/:clienteID/puntos', async (req, res) => {
  try {
    const [cliente] = await db.query('SELECT puntos FROM clientes WHERE cliente_id = ?', [req.params.clienteID]);
    if (cliente.length === 0) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });

    const [historial] = await db.query(`
      SELECT v.venta_id, v.folio, v.fecha_hora, v.total, v.puntos_ganados, v.puntos_usados 
      FROM ventas v 
      WHERE v.cliente_id = ? AND v.estatus = 'PAGADA' AND (v.puntos_ganados > 0 OR v.puntos_usados > 0)
      ORDER BY v.fecha_hora DESC LIMIT 50
    `, [req.params.clienteID]);

    res.json({ success: true, puntos: cliente[0].puntos || 0, historial });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/clientes/:clienteID/redimir-puntos
router.post('/:clienteID/redimir-puntos', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { clienteID } = req.params;
    const { puntos_redimir, empresa_id } = req.body;

    const [configRow] = await conn.query('SELECT * FROM config_empresa WHERE empresa_id = ?', [empresa_id]);
    const config = configRow[0];
    if (!config || config.puntos_activo !== 'Y') {
      await conn.rollback();
      return res.status(400).json({ success: false, error: 'Sistema de puntos no activo' });
    }

    const [clienteRow] = await conn.query('SELECT puntos FROM clientes WHERE cliente_id = ?', [clienteID]);
    const puntosActuales = parseFloat(clienteRow[0]?.puntos) || 0;

    if (puntos_redimir > puntosActuales) {
      await conn.rollback();
      return res.status(400).json({ success: false, error: 'Puntos insuficientes' });
    }

    if (puntos_redimir < config.puntos_minimo_redimir) {
      await conn.rollback();
      return res.status(400).json({ success: false, error: `Mínimo ${config.puntos_minimo_redimir} puntos para redimir` });
    }

    const valorDescuento = puntos_redimir * parseFloat(config.punto_valor_redencion);

    await conn.commit();
    res.json({
      success: true,
      puntos_redimir,
      valor_descuento: valorDescuento,
      puntos_restantes: puntosActuales - puntos_redimir
    });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/clientes
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('CLI');
    await db.query(`INSERT INTO clientes (cliente_id, empresa_id, nombre, telefono, email, direccion, rfc, tipo_precio, permite_credito, limite_credito, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.empresa_id, d.nombre, d.telefono, d.email, d.direccion, d.rfc, d.tipo_precio || 1, d.permite_credito || 'N', d.limite_credito || 0]);
    cache.invalidate(`pos_${d.empresa_id}`);
    res.json({ success: true, id, cliente_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/clientes/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE clientes SET nombre=?, telefono=?, email=?, direccion=?, rfc=?, tipo_precio=?, permite_credito=?, limite_credito=?, activo=? WHERE cliente_id=?`,
      [d.nombre, d.telefono, d.email, d.direccion, d.rfc, d.tipo_precio, d.permite_credito, d.limite_credito, d.activo || 'Y', req.params.id]);
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/clientes/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE clientes SET activo = "N" WHERE cliente_id = ?', [req.params.id]);
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
