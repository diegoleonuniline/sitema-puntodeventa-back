const express = require('express');
const router = express.Router();
const db = require('../db');
const cache = require('../cache');
const { generarID } = require('../utils/helpers');

// GET /api/config-empresa/:empresaID
router.get('/:empresaID', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM config_empresa WHERE empresa_id = ?', [req.params.empresaID]);
    if (rows.length === 0) return res.json({ success: true, config: null });
    res.json({ success: true, config: rows[0] });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// POST /api/config-empresa
router.post('/', async (req, res) => {
  try {
    const d = req.body;
    const id = generarID('CFG');
    await db.query(`INSERT INTO config_empresa (config_id, empresa_id, puntos_activo, puntos_por_peso, punto_valor_redencion, puntos_minimo_redimir) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, d.empresa_id, d.puntos_activo || 'N', d.puntos_por_peso || 10, d.punto_valor_redencion || 0.50, d.puntos_minimo_redimir || 100]);
    cache.invalidate(`config_${d.empresa_id}`);
    res.json({ success: true, config_id: id });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// PUT /api/config-empresa/:empresaID
router.put('/:empresaID', async (req, res) => {
  try {
    const d = req.body;
    const [exists] = await db.query('SELECT config_id FROM config_empresa WHERE empresa_id = ?', [req.params.empresaID]);
    if (exists.length === 0) {
      const id = generarID('CFG');
      await db.query(`INSERT INTO config_empresa (config_id, empresa_id, puntos_activo, puntos_por_peso, punto_valor_redencion, puntos_minimo_redimir) VALUES (?, ?, ?, ?, ?, ?)`,
        [id, req.params.empresaID, d.puntos_activo || 'N', d.puntos_por_peso || 10, d.punto_valor_redencion || 0.50, d.puntos_minimo_redimir || 100]);
    } else {
      await db.query(`UPDATE config_empresa SET puntos_activo=?, puntos_por_peso=?, punto_valor_redencion=?, puntos_minimo_redimir=? WHERE empresa_id=?`,
        [d.puntos_activo, d.puntos_por_peso, d.punto_valor_redencion, d.puntos_minimo_redimir, req.params.empresaID]);
    }
    cache.invalidate(`config_${req.params.empresaID}`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
