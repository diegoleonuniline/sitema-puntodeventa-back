const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/traspasos/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const { estatus, almacen_origen_id, almacen_destino_id } = req.query;
    let sql = `SELECT t.*, ao.nombre as almacen_origen_nombre, ad.nombre as almacen_destino_nombre, (SELECT COUNT(*) FROM detalle_traspaso WHERE traspaso_id = t.traspaso_id) as total_productos FROM traspasos t JOIN almacenes ao ON t.almacen_origen_id = ao.almacen_id JOIN almacenes ad ON t.almacen_destino_id = ad.almacen_id WHERE t.empresa_id = ?`;
    const params = [req.params.empresaID];
    if (estatus) { sql += ' AND t.estatus = ?'; params.push(estatus); }
    if (almacen_origen_id) { sql += ' AND t.almacen_origen_id = ?'; params.push(almacen_origen_id); }
    if (almacen_destino_id) { sql += ' AND t.almacen_destino_id = ?'; params.push(almacen_destino_id); }
    sql += ' ORDER BY t.fecha_solicitud DESC';
    const [rows] = await db.query(sql, params);
    res.json({ success: true, traspasos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/traspasos/detalle/:traspasoID
router.get('/detalle/:traspasoID', async (req, res) => {
  try {
    const [[traspaso], [productos]] = await Promise.all([
      db.query(`SELECT t.*, ao.nombre as almacen_origen_nombre, ad.nombre as almacen_destino_nombre FROM traspasos t JOIN almacenes ao ON t.almacen_origen_id = ao.almacen_id JOIN almacenes ad ON t.almacen_destino_id = ad.almacen_id WHERE t.traspaso_id = ?`, [req.params.traspasoID]),
      db.query(`SELECT dt.*, p.nombre as producto_nombre, p.codigo_barras, COALESCE(i.stock_disponible, i.stock, 0) as stock_disponible FROM detalle_traspaso dt JOIN productos p ON dt.producto_id = p.producto_id LEFT JOIN inventario i ON dt.producto_id = i.producto_id AND i.almacen_id = (SELECT almacen_origen_id FROM traspasos WHERE traspaso_id = ?) WHERE dt.traspaso_id = ?`, [req.params.traspasoID, req.params.traspasoID])
    ]);
    res.json({ success: true, traspaso: traspaso[0], productos });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/traspasos
router.post('/', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    const traspasoId = 'TRA' + Date.now();
    
    await conn.query(`INSERT INTO traspasos (traspaso_id, empresa_id, almacen_origen_id, almacen_destino_id, usuario_id, referencia, notas, estatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [traspasoId, d.empresa_id, d.almacen_origen_id, d.almacen_destino_id, d.usuario_id, d.referencia, d.notas, d.estatus || 'BORRADOR']);
    
    for (const item of d.productos) {
      const detalleId = 'DTRA' + Date.now() + Math.random().toString(36).substr(2, 5);
      await conn.query(`INSERT INTO detalle_traspaso (detalle_id, traspaso_id, producto_id, cantidad_solicitada, costo_unitario) VALUES (?, ?, ?, ?, ?)`,
        [detalleId, traspasoId, item.producto_id, item.cantidad_solicitada, item.costo_unitario || 0]);
    }
    
    await conn.commit();
    res.json({ success: true, traspaso_id: traspasoId });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// PUT /api/traspasos/:traspasoID
router.put('/:traspasoID', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    
    await conn.query(`UPDATE traspasos SET almacen_origen_id = COALESCE(?, almacen_origen_id), almacen_destino_id = COALESCE(?, almacen_destino_id), referencia = COALESCE(?, referencia), notas = COALESCE(?, notas), estatus = COALESCE(?, estatus) WHERE traspaso_id = ?`,
      [d.almacen_origen_id, d.almacen_destino_id, d.referencia, d.notas, d.estatus, req.params.traspasoID]);
    
    if (d.productos) {
      await conn.query('DELETE FROM detalle_traspaso WHERE traspaso_id = ?', [req.params.traspasoID]);
      for (const item of d.productos) {
        const detalleId = 'DTRA' + Date.now() + Math.random().toString(36).substr(2, 5);
        await conn.query(`INSERT INTO detalle_traspaso (detalle_id, traspaso_id, producto_id, cantidad_solicitada, cantidad_enviada, cantidad_recibida, costo_unitario) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [detalleId, req.params.traspasoID, item.producto_id, item.cantidad_solicitada, item.cantidad_enviada || 0, item.cantidad_recibida || 0, item.costo_unitario || 0]);
      }
    }
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/traspasos/:traspasoID/enviar
router.post('/:traspasoID/enviar', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { usuario_id, productos } = req.body;
    const traspasoId = req.params.traspasoID;
    
    const [trasRow] = await conn.query('SELECT * FROM traspasos WHERE traspaso_id = ?', [traspasoId]);
    const traspaso = trasRow[0];
    
    const [concRow] = await conn.query("SELECT concepto_id FROM conceptos_inventario WHERE empresa_id = ? AND codigo LIKE '%SAL%TRA%' LIMIT 1", [traspaso.empresa_id]);
    const conceptoSalida = concRow[0]?.concepto_id;
    
    for (const item of productos) {
      await conn.query('UPDATE detalle_traspaso SET cantidad_enviada = ? WHERE traspaso_id = ? AND producto_id = ?', [item.cantidad_enviada, traspasoId, item.producto_id]);
      
      const [invRow] = await conn.query('SELECT stock FROM inventario WHERE almacen_id = ? AND producto_id = ?', [traspaso.almacen_origen_id, item.producto_id]);
      const existAnterior = invRow[0]?.stock || 0;
      const existNueva = existAnterior - item.cantidad_enviada;
      
      const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
      await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TRASPASO', ?, ?)`,
        [movId, traspaso.empresa_id, traspaso.empresa_id, traspaso.almacen_origen_id, conceptoSalida, item.producto_id, -item.cantidad_enviada, item.costo_unitario, existAnterior, existNueva, traspasoId, usuario_id]);
      
      await conn.query('UPDATE inventario SET stock = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?', [existNueva, traspaso.almacen_origen_id, item.producto_id]);
    }
    
    await conn.query('UPDATE traspasos SET estatus = ?, fecha_envio = NOW() WHERE traspaso_id = ?', ['EN_TRANSITO', traspasoId]);
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// POST /api/traspasos/:traspasoID/recibir
router.post('/:traspasoID/recibir', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { usuario_id, productos } = req.body;
    const traspasoId = req.params.traspasoID;
    
    const [trasRow] = await conn.query('SELECT * FROM traspasos WHERE traspaso_id = ?', [traspasoId]);
    const traspaso = trasRow[0];
    
    const [concRow] = await conn.query("SELECT concepto_id FROM conceptos_inventario WHERE empresa_id = ? AND codigo LIKE '%ENT%TRA%' LIMIT 1", [traspaso.empresa_id]);
    const conceptoEntrada = concRow[0]?.concepto_id;
    
    for (const item of productos) {
      await conn.query('UPDATE detalle_traspaso SET cantidad_recibida = ? WHERE traspaso_id = ? AND producto_id = ?', [item.cantidad_recibida, traspasoId, item.producto_id]);
      
      const [invRow] = await conn.query('SELECT inventario_id, stock, costo_promedio FROM inventario WHERE almacen_id = ? AND producto_id = ?', [traspaso.almacen_destino_id, item.producto_id]);
      const existAnterior = invRow[0]?.stock || 0;
      const existNueva = parseFloat(existAnterior) + item.cantidad_recibida;
      
      const movId = 'MOV' + Date.now() + Math.random().toString(36).substr(2, 5);
      await conn.query(`INSERT INTO movimientos_inventario (movimiento_id, empresa_id, sucursal_id, almacen_id, concepto_id, producto_id, cantidad, costo_unitario, existencia_anterior, existencia_nueva, referencia_tipo, referencia_id, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TRASPASO', ?, ?)`,
        [movId, traspaso.empresa_id, traspaso.empresa_id, traspaso.almacen_destino_id, conceptoEntrada, item.producto_id, item.cantidad_recibida, item.costo_unitario, existAnterior, existNueva, traspasoId, usuario_id]);
      
      if (invRow.length > 0) await conn.query('UPDATE inventario SET stock = ?, ultimo_movimiento = NOW() WHERE almacen_id = ? AND producto_id = ?', [existNueva, traspaso.almacen_destino_id, item.producto_id]);
      else {
        const invId = 'INV' + Date.now() + Math.random().toString(36).substr(2, 5);
        await conn.query(`INSERT INTO inventario (inventario_id, empresa_id, almacen_id, producto_id, stock, costo_promedio, ultimo_movimiento) VALUES (?, ?, ?, ?, ?, ?, NOW())`, [invId, traspaso.empresa_id, traspaso.almacen_destino_id, item.producto_id, existNueva, item.costo_unitario]);
      }
    }
    
    await conn.query('UPDATE traspasos SET estatus = ?, fecha_recepcion = NOW() WHERE traspaso_id = ?', ['RECIBIDO', traspasoId]);
    
    await conn.commit();
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

module.exports = router;
