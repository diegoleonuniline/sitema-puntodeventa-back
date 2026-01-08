const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/inventario/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const { almacen_id } = req.query;
    let sql = `SELECT i.*, p.nombre as producto_nombre, p.codigo_barras, p.codigo_interno, p.stock_minimo, a.nombre as almacen_nombre FROM inventario i JOIN productos p ON i.producto_id = p.producto_id JOIN almacenes a ON i.almacen_id = a.almacen_id WHERE i.empresa_id = ?`;
    const params = [req.params.empresaID];
    if (almacen_id) { sql += ' AND i.almacen_id = ?'; params.push(almacen_id); }
    sql += ' ORDER BY p.nombre';
    const [rows] = await db.query(sql, params);
    res.json({ success: true, inventario: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/inventario/conceptos/:empresaID
router.get('/conceptos/:empresaID', async (req, res) => {
  try { const [rows] = await db.query(`SELECT * FROM conceptos_inventario WHERE empresa_id = ? AND activo = 'Y' ORDER BY tipo, nombre`, [req.params.empresaID]); res.json({ success: true, conceptos: rows }); }
  catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/inventario/movimientos/:empresaID
router.get('/movimientos/:empresaID', async (req, res) => {
  try {
    const { almacen_id, concepto_id, tipo, desde, hasta } = req.query;
    let sql = `SELECT m.*, p.nombre as producto_nombre, a.nombre as almacen_nombre, c.nombre as concepto_nombre, c.tipo as concepto_tipo, u.nombre as usuario_nombre FROM movimientos_inventario m JOIN productos p ON m.producto_id = p.producto_id JOIN almacenes a ON m.almacen_id = a.almacen_id JOIN conceptos_inventario c ON m.concepto_id = c.concepto_id LEFT JOIN usuarios u ON m.usuario_id = u.usuario_id WHERE m.empresa_id = ?`;
    const params = [req.params.empresaID];
    if (almacen_id) { sql += ' AND m.almacen_id = ?'; params.push(almacen_id); }
    if (concepto_id) { sql += ' AND m.concepto_id = ?'; params.push(concepto_id); }
    if (tipo) { sql += ' AND c.tipo = ?'; params.push(tipo); }
    if (desde) { sql += ' AND DATE(m.fecha) >= ?'; params.push(desde); }
    if (hasta) { sql += ' AND DATE(m.fecha) <= ?'; params.push(hasta); }
    sql += ' ORDER BY m.fecha DESC LIMIT 500';
    const [rows] = await db.query(sql, params);
    res.json({ success: true, movimientos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/inventario/ajuste
router.post('/ajuste', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { empresa_id, almacen_id, concepto_id, usuario_id, fecha, referencia, notas, productos } = req.body;
    
    const [almRow] = await conn.query('SELECT sucursal_id FROM almacenes WHERE almacen_id = ?', [almacen_id]);
    const sucursal_id = almRow[0]?.sucursal_id;
    if (!sucursal_id) { await conn.rollback(); return res.status(400).json({ success: false, error: 'Almacén no válido' }); }
    
    const [concRow] = await conn.query('SELECT tipo FROM conceptos_inventario WHERE concepto_id = ?', [concepto_id]);
    const tipoConcepto = concRow[0]?.tipo || 'ENTRADA';
    
    for (const item of productos) {
      const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
      const costoUnitario = parseFloat(item.costo_unitario || item.costo) || 0;
      const cantidad = parseFloat(item.cantidad) || 0;
      
      const [invRow] = await conn.query('SELECT stock, costo_promedio FROM inventario WHERE almacen_id = ? AND producto_id = ?', [almacen_id, item.producto_id]);
      const existAnterior = parseFloat(invRow[0]?.stock) || 0;
      const costoAnterior = parseFloat(invRow[0]?.costo_promedio) || costoUnitario;
      
      const cantidadMov = tipoConcepto === 'ENTRADA' ? cantidad : -cantidad;
      const existNueva = existAnterior + cantidadMov;
      
      let nuevoCosto = costoAnterior;
      if (tipoConcepto === 'ENTRADA' && costoUnitario > 0 && cantidad > 0) {
        const valorAnterior = existAnterior * costoAnterior;
        const valorNuevo = cantidad * costoUnitario;
        nuevoCosto = existNueva > 0 ? (valorAnterior + valorNuevo) / existNueva : costoUnitario;
      }
      
      await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, costo_total, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, fecha, usuario_id, notas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AJUSTE', ?, ?, ?, ?)`,
        [movId, empresa_id, sucursal_id, almacen_id, concepto_id, item.producto_id, cantidadMov, costoUnitario, Math.abs(cantidadMov) * costoUnitario, existAnterior, existNueva, referencia || null, fecha || new Date(), usuario_id, notas || null]);
      
      if (invRow.length > 0) await conn.query(`UPDATE inventario SET stock = ?, costo_promedio = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?`, [existNueva, nuevoCosto, almacen_id, item.producto_id]);
      else {
        const invId = 'INV' + Date.now() + Math.random().toString(36).substr(2, 5);
        await conn.query(`INSERT INTO inventario (inventario_id, empresa_id, almacen_id, producto_id, stock, costo_promedio, ultimo_movimiento) VALUES (?, ?, ?, ?, ?, ?, NOW())`, [invId, empresa_id, almacen_id, item.producto_id, existNueva, costoUnitario]);
      }
    }
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

module.exports = router;
