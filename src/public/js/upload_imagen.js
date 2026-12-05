
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const dialog = $('imagenDialog');
    const form = $('imagenForm');

    if (!dialog || !form) return;

    const input = $('imagenArchivo');
    const drop = $('imagenDrop');
    const preview = $('imagenVistaPrevia');
    const placeholder = $('imagenPlaceholder');

    const guardar = $('imagenGuardar');
    const eliminar = $('imagenEliminar');
    const mensaje = $('imagenMensaje');

    // ==========================================
    // CATÁLOGOS COMPATIBLES
    // ==========================================

    const catalogos = {
        productos: {
            tarjeta: '.producto-card',
            imagen: '.producto-imagen',
            titulo: 'Imagen del producto'
        },

        ingredientes: {
            tarjeta: '.ing-fila',
            imagen: '.ing-avatar',
            titulo: 'Imagen del ingrediente'
        },

        salones: {
            tarjeta: '.salon-card',
            imagen: '.salon-imagen',
            titulo: 'Imagen del salón'
        },

        brincolines: {
            tarjeta: '.brincolin-card',
            imagen: '.brincolin-imagen',
            titulo: 'Imagen del brincolín'
        }
    };

    let botonActual = null;
    let archivoSeleccionado = null;
    let urlTemporal = null;
    let guardando = false;

    // ==========================================
    // FUNCIONES GENERALES
    // ==========================================

    function rutaValida(ruta) {
        return typeof ruta === 'string' &&
            ruta.startsWith('/img/') &&
            !ruta.includes('..') &&
            !ruta.includes('\\');
    }

    function mostrarMensaje(texto = '', error = false) {
        mensaje.textContent = texto;
        mensaje.hidden = !texto;
        mensaje.classList.toggle('is-error', error);
    }

    function actualizarControles() {
        guardar.disabled =
            guardando || !archivoSeleccionado;

        eliminar.disabled =
            guardando || !botonActual?.dataset.imagen;

        input.disabled = guardando;

        guardar.textContent = guardando
            ? 'Procesando...'
            : 'Guardar imagen';
    }

    function limpiarTemporal() {
        if (urlTemporal) {
            URL.revokeObjectURL(urlTemporal);
            urlTemporal = null;
        }
    }

    // ==========================================
    // VISTA PREVIA
    // ==========================================

    function mostrarVistaPrevia(ruta) {
        if (!ruta) {
            preview.hidden = true;
            preview.removeAttribute('src');
            placeholder.hidden = false;
            return;
        }

        preview.hidden = false;
        placeholder.hidden = true;
        preview.src = ruta;
    }

    function restaurarImagenActual() {
        limpiarTemporal();

        archivoSeleccionado = null;
        input.value = '';

        $('imagenArchivoNombre').textContent = '';

        const ruta = botonActual?.dataset.imagen;

        mostrarVistaPrevia(
            rutaValida(ruta) ? ruta : ''
        );

        actualizarControles();
    }

    preview.addEventListener('error', () => {
        preview.hidden = true;
        placeholder.hidden = false;

        if (archivoSeleccionado) {
            restaurarImagenActual();

            mostrarMensaje(
                'No se pudo visualizar la imagen seleccionada.',
                true
            );
        }
    });

    // ==========================================
    // ACTUALIZAR FOTOGRAFÍA DEL CATÁLOGO
    // ==========================================

    function actualizarTarjeta(boton, ruta) {
        const tipo = boton.dataset.tipo;

        if (!Object.hasOwn(catalogos, tipo)) return;

        const configuracion = catalogos[tipo];

        const tarjeta = boton.closest(
            configuracion.tarjeta
        );

        if (!tarjeta) return;

        const contenedor = tarjeta.querySelector(
            configuracion.imagen
        );

        if (!contenedor) return;

        contenedor.querySelectorAll('img')
            .forEach(img => img.remove());

        if (!rutaValida(ruta)) return;

        const img = document.createElement('img');

        img.alt = boton.dataset.nombre || '';
        img.loading = 'lazy';

        if (tipo === 'ingredientes') {
            img.className = 'ingrediente-miniatura';
        }

        img.addEventListener('error', () => {
            img.remove();
        });

        img.src = ruta;

        contenedor.appendChild(img);
    }

    // ==========================================
    // ABRIR GESTOR
    // ==========================================

    document.querySelectorAll('[data-gestionar-imagen]')
        .forEach(boton => {
            const tipo = boton.dataset.tipo;

            if (!Object.hasOwn(catalogos, tipo)) return;

            // Cargar miniaturas de los ingredientes.
            if (tipo === 'ingredientes') {
                actualizarTarjeta(
                    boton,
                    boton.dataset.imagen
                );
            }

            boton.addEventListener('click', () => {
                if (guardando) return;

                botonActual = boton;

                $('imagenTitulo').textContent =
                    catalogos[tipo].titulo;

                $('imagenNombre').textContent =
                    boton.dataset.nombre || '';

                mostrarMensaje('');
                restaurarImagenActual();

                dialog.showModal();
                dialog.scrollTop = 0;
            });
        });

    // ==========================================
    // SELECCIONAR ARCHIVO
    // ==========================================

    function seleccionarArchivo(archivo) {
        if (!archivo || guardando) return;

        const formatos = [
            'image/jpeg',
            'image/png',
            'image/webp'
        ];

        const formatoValido =
            formatos.includes(archivo.type) ||
            (
                !archivo.type &&
                /\.(jpe?g|png|webp)$/i.test(archivo.name)
            );

        if (!formatoValido) {
            restaurarImagenActual();

            mostrarMensaje(
                'Selecciona una imagen JPG, PNG o WebP.',
                true
            );

            return;
        }

        if (
            archivo.size === 0 ||
            archivo.size > 5 * 1024 * 1024
        ) {
            restaurarImagenActual();

            mostrarMensaje(
                'Selecciona una imagen válida de máximo 5 MB.',
                true
            );

            return;
        }

        limpiarTemporal();

        archivoSeleccionado = archivo;
        urlTemporal = URL.createObjectURL(archivo);

        mostrarVistaPrevia(urlTemporal);

        $('imagenArchivoNombre').textContent =
            archivo.name;

        mostrarMensaje('');
        actualizarControles();
    }

    input.addEventListener('change', () => {
        seleccionarArchivo(input.files[0]);
    });

    // ==========================================
    // ARRASTRAR Y SOLTAR
    // ==========================================

    drop.addEventListener('dragover', event => {
        event.preventDefault();

        if (!guardando) {
            drop.classList.add('arrastrando');
        }
    });

    drop.addEventListener('dragleave', event => {
        if (
            !(event.relatedTarget instanceof Node) ||
            !drop.contains(event.relatedTarget)
        ) {
            drop.classList.remove('arrastrando');
        }
    });

    drop.addEventListener('drop', event => {
        event.preventDefault();

        drop.classList.remove('arrastrando');

        if (guardando) return;

        const archivos = event.dataTransfer.files;

        if (archivos.length !== 1) {
            mostrarMensaje(
                'Selecciona solamente una imagen.',
                true
            );

            return;
        }

        seleccionarArchivo(archivos[0]);
    });

    // ==========================================
    // PETICIONES AL SERVIDOR
    // ==========================================

    async function solicitarImagen(eliminacion = false) {
        if (guardando || !botonActual) return;

        const tipo = botonActual.dataset.tipo;
        const id = Number(botonActual.dataset.id);

        if (
            !Object.hasOwn(catalogos, tipo) ||
            !Number.isSafeInteger(id) ||
            id < 1
        ) {
            mostrarMensaje('Registro inválido.', true);
            return;
        }

        if (!eliminacion && !archivoSeleccionado) {
            return;
        }

        const endpoint =
            `/admin/imagenes/${tipo}/${id}` +
            (eliminacion ? '/eliminar' : '');

        const opciones = {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'X-Snacks-Imagen': '1'
            }
        };

        if (!eliminacion) {
            const datos = new FormData();

            datos.append('imagen', archivoSeleccionado);

            opciones.body = datos;
        }

        guardando = true;

        mostrarMensaje('');
        actualizarControles();

        try {
            const respuesta = await fetch(
                endpoint,
                opciones
            );

            const contenido =
                respuesta.headers.get('content-type') || '';

            if (!contenido.includes('application/json')) {
                throw new Error(
                    respuesta.redirected
                        ? 'Tu sesión pudo haber expirado. Inicia sesión nuevamente.'
                        : 'No se pudo procesar la imagen.'
                );
            }

            const datos = await respuesta.json();

            if (!respuesta.ok || !datos.ok) {
                throw new Error(
                    datos.error || 'No se pudo guardar la imagen.'
                );
            }

            botonActual.dataset.imagen =
                datos.imagen || '';

            actualizarTarjeta(
                botonActual,
                datos.imagen
            );

            restaurarImagenActual();

            mostrarMensaje(
                datos.mensaje ||
                'Operación realizada correctamente.'
            );

        } catch (error) {
            mostrarMensaje(error.message, true);

        } finally {
            guardando = false;
            actualizarControles();
        }
    }

    // ==========================================
    // GUARDAR O QUITAR FOTOGRAFÍA
    // ==========================================

    form.addEventListener('submit', event => {
        event.preventDefault();

        solicitarImagen();
    });

    eliminar.addEventListener('click', () => {
        if (guardando || !botonActual) return;

        if (window.confirm(
            '¿Deseas quitar la imagen de este registro?'
        )) {
            solicitarImagen(true);
        }
    });

    // ==========================================
    // CERRAR VENTANA
    // ==========================================

    document.querySelectorAll('[data-cerrar-imagen]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (!guardando) {
                    dialog.close();
                }
            });
        });

    dialog.addEventListener('cancel', event => {
        if (guardando) {
            event.preventDefault();
        }
    });

    dialog.addEventListener('close', () => {
        limpiarTemporal();

        archivoSeleccionado = null;
        botonActual = null;

        input.value = '';

        $('imagenArchivoNombre').textContent = '';

        preview.removeAttribute('src');
        preview.hidden = true;
        placeholder.hidden = false;

        drop.classList.remove('arrastrando');

        mostrarMensaje('');
        actualizarControles();
    });

})();
