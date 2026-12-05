
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    if (document.body.dataset.rol !== 'admin') return;

    const tablero = $('tableroOrdenes');
    const actualizar = $('actualizarComandas');
    const conexionPunto = $('conexionPunto');
    const estadoConexion = $('estadoConexion');
    const mensaje = $('mensajeOrdenes');

    const dialog = $('cancelarDialog');
    const descripcionDialog = $('cancelarDescripcion');

    if (!tablero || !actualizar) return;

    const columnas = [
        {
            estado: 'pendiente',
            sufijo: 'Pendientes'
        },
        {
            estado: 'preparando',
            sufijo: 'Preparando'
        },
        {
            estado: 'listo',
            sufijo: 'Listos'
        }
    ];

    let consulta = null;
    let guardando = false;
    let conexionValida = false;
    let ordenSeleccionada = null;

    // Evita reconstruir tarjetas que no cambiaron.
    const ultimoContenido = new Map();

    // ==========================================
    // FUNCIONES AUXILIARES
    // ==========================================

    function escapar(valor) {
        return String(valor ?? '').replace(
            /[&<>"']/g,
            caracter => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            })[caracter]
        );
    }

    function idValido(valor) {
        const id = Number(valor);

        return Number.isSafeInteger(id) && id > 0;
    }

    function mostrarMensaje(texto, error = false) {
        mensaje.textContent = texto;

        mensaje.classList.toggle(
            'es-error',
            error
        );

        mensaje.hidden = !texto;
    }

    function cambiarConexion(texto, estado) {
        estadoConexion.textContent = texto;
        conexionPunto.dataset.estado = estado;
    }

    function actualizarBotones() {
        tablero.querySelectorAll('.cancelar-orden')
            .forEach(boton => {
                boton.disabled =
                    guardando || !conexionValida;
            });

        actualizar.disabled =
            guardando || consulta !== null;
    }

    async function obtenerJSON(url, opciones = {}) {
        const respuesta = await fetch(url, {
            credentials: 'same-origin',
            cache: 'no-store',
            ...opciones,
            headers: {
                Accept: 'application/json',
                ...opciones.headers
            }
        });

        const tipo = respuesta.headers.get(
            'content-type'
        ) || '';

        if (!tipo.includes('application/json')) {
            throw new Error(
                'La sesión pudo haber expirado. Inicia sesión nuevamente.'
            );
        }

        const datos = await respuesta.json();

        if (!respuesta.ok || !datos.ok) {
            throw new Error(
                datos.error ||
                'No se pudo realizar la operación.'
            );
        }

        return datos;
    }

    // ==========================================
    // INGREDIENTES Y PERSONALIZACIONES
    // ==========================================

    function mostrarIngredientes(ingredientes, detalleId) {
        const lista = Array.isArray(ingredientes)
            ? ingredientes
            : [];

        const incluidos = lista.filter(
            ing => ing.accion === 'incluido'
        );

        const retirados = lista.filter(
            ing => ing.accion === 'retirado'
        );

        const extras = lista.filter(
            ing => ing.accion === 'extra'
        );

        const modificaciones = [];

        // Ingredientes retirados.
        retirados.forEach(ing => {
            modificaciones.push(`
                <div class="modificacion retirado">
                    <strong>−</strong>

                    <span>
                        Sin ${escapar(ing.nombre)}

                        ${Number(ing.cantidad) > 1
                            ? `(×${Number(ing.cantidad)})`
                            : ''}
                    </span>
                </div>
            `);
        });

        // Extras y aderezos.
        extras.forEach(ing => {
            const esAderezo = String(ing.nombre)
                .startsWith('Aderezo: ');

            modificaciones.push(`
                <div class="modificacion extra">
                    <strong>+</strong>

                    <span>
                        ${Number(ing.cantidad)}
                        ${esAderezo ? '' : 'extra de'}
                        ${escapar(ing.nombre)}
                    </span>
                </div>
            `);
        });

        let html = modificaciones.length
            ? `
                <div class="orden-modificaciones">
                    ${modificaciones.join('')}
                </div>
            `
            : '';

        // Ingredientes incluidos y sabores.
        if (incluidos.length) {
            html += `
                <details
                    class="orden-ingredientes"
                    data-detalle="${detalleId}"
                >
                    <summary>
                        Ingredientes incluidos (${incluidos.length})
                    </summary>

                    <ul>
                        ${incluidos.map(ing => `
                            <li>
                                ${Number(ing.cantidad)}×
                                ${escapar(ing.nombre)}
                            </li>
                        `).join('')}
                    </ul>

                </details>
            `;
        }

        return html;
    }

    // ==========================================
    // CREAR TARJETA
    // ==========================================

    function crearTarjeta(comanda, mostrarCancelar) {
        const folio = Number(comanda.orden_id);
        const detalleId = Number(comanda.detalle_id);
        const cantidad = Number(comanda.cantidad);

        const estado = comanda.estado_preparacion;

        const ubicacion =
            comanda.tipo_servicio === 'para_llevar'
                ? 'Para llevar'
                : `Mesa ${escapar(comanda.numero_mesa ?? '—')}`;

        const estadosTexto = {
            pendiente: 'Pendiente de preparación',
            preparando: 'En preparación',
            listo: 'Esperando al repartidor'
        };

        // El servidor determina si la orden completa
        // se puede cancelar.
        const botonCancelar =
            mostrarCancelar &&
            estado === 'pendiente' &&
            Number(comanda.puede_cancelar_orden) === 1

                ? `
                    <button
                        type="button"
                        class="cancelar-orden"
                        data-orden="${folio}"
                    >
                        Cancelar orden #${folio}
                    </button>
                `
                : '';

        return `
            <article class="orden-card ${escapar(estado)}">

                <div class="orden-card-superior">

                    <span class="orden-folio">
                        Orden #${folio}
                    </span>

                    <span class="orden-hora">
                        ${escapar(comanda.fecha_orden)}
                    </span>

                </div>

                <p class="orden-cliente">
                    ${escapar(comanda.cliente_nombre)}
                </p>

                <div class="orden-meta">
                    <span>${ubicacion}</span>
                    <span>Detalle #${detalleId}</span>
                </div>

                <div class="orden-producto">

                    <span class="producto-cantidad">
                        ${cantidad}×
                    </span>

                    <h3>
                        ${escapar(comanda.producto_nombre)}
                    </h3>

                </div>

                ${mostrarIngredientes(
                    comanda.ingredientes,
                    detalleId
                )}

                <div class="orden-acciones">

                    <div class="orden-supervision">
                        <span class="estado-punto"></span>
                        ${escapar(estadosTexto[estado])}
                    </div>

                    ${botonCancelar}

                </div>

            </article>
        `;
    }

    // ==========================================
    // ESTADO VACÍO
    // ==========================================

    function columnaVacia() {
        return `
            <div class="lista-vacia">

                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                >
                    <rect x="5" y="4" width="14" height="17" rx="3"/>
                    <path d="M9 9h6M9 13h6M9 17h3"/>
                </svg>

                <strong>Sin comandas</strong>

                <small>
                    Los pedidos aparecerán aquí cuando
                    cambien a este estado.
                </small>

            </div>
        `;
    }

    // ==========================================
    // ACTUALIZAR TABLERO
    // ==========================================

    function pintarComandas(comandas) {
        const grupos = {
            pendiente: [],
            preparando: [],
            listo: []
        };

        comandas.forEach(comanda => {
            const estado = comanda.estado_preparacion;

            if (
                Object.hasOwn(grupos, estado) &&
                idValido(comanda.orden_id) &&
                idValido(comanda.detalle_id)
            ) {
                grupos[estado].push(comanda);
            }
        });

        // Solo un botón de cancelación por orden.
        const ordenesConBoton = new Set();

        columnas.forEach(({ estado, sufijo }) => {
            const elementos = grupos[estado];

            const contenedor = $(`columna${sufijo}`);

            $(`cantidad${sufijo}`).textContent =
                elementos.length;

            $(`resumen${sufijo}`).textContent =
                elementos.length;

            let html = '';

            if (!elementos.length) {
                html = columnaVacia();

            } else {
                html = elementos.map(comanda => {
                    const folio = Number(comanda.orden_id);

                    const mostrarCancelar =
                        estado === 'pendiente' &&
                        Number(comanda.puede_cancelar_orden) === 1 &&
                        !ordenesConBoton.has(folio);

                    if (mostrarCancelar) {
                        ordenesConBoton.add(folio);
                    }

                    return crearTarjeta(
                        comanda,
                        mostrarCancelar
                    );

                }).join('');
            }

            // Si no cambió la información,
            // no sustituimos los elementos del DOM.
            if (ultimoContenido.get(estado) === html) {
                return;
            }

            // Recordar los ingredientes desplegados.
            const detallesAbiertos = new Set(
                Array.from(
                    contenedor.querySelectorAll(
                        'details[open]'
                    ),
                    detalle => detalle.dataset.detalle
                )
            );

            contenedor.innerHTML = html;

            // Restaurar los detalles que continúan
            // dentro de la misma columna.
            contenedor.querySelectorAll('details')
                .forEach(detalle => {
                    detalle.open = detallesAbiertos.has(
                        detalle.dataset.detalle
                    );
                });

            ultimoContenido.set(estado, html);
        });

        actualizarBotones();
    }

    // ==========================================
    // CONSULTAR COMANDAS
    // ==========================================

    async function cargarComandas() {
        if (
            consulta ||
            guardando ||
            dialog?.open ||
            document.hidden
        ) {
            return;
        }

        const controlador = new AbortController();

        consulta = controlador;

        actualizar.classList.add('is-loading');
        actualizarBotones();

        try {
            const datos = await obtenerJSON(
                '/cocina/comandas',
                {
                    signal: controlador.signal
                }
            );

            if (
                consulta !== controlador ||
                guardando ||
                dialog?.open
            ) {
                return;
            }

            if (!Array.isArray(datos.comandas)) {
                throw new Error(
                    'No se recibieron comandas válidas.'
                );
            }

            conexionValida = true;

            pintarComandas(datos.comandas);

            const hora = new Date().toLocaleTimeString(
                'es-MX',
                {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit'
                }
            );

            cambiarConexion(
                `Conectado · Actualizado a las ${hora}`,
                'conectado'
            );

        } catch (error) {
            if (
                error.name === 'AbortError' ||
                consulta !== controlador
            ) {
                return;
            }

            conexionValida = false;

            cambiarConexion(
                `Sin actualización: ${error.message}`,
                'error'
            );

        } finally {
            if (consulta === controlador) {
                consulta = null;

                actualizar.classList.remove('is-loading');

                actualizarBotones();
            }
        }
    }

    function detenerConsulta() {
        if (consulta) {
            consulta.abort();
            consulta = null;
        }

        actualizar.classList.remove('is-loading');

        actualizarBotones();
    }

    // ==========================================
    // CANCELAR ORDEN COMPLETA
    // ==========================================

    async function cancelarOrden(id) {
        if (
            guardando ||
            !conexionValida ||
            !idValido(id)
        ) {
            return;
        }

        guardando = true;

        detenerConsulta();

        mostrarMensaje('');
        actualizarBotones();

        try {
            await obtenerJSON(
                `/admin/ordenes/${id}/cancelar`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({})
                }
            );

            mostrarMensaje(
                `La orden #${id} fue cancelada correctamente.`
            );

        } catch (error) {
            mostrarMensaje(error.message, true);

        } finally {
            guardando = false;

            await cargarComandas();

            actualizarBotones();
        }
    }

    // ==========================================
    // VENTANA DE CONFIRMACIÓN
    // ==========================================

    tablero.addEventListener('click', event => {
        const boton = event.target.closest(
            '.cancelar-orden'
        );

        if (
            !boton ||
            guardando ||
            !conexionValida ||
            boton.disabled ||
            dialog?.open
        ) {
            return;
        }

        const id = Number(boton.dataset.orden);

        if (!idValido(id)) return;

        // Compatibilidad con navegadores sin dialog.
        if (!dialog || typeof dialog.showModal !== 'function') {
            if (window.confirm(
                `¿Cancelar la orden #${id}?\n` +
                'Esta acción no realiza un reembolso.'
            )) {
                cancelarOrden(id);
            }

            return;
        }

        ordenSeleccionada = id;

        descripcionDialog.textContent =
            `¿Deseas cancelar completamente la orden #${id}? ` +
            'Solo se permite si todavía no ha comenzado a prepararse.';

        dialog.returnValue = '';

        dialog.showModal();

        detenerConsulta();
    });

    dialog?.addEventListener('close', async () => {
        const id = ordenSeleccionada;

        ordenSeleccionada = null;

        if (
            dialog.returnValue === 'confirmar' &&
            idValido(id)
        ) {
            await cancelarOrden(id);

        } else {
            await cargarComandas();
        }
    });

    // ==========================================
    // ACTUALIZACIÓN AUTOMÁTICA
    // ==========================================

    actualizar.addEventListener(
        'click',
        cargarComandas
    );

    setInterval(cargarComandas, 5000);

    document.addEventListener(
        'visibilitychange',
        () => {
            if (!document.hidden) {
                cargarComandas();
            }
        }
    );

    cargarComandas();

})();
