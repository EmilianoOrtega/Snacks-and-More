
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

    function leerCentavos(valor) {
        const partes = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/
            .exec(String(valor ?? '').trim());

        if (!partes) return null;

        const cantidad =
            Number(partes[2]) * 100 +
            Number((partes[3] || '').padEnd(2, '0'));

        return partes[1] === '-'
            ? -cantidad
            : cantidad;
    }

    // ==========================================
    // CERRAR AVISOS
    // ==========================================

    document.querySelectorAll('[data-cerrar-aviso]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                const aviso = boton.closest('.ev-alert');

                if (aviso) {
                    aviso.hidden = true;
                }
            });
        });

    // ==========================================
    // VENTANA DE CIERRE
    // ==========================================

    const dialog = $('cierreCajaDialog');
    const abrir = $('abrirCierreCaja');
    const formCerrar = $('formCerrarCaja');

    if (dialog && abrir && formCerrar) {

        const importes = [
            ...formCerrar.querySelectorAll('[data-declarado]')
        ];

        const totalDeclarado = $('totalDeclarado');

        function actualizarTotal() {

            let total = 0;
            let completo = true;

            for (const input of importes) {

                const cantidad = leerCentavos(input.value);

                if (
                    cantidad === null ||
                    !input.validity.valid
                ) {
                    completo = false;
                    continue;
                }

                total += cantidad;
            }

            // Solo sumar importes escritos por el empleado.
            // No se consulta ningún saldo esperado.
            totalDeclarado.textContent = completo
                ? pesos(total / 100)
                : '—';
        }

        abrir.addEventListener('click', () => {

            if (formCerrar.dataset.enviando === '1') {
                return;
            }

            actualizarTotal();

            dialog.showModal();
            dialog.scrollTop = 0;
        });

        dialog.querySelectorAll('[data-cerrar-dialog]')
            .forEach(boton => {

                boton.addEventListener('click', () => {

                    if (formCerrar.dataset.enviando !== '1') {
                        dialog.close();
                    }

                });
            });

        dialog.addEventListener('cancel', event => {

            if (formCerrar.dataset.enviando === '1') {
                event.preventDefault();
            }

        });

        importes.forEach(input => {

            input.addEventListener(
                'input',
                actualizarTotal
            );

        });

        formCerrar.addEventListener('submit', event => {

            const valoresValidos = importes.every(input =>
                leerCentavos(input.value) !== null &&
                input.validity.valid
            );

            if (!valoresValidos) {
                event.preventDefault();

                window.alert(
                    'Captura correctamente los tres importes del cierre.'
                );

                return;
            }

            actualizarTotal();
        });

        actualizarTotal();
    }

    // ==========================================
    // FILTROS DE CORTES
    // ==========================================

    const buscarCorte = $('buscarCorte');

    if (buscarCorte) {

        const empleado = $('empleadoCorte');
        const estado = $('estadoCorte');
        const fecha = $('fechaCorte');

        const tarjetas = [
            ...document.querySelectorAll('[data-corte]')
        ];

        function filtrarCortes() {

            const texto = normalizar(buscarCorte.value);

            let visibles = 0;

            tarjetas.forEach(tarjeta => {

                const coincideTexto = normalizar(
                    tarjeta.dataset.busqueda
                ).includes(texto);

                const coincideEmpleado =
                    empleado.value === 'todos' ||
                    tarjeta.dataset.empleado === empleado.value;

                const coincideEstado =
                    estado.value === 'todos' ||
                    tarjeta.dataset.estado === estado.value;

                const coincideFecha =
                    !fecha.value ||
                    tarjeta.dataset.fecha === fecha.value;

                const visible =
                    coincideTexto &&
                    coincideEmpleado &&
                    coincideEstado &&
                    coincideFecha;

                tarjeta.hidden = !visible;

                if (visible) visibles++;
            });

            $('cantidadCortes').textContent = visibles;

            $('cortesVacio').hidden = visibles !== 0;
        }

        buscarCorte.addEventListener('input', filtrarCortes);

        [empleado, estado, fecha].forEach(input => {

            input.addEventListener(
                'change',
                filtrarCortes
            );

        });

        $('limpiarCortes').addEventListener('click', () => {

            buscarCorte.value = '';
            empleado.value = 'todos';
            estado.value = 'todos';
            fecha.value = '';

            filtrarCortes();
        });

        filtrarCortes();
    }

    // ==========================================
    // FILTROS DE MOVIMIENTOS
    // ==========================================

    const origenMovimiento = $('origenMovimiento');

    if (origenMovimiento) {

        const metodo = $('metodoMovimiento');
        const tipo = $('tipoMovimiento');

        const filas = [
            ...document.querySelectorAll('[data-movimiento]')
        ];

        function filtrarMovimientos() {

            let visibles = 0;

            filas.forEach(fila => {

                const origenCorrecto =
                    origenMovimiento.value === 'todos' ||
                    fila.dataset.origen === origenMovimiento.value;

                const metodoCorrecto =
                    metodo.value === 'todos' ||
                    fila.dataset.metodo === metodo.value;

                const tipoCorrecto =
                    tipo.value === 'todos' ||
                    fila.dataset.tipo === tipo.value;

                const visible =
                    origenCorrecto &&
                    metodoCorrecto &&
                    tipoCorrecto;

                fila.hidden = !visible;

                if (visible) visibles++;
            });

            $('cantidadMovimientos').textContent = visibles;

            $('movimientosVacio').hidden = visibles !== 0;
        }

        [origenMovimiento, metodo, tipo].forEach(input => {

            input.addEventListener(
                'change',
                filtrarMovimientos
            );

        });

        filtrarMovimientos();
    }

    // ==========================================
    // CONFIRMACIONES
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

    // ==========================================
    // PREVENIR ENVÍOS DUPLICADOS
    // ==========================================

    document.querySelectorAll('form')
        .forEach(formulario => {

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

                    boton.disabled = true;
                    boton.textContent = 'Procesando...';

                });

            });
        });

    // Evitar reutilizar páginas antiguas después
    // de abrir, cerrar o revisar un turno.
    window.addEventListener('pageshow', event => {

        if (event.persisted) {
            window.location.reload();
        }

    });

    // ==========================================
    // LIMPIAR MENSAJES DE LA URL
    // ==========================================

    const url = new URL(window.location.href);

    if (
        url.searchParams.has('ok') ||
        url.searchParams.has('error')
    ) {
        url.searchParams.delete('ok');
        url.searchParams.delete('error');

        window.history.replaceState(
            null,
            '',
            url.pathname + url.search + url.hash
        );
    }

})();
