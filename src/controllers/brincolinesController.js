
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/admin/brincolines';
const TIPOS = ['chico', 'mediano', 'grande'];
const ESTADOS = ['operativo', 'mantenimiento', 'fuera_servicio'];

const MEDIDAS = [
    'largo_m',
    'ancho_m',
    'alto_m',
    'espacio_minimo_largo_m',
    'espacio_minimo_ancho_m'
];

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

function idValido(id) {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

function errorDatos(mensaje, status = 400) {
    const error = new Error(mensaje);
    error.status = status;
    return error;
}

function decimal(valor, enteros, positivo = true) {
    const texto = String(valor ?? '').trim();
    const patron = new RegExp(
        '^\\d{1,' + enteros + '}(\\.\\d{1,2})?$'
    );

    if (!patron.test(texto)) return null;

    const numero = Number(texto);

    if (!Number.isFinite(numero) || (positivo && numero <= 0)) {
        return null;
    }

    return numero.toFixed(2);
}

function responder(req, res, mensaje, status = 200) {
    const correcto = status < 400;

    if ((req.get('Accept') || '').includes('application/json')) {
        return res.status(status).json({
            ok: correcto,
            ...(correcto ? { mensaje } : { error: mensaje })
        });
    }

    return res.redirect(
        `${RUTA}?${correcto ? 'ok' : 'error'}=` +
        encodeURIComponent(mensaje)
    );
}

function manejarError(req, res, error) {
    console.error('Inventario de brincolines:', error);

    if (error.code === 'ER_DUP_ENTRY') {
        return responder(
            req, res,
            'Ya existe un brincolín con ese código de inventario.',
            409
        );
    }

    return responder(
        req, res,
        error.status
            ? error.message
            : 'No se pudo completar la operación.',
        error.status || 500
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
        await connection.rollback().catch(console.error);
        throw error;

    } finally {
        connection.release();
    }
}

// ==========================================
// VALIDACIÓN DEL BRINCOLÍN
// ==========================================

function validarDatos(body = {}) {
    const codigo = String(body.codigo || '').trim().toUpperCase();
    const nombre = String(body.nombre || '').trim();
    const descripcion = String(body.descripcion || '').trim();

    const tipo = body.tipo;
    const estado = body.estado_fisico || 'operativo';

    if (!/^[A-Z0-9_-]{2,30}$/.test(codigo)) {
        throw errorDatos(
            'Ingresa un código válido de entre 2 y 30 caracteres.'
        );
    }

    if (!nombre || nombre.length > 120) {
        throw errorDatos('Ingresa un nombre válido.');
    }

    if (!TIPOS.includes(tipo)) {
        throw errorDatos('Selecciona un tamaño válido.');
    }

    if (!ESTADOS.includes(estado)) {
        throw errorDatos('Selecciona un estado físico válido.');
    }

    if (descripcion.length > 500) {
        throw errorDatos(
            'La descripción no puede superar los 500 caracteres.'
        );
    }

    const medidas = {};

    for (const campo of MEDIDAS) {
        medidas[campo] = decimal(body[campo], 4);

        if (medidas[campo] === null) {
            throw errorDatos(
                'Las dimensiones y el espacio mínimo deben ser positivos.'
            );
        }
    }

    if (
        Number(medidas.espacio_minimo_largo_m) < Number(medidas.largo_m) ||
        Number(medidas.espacio_minimo_ancho_m) < Number(medidas.ancho_m)
    ) {
        throw errorDatos(
            'El espacio mínimo de instalación no puede ser menor ' +
            'que las dimensiones del brincolín.'
        );
    }

    const precio = decimal(body.precio_renta, 8, false);
    const deposito = decimal(body.deposito_garantia, 8, false);

    if (precio === null || deposito === null) {
        throw errorDatos('Ingresa un precio y un depósito válidos.');
    }

    const electricidad = String(body.requiere_electricidad ?? '');

    if (!['0', '1'].includes(electricidad)) {
        throw errorDatos('Indica si requiere electricidad.');
    }

    return {
        codigo,
        nombre,
        tipo,
        descripcion: descripcion || null,
        ...medidas,
        requiere_electricidad: Number(electricidad),
        precio_renta: precio,
        deposito_garantia: deposito,
        estado_fisico: estado
    };
}

function parametros(b) {
    return [
        b.codigo,
        b.nombre,
        b.tipo,
        b.descripcion,
        b.largo_m,
        b.ancho_m,
        b.alto_m,
        b.espacio_minimo_largo_m,
        b.espacio_minimo_ancho_m,
        b.requiere_electricidad,
        b.precio_renta,
        b.deposito_garantia,
        b.estado_fisico
    ];
}

// ==========================================
// PROTEGER ASIGNACIONES EXISTENTES
// ==========================================

async function tieneAsignacionesVigentes(connection, id) {
    const [filas] = await connection.query(`
        SELECT o.id
        FROM ocupaciones_brincolines o
        LEFT JOIN reservaciones_evento e
            ON e.id = o.reservacion_evento_id
        WHERE o.brincolin_id = ?
          AND (
              o.estado = 'en_uso'
              OR (
                  o.estado = 'reservado'
                  AND (
                      o.fin > NOW()
                      OR e.estado IN ('en_curso', 'finalizada')
                  )
              )
          )
        LIMIT 1
        FOR UPDATE
    `, [id]);

    return filas.length > 0;
}

// ==========================================
// 1. CONSULTAR INVENTARIO
// ==========================================

exports.getBrincolines = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const [brincolines] = await db.query(`
            SELECT
                b.*,

                (
                    SELECT COUNT(*)
                    FROM ocupaciones_brincolines o
                    WHERE o.brincolin_id = b.id
                      AND o.estado = 'reservado'
                      AND o.fin > NOW()
                ) AS reservas_vigentes,

                (
                    SELECT COUNT(*)
                    FROM ocupaciones_brincolines o
                    WHERE o.brincolin_id = b.id
                      AND o.estado = 'en_uso'
                ) AS ocupaciones_en_uso,

                (
                    SELECT COUNT(*)
                    FROM ocupaciones_brincolines o
                    WHERE o.brincolin_id = b.id
                      AND o.estado = 'reservado'
                      AND o.inicio <= NOW()
                      AND o.fin > NOW()
                ) AS reservas_actuales,

                (
                    SELECT COUNT(*)
                    FROM ocupaciones_brincolines o
                    INNER JOIN reservaciones_evento e
                        ON e.id = o.reservacion_evento_id
                    WHERE o.brincolin_id = b.id
                      AND o.estado = 'reservado'
                      AND e.estado IN ('en_curso', 'finalizada')
                ) AS pendientes_liberacion

            FROM brincolines b

            ORDER BY b.activo DESC, b.codigo ASC
        `);

        const resumen = {
            total: brincolines.length,
            activos: 0,
            disponibles_ahora: 0,
            mantenimiento: 0,
            ocupados_ahora: 0
        };

        for (const b of brincolines) {
            const activo = Number(b.activo) === 1;
            const operativo = b.estado_fisico === 'operativo';

            const ocupado =
                Number(b.ocupaciones_en_uso) > 0 ||
                Number(b.reservas_actuales) > 0 ||
                Number(b.pendientes_liberacion) > 0;

            if (activo) resumen.activos++;

            if (b.estado_fisico === 'mantenimiento') {
                resumen.mantenimiento++;
            }

            if (ocupado) resumen.ocupados_ahora++;

            if (activo && operativo && !ocupado) {
                resumen.disponibles_ahora++;
            }
        }

        res.set('Cache-Control', 'no-store');

        return res.render('admin_brincolines', {
            usuario: req.usuario,
            brincolines,
            resumen,
            mensaje: String(req.query.ok || ''),
            error: String(req.query.error || '')
        });

    } catch (error) {
        console.error(error);

        return res.status(500).send(
            'No se pudo cargar el inventario de brincolines.'
        );
    }
};

// ==========================================
// 2. REGISTRAR BRINCOLÍN
// ==========================================

exports.crearBrincolin = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const b = validarDatos(req.body);

        await db.query(`
            INSERT INTO brincolines (
                codigo, nombre, tipo, descripcion,
                largo_m, ancho_m, alto_m,
                espacio_minimo_largo_m,
                espacio_minimo_ancho_m,
                requiere_electricidad,
                precio_renta, deposito_garantia,
                estado_fisico, activo
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `, parametros(b));

        return responder(
            req, res,
            `${b.nombre} se registró correctamente.`,
            201
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// 3. EDITAR BRINCOLÍN
// ==========================================

exports.editarBrincolin = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const id = Number(req.params.id);

        if (!idValido(id)) {
            throw errorDatos('Brincolín inválido.');
        }

        const b = validarDatos(req.body);

        await transaccion(async connection => {
            const [filas] = await connection.query(`
                SELECT *
                FROM brincolines
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!filas.length) {
                throw errorDatos('El brincolín no existe.', 404);
            }

            const actual = filas[0];

            const cambiaMedidas = MEDIDAS.some(
                campo => Number(actual[campo]) !== Number(b[campo])
            );

            const cambiaElectricidad =
                Number(actual.requiere_electricidad) !==
                Number(b.requiere_electricidad);

            const cambiaTipo = actual.tipo !== b.tipo;

            const retiraDeServicio =
                actual.estado_fisico === 'operativo' &&
                b.estado_fisico !== 'operativo';

            if (
                cambiaMedidas ||
                cambiaElectricidad ||
                cambiaTipo ||
                retiraDeServicio
            ) {
                if (await tieneAsignacionesVigentes(connection, id)) {
                    throw errorDatos(
                        'El brincolín tiene asignaciones activas o futuras. ' +
                        'Resuélvelas antes de cambiar sus características ' +
                        'de instalación o retirarlo de servicio.',
                        409
                    );
                }
            }

            await connection.query(`
                UPDATE brincolines
                SET codigo = ?,
                    nombre = ?,
                    tipo = ?,
                    descripcion = ?,
                    largo_m = ?,
                    ancho_m = ?,
                    alto_m = ?,
                    espacio_minimo_largo_m = ?,
                    espacio_minimo_ancho_m = ?,
                    requiere_electricidad = ?,
                    precio_renta = ?,
                    deposito_garantia = ?,
                    estado_fisico = ?
                WHERE id = ?
            `, [...parametros(b), id]);
        });

        return responder(
            req, res,
            `${b.nombre} se actualizó correctamente.`
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// 4. ACTIVAR O DESACTIVAR BRINCOLÍN
// ==========================================

exports.cambiarEstadoBrincolin = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const id = Number(req.params.id);
        const estado = String(req.body?.activo ?? '');

        if (!idValido(id) || !['0', '1'].includes(estado)) {
            throw errorDatos('Datos de brincolín inválidos.');
        }

        const mensaje = await transaccion(async connection => {
            const [filas] = await connection.query(`
                SELECT id, nombre, activo
                FROM brincolines
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!filas.length) {
                throw errorDatos('El brincolín no existe.', 404);
            }

            const actual = filas[0];
            const nuevoEstado = Number(estado);

            if (Number(actual.activo) === nuevoEstado) {
                return 'La unidad ya se encuentra en ese estado.';
            }

            if (
                nuevoEstado === 0 &&
                await tieneAsignacionesVigentes(connection, id)
            ) {
                throw errorDatos(
                    'No puedes desactivar esta unidad porque tiene ' +
                    'reservaciones vigentes o sigue pendiente de liberación.',
                    409
                );
            }

            await connection.query(`
                UPDATE brincolines
                SET activo = ?
                WHERE id = ?
            `, [nuevoEstado, id]);

            return nuevoEstado === 1
                ? `${actual.nombre} quedó activado.`
                : `${actual.nombre} quedó desactivado.`;
        });

        return responder(req, res, mensaje);

    } catch (error) {
        return manejarError(req, res, error);
    }
};
