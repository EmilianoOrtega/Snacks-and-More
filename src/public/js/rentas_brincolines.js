
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const moneda = new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN'
    });

    const pesos = valor => moneda.format(Number(valor || 0));

    function normalizar(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function rutaValida(ruta) {
        return typeof ruta === 'string' &&
            ruta.startsWith('/img/') &&
            !ruta.includes('..') &&
            !ruta.includes('\\');
    }

    function elemento(etiqueta, clase, texto) {
        const nodo = document.createElement(etiqueta);

        if (clase) nodo.className = clase;
        if (texto !== undefined) nodo.textContent = texto;

        return nodo;
    }

    function leerImporte(input) {
        const partes = /^(\d{1,8})(?:\.(\d{1,2}))?$/
            .exec(input.value);

        if (!partes) return null;

        return Number(partes[1]) * 100 +
            Number((partes[2] || '').padEnd(2, '0'));
    }

    // ==========================================
    // MENSAJES E IMÁGENES
    // ==========================================

    document.querySelectorAll('[data-cerrar-aviso]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                boton.closest('.ev-alert').hidden = true;
            });
        });

    document.querySelectorAll(
        '.rt-foto img, .ev-foto-marco img, .rt-mini-foto img'
    ).forEach(img => {
        img.addEventListener('error', () => img.remove());

        if (img.complete && !img.naturalWidth) {
            img.remove();
        }
    });

    // ==========================================
    // FILTROS DEL LISTADO
    // ==========================================

    const buscar = $('buscarRenta');

    if (buscar) {
        const filtro = $('filtroRenta');
        const fecha = $('fechaFiltroRenta');

        const tarjetas = [
            ...document.querySelectorAll('[data-renta]')
        ];

        function filtrar() {
            let visibles = 0;

            const texto = normalizar(buscar.value);
            const estado = filtro.value;

            tarjetas.forEach(tarjeta => {
                let coincideEstado;

                if (estado === 'cerrada') {
                    coincideEstado =
                        tarjeta.dataset.cerrada === '1';

                } else if (estado === 'pendiente_financiero') {
                    coincideEstado =
                        ['finalizada', 'cancelada'].includes(
                            tarjeta.dataset.estado
                        ) &&
                        tarjeta.dataset.cerrada === '0';

                } else {
                    coincideEstado =
                        estado === 'todos' ||
                        tarjeta.dataset.estado === estado;
                }

                const visible =
                    normalizar(tarjeta.dataset.busqueda).includes(texto) &&
                    coincideEstado &&
                    (
                        !fecha.value ||
                        tarjeta.dataset.fecha === fecha.value
                    );

                tarjeta.hidden = !visible;

                if (visible) visibles++;
            });

            $('cantidadRentas').textContent = visibles;
            $('rentasVacio').hidden = visibles !== 0;
        }

        buscar.addEventListener('input', filtrar);
        filtro.addEventListener('change', filtrar);
        fecha.addEventListener('change', filtrar);

        $('limpiarFiltrosRenta').addEventListener('click', () => {
            buscar.value = '';
            filtro.value = 'todos';
            fecha.value = '';

            filtrar();
        });

        filtrar();
    }

    // ==========================================
    // REGISTRAR NUEVA RENTA
    // ==========================================

    const dialog = $('rentaDialog');
    const form = $('formRenta');

    if (dialog && form) {
        const inicio = $('inicioRenta');
        const fin = $('finRenta');
        const largo = $('largoRenta');
        const ancho = $('anchoRenta');
        const electricidad = $('electricidadRenta');

        const lista = $('unidadesDisponibles');
        const consultar = $('consultarBrincolines');
        const guardar = $('guardarRenta');

        let seleccionada = null;
        let consulta = null;
        let version = 0;
        let consultando = false;
        let guardando = false;

        function mostrarError(texto = '') {
            const error = $('errorRenta');

            error.textContent = texto;
            error.hidden = !texto;

            if (texto) {
                error.scrollIntoView({
                    behavior: 'smooth',
                    block: 'nearest'
                });
            }
        }

        function actualizarResumen() {
            const precio = Number(
                seleccionada?.precio_renta || 0
            );

            const garantia = Number(
                seleccionada?.deposito_garantia || 0
            );

            $('precioRenta').textContent = pesos(precio);
            $('garantiaRenta').textContent = pesos(garantia);
            $('totalRenta').textContent = pesos(precio + garantia);

            const aviso = $('unidadSeleccionada');

            aviso.hidden = !seleccionada;

            aviso.textContent = seleccionada
                ? `Unidad seleccionada: ${seleccionada.codigo} · ${seleccionada.nombre}`
                : '';

            guardar.disabled =
                guardando ||
                consultando ||
                !seleccionada;
        }

        function limpiarDisponibilidad() {
            version++;

            consulta?.abort();
            consulta = null;

            consultando = false;
            seleccionada = null;

            consultar.disabled = guardando;
            consultar.textContent =
                'Consultar brincolines disponibles';

            lista.replaceChildren(
                elemento(
                    'p',
                    'ev-nota',
                    'Consulta primero la disponibilidad.'
                )
            );

            $('mensajeDisponibilidadRenta').textContent =
                'Completa el horario y los requisitos de instalación.';

            actualizarResumen();
        }

        [inicio, fin, largo, ancho].forEach(input => {
            input.addEventListener('input', limpiarDisponibilidad);
        });

        electricidad.addEventListener(
            'change', limpiarDisponibilidad
        );

        // Crear una tarjeta de selección sin insertar HTML
        // procedente de la base de datos.
        function crearTarjeta(unidad) {
            const tarjeta = elemento(
                'label', 'ev-opcion rt-opcion-brin'
            );

            const radio = document.createElement('input');

            radio.type = 'radio';
            radio.name = 'brincolin_id';
            radio.value = String(unidad.id);
            radio.required = true;

            tarjeta.appendChild(radio);

            const marco = elemento('div', 'ev-foto-marco');

            marco.appendChild(
                elemento('span', '', 'Sin fotografía')
            );

            if (rutaValida(unidad.imagen)) {
                const img = document.createElement('img');

                img.alt = unidad.nombre;
                img.loading = 'lazy';

                img.addEventListener(
                    'error', () => img.remove()
                );

                img.src = unidad.imagen;

                marco.appendChild(img);
            }

            tarjeta.appendChild(marco);

            tarjeta.appendChild(
                elemento('h4', '', unidad.nombre)
            );

            tarjeta.appendChild(
                elemento(
                    'p', '',
                    `${unidad.codigo} · ${unidad.tipo}`
                )
            );

            tarjeta.appendChild(
                elemento(
                    'p', '',
                    `Dimensiones: ${unidad.largo_m} × ${unidad.ancho_m} × ${unidad.alto_m} m`
                )
            );

            tarjeta.appendChild(
                elemento(
                    'p', '',
                    `Espacio mínimo: ${unidad.espacio_minimo_largo_m} × ${unidad.espacio_minimo_ancho_m} m`
                )
            );

            tarjeta.appendChild(
                elemento(
                    'p', '',
                    Number(unidad.requiere_electricidad) === 1
                        ? 'Requiere electricidad'
                        : 'No requiere electricidad'
                )
            );

            tarjeta.appendChild(
                elemento(
                    'strong',
                    'rt-precio-opcion',
                    pesos(unidad.precio_renta)
                )
            );

            tarjeta.appendChild(
                elemento(
                    'p',
                    'rt-garantia-opcion',
                    `Garantía: ${pesos(unidad.deposito_garantia)}`
                )
            );

            radio.addEventListener('change', () => {
                if (!radio.checked) return;

                seleccionada = unidad;

                actualizarResumen();
            });

            return tarjeta;
        }

        // Consultar inventario disponible
        consultar.addEventListener('click', async () => {
            if (guardando || consultando) return;

            mostrarError('');

            if (
                [inicio, fin, largo, ancho]
                    .some(input => !input.reportValidity())
            ) {
                return;
            }

            if (fin.value <= inicio.value) {
                mostrarError(
                    'La finalización debe ser posterior al inicio.'
                );
                return;
            }

            limpiarDisponibilidad();

            const actual = ++version;
            const controller = new AbortController();

            consulta = controller;
            consultando = true;

            consultar.disabled = true;
            consultar.textContent = 'Consultando...';

            actualizarResumen();

            const parametros = new URLSearchParams({
                inicio: inicio.value,
                fin: fin.value,
                largo: largo.value,
                ancho: ancho.value,
                electricidad: electricidad.checked ? '1' : '0'
            });

            try {
                const respuesta = await fetch(
                    '/caja/brincolines/disponibilidad?' +
                    parametros.toString(),
                    {
                        credentials: 'same-origin',
                        cache: 'no-store',
                        headers: {
                            Accept: 'application/json'
                        },
                        signal: controller.signal
                    }
                );

                if (actual !== version) return;

                const tipo =
                    respuesta.headers.get('content-type') || '';

                if (!tipo.includes('application/json')) {
                    throw new Error(
                        'No se pudo consultar. Comprueba tu sesión.'
                    );
                }

                const datos = await respuesta.json();

                if (actual !== version) return;

                if (!respuesta.ok || !datos.ok) {
                    throw new Error(
                        datos.error ||
                        'No se pudo consultar el inventario.'
                    );
                }

                lista.replaceChildren();

                const unidades = datos.disponibles || [];

                if (!unidades.length) {
                    lista.appendChild(
                        elemento(
                            'p',
                            'ev-nota',
                            'No hay unidades compatibles y disponibles. Revisa el horario, espacio y electricidad.'
                        )
                    );
                } else {
                    unidades.forEach(unidad => {
                        lista.appendChild(
                            crearTarjeta(unidad)
                        );
                    });
                }

                $('mensajeDisponibilidadRenta').textContent =
                    `${unidades.length} unidad(es) compatibles disponibles.`;

            } catch (error) {
                if (
                    error.name !== 'AbortError' &&
                    actual === version
                ) {
                    mostrarError(error.message);
                }

            } finally {
                if (actual === version) {
                    consultando = false;
                    consulta = null;

                    consultar.disabled = false;
                    consultar.textContent =
                        'Consultar brincolines disponibles';

                    actualizarResumen();
                }
            }
        });

        // Abrir ventana
        $('nuevaRenta').addEventListener('click', () => {
            if (guardando) return;

            form.reset();

            mostrarError('');
            limpiarDisponibilidad();

            dialog.showModal();
            dialog.scrollTop = 0;
        });

        document.querySelectorAll('[data-cerrar-renta]')
            .forEach(boton => {
                boton.addEventListener('click', () => {
                    if (!guardando) dialog.close();
                });
            });

        dialog.addEventListener('cancel', event => {
            if (guardando) event.preventDefault();
        });

        dialog.addEventListener('close', limpiarDisponibilidad);

        // Registrar renta
        form.addEventListener('submit', async event => {
            event.preventDefault();

            if (
                guardando ||
                consultando ||
                !form.reportValidity()
            ) {
                return;
            }

            if (
                !seleccionada ||
                !form.querySelector(
                    'input[name="brincolin_id"]:checked'
                )
            ) {
                mostrarError(
                    'Selecciona una unidad disponible.'
                );
                return;
            }

            const datos = new URLSearchParams(
                new FormData(form)
            );

            const controles = [...form.elements]
                .filter(control => !control.disabled);

            guardando = true;

            controles.forEach(control => {
                control.disabled = true;
            });

            guardar.textContent = 'Registrando...';
            mostrarError('');

            try {
                const respuesta = await fetch(form.action, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        Accept: 'application/json'
                    },
                    body: datos
                });

                const tipo =
                    respuesta.headers.get('content-type') || '';

                if (!tipo.includes('application/json')) {
                    throw new Error(
                        'No se pudo registrar. Comprueba tu sesión.'
                    );
                }

                const resultado = await respuesta.json();

                if (!respuesta.ok || !resultado.ok) {
                    throw new Error(
                        resultado.error ||
                        'No se pudo registrar la renta.'
                    );
                }

                window.location.assign(
                    '/caja/brincolines?ok=' +
                    encodeURIComponent(resultado.mensaje)
                );

            } catch (error) {
                guardando = false;

                controles.forEach(control => {
                    control.disabled = false;
                });

                guardar.textContent = 'Registrar renta';

                mostrarError(error.message);
                actualizarResumen();
            }
        });
    }

    // ==========================================
    // INSPECCIÓN DE RECEPCIÓN
    // ==========================================

    const formRecepcion = $('formRecepcion');

    if (formRecepcion) {
        const noInstalado = $('noInstalado');
        const danos = $('danosDetectados');
        const observaciones = $('observacionesRecepcion');

        function actualizarRevision() {
            observaciones.required =
                noInstalado.checked || danos.checked;
        }

        noInstalado.addEventListener(
            'change', actualizarRevision
        );

        danos.addEventListener(
            'change', actualizarRevision
        );

        actualizarRevision();
    }

    // ==========================================
    // RESOLUCIÓN DE GARANTÍA
    // ==========================================

    const garantiaForm = $('formGarantiaRenta');

    if (garantiaForm) {
        const garantia = Number(
            garantiaForm.dataset.garantia
        );

        const retenido = $('retencionRenta');
        const cargo = $('cargoRenta');
        const motivo = $('motivoGarantiaRenta');
        const boton = garantiaForm.querySelector(
            'button[type="submit"]'
        );

        function calcularGarantia() {
            const retencion = leerImporte(retenido);
            const adicional = leerImporte(cargo);

            const valido =
                retencion !== null &&
                adicional !== null &&
                retencion <= garantia;

            $('garantiaPorDevolver').textContent = valido
                ? pesos((garantia - retencion) / 100)
                : 'Importe inválido';

            motivo.required =
                (retencion || 0) > 0 ||
                (adicional || 0) > 0;

            boton.disabled = !valido;

            return valido;
        }

        retenido.addEventListener('input', calcularGarantia);
        cargo.addEventListener('input', calcularGarantia);

        garantiaForm.addEventListener('submit', event => {
            if (!calcularGarantia()) {
                event.preventDefault();
            }
        });

        calcularGarantia();
    }

    // ==========================================
    // LÍMITES DE COBROS Y DEVOLUCIONES
    // ==========================================

    document.querySelectorAll('form[data-limite-importe]')
        .forEach(formulario => {
            const selector = formulario.querySelector(
                '[data-selector-importe]'
            );

            const importe = formulario.querySelector(
                '[data-input-importe]'
            );

            const saldo = formulario.querySelector(
                '[data-saldo-importe]'
            );

            const boton = formulario.querySelector(
                'button[type="submit"]'
            );

            // Si el servidor indicó que no hay turno abierto,
            // JavaScript no debe habilitar el botón.
            const bloqueadoPorTurno = boton.disabled;

            function maximo() {
                return Number(
                    selector.selectedOptions[0]?.dataset.max || 0
                );
            }

            function actualizarLimite() {
                const limite = maximo();

                importe.value = '';
                importe.setCustomValidity('');

                importe.disabled = limite <= 0;

                if (limite > 0) {
                    importe.max = (limite / 100).toFixed(2);

                    saldo.textContent =
                        `Importe máximo: ${pesos(limite / 100)}`;

                } else {
                    importe.removeAttribute('max');

                    saldo.textContent =
                        'Selecciona primero una opción.';
                }

                boton.disabled =
                    bloqueadoPorTurno || limite <= 0;
            }

            selector.addEventListener(
                'change', actualizarLimite
            );

            formulario.addEventListener('submit', event => {
                const cantidad = leerImporte(importe);

                if (
                    bloqueadoPorTurno ||
                    cantidad === null ||
                    cantidad <= 0 ||
                    cantidad > maximo()
                ) {
                    event.preventDefault();

                    window.alert(
                        'Comprueba el turno y el importe permitido.'
                    );
                }
            });

            actualizarLimite();
        });

    // ==========================================
    // CONFIRMACIONES Y ENVÍOS DOBLES
    // ==========================================

    document.querySelectorAll('form[data-confirmar]')
        .forEach(formulario => {
            formulario.addEventListener('submit', event => {
                if (event.defaultPrevented) return;

                if (!window.confirm(
                    formulario.dataset.confirmar
                )) {
                    event.preventDefault();
                }
            });
        });

    document.querySelectorAll('form')
        .forEach(formulario => {
            if (formulario === form) return;

            formulario.addEventListener('submit', event => {
                if (event.defaultPrevented) return;

                if (formulario.dataset.enviando === '1') {
                    event.preventDefault();
                    return;
                }

                formulario.dataset.enviando = '1';

                formulario.querySelectorAll(
                    'button[type="submit"]'
                ).forEach(boton => {
                    if (!boton.disabled) {
                        boton.dataset.bloqueoEnvio = '1';
                        boton.disabled = true;
                    }
                });
            });
        });

    window.addEventListener('pageshow', event => {
        if (event.persisted) {
            window.location.reload();
        }
    });

    // Limpiar mensajes de la URL.
    const url = new URL(window.location.href);

    if (
        url.searchParams.has('ok') ||
        url.searchParams.has('error')
    ) {
        url.searchParams.delete('ok');
        url.searchParams.delete('error');

        window.history.replaceState(
            null, '', url.pathname + url.search
        );
    }

})();
