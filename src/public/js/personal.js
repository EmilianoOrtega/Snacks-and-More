
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    function normalizar(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    // ==========================================
    // CERRAR AVISOS
    // ==========================================

    document.querySelectorAll('[data-cerrar-aviso]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                const aviso = boton.closest('.ev-alert');

                if (aviso) aviso.hidden = true;
            });
        });

    // ==========================================
    // FILTRAR PERSONAL
    // ==========================================

    const buscar = $('buscarPersonal');
    const filtroRol = $('filtroRolPersonal');
    const filtroEstado = $('filtroEstadoPersonal');

    const empleados = [
        ...document.querySelectorAll('[data-empleado]')
    ];

    function filtrarPersonal() {
        const texto = normalizar(buscar.value);
        const rol = filtroRol.value;
        const estado = filtroEstado.value;

        let visibles = 0;

        empleados.forEach(fila => {
            const coincideTexto = normalizar(
                fila.dataset.busqueda
            ).includes(texto);

            const coincideRol =
                rol === 'todos' ||
                fila.dataset.rol === rol;

            const coincideEstado =
                estado === 'todos' ||
                fila.dataset.activo === estado;

            const visible =
                coincideTexto &&
                coincideRol &&
                coincideEstado;

            fila.hidden = !visible;

            if (visible) visibles++;
        });

        $('cantidadPersonal').textContent = visibles;

        $('personalVacio').hidden = visibles !== 0;
    }

    buscar.addEventListener('input', filtrarPersonal);

    filtroRol.addEventListener(
        'change', filtrarPersonal
    );

    filtroEstado.addEventListener(
        'change', filtrarPersonal
    );

    $('limpiarPersonal').addEventListener('click', () => {
        buscar.value = '';
        filtroRol.value = 'todos';
        filtroEstado.value = 'todos';

        filtrarPersonal();
    });

    // ==========================================
    // VENTANAS EMERGENTES
    // ==========================================

    document.querySelectorAll('[data-abrir-dialog]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                const dialog = $(boton.dataset.abrirDialog);

                if (dialog && !dialog.open) {
                    dialog.showModal();
                }
            });
        });

    document.querySelectorAll('dialog')
        .forEach(dialog => {
            const form = dialog.querySelector(
                '[data-personal-form]'
            );

            if (!form) return;

            dialog.querySelectorAll('[data-cerrar-dialog]')
                .forEach(boton => {
                    boton.addEventListener('click', () => {
                        if (form.dataset.enviando !== '1') {
                            dialog.close();
                        }
                    });
                });

            dialog.addEventListener('cancel', event => {
                if (form.dataset.enviando === '1') {
                    event.preventDefault();
                }
            });

            // Borrar credenciales al cerrar la ventana.
            dialog.addEventListener('close', () => {
                form.reset();

                form.querySelectorAll(
                    'input[name="password"], ' +
                    'input[name="confirmar_password"], ' +
                    'input[name="password_actual"]'
                ).forEach(input => {
                    input.type = 'password';
                    input.value = '';
                    input.setCustomValidity('');
                });
            });
        });

    // ==========================================
    // NUEVO EMPLEADO
    // ==========================================

    const dialogEmpleado = $('empleadoDialog');
    const formEmpleado = $('formEmpleado');

    const password = $('empleadoPassword');
    const confirmarPassword = $('empleadoConfirmarPassword');

    function abrirEmpleadoNuevo() {
        formEmpleado.reset();

        formEmpleado.action = '/users/nuevo';

        formEmpleado.dataset.confirmar =
            '¿Confirmas el registro del empleado?';

        $('tituloEmpleado').textContent =
            'Nuevo empleado';

        $('subtituloEmpleado').textContent =
            'Registra sus datos y permisos.';

        $('guardarEmpleado').textContent =
            'Registrar empleado';

        $('bloqueEstadoEmpleado').hidden = true;
        $('empleadoActivo').disabled = true;
        $('avisoTurnoEmpleado').hidden = true;

        password.required = true;
        confirmarPassword.required = true;

        password.type = 'password';
        confirmarPassword.type = 'password';

        password.setCustomValidity('');
        confirmarPassword.setCustomValidity('');

        $('etiquetaPasswordEmpleado').textContent =
            'Contraseña inicial';

        $('notaPasswordEmpleado').textContent =
            'La contraseña debe contener al menos 10 caracteres.';

        if (!dialogEmpleado.open) {
            dialogEmpleado.showModal();
        }
    }

    $('nuevoEmpleado').addEventListener(
        'click', abrirEmpleadoNuevo
    );

    // ==========================================
    // EDITAR EMPLEADO
    // ==========================================

    document.querySelectorAll('[data-editar-empleado]')
        .forEach(boton => {
            boton.addEventListener('click', () => {
                const datos = boton.dataset;

                formEmpleado.reset();

                formEmpleado.action =
                    '/update-user/' +
                    encodeURIComponent(datos.id);

                formEmpleado.dataset.confirmar =
                    '¿Confirmas los cambios de este empleado?';

                $('tituloEmpleado').textContent =
                    'Editar empleado';

                $('subtituloEmpleado').textContent =
                    datos.nombre + ' ' + datos.apellido;

                $('guardarEmpleado').textContent =
                    'Guardar cambios';

                $('empleadoNombre').value = datos.nombre;
                $('empleadoApellido').value = datos.apellido;
                $('empleadoUsername').value = datos.username;

                formEmpleado.querySelectorAll(
                    'input[name="rol"]'
                ).forEach(input => {
                    input.checked = input.value === datos.rol;
                });

                $('bloqueEstadoEmpleado').hidden = false;

                $('empleadoActivo').disabled = false;
                $('empleadoActivo').value = datos.activo;

                $('avisoTurnoEmpleado').hidden =
                    datos.turno !== '1';

                // La contraseña es opcional al editar.
                password.required = false;
                confirmarPassword.required = false;

                password.value = '';
                confirmarPassword.value = '';

                password.type = 'password';
                confirmarPassword.type = 'password';

                password.setCustomValidity('');
                confirmarPassword.setCustomValidity('');

                $('etiquetaPasswordEmpleado').textContent =
                    'Nueva contraseña (opcional)';

                $('notaPasswordEmpleado').textContent =
                    'Deja ambas contraseñas vacías para conservar la actual.';

                if (!dialogEmpleado.open) {
                    dialogEmpleado.showModal();
                }
            });
        });

    // ==========================================
    // MOSTRAR U OCULTAR NUEVA CONTRASEÑA
    // ==========================================

    const verPassword = formEmpleado.querySelector(
        '[data-ver-password]'
    );

    verPassword.addEventListener('change', () => {
        const tipo = verPassword.checked
            ? 'text'
            : 'password';

        password.type = tipo;
        confirmarPassword.type = tipo;
    });

    // ==========================================
    // VALIDACIÓN DE CONTRASEÑAS
    // ==========================================

    document.querySelectorAll('[data-personal-form]')
        .forEach(form => {
            const nueva = form.querySelector(
                'input[name="password"]'
            );

            const confirmacion = form.querySelector(
                'input[name="confirmar_password"]'
            );

            function validarPasswords() {
                if (!nueva || !confirmacion) return true;

                nueva.setCustomValidity('');
                confirmacion.setCustomValidity('');

                if (!nueva.value && !confirmacion.value) {
                    return !nueva.required;
                }

                if (nueva.value.length < 10) {
                    nueva.setCustomValidity(
                        'La contraseña debe tener al menos 10 caracteres.'
                    );

                    return false;
                }

                const bytes = new TextEncoder()
                    .encode(nueva.value).length;

                if (bytes > 72) {
                    nueva.setCustomValidity(
                        'La contraseña supera el tamaño permitido.'
                    );

                    return false;
                }

                if (nueva.value !== confirmacion.value) {
                    confirmacion.setCustomValidity(
                        'Las contraseñas no coinciden.'
                    );

                    return false;
                }

                return true;
            }

            nueva?.addEventListener('input', validarPasswords);

            confirmacion?.addEventListener(
                'input', validarPasswords
            );

            // ==========================================
            // CONFIRMACIONES Y PREVENCIÓN DE DOBLE ENVÍO
            // ==========================================

            form.addEventListener('submit', event => {
                if (
                    !validarPasswords() ||
                    !form.reportValidity()
                ) {
                    event.preventDefault();
                    form.reportValidity();
                    return;
                }

                if (form.dataset.enviando === '1') {
                    event.preventDefault();
                    return;
                }

                if (
                    form.dataset.confirmar &&
                    !window.confirm(form.dataset.confirmar)
                ) {
                    event.preventDefault();
                    return;
                }

                form.dataset.enviando = '1';

                form.querySelectorAll('button[type="submit"]')
                    .forEach(boton => {
                        boton.disabled = true;
                        boton.textContent = 'Guardando...';
                    });
            });
        });

    // ==========================================
    // EVITAR REUTILIZAR FORMULARIOS ANTIGUOS
    // ==========================================

    window.addEventListener('pageshow', event => {
        if (event.persisted) {
            window.location.reload();
        }
    });

    filtrarPersonal();

})();
