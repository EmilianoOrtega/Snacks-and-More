
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const dialog = $('reservaDialog');
    const form = $('formReservacion');

    if (!dialog || !form) return;

    const campo = nombre => form.elements.namedItem(nombre);

    const listaSalones = $('salonesDisponibles');
    const listaBrincolines = $('brincolinesDisponibles');
    const botonConsultar = $('consultarDisponibilidad');
    const botonGuardar = $('guardarReservacion');

    const moneda = new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN'
    });

    const tarjetas = [
        ...document.querySelectorAll('.ev-reserva')
    ];

    let salones = [];
    let brincolines = [];
    let salonActual = null;
    let disponibilidadConsultada = false;
    let guardando = false;
    let consultando = false;
    let consultaActual = null;
    let versionConsulta = 0;

    // ==========================================
    // FUNCIONES GENERALES
    // ==========================================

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

    function crearElemento(etiqueta, clase, texto) {
        const elemento = document.createElement(etiqueta);

        if (clase) elemento.className = clase;
        if (texto !== undefined) elemento.textContent = texto;

        return elemento;
    }

    function mensajeLista(contenedor, texto) {
        contenedor.replaceChildren(
            crearElemento('p', 'ev-nota', texto)
        );
    }

    function mostrarError(texto = '') {
        const elemento = $('errorReserva');

        elemento.textContent = texto;
        elemento.hidden = !texto;

        if (texto) {
            elemento.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest'
            });
        }
    }

    // ==========================================
    // FILTROS DEL LISTADO
    // ==========================================

    function filtrarReservaciones() {
        const busqueda = normalizar($('buscarReserva').value);
        const estado = $('filtroEstado').value;
        const fecha = $('filtroFecha').value;

        let visibles = 0;

        tarjetas.forEach(tarjeta => {
            const visible =
                normalizar(tarjeta.dataset.busqueda).includes(busqueda) &&
                (
                    estado === 'todos' ||
                    tarjeta.dataset.estado === estado
                ) &&
                (
                    !fecha ||
                    tarjeta.dataset.fecha === fecha
                );

            tarjeta.hidden = !visible;

            if (visible) visibles++;
        });

        $('cantidadVisible').textContent = visibles;
        $('reservacionesVacio').hidden = visibles !== 0;
    }

    $('buscarReserva').addEventListener(
        'input', filtrarReservaciones
    );

    $('filtroEstado').addEventListener(
        'change', filtrarReservaciones
    );

    $('filtroFecha').addEventListener(
        'change', filtrarReservaciones
    );

    $('limpiarFiltros').addEventListener('click', () => {
        $('buscarReserva').value = '';
        $('filtroEstado').value = 'todos';
        $('filtroFecha').value = '';

        filtrarReservaciones();
    });

    document.querySelectorAll('.ev-foto-marco img')
        .forEach(img => {
            img.addEventListener('error', () => img.remove());

            if (img.complete && !img.naturalWidth) {
                img.remove();
            }
        });

    // ==========================================
    // CONSULTAR SELECCIONES
    // ==========================================

    function paqueteActual() {
        return form.querySelector(
            'input[name="paquete_id"]:checked'
        );
    }

    function unidadesSeleccionadas() {
        return [...form.querySelectorAll(
            'input[name="brincolines_ids"]:checked'
        )];
    }

    function actualizarControles() {
        const cantidad = unidadesSeleccionadas().length;
        const maximo = Number(
            salonActual?.brincolines_incluidos || 0
        );

        $('contadorBrincolines').textContent =
            `${cantidad} de ${maximo} seleccionados`;

        botonGuardar.disabled =
            guardando ||
            consultando ||
            !disponibilidadConsultada ||
            !salonActual ||
            !paqueteActual() ||
            cantidad < 1 ||
            cantidad > maximo;
    }

    function actualizarPrecio() {
        const renta = Number(salonActual?.precio_renta || 0);

        const paquete = paqueteActual();
        const conAlimentos =
            Number(paquete?.dataset.alimentos || 0) === 1;

        const alimentos = conAlimentos
            ? Number(paquete.dataset.precio)
            : 0;

        $('resumenRenta').textContent = moneda.format(renta);
        $('resumenAlimentos').textContent = moneda.format(alimentos);

        $('resumenTotal').textContent =
            moneda.format(renta + alimentos);

        const hora = $('horaAlimentos');

        $('campoEntregaAlimentos').hidden = !conAlimentos;

        hora.disabled = !conAlimentos;
        hora.required = conAlimentos;

        if (!conAlimentos) {
            hora.value = '';
        } else {
            hora.min = $('inicio').value;
            hora.max = $('fin').value;
        }

        actualizarControles();
    }

    form.querySelectorAll('input[name="paquete_id"]')
        .forEach(input => {
            input.addEventListener('change', actualizarPrecio);
        });

    // ==========================================
    // FOTOGRAFÍAS Y OPCIONES
    // ==========================================

    function crearFoto(ruta, nombre, esBrincolin = false) {
        const marco = crearElemento('div', 'ev-foto-marco');

        marco.appendChild(
            crearElemento('span', '', 'Sin fotografía')
        );

        if (rutaValida(ruta)) {
            const img = document.createElement('img');

            img.alt = nombre;
            img.loading = 'lazy';

            if (esBrincolin) {
                img.style.objectFit = 'contain';
            }

            img.addEventListener('error', () => img.remove());
            img.src = ruta;

            marco.appendChild(img);
        }

        return marco;
    }

    function crearOpcion(datos, esSalon) {
        const label = crearElemento('label', 'ev-opcion');
        const input = document.createElement('input');

        input.type = esSalon ? 'radio' : 'checkbox';
        input.name = esSalon ? 'salon_id' : 'brincolines_ids';
        input.value = String(datos.id);

        if (esSalon) input.required = true;

        label.appendChild(input);

        label.appendChild(
            crearFoto(
                datos.imagen,
                datos.nombre,
                !esSalon
            )
        );

        label.appendChild(
            crearElemento('h4', '', datos.nombre)
        );

        if (esSalon) {
            label.appendChild(
                crearElemento(
                    'p', '',
                    `${datos.capacidad_maxima} personas · ${datos.tamano}`
                )
            );

            label.appendChild(
                crearElemento(
                    'p', '',
                    `Capacidad: ${datos.brincolines_incluidos} brincolín(es)`
                )
            );

            label.appendChild(
                crearElemento(
                    'strong', '',
                    moneda.format(Number(datos.precio_renta))
                )
            );
        } else {
            label.appendChild(
                crearElemento(
                    'p', '',
                    `${datos.codigo} · ${datos.tipo}`
                )
            );

            label.appendChild(
                crearElemento(
                    'p', '',
                    `Medidas: ${datos.largo_m} × ${datos.ancho_m} × ${datos.alto_m} m`
                )
            );

            label.appendChild(
                crearElemento(
                    'p', '',
                    `Espacio requerido: ${datos.espacio_minimo_largo_m} × ${datos.espacio_minimo_ancho_m} m`
                )
            );

            label.appendChild(
                crearElemento(
                    'p', '',
                    Number(datos.requiere_electricidad) === 1
                        ? 'Requiere electricidad'
                        : 'No requiere electricidad'
                )
            );

            label.appendChild(
                crearElemento('strong', '', 'Incluido en la renta')
            );
        }

        return { label, input };
    }

    // ==========================================
    // MOSTRAR INVENTARIO DISPONIBLE
    // ==========================================

    function renderizarBrincolines() {
        listaBrincolines.replaceChildren();

        if (!salonActual) {
            mensajeLista(
                listaBrincolines,
                'Selecciona primero un salón.'
            );

            actualizarControles();
            return;
        }

        if (!brincolines.length) {
            mensajeLista(
                listaBrincolines,
                'No hay unidades disponibles en el horario seleccionado.'
            );

            actualizarControles();
            return;
        }

        brincolines.forEach(b => {
            const { label, input } = crearOpcion(b, false);

            input.addEventListener('change', () => {
                const maximo =
                    Number(salonActual.brincolines_incluidos);

                if (unidadesSeleccionadas().length > maximo) {
                    input.checked = false;
                }

                const limiteAlcanzado =
                    unidadesSeleccionadas().length >= maximo;

                form.querySelectorAll(
                    'input[name="brincolines_ids"]'
                ).forEach(opcion => {
                    opcion.disabled =
                        limiteAlcanzado && !opcion.checked;
                });

                actualizarControles();
            });

            listaBrincolines.appendChild(label);
        });

        actualizarControles();
    }

    function renderizarSalones() {
        listaSalones.replaceChildren();

        if (!salones.length) {
            mensajeLista(
                listaSalones,
                'No hay salones disponibles para ese horario y número de personas.'
            );

            return;
        }

        salones.forEach(salon => {
            const { label, input } = crearOpcion(salon, true);

            input.addEventListener('change', () => {
                salonActual = salon;

                renderizarBrincolines();
                actualizarPrecio();
            });

            listaSalones.appendChild(label);
        });
    }

    // ==========================================
    // LIMPIAR DISPONIBILIDAD DESACTUALIZADA
    // ==========================================

    function invalidarDisponibilidad() {
        versionConsulta++;

        consultaActual?.abort();
        consultaActual = null;

        salones = [];
        brincolines = [];
        salonActual = null;

        disponibilidadConsultada = false;
        consultando = false;

        botonConsultar.disabled = guardando;
        botonConsultar.textContent = 'Consultar disponibilidad';

        mensajeLista(
            listaSalones,
            'Consulta primero la disponibilidad.'
        );

        mensajeLista(
            listaBrincolines,
            'Selecciona primero un salón.'
        );

        $('mensajeDisponibilidad').textContent =
            'Consulta la disponibilidad del horario indicado.';

        actualizarPrecio();
    }

    [
        $('inicio'),
        $('fin'),
        $('cantidadPersonas')
    ].forEach(input => {
        input.addEventListener('input', invalidarDisponibilidad);
    });

    // ==========================================
    // CONSULTA DE HORARIOS
    // ==========================================

    botonConsultar.addEventListener('click', async () => {
        if (guardando || consultando) return;

        mostrarError('');

        const campos = [
            $('inicio'),
            $('fin'),
            $('cantidadPersonas')
        ];

        if (campos.some(input => !input.reportValidity())) {
            return;
        }

        if ($('fin').value <= $('inicio').value) {
            mostrarError(
                'La finalización debe ser posterior al inicio.'
            );
            return;
        }

        invalidarDisponibilidad();

        const version = ++versionConsulta;
        const controller = new AbortController();

        consultaActual = controller;
        consultando = true;

        botonConsultar.disabled = true;
        botonConsultar.textContent = 'Consultando...';

        actualizarControles();

        const parametros = new URLSearchParams({
            inicio: $('inicio').value,
            fin: $('fin').value,
            cantidad_personas: $('cantidadPersonas').value
        });

        try {
            const respuesta = await fetch(
                '/caja/eventos/disponibilidad?' + parametros,
                {
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { Accept: 'application/json' },
                    signal: controller.signal
                }
            );

            if (version !== versionConsulta) return;

            const contenido =
                respuesta.headers.get('content-type') || '';

            if (!contenido.includes('application/json')) {
                throw new Error(
                    'No se pudo consultar. Comprueba tu sesión.'
                );
            }

            const datos = await respuesta.json();

            if (version !== versionConsulta) return;

            if (!respuesta.ok || !datos.ok) {
                throw new Error(datos.error);
            }

            salones = datos.salones || [];
            brincolines = datos.brincolines || [];

            disponibilidadConsultada = true;

            renderizarSalones();

            $('mensajeDisponibilidad').textContent =
                `${salones.length} salón(es) y ` +
                `${brincolines.length} brincolín(es) disponibles.`;

        } catch (error) {
            if (
                error.name !== 'AbortError' &&
                version === versionConsulta
            ) {
                mostrarError(error.message);
            }

        } finally {
            if (version === versionConsulta) {
                consultando = false;
                consultaActual = null;
                botonConsultar.disabled = false;
                botonConsultar.textContent = 'Consultar disponibilidad';

                actualizarControles();
            }
        }
    });

    // ==========================================
    // ABRIR Y CERRAR FORMULARIO
    // ==========================================

    $('nuevaReservacion').addEventListener('click', () => {
        if (guardando) return;

        form.reset();
        mostrarError('');
        invalidarDisponibilidad();

        dialog.showModal();
        dialog.scrollTop = 0;
    });

    document.querySelectorAll('[data-cerrar-reserva]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (!guardando) dialog.close();
            });
        });

    dialog.addEventListener('cancel', event => {
        if (guardando) event.preventDefault();
    });

    dialog.addEventListener('close', () => {
        invalidarDisponibilidad();
    });

    // ==========================================
    // GUARDAR RESERVACIÓN
    // ==========================================

    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (guardando || !form.reportValidity()) return;

        const unidades = unidadesSeleccionadas();
        const maximo = Number(
            salonActual?.brincolines_incluidos || 0
        );

        if (
            !disponibilidadConsultada ||
            !salonActual ||
            unidades.length < 1 ||
            unidades.length > maximo
        ) {
            mostrarError(
                'Selecciona un salón y las unidades disponibles.'
            );
            return;
        }

        // El precio de alimentos NO se envía.
        // El servidor lo obtiene directamente de MySQL.
        const datos = new URLSearchParams(new FormData(form));

        guardando = true;
        botonGuardar.disabled = true;
        botonConsultar.disabled = true;

        botonGuardar.textContent = 'Registrando...';
        mostrarError('');

        // Impedir cambios durante la petición.
        const controles = [...form.elements].filter(
            elemento => !elemento.disabled
        );

        controles.forEach(elemento => {
            elemento.disabled = true;
        });

        try {
            const respuesta = await fetch(form.action, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
                body: datos
            });

            const contenido =
                respuesta.headers.get('content-type') || '';

            if (!contenido.includes('application/json')) {
                throw new Error(
                    'No se pudo registrar. Comprueba tu sesión.'
                );
            }

            const resultado = await respuesta.json();

            if (!respuesta.ok || !resultado.ok) {
                throw new Error(
                    resultado.error ||
                    'No se pudo registrar la reservación.'
                );
            }

            window.location.assign(
                '/caja/eventos?ok=' +
                encodeURIComponent(resultado.mensaje)
            );

        } catch (error) {
            guardando = false;

            controles.forEach(elemento => {
                elemento.disabled = false;
            });

            botonGuardar.textContent = 'Registrar reservación';
            botonConsultar.disabled = false;

            mostrarError(error.message);
            actualizarPrecio();
        }
    });

    // ==========================================
    // ESTADO INICIAL
    // ==========================================

    $('cerrarAviso')?.addEventListener('click', event => {
        event.currentTarget.closest('.ev-alert').hidden = true;
    });

    actualizarPrecio();
    filtrarReservaciones();

    const url = new URL(window.location.href);

    if (url.searchParams.has('ok') ||
        url.searchParams.has('error')) {

        url.searchParams.delete('ok');
        url.searchParams.delete('error');

        window.history.replaceState(
            null, '', url.pathname + url.search
        );
    }

})();
