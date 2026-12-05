
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const form = $('formIngrediente');
    const dialog = $('ingredienteDialog');
    const eliminarDialog = $('eliminarDialog');
    const formEliminar = $('formEliminar');

    if (!form || !dialog) return;

    const campo = nombre => form.elements.namedItem(nombre);

    const categoria = campo('categoria');
    const extra = campo('permite_extra');
    const sabor = campo('es_sabor');
    const aderezo = campo('es_aderezo');
    const maximo = campo('max_extra');

    const tipos = [
        ...form.querySelectorAll('.ing-tipo-opcion')
    ];

    const filas = [
        ...document.querySelectorAll('.ing-fila')
    ];

    const tabs = [
        ...document.querySelectorAll('[data-categoria-filtro]')
    ];

    let categoriaFiltro = 'todos';
    let guardando = false;
    let maximoAnterior = '20';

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

    function marcar(valor) {
        return Number(valor) === 1;
    }

    // ==========================================
    // BÚSQUEDA Y FILTROS
    // ==========================================

    function filtrarCatalogo() {
        const busqueda = normalizar(
            $('buscarIngrediente').value
        );

        const clasificacion =
            $('filtroClasificacion').value;

        const estado = $('filtroEstado').value;

        let visibles = 0;

        filas.forEach(fila => {
            const coincideNombre =
                normalizar(fila.dataset.busqueda)
                    .includes(busqueda);

            const coincideCategoria =
                categoriaFiltro === 'todos' ||
                fila.dataset.categoria === categoriaFiltro;

            const coincideClasificacion =
                clasificacion === 'todos' ||
                fila.dataset.clasificacion === clasificacion;

            const coincideEstado =
                estado === 'todos' ||
                fila.dataset.activo === estado;

            const visible =
                coincideNombre &&
                coincideCategoria &&
                coincideClasificacion &&
                coincideEstado;

            fila.hidden = !visible;

            if (visible) visibles++;
        });

        $('cantidadVisible').textContent = visibles;
        $('catalogoVacio').hidden = visibles !== 0;
    }

    tabs.forEach(boton => {
        boton.addEventListener('click', () => {
            categoriaFiltro = boton.dataset.categoriaFiltro;

            tabs.forEach(tab => {
                const activo = tab === boton;

                tab.classList.toggle('active', activo);

                tab.setAttribute(
                    'aria-pressed',
                    String(activo)
                );
            });

            filtrarCatalogo();
        });
    });

    $('buscarIngrediente').addEventListener(
        'input',
        filtrarCatalogo
    );

    $('filtroClasificacion').addEventListener(
        'change',
        filtrarCatalogo
    );

    $('filtroEstado').addEventListener(
        'change',
        filtrarCatalogo
    );

    // ==========================================
    // TIPOS COMPATIBLES
    // ==========================================

    function filtrarTipos() {
        let disponibles = 0;

        tipos.forEach(fila => {
            const coincide =
                fila.dataset.tipoCategoria === categoria.value;

            const check = fila.querySelector('input');

            fila.hidden = !coincide;
            check.disabled = !coincide;

            if (!coincide) {
                check.checked = false;
            } else {
                disponibles++;
            }
        });

        const aviso = $('tiposVacios');

        aviso.hidden = disponibles > 0;

        aviso.textContent = categoria.value
            ? 'No hay tipos compatibles activos en esta categoría.'
            : 'Selecciona primero una categoría.';
    }

    categoria.addEventListener('change', filtrarTipos);

    // ==========================================
    // EXTRAS, SABORES Y ADEREZOS
    // ==========================================

    function actualizarClasificacion(origen) {
        if (origen === 'sabor' && sabor.checked) {
            aderezo.checked = false;
        }

        if (origen === 'aderezo' && aderezo.checked) {
            sabor.checked = false;
        }

        const especial = sabor.checked || aderezo.checked;

        if (especial) {
            extra.checked = false;
        }

        extra.disabled = especial;

        if (aderezo.checked) {
            if (!maximo.readOnly) {
                maximoAnterior = maximo.value;
            }

            maximo.value = '1';
            maximo.readOnly = true;

        } else {
            if (maximo.readOnly) {
                maximo.value = maximoAnterior || '20';
            }

            maximo.readOnly = false;
        }
    }

    sabor.addEventListener('change', () => {
        actualizarClasificacion('sabor');
    });

    aderezo.addEventListener('change', () => {
        actualizarClasificacion('aderezo');
    });

    // ==========================================
    // REGISTRAR INGREDIENTE
    // ==========================================

    function limpiarFormulario() {
        form.reset();

        maximo.readOnly = false;
        extra.disabled = false;
        maximoAnterior = '20';

        mostrarError($('errorIngrediente'));

        filtrarTipos();
        actualizarClasificacion();
    }

    $('nuevoIngrediente').addEventListener('click', () => {
        if (guardando) return;

        limpiarFormulario();

        form.action = '/admin/ingredientes/add';

        $('tituloIngrediente').textContent =
            'Nuevo ingrediente';

        $('guardarIngrediente').textContent =
            'Guardar ingrediente';

        dialog.showModal();
        dialog.scrollTop = 0;
        campo('nombre').focus();
    });

    // ==========================================
    // EDITAR INGREDIENTE
    // ==========================================

    document.querySelectorAll('[data-editar]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                let datos;

                try {
                    datos = JSON.parse(boton.dataset.editar);
                } catch {
                    window.alert('No se pudieron cargar los datos.');
                    return;
                }

                const id = Number(datos.id);

                if (!Number.isSafeInteger(id) || id < 1) {
                    return;
                }

                limpiarFormulario();

                form.action =
                    '/admin/ingredientes/editar/' + id;

                $('tituloIngrediente').textContent =
                    'Editar ingrediente';

                $('guardarIngrediente').textContent =
                    'Guardar cambios';

                campo('nombre').value = datos.nombre;
                categoria.value = datos.categoria;

                campo('precio_base').value = datos.precio_base;
                campo('precio_extra').value = datos.precio_extra;

                maximo.value = datos.max_extra;

                extra.checked = marcar(datos.permite_extra);
                sabor.checked = marcar(datos.es_sabor);
                aderezo.checked = marcar(datos.es_aderezo);

                filtrarTipos();

                const seleccionados = new Set(
                    (datos.tipos || []).map(Number)
                );

                tipos.forEach(fila => {
                    const check = fila.querySelector('input');

                    check.checked =
                        !check.disabled &&
                        seleccionados.has(Number(check.value));
                });

                actualizarClasificacion();

                dialog.showModal();
                dialog.scrollTop = 0;
            });
        });

    // ==========================================
    // ENVIAR FORMULARIOS AL SERVIDOR
    // ==========================================

    async function enviarFormulario(
        formulario,
        errorElemento,
        textoEspera
    ) {
        if (guardando) return;

        const boton = formulario.querySelector(
            'button[type="submit"]'
        );

        const textoAnterior = boton.textContent;

        // Capturar antes de bloquear controles.
        const datosFormulario = new URLSearchParams(
            new FormData(formulario)
        );

        guardando = true;
        boton.disabled = true;
        boton.textContent = textoEspera;

        mostrarError(errorElemento);

        try {
            const respuesta = await fetch(formulario.action, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json'
                },
                body: datosFormulario
            });

            const contenido = respuesta.headers.get(
                'content-type'
            ) || '';

            if (!contenido.includes('application/json')) {
                if (respuesta.redirected) {
                    throw new Error(
                        'Tu sesión pudo haber expirado. Inicia sesión nuevamente.'
                    );
                }

                throw new Error(
                    'El servidor no pudo procesar la operación.'
                );
            }

            const datos = await respuesta.json();

            if (!respuesta.ok || !datos.ok) {
                throw new Error(
                    datos.error || 'No se pudo guardar la información.'
                );
            }

            window.location.assign(
                '/admin/ingredientes?ok=' +
                encodeURIComponent(datos.mensaje)
            );

        } catch (error) {
            mostrarError(errorElemento, error.message);

        } finally {
            guardando = false;
            boton.disabled = false;
            boton.textContent = textoAnterior;
        }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();

        if (!form.reportValidity()) return;

        const seleccionados = tipos.filter(fila => {
            const check = fila.querySelector('input');

            return check.checked && !check.disabled;
        });

        if (!seleccionados.length) {
            mostrarError(
                $('errorIngrediente'),
                'Selecciona al menos un tipo de producto compatible.'
            );

            return;
        }

        enviarFormulario(
            form,
            $('errorIngrediente'),
            'Guardando...'
        );
    });

    // ==========================================
    // ELIMINAR INGREDIENTE
    // ==========================================

    document.querySelectorAll('[data-eliminar]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                const id = Number(boton.dataset.eliminar);

                if (!Number.isSafeInteger(id) || id < 1) {
                    return;
                }

                formEliminar.action =
                    '/admin/ingredientes/delete/' + id;

                $('textoEliminar').textContent =
                    `¿Deseas eliminar ${boton.dataset.nombre}?`;

                mostrarError($('errorEliminar'));

                eliminarDialog.showModal();
            });
        });

    formEliminar.addEventListener('submit', event => {
        event.preventDefault();

        enviarFormulario(
            formEliminar,
            $('errorEliminar'),
            'Eliminando...'
        );
    });

    // ==========================================
    // CERRAR VENTANAS
    // ==========================================

    document.querySelectorAll('[data-cerrar-dialogo]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                boton.closest('dialog').close();
            });
        });

    [dialog, eliminarDialog].forEach(ventana => {
        ventana.addEventListener('cancel', event => {
            if (guardando) {
                event.preventDefault();
            }
        });
    });

    // Cerrar mensajes generales.
    document.querySelectorAll('.cerrar-alerta-ing')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                boton.closest('.ing-alert').hidden = true;
            });
        });

    // ==========================================
    // ESTADO INICIAL
    // ==========================================

    filtrarTipos();
    actualizarClasificacion();
    filtrarCatalogo();

    // Quitar mensajes de la URL tras mostrarlos.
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
