
const conexion = require('../database/db');
const db = conexion.promise();

async function exigirTurnoCajero(req, res, next) {

    // Esta restricción es exclusiva del cajero.
    if (req.usuario?.rol !== 'cajero') {
        return next();
    }

    res.set('Cache-Control', 'no-store');

    const ruta = req.originalUrl.split('?')[0]
        .replace(/\/+$/, '') || '/';

    const rutasPermitidas = [
        '/caja/turno',
        '/caja/turno/abrir',
        '/caja/turno/cerrar',
        '/logout'
    ];

    // Mi caja debe estar disponible incluso sin turno.
    if (rutasPermitidas.includes(ruta)) {
        return next();
    }

    const esperaJson =
        req.is('application/json') ||
        (req.get('Accept') || '').includes('application/json') ||
        req.xhr;

    try {

        const [turnos] = await db.query(`
            SELECT id

            FROM turnos_caja

            WHERE cajero_id = ?
              AND estado = 'abierto'

            LIMIT 1
        `, [req.usuario.id]);

        if (!turnos.length) {

            if (esperaJson) {

                return res.status(403).json({
                    ok: false,
                    codigo: 'CAJA_CERRADA',
                    error: 'Debes abrir un turno de caja antes de continuar.',
                    redirect: '/caja/turno'
                });

            }

            return res.redirect(
                303,
                '/caja/turno'
            );

        }

        req.turnoCajero = turnos[0];

        return next();

    } catch (error) {

        console.error(
            'Error al verificar turno del cajero:',
            error
        );

        if (esperaJson) {

            return res.status(503).json({
                ok: false,
                error: 'No se pudo verificar el estado de tu caja.'
            });

        }

        return res.status(503).send(
            'No se pudo verificar tu turno. Intenta nuevamente.'
        );

    }

}

module.exports = exigirTurnoCajero;
