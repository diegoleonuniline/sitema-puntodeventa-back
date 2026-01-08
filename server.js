require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');

const app = express();
const PORT = process.env.PORT || 3000;

// ==================== MIDDLEWARES ====================
app.use(compression());
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'] }));
app.options('*', cors());
app.use(express.json({ limit: '10mb' }));

// ==================== HEALTH CHECK ====================
app.get('/health', async (req, res) => {
  const db = require('./db');
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
  } catch (e) {
    res.json({ status: 'error', db: 'disconnected', error: e.message });
  }
});

// ==================== RUTAS ====================
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/empresas', require('./routes/empresas.routes'));
app.use('/api/sucursales', require('./routes/sucursales.routes'));
app.use('/api/usuarios', require('./routes/usuarios.routes'));
app.use('/api/impuestos', require('./routes/impuestos.routes'));
app.use('/api/metodos-pago', require('./routes/metodos-pago.routes'));
app.use('/api/unidades', require('./routes/unidades.routes'));
app.use('/api/categorias', require('./routes/categorias.routes'));
app.use('/api/productos', require('./routes/productos.routes'));
app.use('/api/clientes', require('./routes/clientes.routes'));
app.use('/api/ventas', require('./routes/ventas.routes'));
app.use('/api/turnos', require('./routes/turnos.routes'));
app.use('/api/movimientos-caja', require('./routes/movimientos-caja.routes'));
app.use('/api/compras', require('./routes/compras.routes'));
app.use('/api/inventario', require('./routes/inventario.routes'));
app.use('/api/traspasos', require('./routes/traspasos.routes'));
app.use('/api/almacenes', require('./routes/almacenes.routes'));
app.use('/api/gastos', require('./routes/gastos.routes'));
app.use('/api/reportes', require('./routes/reportes.routes'));
app.use('/api/pos', require('./routes/pos.routes'));
app.use('/api/config-empresa', require('./routes/config-empresa.routes'));
app.use('/api/direcciones', require('./routes/direcciones.routes'));
app.use('/api', require('./routes/catalogos.routes'));

// ==================== SERVER START ====================
app.listen(PORT, () => console.log(`⚡ CAFI API Modular - puerto ${PORT}`));
