
const conexion = require('../database/db');
const db = conexion.promise();

// ==========================================
// FUNCIONES AUXILIARES
// ==========================================

function tieneAcceso(req, res) {
    if (!['admin', 'cocina'].includes(req.usuario?.rol)) {
        res.status(403).json({
            ok: false,
            error: 'No tienes permiso para consultar comandas.'
        });

        return false;
    }

    return true;
}

function esRepartidor(req, res) {
    if (req.usuario?.rol !== 'repartidor') {
        res.status(403).json({
            ok: false,
            error: 'Solo los repartidores pueden entregar pedidos.'
        });

        return false;
    }

    return true;
}

function idValido(valor) {
    const id = Number(valor);

    return Number.isSafeInteger(id) && id > 0;
}

function errorJson(res, status, error) {
    return res.status(status).json({
        ok: false,
        error
    });
}

function agrupar(filas, campo, transformar) {
    const resultado = new Map();

    for (const fila of filas) {
        const id = Number(fila[campo]);

        if (!resultado.has(id)) {
            resultado.set(id, []);
        }

        resultado.get(id).push(transformar(fila));
    }

    return resultado;
}

// ==========================================
// 1. MOSTRAR PANTALLA DE COCINA
// ==========================================

exports.getCocina = (req, res) => {
    if (req.usuario?.rol === 'admin') {
        return res.redirect('/admin/ordenes');
    }

    if (req.usuario?.rol !== 'cocina') {
        return res.redirect('/');
    }

    res.set('Cache-Control', 'no-store');

    return res.render('cocina', {
        usuario: req.usuario
    });
};

// ==========================================
// 2. SUPERVISIÓN ADMINISTRATIVA
// ==========================================

exports.getAdminOrdenes = (req, res) => {
    if (req.usuario?.rol !== 'admin') {
        return res.redirect('/');
    }

    res.set('Cache-Control', 'no-store');

    return res.render('cocina', {
        usuario: req.usuario
    });
};

// ==========================================
// 3. CONSULTAR COMANDAS ACTIVAS
// ==========================================

exports.getComandas = async (req, res) => {
    if (!tieneAcceso(req, res)) return;

    try {
        res.set('Cache-Control', 'no-store');

        const [detalles] = await db.query(`
            SELECT
                d.id AS detalle_id,
                d.orden_id,
                d.producto_id,
                d.producto_nombre,
                d.cantidad,
                d.estado_preparacion,

                p.imagen,

                o.cliente_nombre,
                o.tipo_servicio,

                m.numero AS numero_mesa,

                DATE_FORMAT(
                    o.fecha, '%d/%m/%Y %H:%i'
                ) AS fecha_orden,

                UNIX_TIMESTAMP(o.fecha)
                    AS orden_timestamp,

                UNIX_TIMESTAMP(d.inicio_preparacion)
                    AS inicio_timestamp,

                UNIX_TIMESTAMP(d.listo_en)
                    AS listo_timestamp,

                CASE
                    WHEN EXISTS (
                        SELECT 1
                        FROM orden_detalles dp
                        WHERE dp.orden_id = d.orden_id
                          AND dp.estado_preparacion = 'pendiente'
                    )

                    AND NOT EXISTS (
                        SELECT 1
                        FROM orden_detalles da
                        WHERE da.orden_id = d.orden_id
                          AND da.estado_preparacion IN (
                              'preparando',
                              'listo',
                              'entregado'
                          )
                    )

                    THEN 1
                    ELSE 0

                END AS puede_cancelar_orden,

                CASE
                    WHEN d.estado_preparacion = 'listo'

                    AND NOT EXISTS (
                        SELECT 1
                        FROM orden_detalles da
                        WHERE da.orden_id = d.orden_id
                          AND da.estado_preparacion NOT IN (
                              'listo',
                              'cancelado'
                          )
                    )

                    THEN 1
                    ELSE 0

                END AS orden_lista

            FROM orden_detalles d

            INNER JOIN ordenes o
                ON o.id = d.orden_id

            LEFT JOIN mesas m
                ON m.id = o.mesa_id

            LEFT JOIN productos p
                ON p.id = d.producto_id

            WHERE o.estado_pago = 'pagado'

              AND d.estado_preparacion IN (
                  'pendiente',
                  'preparando',
                  'listo'
              )

            ORDER BY
                o.fecha ASC,
                o.id ASC,
                d.id ASC

            LIMIT 300
        `);

        const ids = detalles.map(
            item => item.detalle_id
        );

        let ingredientesPorDetalle = new Map();

        if (ids.length > 0) {
            const marcadores = ids.map(() => '?').join(',');

            // Conservar los ingredientes guardados al cobrar.
            // No reconstruir la receta con el catálogo actual.

            const [ingredientes] = await db.query(`
                SELECT
                    detalle_id,
                    ingrediente_nombre,
                    accion,
                    cantidad

                FROM orden_detalle_ingredientes

                WHERE detalle_id IN (${marcadores})

                ORDER BY id ASC
            `, ids);

            ingredientesPorDetalle = agrupar(
                ingredientes,
                'detalle_id',
                ingrediente => ({
                    nombre: ingrediente.ingrediente_nombre,
                    accion: ingrediente.accion,
                    cantidad: ingrediente.cantidad
                })
            );
        }

        const comandas = detalles.map(item => ({
            ...item,
            ingredientes:
                ingredientesPorDetalle.get(
                    Number(item.detalle_id)
                ) || []
        }));

        return res.json({
            ok: true,
            ahora: Date.now(),
            comandas
        });

    } catch (error) {
        console.error(
            'Error al consultar comandas:',
            error
        );

        return errorJson(
            res,
            500,
            'No se pudieron cargar las comandas.'
        );
    }
};

// ==========================================
// 4. ACTUALIZAR ESTADO DE PREPARACIÓN
// SOLO COCINA
// ==========================================

exports.cambiarEstado = async (req, res) => {
    if (req.usuario?.rol !== 'cocina') {
        return errorJson(
            res,
            403,
            'Solo cocina puede iniciar o finalizar la preparación.'
        );
    }

    const detalleId = Number(req.params.id);
    const nuevoEstado = req.body?.estado;

    if (!idValido(detalleId)) {
        return errorJson(
            res, 400, 'El ID del platillo es inválido.'
        );
    }

    if (!['preparando', 'listo'].includes(nuevoEstado)) {
        return errorJson(
            res, 400, 'Transición de estado no permitida.'
        );
    }

    const transiciones = {
        preparando: {
            anterior: 'pendiente',
            columnaFecha: 'inicio_preparacion'
        },

        listo: {
            anterior: 'preparando',
            columnaFecha: 'listo_en'
        }
    };

    const transicion = transiciones[nuevoEstado];

    try {
        const [resultado] = await db.query(`
            UPDATE orden_detalles d

            INNER JOIN ordenes o
                ON o.id = d.orden_id

            SET
                d.estado_preparacion = ?,
                d.${transicion.columnaFecha} = NOW()

            WHERE d.id = ?
              AND d.estado_preparacion = ?
              AND o.estado_pago = 'pagado'
        `, [
            nuevoEstado,
            detalleId,
            transicion.anterior
        ]);

        if (resultado.affectedRows === 0) {
            return errorJson(
                res,
                409,
                'El platillo cambió de estado o ya no está disponible.'
            );
        }

        return res.json({
            ok: true,
            detalle_id: detalleId,
            estado: nuevoEstado
        });

    } catch (error) {
        console.error(
            'Error al cambiar estado:',
            error
        );

        return errorJson(
            res,
            500,
            'No se pudo actualizar el platillo.'
        );
    }
};

// ==========================================
// 5. CANCELAR PLATILLO PENDIENTE
// SOLO ADMINISTRADOR
// ==========================================

exports.cancelarDetalle = async (req, res) => {
    if (req.usuario?.rol !== 'admin') {
        return errorJson(
            res,
            403,
            'Solo un administrador puede cancelar platillos.'
        );
    }

    const detalleId = Number(req.params.id);

    if (!idValido(detalleId)) {
        return errorJson(
            res, 400, 'ID de platillo inválido.'
        );
    }

    try {
        const [resultado] = await db.query(`
            UPDATE orden_detalles d

            INNER JOIN ordenes o
                ON o.id = d.orden_id

            SET d.estado_preparacion = 'cancelado'

            WHERE d.id = ?
              AND d.estado_preparacion = 'pendiente'
              AND o.estado_pago = 'pagado'
        `, [detalleId]);

        if (resultado.affectedRows === 0) {
            return errorJson(
                res,
                409,
                'No se puede cancelar: el platillo cambió de estado o no existe.'
            );
        }

        return res.json({
            ok: true,
            detalle_id: detalleId,
            estado: 'cancelado'
        });

    } catch (error) {
        console.error(
            'Error al cancelar platillo:',
            error
        );

        return errorJson(
            res, 500, 'No se pudo cancelar el platillo.'
        );
    }
};

// ==========================================
// 6. CANCELAR ORDEN COMPLETA
// SOLO ADMINISTRADOR
// ==========================================

exports.cancelarOrden = async (req, res) => {
    if (req.usuario?.rol !== 'admin') {
        return errorJson(
            res,
            403,
            'Solo un administrador puede cancelar órdenes.'
        );
    }

    const ordenId = Number(req.params.id);

    if (!idValido(ordenId)) {
        return errorJson(
            res, 400, 'ID de orden inválido.'
        );
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [ordenes] = await connection.query(`
            SELECT id

            FROM ordenes

            WHERE id = ?
              AND estado_pago = 'pagado'

            FOR UPDATE
        `, [ordenId]);

        if (!ordenes.length) {
            await connection.rollback();

            return errorJson(
                res, 404, 'Orden pagada no encontrada.'
            );
        }

        const [detalles] = await connection.query(`
            SELECT id, estado_preparacion

            FROM orden_detalles

            WHERE orden_id = ?

            FOR UPDATE
        `, [ordenId]);

        const pendientes = detalles.filter(
            d => d.estado_preparacion === 'pendiente'
        );

        const iniciados = detalles.some(
            d => !['pendiente', 'cancelado'].includes(
                d.estado_preparacion
            )
        );

        if (
            !detalles.length ||
            !pendientes.length ||
            iniciados
        ) {
            await connection.rollback();

            return errorJson(
                res,
                409,
                'No se puede cancelar porque algún platillo ya comenzó a prepararse, está listo o fue entregado.'
            );
        }

        const [resultado] = await connection.query(`
            UPDATE orden_detalles

            SET estado_preparacion = 'cancelado'

            WHERE orden_id = ?
              AND estado_preparacion = 'pendiente'
        `, [ordenId]);

        if (resultado.affectedRows !== pendientes.length) {
            throw new Error(
                'No se cancelaron todos los detalles esperados.'
            );
        }

        await connection.commit();

        // Cancelación operativa.
        // No modifica pagos ni genera devoluciones de dinero.

        return res.json({
            ok: true,
            orden_id: ordenId,
            estado: 'cancelado',
            platillos_cancelados: resultado.affectedRows
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(console.error);
        }

        console.error(
            'Error al cancelar orden:',
            error
        );

        return errorJson(
            res, 500, 'No se pudo cancelar la orden.'
        );

    } finally {
        if (connection) connection.release();
    }
};

// ==========================================
// 7. MOSTRAR PANTALLA DE REPARTIDOR
// ==========================================

exports.getRepartidor = (req, res) => {
    if (req.usuario?.rol !== 'repartidor') {
        return res.redirect('/');
    }

    res.set('Cache-Control', 'no-store');

    return res.render('repartidor', {
        usuario: req.usuario
    });
};

// ==========================================
// 8. CONSULTAR ÓRDENES LISTAS PARA ENTREGA
// ==========================================


exports.getEntregas = async (req, res) => {

    if (!esRepartidor(req, res)) return;

    try {

        res.set('Cache-Control', 'no-store');

        const [filas] = await db.query(`
            WITH ordenes_listas AS (

                SELECT
                    d.orden_id,

                    CASE
                        WHEN SUM(
                            d.estado_preparacion = 'listo'
                            AND d.listo_en IS NULL
                        ) > 0

                        THEN NULL

                        ELSE MAX(
                            CASE
                                WHEN d.estado_preparacion = 'listo'
                                THEN d.listo_en
                            END
                        )
                    END AS lista_en

                FROM orden_detalles d

                INNER JOIN ordenes o
                    ON o.id = d.orden_id

                WHERE o.estado_pago = 'pagado'

                GROUP BY d.orden_id

                HAVING SUM(
                    d.estado_preparacion = 'listo'
                ) > 0

                AND SUM(
                    d.estado_preparacion NOT IN (
                        'listo',
                        'cancelado'
                    )
                ) = 0

                ORDER BY
                    lista_en IS NULL,
                    lista_en ASC,
                    d.orden_id ASC

                LIMIT 100
            )

            SELECT
                o.id AS orden_id,
                o.cliente_nombre,
                o.tipo_servicio,

                m.numero AS numero_mesa,

                DATE_FORMAT(
                    o.fecha, '%d/%m/%Y %H:%i'
                ) AS fecha_orden,

                UNIX_TIMESTAMP(ol.lista_en)
                    AS lista_timestamp,

                DATE_FORMAT(
                    ol.lista_en, '%H:%i'
                ) AS hora_lista,

                d.id AS detalle_id,
                d.producto_nombre,
                d.cantidad AS cantidad_producto,

                p.imagen,

                i.id AS registro_ingrediente_id,
                i.ingrediente_nombre,
                i.accion,
                i.cantidad AS cantidad_ingrediente

            FROM ordenes_listas ol

            INNER JOIN ordenes o
                ON o.id = ol.orden_id

            INNER JOIN orden_detalles d
                ON d.orden_id = o.id
                AND d.estado_preparacion = 'listo'

            LEFT JOIN mesas m
                ON m.id = o.mesa_id

            LEFT JOIN productos p
                ON p.id = d.producto_id

            LEFT JOIN orden_detalle_ingredientes i
                ON i.detalle_id = d.id

            ORDER BY
                ol.lista_en IS NULL,
                ol.lista_en ASC,
                o.id ASC,
                d.id ASC,
                i.id ASC
        `);

        const ordenes = new Map();

        const productos = new Map();

        for (const fila of filas) {

            const ordenId = Number(fila.orden_id);

            const detalleId = Number(fila.detalle_id);

            if (!ordenes.has(ordenId)) {

                ordenes.set(ordenId, {

                    orden_id: ordenId,

                    cliente_nombre: fila.cliente_nombre,

                    tipo_servicio: fila.tipo_servicio,

                    numero_mesa: fila.numero_mesa,

                    fecha_orden: fila.fecha_orden,

                    lista_timestamp: fila.lista_timestamp,

                    hora_lista: fila.hora_lista,

                    productos: []

                });

            }

            if (!productos.has(detalleId)) {

                const producto = {

                    detalle_id: detalleId,

                    producto_nombre: fila.producto_nombre,

                    cantidad: Number(fila.cantidad_producto),

                    imagen: fila.imagen,

                    ingredientes: []

                };

                productos.set(detalleId, producto);

                ordenes.get(ordenId)
                    .productos.push(producto);

            }

            if (fila.registro_ingrediente_id !== null) {

                productos.get(detalleId)
                    .ingredientes.push({

                        nombre: fila.ingrediente_nombre,

                        accion: fila.accion,

                        cantidad: Number(
                            fila.cantidad_ingrediente
                        )

                    });

            }

        }

        return res.json({

            ok: true,

            ahora: Date.now(),

            entregas: [...ordenes.values()]

        });

    } catch (error) {

        console.error(
            'Error al consultar entregas:',
            error
        );

        return errorJson(
            res,
            500,
            'No se pudieron consultar los pedidos listos.'
        );

    }

};


// ==========================================
// 9. ENTREGAR ORDEN COMPLETA
// SOLO REPARTIDOR
// ==========================================

exports.entregarOrden = async (req, res) => {
    if (!esRepartidor(req, res)) return;

    const ordenId = Number(req.params.id);

    if (!idValido(ordenId)) {
        return errorJson(
            res, 400, 'ID de orden inválido.'
        );
    }

    let connection;

    try {
        connection = await db.getConnection();

        await connection.beginTransaction();

        const [ordenes] = await connection.query(`
            SELECT id

            FROM ordenes

            WHERE id = ?
              AND estado_pago = 'pagado'

            FOR UPDATE
        `, [ordenId]);

        if (!ordenes.length) {
            await connection.rollback();

            return errorJson(
                res, 404, 'Orden no encontrada.'
            );
        }

        const [detalles] = await connection.query(`
            SELECT id, estado_preparacion

            FROM orden_detalles

            WHERE orden_id = ?

            FOR UPDATE
        `, [ordenId]);

        const entregables = detalles.filter(
            d => d.estado_preparacion !== 'cancelado'
        );

        if (
            entregables.length === 0 ||
            entregables.some(
                d => d.estado_preparacion !== 'listo'
            )
        ) {
            await connection.rollback();

            return errorJson(
                res,
                409,
                'La orden todavía no está completamente lista o ya fue entregada.'
            );
        }

        const [resultado] = await connection.query(`
            UPDATE orden_detalles

            SET
                estado_preparacion = 'entregado',
                entregado_en = NOW()

            WHERE orden_id = ?
              AND estado_preparacion = 'listo'
        `, [ordenId]);

        if (resultado.affectedRows !== entregables.length) {
            throw new Error(
                'La cantidad de platillos entregados no coincide.'
            );
        }

        await connection.commit();

        return res.json({
            ok: true,
            orden_id: ordenId,
            estado: 'entregado',
            productos_entregados: resultado.affectedRows
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(console.error);
        }

        console.error(
            'Error al entregar orden:',
            error
        );

        return errorJson(
            res, 500, 'No se pudo marcar la orden como entregada.'
        );

    } finally {
        if (connection) connection.release();
    }
};
