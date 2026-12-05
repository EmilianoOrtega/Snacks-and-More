
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/admin/ingredientes';
const CATEGORIAS = ['comida', 'snack', 'bebida'];

// ==========================================
// VALIDACIONES
// ==========================================

function esAdmin(req) {
    return req.usuario?.rol === 'admin';
}

function errorDatos(mensaje, status = 400) {
    const error = new Error(mensaje);
    error.status = status;
    return error;
}

function idValido(valor) {
    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0;
}

function precioValido(valor) {
    return /^\d{1,8}(\.\d{1,2})?$/.test(
        String(valor ?? '').trim()
    );
}

function marcado(valor) {
    return [true, 1, '1', 'on'].includes(valor);
}

function validarIngrediente(body = {}) {
    const nombre = String(body.nombre || '').trim();
    const categoria = body.categoria;

    const lista = Array.isArray(body.tipos_producto)
        ? body.tipos_producto
        : body.tipos_producto === undefined
            ? []
            : [body.tipos_producto];

    if (lista.some(id => !idValido(id))) {
        throw errorDatos('Hay tipos de producto inválidos.');
    }

    const tipos_producto = [...new Set(lista.map(Number))];

    const es_aderezo = marcado(body.es_aderezo) ? 1 : 0;
    const es_sabor = !es_aderezo && marcado(body.es_sabor) ? 1 : 0;

    const permite_extra =
        !es_sabor && !es_aderezo && marcado(body.permite_extra)
            ? 1 : 0;

    const max_extra = es_aderezo
        ? 1
        : Number(body.max_extra ?? 20);

    if (!nombre || nombre.length > 100) {
        throw errorDatos('Ingresa un nombre de ingrediente válido.');
    }

    if (!CATEGORIAS.includes(categoria)) {
        throw errorDatos('Selecciona una categoría válida.');
    }

    if (!precioValido(body.precio_base) ||
        !precioValido(body.precio_extra)) {
        throw errorDatos('Ingresa precios válidos, con hasta dos decimales.');
    }

    if (!tipos_producto.length) {
        throw errorDatos('Selecciona al menos un tipo de producto compatible.');
    }

    if (!Number.isInteger(max_extra) ||
        max_extra < 1 || max_extra > 20) {
        throw errorDatos('El máximo de porciones debe estar entre 1 y 20.');
    }

    return {
        nombre,
        categoria,
        precio_base: Number(body.precio_base),
        precio_extra: Number(body.precio_extra),
        tipos_producto,
        permite_extra,
        max_extra,
        es_sabor,
        es_aderezo
    };
}

// ==========================================
// RESPUESTAS Y TRANSACCIONES
// ==========================================

function responder(req, res, mensaje, status = 200) {
    const correcto = status < 400;

    if ((req.get('Accept') || '').includes('application/json')) {
        return res.status(status).json({
            ok: correcto,
            ...(correcto ? { mensaje } : { error: mensaje })
        });
    }

    const parametro = correcto ? 'ok' : 'error';

    return res.redirect(
        `${RUTA}?${parametro}=${encodeURIComponent(mensaje)}`
    );
}

function manejarError(req, res, error) {
    console.error('Gestión de ingredientes:', error);

    if (error.code === 'ER_DUP_ENTRY') {
        return responder(
            req, res,
            'Ya existe un ingrediente con esos datos.',
            409
        );
    }

    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
        return responder(
            req, res,
            'El ingrediente tiene registros asociados y no puede eliminarse.',
            409
        );
    }

    return responder(
        req, res,
        error.status ? error.message : 'No se pudo completar la operación.',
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
        try {
            await connection.rollback();
        } catch (e) {
            console.error('Error al revertir:', e);
        }

        throw error;

    } finally {
        connection.release();
    }
}

// ==========================================
// COMPATIBILIDADES
// ==========================================

async function guardarCompatibilidades(
    connection, ingredienteId, datos
) {
    const ids = datos.tipos_producto;
    const marcadores = ids.map(() => '?').join(',');

    const [tipos] = await connection.query(`
        SELECT id
        FROM tipos_producto
        WHERE id IN (${marcadores})
          AND categoria = ?
          AND activo = 1
    `, [...ids, datos.categoria]);

    if (tipos.length !== ids.length) {
        throw errorDatos(
            'Selecciona tipos activos de la misma categoría.'
        );
    }

    await connection.query(`
        DELETE FROM ingrediente_tipo_producto
        WHERE ingrediente_id = ?
    `, [ingredienteId]);

    const valores = ids.map(() => '(?, ?)').join(',');

    await connection.query(`
        INSERT INTO ingrediente_tipo_producto
            (ingrediente_id, tipo_producto_id)
        VALUES ${valores}
    `, ids.flatMap(id => [ingredienteId, id]));
}

// ==========================================
// PROTEGER RECETAS EXISTENTES
// ==========================================

async function validarRecetas(connection, id, datos) {
    const [usos] = await connection.query(`
        SELECT
            p.nombre,
            p.categoria,
            p.tipo_producto_id,
            pi.cantidad
        FROM producto_ingrediente pi
        INNER JOIN productos p ON p.id = pi.producto_id
        WHERE pi.ingrediente_id = ?
    `, [id]);

    if (!usos.length) return;

    if (datos.es_sabor || datos.es_aderezo) {
        throw errorDatos(
            'Este ingrediente se utiliza en recetas base. ' +
            'Retíralo de esas recetas antes de convertirlo en sabor o aderezo.'
        );
    }

    for (const producto of usos) {
        if (
            producto.categoria !== datos.categoria ||
            !datos.tipos_producto.includes(
                Number(producto.tipo_producto_id)
            )
        ) {
            throw errorDatos(
                `El ingrediente forma parte de la receta de ${producto.nombre}. ` +
                'Debes conservar su compatibilidad.'
            );
        }

        if (Number(producto.cantidad) > datos.max_extra) {
            throw errorDatos(
                `La receta de ${producto.nombre} utiliza ` +
                `${producto.cantidad} porciones. ` +
                'El máximo no puede ser inferior a esa cantidad.'
            );
        }
    }
}

// ==========================================
// MOSTRAR INGREDIENTES
// ==========================================

exports.getIngredientes = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const [ingredientes] = await db.query(`
            SELECT *
            FROM ingredientes
            ORDER BY categoria, nombre
        `);

        const [tiposProducto] = await db.query(`
            SELECT id, nombre, categoria
            FROM tipos_producto
            WHERE activo = 1
            ORDER BY categoria, nombre
        `);

        const [relaciones] = await db.query(`
            SELECT ingrediente_id, tipo_producto_id
            FROM ingrediente_tipo_producto
        `);

        const tiposPorIngrediente = {};

        for (const relacion of relaciones) {
            (tiposPorIngrediente[relacion.ingrediente_id] ||= [])
                .push(Number(relacion.tipo_producto_id));
        }

        return res.render('admin_ingredientes', {
            usuario: req.usuario,
            ingredientes,
            tiposProducto,
            tiposPorIngrediente,
            mensaje: String(req.query.ok || ''),
            error: String(req.query.error || '')
        });

    } catch (error) {
        console.error(error);
        return res.status(500).send(
            'No se pudo consultar el catálogo de ingredientes.'
        );
    }
};

// ==========================================
// CREAR INGREDIENTE
// ==========================================

async function crearIngrediente(datos) {
    return transaccion(async connection => {
        const [resultado] = await connection.query(`
            INSERT INTO ingredientes (
                nombre, categoria, precio_base,
                precio_extra, permite_extra, max_extra,
                es_sabor, es_aderezo, activo
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
        `, [
            datos.nombre,
            datos.categoria,
            datos.precio_base,
            datos.precio_extra,
            datos.permite_extra,
            datos.max_extra,
            datos.es_sabor,
            datos.es_aderezo
        ]);

        await guardarCompatibilidades(
            connection,
            resultado.insertId,
            datos
        );

        return resultado.insertId;
    });
}

exports.addIngrediente = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const datos = validarIngrediente(req.body);

        await crearIngrediente(datos);

        return responder(
            req, res,
            `El ingrediente ${datos.nombre} se agregó correctamente.`,
            201
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// REGISTRO RÁPIDO DESDE PRODUCTOS
// ==========================================

exports.addIngredienteRapido = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).json({
            error: 'Acceso restringido.'
        });
    }

    try {
        const datos = validarIngrediente(req.body);
        const id = await crearIngrediente(datos);

        // Conservamos la estructura que espera
        // el formulario actual de Productos.
        return res.status(201).json({
            id,
            ...datos,
            tipos: datos.tipos_producto
        });

    } catch (error) {
        console.error(error);

        return res.status(
            error.code === 'ER_DUP_ENTRY'
                ? 409
                : error.status || 500
        ).json({
            error: error.code === 'ER_DUP_ENTRY'
                ? 'Ya existe un ingrediente con esos datos.'
                : error.status
                    ? error.message
                    : 'No se pudo guardar el ingrediente.'
        });
    }
};

// ==========================================
// EDITAR INGREDIENTE
// ==========================================

exports.editIngrediente = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const id = Number(req.params.id);

        if (!idValido(id)) {
            throw errorDatos('Ingrediente inválido.');
        }

        const datos = validarIngrediente(req.body);

        await transaccion(async connection => {
            const [existentes] = await connection.query(`
                SELECT id
                FROM ingredientes
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!existentes.length) {
                throw errorDatos('Ingrediente no encontrado.', 404);
            }

            await validarRecetas(connection, id, datos);

            await connection.query(`
                UPDATE ingredientes
                SET nombre = ?,
                    categoria = ?,
                    precio_base = ?,
                    precio_extra = ?,
                    permite_extra = ?,
                    max_extra = ?,
                    es_sabor = ?,
                    es_aderezo = ?
                WHERE id = ?
            `, [
                datos.nombre,
                datos.categoria,
                datos.precio_base,
                datos.precio_extra,
                datos.permite_extra,
                datos.max_extra,
                datos.es_sabor,
                datos.es_aderezo,
                id
            ]);

            await guardarCompatibilidades(
                connection, id, datos
            );
        });

        return responder(
            req, res,
            `El ingrediente ${datos.nombre} se actualizó correctamente.`
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// ELIMINAR INGREDIENTE
// ==========================================

exports.deleteIngrediente = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const id = Number(req.params.id);

        if (!idValido(id)) {
            throw errorDatos('Ingrediente inválido.');
        }

        const nombre = await transaccion(async connection => {
            const [ingredientes] = await connection.query(`
                SELECT id, nombre
                FROM ingredientes
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!ingredientes.length) {
                throw errorDatos('Ingrediente no encontrado.', 404);
            }

            const [recetas] = await connection.query(`
                SELECT producto_id
                FROM producto_ingrediente
                WHERE ingrediente_id = ?
                LIMIT 1
            `, [id]);

            if (recetas.length) {
                throw errorDatos(
                    'No puedes eliminar este ingrediente porque forma parte de una receta.',
                    409
                );
            }

            const [ventas] = await connection.query(`
                SELECT detalle_id
                FROM orden_detalle_ingredientes
                WHERE ingrediente_id = ?
                LIMIT 1
            `, [id]);

            if (ventas.length) {
                throw errorDatos(
                    'No puedes eliminar este ingrediente porque tiene historial de ventas.',
                    409
                );
            }

            await connection.query(`
                DELETE FROM ingrediente_tipo_producto
                WHERE ingrediente_id = ?
            `, [id]);

            await connection.query(`
                DELETE FROM ingredientes
                WHERE id = ?
            `, [id]);

            return ingredientes[0].nombre;
        });

        return responder(
            req, res,
            `El ingrediente ${nombre} fue eliminado.`
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};
