
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const dialog = $('mesaDialog');
    const titulo = $('mesaDialogTitulo');
    const texto = $('mesaDialogTexto');
    const confirmar = $('mesaDialogConfirmar');

    let formularioPendiente = null;

    const autorizados = new WeakSet();

    // ======================================
    // CONFIRMACIONES
    // ======================================

    function confirmarOperacion(
        event,
        nuevoTitulo,
        descripcion,
        peligro = false
    ) {
        const form = event.currentTarget;

        if (autorizados.has(form)) {
            autorizados.delete(form);
            return;
        }

        event.preventDefault();

        if (!dialog || typeof dialog.showModal !== 'function') {
            if (window.confirm(descripcion)) {
                autorizados.add(form);
                form.requestSubmit();
            }
            return;
        }

        if (dialog.open) return;

        formularioPendiente = form;

        titulo.textContent = nuevoTitulo;
        texto.textContent = descripcion;

        confirmar.classList.toggle(
            'mesa-btn-danger',
            peligro
        );

        confirmar.classList.toggle(
            'mesa-btn-primary',
            !peligro
        );

        dialog.returnValue = '';
        dialog.showModal();
    }

    dialog?.addEventListener('close', () => {
        const form = formularioPendiente;

        formularioPendiente = null;

        if (
            form &&
            dialog.returnValue === 'confirmar' &&
            form.reportValidity()
        ) {
            autorizados.add(form);
            form.requestSubmit();
        }
    });

    // ======================================
    // CAMBIAR CAPACIDAD
    // ======================================

    $('capacidadForm')?.addEventListener(
        'submit',
        event => {
            const actual = Number(
                event.currentTarget.dataset.capacidad
            );

            const nuevo = Number(
                $('limiteMesas').value
            );

            confirmarOperacion(
                event,
                'Modificar capacidad',
                `¿Deseas cambiar la capacidad del restaurante ` +
                `de ${actual} a ${nuevo} mesas? ` +
                'Las mesas existentes se conservarán.'
            );
        }
    );

    // ======================================
    // CAMBIAR ESTADO DE MESA
    // ======================================

    document.querySelectorAll('.mesa-estado-form')
        .forEach(form => {
            form.addEventListener('submit', event => {

                const numero = form.dataset.numero;
                const reactivar = form.dataset.estado === '1';

                confirmarOperacion(
                    event,

                    reactivar
                        ? `Reactivar mesa ${numero}`
                        : `Mantenimiento de mesa ${numero}`,

                    reactivar
                        ? 'La mesa volverá a estar disponible en el Punto de Venta.'
                        : 'La mesa dejará de estar disponible para nuevas órdenes. ' +
                          'Las órdenes existentes conservarán su información.'
                );
            });
        });

    // ======================================
    // ELIMINAR MESA
    // ======================================

    document.querySelectorAll('.eliminar-mesa-form')
        .forEach(form => {
            form.addEventListener('submit', event => {

                const numero = form.dataset.numero;

                confirmarOperacion(
                    event,
                    `Eliminar mesa ${numero}`,
                    '¿Deseas eliminar esta mesa? ' +
                    'Solo se permitirá si no tiene órdenes asociadas.',
                    true
                );
            });
        });

    // ======================================
    // VALIDACIÓN DE CAPTURA
    // ======================================

    const numeroMesa = $('numeroMesa');

    numeroMesa?.addEventListener('invalid', () => {
        if (numeroMesa.validity.rangeOverflow) {
            numeroMesa.setCustomValidity(
                `Solo puedes agregar mesas del 1 al ${numeroMesa.max}.`
            );

        } else if (numeroMesa.validity.rangeUnderflow) {
            numeroMesa.setCustomValidity(
                'El número de mesa debe ser mayor que cero.'
            );

        } else if (numeroMesa.validity.stepMismatch) {
            numeroMesa.setCustomValidity(
                'Ingresa un número entero.'
            );

        } else {
            numeroMesa.setCustomValidity('');
        }
    });

    numeroMesa?.addEventListener('input', () => {
        numeroMesa.setCustomValidity('');
    });

    // ======================================
    // CERRAR MENSAJES
    // ======================================

    document.querySelectorAll('.cerrar-alerta')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                boton.closest('.mesa-alerta').hidden = true;
            });
        });

})();
