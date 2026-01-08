const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/ventas/resumen/:empresaID/:sucursalID
router.get('/resumen/:empresaID/:sucursalID', async (req, res) => {
  try {
    const { empresaID, sucursalID } = req.params;
    const hoy = new Date().toISOString().split('T')[0];
    const [[resumen], [ultimas]] = await Promise.all([
      db.query(`SELECT COALESCE(SUM(total), 0) as total_hoy, COUNT(*) as tickets_hoy FROM ventas WHERE empresa_id = ? AND sucursal_id = ? AND DATE(fecha_hora) = ? AND estatus = 'PAGADA'`, [empresaID, sucursalID, hoy]),
      db.query(`SELECT v.venta_id, v.folio, v.total, v.fecha_hora, v.estatus, c.nombre as cliente_nombre FROM ventas v LEFT JOIN clientes c ON v.cliente_id = c.cliente_id WHERE v.empresa_id = ? AND v.sucursal_id = ? ORDER BY v.fecha_hora DESC LIMIT 10`, [empresaID, sucursalID])
    ]);
    res.json({ success: true, total_hoy: resumen[0].total_hoy, tickets_hoy: resumen[0].tickets_hoy, ultimas });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/ventas/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const { desde, hasta, sucursal } = req.query;
    let query = `SELECT v.venta_id, v.folio, v.fecha_hora, v.total, v.estatus, v.tipo_venta, c.nombre as cliente_nombre, u.nombre as usuario_nombre, (SELECT COUNT(*) FROM detalle_venta WHERE venta_id = v.venta_id) as num_productos FROM ventas v LEFT JOIN clientes c ON v.cliente_id = c.cliente_id LEFT JOIN usuarios u ON v.usuario_id = u.usuario_id WHERE v.empresa_id = ?`;
    const params = [req.params.empresaID];
    if (desde) { query += ' AND DATE(v.fecha_hora) >= ?'; params.push(desde); }
    if (hasta) { query += ' AND DATE(v.fecha_hora) <= ?'; params.push(hasta); }
    if (sucursal) { query += ' AND v.sucursal_id = ?'; params.push(sucursal); }
    query += ' ORDER BY v.fecha_hora DESC LIMIT 500';
    const [ventas] = await db.query(query, params);
    res.json({ success: true, ventas });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/ventas/detalle/:id
router.get('/detalle/:id', async (req, res) => {
  try {
    const [[ventas], [productos]] = await Promise.all([
      db.query(`SELECT v.*, c.nombre as cliente_nombre, u.nombre as usuario_nombre FROM ventas v LEFT JOIN clientes c ON v.cliente_id = c.cliente_id LEFT JOIN usuarios u ON v.usuario_id = u.usuario_id WHERE v.venta_id = ?`, [req.params.id]),
      db.query(`SELECT d.*, p.nombre as producto_nombre, p.unidad_venta as unidad FROM detalle_venta d LEFT JOIN productos p ON d.producto_id = p.producto_id WHERE d.venta_id = ?`, [req.params.id])
    ]);
    if (ventas.length === 0) return res.status(404).json({ success: false, error: 'Venta no encontrada' });
    res.json({ success: true, venta: ventas[0], productos });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/ventas/turno/:turnoID
router.get('/turno/:turnoID', async (req, res) => {
  try {
    const [ventas] = await db.query(`SELECT v.venta_id, v.folio, v.fecha_hora, v.total, v.pagado, v.estatus, v.tipo_venta, v.reabierta, c.nombre as cliente_nombre, u.nombre as usuario_nombre, (SELECT COUNT(*) FROM detalle_venta dv WHERE dv.venta_id = v.venta_id AND dv.estatus = 'ACTIVO') as num_productos FROM ventas v LEFT JOIN clientes c ON v.cliente_id = c.cliente_id LEFT JOIN usuarios u ON v.usuario_id = u.usuario_id WHERE v.turno_id = ? ORDER BY v.fecha_hora DESC`, [req.params.turnoID]);
    res.json({ success: true, ventas });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/ventas/detalle-completo/:ventaID
router.get('/detalle-completo/:ventaID', async (req, res) => {
  try {
    const { ventaID } = req.params;
    const [[ventas], [productos], [pagos], [historial]] = await Promise.all([
      db.query(`SELECT v.*, c.nombre as cliente_nombre, u.nombre as usuario_nombre FROM ventas v LEFT JOIN clientes c ON v.cliente_id = c.cliente_id LEFT JOIN usuarios u ON v.usuario_id = u.usuario_id WHERE v.venta_id = ?`, [ventaID]),
      db.query(`SELECT d.detalle_id, d.producto_id, d.descripcion, d.cantidad, d.cantidad_cancelada, d.precio_unitario, d.descuento_pct, d.descuento_monto, d.subtotal, d.estatus, p.nombre as producto_nombre, p.codigo_barras, p.unidad_venta as unidad FROM detalle_venta d LEFT JOIN productos p ON d.producto_id = p.producto_id WHERE d.venta_id = ? ORDER BY d.detalle_id`, [ventaID]),
      db.query(`SELECT p.pago_id, p.monto, p.referencia, p.estatus, p.fecha_hora, mp.nombre as metodo_nombre, mp.tipo FROM pagos p LEFT JOIN metodos_pago mp ON p.metodo_pago_id = mp.metodo_pago_id WHERE p.venta_id = ? ORDER BY p.fecha_hora DESC`, [ventaID]),
      db.query(`SELECT h.tipo_accion, h.descripcion, h.fecha, u.nombre as usuario_nombre FROM venta_historial h LEFT JOIN usuarios u ON h.usuario_id = u.usuario_id WHERE h.venta_id = ? ORDER BY h.fecha DESC`, [ventaID])
    ]);
    if (ventas.length === 0) return res.status(404).json({ success: false, error: 'Venta no encontrada' });
    res.json({ success: true, venta: ventas[0], productos, pagos, historial });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/ventas
router.post('/', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    const ventaId = generarID('VTA');
    
    const [folioRes] = await conn.query('SELECT COALESCE(MAX(folio), 0) + 1 as siguiente FROM ventas WHERE empresa_id = ? AND serie = ?', [d.empresa_id, 'A']);
    const folio = folioRes[0].siguiente;
    
    await conn.query(`INSERT INTO ventas (venta_id, empresa_id, sucursal_id, almacen_id, usuario_id, cliente_id, turno_id, tipo, serie, folio, fecha_hora, tipo_venta, tipo_precio, subtotal, descuento, total, pagado, cambio, estatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'A', ?, NOW(), ?, ?, ?, ?, ?, ?, ?, 'PAGADA')`,
      [ventaId, d.empresa_id, d.sucursal_id, d.almacen_id, d.usuario_id, d.cliente_id, d.turno_id, d.tipo || 'VENTA', folio, d.tipo_venta || 'CONTADO', d.tipo_precio || 1, d.subtotal, d.descuento || 0, d.total, d.pagado, d.cambio]);
    
    const [concRow] = await conn.query("SELECT concepto_id FROM conceptos_inventario WHERE empresa_id = ? AND codigo LIKE '%SAL%VTA%' LIMIT 1", [d.empresa_id]);
    const conceptoSalida = concRow[0]?.concepto_id;
    
    for (const item of d.items) {
      const detalleId = generarID('DET');
      const descuentoPct = item.descuento || 0;
      const descuentoMonto = item.descuentoMonto || ((item.precio_unitario * item.cantidad) * descuentoPct / 100);
      
      await conn.query(`INSERT INTO detalle_venta (detalle_id, venta_id, producto_id, descripcion, cantidad, unidad_id, precio_lista, precio_unitario, descuento_pct, descuento_monto, subtotal, estatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVO')`,
        [detalleId, ventaId, item.producto_id, item.descripcion, item.cantidad, item.unidad_id || 'PZ', item.precio_unitario, item.precio_unitario, descuentoPct, descuentoMonto, item.subtotal]);
      
      if (d.almacen_id && item.producto_id) {
        const cantidad = parseFloat(item.cantidad) || 0;
        const [invRow] = await conn.query('SELECT inventario_id, stock, costo_promedio FROM inventario WHERE almacen_id = ? AND producto_id = ?', [d.almacen_id, item.producto_id]);
        const existAnterior = parseFloat(invRow[0]?.stock) || 0;
        const existNueva = existAnterior - cantidad;
        const costoUnitario = parseFloat(invRow[0]?.costo_promedio) || 0;
        
        if (conceptoSalida) {
          const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
          await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, costo_total, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VENTA', ?, ?)`,
            [movId, d.empresa_id, d.sucursal_id, d.almacen_id, conceptoSalida, item.producto_id, -cantidad, costoUnitario, cantidad * costoUnitario, existAnterior, existNueva, ventaId, d.usuario_id]);
        }
        if (invRow.length > 0) await conn.query('UPDATE inventario SET stock = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?', [existNueva, d.almacen_id, item.producto_id]);
      }
    }
    
    if (d.pagos?.length > 0) {
      for (const pago of d.pagos) {
        const pagoId = generarID('PAG');
        await conn.query(`INSERT INTO pagos (pago_id, empresa_id, sucursal_id, venta_id, turno_id, metodo_pago_id, monto, usuario_id, estatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APLICADO')`,
          [pagoId, d.empresa_id, d.sucursal_id, ventaId, d.turno_id, pago.metodo_pago_id, pago.monto, d.usuario_id]);
      }
    }

    // PUNTOS
    if (d.cliente_id) {
      const [configRow] = await conn.query('SELECT * FROM config_empresa WHERE empresa_id = ?', [d.empresa_id]);
      const config = configRow[0];
      if (config?.puntos_activo === 'Y') {
        const puntosGanados = Math.floor(d.total / (config.puntos_por_peso || 10));
        const puntosUsados = parseFloat(d.puntos_usados) || 0;
        await conn.query('UPDATE ventas SET puntos_ganados = ?, puntos_usados = ? WHERE venta_id = ?', [puntosGanados, puntosUsados, ventaId]);
        const netoPuntos = puntosGanados - puntosUsados;
        await conn.query('UPDATE clientes SET puntos = COALESCE(puntos, 0) + ? WHERE cliente_id = ?', [netoPuntos, d.cliente_id]);
      }
    }

    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, fecha) VALUES (?, ?, 'CREACION', ?, ?, NOW())`,
      [historialId, ventaId, 'Venta creada. Total: $' + d.total.toFixed(2), d.usuario_id]);
    
    await conn.commit();
    res.json({ success: true, venta_id: ventaId, folio });
  } catch (e) { await conn.rollback(); console.error('Error crear venta:', e); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// PUT /api/ventas/cancelar/:id
router.put('/cancelar/:id', async (req, res) => {
  try {
    await db.query(`UPDATE ventas SET estatus = 'CANCELADA', motivo_cancelacion = ? WHERE venta_id = ?`, [req.body.motivo_cancelacion, req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/ventas/cancelar-completa/:ventaID
router.post('/cancelar-completa/:ventaID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { ventaID } = req.params;
    const { motivo_cancelacion, cancelado_por, autorizado_por } = req.body;
    
    const [ventas] = await conn.query('SELECT * FROM ventas WHERE venta_id = ?', [ventaID]);
    if (ventas.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Venta no encontrada' }); }
    
    const venta = ventas[0];
    const pagado = parseFloat(venta.pagado) || 0;
    
    await Promise.all([
      conn.query(`UPDATE ventas SET estatus = 'CANCELADA', motivo_cancelacion = ?, cancelado_por = ?, fecha_cancelacion = NOW() WHERE venta_id = ?`, [motivo_cancelacion, cancelado_por, ventaID]),
      conn.query(`UPDATE detalle_venta SET estatus = 'CANCELADO', motivo_cancelacion = 'Venta cancelada', cancelado_por = ?, fecha_cancelacion = NOW() WHERE venta_id = ?`, [cancelado_por, ventaID]),
      conn.query(`UPDATE pagos SET estatus = 'CANCELADO' WHERE venta_id = ?`, [ventaID])
    ]);
    
    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, datos_anteriores, fecha) VALUES (?, ?, 'CANCELACION', ?, ?, ?, NOW())`,
      [historialId, ventaID, 'Venta cancelada. Motivo: ' + motivo_cancelacion + '. Autorizado: ' + autorizado_por + '. Devolución: $' + pagado.toFixed(2), cancelado_por, JSON.stringify({ total: venta.total, pagado, estatus_anterior: venta.estatus })]);
    
    await conn.commit();
    res.json({ success: true, devolucion: pagado, message: 'Venta cancelada correctamente' });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/ventas/cancelar-producto/:detalleID
router.post('/cancelar-producto/:detalleID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { detalleID } = req.params;
    const { venta_id, cantidad_cancelar, motivo, cancelado_por, autorizado_por } = req.body;
    
    const [detalles] = await conn.query('SELECT * FROM detalle_venta WHERE detalle_id = ?', [detalleID]);
    if (detalles.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Producto no encontrado' }); }
    
    const detalle = detalles[0];
    const precioUnit = parseFloat(detalle.precio_unitario) || 0;
    const cantidadActual = parseFloat(detalle.cantidad) || 0;
    const cantidadCancelar = Math.min(parseFloat(cantidad_cancelar), cantidadActual);
    const devolucion = cantidadCancelar * precioUnit;
    
    const [ventaRow] = await conn.query('SELECT empresa_id, sucursal_id, almacen_id FROM ventas WHERE venta_id = ?', [venta_id]);
    const venta = ventaRow[0];
    
    if (cantidadCancelar >= cantidadActual) {
      await conn.query(`UPDATE detalle_venta SET estatus = 'CANCELADO', cantidad_cancelada = ?, motivo_cancelacion = ?, cancelado_por = ?, fecha_cancelacion = NOW() WHERE detalle_id = ?`, [cantidadCancelar, motivo, cancelado_por, detalleID]);
    } else {
      await conn.query(`UPDATE detalle_venta SET cantidad = cantidad - ?, cantidad_cancelada = COALESCE(cantidad_cancelada, 0) + ?, subtotal = (cantidad - ?) * precio_unitario WHERE detalle_id = ?`, [cantidadCancelar, cantidadCancelar, cantidadCancelar, detalleID]);
    }
    
    if (venta?.almacen_id && detalle.producto_id) {
      const [concRow] = await conn.query("SELECT concepto_id FROM conceptos_inventario WHERE empresa_id = ? AND (codigo LIKE '%ENT%DEV%' OR codigo LIKE '%ENT%CAN%' OR tipo = 'ENTRADA') LIMIT 1", [venta.empresa_id]);
      const conceptoEntrada = concRow[0]?.concepto_id;
      
      const [invRow] = await conn.query('SELECT inventario_id, stock, costo_promedio FROM inventario WHERE almacen_id = ? AND producto_id = ?', [venta.almacen_id, detalle.producto_id]);
      const existAnterior = parseFloat(invRow[0]?.stock) || 0;
      const existNueva = existAnterior + cantidadCancelar;
      const costoUnitario = parseFloat(invRow[0]?.costo_promedio) || 0;
      
      if (conceptoEntrada) {
        const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
        await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, costo_total, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, usuario_id, notas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CANCELACION', ?, ?, ?)`,
          [movId, venta.empresa_id, venta.sucursal_id, venta.almacen_id, conceptoEntrada, detalle.producto_id, cantidadCancelar, costoUnitario, cantidadCancelar * costoUnitario, existAnterior, existNueva, venta_id, cancelado_por, 'Cancelación de producto']);
      }
      
      if (invRow.length > 0) await conn.query('UPDATE inventario SET stock = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?', [existNueva, venta.almacen_id, detalle.producto_id]);
      else {
        const invId = 'INV' + Date.now() + Math.random().toString(36).substr(2, 5);
        await conn.query(`INSERT INTO inventario (inventario_id, empresa_id, almacen_id, producto_id, stock, costo_promedio, ultimo_movimiento) VALUES (?, ?, ?, ?, ?, ?, NOW())`, [invId, venta.empresa_id, venta.almacen_id, detalle.producto_id, cantidadCancelar, costoUnitario]);
      }
    }
    
    const [nuevoTotalRes] = await conn.query(`SELECT COALESCE(SUM(subtotal), 0) as nuevo_total FROM detalle_venta WHERE venta_id = ? AND estatus = 'ACTIVO'`, [venta_id]);
    const nuevoTotal = parseFloat(nuevoTotalRes[0].nuevo_total) || 0;
    await conn.query('UPDATE ventas SET total = ? WHERE venta_id = ?', [nuevoTotal, venta_id]);
    
    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, datos_anteriores, fecha) VALUES (?, ?, 'PRODUCTO_CANCELADO', ?, ?, ?, NOW())`,
      [historialId, venta_id, 'Producto cancelado: ' + (detalle.descripcion || 'Producto') + ' x' + cantidadCancelar + '. Motivo: ' + motivo + '. Devolución: $' + devolucion.toFixed(2), cancelado_por, JSON.stringify({ producto_id: detalle.producto_id, cantidad_cancelada: cantidadCancelar })]);
    
    await conn.commit();
    res.json({ success: true, devolucion, nuevo_total: nuevoTotal, stock_devuelto: cantidadCancelar });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/ventas/cambiar-pago/:pagoID
router.post('/cambiar-pago/:pagoID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { pagoID } = req.params;
    const { venta_id, nuevo_metodo_id, referencia, motivo, modificado_por, autorizado_por } = req.body;
    
    const [[pagos], [nuevoMetodo]] = await Promise.all([
      conn.query(`SELECT p.*, mp.nombre as metodo_nombre FROM pagos p LEFT JOIN metodos_pago mp ON p.metodo_pago_id = mp.metodo_pago_id WHERE p.pago_id = ?`, [pagoID]),
      conn.query('SELECT nombre FROM metodos_pago WHERE metodo_pago_id = ?', [nuevo_metodo_id])
    ]);
    
    if (pagos.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Pago no encontrado' }); }
    const pagoAnterior = pagos[0];
    const nuevoMetodoNombre = nuevoMetodo[0]?.nombre || 'Nuevo método';
    
    await conn.query(`UPDATE pagos SET estatus = 'CANCELADO', motivo_cancelacion = ? WHERE pago_id = ?`, ['Cambio de método: ' + motivo, pagoID]);
    
    const nuevoPagoId = generarID('PAG');
    await conn.query(`INSERT INTO pagos (pago_id, empresa_id, sucursal_id, venta_id, turno_id, metodo_pago_id, monto, referencia, usuario_id, reemplaza_pago_id, estatus, fecha_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APLICADO', NOW())`,
      [nuevoPagoId, pagoAnterior.empresa_id, pagoAnterior.sucursal_id, venta_id, pagoAnterior.turno_id, nuevo_metodo_id, pagoAnterior.monto, referencia || null, modificado_por, pagoID]);
    
    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, datos_anteriores, fecha) VALUES (?, ?, 'CAMBIO_PAGO', ?, ?, ?, NOW())`,
      [historialId, venta_id, 'Cambio método: ' + (pagoAnterior.metodo_nombre || 'Anterior') + ' → ' + nuevoMetodoNombre + '. Monto: $' + parseFloat(pagoAnterior.monto).toFixed(2) + '. Autorizado: ' + autorizado_por, modificado_por, JSON.stringify({ pago_anterior: pagoID, metodo_anterior: pagoAnterior.metodo_pago_id })]);
    
    await conn.commit();
    res.json({ success: true, nuevo_pago_id: nuevoPagoId });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/ventas/reabrir/:ventaID
router.post('/reabrir/:ventaID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { ventaID } = req.params;
    const { usuario_id, autorizado_por } = req.body;
    
    await conn.query(`UPDATE ventas SET reabierta = 'Y', fecha_reapertura = NOW() WHERE venta_id = ?`, [ventaID]);
    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, fecha) VALUES (?, ?, 'REAPERTURA', ?, ?, NOW())`, [historialId, ventaID, 'Venta reabierta. Autorizado: ' + autorizado_por, usuario_id]);
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/ventas/cobrar-complemento/:ventaID
router.post('/cobrar-complemento/:ventaID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { ventaID } = req.params;
    const { monto_cobrado, metodo_pago_id, cambio, productos_nuevos, nuevo_total, usuario_id, turno_id } = req.body;
    
    const [ventas] = await conn.query('SELECT * FROM ventas WHERE venta_id = ?', [ventaID]);
    if (ventas.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Venta no encontrada' }); }
    const venta = ventas[0];
    const pagadoAnterior = parseFloat(venta.pagado) || 0;
    
    if (productos_nuevos?.length > 0) {
      for (const item of productos_nuevos) {
        const detalleId = generarID('DET');
        await conn.query(`INSERT INTO detalle_venta (detalle_id, venta_id, producto_id, descripcion, cantidad, unidad_id, precio_lista, precio_unitario, descuento_pct, subtotal, estatus, es_agregado_reapertura) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVO', 'Y')`,
          [detalleId, ventaID, item.producto_id, item.descripcion, item.cantidad, item.unidad_id || 'PZ', item.precio_unitario, item.precio_unitario, item.descuento || 0, item.subtotal]);
      }
    }
    
    const pagoId = generarID('PAG');
    await conn.query(`INSERT INTO pagos (pago_id, empresa_id, sucursal_id, venta_id, turno_id, metodo_pago_id, monto, usuario_id, estatus, es_complemento) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APLICADO', 'Y')`,
      [pagoId, venta.empresa_id, venta.sucursal_id, ventaID, turno_id, metodo_pago_id, monto_cobrado, usuario_id]);
    
    await conn.query(`UPDATE ventas SET total = ?, pagado = pagado + ?, cambio = COALESCE(cambio, 0) + ?, estatus = 'PAGADA', reabierta = 'Y' WHERE venta_id = ?`, [nuevo_total, monto_cobrado, cambio || 0, ventaID]);
    
    const historialId = generarID('HIST');
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, fecha) VALUES (?, ?, 'COMPLEMENTO_PAGO', ?, ?, NOW())`,
      [historialId, ventaID, 'Pago complementario: $' + monto_cobrado.toFixed(2) + '. Nuevo total: $' + nuevo_total.toFixed(2), usuario_id]);
    
    await conn.commit();
    res.json({ success: true, folio: venta.folio, nuevo_total, total_pagado: pagadoAnterior + monto_cobrado });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/ventas/guardar-reabierta/:ventaID
router.post('/guardar-reabierta/:ventaID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { ventaID } = req.params;
    const { productos_nuevos, productos_modificados, productos_eliminados, nuevo_total, devolucion, pago_nuevo, usuario_id, turno_id } = req.body;
    
    const [ventas] = await conn.query('SELECT * FROM ventas WHERE venta_id = ?', [ventaID]);
    if (ventas.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Venta no encontrada' }); }
    const venta = ventas[0];
    
    if (productos_nuevos?.length > 0) {
      for (const item of productos_nuevos) {
        const detalleId = generarID('DET');
        await conn.query(`INSERT INTO detalle_venta (detalle_id, venta_id, producto_id, descripcion, cantidad, unidad_id, precio_lista, precio_unitario, descuento_pct, subtotal, estatus, es_agregado_reapertura) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVO', 'Y')`,
          [detalleId, ventaID, item.producto_id, item.descripcion, item.cantidad, item.unidad_id || 'PZ', item.precio_unitario, item.precio_unitario, item.descuento || 0, item.subtotal]);
      }
    }
    
    if (productos_modificados?.length > 0) {
      for (const mod of productos_modificados) {
        await conn.query(`UPDATE detalle_venta SET cantidad = ?, precio_unitario = ?, subtotal = ? * ? WHERE detalle_id = ?`, [mod.cantidad_nueva, mod.precio_nuevo, mod.cantidad_nueva, mod.precio_nuevo, mod.detalle_id]);
      }
    }
    
    if (productos_eliminados?.length > 0) {
      for (const elim of productos_eliminados) {
        await conn.query(`UPDATE detalle_venta SET estatus = 'CANCELADO', motivo_cancelacion = 'Eliminado en reapertura', cancelado_por = ?, fecha_cancelacion = NOW() WHERE detalle_id = ?`, [usuario_id, elim.detalle_id]);
      }
    }
    
    if (devolucion?.monto > 0) {
      const devId = generarID('DEV');
      await conn.query(`INSERT INTO devoluciones (devolucion_id, empresa_id, sucursal_id, venta_id, turno_id, monto, metodo_devolucion, tipo_metodo, referencia, notas, usuario_id, fecha_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [devId, venta.empresa_id, venta.sucursal_id, ventaID, turno_id, devolucion.monto, devolucion.metodo_pago_id || 'EFECTIVO', devolucion.tipo, devolucion.referencia || null, devolucion.notas || null, usuario_id]);
      await conn.query(`UPDATE ventas SET pagado = pagado - ? WHERE venta_id = ?`, [devolucion.monto, ventaID]);
    }
    
    if (pago_nuevo?.monto > 0) {
      const pagoId = generarID('PAG');
      await conn.query(`INSERT INTO pagos (pago_id, empresa_id, sucursal_id, venta_id, turno_id, metodo_pago_id, monto, usuario_id, estatus, es_complemento) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APLICADO', 'Y')`,
        [pagoId, venta.empresa_id, venta.sucursal_id, ventaID, turno_id, pago_nuevo.metodo_pago_id, pago_nuevo.monto, usuario_id]);
      await conn.query(`UPDATE ventas SET pagado = pagado + ?, cambio = COALESCE(cambio, 0) + ? WHERE venta_id = ?`, [pago_nuevo.monto, pago_nuevo.cambio || 0, ventaID]);
    }
    
    await conn.query(`UPDATE ventas SET total = ?, reabierta = 'Y', estatus = 'PAGADA' WHERE venta_id = ?`, [nuevo_total, ventaID]);
    
    const historialId = generarID('HIST');
    let descripcion = 'Venta reabierta modificada. Nuevo total: $' + nuevo_total.toFixed(2);
    if (devolucion?.monto > 0) descripcion += '. Devolución: $' + devolucion.monto.toFixed(2);
    if (pago_nuevo?.monto > 0) descripcion += '. Cobro adicional: $' + pago_nuevo.monto.toFixed(2);
    await conn.query(`INSERT INTO venta_historial (historial_id, venta_id, tipo_accion, descripcion, usuario_id, fecha) VALUES (?, ?, 'MODIFICACION_REAPERTURA', ?, ?, NOW())`, [historialId, ventaID, descripcion, usuario_id]);
    
    await conn.commit();
    res.json({ success: true, folio: venta.folio, nuevo_total });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

module.exports = router;
