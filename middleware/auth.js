const jwt = require('jsonwebtoken');

const verificarToken = (req, res, next) => {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ success: false, error: 'Token requerido' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.usuario = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Token inválido' });
  }
};

const verificarRol = (...roles) => {
  return (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ success: false, error: 'No autenticado' });
    if (!roles.includes(req.usuario.rol)) return res.status(403).json({ success: false, error: 'Sin permisos' });
    next();
  };
};

module.exports = { verificarToken, verificarRol };
