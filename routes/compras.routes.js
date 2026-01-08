const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/compras/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const { desde, hasta, proveedor, estatus, tipo } = req.query;
    let query = `SELECT c.compra_id, c.folio, c.fecha, c.total, c.saldo, c.estatus, c.tipo, p.nombre_comercial as proveedor_nombre, u.nombre as usuario_nombre, s.nombre as sucursal_nombre, (SELECT COUNT(*) FROM detalle_compra WHERE compra_id = c.compra_id) as num_productos FROM compras c LEFT JOIN proveedores p ON c.proveedor_id = p.proveedor_id LEFT JOIN usuarios u ON c.usuario_id = u.usuario_id LEFT JOIN sucursales s ON c.sucursal_id = s.sucursal_id WHERE c.empresa_id = ?`;
    const params = [req.params.empresaID];
    if (desde) { query += ' AND DATE(c.fecha) >= ?'; params.push(desde); }
    if (hasta) { query += ' AND DATE(c.fecha) <= ?'; params.push(hasta); }
    if (proveedor) { query += ' AND c.proveedor_id = ?'; params.push(proveedor); }
    if (estatus) { query += ' AND c.estatus = ?'; params.push(estatus); }
    if (tipo) { query += ' AND c.tipo = ?'; params.push(tipo); }
    query += ' ORDER BY c.fecha DESC LIMIT 500';
    const [compras] = await db.query(query, params);
    res.json({ success: true, compras });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/compras/detalle/:compraID
router.get('/detalle/:compraID', async (req, res) => {
  try {
    const { compraID } = req.params;
    const [[compras], [productos], [pagos]] = await Promise.all([
      db.query(`SELECT c.*, p.nombre_comercial as proveedor_nombre, p.rfc as proveedor_rfc, p.telefono as proveedor_telefono, p.email as proveedor_email, u.nombre as usuario_nombre, s.nombre as sucursal_nombre, a.nombre as almacen_nombre FROM compras c LEFT JOIN proveedores p ON c.proveedor_id = p.proveedor_id LEFT JOIN usuarios u ON c.usuario_id = u.usuario_id LEFT JOIN sucursales s ON c.sucursal_id = s.sucursal_id LEFT JOIN almacenes a ON c.almacen_id = a.almacen_id WHERE c.compra_id = ?`, [compraID]),
      db.query(`SELECT d.*, pr.nombre as producto_nombre, pr.codigo_barras FROM detalle_compra d LEFT JOIN productos pr ON d.producto_id = pr.producto_id WHERE d.compra_id = ?`, [compraID]),
      db.query(`SELECT pc.*, mp.nombre as metodo_nombre, u.nombre as usuario_nombre FROM pago_compras pc LEFT JOIN metodos_pago mp ON pc.metodo_pago_id = mp.metodo_pago_id LEFT JOIN usuarios u ON pc.usuario_id = u.usuario_id WHERE pc.compra_id = ? AND pc.estatus = 'APLICADO' ORDER BY pc.fecha_pago DESC`, [compraID])
    ]);
    if (compras.length === 0) return res.status(404).json({ success: false, error: 'Compra no encontrada' });
    res.json({ success: true, compra: compras[0], productos, pagos });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/compras
router.post('/', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    const compraId = generarID('COM');
    const [folioRes] = await conn.query('SELECT COALESCE(MAX(CAST(folio AS UNSIGNED)), 0) + 1 as siguiente FROM compras WHERE empresa_id = ? AND tipo = ?', [d.empresa_id, d.tipo || 'COMPRA']);
    const folio = folioRes[0].siguiente;
    
    await conn.query(`INSERT INTO compras (compra_id, empresa_id, sucursal_id, almacen_id, proveedor_id, usuario_id, tipo, serie, folio, fecha, fecha_entrega, fecha_vencimiento, moneda_id, tipo_cambio, subtotal, descuento, impuestos, total, saldo, notas, estatus, factura_uuid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [compraId, d.empresa_id, d.sucursal_id, d.almacen_id, d.proveedor_id, d.usuario_id, d.tipo || 'COMPRA', d.serie || 'C', folio, d.fecha_entrega, d.fecha_vencimiento, d.moneda_id || 'MXN', d.tipo_cambio || 1, d.subtotal || 0, d.descuento || 0, d.impuestos || 0, d.total || 0, d.total || 0, d.notas, d.estatus || 'BORRADOR', d.factura_uuid]);
    
    if (d.productos?.length > 0) {
      for (const item of d.productos) {
        const detalleId = generarID('DCOM');
        await conn.query(`INSERT INTO detalle_compra (detalle_id, compra_id, producto_id, descripcion, cantidad, cantidad_recibida, unidad_id, costo_unitario, descuento_pct, descuento_monto, impuesto_pct, impuesto_monto, subtotal, lote, fecha_caducidad) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [detalleId, compraId, item.producto_id, item.descripcion, item.cantidad, 0, item.unidad_id || 'PZ', item.costo_unitario, item.descuento_pct || 0, item.descuento_monto || 0, item.impuesto_pct || 0, item.impuesto_monto || 0, item.subtotal, item.lote, item.fecha_caducidad]);
      }
    }
    await conn.commit();
    res.json({ success: true, compra_id: compraId, folio });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// PUT /api/compras/:compraID
router.put('/:compraID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { compraID } = req.params;
    const d = req.body;
    
    const [pagosRes] = await conn.query(`SELECT COALESCE(SUM(monto), 0) as total_pagado FROM pago_compras WHERE compra_id = ? AND estatus = 'APLICADO'`, [compraID]);
    const totalPagado = parseFloat(pagosRes[0].total_pagado) || 0;
    let nuevoSaldo = d.total !== undefined ? Math.max(0, parseFloat(d.total) - totalPagado) : null;
    
    await conn.query(`UPDATE compras SET proveedor_id = COALESCE(?, proveedor_id), almacen_id = COALESCE(?, almacen_id), fecha_entrega = COALESCE(?, fecha_entrega), fecha_vencimiento = COALESCE(?, fecha_vencimiento), moneda_id = COALESCE(?, moneda_id), tipo_cambio = COALESCE(?, tipo_cambio), subtotal = COALESCE(?, subtotal), descuento = COALESCE(?, descuento), impuestos = COALESCE(?, impuestos), total = COALESCE(?, total), saldo = COALESCE(?, saldo), notas = COALESCE(?, notas), estatus = COALESCE(?, estatus), factura_uuid = COALESCE(?, factura_uuid) WHERE compra_id = ?`,
      [d.proveedor_id, d.almacen_id, d.fecha_entrega, d.fecha_vencimiento, d.moneda_id, d.tipo_cambio, d.subtotal, d.descuento, d.impuestos, d.total, nuevoSaldo, d.notas, d.estatus, d.factura_uuid, compraID]);
    
    if (d.productos !== undefined) {
      await conn.query('DELETE FROM detalle_compra WHERE compra_id = ?', [compraID]);
      if (d.productos?.length > 0) {
        for (const item of d.productos) {
          const detalleId = generarID('DCOM');
          await conn.query(`INSERT INTO detalle_compra (detalle_id, compra_id, producto_id, descripcion, cantidad, cantidad_recibida, unidad_id, costo_unitario, descuento_pct, descuento_monto, impuesto_pct, impuesto_monto, subtotal, lote, fecha_caducidad) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [detalleId, compraID, item.producto_id, item.descripcion, item.cantidad, item.cantidad_recibida || 0, item.unidad_id || 'PZ', item.costo_unitario, item.descuento_pct || 0, item.descuento_monto || 0, item.impuesto_pct || 0, item.impuesto_monto || 0, item.subtotal, item.lote, item.fecha_caducidad]);
        }
      }
    }
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/compras/recibir/:compraID
router.post('/recibir/:compraID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { compraID } = req.params;
    const { productos, usuario_id } = req.body;
    
    const [compraRow] = await conn.query('SELECT empresa_id, sucursal_id, almacen_id FROM compras WHERE compra_id = ?', [compraID]);
    const compra = compraRow[0];
    if (!compra?.almacen_id) { await conn.rollback(); return res.status(400).json({ success: false, error: 'Compra sin almacén' }); }
    
    const [concRow] = await conn.query("SELECT concepto_id FROM conceptos_inventario WHERE empresa_id = ? AND codigo LIKE '%ENT%COM%' LIMIT 1", [compra.empresa_id]);
    const conceptoEntrada = concRow[0]?.concepto_id;
    
    let todoRecibido = true;
    for (const item of productos) {
      const cantidadRecibir = parseFloat(item.cantidad_recibir) || 0;
      if (cantidadRecibir <= 0) continue;
      
      await conn.query(`UPDATE detalle_compra SET cantidad_recibida = cantidad_recibida + ? WHERE detalle_id = ?`, [cantidadRecibir, item.detalle_id]);
      
      const [det] = await conn.query('SELECT producto_id, cantidad, cantidad_recibida, costo_unitario FROM detalle_compra WHERE detalle_id = ?', [item.detalle_id]);
      if (det.length > 0) {
        const detalle = det[0];
        if (parseFloat(detalle.cantidad_recibida) < parseFloat(detalle.cantidad)) todoRecibido = false;
        
        const costoUnitario = parseFloat(detalle.costo_unitario) || 0;
        const [invRow] = await conn.query('SELECT inventario_id, stock, costo_promedio FROM inventario WHERE almacen_id = ? AND producto_id = ?', [compra.almacen_id, detalle.producto_id]);
        const existAnterior = parseFloat(invRow[0]?.stock) || 0;
        const costoAnterior = parseFloat(invRow[0]?.costo_promedio) || costoUnitario;
        const existNueva = existAnterior + cantidadRecibir;
        
        let nuevoCosto = costoAnterior;
        if (costoUnitario > 0 && cantidadRecibir > 0) {
          const valorAnterior = existAnterior * costoAnterior;
          const valorNuevo = cantidadRecibir * costoUnitario;
          nuevoCosto = existNueva > 0 ? (valorAnterior + valorNuevo) / existNueva : costoUnitario;
        }
        
        if (conceptoEntrada) {
          const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
          await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, costo_total, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPRA', ?, ?)`,
            [movId, compra.empresa_id, compra.sucursal_id, compra.almacen_id, conceptoEntrada, detalle.producto_id, cantidadRecibir, costoUnitario, cantidadRecibir * costoUnitario, existAnterior, existNueva, compraID, usuario_id]);
        }
        
        if (invRow.length > 0) await conn.query(`UPDATE inventario SET stock = ?, costo_promedio = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?`, [existNueva, nuevoCosto, compra.almacen_id, detalle.producto_id]);
        else {
          const invId = 'INV' + Date.now() + Math.random().toString(36).substr(2, 5);
          await conn.query(`INSERT INTO inventario (inventario_id, empresa_id, almacen_id, producto_id, stock, costo_promedio, ultimo_movimiento) VALUES (?, ?, ?, ?, ?, ?, NOW())`, [invId, compra.empresa_id, compra.almacen_id, detalle.producto_id, existNueva, costoUnitario]);
        }
      }
    }
    
    const nuevoEstatus = todoRecibido ? 'RECIBIDA' : 'PARCIAL';
    await conn.query('UPDATE compras SET estatus = ? WHERE compra_id = ?', [nuevoEstatus, compraID]);
    
    await conn.commit();
    res.json({ success: true, estatus: nuevoEstatus });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// PUT /api/compras/cancelar/:compraID
router.put('/cancelar/:compraID', async (req, res) => {
  try { await db.query('UPDATE compras SET estatus = "CANCELADA" WHERE compra_id = ?', [req.params.compraID]); res.json({ success: true }); }
  catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/compras/:compraID
router.delete('/:compraID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { compraID } = req.params;
    const [compra] = await conn.query('SELECT estatus FROM compras WHERE compra_id = ?', [compraID]);
    if (compra.length === 0) return res.status(404).json({ success: false, error: 'Compra no encontrada' });
    if (compra[0].estatus !== 'BORRADOR') return res.status(400).json({ success: false, error: 'Solo borradores' });
    
    await Promise.all([
      conn.query('DELETE FROM detalle_compra WHERE compra_id = ?', [compraID]),
      conn.query('DELETE FROM compras WHERE compra_id = ?', [compraID])
    ]);
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// GET /api/compras/kpis/:empresaID
router.get('/kpis/:empresaID', async (req, res) => {
  try {
    const { empresaID } = req.params;
    const [[hoy], [mes], [pendientes], [porRecibir]] = await Promise.all([
      db.query(`SELECT COALESCE(SUM(total), 0) as total, COUNT(*) as cantidad FROM compras WHERE empresa_id = ? AND DATE(fecha) = CURDATE() AND estatus != 'CANCELADA'`, [empresaID]),
      db.query(`SELECT COALESCE(SUM(total), 0) as total, COUNT(*) as cantidad FROM compras WHERE empresa_id = ? AND MONTH(fecha) = MONTH(CURDATE()) AND YEAR(fecha) = YEAR(CURDATE()) AND estatus != 'CANCELADA'`, [empresaID]),
      db.query(`SELECT COALESCE(SUM(saldo), 0) as total, COUNT(*) as cantidad FROM compras WHERE empresa_id = ? AND saldo > 0 AND estatus != 'CANCELADA'`, [empresaID]),
      db.query(`SELECT COUNT(*) as cantidad FROM compras WHERE empresa_id = ? AND estatus IN ('PENDIENTE', 'PARCIAL')`, [empresaID])
    ]);
    res.json({ success: true, hoy: hoy[0], mes: mes[0], pendientes: pendientes[0], por_recibir: porRecibir[0].cantidad });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/compras/cuentas-pagar/:empresaID
router.get('/cuentas-pagar/:empresaID', async (req, res) => {
  try {
    const [cuentas] = await db.query(`SELECT p.proveedor_id, p.nombre_comercial as proveedor_nombre, COUNT(c.compra_id) as num_compras, COALESCE(SUM(c.saldo), 0) as saldo_total, MIN(c.fecha_vencimiento) as proxima_vencimiento FROM proveedores p LEFT JOIN compras c ON p.proveedor_id = c.proveedor_id AND c.saldo > 0 AND c.estatus != 'CANCELADA' WHERE p.empresa_id = ? AND p.activo = 'Y' GROUP BY p.proveedor_id, p.nombre_comercial HAVING saldo_total > 0 ORDER BY saldo_total DESC`, [req.params.empresaID]);
    res.json({ success: true, cuentas });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PAGOS COMPRAS
router.get('/pagos/compra/:compraID', async (req, res) => {
  try { const [pagos] = await db.query(`SELECT pc.*, mp.nombre as metodo_nombre, cb.banco, u.nombre as usuario_nombre FROM pago_compras pc LEFT JOIN metodos_pago mp ON pc.metodo_pago_id = mp.metodo_pago_id LEFT JOIN cuentas_bancarias cb ON pc.cuenta_bancaria_id = cb.cuenta_id LEFT JOIN usuarios u ON pc.usuario_id = u.usuario_id WHERE pc.compra_id = ? ORDER BY pc.fecha_pago DESC`, [req.params.compraID]); res.json({ success: true, pagos }); }
  catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

router.post('/pagos', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    const pagoId = generarID('PCOM');
    
    await conn.query(`INSERT INTO pago_compras (pago_compra_id, empresa_id, sucursal_id, compra_id, proveedor_id, metodo_pago_id, cuenta_bancaria_id, monto, fecha_pago, fecha_vencimiento, referencia, notas, comprobante_url, usuario_id, estatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?, ?, 'APLICADO')`,
      [pagoId, d.empresa_id, d.sucursal_id, d.compra_id, d.proveedor_id, d.metodo_pago_id, d.cuenta_bancaria_id, d.monto, d.fecha_vencimiento, d.referencia, d.notas, d.comprobante_url, d.usuario_id]);
    
    await conn.query(`UPDATE compras SET saldo = saldo - ? WHERE compra_id = ?`, [d.monto, d.compra_id]);
    
    const [compra] = await conn.query('SELECT saldo FROM compras WHERE compra_id = ?', [d.compra_id]);
    if (compra.length > 0 && parseFloat(compra[0].saldo) <= 0) await conn.query('UPDATE compras SET saldo = 0 WHERE compra_id = ?', [d.compra_id]);
    
    await conn.commit();
    res.json({ success: true, pago_compra_id: pagoId });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

router.put('/pagos/cancelar/:pagoID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { pagoID } = req.params;
    
    const [pago] = await conn.query('SELECT * FROM pago_compras WHERE pago_compra_id = ?', [pagoID]);
    if (pago.length === 0) return res.status(404).json({ success: false, error: 'Pago no encontrado' });
    
    await Promise.all([
      conn.query('UPDATE pago_compras SET estatus = "CANCELADO" WHERE pago_compra_id = ?', [pagoID]),
      conn.query('UPDATE compras SET saldo = saldo + ? WHERE compra_id = ?', [pago[0].monto, pago[0].compra_id])
    ]);
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

module.exports = router;
