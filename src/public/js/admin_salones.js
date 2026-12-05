
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const dialog = $('salonDialog');
    const estadoDialog = $('estadoSalonDialog');

    const form = $('formSalon');
    const formEstado = $('formEstadoSalon');

    if (!form || !dialog) return;

    const campo = nombre => form.elements.namedItem(nombre);

    const tarjetas = [
        ...document.querySelectorAll('.salon-card')
    ];

    let guardando = false;

    // ==========================================
    // FUNCIONES AUXILIARES
    // ==========================================

    function normalizar(valor) {
        return String(valor || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function idValido(valor) {
        const id = Number(valor);
        return Number.isSafeInteger(id) && id > 0;
    }

    function mostrarError(elemento, mensaje = '') {
        elemento.textContent = mensaje;
        elemento.hidden = !mensaje;

        if (mensaje) {
            elemento.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest'
            });
        }
    }

    // ==========================================
    // BÚSQUEDA Y FILTROS
    // ==========================================

    function filtrarSalones() {
        const busqueda = normalizar($('buscarSalon').value);
        const estado = $('filtroEstadoSalon').value;
        const tamano = $('filtroTamanoSalon').value;

        let visibles = 0;

        tarjetas.forEach(tarjeta => {
            const visible =
                normalizar(tarjeta.dataset.nombre).includes(busqueda) &&
                (
                    estado === 'todos' ||
                    tarjeta.dataset.activo === estado
                ) &&
                (
                    tamano === 'todos' ||
                    tarjeta.dataset.tamano === tamano
                );

            tarjeta.hidden = !visible;

            if (visible) visibles++;
        });

        $('cantidadSalones').textContent = visibles;
        $('salonesVacio').hidden = visibles !== 0;
    }

    $('buscarSalon').addEventListener('input', filtrarSalones);
    $('filtroEstadoSalon').addEventListener('change', filtrarSalones);
    $('filtroTamanoSalon').addEventListener('change', filtrarSalones);

    // Mostrar el símbolo de respaldo si una imagen no carga.
    document.querySelectorAll('.salon-imagen img').forEach(img => {
        img.addEventListener('error', () => img.remove());

        if (img.complete && !img.naturalWidth) {
            img.remove();
        }
    });

    // ==========================================
    // CONTADOR DE DESCRIPCIÓN
    // ==========================================

    function actualizarContador() {
        $('contadorDescripcion').textContent =
            campo('descripcion').value.length;
    }

    campo('descripcion').addEventListener(
        'input',
        actualizarContador
    );

    function limpiarFormulario() {
        form.reset();
        form.action = '/admin/salones/add';

        mostrarError($('errorSalon'));
        actualizarContador();
    }

    // ==========================================
    // NUEVO SALÓN
    // ==========================================

    $('nuevoSalon').addEventListener('click', () => {
        if (guardando) return;

        limpiarFormulario();

        $('tituloSalon').textContent = 'Nuevo salón';
        $('guardarSalon').textContent = 'Guardar salón';

        dialog.showModal();
        dialog.scrollTop = 0;
        campo('nombre').focus();
    });

    // ==========================================
    // EDITAR SALÓN
    // ==========================================

    document.querySelectorAll('[data-editar-salon]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                let datos;

                try {
                    datos = JSON.parse(boton.dataset.editarSalon);
                } catch {
                    window.alert('No se pudo cargar el salón.');
                    return;
                }

                if (!idValido(datos.id)) return;

                limpiarFormulario();

                form.action = `/admin/salones/${datos.id}/editar`;

                $('tituloSalon').textContent = 'Editar salón';
                $('guardarSalon').textContent = 'Guardar cambios';

                [
                    'nombre',
                    'tamano',
                    'capacidad_maxima',
                    'precio_renta',
                    'brincolines_incluidos',
                    'descripcion'
                ].forEach(nombre => {
                    campo(nombre).value = datos[nombre] ?? '';
                });

                actualizarContador();

                dialog.showModal();
                dialog.scrollTop = 0;
            });
        });

    // ==========================================
    // CAMBIAR ESTADO
    // ==========================================

    document.querySelectorAll('[data-estado-salon]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                const id = Number(boton.dataset.estadoSalon);
                const nombre = boton.dataset.nombre;
                const habilitar = boton.dataset.activo === '1';

                if (!idValido(id)) return;

                formEstado.action = `/admin/salones/${id}/estado`;

                formEstado.elements.namedItem('activo').value =
                    habilitar ? '1' : '0';

                $('tituloEstadoSalon').textContent =
                    habilitar ? 'Habilitar salón' : 'Deshabilitar salón';

                $('textoEstadoSalon').textContent = habilitar
                    ? `${nombre} volverá a aparecer para nuevas reservaciones.`
                    : `${nombre} dejará de admitir nuevas reservaciones. ` +
                      'Los eventos que ya fueron registrados se conservarán.';

                $('confirmarEstadoSalon').textContent =
                    habilitar ? 'Habilitar' : 'Deshabilitar';

                mostrarError($('errorEstadoSalon'));

                estadoDialog.showModal();
            });
        });

    // ==========================================
    // GUARDAR INFORMACIÓN
    // ==========================================

    async function enviarFormulario(
        formulario,
        elementoError,
        textoEspera
    ) {
        if (guardando || !formulario.reportValidity()) return;

        const boton = formulario.querySelector('button[type="submit"]');
        const textoAnterior = boton.textContent;

        const datos = new URLSearchParams(
            new FormData(formulario)
        );

        guardando = true;
        boton.disabled = true;
        boton.textContent = textoEspera;

        mostrarError(elementoError);

        try {
            const respuesta = await fetch(formulario.action, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json'
                },
                body: datos
            });

            const contenido =
                respuesta.headers.get('content-type') || '';

            if (!contenido.includes('application/json')) {
                throw new Error(
                    respuesta.redirected
                        ? 'Tu sesión pudo haber expirado.'
                        : 'El servidor no pudo procesar la operación.'
                );
            }

            const resultado = await respuesta.json();

            if (!respuesta.ok || !resultado.ok) {
                throw new Error(
                    resultado.error || 'No se pudo guardar la información.'
                );
            }

            window.location.assign(
                '/admin/salones?ok=' +
                encodeURIComponent(resultado.mensaje)
            );

        } catch (error) {
            mostrarError(elementoError, error.message);

        } finally {
            guardando = false;
            boton.disabled = false;
            boton.textContent = textoAnterior;
        }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();

        enviarFormulario(
            form,
            $('errorSalon'),
            'Guardando...'
        );
    });

    formEstado.addEventListener('submit', event => {
        event.preventDefault();

        enviarFormulario(
            formEstado,
            $('errorEstadoSalon'),
            'Actualizando...'
        );
    });

    // ==========================================
    // CERRAR VENTANAS
    // ==========================================

    document.querySelectorAll('[data-cerrar-salon]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (!guardando) {
                    boton.closest('dialog').close();
                }
            });
        });

    [dialog, estadoDialog].forEach(ventana => {
        ventana.addEventListener('cancel', event => {
            if (guardando) event.preventDefault();
        });
    });

    $('cerrarMensajeSalon')?.addEventListener('click', event => {
        event.currentTarget.closest('.salon-alert').hidden = true;
    });

    // ==========================================
    // ESTADO INICIAL
    // ==========================================

    actualizarContador();
    filtrarSalones();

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
