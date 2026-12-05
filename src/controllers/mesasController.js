
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/admin/mesas';
const MAXIMO_MESAS = 1000;

// ==========================================
// FUNCIONES AUXILIARES
// ==========================================

function esAdmin(req, res) {
    if (req.usuario?.rol !== 'admin') {
        res.status(403).send('Acceso restringido.');
        return false;
    }

    return true;
}

function enteroPositivo(valor) {
    if (!/^\d+$/.test(String(valor ?? '').trim())) {
        return null;
    }

    const numero = Number(valor);

    return Number.isSafeInteger(numero) && numero > 0
        ? numero
        : null;
}

function responder(res, mensaje, correcto = true) {
    const parametro = correcto ? 'ok' : 'error';

    return res.redirect(
        `${RUTA}?${parametro}=${encodeURIComponent(mensaje)}`
    );
}

function errorMesa(mensaje) {
    const error = new Error(mensaje);
    error.esValidacion = true;
    return error;
}

// Serializar las operaciones administrativas
// mediante el bloqueo de la configuración.
async function ejecutarOperacion(req, res, operacion) {
    if (!esAdmin(req, res)) return;

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [configuracion] = await connection.query(`
            SELECT limite_mesas
            FROM configuracion_restaurante
            WHERE id = 1
            FOR UPDATE
        `);

        if (!configuracion.length) {
            throw errorMesa(
                'No se encontró la configuración del restaurante.'
            );
        }

        const limite = Number(
            configuracion[0].limite_mesas
        );

        const mensaje = await operacion(
            connection,
            limite
        );

        await connection.commit();

        return responder(res, mensaje);

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error(rollbackError);
            }
        }

        if (error.esValidacion) {
            return responder(res, error.message, false);
        }

        console.error('Error en gestión de mesas:', error);

        return responder(
            res,
            'No se pudo completar la operación.',
            false
        );

    } finally {
        if (connection) connection.release();
    }
}

// ==========================================
// 1. MOSTRAR MESAS
// ==========================================

exports.getMesas = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const [configuracion] = await db.query(`
            SELECT limite_mesas
            FROM configuracion_restaurante
            WHERE id = 1
        `);

        if (!configuracion.length) {
            return res.status(500).send(
                'Falta configurar la capacidad del restaurante.'
            );
        }

        const [mesas] = await db.query(`
            SELECT id, numero, activa
            FROM mesas
            ORDER BY numero ASC
        `);

        const limite = Number(
            configuracion[0].limite_mesas
        );

        const habilitadas = mesas.filter(
            mesa => Number(mesa.activa) === 1
        ).length;

        return res.render('admin_mesas', {
            usuario: req.usuario,
            mesas,
            limite,
            maximoMesas: MAXIMO_MESAS,

            resumen: {
                registradas: mesas.length,
                habilitadas,
                mantenimiento: mesas.length - habilitadas,
                lugaresRestantes: Math.max(
                    0,
                    limite - mesas.length
                )
            },

            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error('Error al consultar mesas:', error);

        return res.status(500).send(
            'No se pudieron consultar las mesas.'
        );
    }
};

// ==========================================
// 2. AGREGAR MESA
// ==========================================

exports.addMesa = (req, res) => {
    return ejecutarOperacion(
        req,
        res,
        async (connection, limite) => {

            const numero = enteroPositivo(
                req.body?.numero
            );

            if (numero === null) {
                throw errorMesa(
                    'Ingresa un número de mesa válido.'
                );
            }

            const [existentes] = await connection.query(`
                SELECT id
                FROM mesas
                WHERE numero = ?
                LIMIT 1
            `, [numero]);

            if (existentes.length) {
                throw errorMesa(
                    `La mesa ${numero} ya está registrada.`
                );
            }

            if (numero > limite) {
                throw errorMesa(
                    `Solo puedes registrar mesas del 1 al ${limite}. ` +
                    'Modifica la capacidad del local si necesitas ampliarla.'
                );
            }

            const [registros] = await connection.query(`
                SELECT COUNT(*) AS total
                FROM mesas
            `);

            if (Number(registros[0].total) >= limite) {
                throw errorMesa(
                    'El restaurante alcanzó su capacidad máxima de mesas.'
                );
            }

            try {
                await connection.query(`
                    INSERT INTO mesas (
                        numero,
                        activa
                    )
                    VALUES (?, 1)
                `, [numero]);

            } catch (error) {
                if (error.code === 'ER_DUP_ENTRY') {
                    throw errorMesa(
                        `La mesa ${numero} ya está registrada.`
                    );
                }

                throw error;
            }

            return `La mesa ${numero} se agregó correctamente.`;
        }
    );
};

// ==========================================
// 3. CAMBIAR CAPACIDAD DEL RESTAURANTE
// ==========================================

exports.actualizarCapacidad = (req, res) => {
    return ejecutarOperacion(
        req,
        res,
        async (connection, limiteActual) => {

            const nuevoLimite = enteroPositivo(
                req.body?.limite_mesas
            );

            if (
                nuevoLimite === null ||
                nuevoLimite > MAXIMO_MESAS
            ) {
                throw errorMesa(
                    `La capacidad debe estar entre 1 y ${MAXIMO_MESAS} mesas.`
                );
            }

            if (nuevoLimite === limiteActual) {
                throw errorMesa(
                    'La capacidad ingresada es igual a la actual.'
                );
            }

            const [mesas] = await connection.query(`
                SELECT
                    COUNT(*) AS total,
                    COALESCE(MAX(numero), 0) AS numero_mayor
                FROM mesas
            `);

            const total = Number(mesas[0].total);
            const numeroMayor = Number(
                mesas[0].numero_mayor
            );

            if (
                nuevoLimite < total ||
                nuevoLimite < numeroMayor
            ) {
                throw errorMesa(
                    'No puedes reducir la capacidad porque existen ' +
                    'mesas registradas fuera del nuevo límite.'
                );
            }

            await connection.query(`
                UPDATE configuracion_restaurante
                SET limite_mesas = ?
                WHERE id = 1
            `, [nuevoLimite]);

            return (
                `Capacidad actualizada de ${limiteActual} ` +
                `a ${nuevoLimite} mesas.`
            );
        }
    );
};

// ==========================================
// 4. MANTENIMIENTO Y REACTIVACIÓN
// ==========================================

exports.cambiarEstadoMesa = (req, res) => {
    return ejecutarOperacion(
        req,
        res,
        async connection => {

            const id = enteroPositivo(req.params.id);
            const estado = String(req.body?.activa ?? '');

            if (
                id === null ||
                !['0', '1'].includes(estado)
            ) {
                throw errorMesa('Datos de mesa inválidos.');
            }

            const [mesas] = await connection.query(`
                SELECT id, numero, activa
                FROM mesas
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!mesas.length) {
                throw errorMesa('La mesa no existe.');
            }

            const mesa = mesas[0];
            const activa = Number(estado);

            if (Number(mesa.activa) === activa) {
                return 'La mesa ya se encuentra en ese estado.';
            }

            await connection.query(`
                UPDATE mesas
                SET activa = ?
                WHERE id = ?
            `, [activa, id]);

            return activa === 1
                ? `La mesa ${mesa.numero} volvió a estar habilitada.`
                : `La mesa ${mesa.numero} quedó en mantenimiento.`;
        }
    );
};

// ==========================================
// 5. ELIMINAR MESA
// ==========================================

exports.deleteMesa = (req, res) => {
    return ejecutarOperacion(
        req,
        res,
        async connection => {

            const id = enteroPositivo(req.params.id);

            if (id === null) {
                throw errorMesa('ID de mesa inválido.');
            }

            const [mesas] = await connection.query(`
                SELECT id, numero
                FROM mesas
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!mesas.length) {
                throw errorMesa('La mesa no existe.');
            }

            const mesa = mesas[0];

            // Conservar el historial de ventas.
            const [ordenes] = await connection.query(`
                SELECT id
                FROM ordenes
                WHERE mesa_id = ?
                LIMIT 1
            `, [id]);

            if (ordenes.length) {
                throw errorMesa(
                    `La mesa ${mesa.numero} tiene órdenes asociadas. ` +
                    'Puedes ponerla en mantenimiento, pero no eliminarla.'
                );
            }

            try {
                await connection.query(`
                    DELETE FROM mesas
                    WHERE id = ?
                `, [id]);

            } catch (error) {
                if (error.code === 'ER_ROW_IS_REFERENCED_2') {
                    throw errorMesa(
                        'La mesa tiene registros asociados y no puede eliminarse.'
                    );
                }

                throw error;
            }

            return `La mesa ${mesa.numero} fue eliminada.`;
        }
    );
};
