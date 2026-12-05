const multer = require('multer');

const upload = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
        fields: 0
    }
}).single('imagen');

module.exports = (req, res, next) => {
    if (req.usuario?.rol !== 'admin') {
        return res.status(403).json({
            ok: false,
            error: 'Acceso restringido.'
        });
    }

    // Impide envíos desde formularios externos.
    if (
        req.get('X-Snacks-Imagen') !== '1' ||
        req.get('Sec-Fetch-Site') === 'cross-site'
    ) {
        return res.status(403).json({
            ok: false,
            error: 'Solicitud no autorizada.'
        });
    }

    upload(req, res, error => {
        if (error) {
            return res.status(400).json({
                ok: false,
                error: error.code === 'LIMIT_FILE_SIZE'
                    ? 'La imagen no puede superar los 5 MB.'
                    : 'No se pudo recibir la imagen.'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                ok: false,
                error: 'Selecciona una imagen.'
            });
        }

        next();
    });
};