const express = require('express');
const router = express.Router();
const db = require('../db');
const { generarID } = require('../utils/helpers');

// GET /api/direcciones/:clienteID
router.get('/:clienteID', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM direcciones WHERE cliente_id = ? AND activo = "Y" ORDER BY es_principal DESC, alias', [req.params.clienteID]);
    res.json({ success: true, direcciones: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/direcciones
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('DIR');
    
    if (d.es_principal === 'Y') {
      await db.query('UPDATE direcciones SET es_principal = "N" WHERE cliente_id = ?', [d.cliente_id]);
    }
    
    await db.query(`INSERT INTO direcciones (direccion_id, cliente_id, alias, calle, numero_exterior, numero_interior, colonia, ciudad, estado, codigo_postal, pais, referencias, es_principal, es_facturacion, es_envio, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.cliente_id, d.alias || 'Principal', d.calle, d.numero_exterior, d.numero_interior, d.colonia, d.ciudad, d.estado, d.codigo_postal, d.pais || 'México', d.referencias, d.es_principal || 'N', d.es_facturacion || 'N', d.es_envio || 'Y']);
    res.json({ success: true, direccion_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/direcciones/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    
    if (d.es_principal === 'Y') {
      const [dir] = await db.query('SELECT cliente_id FROM direcciones WHERE direccion_id = ?', [req.params.id]);
      if (dir.length > 0) await db.query('UPDATE direcciones SET es_principal = "N" WHERE cliente_id = ?', [dir[0].cliente_id]);
    }
    
    await db.query(`UPDATE direcciones SET alias=?, calle=?, numero_exterior=?, numero_interior=?, colonia=?, ciudad=?, estado=?, codigo_postal=?, pais=?, referencias=?, es_principal=?, es_facturacion=?, es_envio=?, activo=? WHERE direccion_id=?`,
      [d.alias, d.calle, d.numero_exterior, d.numero_interior, d.colonia, d.ciudad, d.estado, d.codigo_postal, d.pais, d.referencias, d.es_principal, d.es_facturacion, d.es_envio, d.activo || 'Y', req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/direcciones/:id
router.delete('/:id', async (req, res) => {
  try { await db.query('UPDATE direcciones SET activo = "N" WHERE direccion_id = ?', [req.params.id]); res.json({ success: true }); }
  catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
