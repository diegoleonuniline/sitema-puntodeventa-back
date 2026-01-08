const { v4: uuidv4 } = require('uuid');

const generarID = (prefijo) => `${prefijo}-${uuidv4().substring(0, 8).toUpperCase()}`;

module.exports = { generarID };
