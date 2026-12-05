
const conexion = require('../database/db');
const db = conexion.promise();

const METODOS = ['efectivo', 'tarjeta', 'transferencia'];

const GARANTIA_RESUELTA = [
    'devuelto', 'retenido', 'parcial'
];

const INCIDENCIAS = [
    'basura_fuera_area',
    'comida_tirada',
    'danos_mobiliario',
    'danos_brincolin'
];

// ==========================================
// FUNCIONES AUXILIARES
// ==========================================

function permitido(req, res, soloAdmin = false) {
    const roles = soloAdmin ? ['admin'] : ['admin', 'cajero'];

    if (!roles.includes(req.usuario?.rol)) {
        res.status(403).send('Acceso denegado.');
        return false;
    }

    return true;
}

function idValido(id) {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

function marcado(valor) {
    return ['1', 1, true, 'on'].includes(valor);
}

function aCentavos(valor) {
    const texto = String(valor ?? '').trim();
    const partes = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(texto);

    if (!partes) return null;

    return Number(partes[1]) * 100 +
        Number((partes[2] || '').padEnd(2, '0'));
}

function aPesos(centavos) {
    return (centavos / 100).toFixed(2);
}

function normalizarNombre(nombre) {
    return String(nombre || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

function fallo(mensaje, status = 400) {
    const error = new Error(mensaje);
    error.status = status;
    return error;
}

function regresar(res, id, mensaje, correcto = false) {
    return res.redirect(
        `/eventos/${id}/control?${correcto ? 'ok' : 'error'}=` +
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
        await connection.rollback().catch(console.error);
        throw error;

    } finally {
        connection.release();
    }
}

async function obtenerReserva(connection, id) {
    const [filas] = await connection.query(`
        SELECT *
        FROM reservaciones_evento
        WHERE id = ?
        FOR UPDATE
    `, [id]);

    if (!filas.length) {
        throw fallo('Reservación no encontrada.', 404);
    }

    return filas[0];
}

async function obtenerDeposito(connection, id) {
    const [filas] = await connection.query(`
        SELECT *
        FROM depositos_evento
        WHERE reservacion_id = ?
        FOR UPDATE
    `, [id]);

    if (!filas.length) {
        throw fallo('No existe el depósito de garantía.');
    }

    return filas[0];
}

async function obtenerTotales(connection, id, bloquear = false) {
    const [pagos] = await connection.query(`
        SELECT concepto, movimiento, monto
        FROM pagos_evento
        WHERE reservacion_id = ?
        ${bloquear ? 'FOR UPDATE' : ''}
    `, [id]);

    const totales = {
        renta: 0,
        alimentos: 0,
        garantia: 0,
        multa: 0
    };

    for (const pago of pagos) {
        if (!Object.hasOwn(totales, pago.concepto)) continue;

        const monto = aCentavos(pago.monto);

        if (monto === null) {
            throw new Error('Importe de pago inválido.');
        }

        totales[pago.concepto] +=
            pago.movimiento === 'devolucion'
                ? -monto : monto;
    }

    return totales;
}

// ==========================================
// EJECUTAR OPERACIONES DEL EVENTO
// ==========================================

async function ejecutar(req, res, soloAdmin, operacion) {
    if (!permitido(req, res, soloAdmin)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Reservación inválida.');
    }

    try {
        const mensaje = await transaccion(
            connection => operacion(
                connection, id, req.body || {}, req.usuario
            )
        );

        return regresar(res, id, mensaje, true);

    } catch (error) {
        console.error('Control de eventos:', error);

        return regresar(
            res, id,
            error.status
                ? error.message
                : 'No se pudo completar la operación. Revisa la caja y vuelve a intentarlo.'
        );
    }
}

// ==========================================
// 1. MOSTRAR CONTROL DEL EVENTO
// ==========================================

exports.getControlEvento = async (req, res) => {
    if (!permitido(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Reservación inválida.');
    }

    try {
        const [reservaciones] = await db.query(`
            SELECT r.*,
                s.nombre AS salon_nombre,
                s.imagen AS salon_imagen,
                s.capacidad_maxima,
                p.nombre AS paquete_nombre,
                p.descripcion AS paquete_descripcion,
                p.con_alimentos,
                DATE_FORMAT(
                    r.inicio, '%d/%m/%Y %H:%i'
                ) AS inicio_texto,
                DATE_FORMAT(
                    r.fin, '%d/%m/%Y %H:%i'
                ) AS fin_texto,
                DATE_FORMAT(
                    r.hora_entrega_alimentos, '%d/%m/%Y %H:%i'
                ) AS alimentos_texto,
                DATE_FORMAT(
                    r.responsable_verificado_en, '%d/%m/%Y %H:%i'
                ) AS verificado_texto
            FROM reservaciones_evento r
            INNER JOIN salones_evento s ON s.id = r.salon_id
            INNER JOIN paquetes_evento p ON p.id = r.paquete_id
            WHERE r.id = ?
        `, [id]);

        if (!reservaciones.length) {
            return res.status(404).send('Reservación no encontrada.');
        }

        const reserva = reservaciones[0];

        const [brincolines] = await db.query(`
            SELECT b.id, b.codigo, b.nombre, b.imagen,
                b.estado_fisico, o.estado AS estado_ocupacion
            FROM ocupaciones_brincolines o
            INNER JOIN brincolines b ON b.id = o.brincolin_id
            WHERE o.reservacion_evento_id = ?
            ORDER BY b.codigo
        `, [id]);

        const [depositos] = await db.query(`
            SELECT *
            FROM depositos_evento
            WHERE reservacion_id = ?
        `, [id]);

        const deposito = depositos[0] || null;

        const [inspecciones] = await db.query(`
            SELECT i.*,
                DATE_FORMAT(
                    i.revisado_en, '%d/%m/%Y %H:%i'
                ) AS revisado_texto
            FROM inspecciones_evento i
            WHERE reservacion_id = ?
        `, [id]);

        const inspeccion = inspecciones[0] || null;

        const [pagosGarantia] = await db.query(`
            SELECT id, monto, metodo_pago, nombre_pagador
            FROM pagos_evento
            WHERE reservacion_id = ?
              AND concepto = 'garantia'
              AND movimiento = 'cobro'
            ORDER BY id ASC
        `, [id]);

        const [historial] = await db.query(`
            SELECT id, movimiento, concepto, monto,
                metodo_pago, nombre_pagador, pago_origen_id,
                DATE_FORMAT(
                    fecha_movimiento, '%d/%m/%Y %H:%i'
                ) AS fecha_texto
            FROM pagos_evento
            WHERE reservacion_id = ?
              AND concepto IN ('garantia', 'multa')
            ORDER BY id DESC
        `, [id]);

        const totales = await obtenerTotales(db, id);

        const montoGarantia = aCentavos(
            deposito?.monto_requerido || '0.00'
        );

        const cargoAdicional = aCentavos(
            deposito?.cargo_adicional || '0.00'
        );

        const pendienteMulta = Math.max(
            0, cargoAdicional - totales.multa
        );

        const garantiaResuelta = GARANTIA_RESUELTA.includes(
            deposito?.estado
        );

        const puedeFinalizar =
            req.usuario.rol === 'admin' &&
            reserva.estado === 'en_curso' &&
            Boolean(inspeccion) &&
            garantiaResuelta &&
            totales.multa === cargoAdicional;

        res.set('Cache-Control', 'no-store');

        return res.render('evento_control', {
            usuario: req.usuario,
            reserva,
            brincolines,
            deposito,
            inspeccion,
            pagosGarantia,
            historial,
            totales,
            montoGarantia,
            cargoAdicional,
            pendienteMulta,
            garantiaResuelta,
            puedeFinalizar,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error(error);

        return res.status(500).send(
            'No se pudo consultar el evento.'
        );
    }
};

// ==========================================
// 2. ABRIR EVENTO SIN ESPERAR HORARIO
// ==========================================

exports.iniciarEvento = (req, res) => ejecutar(
    req, res, false,
    async (connection, id, body, usuario) => {

        if (
            !marcado(body.adulto_presente) ||
            !marcado(body.identidad_verificada) ||
            !String(body.responsable_confirmado || '').trim()
        ) {
            throw fallo(
                'Debes verificar la identidad y presencia del responsable.'
            );
        }

        // Bloquear primero el salón.
        const [salones] = await connection.query(`
            SELECT s.id
            FROM salones_evento s
            INNER JOIN reservaciones_evento r
                ON r.salon_id = s.id
            WHERE r.id = ?
            FOR UPDATE
        `, [id]);

        if (!salones.length) {
            throw fallo('Reservación no encontrada.', 404);
        }

        const reserva = await obtenerReserva(connection, id);

        if (reserva.estado !== 'confirmada') {
            throw fallo('Solo se pueden abrir eventos confirmados.');
        }

        if (Number(reserva.reglamento_aceptado) !== 1) {
            throw fallo('El reglamento no ha sido aceptado.');
        }

        if (
            normalizarNombre(body.responsable_confirmado) !==
            normalizarNombre(reserva.responsable_nombre)
        ) {
            throw fallo(
                'El nombre no coincide con el responsable registrado.'
            );
        }

        // Comprobar los pagos antes de abrir el salón.
        const deposito = await obtenerDeposito(connection, id);
        const totales = await obtenerTotales(connection, id, true);

        const garantia = aCentavos(deposito.monto_requerido);

        if (
            garantia === null ||
            garantia <= 0 ||
            deposito.estado !== 'recibido' ||
            totales.garantia !== garantia ||
            totales.renta !== aCentavos(reserva.precio_renta) ||
            totales.alimentos !== aCentavos(reserva.precio_alimentos)
        ) {
            throw fallo('La reservación todavía tiene pagos pendientes.');
        }

        // No abrir si otro evento está utilizando el salón
        // o tiene una reservación vigente en este momento.
        const [conflictosSalon] = await connection.query(`
            SELECT id
            FROM reservaciones_evento
            WHERE salon_id = ?
              AND id <> ?
              AND (
                  estado = 'en_curso'
                  OR (
                      estado IN ('pendiente', 'confirmada')
                      AND inicio <= NOW()
                      AND fin > NOW()
                  )
              )
            LIMIT 1
            FOR UPDATE
        `, [reserva.salon_id, id]);

        if (conflictosSalon.length) {
            throw fallo(
                'El salón está comprometido con otro evento en este momento.',
                409
            );
        }

        const [asignaciones] = await connection.query(`
            SELECT id, brincolin_id
            FROM ocupaciones_brincolines
            WHERE reservacion_evento_id = ?
              AND estado = 'reservado'
            ORDER BY brincolin_id
            FOR UPDATE
        `, [id]);

        const requeridos = Number(reserva.cantidad_brincolines);

        if (
            ![1, 2].includes(requeridos) ||
            asignaciones.length !== requeridos
        ) {
            throw fallo(
                'Comprueba que estén asignados todos los brincolines contratados.'
            );
        }

        // Verificar disponibilidad física de las unidades.
        for (const asignacion of asignaciones) {
            const [unidades] = await connection.query(`
                SELECT id, codigo, activo, estado_fisico
                FROM brincolines
                WHERE id = ?
                FOR UPDATE
            `, [asignacion.brincolin_id]);

            const unidad = unidades[0];

            if (
                !unidad ||
                Number(unidad.activo) !== 1 ||
                unidad.estado_fisico !== 'operativo'
            ) {
                throw fallo(
                    'Una unidad asignada ya no está operativa.'
                );
            }

            const [ocupaciones] = await connection.query(`
                SELECT o.id
                FROM ocupaciones_brincolines o
                LEFT JOIN reservaciones_evento e
                    ON e.id = o.reservacion_evento_id
                WHERE o.brincolin_id = ?
                  AND (
                      o.reservacion_evento_id IS NULL
                      OR o.reservacion_evento_id <> ?
                  )
                  AND (
                      o.estado = 'en_uso'
                      OR (
                          o.estado = 'reservado'
                          AND (
                              e.estado IN ('en_curso', 'finalizada')
                              OR (
                                  o.inicio <= NOW()
                                  AND o.fin > NOW()
                              )
                          )
                      )
                  )
                LIMIT 1
                FOR UPDATE
            `, [unidad.id, id]);

            if (ocupaciones.length) {
                throw fallo(
                    `${unidad.codigo} está comprometido con otro servicio.`,
                    409
                );
            }
        }

        // Marcar las unidades como entregadas y en uso.
        await connection.query(`
            UPDATE ocupaciones_brincolines
            SET estado = 'en_uso',
                entregado_en = NOW()
            WHERE reservacion_evento_id = ?
              AND estado = 'reservado'
        `, [id]);

        // Abrir sin comprobar la hora programada.
        await connection.query(`
            UPDATE reservaciones_evento
            SET estado = 'en_curso',
                responsable_presente = 1,
                responsable_verificado_en = NOW(),
                responsable_verificado_por = ?
            WHERE id = ?
              AND estado = 'confirmada'
        `, [usuario.id, id]);

        return 'Salón entregado. Evento en curso y brincolines en uso.';
    }
);

// ==========================================
// 3. REGISTRAR INSPECCIÓN
// ==========================================

exports.guardarInspeccion = (req, res) => ejecutar(
    req, res, true,
    async (connection, id, body, usuario) => {

        const reserva = await obtenerReserva(connection, id);

        if (reserva.estado !== 'en_curso') {
            throw fallo('La inspección requiere un evento en curso.');
        }

        const deposito = await obtenerDeposito(connection, id);

        if (deposito.estado !== 'recibido') {
            throw fallo(
                'La garantía ya fue resuelta o todavía no está recibida.'
            );
        }

        const revision = INCIDENCIAS.map(
            campo => marcado(body[campo]) ? 1 : 0
        );

        const observaciones = String(
            body.observaciones || ''
        ).trim();

        if (observaciones.length > 2000) {
            throw fallo('Las observaciones son demasiado largas.');
        }

        if (revision.some(Boolean) && !observaciones) {
            throw fallo('Describe las incidencias encontradas.');
        }

        await connection.query(`
            INSERT INTO inspecciones_evento (
                reservacion_id,
                basura_fuera_area,
                comida_tirada,
                danos_mobiliario,
                danos_brincolin,
                observaciones,
                revisado_por,
                revisado_en
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
            ON DUPLICATE KEY UPDATE
                basura_fuera_area = VALUES(basura_fuera_area),
                comida_tirada = VALUES(comida_tirada),
                danos_mobiliario = VALUES(danos_mobiliario),
                danos_brincolin = VALUES(danos_brincolin),
                observaciones = VALUES(observaciones),
                revisado_por = VALUES(revisado_por),
                revisado_en = NOW()
        `, [
            id, ...revision,
            observaciones || null,
            usuario.id
        ]);

        return 'Inspección guardada. Ya puedes resolver la garantía.';
    }
);

// ==========================================
// 4. RESOLVER GARANTÍA
// ==========================================

exports.resolverGarantia = (req, res) => ejecutar(
    req, res, true,
    async (connection, id, body, usuario) => {

        const retenido = aCentavos(body.monto_retenido);
        const cargo = aCentavos(body.cargo_adicional);
        const motivo = String(body.motivo_retencion || '').trim();

        if (
            retenido === null ||
            cargo === null ||
            motivo.length > 500
        ) {
            throw fallo('Verifica los importes y el motivo.');
        }

        const reserva = await obtenerReserva(connection, id);

        if (reserva.estado !== 'en_curso') {
            throw fallo('El evento debe estar en curso.');
        }

        const deposito = await obtenerDeposito(connection, id);

        if (deposito.estado !== 'recibido') {
            throw fallo('La garantía no está disponible para resolver.');
        }

        const requerido = aCentavos(deposito.monto_requerido);

        if (
            requerido === null ||
            requerido <= 0 ||
            retenido > requerido
        ) {
            throw fallo(
                'La retención no puede superar la garantía recibida.'
            );
        }

        const [inspecciones] = await connection.query(`
            SELECT *
            FROM inspecciones_evento
            WHERE reservacion_id = ?
            FOR UPDATE
        `, [id]);

        if (!inspecciones.length) {
            throw fallo('Primero registra la inspección.');
        }

        const hayIncidencias = INCIDENCIAS.some(
            campo => Number(inspecciones[0][campo]) === 1
        );

        if ((retenido > 0 || cargo > 0) && !hayIncidencias) {
            throw fallo(
                'No se pueden aplicar cargos sin incidencias registradas.'
            );
        }

        if ((retenido > 0 || cargo > 0) && !motivo) {
            throw fallo('Explica el motivo de la retención o cargo.');
        }

        const [pagosOriginales] = await connection.query(`
            SELECT id, monto, metodo_pago, nombre_pagador
            FROM pagos_evento
            WHERE reservacion_id = ?
              AND concepto = 'garantia'
              AND movimiento = 'cobro'
            ORDER BY id ASC
            FOR UPDATE
        `, [id]);

        const cobrado = pagosOriginales.reduce(
            (suma, pago) => suma + aCentavos(pago.monto), 0
        );

        if (cobrado !== requerido) {
            throw fallo(
                'Los cobros originales no coinciden con el depósito.'
            );
        }

        const [devoluciones] = await connection.query(`
            SELECT id
            FROM pagos_evento
            WHERE reservacion_id = ?
              AND concepto = 'garantia'
              AND movimiento = 'devolucion'
            FOR UPDATE
        `, [id]);

        if (devoluciones.length) {
            throw fallo('Ya existen devoluciones de esta garantía.');
        }

        let porDevolver = requerido - retenido;

        if (
            porDevolver > 0 &&
            !marcado(body.devoluciones_realizadas)
        ) {
            throw fallo(
                'Confirma que realizaste las devoluciones correspondientes.'
            );
        }

        // Mantener el método y pagador de cada cobro original.
        for (const pago of pagosOriginales) {
            if (porDevolver <= 0) break;

            const devolver = Math.min(
                porDevolver, aCentavos(pago.monto)
            );

            if (devolver <= 0) continue;

            await connection.query(`
                INSERT INTO pagos_evento (
                    reservacion_id,
                    movimiento,
                    concepto,
                    metodo_pago,
                    monto,
                    nombre_pagador,
                    pago_origen_id,
                    registrado_por
                )
                VALUES (
                    ?, 'devolucion', 'garantia', ?, ?, ?, ?, ?
                )
            `, [
                id,
                pago.metodo_pago,
                aPesos(devolver),
                pago.nombre_pagador,
                pago.id,
                usuario.id
            ]);

            porDevolver -= devolver;
        }

        if (porDevolver !== 0) {
            throw new Error('No se pudo distribuir la devolución.');
        }

        const estado = retenido === 0
            ? 'devuelto'
            : retenido === requerido
                ? 'retenido'
                : 'parcial';

        await connection.query(`
            UPDATE depositos_evento
            SET estado = ?,
                monto_retenido = ?,
                cargo_adicional = ?,
                motivo_retencion = ?,
                fecha_revision = NOW()
            WHERE reservacion_id = ?
        `, [
            estado,
            aPesos(retenido),
            aPesos(cargo),
            motivo || null,
            id
        ]);

        return cargo > 0
            ? 'Garantía resuelta. Falta cobrar el cargo adicional.'
            : 'Garantía resuelta correctamente.';
    }
);

// ==========================================
// 5. REGISTRAR CARGO ADICIONAL
// ==========================================

exports.registrarMulta = (req, res) => ejecutar(
    req, res, false,
    async (connection, id, body, usuario) => {

        const monto = aCentavos(body.monto);
        const metodo = String(body.metodo_pago || '');
        const pagador = String(body.nombre_pagador || '').trim();

        if (
            monto === null ||
            monto <= 0 ||
            !METODOS.includes(metodo) ||
            !pagador ||
            pagador.length > 120
        ) {
            throw fallo('Revisa el importe, método y pagador.');
        }

        const reserva = await obtenerReserva(connection, id);

        if (reserva.estado !== 'en_curso') {
            throw fallo('El evento debe estar en curso.');
        }

        const deposito = await obtenerDeposito(connection, id);

        if (!GARANTIA_RESUELTA.includes(deposito.estado)) {
            throw fallo('Primero resuelve la garantía.');
        }

        const totales = await obtenerTotales(connection, id, true);

        const pendiente =
            aCentavos(deposito.cargo_adicional) - totales.multa;

        if (pendiente <= 0 || monto > pendiente) {
            throw fallo(
                `El saldo pendiente es $${aPesos(Math.max(0, pendiente))}.`
            );
        }

        await connection.query(`
            INSERT INTO pagos_evento (
                reservacion_id,
                movimiento,
                concepto,
                metodo_pago,
                monto,
                nombre_pagador,
                registrado_por
            )
            VALUES (?, 'cobro', 'multa', ?, ?, ?, ?)
        `, [
            id, metodo, aPesos(monto), pagador, usuario.id
        ]);

        return 'Cargo adicional registrado correctamente.';
    }
);

// ==========================================
// 6. FINALIZAR SIN ESPERAR HORARIO
// ==========================================

exports.finalizarEvento = (req, res) => ejecutar(
    req, res, true,
    async (connection, id) => {

        const reserva = await obtenerReserva(connection, id);

        if (reserva.estado !== 'en_curso') {
            throw fallo('El evento debe estar en curso.');
        }

        const [inspecciones] = await connection.query(`
            SELECT id
            FROM inspecciones_evento
            WHERE reservacion_id = ?
            FOR UPDATE
        `, [id]);

        if (!inspecciones.length) {
            throw fallo('Primero registra la inspección final.');
        }

        const deposito = await obtenerDeposito(connection, id);

        if (!GARANTIA_RESUELTA.includes(deposito.estado)) {
            throw fallo('Primero resuelve la garantía.');
        }

        const totales = await obtenerTotales(connection, id, true);
        const cargo = aCentavos(deposito.cargo_adicional);

        if (totales.multa !== cargo) {
            throw fallo('El cargo adicional no está liquidado correctamente.');
        }

        await connection.query(`
            UPDATE reservaciones_evento
            SET estado = 'finalizada'
            WHERE id = ?
              AND estado = 'en_curso'
        `, [id]);

        // Los brincolines permanecen en uso hasta que
        // Administración confirme su devolución física.

        return 'Evento finalizado. Registra la devolución de los brincolines en Asignaciones.';
    }
);
