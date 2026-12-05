
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const form = $('formProducto');
    const dialog = $('productoDialog');
    const formRapido = $('formIngredienteRapido');
    const dialogRapido = $('ingredienteRapidoDialog');
    const formEliminar = $('formEliminar');
    const dialogEliminar = $('eliminarDialog');

    if (!form || !dialog) return;

    const campo = nombre => form.elements.namedItem(nombre);
    const rapido = nombre => formRapido.elements.namedItem(nombre);

    const categoria = $('categoriaProducto');
    const tipo = $('tipoProducto');
    const lista = $('listaIngredientes');
    const plantilla = $('plantillaIngrediente');

    const ingredientes = JSON.parse(
        $('datosIngredientes').textContent
    );

    const cards = [
        ...document.querySelectorAll('.producto-card')
    ];

    const tabs = [
        ...document.querySelectorAll('[data-categoria-filtro]')
    ];

    let categoriaFiltro = 'todos';
    let guardando = false;

    let categoriaAnterior = '';
    let tipoAnterior = '';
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

    function idValido(valor) {
        const id = Number(valor);
        return Number.isSafeInteger(id) && id > 0;
    }

    // ==========================================
    // FILTROS DEL CATÁLOGO
    // ==========================================

    function filtrarCatalogo() {
        const busqueda = normalizar(
            $('buscarProducto').value
        );

        const estado = $('filtroEstado').value;

        let visibles = 0;

        cards.forEach(card => {
            const texto = normalizar(
                `${card.dataset.nombre} ${card.dataset.tipo}`
            );

            const visible =
                texto.includes(busqueda) &&

                (
                    categoriaFiltro === 'todos' ||
                    card.dataset.categoria === categoriaFiltro
                ) &&

                (
                    estado === 'todos' ||
                    card.dataset.activo === estado
                );

            card.hidden = !visible;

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
                tab.setAttribute('aria-pressed', String(activo));
            });

            filtrarCatalogo();
        });
    });

    $('buscarProducto').addEventListener(
        'input', filtrarCatalogo
    );

    $('filtroEstado').addEventListener(
        'change', filtrarCatalogo
    );

    // Si no carga una fotografía, mostrar
    // el símbolo de respaldo.
    document.querySelectorAll('.producto-imagen img')
        .forEach(img => {
            img.addEventListener('error', () => img.remove());

            if (img.complete && !img.naturalWidth) {
                img.remove();
            }
        });

    // ==========================================
    // TIPOS DE PRODUCTO
    // ==========================================

    function filtrarTipos() {
        tipo.querySelectorAll('option[data-categoria]')
            .forEach(opcion => {
                const compatible =
                    opcion.dataset.categoria === categoria.value;

                opcion.hidden = !compatible;
                opcion.disabled = !compatible;
            });

        if (tipo.selectedOptions[0]?.disabled) {
            tipo.value = '';
        }

        tipo.disabled = !categoria.value;
    }

    function actualizarSabores() {
        const opcion = tipo.selectedOptions[0];

        const maximo = Number(
            opcion?.dataset.sabores || 0
        );

        $('avisoSabores').textContent = !tipo.value

            ? 'Selecciona un tipo de producto.'

            : maximo > 0

                ? `En caja se podrán elegir entre 1 y ${maximo} sabores distintos.`

                : 'Este tipo de producto no requiere elegir sabores.';

        $('btnNuevoIngrediente').disabled = !tipo.value;
    }

    function compatibles() {
        return ingredientes.filter(ing =>
            ing.categoria === categoria.value &&
            Number(ing.es_sabor) !== 1 &&
            Number(ing.es_aderezo) !== 1 &&
            (ing.tipos || []).map(Number)
                .includes(Number(tipo.value))
        );
    }

    // ==========================================
    // CONTROLES DE RECETAS
    // ==========================================

    function actualizarCantidadSeleccionados() {
        const cantidad = lista.querySelectorAll(
            '.usar-ingrediente:checked'
        ).length;

        $('totalSeleccionados').textContent =
            `${cantidad} seleccionados`;
    }

    function sincronizarFila(fila) {
        const check = fila.querySelector('.usar-ingrediente');
        const cantidad = fila.querySelector('.cantidad-ingrediente');
        const fijo = fila.querySelector('.obligatorio-ingrediente');

        const maximo = Number(fila.dataset.max);

        cantidad.disabled = !check.checked;
        cantidad.required = check.checked;
        fijo.disabled = !check.checked;

        fila.classList.toggle('seleccionado', check.checked);

        if (!check.checked) {
            cantidad.value = '1';
            fijo.checked = false;
        }

        fila.querySelectorAll('[data-paso]').forEach(boton => {
            const paso = Number(boton.dataset.paso);
            const valor = Number(cantidad.value);

            boton.disabled =
                !check.checked ||
                (paso < 0 && valor <= 1) ||
                (paso > 0 && valor >= maximo);
        });

        actualizarCantidadSeleccionados();
    }

    function crearFila(ing, seleccion = null) {
        const fila = plantilla.content.firstElementChild
            .cloneNode(true);

        const id = Number(ing.id);
        const maximo = Number(ing.max_extra);

        fila.dataset.id = id;
        fila.dataset.max = maximo;

        fila.querySelector('.receta-nombre').textContent =
            ing.nombre;

        fila.querySelector('.receta-precios').textContent =
            'Base: $' + Number(ing.precio_base).toFixed(2) +
            ' · Extra: +$' + Number(ing.precio_extra).toFixed(2) +
            (Number(ing.permite_extra) === 1
                ? ''
                : ' · No disponible como extra');

        fila.querySelector('.receta-maximo').textContent =
            `Cantidad base (máx. ${maximo})`;

        const check = fila.querySelector('.usar-ingrediente');
        const cantidad = fila.querySelector('.cantidad-ingrediente');
        const fijo = fila.querySelector('.obligatorio-ingrediente');

        check.value = id;
        cantidad.name = `cantidad_${id}`;
        cantidad.max = maximo;
        fijo.value = id;

        if (seleccion) {
            check.checked = true;

            // No reducir cantidades antiguas automáticamente.
            cantidad.value = seleccion.cantidad;
            fijo.checked = seleccion.tipo === 'fijo';
        }

        sincronizarFila(fila);

        return fila;
    }

    function obtenerSeleccion() {
        return [...lista.querySelectorAll('.receta-item')]
            .filter(fila =>
                fila.querySelector('.usar-ingrediente').checked
            )
            .map(fila => ({
                ingrediente_id: Number(fila.dataset.id),

                cantidad: Number(
                    fila.querySelector('.cantidad-ingrediente').value
                ),

                tipo: fila.querySelector(
                    '.obligatorio-ingrediente'
                ).checked
                    ? 'fijo'
                    : 'movible'
            }));
    }

    function renderizarReceta(selecciones = []) {
        lista.replaceChildren();

        const disponibles = tipo.value
            ? compatibles()
            : [];

        const seleccionados = new Map(
            selecciones.map(ing => [
                Number(ing.ingrediente_id), ing
            ])
        );

        const fragmento = document.createDocumentFragment();

        disponibles.forEach(ing => {
            fragmento.appendChild(
                crearFila(
                    ing,
                    seleccionados.get(Number(ing.id))
                )
            );
        });

        lista.appendChild(fragmento);

        $('mensajeIngredientes').textContent =
            !tipo.value

                ? 'Selecciona una categoría y un tipo.'

                : disponibles.length === 0

                    ? 'No hay ingredientes compatibles. Puedes registrar uno nuevo.'

                    : 'Selecciona los ingredientes que incluye el producto.';

        actualizarCantidadSeleccionados();
        actualizarSabores();
    }

    lista.addEventListener('change', event => {
        if (event.target.matches(
            '.usar-ingrediente, .cantidad-ingrediente'
        )) {
            sincronizarFila(
                event.target.closest('.receta-item')
            );
        }
    });

    lista.addEventListener('click', event => {
        const boton = event.target.closest('[data-paso]');

        if (!boton || boton.disabled) return;

        const fila = boton.closest('.receta-item');

        const cantidad = fila.querySelector(
            '.cantidad-ingrediente'
        );

        cantidad.value = Math.max(
            1,
            Math.min(
                Number(fila.dataset.max),
                (Number(cantidad.value) || 1) +
                Number(boton.dataset.paso)
            )
        );

        sincronizarFila(fila);
    });

    // ==========================================
    // CAMBIAR CATEGORÍA Y TIPO
    // ==========================================

    function aceptarCambioReceta() {
        return !obtenerSeleccion().length ||
            window.confirm(
                'Cambiar la categoría o el tipo limpiará la selección actual de ingredientes. ¿Continuar?'
            );
    }

    categoria.addEventListener('change', () => {
        if (!aceptarCambioReceta()) {
            categoria.value = categoriaAnterior;
            return;
        }

        tipo.value = '';
        filtrarTipos();

        categoriaAnterior = categoria.value;
        tipoAnterior = '';

        renderizarReceta();
    });

    tipo.addEventListener('change', () => {
        if (!aceptarCambioReceta()) {
            tipo.value = tipoAnterior;
            return;
        }

        tipoAnterior = tipo.value;

        renderizarReceta();
    });

    // ==========================================
    // FORMULARIO NUEVO
    // ==========================================

    function limpiarProducto() {
        form.reset();

        form.action = '/admin/productos/add';

        categoria.value = '';
        tipo.value = '';

        categoriaAnterior = '';
        tipoAnterior = '';

        $('avisoReceta').hidden = true;
        $('confirmarAjusteReceta').checked = false;

        mostrarError($('errorProducto'));

        filtrarTipos();
        renderizarReceta();
    }

    $('nuevoProducto').addEventListener('click', () => {
        if (guardando) return;

        limpiarProducto();

        $('tituloProducto').textContent =
            'Nuevo producto';

        $('guardarProducto').textContent =
            'Guardar producto';

        dialog.showModal();
        dialog.scrollTop = 0;
        campo('nombre').focus();
    });

    // ==========================================
    // EDITAR PRODUCTO
    // ==========================================

    document.querySelectorAll('[data-editar]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                let datos;

                try {
                    datos = JSON.parse(boton.dataset.editar);
                } catch {
                    window.alert(
                        'No se pudieron cargar los datos del producto.'
                    );
                    return;
                }

                if (!idValido(datos.id)) return;

                limpiarProducto();

                form.action =
                    `/admin/productos/editar/${datos.id}`;

                $('tituloProducto').textContent =
                    'Editar producto';

                $('guardarProducto').textContent =
                    'Guardar cambios';

                campo('nombre').value = datos.nombre;
                campo('precio').value = datos.precio;
                categoria.value = datos.categoria;

                filtrarTipos();

                tipo.value = String(
                    datos.tipo_producto_id || ''
                );

                if (tipo.selectedOptions[0]?.disabled) {
                    tipo.value = '';
                }

                categoriaAnterior = categoria.value;
                tipoAnterior = tipo.value;

                renderizarReceta(datos.receta || []);

                // Detectar recetas antiguas incompatibles.
                const disponibles = new Map(
                    compatibles().map(ing => [Number(ing.id), ing])
                );

                const problemas = [];

                if (!tipo.value) {
                    problemas.push(
                        'El tipo anterior ya no está disponible.'
                    );
                }

                (datos.receta || []).forEach(ing => {
                    const actual = disponibles.get(
                        Number(ing.ingrediente_id)
                    );

                    if (!actual) {
                        problemas.push(
                            `${ing.nombre} ya no es compatible o está inactivo.`
                        );

                    } else if (
                        Number(ing.cantidad) > Number(actual.max_extra)
                    ) {
                        problemas.push(
                            `${ing.nombre} supera su máximo actual de porciones.`
                        );
                    }
                });

                if (problemas.length) {
                    $('avisoReceta').hidden = false;

                    $('textoAvisoReceta').textContent =
                        problemas.join(' ') +
                        ' Revisa la receta completa antes de guardar.';
                }

                dialog.showModal();
                dialog.scrollTop = 0;
            });
        });

    // ==========================================
    // PETICIONES AL SERVIDOR
    // ==========================================

    async function solicitarJSON(url, opciones) {
        const respuesta = await fetch(url, {
            credentials: 'same-origin',
            ...opciones,
            headers: {
                Accept: 'application/json',
                ...(opciones.headers || {})
            }
        });

        const contenido =
            respuesta.headers.get('content-type') || '';

        if (!contenido.includes('application/json')) {
            throw new Error(
                respuesta.redirected
                    ? 'Tu sesión pudo haber expirado. Inicia sesión nuevamente.'
                    : 'El servidor no pudo procesar la operación.'
            );
        }

        const datos = await respuesta.json();

        if (!respuesta.ok || datos.ok === false) {
            throw new Error(
                datos.error || 'No se pudo completar la operación.'
            );
        }

        return datos;
    }

    async function guardarFormulario(
        formulario, errorElemento, textoEspera
    ) {
        if (guardando) return;

        const boton = formulario.querySelector(
            'button[type="submit"]'
        );

        const textoAnterior = boton.textContent;

        const datosFormulario = new URLSearchParams(
            new FormData(formulario)
        );

        guardando = true;
        boton.disabled = true;
        boton.textContent = textoEspera;

        mostrarError(errorElemento);

        try {
            const datos = await solicitarJSON(
                formulario.action,
                {
                    method: 'POST',
                    body: datosFormulario
                }
            );

            if (datos.ok !== true) {
                throw new Error('La respuesta no fue válida.');
            }

            window.location.assign(
                '/admin/productos?ok=' +
                encodeURIComponent(datos.mensaje)
            );

        } catch (error) {
            mostrarError(errorElemento, error.message);
            guardando = false;
            boton.disabled = false;
            boton.textContent = textoAnterior;
        }
    }

    // ==========================================
    // GUARDAR PRODUCTO
    // ==========================================

    form.addEventListener('submit', event => {
        event.preventDefault();

        if (guardando || !form.reportValidity()) return;

        const seleccion = obtenerSeleccion();

        if (!seleccion.length) {
            mostrarError(
                $('errorProducto'),
                'Selecciona al menos un ingrediente para la receta.'
            );
            return;
        }

        if (
            !$('avisoReceta').hidden &&
            !$('confirmarAjusteReceta').checked
        ) {
            mostrarError(
                $('errorProducto'),
                'Revisa y acepta los ajustes de la receta.'
            );
            return;
        }

        guardarFormulario(
            form,
            $('errorProducto'),
            'Guardando...'
        );
    });

    // ==========================================
    // CLASIFICACIÓN DEL INGREDIENTE RÁPIDO
    // ==========================================

    function sincronizarClasificacion(origen) {
        const sabor = rapido('es_sabor');
        const aderezo = rapido('es_aderezo');
        const extra = rapido('permite_extra');
        const maximo = rapido('max_extra');

        if (origen === 'sabor' && sabor.checked) {
            aderezo.checked = false;
        }

        if (origen === 'aderezo' && aderezo.checked) {
            sabor.checked = false;
        }

        const especial = sabor.checked || aderezo.checked;

        if (especial) extra.checked = false;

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

    rapido('es_sabor').addEventListener('change', () => {
        sincronizarClasificacion('sabor');
    });

    rapido('es_aderezo').addEventListener('change', () => {
        sincronizarClasificacion('aderezo');
    });

    // ==========================================
    // ABRIR REGISTRO RÁPIDO
    // ==========================================

    $('btnNuevoIngrediente').addEventListener('click', () => {
        if (guardando || !categoria.value || !tipo.value) {
            return;
        }

        formRapido.reset();

        rapido('max_extra').readOnly = false;
        rapido('permite_extra').disabled = false;
        maximoAnterior = '20';

        mostrarError($('errorIngredienteRapido'));

        $('compatibilidadRapida').textContent =
            `${categoria.selectedOptions[0].textContent.trim()} · ` +
            tipo.selectedOptions[0].textContent.trim();

        sincronizarClasificacion();

        dialogRapido.showModal();
        dialogRapido.scrollTop = 0;
        rapido('nombre').focus();
    });

    // ==========================================
    // GUARDAR INGREDIENTE RÁPIDO
    // ==========================================

    formRapido.addEventListener('submit', async event => {
        event.preventDefault();

        if (guardando || !formRapido.reportValidity()) return;

        const boton = formRapido.querySelector(
            'button[type="submit"]'
        );

        const datos = {
            nombre: rapido('nombre').value.trim(),
            categoria: categoria.value,
            tipos_producto: [Number(tipo.value)],
            precio_base: rapido('precio_base').value,
            precio_extra: rapido('precio_extra').value,
            max_extra: rapido('max_extra').value,
            permite_extra: rapido('permite_extra').checked,
            es_sabor: rapido('es_sabor').checked,
            es_aderezo: rapido('es_aderezo').checked
        };

        // Guardar la selección actual para conservarla.
        const seleccion = obtenerSeleccion();

        guardando = true;
        boton.disabled = true;
        boton.textContent = 'Guardando...';

        mostrarError($('errorIngredienteRapido'));

        try {
            const ing = await solicitarJSON(
                '/admin/ingredientes/rapido',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(datos)
                }
            );

            if (!idValido(ing.id)) {
                throw new Error(
                    'No se recibió el identificador del ingrediente.'
                );
            }

            ing.tipos = ing.tipos || datos.tipos_producto;

            ingredientes.push(ing);

            const esSabor = Number(ing.es_sabor) === 1;
            const esAderezo = Number(ing.es_aderezo) === 1;

            if (!esSabor && !esAderezo) {
                seleccion.push({
                    ingrediente_id: Number(ing.id),
                    cantidad: 1,
                    tipo: 'movible'
                });
            }

            renderizarReceta(seleccion);

            $('mensajeIngredientes').textContent = esSabor

                ? 'Sabor registrado. Se seleccionará en el Punto de Venta.'

                : esAderezo

                    ? 'Aderezo registrado. Se seleccionará en caja.'

                    : 'Ingrediente registrado y agregado a la receta.';

            dialogRapido.close();

        } catch (error) {
            mostrarError(
                $('errorIngredienteRapido'),
                error.message
            );

        } finally {
            guardando = false;
            boton.disabled = false;
            boton.textContent = 'Guardar ingrediente';
        }
    });

    // ==========================================
    // ELIMINAR PRODUCTO
    // ==========================================

    document.querySelectorAll('[data-eliminar]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                const id = Number(boton.dataset.eliminar);

                if (!idValido(id)) return;

                formEliminar.action =
                    `/admin/productos/delete/${id}`;

                $('textoEliminar').textContent =
                    `¿Deseas eliminar ${boton.dataset.productoNombre}?`;

                mostrarError($('errorEliminar'));

                dialogEliminar.showModal();
            });
        });

    formEliminar.addEventListener('submit', event => {
        event.preventDefault();

        guardarFormulario(
            formEliminar,
            $('errorEliminar'),
            'Eliminando...'
        );
    });

    // ==========================================
    // CERRAR VENTANAS Y MENSAJES
    // ==========================================

    document.querySelectorAll('[data-cerrar-dialogo]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                if (guardando) return;

                boton.closest('dialog').close();
            });
        });

    [dialog, dialogRapido, dialogEliminar].forEach(ventana => {
        ventana.addEventListener('cancel', event => {
            if (guardando) {
                event.preventDefault();
            }
        });
    });

    $('cerrarMensaje')?.addEventListener('click', event => {
        event.currentTarget.closest('.prod-alert').hidden = true;
    });

    // ==========================================
    // ESTADO INICIAL
    // ==========================================

    limpiarProducto();
    filtrarCatalogo();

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
