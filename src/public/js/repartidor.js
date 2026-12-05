
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    let entregas = [];

    let servicioActual = 'todos';

    let cargaActiva = null;

    let guardando = false;

    let conectado = false;

    let firmaEntregas = null;

    let tiempoServidor = Date.now();

    let tiempoReferencia = performance.now();

    const lista = $('listaEntregas');

    const dialog = $('confirmarEntregaDialog');

    const iconos = {

        mesa: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.6"
                 stroke-linecap="round"
                 stroke-linejoin="round"
                 aria-hidden="true">

                <path d="M3 10h18M5 10v10M19 10v10"/>
                <path d="M8 10V5h8v5"/>
                <path d="M8 15h8"/>

            </svg>
        `,

        llevar: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.6"
                 stroke-linecap="round"
                 stroke-linejoin="round"
                 aria-hidden="true">

                <path d="M4 8h16l1 13H3L4 8Z"/>
                <path d="M8 9V6a4 4 0 0 1 8 0v3"/>

            </svg>
        `,

        producto: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.6"
                 stroke-linecap="round"
                 stroke-linejoin="round"
                 aria-hidden="true">

                <circle cx="12" cy="12" r="9"/>
                <circle cx="12" cy="12" r="5"/>

            </svg>
        `,

        check: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.7"
                 stroke-linecap="round"
                 stroke-linejoin="round"
                 aria-hidden="true">

                <path d="m5 12 4 4L19 6"/>

            </svg>
        `

    };

    // ==========================================
    // 1. FUNCIONES AUXILIARES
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

    function normalizar(texto) {

        return String(texto ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();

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

    function ubicacionOrden(orden) {

        return orden.tipo_servicio === 'para_llevar'

            ? 'Para llevar'

            : `Mesa ${orden.numero_mesa ?? '—'}`;

    }

    function cantidadProductos(orden) {

        return (orden.productos || []).reduce(

            (total, producto) =>

                total + cantidadValida(producto.cantidad),

            0

        );

    }

    // ==========================================
    // 2. MENSAJES
    // ==========================================

    function mostrarMensaje(texto, correcto = false) {

        const mensaje = $('mensajeEntrega');

        mensaje.textContent = texto;

        mensaje.classList.toggle(
            'correcto',
            correcto
        );

        mensaje.hidden = false;

    }

    function limpiarMensaje() {

        $('mensajeEntrega').textContent = '';

        $('mensajeEntrega').hidden = true;

    }

    function estadoConexion(estado, texto) {

        const elemento = $('estadoConexion');

        elemento.dataset.estado = estado;

        elemento.textContent = texto;

    }

    // ==========================================
    // 3. CRONÓMETROS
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

        const minutos = Math.floor(
            (total % 3600) / 60
        );

        const restantes = total % 60;

        const dos = valor =>
            String(valor).padStart(2, '0');

        return horas > 0

            ? `${dos(horas)}:${dos(minutos)}:${dos(restantes)}`

            : `${dos(minutos)}:${dos(restantes)}`;

    }

    function actualizarCronometros() {

        lista.querySelectorAll('[data-tiempo-listo]')
            .forEach(elemento => {

                const inicio = Number(
                    elemento.dataset.tiempoListo
                );

                const contenedor = elemento.closest(
                    '.entrega-tiempo'
                );

                if (
                    !Number.isFinite(inicio) ||
                    inicio <= 0
                ) {

                    elemento.textContent = '—';

                    contenedor?.classList.remove(
                        'espera-alta'
                    );

                    return;

                }

                const segundos = Math.max(

                    0,

                    ahoraServidor() / 1000 - inicio

                );

                elemento.textContent =
                    formatearTiempo(segundos);

                // Destacar las órdenes que llevan
                // más de 10 minutos esperando.

                contenedor?.classList.toggle(

                    'espera-alta',

                    segundos >= 600

                );

            });

    }

    // ==========================================
    // 4. PERSONALIZACIONES DE PRODUCTOS
    // ==========================================

    function mostrarPersonalizaciones(producto) {

        const ingredientes = Array.isArray(
            producto.ingredientes
        )
            ? producto.ingredientes
            : [];

        const esSabor = ingrediente =>

            ingrediente.accion === 'incluido' &&

            /^Sabor:\s*/i.test(
                String(ingrediente.nombre)
            );

        const esAderezo = ingrediente =>

            ingrediente.accion === 'extra' &&

            /^Aderezo:\s*/i.test(
                String(ingrediente.nombre)
            );

        const incluidos = ingredientes.filter(
            ingrediente =>

                ingrediente.accion === 'incluido' &&

                !esSabor(ingrediente)
        );

        let html = '<div class="entrega-personalizaciones">';

        for (const ingrediente of ingredientes) {

            const nombre = String(
                ingrediente.nombre ?? ''
            );

            const cantidad = cantidadValida(
                ingrediente.cantidad
            );

            if (ingrediente.accion === 'retirado') {

                html += `

                    <span class="entrega-modificacion retirado">

                        SIN ${escapar(nombre)}

                    </span>

                `;

            } else if (esSabor(ingrediente)) {

                html += `

                    <span class="entrega-modificacion sabor">

                        Sabor:
                        ${escapar(
                            nombre.replace(/^Sabor:\s*/i, '')
                        )}

                    </span>

                `;

            } else if (esAderezo(ingrediente)) {

                html += `

                    <span class="entrega-modificacion aderezo">

                        Aderezo:
                        ${escapar(
                            nombre.replace(/^Aderezo:\s*/i, '')
                        )}

                        ${cantidad > 1 ? `×${cantidad}` : ''}

                    </span>

                `;

            } else if (ingrediente.accion === 'extra') {

                html += `

                    <span class="entrega-modificacion extra">

                        +${cantidad} ${escapar(nombre)}

                    </span>

                `;

            }

        }

        html += '</div>';

        if (incluidos.length) {

            html += `

                <details class="entrega-receta"
                         data-receta="${Number(producto.detalle_id)}">

                    <summary>

                        Ingredientes incluidos

                    </summary>

                    <ul>

                        ${incluidos.map(ingrediente => `

                            <li>

                                ${cantidadValida(ingrediente.cantidad)}×
                                ${escapar(ingrediente.nombre)}

                            </li>

                        `).join('')}

                    </ul>

                </details>

            `;

        }

        return html;

    }

    // ==========================================
    // 5. MOSTRAR PRODUCTOS
    // ==========================================

    function mostrarProducto(producto) {

        const imagen = rutaImagen(
            producto.imagen
        );

        return `

            <li class="entrega-producto">

                <div class="entrega-producto-foto">

                    ${iconos.producto}

                    ${imagen

                        ? `<img src="${escapar(imagen)}"
                                alt="${escapar(producto.producto_nombre)}"
                                decoding="async"
                                loading="lazy">`

                        : ''

                    }

                </div>

                <div class="entrega-producto-datos">

                    <strong>

                        <span class="entrega-producto-cantidad">

                            ${cantidadValida(producto.cantidad)}×

                        </span>

                        ${escapar(producto.producto_nombre)}

                    </strong>

                    ${mostrarPersonalizaciones(producto)}

                </div>

            </li>

        `;

    }

    // Conservar el icono alternativo si una
    // fotografía no está disponible.

    lista.addEventListener('error', event => {

        if (event.target instanceof HTMLImageElement) {

            event.target.hidden = true;

        }

    }, true);

    // ==========================================
    // 6. CREAR TARJETA DE ENTREGA
    // ==========================================

    function crearTarjeta(orden) {

        const id = Number(orden.orden_id);

        const paraLlevar =
            orden.tipo_servicio === 'para_llevar';

        const productos = orden.productos || [];

        const timestamp = Number(
            orden.lista_timestamp
        );

        const inicio = Number.isFinite(timestamp) &&
            timestamp > 0
                ? timestamp
                : '';

        return `

            <article class="tarjeta-entrega"
                     data-entrega="${id}">

                <div class="entrega-superior">

                    <span class="entrega-folio">

                        Orden #${id}

                    </span>

                    <span class="entrega-lista-etiqueta">

                        Orden completa

                    </span>

                </div>

                <div class="entrega-ubicacion ${
                    paraLlevar ? 'para-llevar' : ''
                }">

                    ${paraLlevar

                        ? iconos.llevar

                        : iconos.mesa}

                    <small>

                        ${paraLlevar

                            ? 'Entrega al cliente'

                            : 'Servicio en establecimiento'}

                    </small>

                    <strong>

                        ${escapar(ubicacionOrden(orden))}

                    </strong>

                </div>

                <div class="entrega-cliente">

                    <small>Cliente</small>

                    <strong>

                        ${escapar(orden.cliente_nombre)}

                    </strong>

                </div>

                <div class="entrega-tiempo">

                    <div>

                        <span>Esperando entrega</span>

                        <small>

                            ${orden.hora_lista

                                ? 'Lista desde las ' +
                                    escapar(orden.hora_lista)

                                : 'Hora de preparación no disponible'}

                        </small>

                    </div>

                    <strong data-tiempo-listo="${inicio}">

                        —

                    </strong>

                </div>

                <div class="entrega-productos">

                    <h4>

                        Productos a entregar ·
                        ${cantidadProductos(orden)}

                    </h4>

                    <ul class="entrega-productos-lista">

                        ${productos.map(
                            mostrarProducto
                        ).join('')}

                    </ul>

                </div>

                <button type="button"
                        class="btn-entregar"
                        data-orden="${id}">

                    ${iconos.check}

                    Confirmar entrega

                </button>

            </article>

        `;

    }

    // ==========================================
    // 7. INDICADORES
    // ==========================================

    function actualizarIndicadores() {

        $('cantidadEntregas').textContent =
            entregas.length;

        $('cantidadComerAqui').textContent =

            entregas.filter(
                orden => orden.tipo_servicio === 'comer_aqui'
            ).length;

        $('cantidadParaLlevar').textContent =

            entregas.filter(
                orden => orden.tipo_servicio === 'para_llevar'
            ).length;

    }

    // ==========================================
    // 8. MOSTRAR Y FILTRAR ÓRDENES
    // ==========================================

    function pintarEntregas() {

        actualizarIndicadores();

        const busqueda = normalizar(
            $('buscarEntrega').value
        );

        const visibles = entregas.filter(orden => {

            const texto = normalizar([

                orden.orden_id,

                'Orden #' + orden.orden_id,

                orden.cliente_nombre,

                ubicacionOrden(orden)

            ].join(' '));

            const coincideTexto = busqueda
                .split(/\s+/)
                .every(palabra => texto.includes(palabra));

            const coincideServicio =

                servicioActual === 'todos' ||

                orden.tipo_servicio === servicioActual;

            return coincideTexto && coincideServicio;

        });

        $('cantidadVisible').textContent =

            `${visibles.length} de ${entregas.length} órdenes`;

        // Conservar las recetas que estaban abiertas.

        const abiertas = new Set(

            [...lista.querySelectorAll(
                'details[data-receta][open]'
            )].map(elemento => elemento.dataset.receta)

        );

        if (!visibles.length) {

            const hayEntregas = entregas.length > 0;

            lista.innerHTML = `

                <div class="sin-entregas">

                    <div class="sin-entregas-icono">

                        ${iconos.check}

                    </div>

                    <h3>

                        ${hayEntregas

                            ? 'No hay pedidos que coincidan'

                            : 'No hay entregas pendientes'}

                    </h3>

                    <p>

                        ${hayEntregas

                            ? 'Modifica los filtros para consultar otras órdenes.'

                            : 'Cuando cocina termine una orden completa, aparecerá automáticamente aquí.'}

                    </p>

                </div>

            `;

        } else {

            lista.innerHTML = visibles.map(
                crearTarjeta
            ).join('');

            lista.querySelectorAll(
                'details[data-receta]'
            ).forEach(elemento => {

                elemento.open = abiertas.has(
                    elemento.dataset.receta
                );

            });

        }

        actualizarCronometros();

        actualizarBotones();

    }

    $('buscarEntrega').addEventListener(

        'input',

        pintarEntregas

    );

    document.querySelectorAll('[data-servicio]')
        .forEach(boton => {

            boton.addEventListener('click', () => {

                servicioActual =
                    boton.dataset.servicio;

                document.querySelectorAll(
                    '[data-servicio]'
                ).forEach(elemento => {

                    const activo =
                        elemento === boton;

                    elemento.classList.toggle(
                        'activo',
                        activo
                    );

                    elemento.setAttribute(
                        'aria-pressed',
                        String(activo)
                    );

                });

                pintarEntregas();

            });

        });

    // ==========================================
    // 9. BLOQUEAR ACCIONES
    // ==========================================

    function actualizarBotones() {

        lista.querySelectorAll('button[data-orden]')
            .forEach(boton => {

                boton.disabled =
                    guardando || !conectado;

            });

        $('actualizarEntregas').disabled =

            guardando || Boolean(cargaActiva);

    }

    // ==========================================
    // 10. PETICIONES AL SERVIDOR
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

            const tipo = respuesta.headers.get(
                'content-type'
            ) || '';

            if (!tipo.includes('application/json')) {

                throw new Error(

                    'No se recibió una respuesta válida del servidor.'

                );

            }

            const resultado = await respuesta.json();

            if (!respuesta.ok || !resultado.ok) {

                const error = new Error(

                    resultado.error ||

                    'No se pudo completar la operación.'

                );

                error.status = respuesta.status;

                throw error;

            }

            return resultado;

        } finally {

            clearTimeout(limite);

        }

    }

    // ==========================================
    // 11. CONSULTAR ENTREGAS
    // ==========================================

    async function cargarEntregas(forzar = false) {

        if (guardando) return;

        if (document.hidden && !forzar) return;

        if (cargaActiva) {

            return cargaActiva;

        }

        cargaActiva = (async () => {

            try {

                const resultado = await solicitarJson(

                    '/repartidor/ordenes',

                    { method: 'GET' }

                );

                if (!Array.isArray(resultado.entregas)) {

                    throw new Error(

                        'El formato de las entregas no es válido.'

                    );

                }

                tiempoServidor =
                    Number(resultado.ahora) || Date.now();

                tiempoReferencia =
                    performance.now();

                conectado = true;

                const nuevasEntregas = resultado.entregas

                    .filter(orden =>

                        idValido(orden.orden_id) &&

                        Array.isArray(orden.productos) &&

                        orden.productos.length > 0

                    );

                const nuevaFirma = JSON.stringify(

                    nuevasEntregas

                );

                entregas = nuevasEntregas;

                // No reconstruir las tarjetas
                // si la información sigue siendo igual.

                if (nuevaFirma !== firmaEntregas) {

                    firmaEntregas = nuevaFirma;

                    pintarEntregas();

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

                console.error(

                    'Error al consultar entregas:',

                    error

                );

                estadoConexion(

                    'error',

                    'Sin actualización. Verifica la conexión.'

                );

                if (firmaEntregas === null) {

                    lista.innerHTML = `

                        <div class="sin-entregas">

                            <h3>

                                No se pudieron consultar los pedidos

                            </h3>

                            <p>

                                Comprueba la conexión y presiona Actualizar.

                            </p>

                        </div>

                    `;

                }

                // Mantener visibles las últimas órdenes,
                // pero impedir que se registren entregas
                // hasta restablecer la conexión.

            } finally {

                cargaActiva = null;

                actualizarBotones();

            }

        })();

        actualizarBotones();

        return cargaActiva;

    }

    // ==========================================
    // 12. VENTANA DE CONFIRMACIÓN
    // ==========================================

    const verificacion = $('entregaVerificada');

    const botonConfirmar = $('confirmarEntrega');

    verificacion.addEventListener('change', () => {

        botonConfirmar.disabled =
            !verificacion.checked;

    });

    $('cerrarEntregaDialog').addEventListener(

        'click',

        () => dialog.close('cancelar')

    );

    $('cancelarEntrega').addEventListener(

        'click',

        () => dialog.close('cancelar')

    );

    function confirmarEntregaVisual(orden) {

        $('confirmarFolio').textContent =

            'Orden #' + orden.orden_id;

        $('confirmarUbicacion').textContent =

            ubicacionOrden(orden);

        $('confirmarCliente').textContent =

            orden.cliente_nombre;

        $('confirmarCantidad').textContent =

            cantidadProductos(orden) +

            ' producto(s) a entregar';

        $('formConfirmarEntrega').reset();

        botonConfirmar.disabled = true;

        dialog.returnValue = 'cancelar';

        return new Promise(resolve => {

            dialog.addEventListener('close', () => {

                resolve(

                    dialog.returnValue === 'confirmar' &&

                    verificacion.checked

                );

            }, { once: true });

            dialog.showModal();

        });

    }

    // ==========================================
    // 13. REGISTRAR ENTREGA
    // ==========================================

    lista.addEventListener('click', async event => {

        const boton = event.target.closest(

            'button[data-orden]'

        );

        if (!boton || guardando || !conectado) {

            return;

        }

        const ordenId = Number(
            boton.dataset.orden
        );

        if (!idValido(ordenId)) return;

        const orden = entregas.find(

            item => Number(item.orden_id) === ordenId

        );

        if (!orden) return;

        guardando = true;

        limpiarMensaje();

        actualizarBotones();

        let solicitudEnviada = false;

        try {

            const confirmado = await confirmarEntregaVisual(

                orden

            );

            if (!confirmado) return;

            // Esperar cualquier consulta que ya estuviera
            // ejecutándose antes de confirmar.

            if (cargaActiva) {

                await cargaActiva;

            }

            if (!conectado) {

                throw new Error(

                    'Se perdió la conexión. Actualiza los pedidos antes de confirmar.'

                );

            }

            const sigueDisponible = entregas.some(

                item => Number(item.orden_id) === ordenId

            );

            if (!sigueDisponible) {

                throw new Error(

                    'Esta orden ya no está disponible para entrega.'

                );

            }

            const tarjeta = lista.querySelector(

                `[data-entrega="${ordenId}"]`

            );

            const botonActual = tarjeta?.querySelector(

                'button[data-orden]'

            );

            if (botonActual) {

                botonActual.textContent =

                    'Registrando entrega...';

            }

            solicitudEnviada = true;

            await solicitarJson(

                `/repartidor/ordenes/${ordenId}/entregar`,

                {

                    method: 'POST',

                    headers: {

                        'Content-Type': 'application/json'

                    },

                    body: JSON.stringify({})

                }

            );

            // La orden solamente desaparece después
            // de recibir una confirmación del servidor.

            entregas = entregas.filter(

                item => Number(item.orden_id) !== ordenId

            );

            firmaEntregas = JSON.stringify(entregas);

            pintarEntregas();

            mostrarMensaje(

                `La orden #${ordenId} fue entregada correctamente.`,

                true

            );

        } catch (error) {

            console.error(

                'Error al registrar entrega:',

                error

            );

            let mensaje = error.message;

            if (

                solicitudEnviada &&

                (!error.status || error.status >= 500)

            ) {

                mensaje =

                    'No se pudo confirmar el resultado de la entrega. ' +

                    'Comprueba el listado actualizado antes de repetir la operación.';

            }

            mostrarMensaje(mensaje);

        } finally {

            guardando = false;

            conectado = false;

            // Forzar el redibujado tras una operación
            // para restaurar los textos de los botones.

            firmaEntregas = null;

            actualizarBotones();

            // Consultar nuevamente MySQL antes de
            // permitir cualquier otra entrega.

            await cargarEntregas(true);

        }

    });

    // ==========================================
    // 14. ACTUALIZACIÓN MANUAL
    // ==========================================

    $('actualizarEntregas').addEventListener(

        'click',

        () => {

            limpiarMensaje();

            cargarEntregas(true);

        }

    );

    // ==========================================
    // 15. ACTUALIZACIÓN AUTOMÁTICA
    // ==========================================

    setInterval(() => {

        cargarEntregas();

    }, 5000);

    // Actualizar cronómetros sin consultar MySQL.

    setInterval(() => {

        if (!document.hidden) {

            actualizarCronometros();

        }

    }, 1000);

    document.addEventListener(

        'visibilitychange',

        () => {

            if (!document.hidden) {

                cargarEntregas(true);

                actualizarCronometros();

            }

        }

    );

    window.addEventListener('pageshow', event => {

        if (event.persisted) {

            conectado = false;

            actualizarBotones();

            cargarEntregas(true);

        }

    });

    // ==========================================
    // 16. PRIMERA CONSULTA
    // ==========================================

    actualizarBotones();

    cargarEntregas(true);

})();
