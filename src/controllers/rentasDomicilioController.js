
const conexion = require('../database/db');
const db = conexion.promise();

const BASE = '/caja/brincolines';

const CAUSAS = [
    'espacio_insuficiente',
    'sin_electricidad',
    'falla_equipo',
    'clima',
    'otra'
];

const CONCEPTOS = ['renta', 'garantia', 'danos'];

function permitido(req, res, admin = false) {
    const roles = admin ? ['admin'] : ['admin', 'cajero'];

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

function idValido(valor) {
    return Number.isSafeInteger(Number(valor)) &&
        Number(valor) > 0;
}

function marcado(valor) {
    return ['1', 1, true, 'on'].includes(valor);
}

function centavos(valor) {
    const partes = /^(\d{1,8})(?:\.(\d{1,2}))?$/
        .exec(String(valor ?? '').trim());

    if (!partes) {
        throw new Error('Importe monetario inválido.');
    }

    return Number(partes[1]) * 100 +
        Number((partes[2] || '').padEnd(2, '0'));
}

function medida(valor) {
    const texto = String(valor ?? '').trim();

    if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(texto)) {
        return null;
    }

    const numero = Number(texto);

    return numero > 0 ? numero : null;
}

function fechaLocal(valor) {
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

function horario(datos) {
    const inicio = fechaLocal(datos.inicio);
    const fin = fechaLocal(datos.fin);

    if (!inicio || !fin || fin <= inicio) {
        throw fallo('Selecciona un horario válido.');
    }

    return { inicio, fin };
}

function ruta(id, seccion = 'control') {
    return `${BASE}/rentas/${id}/${seccion}`;
}

function responder(req, res, destino, mensaje, status = 200) {
    const ok = status < 400;

    if ((req.get('Accept') || '').includes('application/json')) {
        return res.status(status).json({
            ok,
            ...(ok ? { mensaje } : { error: mensaje })
        });
    }

    return res.redirect(
        destino + '?' + (ok ? 'ok=' : 'error=') +
        encodeURIComponent(mensaje)
    );
}

function manejarError(req, res, destino, error) {
    console.error('Rentas de brincolines:', error);

    const conflicto = [
        'ER_LOCK_DEADLOCK',
        'ER_LOCK_WAIT_TIMEOUT'
    ].includes(error.code);

    return responder(
        req, res, destino,
        error.status
            ? error.message
            : conflicto
                ? 'Otra operación está modificando el inventario. Vuelve a intentarlo.'
                : 'No se pudo completar la operación.',
        error.status || (conflicto ? 409 : 500)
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
// CONSULTAS Y VALIDACIONES COMPARTIDAS
// ==========================================

const CONSULTA_RENTA = `
    SELECT r.*,
        o.id AS ocupacion_id,
        o.estado AS estado_ocupacion,
        b.id AS brincolin_id,
        b.codigo,
        b.nombre AS brincolin_nombre,
        b.imagen,
        b.tipo,
        b.activo AS unidad_activa,
        b.estado_fisico,
        b.largo_m,
        b.ancho_m,
        b.alto_m,
        b.espacio_minimo_largo_m,
        b.espacio_minimo_ancho_m,
        b.requiere_electricidad,

        DATE_FORMAT(r.inicio, '%Y-%m-%d %H:%i:%s')
            AS inicio_sql,

        DATE_FORMAT(r.fin, '%Y-%m-%d %H:%i:%s')
            AS fin_sql,

        DATE_FORMAT(r.inicio, '%d/%m/%Y %H:%i')
            AS inicio_texto,

        DATE_FORMAT(r.fin, '%d/%m/%Y %H:%i')
            AS fin_texto,

        DATE_FORMAT(r.inicio, '%Y-%m-%d')
            AS fecha_evento,

        DATE_FORMAT(r.fecha_entrega, '%d/%m/%Y %H:%i')
            AS entrega_texto,

        DATE_FORMAT(r.fecha_devolucion, '%d/%m/%Y %H:%i')
            AS devolucion_texto

    FROM rentas_brincolines r

    INNER JOIN ocupaciones_brincolines o
        ON o.renta_domicilio_id = r.id

    INNER JOIN brincolines b
        ON b.id = o.brincolin_id
`;

async function buscarRenta(connection, id, bloquear = false) {
    const [filas] = await connection.query(
        CONSULTA_RENTA +
        ' WHERE r.id = ? ' +
        (bloquear ? ' FOR UPDATE' : ''),
        [id]
    );

    return filas[0] || null;
}

function cabeEnDomicilio(renta, unidad) {
    const largo = Number(renta.espacio_disponible_largo_m);
    const ancho = Number(renta.espacio_disponible_ancho_m);

    const minimoLargo = Number(unidad.espacio_minimo_largo_m);
    const minimoAncho = Number(unidad.espacio_minimo_ancho_m);

    const medidasCorrectas =
        (largo >= minimoLargo && ancho >= minimoAncho) ||
        (largo >= minimoAncho && ancho >= minimoLargo);

    const electricidadCorrecta =
        Number(unidad.requiere_electricidad) === 0 ||
        Number(renta.electricidad_confirmada) === 1;

    return medidasCorrectas && electricidadCorrecta;
}

async function tieneConflicto(
    connection,
    brincolinId,
    inicio,
    fin,
    ignorarOcupacion = 0,
    comprobarAhora = false,
    bloquear = false
) {
    const [filas] = await connection.query(`
        SELECT o.id

        FROM ocupaciones_brincolines o

        LEFT JOIN reservaciones_evento e
            ON e.id = o.reservacion_evento_id

        WHERE o.brincolin_id = ?
          AND o.id <> ?
          AND o.estado IN ('reservado', 'en_uso')
          AND (
              o.estado = 'en_uso'

              OR e.estado IN ('en_curso', 'finalizada')

              OR (o.inicio < ? AND o.fin > ?)

              OR (
                  ? = 1
                  AND o.inicio <= NOW()
                  AND o.fin > NOW()
              )
          )

        LIMIT 1
        ${bloquear ? 'FOR UPDATE' : ''}

    `, [
        brincolinId,
        ignorarOcupacion,
        fin,
        inicio,
        comprobarAhora ? 1 : 0
    ]);

    return filas.length > 0;
}

async function inventarioDisponible(
    connection,
    inicio,
    fin,
    renta = null
) {
    const [unidades] = await connection.query(`
        SELECT *
        FROM brincolines
        WHERE activo = 1
          AND estado_fisico = 'operativo'
        ORDER BY codigo
    `);

    const disponibles = [];

    for (const unidad of unidades) {
        if (renta) {
            if (Number(unidad.id) === Number(renta.brincolin_id)) {
                continue;
            }

            if (!cabeEnDomicilio(renta, unidad)) {
                continue;
            }
        }

        const ocupado = await tieneConflicto(
            connection,
            unidad.id,
            inicio,
            fin,
            0,
            renta?.estado === 'en_uso'
        );

        if (!ocupado) {
            disponibles.push(unidad);
        }
    }

    return disponibles;
}

// ==========================================
// RESUMEN ECONÓMICO
// ==========================================

function resumenFinanciero(renta, revision, pagos) {
    const cobrados = { renta: 0, garantia: 0, danos: 0 };
    const devueltos = { renta: 0, garantia: 0, danos: 0 };

    for (const p of pagos) {
        if (!CONCEPTOS.includes(p.concepto)) continue;

        if (p.movimiento === 'cobro') {
            cobrados[p.concepto] += centavos(p.monto);
        } else {
            devueltos[p.concepto] += centavos(p.monto);
        }
    }

    const neto = {};

    for (const concepto of CONCEPTOS) {
        neto[concepto] =
            cobrados[concepto] - devueltos[concepto];
    }

    const requeridos = {
        renta: centavos(renta.precio_acordado),
        garantia: centavos(renta.deposito_acordado),
        danos: revision?.resuelto_en
            ? centavos(revision.cargo_adicional)
            : 0
    };

    const pendientes = {
        renta: Math.max(0, requeridos.renta - neto.renta),
        garantia: Math.max(0, requeridos.garantia - neto.garantia),
        danos: Math.max(0, requeridos.danos - neto.danos)
    };

    const liquidada =
        neto.renta === requeridos.renta &&
        neto.garantia === requeridos.garantia;

    const garantiaResuelta = Boolean(revision?.resuelto_en);

    const retenido = garantiaResuelta
        ? centavos(revision.monto_retenido)
        : 0;

    const pendienteDevolverGarantia =
        renta.estado === 'cancelada'
            ? Math.max(0, neto.garantia)
            : garantiaResuelta
                ? Math.max(0, neto.garantia - retenido)
                : 0;

    const instalacionFallida =
        Boolean(revision) &&
        Number(revision.instalado_correctamente) === 0;

    const reembolsoAutorizado =
        Boolean(revision?.reembolso_renta_autorizado_en);

    const autorizado = reembolsoAutorizado
        ? centavos(revision.reembolso_renta_autorizado)
        : 0;

    const pendienteReembolso =
        renta.estado === 'cancelada'
            ? Math.max(0, neto.renta)
            : reembolsoAutorizado
                ? Math.max(0, autorizado - devueltos.renta)
                : 0;

    const originales = pagos
        .filter(p =>
            p.movimiento === 'cobro' &&
            ['renta', 'garantia'].includes(p.concepto)
        )
        .map(p => {
            const devuelto = pagos
                .filter(d =>
                    d.movimiento === 'devolucion' &&
                    String(d.pago_origen_id) === String(p.id)
                )
                .reduce(
                    (suma, d) => suma + centavos(d.monto), 0
                );

            return {
                ...p,
                saldo: centavos(p.monto) - devuelto
            };
        })
        .filter(p => p.saldo > 0);

    const cierreEconomico =
        renta.estado === 'cancelada'
            ? neto.renta === 0 &&
              neto.garantia === 0 &&
              neto.danos === 0

            : renta.estado === 'finalizada' &&
              Boolean(revision) &&
              garantiaResuelta &&
              neto.garantia === retenido &&
              neto.danos === requeridos.danos &&
              (
                  !instalacionFallida ||
                  reembolsoAutorizado
              ) &&
              devueltos.renta === autorizado;

    let siguiente = '';

    if (renta.estado === 'reservada') {
        siguiente = liquidada
            ? 'Entregar unidad'
            : 'Liquidar pagos';

    } else if (renta.estado === 'en_uso') {
        siguiente = 'Recibir e inspeccionar';

    } else if (cierreEconomico) {
        siguiente = 'Cierre económico completo';

    } else if (renta.estado === 'cancelada') {
        siguiente = 'Resolver devoluciones pendientes';

    } else if (!revision) {
        siguiente = 'Revisar inspección faltante';

    } else if (!garantiaResuelta) {
        siguiente = 'Resolver garantía';

    } else if (instalacionFallida && !reembolsoAutorizado) {
        siguiente = 'Autorizar reembolso de renta';

    } else if (pendienteDevolverGarantia > 0 ||
               pendienteReembolso > 0 ||
               pendientes.danos > 0) {
        siguiente = 'Completar movimientos pendientes';

    } else {
        siguiente = 'Revisar diferencias financieras';
    }

    return {
        cobrados,
        devueltos,
        neto,
        requeridos,
        pendientes,
        liquidada,
        garantiaResuelta,
        retenido,
        pendienteDevolverGarantia,
        instalacionFallida,
        reembolsoAutorizado,
        autorizado,
        pendienteReembolso,
        originales,
        cierreEconomico,
        siguiente
    };
}

// ==========================================
// 1. LISTADO DE RENTAS
// ==========================================

exports.getRentas = async (req, res) => {
    if (!permitido(req, res)) return;

    try {
        const [rentas] = await db.query(
            CONSULTA_RENTA + ' ORDER BY r.id DESC LIMIT 100'
        );

        if (rentas.length) {
            const ids = rentas.map(r => r.id);
            const marcas = ids.map(() => '?').join(',');

            const [revisiones] = await db.query(`
                SELECT *
                FROM revisiones_rentas_brincolines
                WHERE renta_id IN (${marcas})
            `, ids);

            const [pagos] = await db.query(`
                SELECT *
                FROM pagos_rentas_brincolines
                WHERE renta_id IN (${marcas})
                ORDER BY id
            `, ids);

            const mapaRevisiones = new Map(
                revisiones.map(r => [Number(r.renta_id), r])
            );

            const mapaPagos = new Map();

            for (const pago of pagos) {
                const id = Number(pago.renta_id);

                if (!mapaPagos.has(id)) {
                    mapaPagos.set(id, []);
                }

                mapaPagos.get(id).push(pago);
            }

            for (const renta of rentas) {
                renta.finanzas = resumenFinanciero(
                    renta,
                    mapaRevisiones.get(Number(renta.id)),
                    mapaPagos.get(Number(renta.id)) || []
                );
            }
        }

        res.set('Cache-Control', 'no-store');

        return res.render('caja_brincolines', {
            usuario: req.usuario,
            rentas,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error(error);

        return res.status(500).send(
            'No se pudo consultar el listado de rentas.'
        );
    }
};

// ==========================================
// 2. DISPONIBILIDAD
// ==========================================

exports.getDisponibilidad = async (req, res) => {
    if (!permitido(req, res)) return;

    try {
        const { inicio, fin } = horario(req.query);

        const largo = medida(req.query.largo);
        const ancho = medida(req.query.ancho);

        if (largo === null || ancho === null) {
            throw fallo('Registra las medidas del domicilio.');
        }

        const datosDomicilio = {
            espacio_disponible_largo_m: largo,
            espacio_disponible_ancho_m: ancho,
            electricidad_confirmada:
                marcado(req.query.electricidad) ? 1 : 0
        };

        const disponibles = (
            await inventarioDisponible(db, inicio, fin)
        ).filter(b => cabeEnDomicilio(datosDomicilio, b));

        res.set('Cache-Control', 'no-store');

        return res.json({
            ok: true,
            disponibles
        });

    } catch (error) {
        console.error(error);

        return res.status(error.status || 500).json({
            ok: false,
            error: error.status
                ? error.message
                : 'No se pudo consultar la disponibilidad.'
        });
    }
};

// ==========================================
// 3. CREAR NUEVA RENTA
// ==========================================

exports.crearRenta = async (req, res) => {
    if (!permitido(req, res)) return;

    try {
        const body = req.body || {};
        const { inicio, fin } = horario(body);
        const brincolinId = Number(body.brincolin_id);

        const cliente = String(body.cliente_nombre || '').trim();
        const telefono = String(body.cliente_telefono || '').trim();
        const domicilio = String(body.domicilio || '').trim();
        const referencias = String(body.referencias || '').trim();
        const observaciones = String(body.observaciones || '').trim();

        const largo = medida(body.espacio_disponible_largo_m);
        const ancho = medida(body.espacio_disponible_ancho_m);

        const electricidad =
            marcado(body.electricidad_confirmada) ? 1 : 0;

        if (!idValido(brincolinId)) {
            throw fallo('Selecciona un brincolín.');
        }

        if (
            !cliente || cliente.length > 120 ||
            !/^[0-9+()\s-]{7,25}$/.test(telefono) ||
            !domicilio || domicilio.length > 350 ||
            referencias.length > 500 ||
            observaciones.length > 2000
        ) {
            throw fallo('Revisa los datos del cliente y domicilio.');
        }

        if (largo === null || ancho === null) {
            throw fallo('Ingresa medidas válidas.');
        }

        if (
            !marcado(body.espacio_confirmado) ||
            !marcado(body.condiciones_aceptadas)
        ) {
            throw fallo('Confirma el espacio y las condiciones.');
        }

        const resultado = await transaccion(async connection => {
            const [unidades] = await connection.query(`
                SELECT *
                FROM brincolines
                WHERE id = ?
                  AND activo = 1
                  AND estado_fisico = 'operativo'
                FOR UPDATE
            `, [brincolinId]);

            const unidad = unidades[0];

            if (!unidad) {
                throw fallo('La unidad ya no está operativa.', 409);
            }

            const [reloj] = await connection.query(
                'SELECT (? > NOW()) AS futuro',
                [inicio]
            );

            if (Number(reloj[0].futuro) !== 1) {
                throw fallo(
                    'La fecha de inicio debe ser posterior a la hora actual.'
                );
            }

            if (!cabeEnDomicilio({
                espacio_disponible_largo_m: largo,
                espacio_disponible_ancho_m: ancho,
                electricidad_confirmada: electricidad
            }, unidad)) {
                throw fallo(
                    'La unidad no cumple los requisitos de espacio o electricidad.'
                );
            }

            if (await tieneConflicto(
                connection,
                brincolinId,
                inicio,
                fin,
                0,
                false,
                true
            )) {
                throw fallo(
                    'El brincolín ya tiene otra ocupación.',
                    409
                );
            }

            const [insertado] = await connection.query(`
                INSERT INTO rentas_brincolines (
                    cliente_nombre,
                    cliente_telefono,
                    domicilio,
                    referencias,
                    inicio,
                    fin,
                    espacio_disponible_largo_m,
                    espacio_disponible_ancho_m,
                    espacio_confirmado,
                    electricidad_confirmada,
                    condiciones_aceptadas,
                    precio_acordado,
                    deposito_acordado,
                    estado,
                    observaciones,
                    registrado_por
                )
                VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?,
                    1, ?, 1, ?, ?, 'reservada', ?, ?
                )
            `, [
                cliente,
                telefono,
                domicilio,
                referencias || null,
                inicio,
                fin,
                largo,
                ancho,
                electricidad,
                unidad.precio_renta,
                unidad.deposito_garantia,
                observaciones || null,
                req.usuario.id
            ]);

            await connection.query(`
                INSERT INTO ocupaciones_brincolines (
                    brincolin_id,
                    renta_domicilio_id,
                    inicio,
                    fin,
                    estado
                )
                VALUES (?, ?, ?, ?, 'reservado')
            `, [
                brincolinId,
                insertado.insertId,
                inicio,
                fin
            ]);

            return {
                id: insertado.insertId,
                codigo: unidad.codigo
            };
        });

        return responder(
            req, res, BASE,
            `Renta #${resultado.id} registrada. Unidad ${resultado.codigo} reservada.`,
            201
        );

    } catch (error) {
        return manejarError(req, res, BASE, error);
    }
};

// ==========================================
// 4. DETALLE, PAGOS E INCIDENCIAS
// ==========================================

exports.getDetalle = async (req, res) => {
    if (!permitido(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Renta inválida.');
    }

    try {
        const renta = await buscarRenta(db, id);

        if (!renta) {
            return res.status(404).send('Renta no encontrada.');
        }

        const [revisiones] = await db.query(`
            SELECT *,
                DATE_FORMAT(inspeccion_en, '%d/%m/%Y %H:%i')
                    AS inspeccion_texto
            FROM revisiones_rentas_brincolines
            WHERE renta_id = ?
        `, [id]);

        const revision = revisiones[0] || null;

        const [pagos] = await db.query(`
            SELECT *,
                DATE_FORMAT(fecha_movimiento, '%d/%m/%Y %H:%i')
                    AS fecha_texto
            FROM pagos_rentas_brincolines
            WHERE renta_id = ?
            ORDER BY id DESC
        `, [id]);

        const finanzas = resumenFinanciero(
            renta, revision, pagos
        );

        const seccion = req.path.endsWith('/pagos')
            ? 'pagos'
            : req.path.endsWith('/incidencias')
                ? 'incidencias'
                : 'control';

        let candidatos = [];
        let historial = [];

        if (seccion === 'incidencias') {
            if (
                req.usuario.rol === 'admin' &&
                ['reservada', 'en_uso'].includes(renta.estado)
            ) {
                candidatos = await inventarioDisponible(
                    db,
                    renta.inicio_sql,
                    renta.fin_sql,
                    renta
                );
            }

            [historial] = await db.query(`
                SELECT s.*,
                    a.codigo AS codigo_anterior,
                    a.nombre AS nombre_anterior,
                    a.imagen AS imagen_anterior,
                    n.codigo AS codigo_nuevo,
                    n.nombre AS nombre_nuevo,
                    n.imagen AS imagen_nueva,
                    DATE_FORMAT(
                        s.creado_en, '%d/%m/%Y %H:%i'
                    ) AS fecha_texto
                FROM sustituciones_brincolines s
                INNER JOIN brincolines a
                    ON a.id = s.brincolin_anterior_id
                INNER JOIN brincolines n
                    ON n.id = s.brincolin_nuevo_id
                WHERE s.renta_id = ?
                ORDER BY s.id DESC
            `, [id]);
        }

        const [turnos] = await db.query(`
            SELECT id
            FROM turnos_caja
            WHERE cajero_id = ?
              AND estado = 'abierto'
            LIMIT 1
        `, [req.usuario.id]);

        res.set('Cache-Control', 'no-store');

        return res.render('renta_brincolin_detalle', {
            usuario: req.usuario,
            renta,
            revision,
            pagos,
            finanzas,
            seccion,
            candidatos,
            historial,
            causas: CAUSAS,
            turnoAbierto: turnos.length > 0,
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {
        console.error(error);

        return res.status(500).send(
            'No se pudo consultar el detalle de la renta.'
        );
    }
};

// ==========================================
// 5. ENTREGAR UNIDAD FÍSICA
// ==========================================

exports.entregarRenta = async (req, res) => {
    if (!permitido(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Renta inválida.');
    }

    try {
        if (!marcado(req.body?.entrega_verificada)) {
            throw fallo('Confirma la entrega de la unidad.');
        }

        await transaccion(async connection => {
            const renta = await buscarRenta(
                connection, id, true
            );

            if (
                !renta ||
                renta.estado !== 'reservada' ||
                renta.estado_ocupacion !== 'reservado'
            ) {
                throw fallo('La renta ya no está pendiente de entrega.');
            }

            const [unidades] = await connection.query(`
                SELECT *
                FROM brincolines
                WHERE id = ?
                FOR UPDATE
            `, [renta.brincolin_id]);

            const unidad = unidades[0];

            if (
                !unidad ||
                Number(unidad.activo) !== 1 ||
                unidad.estado_fisico !== 'operativo'
            ) {
                throw fallo(
                    'La unidad no está operativa. Revisa las incidencias.',
                    409
                );
            }

            if (!cabeEnDomicilio(renta, unidad)) {
                throw fallo(
                    'La unidad ya no cumple los requisitos del domicilio.'
                );
            }

            const [pagos] = await connection.query(`
                SELECT *
                FROM pagos_rentas_brincolines
                WHERE renta_id = ?
                FOR UPDATE
            `, [id]);

            const finanzas = resumenFinanciero(
                renta, null, pagos
            );

            if (!finanzas.liquidada) {
                throw fallo(
                    'Primero debes liquidar la renta y la garantía.'
                );
            }

            // Comprobar el periodo contratado y la
            // disponibilidad física en el momento real.
            if (await tieneConflicto(
                connection,
                renta.brincolin_id,
                renta.inicio_sql,
                renta.fin_sql,
                renta.ocupacion_id,
                true,
                true
            )) {
                throw fallo(
                    'La unidad está comprometida con otro evento o renta.',
                    409
                );
            }

            const [ocupacion] = await connection.query(`
                UPDATE ocupaciones_brincolines
                SET estado = 'en_uso',
                    entregado_en = NOW()
                WHERE id = ?
                  AND estado = 'reservado'
            `, [renta.ocupacion_id]);

            if (ocupacion.affectedRows !== 1) {
                throw fallo('La ocupación cambió de estado.', 409);
            }

            await connection.query(`
                UPDATE rentas_brincolines
                SET estado = 'en_uso',
                    fecha_entrega = NOW()
                WHERE id = ?
                  AND estado = 'reservada'
            `, [id]);
        });

        return responder(
            req, res, ruta(id),
            'Entrega registrada. La unidad permanecerá ocupada hasta su devolución.'
        );

    } catch (error) {
        return manejarError(req, res, ruta(id), error);
    }
};

// ==========================================
// 6. SUSTITUIR UNIDAD AVERIADA
// ==========================================

exports.sustituir = async (req, res) => {
    if (!permitido(req, res, true)) return;

    const id = Number(req.params.id);
    const nuevoId = Number(req.body?.brincolin_nuevo_id);
    const motivo = String(req.body?.motivo || '').trim();

    if (!idValido(id) || !idValido(nuevoId)) {
        return res.status(400).send('Identificador inválido.');
    }

    const destino = ruta(id, 'incidencias');

    try {
        if (!motivo || motivo.length > 500) {
            throw fallo('Describe el motivo de la sustitución.');
        }

        const mensaje = await transaccion(async connection => {
            const renta = await buscarRenta(
                connection, id, true
            );

            if (
                !renta ||
                !['reservada', 'en_uso'].includes(renta.estado)
            ) {
                throw fallo('La renta no admite sustituciones.');
            }

            const enUso = renta.estado === 'en_uso';

            if (
                renta.estado_ocupacion !==
                (enUso ? 'en_uso' : 'reservado')
            ) {
                throw fallo('La ocupación no coincide con la renta.');
            }

            if (Number(renta.brincolin_id) === nuevoId) {
                throw fallo('Selecciona una unidad diferente.');
            }

            if (
                enUso &&
                (
                    !marcado(req.body.unidad_anterior_recuperada) ||
                    !marcado(req.body.unidad_nueva_entregada)
                )
            ) {
                throw fallo(
                    'Confirma que recuperaste la unidad anterior y entregaste la nueva.'
                );
            }

            const ids = [
                Number(renta.brincolin_id),
                nuevoId
            ].sort((a, b) => a - b);

            const [unidades] = await connection.query(`
                SELECT *
                FROM brincolines
                WHERE id IN (?, ?)
                ORDER BY id
                FOR UPDATE
            `, ids);

            const nueva = unidades.find(
                b => Number(b.id) === nuevoId
            );

            if (
                !nueva ||
                Number(nueva.activo) !== 1 ||
                nueva.estado_fisico !== 'operativo'
            ) {
                throw fallo('La unidad sustituta no está operativa.');
            }

            if (!cabeEnDomicilio(renta, nueva)) {
                throw fallo(
                    'La unidad sustituta no cumple los requisitos del domicilio.'
                );
            }

            if (await tieneConflicto(
                connection,
                nuevoId,
                renta.inicio_sql,
                renta.fin_sql,
                0,
                enUso,
                true
            )) {
                throw fallo(
                    'La unidad sustituta ya no está disponible.',
                    409
                );
            }

            const [actualizada] = await connection.query(`
                UPDATE ocupaciones_brincolines
                SET brincolin_id = ?
                WHERE id = ?
                  AND brincolin_id = ?
                  AND estado = ?
            `, [
                nuevoId,
                renta.ocupacion_id,
                renta.brincolin_id,
                renta.estado_ocupacion
            ]);

            if (actualizada.affectedRows !== 1) {
                throw fallo('La ocupación cambió de estado.', 409);
            }

            await connection.query(`
                INSERT INTO sustituciones_brincolines (
                    renta_id,
                    ocupacion_id,
                    brincolin_anterior_id,
                    brincolin_nuevo_id,
                    estado_al_sustituir,
                    inicio,
                    fin,
                    motivo,
                    unidad_anterior_recuperada,
                    registrado_por
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                id,
                renta.ocupacion_id,
                renta.brincolin_id,
                nuevoId,
                renta.estado_ocupacion,
                renta.inicio_sql,
                renta.fin_sql,
                motivo,
                enUso ? 1 : 0,
                req.usuario.id
            ]);

            await connection.query(`
                UPDATE brincolines
                SET estado_fisico = 'mantenimiento'
                WHERE id = ?
            `, [renta.brincolin_id]);

            const [afectadas] = await connection.query(`
                SELECT COUNT(*) AS total
                FROM ocupaciones_brincolines
                WHERE brincolin_id = ?
                  AND estado IN ('reservado', 'en_uso')
                  AND (fin > NOW() OR estado = 'en_uso')
            `, [renta.brincolin_id]);

            const aviso = Number(afectadas[0].total) > 0
                ? ` Revisa las ${afectadas[0].total} asignaciones pendientes de la unidad averiada.`
                : '';

            return `Sustitución realizada por ${nueva.codigo}. ` +
                'La unidad anterior quedó en mantenimiento.' +
                aviso;
        });

        return responder(req, res, destino, mensaje);

    } catch (error) {
        return manejarError(req, res, destino, error);
    }
};

// ==========================================
// 7. COMPROBAR TURNO ANTES DE MOVIMIENTOS
// ==========================================

exports.validarTurno = async (req, res, next) => {
    if (!permitido(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return res.status(400).send('Renta inválida.');
    }

    const destino = ruta(
        id,
        req.path.endsWith('/reembolso/registrar')
            ? 'incidencias'
            : 'pagos'
    );

    try {
        const [turnos] = await db.query(`
            SELECT id
            FROM turnos_caja
            WHERE cajero_id = ?
              AND estado = 'abierto'
            LIMIT 1
        `, [req.usuario.id]);

        if (!turnos.length) {
            return responder(
                req, res, destino,
                'Abre un turno desde Mi caja antes de registrar movimientos.',
                409
            );
        }

        return next();

    } catch (error) {
        return manejarError(req, res, destino, error);
    }
};
