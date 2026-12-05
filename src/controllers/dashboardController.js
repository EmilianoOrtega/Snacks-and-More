
const conexion = require('../database/db');

const db = conexion.promise();

const ZONA_NEGOCIO = 'America/Mexico_City';

// ==========================================
// FECHAS Y PERIODOS
// ==========================================

function fechaHoy() {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: ZONA_NEGOCIO,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());

    const valor = tipo =>
        partes.find(p => p.type === tipo)?.value;

    return [
        valor('year'),
        valor('month'),
        valor('day')
    ].join('-');
}

function fechaUTC(fecha) {
    return fecha.toISOString().slice(0, 10);
}

function obtenerRango(tipo, fecha) {
    if (!['dia', 'mes'].includes(tipo)) {
        throw new Error('Periodo inválido.');
    }

    const patron = tipo === 'dia'
        ? /^(\d{4})-(\d{2})-(\d{2})$/
        : /^(\d{4})-(\d{2})$/;

    const coincidencia = patron.exec(fecha);

    if (!coincidencia) {
        throw new Error('Fecha inválida.');
    }

    const anio = Number(coincidencia[1]);
    const mes = Number(coincidencia[2]);
    const dia = tipo === 'dia'
        ? Number(coincidencia[3])
        : 1;

    if (anio < 2000 || anio > 2100 || mes < 1 || mes > 12) {
        throw new Error('Fecha fuera de rango.');
    }

    const inicio = new Date(Date.UTC(anio, mes - 1, dia));

    if (
        inicio.getUTCFullYear() !== anio ||
        inicio.getUTCMonth() !== mes - 1 ||
        inicio.getUTCDate() !== dia
    ) {
        throw new Error('La fecha no existe.');
    }

    const siguiente = tipo === 'dia'
        ? new Date(Date.UTC(anio, mes - 1, dia + 1))
        : new Date(Date.UTC(anio, mes, 1));

    return {
        inicio: fechaUTC(inicio) + ' 00:00:00',
        fin: fechaUTC(siguiente) + ' 00:00:00'
    };
}

// ==========================================
// CONSULTAR LOS TRES INDICADORES
// ==========================================

async function consultarIndicadores(tipo, fecha) {
    const rango = obtenerRango(tipo, fecha);

    const connection = await db.getConnection();

    try {
        // Las ventas tienen fecha TIMESTAMP.
        // Se interpretan según el horario del negocio.
        // Los inicios de reservas son DATETIME locales.
        await connection.query("SET time_zone = '-06:00'");

        // Una orden cuenta una sola vez cuando
        // todos sus productos no cancelados
        // se encuentran entregados.
        const [pedidos] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM ordenes o
            WHERE o.estado_pago = 'pagado'
              AND o.fecha >= ?
              AND o.fecha < ?

              AND EXISTS (
                  SELECT 1
                  FROM orden_detalles d
                  WHERE d.orden_id = o.id
                    AND d.estado_preparacion = 'entregado'
              )

              AND NOT EXISTS (
                  SELECT 1
                  FROM orden_detalles d
                  WHERE d.orden_id = o.id
                    AND d.estado_preparacion NOT IN (
                        'entregado',
                        'cancelado'
                    )
              )
        `, [rango.inicio, rango.fin]);

        // Salones confirmados, iniciados o finalizados.
        // No contamos solicitudes pendientes ni canceladas.
        const [salones] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM reservaciones_evento r
            WHERE r.inicio >= ?
              AND r.inicio < ?
              AND r.estado IN (
                  'confirmada',
                  'en_curso',
                  'finalizada'
              )
        `, [rango.inicio, rango.fin]);

        // Rentas entregadas o finalizadas, además
        // de las reservas completamente pagadas.
        // La comprobación se basa en cobros
        // originales, no en el saldo después
        // de reembolsos posteriores.
        const [brincolines] = await connection.query(`
            SELECT COUNT(*) AS total
            FROM rentas_brincolines r
            WHERE r.inicio >= ?
              AND r.inicio < ?
              AND r.estado IN (
                  'reservada',
                  'en_uso',
                  'finalizada'
              )
              AND (
                  r.estado IN ('en_uso', 'finalizada')

                  OR (
                      (
                          SELECT COALESCE(SUM(p.monto), 0)
                          FROM pagos_rentas_brincolines p
                          WHERE p.renta_id = r.id
                            AND p.movimiento = 'cobro'
                            AND p.concepto = 'renta'
                      ) >= r.precio_acordado

                      AND

                      (
                          SELECT COALESCE(SUM(p.monto), 0)
                          FROM pagos_rentas_brincolines p
                          WHERE p.renta_id = r.id
                            AND p.movimiento = 'cobro'
                            AND p.concepto = 'garantia'
                      ) >= r.deposito_acordado
                  )
              )
        `, [rango.inicio, rango.fin]);

        return {
            pedidos: Number(pedidos[0].total),
            salones: Number(salones[0].total),
            brincolines: Number(brincolines[0].total)
        };

    } finally {
        connection.release();
    }
}

// ==========================================
// PÁGINA PRINCIPAL
// ==========================================

exports.getInicio = async (req, res) => {
    const usuario = req.usuario;

    if (!usuario) {
        return res.redirect('/login');
    }

    // Conservamos el acceso de los demás roles.
    if (usuario.rol !== 'admin') {
        res.set('Cache-Control', 'no-store');

        return res.render('index', {
            usuario
        });
    }

    const tipo = req.query.tipo === 'mes'
        ? 'mes'
        : 'dia';

    const fecha = String(
        req.query.fecha ||
        (tipo === 'mes'
            ? fechaHoy().slice(0, 7)
            : fechaHoy())
    );

    let indicadores = null;
    let errorDashboard = null;

    try {
        indicadores = await consultarIndicadores(tipo, fecha);

    } catch (error) {
        console.error(
            'Error al consultar el dashboard:',
            error
        );

        errorDashboard =
            'No se pudieron consultar los indicadores. ' +
            'Comprueba la fecha y la conexión a MySQL.';
    }

    res.set('Cache-Control', 'no-store');

    return res.render('index', {
        usuario,
        dashboard: {
            tipo,
            fecha,
            indicadores,
            error: errorDashboard
        }
    });
};

// ==========================================
// API DE INDICADORES — SOLO ADMIN
// ==========================================

exports.getIndicadores = async (req, res) => {
    if (req.usuario?.rol !== 'admin') {
        return res.status(403).json({
            ok: false,
            error: 'Acceso restringido.'
        });
    }

    const tipo = String(req.query.tipo || 'dia');
    const fecha = String(req.query.fecha || fechaHoy());

    if (fecha.length > 10) {
        return res.status(400).json({
            ok: false,
            error: 'Fecha inválida.'
        });
    }

    try {
        const indicadores = await consultarIndicadores(
            tipo,
            fecha
        );

        res.set('Cache-Control', 'no-store');

        return res.json({
            ok: true,
            indicadores
        });

    } catch (error) {
        console.error(
            'Error al obtener indicadores:',
            error
        );

        return res.status(
            error.message.includes('Fecha') ||
            error.message.includes('Periodo')
                ? 400
                : 500
        ).json({
            ok: false,
            error: 'No se pudieron consultar los indicadores.'
        });
    }
};
