const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/categorias/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const cacheKey = `categorias_${req.params.empresaID}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, categorias: cached, data: cached });
    const [rows] = await db.query('SELECT * FROM categorias WHERE empresa_id = ? ORDER BY orden, nombre', [req.params.empresaID]);
    cache.set(cacheKey, rows, 300);
    res.json({ success: true, categorias: rows, data: rows });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/categorias
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('CAT');
    await db.query(`INSERT INTO categorias (categoria_id, empresa_id, padre_id, codigo, nombre, descripcion, color, icono, orden, mostrar_pos, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Y')`,
      [id, d.empresa_id, d.padre_id || null, d.codigo, d.nombre, d.descripcion, d.color || '#3498db', d.icono || 'fa-folder', d.orden || 0, d.mostrar_pos || 'Y']);
    cache.invalidate(`categorias_${d.empresa_id}`);
    cache.invalidate(`pos_${d.empresa_id}`);
    res.json({ success: true, id, categoria_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/categorias/:id
router.put('/:id', async (req, res) => {
  try {
    const d = req.body;
    await db.query(`UPDATE categorias SET padre_id=?, codigo=?, nombre=?, descripcion=?, color=?, icono=?, orden=?, mostrar_pos=?, activo=? WHERE categoria_id=?`,
      [d.padre_id || null, d.codigo, d.nombre, d.descripcion, d.color, d.icono, d.orden, d.mostrar_pos, d.activo || 'Y', req.params.id]);
    cache.invalidate('categorias_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// DELETE /api/categorias/:id
router.delete('/:id', async (req, res) => {
  try {
    await db.query('UPDATE categorias SET activo = "N" WHERE categoria_id = ?', [req.params.id]);
    cache.invalidate('categorias_');
    cache.invalidate('pos_');
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
