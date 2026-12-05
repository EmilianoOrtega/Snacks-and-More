
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const moneda = new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN'
    });

    function pesos(centavos) {
        return moneda.format(Number(centavos || 0) / 100);
    }

    function importe(input) {
        if (!input || input.value === '') return null;

        const numero = Number(input.value);
        const centavos = Math.round(numero * 100);

        if (
            !Number.isFinite(numero) ||
            numero < 0 ||
            !Number.isSafeInteger(centavos)
        ) {
            return null;
        }

        return centavos;
    }

    function normalizar(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    // ==========================================
    // AVISOS Y FOTOGRAFÍAS
    // ==========================================

    document.querySelectorAll('[data-cerrar-aviso]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                boton.closest('.ev-alert')?.setAttribute('hidden', '');
            });
        });

    document.querySelectorAll('.ev-foto-marco img')
        .forEach(img => {
            img.addEventListener('error', () => img.remove());

            if (img.complete && !img.naturalWidth) {
                img.remove();
            }
        });

    // ==========================================
    // CONFIRMACIONES GENERALES
    // ==========================================

    document.querySelectorAll('form[data-confirmar]')
        .forEach(formulario => {
            formulario.addEventListener('submit', event => {
                if (!window.confirm(formulario.dataset.confirmar)) {
                    event.preventDefault();
                }
            });
        });

    // ==========================================
    // REGISTRO DE PAGOS
    // ==========================================

    const formPago = $('formPago');

    if (formPago) {
        const concepto = $('conceptoPago');
        const monto = $('montoPago');
        const saldo = $('saldoConcepto');

        const boton = formPago.querySelector('button[type="submit"]');

        function saldoPendiente() {
            return Number(
                concepto.selectedOptions[0]?.dataset.pendiente || 0
            );
        }

        function actualizarLimite() {
            const pendiente = saldoPendiente();

            monto.value = '';
            monto.setCustomValidity('');

            if (pendiente > 0) {
                monto.disabled = false;
                monto.max = (pendiente / 100).toFixed(2);

                saldo.textContent =
                    `Saldo máximo disponible: ${pesos(pendiente)}`;

                boton.disabled = false;

            } else {
                monto.disabled = true;
                monto.removeAttribute('max');

                saldo.textContent = 'Selecciona un concepto.';
                boton.disabled = true;
            }
        }

        concepto.addEventListener('change', actualizarLimite);

        formPago.addEventListener('submit', event => {
            const cantidad = importe(monto);
            const pendiente = saldoPendiente();

            if (
                !concepto.value ||
                cantidad === null ||
                cantidad <= 0 ||
                cantidad > pendiente
            ) {
                event.preventDefault();

                window.alert(
                    'El importe debe ser mayor que cero ' +
                    'y no superar el saldo pendiente.'
                );

                return;
            }

            const nombreConcepto =
                concepto.selectedOptions[0].textContent.trim();

            if (!window.confirm(
                `¿Registrar el pago recibido?\n\n` +
                `Concepto: ${nombreConcepto}\n` +
                `Importe: ${pesos(cantidad)}`
            )) {
                event.preventDefault();
            }
        });

        actualizarLimite();
    }

    // ==========================================
    // ESTADO VISUAL DE GARANTÍA RESUELTA
    // ==========================================

    const saldoGarantia = document.querySelector(
        '.op-saldos .op-saldo:last-child'
    );

    if (saldoGarantia) {
        const estadoResolucion = saldoGarantia.querySelector(
            '.op-lista > div:last-child strong'
        );

        if (
            ['devuelto', 'retenido', 'parcial'].includes(
                estadoResolucion?.textContent.trim()
            )
        ) {
            const etiqueta = saldoGarantia.querySelector(
                '.op-panel-header > span'
            );

            if (etiqueta) {
                etiqueta.textContent = 'Resuelta';
                etiqueta.classList.remove('op-dorado');
                etiqueta.classList.add('op-verde');
            }
        }
    }

    // ==========================================
    // RESOLUCIÓN DE GARANTÍA
    // ==========================================

    const formGarantia = $('formResolverGarantia');

    if (formGarantia) {
        const totalGarantia = Number(formGarantia.dataset.garantia);

        const inputRetenido = $('montoRetenido');
        const inputCargo = $('cargoAdicional');
        const motivo = $('motivoRetencion');

        const confirmacion = $('devolucionesRealizadas');
        const bloqueConfirmacion = $('bloqueConfirmacionDevolucion');

        const plan = $('planDevoluciones');
        const textoTotal = $('totalDevolver');

        const boton = formGarantia.querySelector(
            'button[type="submit"]'
        );

        let pagos = [];

        try {
            pagos = JSON.parse(
                $('datosPagosGarantia').textContent
            );
        } catch (error) {
            console.error('No se pudieron leer los pagos:', error);
        }

        function agregarFila(texto, cantidad) {
            const fila = document.createElement('div');

            const descripcion = document.createElement('span');
            descripcion.textContent = texto;

            const total = document.createElement('strong');
            total.textContent = pesos(cantidad);

            fila.append(descripcion, total);
            plan.appendChild(fila);
        }

        function agregarNota(texto) {
            const nota = document.createElement('p');
            nota.className = 'op-muted';
            nota.textContent = texto;

            plan.appendChild(nota);
        }

        function calcularPlan() {
            const retenido = importe(inputRetenido);
            const cargo = importe(inputCargo);

            plan.replaceChildren();

            const valido =
                Number.isSafeInteger(totalGarantia) &&
                totalGarantia > 0 &&
                retenido !== null &&
                retenido <= totalGarantia &&
                cargo !== null;

            if (!valido) {
                textoTotal.textContent = 'Importe inválido';

                bloqueConfirmacion.hidden = true;
                confirmacion.required = false;

                boton.disabled = true;

                return false;
            }

            const devolver = totalGarantia - retenido;

            textoTotal.textContent = pesos(devolver);

            motivo.required = retenido > 0 || cargo > 0;

            bloqueConfirmacion.hidden = devolver === 0;
            confirmacion.required = devolver > 0;

            if (devolver === 0) {
                confirmacion.checked = false;
            }

            // Distribuir la devolución en el mismo orden
            // que utiliza el controlador de eventos.
            let pendiente = devolver;

            for (const pago of pagos) {
                if (pendiente <= 0) break;

                const original = Math.round(
                    Number(pago.monto) * 100
                );

                if (
                    !Number.isSafeInteger(original) ||
                    original <= 0
                ) {
                    continue;
                }

                const cantidad = Math.min(pendiente, original);

                agregarFila(
                    `Pago #${pago.id} · ${pago.metodo_pago} · ${pago.nombre_pagador}`,
                    cantidad
                );

                pendiente -= cantidad;
            }

            if (devolver === 0) {
                agregarNota('No corresponde realizar devoluciones.');
            }

            if (pendiente !== 0) {
                agregarNota(
                    'Los pagos originales no cubren la devolución indicada.'
                );

                boton.disabled = true;

                return false;
            }

            boton.disabled = false;

            return true;
        }

        inputRetenido.addEventListener('input', () => {
            // Una modificación del importe invalida
            // cualquier confirmación anterior.
            confirmacion.checked = false;
            calcularPlan();
        });

        inputCargo.addEventListener('input', calcularPlan);

        formGarantia.addEventListener('submit', event => {
            if (!calcularPlan()) {
                event.preventDefault();
                return;
            }

            if (!formGarantia.reportValidity()) {
                event.preventDefault();
                return;
            }

            const retenido = importe(inputRetenido);
            const cargo = importe(inputCargo);

            if (!window.confirm(
                '¿Confirmas la resolución de la garantía?\n\n' +
                `Retenido: ${pesos(retenido)}\n` +
                `Devuelto: ${pesos(totalGarantia - retenido)}\n` +
                `Cargo adicional: ${pesos(cargo)}\n\n` +
                'La resolución quedará registrada en el sistema.'
            )) {
                event.preventDefault();
            }
        });

        calcularPlan();
    }

    // ==========================================
    // FILTROS DE ASIGNACIONES
    // ==========================================

    const buscar = $('buscarAsignacion');
    const filtroEstado = $('estadoAsignacion');

    if (buscar && filtroEstado) {
        const tarjetas = [
            ...document.querySelectorAll('[data-evento-item]')
        ];

        function filtrar() {
            const texto = normalizar(buscar.value);
            const estado = filtroEstado.value;

            let visibles = 0;

            tarjetas.forEach(tarjeta => {
                const visible =
                    normalizar(tarjeta.dataset.busqueda).includes(texto) &&
                    (
                        estado === 'todos' ||
                        tarjeta.dataset.estado === estado
                    );

                tarjeta.hidden = !visible;

                if (visible) visibles++;
            });

            $('asignacionesVacio').hidden = visibles !== 0;
        }

        buscar.addEventListener('input', filtrar);
        filtroEstado.addEventListener('change', filtrar);

        filtrar();
    }

    // ==========================================
    // SELECCIÓN DE BRINCOLINES
    // ==========================================

    const formAsignacion = $('formAsignacion');

    if (formAsignacion) {
        const maximo = Number(formAsignacion.dataset.maximo);

        const opciones = [
            ...formAsignacion.querySelectorAll('.unidad-check')
        ];

        const guardar = $('guardarAsignacion');

        function cantidadSeleccionada() {
            return opciones.filter(input =>
                input.checked &&
                input.dataset.disponible === '1'
            ).length;
        }

        function actualizarSeleccion() {
            const cantidad = cantidadSeleccionada();

            $('cantidadSeleccionada').textContent = cantidad;

            opciones.forEach(input => {
                const disponible = input.dataset.disponible === '1';

                if (!disponible) {
                    input.checked = false;
                    input.disabled = true;
                    return;
                }

                // Las unidades disponibles se vuelven
                // a habilitar al retirar una selección.
                input.disabled =
                    !input.checked && cantidad >= maximo;
            });

            guardar.disabled =
                !Number.isSafeInteger(maximo) ||
                maximo < 1 ||
                cantidad !== maximo;
        }

        opciones.forEach(input => {
            input.addEventListener('change', actualizarSeleccion);
        });

        formAsignacion.addEventListener('submit', event => {
            if (cantidadSeleccionada() !== maximo) {
                event.preventDefault();

                window.alert(
                    `Debes seleccionar exactamente ${maximo} brincolín(es).`
                );

                return;
            }

            if (!window.confirm(
                '¿Guardar las unidades asignadas al evento?'
            )) {
                event.preventDefault();
            }
        });

        actualizarSeleccion();
    }

    // ==========================================
    // EVITAR ENVÍOS DOBLES
    // ==========================================

    document.querySelectorAll('form').forEach(formulario => {
        formulario.addEventListener('submit', event => {
            if (event.defaultPrevented) return;

            if (formulario.dataset.enviando === '1') {
                event.preventDefault();
                return;
            }

            formulario.dataset.enviando = '1';

            formulario.querySelectorAll('button[type="submit"]')
                .forEach(boton => {
                    if (!boton.disabled) {
                        boton.dataset.bloqueoEnvio = '1';
                        boton.disabled = true;
                    }
                });
        });
    });

    window.addEventListener('pageshow', () => {
        document.querySelectorAll('form[data-enviando]')
            .forEach(formulario => {
                delete formulario.dataset.enviando;
            });

        document.querySelectorAll('[data-bloqueo-envio]')
            .forEach(boton => {
                boton.disabled = false;
                delete boton.dataset.bloqueoEnvio;
            });
    });

})();
