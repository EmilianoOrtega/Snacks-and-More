
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const rolUsuario = document.body.dataset.rol;
    const esAdministrador = rolUsuario === 'admin';
    const esCocinero = rolUsuario === 'cocina';

    const tablero = document.querySelector('.tablero');

    if (!tablero) return;

    let cargaActiva = null;
    let guardando = false;
    let conectado = false;

    let firmaComandas = null;

    let tiempoServidor = Date.now();
    let tiempoReferencia = performance.now();

    const acciones = {
        pendiente: {
            estado: 'preparando',
            texto: 'Iniciar preparación →'
        },

        preparando: {
            estado: 'listo',
            texto: 'Marcar como listo ✓'
        }
    };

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
        return Number.isSafeInteger(Number(valor)) &&
            Number(valor) > 0;
    }

    function cantidadValida(valor) {
        const cantidad = Number(valor);

        return Number.isSafeInteger(cantidad) &&
            cantidad > 0
                ? cantidad
                : 1;
    }

    function rutaImagen(ruta) {
        return typeof ruta === 'string' &&
            ruta.startsWith('/img/') &&
            !ruta.includes('..') &&
            !ruta.includes('\\')
                ? ruta
                : '';
    }

    // ==========================================
    // 1. CRONÓMETROS
    // ==========================================

    function ahoraServidor() {
        return tiempoServidor +
            (performance.now() - tiempoReferencia);
    }

    function formatearTiempo(segundos) {
        const total = Math.max(
            0,
            Math.floor(segundos)
        );

        const horas = Math.floor(total / 3600);
        const minutos = Math.floor((total % 3600) / 60);
        const restantes = total % 60;

        const dos = valor =>
            String(valor).padStart(2, '0');

        if (horas > 0) {
            return `${dos(horas)}:${dos(minutos)}:${dos(restantes)}`;
        }

        return `${dos(minutos)}:${dos(restantes)}`;
    }

    function actualizarCronometros() {
        tablero.querySelectorAll('[data-tiempo]')
            .forEach(elemento => {

                const inicio = Number(
                    elemento.dataset.tiempo
                );

                if (!Number.isFinite(inicio) || inicio <= 0) {
                    elemento.textContent = '—';
                    return;
                }

                const segundos =
                    ahoraServidor() / 1000 - inicio;

                elemento.textContent =
                    formatearTiempo(segundos);
            });
    }

    function mostrarTiempo(comanda) {
        const estado = comanda.estado_preparacion;

        let inicio = null;
        let etiqueta = '';

        if (estado === 'pendiente') {
            inicio = comanda.orden_timestamp;
            etiqueta = 'Tiempo de espera';
        }

        if (estado === 'preparando') {
            inicio = comanda.inicio_timestamp;
            etiqueta = 'Preparando desde hace';
        }

        if (estado === 'listo') {
            inicio = comanda.listo_timestamp;

            etiqueta = Number(comanda.orden_lista) === 1
                ? 'Listo · esperando entrega'
                : 'Platillo listo desde hace';
        }

        const timestamp = Number(inicio);

        let tiempoPreparacion = '';

        if (
            estado === 'listo' &&
            Number(comanda.inicio_timestamp) > 0 &&
            Number(comanda.listo_timestamp) > 0
        ) {
            const duracion =
                Number(comanda.listo_timestamp) -
                Number(comanda.inicio_timestamp);

            tiempoPreparacion = `
                <p class="tiempo-secundario">
                    Tiempo de preparación:
                    ${formatearTiempo(duracion)}
                </p>
            `;
        }

        return `
            <div class="tiempo-comanda">

                <span>
                    ${etiqueta}
                </span>

                <strong data-tiempo="${
                    Number.isFinite(timestamp) &&
                    timestamp > 0
                        ? timestamp
                        : ''
                }">
                    —
                </strong>

            </div>

            ${tiempoPreparacion}
        `;
    }

    // ==========================================
    // 2. MOSTRAR INGREDIENTES
    // ==========================================

    function mostrarIngredientes(ingredientes, detalleId) {
        const lista = Array.isArray(ingredientes)
            ? ingredientes
            : [];

        const esSabor = ing =>
            ing.accion === 'incluido' &&
            /^Sabor:\s*/i.test(String(ing.nombre));

        const esAderezo = ing =>
            ing.accion === 'extra' &&
            /^Aderezo:\s*/i.test(String(ing.nombre));

        const sabores = lista.filter(esSabor);

        const aderezos = lista.filter(esAderezo);

        const incluidos = lista.filter(
            ing =>
                ing.accion === 'incluido' &&
                !esSabor(ing)
        );

        const retirados = lista.filter(
            ing => ing.accion === 'retirado'
        );

        const extras = lista.filter(
            ing =>
                ing.accion === 'extra' &&
                !esAderezo(ing)
        );

        let html = '<div class="modificaciones">';

        // INGREDIENTES RETIRADOS

        retirados.forEach(ing => {
            html += `
                <div class="ingrediente retirado">

                    SIN ${escapar(ing.nombre)}

                    ${cantidadValida(ing.cantidad) > 1
                        ? `(×${cantidadValida(ing.cantidad)})`
                        : ''}

                </div>
            `;
        });

        // SABORES

        sabores.forEach(ing => {
            const nombre = String(ing.nombre)
                .replace(/^Sabor:\s*/i, '');

            html += `
                <div class="ingrediente sabor">

                    Sabor: ${escapar(nombre)}

                </div>
            `;
        });

        // INGREDIENTES EXTRA

        extras.forEach(ing => {
            html += `
                <div class="ingrediente extra">

                    +${cantidadValida(ing.cantidad)}
                    ${escapar(ing.nombre)}

                </div>
            `;
        });

        // ADEREZOS

        aderezos.forEach(ing => {
            const nombre = String(ing.nombre)
                .replace(/^Aderezo:\s*/i, '');

            html += `
                <div class="ingrediente aderezo">

                    Aderezo: ${escapar(nombre)}

                    ${cantidadValida(ing.cantidad) > 1
                        ? ` ×${cantidadValida(ing.cantidad)}`
                        : ''}

                </div>
            `;
        });

        html += '</div>';

        const tienePersonalizaciones =
            retirados.length > 0 ||
            extras.length > 0 ||
            sabores.length > 0 ||
            aderezos.length > 0;

        if (!tienePersonalizaciones) {
            html += `
                <p class="sin-modificaciones">

                    Sin personalizaciones registradas.

                </p>
            `;
        }

        // INGREDIENTES BASE

        if (incluidos.length > 0) {
            html += `
                <details class="ingredientes-incluidos"
                         data-receta="${detalleId}">

                    <summary>
                        Ver ingredientes incluidos
                        (${incluidos.length})
                    </summary>

                    <ul>

                        ${incluidos.map(ing => `
                            <li>

                                ${cantidadValida(ing.cantidad)}×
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
    // 3. FOTOGRAFÍA DEL PRODUCTO
    // ==========================================

    function mostrarImagen(comanda) {
        const ruta = rutaImagen(comanda.imagen);

        return `
            <div class="comanda-imagen">

                <span aria-hidden="true">🍽️</span>

                ${ruta
                    ? `
                        <img src="${escapar(ruta)}"
                             alt="${escapar(comanda.producto_nombre)}"
                             decoding="async">
                    `
                    : ''
                }

            </div>
        `;
    }

    // Si alguna imagen no existe, conservar
    // el símbolo alternativo de la tarjeta.

    tablero.addEventListener('error', event => {
        if (event.target instanceof HTMLImageElement) {
            event.target.hidden = true;
        }
    }, true);

    // ==========================================
    // 4. CREAR TARJETA DE COMANDA
    // ==========================================

    function crearTarjeta(
        comanda,
        mostrarCancelarOrden = false
    ) {
        const estado = comanda.estado_preparacion;

        const accion = esCocinero
            ? acciones[estado]
            : null;

        const id = Number(comanda.detalle_id);
        const folio = Number(comanda.orden_id);

        const cantidad =
            cantidadValida(comanda.cantidad);

        const ubicacion =
            comanda.tipo_servicio === 'para_llevar'
                ? 'Para llevar'
                : `Mesa ${escapar(comanda.numero_mesa ?? '—')}`;

        const botonEstado = accion
            ? `
                <button type="button"
                        class="boton-estado"
                        data-id="${id}"
                        data-accion="${accion.estado}">

                    ${accion.texto}

                </button>
            `
            : '';

        // Mantener compatibilidad con supervisión
        // administrativa si utiliza este JavaScript.

        const botonCancelar =
            esAdministrador &&
            mostrarCancelarOrden &&
            Number(comanda.puede_cancelar_orden) === 1

                ? `
                    <button type="button"
                            class="boton-cancelar"
                            data-orden="${folio}"
                            data-accion="cancelar-orden">

                        Cancelar orden #${folio}

                    </button>
                `
                : '';

        let mensajeListo = '';

        if (estado === 'listo') {
            mensajeListo =
                Number(comanda.orden_lista) === 1

                    ? `
                        <span class="mensaje-listo">

                            Orden completa.
                            Esperando al repartidor.

                        </span>
                    `

                    : `
                        <span class="mensaje-listo esperando">

                            Platillo terminado.
                            Faltan otros productos de la orden.

                        </span>
                    `;
        }

        const mensajeAdmin =
            esAdministrador && estado !== 'listo'
                ? `
                    <span class="ingrediente">
                        Solo supervisión
                    </span>
                `
                : '';

        return `
            <article class="comanda ${escapar(estado)}"
                     data-detalle="${id}">

                <div class="comanda-superior">

                    <span class="folio">
                        Orden #${folio}
                    </span>

                    <span class="hora">
                        ${escapar(comanda.fecha_orden)}
                    </span>

                </div>

                <div class="comanda-cliente">

                    ${escapar(comanda.cliente_nombre)}

                </div>

                <div class="comanda-ubicacion">

                    <span class="ubicacion-etiqueta">
                        ${ubicacion}
                    </span>

                    <span>
                        Partida #${id}
                    </span>

                </div>

                <div class="comanda-producto-bloque">

                    ${mostrarImagen(comanda)}

                    <div class="comanda-producto-datos">

                        <small>PRODUCTO A PREPARAR</small>

                        <h4 class="comanda-producto">

                            <span class="producto-cantidad">
                                ${cantidad}×
                            </span>

                            ${escapar(comanda.producto_nombre)}

                        </h4>

                    </div>

                </div>

                ${mostrarTiempo(comanda)}

                ${mostrarIngredientes(
                    comanda.ingredientes,
                    id
                )}

                <div class="acciones-comanda">

                    ${botonEstado}

                    ${botonCancelar}

                    ${mensajeListo}

                    ${mensajeAdmin}

                </div>

            </article>
        `;
    }

    // ==========================================
    // 5. COLOCAR COMANDAS EN COLUMNAS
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
                idValido(comanda.detalle_id) &&
                idValido(comanda.orden_id)
            ) {
                grupos[estado].push(comanda);
            }
        });

        // Guardar qué ingredientes estaban desplegados.

        const recetasAbiertas = new Set(
            [...tablero.querySelectorAll(
                'details[data-receta][open]'
            )].map(detalle => detalle.dataset.receta)
        );

        const ordenesConBoton = new Set();

        columnas.forEach(columna => {
            const elementos = grupos[columna.estado];
            const sufijo = columna.sufijo;

            $(`cantidad${sufijo}`).textContent =
                elementos.length;

            $(`resumen${sufijo}`).textContent =
                elementos.length;

            const contenedor = $(`columna${sufijo}`);

            if (!elementos.length) {
                contenedor.innerHTML = `
                    <p class="sin-comandas">

                        No hay productos en esta etapa.

                    </p>
                `;

                return;
            }

            contenedor.innerHTML = elementos.map(comanda => {
                const folio = Number(comanda.orden_id);

                const mostrarCancelar =
                    esAdministrador &&
                    columna.estado === 'pendiente' &&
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
        });

        // Restaurar los ingredientes desplegados.

        tablero.querySelectorAll('details[data-receta]')
            .forEach(detalle => {
                detalle.open = recetasAbiertas.has(
                    detalle.dataset.receta
                );
            });

        actualizarCronometros();
        actualizarBotones();
    }

    // ==========================================
    // 6. CONTROL DE BOTONES Y MENSAJES
    // ==========================================

    function actualizarBotones() {
        tablero.querySelectorAll('button[data-accion]')
            .forEach(boton => {
                boton.disabled =
                    guardando || !conectado;
            });

        $('actualizarComandas').disabled =
            guardando || Boolean(cargaActiva);
    }

    function mostrarMensaje(texto) {
        $('mensajeCocina').textContent = texto;
        $('mensajeCocina').hidden = false;
    }

    function limpiarMensaje() {
        $('mensajeCocina').textContent = '';
        $('mensajeCocina').hidden = true;
    }

    function estadoConexion(estado, texto) {
        const elemento = $('estadoConexion');

        elemento.dataset.estado = estado;
        elemento.textContent = texto;
    }

    // ==========================================
    // 7. PETICIONES AL SERVIDOR
    // ==========================================

    async function solicitarJson(url, opciones = {}) {
        const controller = new AbortController();

        const limite = setTimeout(
            () => controller.abort(),
            12000
        );

        try {
            const respuesta = await fetch(url, {
                ...opciones,

                cache: 'no-store',

                signal: controller.signal,

                headers: {
                    'Accept': 'application/json',
                    ...(opciones.headers || {})
                }
            });

            if (
                respuesta.redirected &&
                new URL(respuesta.url).pathname === '/login'
            ) {
                window.location.assign('/login');

                throw new Error(
                    'Tu sesión ha expirado.'
                );
            }

            const tipo =
                respuesta.headers.get('content-type') || '';

            if (!tipo.includes('application/json')) {
                throw new Error(
                    'No se recibió una respuesta válida del servidor.'
                );
            }

            const resultado = await respuesta.json();

            if (!respuesta.ok || !resultado.ok) {
                throw new Error(
                    resultado.error ||
                    'No se pudo completar la operación.'
                );
            }

            return resultado;

        } finally {
            clearTimeout(limite);
        }
    }

    // ==========================================
    // 8. CONSULTAR COMANDAS
    // ==========================================

    async function cargarComandas(forzar = false) {
        if (guardando) return;

        if (document.hidden && !forzar) return;

        if (cargaActiva) {
            return cargaActiva;
        }

        cargaActiva = (async () => {
            try {
                const resultado = await solicitarJson(
                    '/cocina/comandas',
                    { method: 'GET' }
                );

                if (!Array.isArray(resultado.comandas)) {
                    throw new Error(
                        'El formato de las comandas no es válido.'
                    );
                }

                // No sobrescribir el tablero mientras
                // se está registrando una acción.

                if (guardando) return;

                tiempoServidor =
                    Number(resultado.ahora) || Date.now();

                tiempoReferencia = performance.now();

                conectado = true;

                // Actualizar las tarjetas únicamente
                // cuando cambien los datos.

                const nuevaFirma = JSON.stringify(
                    resultado.comandas
                );

                if (nuevaFirma !== firmaComandas) {
                    pintarComandas(resultado.comandas);

                    firmaComandas = nuevaFirma;
                }

                actualizarCronometros();

                const hora = new Date(
                    tiempoServidor
                ).toLocaleTimeString('es-MX', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit'
                });

                estadoConexion(
                    'conectado',
                    'Conectado · Actualizado a las ' + hora
                );

            } catch (error) {
                conectado = false;

                estadoConexion(
                    'error',
                    'Sin actualización. Verifica la conexión.'
                );

                console.error(
                    'Error consultando comandas:',
                    error
                );

                // Mantener las últimas tarjetas visibles,
                // pero impedir acciones con datos desactualizados.

            } finally {
                cargaActiva = null;
                actualizarBotones();
            }
        })();

        actualizarBotones();

        return cargaActiva;
    }

    // ==========================================
    // 9. INICIAR O FINALIZAR PREPARACIÓN
    // ==========================================

    tablero.addEventListener('click', async event => {
        const boton = event.target.closest(
            'button[data-accion]'
        );

        if (!boton || guardando || !conectado) {
            return;
        }

        const accion = boton.dataset.accion;

        const esCancelacion =
            accion === 'cancelar-orden';

        if (esCancelacion && !esAdministrador) return;

        if (!esCancelacion && !esCocinero) return;

        if (
            !esCancelacion &&
            !['preparando', 'listo'].includes(accion)
        ) {
            return;
        }

        const id = Number(
            esCancelacion
                ? boton.dataset.orden
                : boton.dataset.id
        );

        if (!idValido(id)) return;

        if (esCancelacion) {
            const confirmado = window.confirm(
                `¿Cancelar la orden #${id}?\n\n` +
                'Solo se permite antes de iniciar la preparación.\n\n' +
                'Esta acción no realiza un reembolso al cliente.'
            );

            if (!confirmado) return;
        }

        guardando = true;

        limpiarMensaje();
        actualizarBotones();

        const textoAnterior = boton.textContent;

        boton.textContent = 'Actualizando...';

        try {
            // Terminar cualquier consulta anterior para
            // evitar mostrar una respuesta desactualizada.

            if (cargaActiva) {
                await cargaActiva;
            }

            const url = esCancelacion

                ? `/admin/ordenes/${id}/cancelar`

                : `/cocina/detalles/${id}/estado`;

            await solicitarJson(url, {
                method: 'POST',

                headers: {
                    'Content-Type': 'application/json'
                },

                body: JSON.stringify(
                    esCancelacion
                        ? {}
                        : { estado: accion }
                )
            });

        } catch (error) {
            console.error(
                'Error al actualizar comanda:',
                error
            );

            mostrarMensaje(
                error.name === 'AbortError'
                    ? 'No se pudo confirmar el cambio. Comprueba el estado actualizado del platillo.'
                    : error.message
            );

        } finally {
            guardando = false;

            // No permitir nuevas acciones hasta volver
            // a consultar el estado real del servidor.

            conectado = false;

            boton.textContent = textoAnterior;

            actualizarBotones();

            await cargarComandas(true);
        }
    });

    // ==========================================
    // 10. ACTUALIZACIÓN MANUAL
    // ==========================================

    $('actualizarComandas').addEventListener(
        'click',
        () => {
            limpiarMensaje();
            cargarComandas(true);
        }
    );

    // ==========================================
    // 11. ACTUALIZACIÓN AUTOMÁTICA
    // ==========================================

    setInterval(() => {
        cargarComandas();
    }, 5000);

    // Actualizar cronómetros cada segundo
    // sin realizar nuevas consultas a MySQL.

    setInterval(() => {
        if (!document.hidden) {
            actualizarCronometros();
        }
    }, 1000);

    document.addEventListener(
        'visibilitychange',
        () => {
            if (!document.hidden) {
                cargarComandas(true);
                actualizarCronometros();
            }
        }
    );

    window.addEventListener('pageshow', event => {
        if (event.persisted) {
            cargarComandas(true);
        }
    });

    // ==========================================
    // 12. INICIALIZACIÓN
    // ==========================================

    actualizarBotones();
    cargarComandas(true);

})();
