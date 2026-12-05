
// ==========================================
// SNACKS & MORE
// INTERACCIONES DEL LOGIN
// ==========================================

document.addEventListener('DOMContentLoaded', () => {

    const form = document.getElementById('loginForm');

    const username = document.getElementById('username');

    const password = document.getElementById('password');

    const togglePassword =
        document.getElementById('togglePassword');

    const togglePasswordText =
        document.getElementById('togglePasswordText');

    const submitButton =
        document.getElementById('submitButton');

    // ======================================
    // MOSTRAR / OCULTAR CONTRASEÑA
    // ======================================

    if (togglePassword && password) {

        togglePassword.addEventListener('click', () => {

            const estaOculta =
                password.type === 'password';

            password.type = estaOculta
                ? 'text'
                : 'password';

            togglePassword.setAttribute(
                'aria-pressed',
                String(estaOculta)
            );

            togglePassword.setAttribute(
                'aria-label',
                estaOculta
                    ? 'Ocultar contraseña'
                    : 'Mostrar contraseña'
            );

            if (togglePasswordText) {
                togglePasswordText.textContent =
                    estaOculta
                        ? 'Ocultar'
                        : 'Mostrar';
            }

            password.focus();

        });

    }

    // ======================================
    // LIMPIAR ESPACIOS DEL USUARIO
    // ======================================

    if (username) {

        username.addEventListener('blur', () => {
            username.value = username.value.trim();
        });

    }

    // ======================================
    // ANIMACIÓN AL ENVIAR FORMULARIO
    // ======================================

    if (form && submitButton) {

        form.addEventListener('submit', event => {

            if (username) {
                username.value = username.value.trim();
            }

            if (!form.checkValidity()) {
                return;
            }

            // Evita envíos repetidos.
            if (submitButton.disabled) {
                event.preventDefault();
                return;
            }

            submitButton.disabled = true;

            submitButton.classList.add('is-loading');

            submitButton.setAttribute(
                'aria-busy',
                'true'
            );

            const texto =
                submitButton.querySelector('.button-text');

            if (texto) {
                texto.textContent =
                    'Verificando acceso...';
            }

        });

    }

    // ======================================
    // RESTAURAR BOTÓN AL VOLVER EN NAVEGADOR
    // ======================================

    window.addEventListener('pageshow', () => {

        if (!submitButton) return;

        submitButton.disabled = false;

        submitButton.classList.remove('is-loading');

        submitButton.removeAttribute('aria-busy');

        const texto =
            submitButton.querySelector('.button-text');

        if (texto) {
            texto.textContent =
                'Iniciar sesión';
        }

    });

});
