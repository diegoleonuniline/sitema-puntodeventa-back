const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/productos/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT p.*, c.nombre as categoria_nombre, COALESCE(imp.tasa_total, 0) as tasa_impuesto, imp.impuestos_detalle
      FROM productos p
      LEFT JOIN categorias c ON p.categoria_id = c.categoria_id
      LEFT JOIN (
        SELECT pi.producto_id, SUM(CASE WHEN pi.tipo = 'PORCENTAJE' THEN pi.valor ELSE 0 END) as tasa_total,
               GROUP_CONCAT(CONCAT(i.nombre, ':', pi.tipo, ':', pi.valor) SEPARATOR ', ') as impuestos_detalle
        FROM producto_impuesto pi JOIN impuestos i ON pi.impuesto_id = i.impuesto_id AND i.activo = 'Y' AND i.aplica_ventas = 'Y'
        GROUP BY pi.producto_id
      ) imp ON p.producto_id = imp.producto_id
      WHERE p.empresa_id = ? ORDER BY p.nombre
    `, [req.params.empresaID]);
    
    rows.forEach(p => {
      const tasa = parseFloat(p.tasa_impuesto) || 0;
      const precio = parseFloat(p.precio1) || 0;
      p.precio_venta = p.precio_incluye_impuesto === 'Y' ? precio : Math.round(precio * (1 + tasa / 100) * 100) / 100;
    });
    res.json({ success: true, data: rows, productos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// GET /api/productos/:productoID/impuestos
router.get('/:productoID/impuestos', async (req, res) => {
  try {
    const [rows] = await db.query(`SELECT pi.impuesto_id, i.nombre, pi.tipo, pi.valor FROM producto_impuesto pi JOIN impuestos i ON pi.impuesto_id = i.impuesto_id WHERE pi.producto_id = ?`, [req.params.productoID]);
    res.json({ success: true, impuestos: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/productos
router.post('/', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    const id = generarID('PROD');
    await conn.query(`INSERT INTO productos (producto_id, empresa_id, categoria_id, codigo_barras, codigo_interno, codigo_sat, nombre, nombre_corto, nombre_pos, nombre_ticket, descripcion, tipo, imagen_url, unidad_compra, unidad_venta, factor_conversion, unidad_inventario_id, factor_venta, costo_compra, costo, precio1, precio2, precio3, precio4, precio_minimo, precio_incluye_impuesto, stock_minimo, stock_maximo, punto_reorden, ubicacion_almacen, maneja_lotes, maneja_caducidad, maneja_series, dias_caducidad, es_inventariable, es_vendible, es_comprable, mostrar_pos, permite_descuento, descuento_maximo, color_pos, orden_pos, tecla_rapida, notas_internas, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.empresa_id, d.categoria_id || null, d.codigo_barras, d.codigo_interno, d.codigo_sat, d.nombre, d.nombre_corto, d.nombre_pos, d.nombre_ticket, d.descripcion, d.tipo || 'PRODUCTO', d.imagen_url, d.unidad_compra || 'PZ', d.unidad_venta || 'PZ', d.factor_conversion || 1, d.unidad_inventario_id || 'PZ', d.factor_venta || 1, d.costo_compra || 0, d.costo || 0, d.precio1 || 0, d.precio2 || 0, d.precio3 || 0, d.precio4 || 0, d.precio_minimo || 0, d.precio_incluye_impuesto || 'Y', d.stock_minimo || 0, d.stock_maximo || 0, d.punto_reorden || 0, d.ubicacion_almacen, d.maneja_lotes || 'N', d.maneja_caducidad || 'N', d.maneja_series || 'N', d.dias_caducidad || 0, d.es_inventariable || 'Y', d.es_vendible || 'Y', d.es_comprable || 'Y', d.mostrar_pos || 'Y', d.permite_descuento || 'Y', d.descuento_maximo || 100, d.color_pos, d.orden_pos || 0, d.tecla_rapida, d.notas_internas]);
    
    if (d.impuestos?.length > 0) {
      for (const imp of d.impuestos) {
        if (typeof imp === 'object') await conn.query('INSERT INTO producto_impuesto (producto_id, impuesto_id, tipo, valor) VALUES (?, ?, ?, ?)', [id, imp.impuesto_id, imp.tipo || 'PORCENTAJE', imp.valor || 0]);
        else await conn.query('INSERT INTO producto_impuesto (producto_id, impuesto_id, tipo, valor) VALUES (?, ?, "PORCENTAJE", 0)', [id, imp]);
      }
    }
    await conn.commit();
    cache.invalidate(`pos_${d.empresa_id}`);
    res.json({ success: true, id, producto_id: id });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// PUT /api/productos/:id
router.put('/:id', async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;
    await conn.query(`UPDATE productos SET categoria_id=?, codigo_barras=?, codigo_interno=?, codigo_sat=?, nombre=?, nombre_corto=?, nombre_pos=?, nombre_ticket=?, descripcion=?, tipo=?, imagen_url=?, unidad_compra=?, unidad_venta=?, factor_conversion=?, unidad_inventario_id=?, factor_venta=?, costo_compra=?, costo=?, precio1=?, precio2=?, precio3=?, precio4=?, precio_minimo=?, precio_incluye_impuesto=?, stock_minimo=?, stock_maximo=?, punto_reorden=?, ubicacion_almacen=?, maneja_lotes=?, maneja_caducidad=?, maneja_series=?, dias_caducidad=?, es_inventariable=?, es_vendible=?, es_comprable=?, mostrar_pos=?, permite_descuento=?, descuento_maximo=?, color_pos=?, orden_pos=?, tecla_rapida=?, notas_internas=?, activo=? WHERE producto_id=?`,
      [d.categoria_id, d.codigo_barras, d.codigo_interno, d.codigo_sat, d.nombre, d.nombre_corto, d.nombre_pos, d.nombre_ticket, d.descripcion, d.tipo, d.imagen_url, d.unidad_compra, d.unidad_venta, d.factor_conversion, d.unidad_inventario_id, d.factor_venta, d.costo_compra, d.costo, d.precio1, d.precio2, d.precio3, d.precio4, d.precio_minimo, d.precio_incluye_impuesto, d.stock_minimo, d.stock_maximo, d.punto_reorden, d.ubicacion_almacen, d.maneja_lotes, d.maneja_caducidad, d.maneja_series, d.dias_caducidad, d.es_inventariable, d.es_vendible, d.es_comprable, d.mostrar_pos, d.permite_descuento, d.descuento_maximo, d.color_pos, d.orden_pos, d.tecla_rapida, d.notas_internas, d.activo || 'Y', req.params.id]);
    
    if (d.impuestos !== undefined) {
      await conn.query('DELETE FROM producto_impuesto WHERE producto_id = ?', [req.params.id]);
      if (d.impuestos?.length > 0) {
        for (const imp of d.impuestos) {
          if (typeof imp === 'object') await conn.query('INSERT INTO producto_impuesto (producto_id, impuesto_id, tipo, valor) VALUES (?, ?, ?, ?)', [req.params.id, imp.impuesto_id, imp.tipo || 'PORCENTAJE', imp.valor || 0]);
          else await conn.query('INSERT INTO producto_impuesto (producto_id, impuesto_id, tipo, valor) VALUES (?, ?, "PORCENTAJE", 0)', [req.params.id, imp]);
        }
      }
    }
    await conn.commit();
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { await conn.rollback(); res.status(500).json({ success: false, error: e.message }); }
  finally { conn.release(); }
});

// DELETE /api/productos/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE productos SET activo = "N" WHERE producto_id = ?', [req.params.id]);
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
