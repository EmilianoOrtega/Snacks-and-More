
// ==========================================
// SNACKS & MORE
// DASHBOARD — INTERACCIONES
// ==========================================

document.addEventListener('DOMContentLoaded', () => {

    // ======================================
    // MENÚ LATERAL RESPONSIVE
    // ======================================

    const menuToggle =
        document.getElementById('menuToggle');

    const menuClose =
        document.getElementById('sidebarClose');

    const backdrop =
        document.getElementById('sidebarBackdrop');

    const sidebar =
        document.getElementById('sidebar');

    function cambiarMenu(abierto) {
        document.body.classList.toggle(
            'sidebar-open',
            abierto
        );

        if (menuToggle) {
            menuToggle.setAttribute(
                'aria-expanded',
                String(abierto)
            );
        }

        if (backdrop) {
            backdrop.tabIndex = abierto ? 0 : -1;
        }

        if (abierto && menuClose) {
            menuClose.focus();
        }

        if (!abierto && menuToggle) {
            menuToggle.focus();
        }
    }

    menuToggle?.addEventListener('click', () => {
        const abierto = document.body.classList.contains(
            'sidebar-open'
        );

        cambiarMenu(!abierto);
    });

    menuClose?.addEventListener('click', () => {
        cambiarMenu(false);
    });

    backdrop?.addEventListener('click', () => {
        cambiarMenu(false);
    });

    document.addEventListener('keydown', event => {
        if (
            event.key === 'Escape' &&
            document.body.classList.contains('sidebar-open')
        ) {
            cambiarMenu(false);
        }
    });

    sidebar?.querySelectorAll('a').forEach(enlace => {
        enlace.addEventListener('click', () => {
            document.body.classList.remove('sidebar-open');
        });
    });

    window.addEventListener('resize', () => {
        if (
            window.innerWidth > 980 &&
            document.body.classList.contains('sidebar-open')
        ) {
            document.body.classList.remove('sidebar-open');

            menuToggle?.setAttribute(
                'aria-expanded',
                'false'
            );
        }
    });

    // ======================================
    // FILTROS DE INDICADORES
    // ======================================

    const form = document.getElementById(
        'dashboardFilter'
    );

    // No se ejecuta en los paneles de otros roles.
    if (!form) return;

    const tipoInput =
        document.getElementById('tipoPeriodo');

    const fechaInput =
        document.getElementById('fechaDashboard');

    const consultarBoton =
        document.getElementById('consultarDashboard');

    const estado =
        document.getElementById('dashboardStatus');

    const periodos = [
        ...document.querySelectorAll(
            '[data-periodo]'
        )
    ];

    const campos = {
        pedidos: document.getElementById('totalPedidos'),
        salones: document.getElementById('totalSalones'),
        brincolines: document.getElementById('totalBrincolines')
    };

    const formateador = new Intl.NumberFormat('es-MX');

    let consultaActual = null;

    function mensaje(texto, error = false) {
        if (!estado) return;

        estado.textContent = texto;

        estado.classList.toggle(
            'has-error',
            error
        );
    }

    function actualizarTarjetas(indicadores) {
        for (const [clave, elemento] of Object.entries(campos)) {
            if (!elemento) continue;

            const cantidad = Number(
                indicadores[clave]
            );

            elemento.textContent =
                Number.isSafeInteger(cantidad) &&
                cantidad >= 0
                    ? formateador.format(cantidad)
                    : '—';
        }
    }


function seleccionarPeriodo(tipo) {
    if (!['dia', 'mes'].includes(tipo)) {
        return;
    }

    const anterior = tipoInput.value;

    if (anterior !== tipo) {
        const fechaAnterior = fechaInput.value;

        if (tipo === 'mes') {
            fechaInput.type = 'month';
            fechaInput.value = fechaAnterior.slice(0, 7);

        } else {
            const mes = fechaAnterior.slice(0, 7);
            fechaInput.type = 'date';
            fechaInput.value = mes + '-01';
        }

        tipoInput.value = tipo;
    }

    periodos.forEach(boton => {
        const activo = boton.dataset.periodo === tipo;

        boton.classList.toggle('is-active', activo);

        boton.setAttribute(
            'aria-pressed',
            String(activo)
        );
    });
}


    // ======================================
    // CONSULTAR DATOS SIN RECARGAR
    // ======================================

    async function consultarIndicadores() {
        if (!form.reportValidity()) return;

        // Cancelar cualquier consulta anterior
        // para que los resultados no se crucen.
        if (consultaActual) {
            consultaActual.abort();
        }

        const controlador = new AbortController();
        consultaActual = controlador;

        consultarBoton.disabled = true;
        consultarBoton.setAttribute(
            'aria-busy',
            'true'
        );

        mensaje('Consultando información...');

        const parametros = new URLSearchParams({
            tipo: tipoInput.value,
            fecha: fechaInput.value
        });

        const endpoint =
            form.dataset.endpoint +
            '?' +
            parametros.toString();

        try {
            const respuesta = await fetch(endpoint, {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store',
                signal: controlador.signal,
                headers: {
                    Accept: 'application/json'
                }
            });

            if (!respuesta.ok) {
                throw new Error(
                    'No se pudieron consultar los datos.'
                );
            }

            const datos = await respuesta.json();

            if (!datos.ok || !datos.indicadores) {
                throw new Error(
                    datos.error ||
                    'La respuesta no fue válida.'
                );
            }

            actualizarTarjetas(datos.indicadores);

            mensaje('');

            // Conservar el filtro al actualizar
            // o compartir la dirección de la página.
            window.history.replaceState(
                null,
                '',
                '/?' + parametros.toString()
            );

        } catch (error) {
            if (error.name !== 'AbortError') {
                mensaje(
                    'No fue posible actualizar los indicadores. ' +
                    'Intenta nuevamente.',
                    true
                );
            }

        } finally {
            if (consultaActual === controlador) {
                consultaActual = null;
                consultarBoton.disabled = false;

                consultarBoton.removeAttribute(
                    'aria-busy'
                );
            }
        }
    }

    // ======================================
    // EVENTOS DEL FILTRO
    // ======================================

    periodos.forEach(boton => {
        boton.addEventListener('click', () => {
            seleccionarPeriodo(boton.dataset.periodo);
            consultarIndicadores();
        });
    });

    fechaInput.addEventListener('change', () => {
        consultarIndicadores();
    });

    form.addEventListener('submit', event => {
        event.preventDefault();
        consultarIndicadores();
    });

    // Estado inicial.
    seleccionarPeriodo(tipoInput.value);

});
