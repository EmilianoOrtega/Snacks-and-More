
const conexion = require('../database/db');
const db = conexion.promise();

const RUTA = '/caja/eventos';
const ASIGNACIONES = '/admin/brincolines/asignaciones';

function acceso(req, res, soloAdmin = false) {
    const roles = soloAdmin ? ['admin'] : ['admin', 'cajero'];

    if (!roles.includes(req.usuario?.rol)) {
        res.status(403).send('Acceso denegado.');
        return false;
    }

    return true;
}

function fallo(mensaje, status = 400) {
    const error = new Error(mensaje);
    error.status = status;
    return error;
}

function idValido(id) {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

function responder(req, res, mensaje, status = 200, ruta = RUTA) {
    const ok = status < 400;

    if ((req.get('Accept') || '').includes('application/json')) {
        return res.status(status).json({
            ok,
            ...(ok ? { mensaje } : { error: mensaje })
        });
    }

    const separador = ruta.includes('?') ? '&' : '?';

    return res.redirect(
        ruta + separador + (ok ? 'ok=' : 'error=') +
        encodeURIComponent(mensaje)
    );
}

function manejarError(req, res, error, ruta = RUTA) {
    console.error('Reservaciones:', error);

    return responder(
        req, res,
        error.status ? error.message : 'No se pudo completar la operación.',
        error.status || 500,
        ruta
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
// VALIDACIONES
// ==========================================

function fechaHora(valor) {
    const texto = String(valor || '');

    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(texto)) {
        return null;
    }

    const fecha = new Date(texto + ':00Z');

    if (
        !Number.isFinite(fecha.getTime()) ||
        fecha.toISOString().slice(0, 16) !== texto
    ) {
        return null;
    }

    return texto.replace('T', ' ') + ':00';
}

function mayorDeEdad(nacimiento, inicio) {
    const texto = String(nacimiento || '');

    if (!fechaHora(texto + 'T00:00')) return false;

    const evento = inicio.slice(0, 10);
    let edad = Number(evento.slice(0, 4)) -
        Number(texto.slice(0, 4));

    if (evento.slice(5) < texto.slice(5)) edad--;

    return edad >= 18;
}

function listaIds(valor) {
    const lista = Array.isArray(valor)
        ? valor
        : valor === undefined ? [] : [valor];

    if (lista.some(id => !idValido(id))) {
        throw fallo('Hay unidades inválidas.');
    }

    const ids = lista.map(Number);

    if (new Set(ids).size !== ids.length) {
        throw fallo('No puedes seleccionar la misma unidad dos veces.');
    }

    return ids.sort((a, b) => a - b);
}

function horario(datos) {
    const inicio = fechaHora(datos.inicio);
    const fin = fechaHora(datos.fin);

    if (!inicio || !fin || fin <= inicio) {
        throw fallo('El horario de inicio y finalización no es válido.');
    }

    return { inicio, fin };
}

// ==========================================
// DISPONIBILIDAD COMPARTIDA
// ==========================================

async function inventarioDisponible(
    connection, inicio, fin, ignorarEvento = null
) {
    const [filas] = await connection.query(`
        SELECT b.*,
            NOT EXISTS (
                SELECT 1
                FROM ocupaciones_brincolines o
                LEFT JOIN reservaciones_evento e
                    ON e.id = o.reservacion_evento_id
                WHERE o.brincolin_id = b.id
                  AND o.estado IN ('reservado', 'en_uso')
                  AND (
                      o.estado = 'en_uso'
                      OR e.estado IN ('en_curso', 'finalizada')
                      OR (o.inicio < ? AND o.fin > ?)
                  )
                  AND (
                      ? IS NULL
                      OR o.reservacion_evento_id IS NULL
                      OR o.reservacion_evento_id <> ?
                  )
            ) AS disponible
        FROM brincolines b
        WHERE b.activo = 1
          AND b.estado_fisico = 'operativo'
        ORDER BY b.codigo
    `, [fin, inicio, ignorarEvento, ignorarEvento]);

    return filas.map(b => ({
        ...b,
        disponible: Number(b.disponible) === 1
    }));
}

async function bloquearUnidades(connection, ids) {
    if (!ids.length) return [];

    const marcas = ids.map(() => '?').join(',');

    const [filas] = await connection.query(`
        SELECT *
        FROM brincolines
        WHERE id IN (${marcas})
        ORDER BY id
        FOR UPDATE
    `, ids);

    return filas;
}

async function validarUnidades(
    connection, ids, inicio, fin, ignorarEvento = null
) {
    // Comprobar nuevamente con lecturas bloqueantes.
    for (const id of ids) {
        const [unidades] = await connection.query(`
            SELECT id, codigo
            FROM brincolines
            WHERE id = ?
              AND activo = 1
              AND estado_fisico = 'operativo'
            FOR UPDATE
        `, [id]);

        if (!unidades.length) {
            throw fallo(
                'Una unidad está desactivada o no está operativa.',
                409
            );
        }

        const [ocupaciones] = await connection.query(`
            SELECT o.id
            FROM ocupaciones_brincolines o
            LEFT JOIN reservaciones_evento e
                ON e.id = o.reservacion_evento_id
            WHERE o.brincolin_id = ?
              AND o.estado IN ('reservado', 'en_uso')
              AND (
                  o.estado = 'en_uso'
                  OR e.estado IN ('en_curso', 'finalizada')
                  OR (o.inicio < ? AND o.fin > ?)
              )
              AND (
                  ? IS NULL
                  OR o.reservacion_evento_id IS NULL
                  OR o.reservacion_evento_id <> ?
              )
            LIMIT 1
            FOR UPDATE
        `, [id, fin, inicio, ignorarEvento, ignorarEvento]);

        if (ocupaciones.length) {
            throw fallo(
                `${unidades[0].codigo} ya no está disponible.`,
                409
            );
        }
    }
}

async function insertarAsignaciones(
    connection, eventoId, ids, inicio, fin
) {
    for (const id of ids) {
        await connection.query(`
            INSERT INTO ocupaciones_brincolines (
                brincolin_id, reservacion_evento_id,
                inicio, fin, estado
            )
            VALUES (?, ?, ?, ?, 'reservado')
        `, [id, eventoId, inicio, fin]);
    }
}

// ==========================================
// 1. MOSTRAR RESERVACIONES
// ==========================================

exports.getEventos = async (req, res) => {
    if (!acceso(req, res)) return;

    try {
        const [paquetes] = await db.query(`
            SELECT *
            FROM paquetes_evento
            WHERE activo = 1
            ORDER BY precio, id
        `);

        const [reservaciones] = await db.query(`
            SELECT r.*,
                   s.nombre AS salon_nombre,
                   s.imagen AS salon_imagen,
                   p.nombre AS paquete_nombre,
                   p.descripcion AS paquete_descripcion,
                   DATE_FORMAT(r.inicio, '%d/%m/%Y %H:%i')
                       AS inicio_texto,
                   DATE_FORMAT(r.fin, '%d/%m/%Y %H:%i')
                       AS fin_texto,
                   DATE_FORMAT(r.inicio, '%Y-%m-%d')
                       AS fecha_evento
            FROM reservaciones_evento r
            INNER JOIN salones_evento s ON s.id = r.salon_id
            INNER JOIN paquetes_evento p ON p.id = r.paquete_id
            ORDER BY r.inicio DESC, r.id DESC
            LIMIT 100
        `);

        const [unidades] = await db.query(`
            SELECT o.reservacion_evento_id,
                   o.estado AS estado_ocupacion,
                   b.id, b.codigo, b.nombre, b.imagen
            FROM ocupaciones_brincolines o
            INNER JOIN brincolines b ON b.id = o.brincolin_id
            WHERE o.reservacion_evento_id IS NOT NULL
            ORDER BY b.codigo
        `);

        const mapa = {};

        for (const unidad of unidades) {
            (mapa[unidad.reservacion_evento_id] ||= []).push(unidad);
        }

        for (const reserva of reservaciones) {
            reserva.brincolines = mapa[reserva.id] || [];
        }

        res.set('Cache-Control', 'no-store');

        return res.render('caja_eventos', {
            usuario: req.usuario,
            paquetes,
            reservaciones,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error(error);
        return res.status(500).send(
            'No se pudieron consultar las reservaciones.'
        );
    }
};

// ==========================================
// 2. CONSULTAR DISPONIBILIDAD
// ==========================================

exports.getDisponibilidad = async (req, res) => {
    if (!acceso(req, res)) return;

    try {
        const { inicio, fin } = horario(req.query);
        const personas = Number(req.query.cantidad_personas);

        if (!Number.isSafeInteger(personas) || personas < 1) {
            throw fallo('Ingresa una cantidad de asistentes válida.');
        }

        const [salones] = await db.query(`
            SELECT s.*
            FROM salones_evento s
            WHERE s.activo = 1
              AND s.capacidad_maxima >= ?
              AND NOT EXISTS (
                  SELECT 1
                  FROM reservaciones_evento r
                  WHERE r.salon_id = s.id
                    AND r.estado <> 'cancelada'
                    AND (
                        r.estado = 'en_curso'
                        OR (r.inicio < ? AND r.fin > ?)
                    )
              )
            ORDER BY s.precio_renta, s.nombre
        `, [personas, fin, inicio]);

        const inventario = await inventarioDisponible(
            db, inicio, fin
        );

        res.set('Cache-Control', 'no-store');

        return res.json({
            ok: true,
            salones,
            brincolines: inventario.filter(b => b.disponible)
        });

    } catch (error) {
        return res.status(error.status || 500).json({
            ok: false,
            error: error.status
                ? error.message
                : 'No se pudo consultar la disponibilidad.'
        });
    }
};

// ==========================================
// 3. REGISTRAR RESERVACIÓN
// ==========================================

exports.crearReservacion = async (req, res) => {
    if (!acceso(req, res)) return;

    try {
        const body = req.body || {};
        const salonId = Number(body.salon_id);
        const paqueteId = Number(body.paquete_id);
        const personas = Number(body.cantidad_personas);
        const ids = listaIds(body.brincolines_ids);

        const { inicio, fin } = horario(body);

        const cliente = String(body.cliente_nombre || '').trim();
        const telefono = String(body.cliente_telefono || '').trim();

        const responsable = String(
            body.responsable_nombre || ''
        ).trim();

        const telefonoResponsable = String(
            body.responsable_telefono || ''
        ).trim();

        const nacimiento = String(
            body.responsable_fecha_nacimiento || ''
        );

        const observaciones = String(
            body.observaciones || ''
        ).trim();

        const telefonoValido = t => /^[0-9+()\s-]{7,25}$/.test(t);

        if (!idValido(salonId) || !idValido(paqueteId)) {
            throw fallo('Selecciona un salón y un paquete.');
        }

        if (
            !cliente || cliente.length > 120 ||
            !responsable || responsable.length > 120 ||
            !telefonoValido(telefono) ||
            !telefonoValido(telefonoResponsable)
        ) {
            throw fallo('Revisa los nombres y teléfonos.');
        }

        if (!Number.isSafeInteger(personas) || personas < 1) {
            throw fallo('Cantidad de personas inválida.');
        }

        if (!mayorDeEdad(nacimiento, inicio)) {
            throw fallo('El responsable debe tener al menos 18 años.');
        }

        if (body.reglamento_aceptado !== '1') {
            throw fallo('Confirma la aceptación del reglamento.');
        }

        if (observaciones.length > 2000) {
            throw fallo('Las observaciones son demasiado largas.');
        }

        if (ids.length < 1 || ids.length > 2) {
            throw fallo('Selecciona uno o dos brincolines.');
        }

        const eventoId = await transaccion(async connection => {
            const [salones] = await connection.query(`
                SELECT *
                FROM salones_evento
                WHERE id = ? AND activo = 1
                FOR UPDATE
            `, [salonId]);

            if (!salones.length) {
                throw fallo('El salón ya no está disponible.', 409);
            }

            const salon = salones[0];

            if (personas > Number(salon.capacidad_maxima)) {
                throw fallo('La cantidad de personas supera la capacidad.');
            }

            if (ids.length > Number(salon.brincolines_incluidos)) {
                throw fallo('Superaste la capacidad de brincolines.');
            }

            const [conflictos] = await connection.query(`
                SELECT id
                FROM reservaciones_evento
                WHERE salon_id = ?
                  AND estado <> 'cancelada'
                  AND (
                      estado = 'en_curso'
                      OR (inicio < ? AND fin > ?)
                  )
                LIMIT 1
                FOR UPDATE
            `, [salonId, fin, inicio]);

            if (conflictos.length) {
                throw fallo(
                    'El salón ya está reservado para ese horario.',
                    409
                );
            }

            const [paquetes] = await connection.query(`
                SELECT *
                FROM paquetes_evento
                WHERE id = ? AND activo = 1
                FOR UPDATE
            `, [paqueteId]);

            if (!paquetes.length) {
                throw fallo('El paquete no está disponible.');
            }

            const paquete = paquetes[0];

            const conAlimentos =
                Number(paquete.con_alimentos) === 1;

            // El precio SIEMPRE procede de MySQL.
            // Sin alimentos equivale automáticamente a cero.
            const precioAlimentos = conAlimentos
                ? paquete.precio
                : '0.00';

            let horaAlimentos = null;

            if (
                Number(precioAlimentos) +
                Number(salon.precio_renta) > 99999999.99
            ) {
                throw fallo('El importe del evento excede el límite permitido.');
            }

            if (conAlimentos) {
                horaAlimentos = fechaHora(body.hora_entrega_alimentos);

                if (
                    !horaAlimentos ||
                    horaAlimentos < inicio ||
                    horaAlimentos > fin
                ) {
                    throw fallo(
                        'Programa la entrega de alimentos dentro del evento.'
                    );
                }
            }

            await bloquearUnidades(connection, ids);

            await validarUnidades(
                connection, ids, inicio, fin
            );

            const [resultado] = await connection.query(`
                INSERT INTO reservaciones_evento (
                    salon_id, paquete_id,
                    cliente_nombre, cliente_telefono,
                    responsable_nombre, responsable_telefono,
                    responsable_fecha_nacimiento,
                    cantidad_personas, cantidad_brincolines,
                    inicio, fin, hora_entrega_alimentos,
                    precio_renta, precio_alimentos,
                    estado, reglamento_aceptado,
                    observaciones, registrado_por
                )
                VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    'pendiente', 1, ?, ?
                )
            `, [
                salonId, paqueteId,
                cliente, telefono,
                responsable, telefonoResponsable,
                nacimiento, personas, ids.length,
                inicio, fin, horaAlimentos,
                salon.precio_renta, precioAlimentos,
                observaciones || null, req.usuario.id
            ]);

            const id = resultado.insertId;

            await connection.query(`
                INSERT INTO depositos_evento (
                    reservacion_id, monto_requerido, estado
                )
                VALUES (?, 0.00, 'pendiente')
            `, [id]);

            await insertarAsignaciones(
                connection, id, ids, inicio, fin
            );

            return id;
        });

        return responder(
            req, res,
            `Reservación #${eventoId} registrada. Pendiente de pagos y confirmación.`,
            201
        );

    } catch (error) {
        return manejarError(req, res, error);
    }
};

// ==========================================
// 4. CONSULTAR ASIGNACIONES
// ==========================================

const consultaEventos = `
    SELECT r.id, r.cliente_nombre, r.estado,
           r.cantidad_brincolines AS requeridos,
           s.nombre AS salon_nombre,
           DATE_FORMAT(r.inicio, '%d/%m/%Y %H:%i') AS inicio_texto,
           DATE_FORMAT(r.inicio, '%Y-%m-%d %H:%i:%s') AS inicio,
           DATE_FORMAT(r.fin, '%Y-%m-%d %H:%i:%s') AS fin,
           (
               SELECT COUNT(*)
               FROM ocupaciones_brincolines o
               WHERE o.reservacion_evento_id = r.id
                 AND o.estado IN ('reservado', 'en_uso')
           ) AS asignados
    FROM reservaciones_evento r
    INNER JOIN salones_evento s ON s.id = r.salon_id
`;

exports.getAsignaciones = async (req, res) => {
    if (!acceso(req, res, true)) return;

    try {
        const [eventos] = await db.query(
            consultaEventos +
            ' ORDER BY r.inicio DESC, r.id DESC LIMIT 100'
        );

        const id = Number(req.query.evento);

        let evento = null;
        let asignados = [];
        let candidatos = [];

        if (idValido(id)) {
            const [filas] = await db.query(
                consultaEventos + ' WHERE r.id = ?', [id]
            );

            evento = filas[0] || null;

            if (evento) {
                [asignados] = await db.query(`
                    SELECT b.*, o.estado
                    FROM ocupaciones_brincolines o
                    INNER JOIN brincolines b ON b.id = o.brincolin_id
                    WHERE o.reservacion_evento_id = ?
                      AND o.estado IN ('reservado', 'en_uso')
                    ORDER BY b.codigo
                `, [id]);

                candidatos = await inventarioDisponible(
                    db, evento.inicio, evento.fin, id
                );
            }
        }

        return res.render('admin_asignaciones_brincolines', {
            usuario: req.usuario,
            eventos, evento, asignados, candidatos,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error(error);
        return res.status(500).send(
            'No se pudieron consultar las asignaciones.'
        );
    }
};

// ==========================================
// 5. MODIFICAR UNIDADES ASIGNADAS
// ==========================================

exports.asignarSalon = async (req, res) => {
    if (!acceso(req, res, true)) return;

    const id = Number(req.params.id);
    const ruta = `${ASIGNACIONES}?evento=${id}`;

    try {
        if (!idValido(id)) throw fallo('Evento inválido.');

        const ids = listaIds(req.body?.brincolines_ids);

        await transaccion(async connection => {
            const [filas] = await connection.query(`
                SELECT id, estado, cantidad_brincolines,
                    DATE_FORMAT(inicio, '%Y-%m-%d %H:%i:%s') AS inicio,
                    DATE_FORMAT(fin, '%Y-%m-%d %H:%i:%s') AS fin
                FROM reservaciones_evento
                WHERE id = ?
                FOR UPDATE
            `, [id]);

            const evento = filas[0];

            if (
                !evento ||
                !['pendiente', 'confirmada'].includes(evento.estado)
            ) {
                throw fallo(
                    'Solo se pueden modificar las unidades antes de abrir el evento.'
                );
            }

            if (ids.length !== Number(evento.cantidad_brincolines)) {
                throw fallo(
                    `El cliente contrató ${evento.cantidad_brincolines} brincolín(es).`
                );
            }

            const [anteriores] = await connection.query(`
                SELECT brincolin_id, estado
                FROM ocupaciones_brincolines
                WHERE reservacion_evento_id = ?
                  AND estado IN ('reservado', 'en_uso')
            `, [id]);

            if (anteriores.some(o => o.estado === 'en_uso')) {
                throw fallo('No puedes sustituir una unidad en uso.');
            }

            const bloquear = [...new Set([
                ...ids,
                ...anteriores.map(o => Number(o.brincolin_id))
            ])].sort((a, b) => a - b);

            await bloquearUnidades(connection, bloquear);

            await validarUnidades(
                connection, ids, evento.inicio, evento.fin, id
            );

            await connection.query(`
                DELETE FROM ocupaciones_brincolines
                WHERE reservacion_evento_id = ?
                  AND estado = 'reservado'
            `, [id]);

            await insertarAsignaciones(
                connection, id, ids, evento.inicio, evento.fin
            );
        });

        return responder(
            req, res, 'Asignación actualizada correctamente.', 200, ruta
        );

    } catch (error) {
        return manejarError(req, res, error, ruta);
    }
};

// ==========================================
// 6. COMPROBAR ASIGNACIÓN ANTES DE ABRIR
// ==========================================

exports.validarAsignacionSalon = async (req, res, next) => {
    if (!acceso(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Evento inválido.');
    }

    try {
        const [filas] = await db.query(`
            SELECT r.estado, r.cantidad_brincolines,
                (
                    SELECT COUNT(*)
                    FROM ocupaciones_brincolines o
                    INNER JOIN brincolines b ON b.id = o.brincolin_id
                    WHERE o.reservacion_evento_id = r.id
                      AND o.estado = 'reservado'
                      AND b.activo = 1
                      AND b.estado_fisico = 'operativo'
                ) AS asignados
            FROM reservaciones_evento r
            WHERE r.id = ?
        `, [id]);

        const evento = filas[0];

        if (!evento || evento.estado !== 'confirmada') {
            return next();
        }

        if (
            Number(evento.asignados) !==
            Number(evento.cantidad_brincolines)
        ) {
            return responder(
                req, res,
                'Comprueba las unidades contratadas antes de abrir el salón.',
                409, `/eventos/${id}/control`
            );
        }

        return next();

    } catch (error) {
        console.error(error);
        return res.status(500).send(
            'No se pudieron comprobar las unidades asignadas.'
        );
    }
};
