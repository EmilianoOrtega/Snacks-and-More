
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const dialog = $('brincolinDialog');
    const estadoDialog = $('estadoBrinDialog');

    const form = $('formBrincolin');
    const formEstado = $('formEstadoBrin');

    if (!dialog || !form) return;

    const campo = nombre => form.elements.namedItem(nombre);

    const tarjetas = [
        ...document.querySelectorAll('.brincolin-card')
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

    function idValido(id) {
        return Number.isSafeInteger(Number(id)) && Number(id) > 0;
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
    // BUSCADOR Y FILTROS
    // ==========================================

    function filtrarInventario() {
        const busqueda = normalizar($('buscarBrincolin').value);

        const tipo = $('filtroTipoBrin').value;
        const estado = $('filtroEstadoBrin').value;
        const activo = $('filtroActivoBrin').value;

        let visibles = 0;

        tarjetas.forEach(tarjeta => {
            const texto = normalizar(
                `${tarjeta.dataset.nombre} ${tarjeta.dataset.codigo}`
            );

            const coincideActivo =
                activo === 'todos' ||
                (
                    activo === 'disponible'
                        ? tarjeta.dataset.disponible === '1'
                        : tarjeta.dataset.activo === activo
                );

            const visible =
                texto.includes(busqueda) &&
                (tipo === 'todos' || tarjeta.dataset.tipo === tipo) &&
                (estado === 'todos' || tarjeta.dataset.estado === estado) &&
                coincideActivo;

            tarjeta.hidden = !visible;

            if (visible) visibles++;
        });

        $('cantidadBrincolines').textContent = visibles;
        $('brincolinesVacio').hidden = visibles !== 0;
    }

    $('buscarBrincolin').addEventListener(
        'input', filtrarInventario
    );

    [
        'filtroTipoBrin',
        'filtroEstadoBrin',
        'filtroActivoBrin'
    ].forEach(id => {
        $(id).addEventListener('change', filtrarInventario);
    });

    // Mostrar símbolo de respaldo si una imagen no carga.
    document.querySelectorAll('.brincolin-imagen img')
        .forEach(img => {
            img.addEventListener('error', () => img.remove());

            if (img.complete && !img.naturalWidth) {
                img.remove();
            }
        });

    // ==========================================
    // VALIDACIONES DEL FORMULARIO
    // ==========================================

    function actualizarContador() {
        $('contadorDescripcionBrin').textContent =
            campo('descripcion').value.length;
    }

    campo('descripcion').addEventListener(
        'input', actualizarContador
    );

    campo('codigo').addEventListener('blur', () => {
        campo('codigo').value =
            campo('codigo').value.trim().toUpperCase();
    });

    function validarMedidas() {
        const pares = [
            ['largo_m', 'espacio_minimo_largo_m'],
            ['ancho_m', 'espacio_minimo_ancho_m']
        ];

        for (const [medida, espacio] of pares) {
            const dimension = campo(medida);
            const minimo = campo(espacio);

            minimo.setCustomValidity('');

            if (
                dimension.value !== '' &&
                minimo.value !== '' &&
                Number(minimo.value) < Number(dimension.value)
            ) {
                minimo.setCustomValidity(
                    'El espacio mínimo no puede ser menor que el brincolín.'
                );
            }
        }
    }

    [
        'largo_m',
        'ancho_m',
        'espacio_minimo_largo_m',
        'espacio_minimo_ancho_m'
    ].forEach(nombre => {
        campo(nombre).addEventListener('input', validarMedidas);
    });

    function limpiarFormulario() {
        form.reset();
        form.action = '/admin/brincolines/nuevo';

        campo('espacio_minimo_largo_m').setCustomValidity('');
        campo('espacio_minimo_ancho_m').setCustomValidity('');

        mostrarError($('errorBrincolin'));
        actualizarContador();
    }

    // ==========================================
    // NUEVO BRINCOLÍN
    // ==========================================

    $('nuevoBrincolin').addEventListener('click', () => {
        if (guardando) return;

        limpiarFormulario();

        $('tituloBrincolin').textContent = 'Nuevo brincolín';
        $('guardarBrincolin').textContent = 'Guardar brincolín';

        dialog.showModal();
        dialog.scrollTop = 0;

        campo('codigo').focus();
    });

    // ==========================================
    // EDITAR BRINCOLÍN
    // ==========================================

    document.querySelectorAll('[data-editar-brin]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                let datos;

                try {
                    datos = JSON.parse(boton.dataset.editarBrin);
                } catch {
                    window.alert('No se pudo cargar la unidad.');
                    return;
                }

                if (!idValido(datos.id)) return;

                limpiarFormulario();

                form.action =
                    `/admin/brincolines/${datos.id}/editar`;

                $('tituloBrincolin').textContent = 'Editar brincolín';
                $('guardarBrincolin').textContent = 'Guardar cambios';

                const campos = [
                    'codigo',
                    'nombre',
                    'tipo',
                    'descripcion',
                    'largo_m',
                    'ancho_m',
                    'alto_m',
                    'espacio_minimo_largo_m',
                    'espacio_minimo_ancho_m',
                    'requiere_electricidad',
                    'precio_renta',
                    'deposito_garantia',
                    'estado_fisico'
                ];

                campos.forEach(nombre => {
                    campo(nombre).value = datos[nombre] ?? '';
                });

                actualizarContador();
                validarMedidas();

                dialog.showModal();
                dialog.scrollTop = 0;
            });
        });

    // ==========================================
    // ACTIVAR / DESACTIVAR
    // ==========================================

    document.querySelectorAll('[data-cambiar-brin]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                const id = Number(boton.dataset.cambiarBrin);
                const nombre = boton.dataset.nombre;
                const activar = boton.dataset.activo === '1';

                if (!idValido(id)) return;

                formEstado.action =
                    `/admin/brincolines/${id}/estado`;

                formEstado.elements.namedItem('activo').value =
                    activar ? '1' : '0';

                $('tituloEstadoBrin').textContent = activar
                    ? 'Activar brincolín'
                    : 'Desactivar brincolín';

                $('textoEstadoBrin').textContent = activar
                    ? `${nombre} volverá a estar habilitado. ` +
                      'Solo estará disponible para rentarse si su estado físico ' +
                      'es operativo y no tiene conflictos de ocupación.'
                    : `${nombre} dejará de estar disponible para nuevas rentas. ` +
                      'Se conservará todo su historial. ' +
                      'No se podrá desactivar si tiene asignaciones vigentes.';

                $('confirmarEstadoBrin').textContent =
                    activar ? 'Activar' : 'Desactivar';

                mostrarError($('errorEstadoBrin'));

                estadoDialog.showModal();
            });
        });

    // ==========================================
    // ENVIAR FORMULARIOS
    // ==========================================

    async function enviarFormulario(
        formulario,
        elementoError,
        textoEspera
    ) {
        if (guardando || !formulario.reportValidity()) return;

        const boton = formulario.querySelector(
            'button[type="submit"]'
        );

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
                '/admin/brincolines?ok=' +
                encodeURIComponent(resultado.mensaje)
            );

        } catch (error) {
            mostrarError(elementoError, error.message);

            guardando = false;
            boton.disabled = false;
            boton.textContent = textoAnterior;
        }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();

        campo('codigo').value =
            campo('codigo').value.trim().toUpperCase();

        validarMedidas();

        enviarFormulario(
            form,
            $('errorBrincolin'),
            'Guardando...'
        );
    });

    formEstado.addEventListener('submit', event => {
        event.preventDefault();

        enviarFormulario(
            formEstado,
            $('errorEstadoBrin'),
            'Actualizando...'
        );
    });

    // ==========================================
    // CERRAR VENTANAS Y MENSAJES
    // ==========================================

    document.querySelectorAll('[data-cerrar-brin]')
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

    $('cerrarMensajeBrin')?.addEventListener('click', event => {
        event.currentTarget.closest('.brin-alert').hidden = true;
    });

    // ==========================================
    // ESTADO INICIAL
    // ==========================================

    actualizarContador();
    filtrarInventario();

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
