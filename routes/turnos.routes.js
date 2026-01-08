const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/turnos/activo/:sucursalID/:usuarioID
router.get('/activo/:sucursalID/:usuarioID', async (req, res) => {
  try {
    const [turnos] = await db.query(`SELECT t.turno_id, t.fecha_apertura, t.saldo_inicial, t.estado, u.nombre as usuario_nombre FROM turnos t JOIN usuarios u ON t.usuario_id = u.usuario_id WHERE t.sucursal_id = ? AND t.estado = 'ABIERTO' ORDER BY t.fecha_apertura DESC LIMIT 1`, [req.params.sucursalID]);
    if (turnos.length > 0) res.json({ success: true, turno: turnos[0], activo: true });
    else res.json({ success: true, turno: null, activo: false });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/turnos/abrir
router.post('/abrir', async (req, res) => {
  try {
    const { empresa_id, sucursal_id, caja_id, usuario_id, saldo_inicial } = req.body;
    const [abiertos] = await db.query('SELECT turno_id FROM turnos WHERE sucursal_id = ? AND estado = "ABIERTO"', [sucursal_id]);
    if (abiertos.length > 0) return res.status(400).json({ success: false, error: 'Ya existe un turno abierto' });
    
    const id = generarID('TUR');
    await db.query(`INSERT INTO turnos (turno_id, empresa_id, sucursal_id, caja_id, usuario_id, fecha_apertura, saldo_inicial, estado) VALUES (?, ?, ?, ?, ?, NOW(), ?, 'ABIERTO')`,
      [id, empresa_id, sucursal_id, caja_id || null, usuario_id, saldo_inicial || 0]);
    res.json({ success: true, turno_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/turnos/resumen/:turnoID
router.get('/resumen/:turnoID', async (req, res) => {
  try {
    const { turnoID } = req.params;
    const [turnos] = await db.query('SELECT * FROM turnos WHERE turno_id = ?', [turnoID]);
    if (turnos.length === 0) return res.status(404).json({ success: false, error: 'Turno no encontrado' });
    
    const turno = turnos[0];
    const saldoInicial = parseFloat(turno.saldo_inicial) || 0;
    
    const [[ventasRes], [pagosPorMetodo], [movimientos]] = await Promise.all([
      db.query(`SELECT COUNT(CASE WHEN estatus = 'PAGADA' THEN 1 END) as cantidad_ventas, COALESCE(SUM(CASE WHEN estatus = 'PAGADA' THEN total ELSE 0 END), 0) as total_ventas, COUNT(CASE WHEN estatus = 'CANCELADA' THEN 1 END) as cantidad_canceladas, COALESCE(SUM(CASE WHEN estatus = 'CANCELADA' THEN total ELSE 0 END), 0) as total_canceladas FROM ventas WHERE turno_id = ?`, [turnoID]),
      db.query(`SELECT mp.metodo_pago_id, mp.nombre as metodo_nombre, COALESCE(mp.tipo, 'EFECTIVO') as tipo, COUNT(p.pago_id) as cantidad_pagos, COALESCE(SUM(p.monto), 0) as total FROM metodos_pago mp LEFT JOIN pagos p ON mp.metodo_pago_id = p.metodo_pago_id AND p.turno_id = ? AND p.estatus = 'APLICADO' WHERE mp.empresa_id = ? AND mp.activo = 'Y' GROUP BY mp.metodo_pago_id, mp.nombre, mp.tipo ORDER BY mp.orden, mp.nombre`, [turnoID, turno.empresa_id]),
      db.query(`SELECT tipo, COALESCE(SUM(monto), 0) as total, COUNT(*) as cantidad FROM movimientos_caja WHERE turno_id = ? GROUP BY tipo`, [turnoID])
    ]);
    
    let ingresos = 0, egresos = 0, cantIngresos = 0, cantEgresos = 0;
    movimientos.forEach(m => {
      if (m.tipo === 'INGRESO') { ingresos = parseFloat(m.total) || 0; cantIngresos = m.cantidad || 0; }
      else { egresos = parseFloat(m.total) || 0; cantEgresos = m.cantidad || 0; }
    });
    
    let efectivoVentas = 0;
    const pagosMapeados = pagosPorMetodo.map(p => {
      const total = parseFloat(p.total) || 0;
      if ((p.tipo || '').toUpperCase() === 'EFECTIVO') efectivoVentas += total;
      return { metodo_pago_id: p.metodo_pago_id, nombre: p.metodo_nombre || 'Sin nombre', tipo: p.tipo || 'EFECTIVO', cantidad: parseInt(p.cantidad_pagos) || 0, total };
    });
    
    const efectivoEsperado = saldoInicial + efectivoVentas + ingresos - egresos;
    
    res.json({
      success: true, turno,
      ventas: { cantidad_ventas: parseInt(ventasRes[0].cantidad_ventas) || 0, total_ventas: parseFloat(ventasRes[0].total_ventas) || 0, cantidad_canceladas: parseInt(ventasRes[0].cantidad_canceladas) || 0, total_canceladas: parseFloat(ventasRes[0].total_canceladas) || 0 },
      pagos_por_metodo: pagosMapeados,
      movimientos: { ingresos, egresos, cant_ingresos: cantIngresos, cant_egresos: cantEgresos },
      efectivo_esperado: efectivoEsperado
    });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/turnos/cerrar/:turnoID
router.post('/cerrar/:turnoID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { turnoID } = req.params;
    const { efectivo_declarado, observaciones, cerrado_por } = req.body;
    
    const [turnos] = await conn.query('SELECT * FROM turnos WHERE turno_id = ?', [turnoID]);
    if (turnos.length === 0) { await conn.rollback(); return res.status(404).json({ success: false, error: 'Turno no encontrado' }); }
    
    const turno = turnos[0];
    const saldoInicial = parseFloat(turno.saldo_inicial) || 0;
    
    const [[ventas], [pagos], [creditos], [movimientos]] = await Promise.all([
      conn.query(`SELECT COUNT(CASE WHEN estatus = 'PAGADA' THEN 1 END) as cantidad_ventas, COALESCE(SUM(CASE WHEN estatus = 'PAGADA' THEN total ELSE 0 END), 0) as total_ventas, COUNT(CASE WHEN estatus = 'CANCELADA' THEN 1 END) as cantidad_canceladas, COALESCE(SUM(CASE WHEN estatus = 'CANCELADA' THEN total ELSE 0 END), 0) as ventas_canceladas, COALESCE(SUM(CASE WHEN estatus = 'PAGADA' THEN (subtotal * COALESCE(descuento, 0) / 100) ELSE 0 END), 0) as descuentos_otorgados FROM ventas WHERE turno_id = ?`, [turnoID]),
      conn.query(`SELECT COALESCE(mp.tipo, 'EFECTIVO') as tipo, COALESCE(SUM(p.monto), 0) as total FROM pagos p JOIN metodos_pago mp ON p.metodo_pago_id = mp.metodo_pago_id WHERE p.turno_id = ? AND p.estatus = 'APLICADO' GROUP BY mp.tipo`, [turnoID]),
      conn.query(`SELECT COALESCE(SUM(total), 0) as total FROM ventas WHERE turno_id = ? AND tipo_venta = 'CREDITO' AND estatus = 'PAGADA'`, [turnoID]),
      conn.query(`SELECT tipo, COALESCE(SUM(monto), 0) as total FROM movimientos_caja WHERE turno_id = ? GROUP BY tipo`, [turnoID])
    ]);
    
    let ventasEfectivo = 0, ventasTarjeta = 0, ventasTransferencia = 0, ventasOtros = 0;
    pagos.forEach(p => {
      const tipo = (p.tipo || 'EFECTIVO').toUpperCase();
      const total = parseFloat(p.total) || 0;
      if (tipo === 'EFECTIVO') ventasEfectivo = total;
      else if (tipo.includes('TARJETA')) ventasTarjeta += total;
      else if (tipo === 'TRANSFERENCIA') ventasTransferencia = total;
      else ventasOtros += total;
    });
    
    const ventasCredito = parseFloat(creditos[0].total) || 0;
    let ingresos = 0, egresos = 0;
    movimientos.forEach(m => { if (m.tipo === 'INGRESO') ingresos = parseFloat(m.total) || 0; else egresos = parseFloat(m.total) || 0; });
    
    const efectivoEsperado = saldoInicial + ventasEfectivo + ingresos - egresos;
    const efectivoDeclaradoNum = parseFloat(efectivo_declarado) || 0;
    const diferencia = efectivoDeclaradoNum - efectivoEsperado;
    const totalVentas = ventasEfectivo + ventasTarjeta + ventasTransferencia + ventasCredito + ventasOtros;
    
    await conn.query(`UPDATE turnos SET fecha_cierre = NOW(), ventas_efectivo = ?, ventas_tarjeta = ?, ventas_transferencia = ?, ventas_credito = ?, ventas_otros = ?, total_ventas = ?, cantidad_ventas = ?, ventas_canceladas = ?, cantidad_canceladas = ?, descuentos_otorgados = ?, ingresos = ?, egresos = ?, efectivo_esperado = ?, efectivo_declarado = ?, diferencia = ?, observaciones = ?, cerrado_por = ?, estado = 'CERRADO' WHERE turno_id = ?`,
      [ventasEfectivo, ventasTarjeta, ventasTransferencia, ventasCredito, ventasOtros, totalVentas, ventas[0].cantidad_ventas || 0, ventas[0].ventas_canceladas || 0, ventas[0].cantidad_canceladas || 0, ventas[0].descuentos_otorgados || 0, ingresos, egresos, efectivoEsperado, efectivoDeclaradoNum, diferencia, observaciones, cerrado_por, turnoID]);
    
    await conn.commit();
    res.json({ success: true, corte: { saldo_inicial: saldoInicial, ventas_efectivo: ventasEfectivo, ventas_tarjeta: ventasTarjeta, ventas_transferencia: ventasTransferencia, ventas_credito: ventasCredito, ventas_otros: ventasOtros, total_ventas: totalVentas, cantidad_ventas: ventas[0].cantidad_ventas || 0, cantidad_canceladas: ventas[0].cantidad_canceladas || 0, descuentos_otorgados: parseFloat(ventas[0].descuentos_otorgados) || 0, ingresos, egresos, efectivo_esperado: efectivoEsperado, efectivo_declarado: efectivoDeclaradoNum, diferencia }});
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/turnos/reabrir/:turnoID
router.post('/reabrir/:turnoID', async (req, res) => {
  try {
    const { turnoID } = req.params;
    const { autorizado_por } = req.body;
    await db.query(`UPDATE turnos SET estado = 'ABIERTO', fecha_cierre = NULL, efectivo_declarado = NULL, diferencia = NULL, observaciones = CONCAT(COALESCE(observaciones, ''), ' [REABIERTO por ', ?, ' el ', NOW(), ']') WHERE turno_id = ?`, [autorizado_por, turnoID]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
