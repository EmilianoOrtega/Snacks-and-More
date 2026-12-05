
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/admin/salones';
const TAMANOS = ['chico', 'mediano', 'grande'];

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

function idValido(valor) {
    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0;
}

function errorDatos(mensaje, status = 400) {
    const error = new Error(mensaje);
    error.status = status;
    return error;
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
    console.error('Gestión de salones:', error);

    if (error.code === 'ER_DUP_ENTRY') {
        return responder(
            req, res,
            'Ya existe un salón con ese nombre.',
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

// ==========================================
// VALIDAR INFORMACIÓN DEL SALÓN
// ==========================================

function validarSalon(body = {}) {
    const nombre = String(body.nombre || '').trim();
    const tamano = body.tamano;
    const capacidad = Number(body.capacidad_maxima);
    const precio = String(body.precio_renta ?? '').trim();
    const brincolines = Number(body.brincolines_incluidos);
    const descripcion = String(body.descripcion || '').trim();

    if (!nombre || nombre.length > 100) {
        throw errorDatos('Ingresa un nombre válido para el salón.');
    }

    if (!TAMANOS.includes(tamano)) {
        throw errorDatos('Selecciona un tamaño válido.');
    }

    if (!Number.isSafeInteger(capacidad) ||
        capacidad < 1 || capacidad > 10000) {
        throw errorDatos(
            'La capacidad debe estar entre 1 y 10,000 personas.'
        );
    }

    if (!/^\d{1,8}(\.\d{1,2})?$/.test(precio)) {
        throw errorDatos('Ingresa un precio de renta válido.');
    }

    if (![1, 2].includes(brincolines)) {
        throw errorDatos(
            'Selecciona una capacidad de 1 o 2 brincolines.'
        );
    }

    if (descripcion.length > 300) {
        throw errorDatos(
            'La descripción no puede superar los 300 caracteres.'
        );
    }

    return {
        nombre,
        tamano,
        capacidad_maxima: capacidad,
        precio_renta: precio,
        brincolines_incluidos: brincolines,
        descripcion
    };
}

function parametros(datos) {
    return [
        datos.nombre,
        datos.tamano,
        datos.capacidad_maxima,
        datos.precio_renta,
        datos.brincolines_incluidos,
        datos.descripcion
    ];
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
// 1. CONSULTAR SALONES
// ==========================================

exports.getSalones = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const [salones] = await db.query(`
            SELECT *
            FROM salones_evento
            ORDER BY activo DESC, tamano, nombre
        `);

        const habilitados = salones.filter(
            salon => Number(salon.activo) === 1
        ).length;

        res.set('Cache-Control', 'no-store');

        return res.render('admin_salones', {
            usuario: req.usuario,
            salones,

            resumen: {
                total: salones.length,
                habilitados,
                inactivos: salones.length - habilitados
            },

            mensaje: String(req.query.ok || ''),
            error: String(req.query.error || '')
        });

    } catch (error) {
        console.error(error);

        return res.status(500).send(
            'No se pudo cargar el catálogo de salones.'
        );
    }
};

// ==========================================
// 2. REGISTRAR SALÓN
// ==========================================

exports.crearSalon = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const datos = validarSalon(req.body);

        await db.query(`
            INSERT INTO salones_evento (
                nombre,
                tamano,
                capacidad_maxima,
                precio_renta,
                brincolines_incluidos,
                descripcion,
                activo
            )
            VALUES (?, ?, ?, ?, ?, ?, 1)
        `, parametros(datos));

        return responder(
            req, res,
            `${datos.nombre} se registró correctamente.`,
            201
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// 3. EDITAR SALÓN
// ==========================================

exports.editarSalon = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const id = Number(req.params.id);

        if (!idValido(id)) {
            throw errorDatos('Salón inválido.');
        }

        const datos = validarSalon(req.body);

        await transaccion(async connection => {
            // Bloquear el salón mientras se actualiza.
            const [salones] = await connection.query(`
                SELECT id, brincolines_incluidos
                FROM salones_evento
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!salones.length) {
                throw errorDatos('El salón no existe.', 404);
            }

            const salon = salones[0];

            const [reservaciones] = await connection.query(`
                SELECT
                    COUNT(*) AS total,
                    COALESCE(MAX(cantidad_personas), 0)
                        AS maximo_reservado
                FROM reservaciones_evento
                WHERE salon_id = ?
                  AND estado NOT IN (
                      'cancelada',
                      'finalizada'
                  )
            `, [id]);

            const total = Number(reservaciones[0].total);

            const maximo = Number(
                reservaciones[0].maximo_reservado
            );

            // Conservar la capacidad de eventos existentes.
            if (datos.capacidad_maxima < maximo) {
                throw errorDatos(
                    `No puedes reducir la capacidad por debajo de ` +
                    `${maximo} personas porque existen reservaciones.`,
                    409
                );
            }

            // La cantidad todavía es consultada directamente
            // desde el salón por el módulo de asignaciones.
            if (
                total > 0 &&
                datos.brincolines_incluidos !==
                    Number(salon.brincolines_incluidos)
            ) {
                throw errorDatos(
                    'No puedes modificar la capacidad de brincolines ' +
                    'mientras existan reservaciones sin finalizar.',
                    409
                );
            }

            await connection.query(`
                UPDATE salones_evento
                SET nombre = ?,
                    tamano = ?,
                    capacidad_maxima = ?,
                    precio_renta = ?,
                    brincolines_incluidos = ?,
                    descripcion = ?
                WHERE id = ?
            `, [...parametros(datos), id]);
        });

        return responder(
            req, res,
            `${datos.nombre} se actualizó correctamente.`
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// 4. HABILITAR O DESHABILITAR SALÓN
// ==========================================

exports.cambiarEstadoSalon = async (req, res) => {
    if (!esAdmin(req, res)) return;

    try {
        const id = Number(req.params.id);
        const estado = String(req.body?.activo ?? '');

        if (!idValido(id) || !['0', '1'].includes(estado)) {
            throw errorDatos('Datos de salón inválidos.');
        }

        const mensaje = await transaccion(async connection => {
            const [salones] = await connection.query(`
                SELECT id, nombre
                FROM salones_evento
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!salones.length) {
                throw errorDatos('El salón no existe.', 404);
            }

            await connection.query(`
                UPDATE salones_evento
                SET activo = ?
                WHERE id = ?
            `, [Number(estado), id]);

            return estado === '1'
                ? `${salones[0].nombre} quedó habilitado.`
                : `${salones[0].nombre} quedó fuera de servicio.`;
        });

        return responder(req, res, mensaje);

    } catch (error) {
        return manejarError(req, res, error);
    }
};
