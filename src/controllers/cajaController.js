
const conexion = require('../database/db');
const db = conexion.promise();

const MI_CAJA = '/caja/turno';
const CORTES = '/admin/caja/cortes';

const METODOS = [
    'efectivo',
    'tarjeta',
    'transferencia'
];

// DECIMAL(12,2): límite expresado en centavos.
const LIMITE_DINERO = 999999999999;

// ==========================================
// FUNCIONES AUXILIARES
// ==========================================

function permitir(req, res, roles = ['admin', 'cajero']) {
    if (!roles.includes(req.usuario?.rol)) {
        res.status(403).send('No tienes permisos para acceder.');
        return false;
    }

    return true;
}

function idValido(valor) {
    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0;
}

function marcado(valor) {
    return ['1', 1, true, 'on'].includes(valor);
}

function dinero(valor, permitirNegativo = false) {
    const texto = String(valor ?? '').trim();

    const partes = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/
        .exec(texto);

    if (!partes) return null;

    if (partes[1] === '-' && !permitirNegativo) {
        return null;
    }

    const total =
        Number(partes[2]) * 100 +
        Number((partes[3] || '').padEnd(2, '0'));

    if (
        !Number.isSafeInteger(total) ||
        total > LIMITE_DINERO
    ) {
        return null;
    }

    return partes[1] === '-' ? -total : total;
}

function aCentavos(valor) {
    const total = dinero(valor, true);

    if (total === null) {
        throw new Error('Importe monetario fuera de rango.');
    }

    return total;
}

function aPesos(centavos) {
    if (
        !Number.isSafeInteger(centavos) ||
        Math.abs(centavos) > LIMITE_DINERO
    ) {
        throw fallo(
            'El importe excede el límite permitido por la base de datos.'
        );
    }

    return (centavos / 100).toFixed(2);
}

function fallo(mensaje) {
    const error = new Error(mensaje);
    error.controlado = true;
    return error;
}

function redirigir(res, ruta, mensaje, correcto = false) {
    return res.redirect(
        `${ruta}?${correcto ? 'ok' : 'error'}=` +
        encodeURIComponent(mensaje)
    );
}

async function transaccion(operacion) {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const resultado = await operacion(connection);

        await connection.commit();

        return resultado;

    } catch (error) {
        try {
            await connection.rollback();
        } catch (rollbackError) {
            console.error('Error de rollback:', rollbackError);
        }

        throw error;

    } finally {
        connection.release();
    }
}

function manejarError(res, ruta, error, mensaje) {
    console.error('Control de caja:', error);

    const conflicto = [
        'ER_LOCK_DEADLOCK',
        'ER_LOCK_WAIT_TIMEOUT'
    ].includes(error.code);

    return redirigir(
        res,
        ruta,
        error.controlado
            ? error.message
            : conflicto
                ? 'Existe otra operación de caja en proceso. Intenta nuevamente.'
                : mensaje
    );
}

// ==========================================
// CALCULAR MOVIMIENTOS DEL TURNO
// ==========================================

async function consultarTotales(connection, turnoId) {
    const [filas] = await connection.query(`
        SELECT
            metodo_pago,

            COALESCE(
                SUM(
                    CASE
                        WHEN movimiento = 'cobro'
                            THEN monto
                        ELSE -monto
                    END
                ),
                0
            ) AS neto

        FROM movimientos_caja

        WHERE turno_id = ?

        GROUP BY metodo_pago
    `, [turnoId]);

    const totales = {
        efectivo: 0,
        tarjeta: 0,
        transferencia: 0
    };

    for (const fila of filas) {
        if (METODOS.includes(fila.metodo_pago)) {
            totales[fila.metodo_pago] =
                aCentavos(fila.neto);
        }
    }

    return totales;
}

function tieneDiferencias(corte) {
    return METODOS.some(
        metodo => aCentavos(corte[`diferencia_${metodo}`]) !== 0
    );
}

// ==========================================
// 1. MI CAJA
// ==========================================

exports.getMiCaja = async (req, res) => {
    if (!permitir(req, res)) return;

    try {
        // No consultar ni enviar los importes esperados.
        const [abiertos] = await db.query(`
            SELECT
                id,
                estado,
                saldo_inicial,

                DATE_FORMAT(
                    abierto_en, '%d/%m/%Y %H:%i:%s'
                ) AS abierto_texto,

                DATE_FORMAT(
                    abierto_en, '%H:%i'
                ) AS hora_apertura

            FROM turnos_caja

            WHERE cajero_id = ?
              AND estado = 'abierto'

            LIMIT 1
        `, [req.usuario.id]);

        const [anteriores] = await db.query(`
            SELECT
                t.id,
                t.estado,

                DATE_FORMAT(
                    t.abierto_en, '%d/%m/%Y %H:%i'
                ) AS abierto_texto,

                DATE_FORMAT(
                    t.cerrado_en, '%d/%m/%Y %H:%i'
                ) AS cerrado_texto,

                c.id AS corte_id

            FROM turnos_caja t

            LEFT JOIN cortes_caja c
                ON c.turno_id = t.id

            WHERE t.cajero_id = ?
              AND t.estado IN ('cerrado', 'revisado')

            ORDER BY t.id DESC

            LIMIT 10

        `, [req.usuario.id]);

        res.set('Cache-Control', 'no-store');

        return res.render('caja_turno', {
            usuario: req.usuario,
            turno: abiertos[0] || null,
            anteriores,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error('Error consultando Mi caja:', error);

        return res.status(500).send(
            'No se pudo consultar el turno de caja.'
        );
    }
};

// ==========================================
// 2. ABRIR TURNO
// ==========================================

exports.abrirTurno = async (req, res) => {
    if (!permitir(req, res)) return;

    const saldo = dinero(req.body?.saldo_inicial);

    if (saldo === null) {
        return redirigir(
            res,
            MI_CAJA,
            'Ingresa un saldo inicial válido.'
        );
    }

    if (!marcado(req.body?.apertura_confirmada)) {
        return redirigir(
            res,
            MI_CAJA,
            'Confirma que verificaste el fondo inicial.'
        );
    }

    try {
        const [resultado] = await db.query(`
            INSERT INTO turnos_caja (
                cajero_id,
                abierto_por,
                saldo_inicial,
                estado
            )
            VALUES (?, ?, ?, 'abierto')
        `, [
            req.usuario.id,
            req.usuario.id,
            aPesos(saldo)
        ]);

        return redirigir(
            res,
            MI_CAJA,
            `Turno #${resultado.insertId} abierto correctamente.`,
            true
        );

    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return redirigir(
                res,
                MI_CAJA,
                'Ya tienes un turno abierto. Debes cerrarlo primero.'
            );
        }

        return manejarError(
            res, MI_CAJA, error,
            'No se pudo abrir el turno.'
        );
    }
};

// ==========================================
// 3. CERRAR TURNO A CIEGAS
// ==========================================

exports.cerrarTurno = async (req, res) => {
    if (!permitir(req, res)) return;

    const body = req.body || {};
    const turnoId = Number(body.turno_id);

    const declarado = {
        efectivo: dinero(body.declarado_efectivo),
        tarjeta: dinero(body.declarado_tarjeta, true),
        transferencia: dinero(body.declarado_transferencia, true)
    };

    const observaciones = String(
        body.observaciones_cierre || ''
    ).trim();

    if (
        !idValido(turnoId) ||
        METODOS.some(m => declarado[m] === null) ||
        observaciones.length > 1000
    ) {
        return redirigir(
            res,
            MI_CAJA,
            'Comprueba el turno y los importes declarados.'
        );
    }

    if (!marcado(body.cierre_confirmado)) {
        return redirigir(
            res,
            MI_CAJA,
            'Confirma que verificaste los importes del turno.'
        );
    }

    try {
        await transaccion(async connection => {

            // Bloquear el turno exacto.
            // Evita cerrar por error un turno nuevo
            // desde una pestaña antigua.
            const [turnos] = await connection.query(`
                SELECT id, saldo_inicial

                FROM turnos_caja

                WHERE id = ?
                  AND cajero_id = ?
                  AND estado = 'abierto'

                FOR UPDATE

            `, [
                turnoId,
                req.usuario.id
            ]);

            if (turnos.length !== 1) {
                throw fallo(
                    'Este turno ya no está abierto o no te pertenece.'
                );
            }

            const turno = turnos[0];

            // Los triggers bloquean el turno con FOR SHARE.
            // Esto permite coordinar los cobros y el cierre.
            const movimientos = await consultarTotales(
                connection, turno.id
            );

            const esperado = {
                efectivo:
                    aCentavos(turno.saldo_inicial) +
                    movimientos.efectivo,

                tarjeta: movimientos.tarjeta,

                transferencia: movimientos.transferencia
            };

            const diferencia = {};

            for (const metodo of METODOS) {
                diferencia[metodo] =
                    declarado[metodo] - esperado[metodo];
            }

            // Guardar la conciliación en el servidor.
            // No revelar estos valores al usuario.
            await connection.query(`
                INSERT INTO cortes_caja (
                    turno_id,

                    esperado_efectivo,
                    esperado_tarjeta,
                    esperado_transferencia,

                    declarado_efectivo,
                    declarado_tarjeta,
                    declarado_transferencia,

                    diferencia_efectivo,
                    diferencia_tarjeta,
                    diferencia_transferencia,

                    estado
                )
                VALUES (
                    ?,
                    ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?,
                    'pendiente_revision'
                )
            `, [
                turno.id,

                aPesos(esperado.efectivo),
                aPesos(esperado.tarjeta),
                aPesos(esperado.transferencia),

                aPesos(declarado.efectivo),
                aPesos(declarado.tarjeta),
                aPesos(declarado.transferencia),

                aPesos(diferencia.efectivo),
                aPesos(diferencia.tarjeta),
                aPesos(diferencia.transferencia)
            ]);

            const [actualizado] = await connection.query(`
                UPDATE turnos_caja

                SET
                    estado = 'cerrado',
                    cerrado_en = NOW(),
                    cerrado_por = ?,

                    declarado_efectivo = ?,
                    declarado_tarjeta = ?,
                    declarado_transferencia = ?,

                    observaciones_cierre = ?

                WHERE id = ?
                  AND cajero_id = ?
                  AND estado = 'abierto'

            `, [
                req.usuario.id,

                aPesos(declarado.efectivo),
                aPesos(declarado.tarjeta),
                aPesos(declarado.transferencia),

                observaciones || null,

                turno.id,
                req.usuario.id
            ]);

            if (actualizado.affectedRows !== 1) {
                throw fallo(
                    'El turno cambió de estado durante el cierre.'
                );
            }
        });

        // Mismo mensaje para administradores y cajeros.
        return redirigir(
            res,
            MI_CAJA,
            `Turno #${turnoId} cerrado correctamente. ` +
            'El corte está pendiente de revisión administrativa.',
            true
        );

    } catch (error) {
        return manejarError(
            res, MI_CAJA, error,
            'No se pudo cerrar el turno. Comprueba que continúe abierto.'
        );
    }
};

// ==========================================
// 4. CONSULTAR CORTES
// ==========================================

const CONSULTA_CORTES = `
    SELECT
        c.*,

        t.cajero_id,
        t.saldo_inicial,
        t.observaciones_cierre,
        t.estado AS estado_turno,

        u.nombre AS cajero_nombre,
        u.apellido AS cajero_apellido,
        u.rol AS cajero_rol,

        CONCAT_WS(
            ' ',
            revisor.nombre,
            revisor.apellido
        ) AS revisor_nombre,

        DATE_FORMAT(
            t.abierto_en, '%d/%m/%Y %H:%i'
        ) AS apertura_texto,

        DATE_FORMAT(
            t.cerrado_en, '%d/%m/%Y %H:%i'
        ) AS cierre_texto,

        DATE_FORMAT(
            t.cerrado_en, '%Y-%m-%d'
        ) AS fecha_cierre,

        DATE_FORMAT(
            c.revisado_en, '%d/%m/%Y %H:%i'
        ) AS revision_texto,

        CASE
            WHEN c.revisado_por = t.cajero_id THEN 1
            ELSE 0
        END AS autorrevision

    FROM cortes_caja c

    INNER JOIN turnos_caja t
        ON t.id = c.turno_id

    INNER JOIN usuarios u
        ON u.id = t.cajero_id

    LEFT JOIN usuarios revisor
        ON revisor.id = c.revisado_por

    WHERE t.estado IN ('cerrado', 'revisado')
`;

exports.getCortes = async (req, res) => {
    if (!permitir(req, res, ['admin'])) return;

    const corteId = req.params.id
        ? Number(req.params.id)
        : null;

    if (corteId !== null && !idValido(corteId)) {
        return res.status(400).send('Folio inválido.');
    }

    try {
        const [cortes] = await db.query(
            CONSULTA_CORTES +
            ' ORDER BY c.id DESC LIMIT 100'
        );

        let seleccionado = null;
        let movimientos = [];

        if (corteId !== null) {
            const [detalles] = await db.query(
                CONSULTA_CORTES + ' AND c.id = ?',
                [corteId]
            );

            seleccionado = detalles[0] || null;

            if (!seleccionado) {
                return res.status(404).send(
                    'Corte no encontrado o todavía no disponible.'
                );
            }

            const [filas] = await db.query(`
                SELECT
                    id,
                    origen,
                    referencia_origen,
                    referencia_pago_original,
                    movimiento,
                    concepto,
                    metodo_pago,
                    monto,
                    nombre_pagador,

                    DATE_FORMAT(
                        fecha_movimiento,
                        '%d/%m/%Y %H:%i:%s'
                    ) AS fecha_texto

                FROM movimientos_caja

                WHERE turno_id = ?

                ORDER BY id ASC

            `, [seleccionado.turno_id]);

            movimientos = filas;
        }

        const indicadores = {
            pendientes: cortes.filter(
                c => c.estado === 'pendiente_revision'
            ).length,

            cuadrados: cortes.filter(
                c => c.estado === 'cuadrado'
            ).length,

            diferencias: cortes.filter(
                c => c.estado === 'con_diferencias'
            ).length
        };

        res.set('Cache-Control', 'no-store');

        return res.render('admin_cortes_caja', {
            usuario: req.usuario,
            cortes,
            seleccionado,
            movimientos,
            indicadores,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error('Error consultando cortes:', error);

        return res.status(500).send(
            'No se pudieron consultar los cortes.'
        );
    }
};

// ==========================================
// 5. REVISIÓN ADMINISTRATIVA
// ==========================================

exports.revisarCorte = async (req, res) => {
    if (!permitir(req, res, ['admin'])) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Folio inválido.');
    }

    const destino = `${CORTES}/${id}`;

    const observaciones = String(
        req.body?.observaciones_revision || ''
    ).trim();

    if (observaciones.length > 1000) {
        return redirigir(
            res,
            destino,
            'Las observaciones son demasiado largas.'
        );
    }

    if (!marcado(req.body?.revision_confirmada)) {
        return redirigir(
            res,
            destino,
            'Confirma que revisaste los movimientos.'
        );
    }

    try {
        const resultado = await transaccion(async connection => {

            const [filas] = await connection.query(`
                SELECT
                    c.*,
                    t.cajero_id,
                    t.estado AS estado_turno

                FROM cortes_caja c

                INNER JOIN turnos_caja t
                    ON t.id = c.turno_id

                WHERE c.id = ?

                FOR UPDATE
            `, [id]);

            const corte = filas[0];

            if (!corte) {
                throw fallo('Corte no encontrado.');
            }

            if (
                corte.estado !== 'pendiente_revision' ||
                corte.estado_turno !== 'cerrado'
            ) {
                throw fallo(
                    'Este corte ya fue revisado o su estado no permite revisarlo.'
                );
            }

            const autorrevision =
                String(corte.cajero_id) ===
                String(req.usuario.id);

            if (
                autorrevision &&
                !marcado(req.body?.autorrevision_confirmada)
            ) {
                throw fallo(
                    'Confirma que estás revisando tu propio corte.'
                );
            }

            const diferencias = tieneDiferencias(corte);

            if (diferencias && !observaciones) {
                throw fallo(
                    'Debes documentar las diferencias encontradas.'
                );
            }

            // No compensar faltantes de un método
            // con sobrantes de otro.
            const nuevoEstado = diferencias
                ? 'con_diferencias'
                : 'cuadrado';

            const [actualizado] = await connection.query(`
                UPDATE cortes_caja

                SET
                    estado = ?,
                    observaciones_revision = ?,
                    revisado_por = ?,
                    revisado_en = NOW()

                WHERE id = ?
                  AND estado = 'pendiente_revision'

            `, [
                nuevoEstado,
                observaciones || null,
                req.usuario.id,
                id
            ]);

            if (actualizado.affectedRows !== 1) {
                throw fallo(
                    'El corte cambió de estado durante la revisión.'
                );
            }

            const [turnoActualizado] = await connection.query(`
                UPDATE turnos_caja

                SET estado = 'revisado'

                WHERE id = ?
                  AND estado = 'cerrado'

            `, [corte.turno_id]);

            if (turnoActualizado.affectedRows !== 1) {
                throw fallo(
                    'No se pudo actualizar el estado del turno.'
                );
            }

            return { diferencias, autorrevision };
        });

        let mensaje = resultado.diferencias
            ? 'Corte revisado. Se documentaron las diferencias.'
            : 'Corte revisado y cuadrado correctamente.';

        if (resultado.autorrevision) {
            mensaje += ' Se registró como autorrevisión.';
        }

        return redirigir(
            res, destino, mensaje, true
        );

    } catch (error) {
        return manejarError(
            res, destino, error,
            'No se pudo completar la revisión.'
        );
    }
};
