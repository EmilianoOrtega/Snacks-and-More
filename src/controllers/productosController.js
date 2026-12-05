
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/admin/productos';
const CATEGORIAS = ['comida', 'snack', 'bebida'];

// ==========================================
// VALIDACIONES Y RESPUESTAS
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

function listaIds(valor) {
    const lista = Array.isArray(valor)
        ? valor
        : valor === undefined ? [] : [valor];

    if (lista.some(id => !idValido(id))) {
        throw errorDatos('Hay ingredientes inválidos.');
    }

    return [...new Set(lista.map(Number))];
}

function validarProducto(body = {}) {
    const nombre = String(body.nombre || '').trim();
    const categoria = body.categoria;
    const precio = String(body.precio ?? '').trim();
    const tipo_producto_id = Number(body.tipo_producto_id);

    if (!nombre || nombre.length > 100) {
        throw errorDatos('Ingresa un nombre válido.');
    }

    if (!CATEGORIAS.includes(categoria)) {
        throw errorDatos('Selecciona una categoría válida.');
    }

    if (!/^\d{1,8}(\.\d{1,2})?$/.test(precio)) {
        throw errorDatos('Ingresa un precio válido.');
    }

    if (!idValido(tipo_producto_id)) {
        throw errorDatos('Selecciona un tipo de producto.');
    }

    const ids = listaIds(body.ingredientes);
    const obligatorios = listaIds(body.obligatorios);

    if (!ids.length) {
        throw errorDatos(
            'Selecciona al menos un ingrediente para la receta.'
        );
    }

    if (obligatorios.some(id => !ids.includes(id))) {
        throw errorDatos('Hay ingredientes obligatorios inválidos.');
    }

    const ingredientes = ids.map(id => {
        const cantidad = Number(body[`cantidad_${id}`]);

        if (!Number.isInteger(cantidad) ||
            cantidad < 1 || cantidad > 20) {
            throw errorDatos('Hay cantidades de receta inválidas.');
        }

        return {
            ingrediente_id: id,
            cantidad,
            tipo: obligatorios.includes(id)
                ? 'fijo'
                : 'movible'
        };
    });

    return {
        nombre,
        categoria,
        precio,
        tipo_producto_id,
        ingredientes
    };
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
    console.error('Error en catálogo:', error);

    if (error.code === 'ER_DUP_ENTRY') {
        return responder(
            req, res,
            'Ya existe un registro con esos datos.',
            409
        );
    }

    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
        return responder(
            req, res,
            'El producto tiene registros asociados y no puede eliminarse.',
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
// MOSTRAR CATÁLOGO
// ==========================================

exports.getProductos = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const [productos] = await db.query(`
            SELECT p.*,
                   t.nombre AS tipo_nombre,
                   t.max_sabores
            FROM productos p
            LEFT JOIN tipos_producto t
                ON t.id = p.tipo_producto_id
            ORDER BY p.categoria, p.nombre
        `);

        const [tiposProducto] = await db.query(`
            SELECT id, nombre, categoria, max_sabores
            FROM tipos_producto
            WHERE activo = 1
            ORDER BY categoria, nombre
        `);

        const [ingredientes] = await db.query(`
            SELECT *
            FROM ingredientes
            WHERE activo = 1
            ORDER BY categoria, nombre
        `);

        const [compatibilidades] = await db.query(`
            SELECT ingrediente_id, tipo_producto_id
            FROM ingrediente_tipo_producto
        `);

        const tiposPorIngrediente = {};

        for (const relacion of compatibilidades) {
            (tiposPorIngrediente[relacion.ingrediente_id] ||= [])
                .push(Number(relacion.tipo_producto_id));
        }

        for (const ingrediente of ingredientes) {
            ingrediente.tipos =
                tiposPorIngrediente[ingrediente.id] || [];
        }

        const [recetas] = await db.query(`
            SELECT
                pi.producto_id,
                pi.ingrediente_id,
                pi.cantidad,
                pi.tipo,
                i.nombre
            FROM producto_ingrediente pi
            INNER JOIN ingredientes i
                ON i.id = pi.ingrediente_id
            ORDER BY pi.producto_id, i.nombre
        `);

        const ingredientesPorProducto = {};

        for (const receta of recetas) {
            (ingredientesPorProducto[receta.producto_id] ||= [])
                .push(receta);
        }

        return res.render('admin_productos', {
            usuario: req.usuario,
            productos,
            tiposProducto,
            ingredientes,
            ingredientesPorProducto,
            mensaje: String(req.query.ok || ''),
            error: String(req.query.error || '')
        });

    } catch (error) {
        console.error('Error al consultar catálogo:', error);

        return res.status(500).send(
            'No se pudo cargar el catálogo.'
        );
    }
};

// ==========================================
// VALIDAR RECETA EN MYSQL
// ==========================================

async function validarReceta(connection, datos) {
    const [tipos] = await connection.query(`
        SELECT id, max_sabores
        FROM tipos_producto
        WHERE id = ?
          AND categoria = ?
          AND activo = 1
        FOR UPDATE
    `, [
        datos.tipo_producto_id,
        datos.categoria
    ]);

    if (tipos.length !== 1) {
        throw errorDatos(
            'El tipo de producto seleccionado no está disponible.'
        );
    }

    const ids = datos.ingredientes.map(
        ing => ing.ingrediente_id
    );

    const marcadores = ids.map(() => '?').join(',');

    // Bloquear ingredientes durante la operación.
    const [validos] = await connection.query(`
        SELECT i.id, i.nombre, i.max_extra
        FROM ingredientes i
        INNER JOIN ingrediente_tipo_producto itp
            ON itp.ingrediente_id = i.id
        WHERE i.activo = 1
          AND i.es_sabor = 0
          AND i.es_aderezo = 0
          AND i.categoria = ?
          AND itp.tipo_producto_id = ?
          AND i.id IN (${marcadores})
        FOR UPDATE
    `, [
        datos.categoria,
        datos.tipo_producto_id,
        ...ids
    ]);

    const mapa = new Map(
        validos.map(ing => [Number(ing.id), ing])
    );

    for (const seleccionado of datos.ingredientes) {
        const ingrediente = mapa.get(
            seleccionado.ingrediente_id
        );

        if (!ingrediente) {
            throw errorDatos(
                'La receta contiene ingredientes inactivos o incompatibles, sabores o aderezos.'
            );
        }

        if (seleccionado.cantidad > Number(ingrediente.max_extra)) {
            throw errorDatos(
                `${ingrediente.nombre} permite un máximo de ` +
                `${ingrediente.max_extra} porciones.`
            );
        }
    }
}

// ==========================================
// GUARDAR O ACTUALIZAR PRODUCTO
// ==========================================

async function guardarProducto(req, res, productoId = null) {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const datos = validarProducto(req.body);

        if (productoId !== null && !idValido(productoId)) {
            throw errorDatos('Producto inválido.');
        }

        await transaccion(async connection => {
            let id = productoId;

            if (id !== null) {
                const [existentes] = await connection.query(`
                    SELECT id
                    FROM productos
                    WHERE id = ?
                    FOR UPDATE
                `, [id]);

                if (!existentes.length) {
                    throw errorDatos(
                        'El producto no existe.',
                        404
                    );
                }
            }

            await validarReceta(connection, datos);

            if (id !== null) {
                await connection.query(`
                    UPDATE productos
                    SET nombre = ?,
                        precio = ?,
                        categoria = ?,
                        tipo_producto_id = ?
                    WHERE id = ?
                `, [
                    datos.nombre,
                    datos.precio,
                    datos.categoria,
                    datos.tipo_producto_id,
                    id
                ]);

                await connection.query(`
                    DELETE FROM producto_ingrediente
                    WHERE producto_id = ?
                `, [id]);

            } else {
                const [resultado] = await connection.query(`
                    INSERT INTO productos (
                        nombre,
                        precio,
                        categoria,
                        tipo_producto_id,
                        activo
                    )
                    VALUES (?, ?, ?, ?, 1)
                `, [
                    datos.nombre,
                    datos.precio,
                    datos.categoria,
                    datos.tipo_producto_id
                ]);

                id = resultado.insertId;
            }

            const valores = datos.ingredientes
                .map(() => '(?, ?, ?, ?)')
                .join(',');

            const parametros = datos.ingredientes.flatMap(ing => [
                id,
                ing.ingrediente_id,
                ing.cantidad,
                ing.tipo
            ]);

            await connection.query(`
                INSERT INTO producto_ingrediente (
                    producto_id,
                    ingrediente_id,
                    cantidad,
                    tipo
                )
                VALUES ${valores}
            `, parametros);
        });

        return responder(
            req, res,
            productoId === null
                ? `El producto ${datos.nombre} se agregó correctamente.`
                : `El producto ${datos.nombre} se actualizó correctamente.`,
            productoId === null ? 201 : 200
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
}

exports.addProducto = (req, res) => {
    return guardarProducto(req, res);
};

exports.editProducto = (req, res) => {
    return guardarProducto(
        req, res, Number(req.params.id)
    );
};

// ==========================================
// ELIMINAR PRODUCTO
// ==========================================

exports.deleteProducto = async (req, res) => {
    if (!esAdmin(req)) {
        return res.status(403).send('Acceso restringido.');
    }

    try {
        const id = Number(req.params.id);

        if (!idValido(id)) {
            throw errorDatos('Producto inválido.');
        }

        const nombre = await transaccion(async connection => {
            const [productos] = await connection.query(`
                SELECT id, nombre
                FROM productos
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            if (!productos.length) {
                throw errorDatos(
                    'El producto no existe.',
                    404
                );
            }

            const [ventas] = await connection.query(`
                SELECT id
                FROM orden_detalles
                WHERE producto_id = ?
                LIMIT 1
                FOR UPDATE
            `, [id]);

            if (ventas.length) {
                throw errorDatos(
                    'No puedes eliminar este producto porque tiene historial de ventas.',
                    409
                );
            }

            await connection.query(`
                DELETE FROM producto_ingrediente
                WHERE producto_id = ?
            `, [id]);

            await connection.query(`
                DELETE FROM productos
                WHERE id = ?
            `, [id]);

            return productos[0].nombre;
        });

        return responder(
            req, res,
            `El producto ${nombre} fue eliminado.`
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};
