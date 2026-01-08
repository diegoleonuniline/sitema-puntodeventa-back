const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/pos/cargar/:empresaID/:sucursalID
router.get('/cargar/:empresaID/:sucursalID', async (req, res) => {
  try {
    const { empresaID, sucursalID } = req.params;
    
    const [productosResult, categoriasResult, clientesResult, metodosResult] = await Promise.all([
      db.query(`
        SELECT p.producto_id, p.codigo_barras, p.codigo_interno, p.nombre, p.nombre_pos,
               p.precio1, p.precio2, p.precio3, p.precio4, p.precio_incluye_impuesto,
               p.unidad_venta, p.categoria_id, p.permite_descuento, p.descuento_maximo,
               p.imagen_url, p.color_pos, p.orden_pos, p.tipo,
               c.nombre as categoria_nombre, c.color as categoria_color,
               COALESCE(inv.stock, 0) as stock,
               COALESCE(imp.tasa_total, 0) as tasa_impuesto,
               COALESCE(imp.monto_fijo, 0) as monto_impuesto_fijo
        FROM productos p
        LEFT JOIN categorias c ON p.categoria_id = c.categoria_id
        LEFT JOIN inventario inv ON p.producto_id = inv.producto_id
        LEFT JOIN (
          SELECT pi.producto_id, 
                 SUM(CASE WHEN pi.tipo = 'PORCENTAJE' THEN pi.valor ELSE 0 END) as tasa_total,
                 SUM(CASE WHEN pi.tipo = 'FIJO' THEN pi.valor ELSE 0 END) as monto_fijo
          FROM producto_impuesto pi
          JOIN impuestos i ON pi.impuesto_id = i.impuesto_id AND i.activo = 'Y' AND i.aplica_ventas = 'Y'
          GROUP BY pi.producto_id
        ) imp ON p.producto_id = imp.producto_id
        WHERE p.empresa_id = ? AND p.activo = 'Y' AND p.es_vendible = 'Y'
        ORDER BY p.orden_pos, p.nombre
      `, [empresaID]),
      
      db.query('SELECT categoria_id, nombre, color, icono, orden FROM categorias WHERE empresa_id = ? AND activo = "Y" ORDER BY orden, nombre', [empresaID]),
      db.query('SELECT cliente_id, nombre, telefono, tipo_precio, permite_credito, limite_credito, saldo FROM clientes WHERE empresa_id = ? AND activo = "Y" ORDER BY nombre', [empresaID]),
      db.query('SELECT metodo_pago_id, nombre, tipo, requiere_referencia, permite_cambio FROM metodos_pago WHERE empresa_id = ? AND activo = "Y" ORDER BY orden, nombre', [empresaID])
    ]);
    
    const productos = productosResult[0];
    
    productos.forEach(p => {
      const tasa = parseFloat(p.tasa_impuesto) || 0;
      const montoFijo = parseFloat(p.monto_impuesto_fijo) || 0;
      const precio1 = parseFloat(p.precio1) || 0;
      const precio2 = parseFloat(p.precio2) || 0;
      const precio3 = parseFloat(p.precio3) || 0;
      const precio4 = parseFloat(p.precio4) || 0;
      
      if (p.precio_incluye_impuesto === 'Y') {
        p.precio_venta = precio1; p.precio_venta2 = precio2; p.precio_venta3 = precio3; p.precio_venta4 = precio4;
      } else {
        p.precio_venta = Math.round((precio1 * (1 + tasa / 100) + montoFijo) * 100) / 100;
        p.precio_venta2 = Math.round((precio2 * (1 + tasa / 100) + montoFijo) * 100) / 100;
        p.precio_venta3 = Math.round((precio3 * (1 + tasa / 100) + montoFijo) * 100) / 100;
        p.precio_venta4 = Math.round((precio4 * (1 + tasa / 100) + montoFijo) * 100) / 100;
      }
    });
    
    res.json({ success: true, productos, categorias: categoriasResult[0], clientes: clientesResult[0], metodos: metodosResult[0] });
  } catch (e) {
    console.error('Error cargando POS:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

module.exports = router;
