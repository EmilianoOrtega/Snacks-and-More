
const jwt = require('jsonwebtoken');
const bcryptjs = require('bcryptjs');
const crypto = require('crypto');

const conexion = require('../database/db');
const exigirTurnoCajero = require('../middlewares/turnoCajero');

const db = conexion.promise();

const ROLES = [
    'admin',
    'cajero',
    'cocina',
    'repartidor'
];

const PERSONAL = '/users';

// ==========================================
// FUNCIONES AUXILIARES
// ==========================================

function texto(valor) {
    return typeof valor === 'string' ? valor : '';
}

function idValido(valor) {
    return Number.isSafeInteger(Number(valor)) &&
        Number(valor) > 0 &&
        Number(valor) <= 2147483647;
}

function esAdmin(req) {
    return req.usuario?.rol === 'admin';
}

function fallo(mensaje) {
    const error = new Error(mensaje);
    error.controlado = true;
    return error;
}

function regresar(res, mensaje, correcto = false) {
    return res.redirect(
        PERSONAL + '?' +
        (correcto ? 'ok=' : 'error=') +
        encodeURIComponent(mensaje)
    );
}

function renderLogin(res, mensaje, username = '', status = 401) {
    res.set('Cache-Control', 'no-store');

    return res.status(status).render('login', {
        error: mensaje,
        username
    });
}

function limpiarSesion(res) {
    res.clearCookie('jwt', {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production'
    });
}

function datosPersonales(body) {
    const nombre = texto(body.nombre).trim();
    const apellido = texto(body.apellido).trim();
    const username = texto(body.username).trim();

    if (
        !nombre ||
        !apellido ||
        !username ||
        nombre.length > 100 ||
        apellido.length > 100 ||
        username.length > 50 ||
        /\s/.test(username)
    ) {
        throw fallo(
            'Revisa el nombre, apellido y usuario. ' +
            'El usuario no puede contener espacios.'
        );
    }

    return { nombre, apellido, username };
}

function validarPassword(password, confirmacion) {
    if (password.length < 10) {
        throw fallo(
            'La nueva contraseña debe tener al menos 10 caracteres.'
        );
    }

    if (Buffer.byteLength(password, 'utf8') > 72) {
        throw fallo(
            'La contraseña supera el tamaño permitido.'
        );
    }

    if (password !== confirmacion) {
        throw fallo('Las contraseñas no coinciden.');
    }
}

// ==========================================
// PROTECCIÓN DE FORMULARIOS
// ==========================================

function generarCsrf(req) {
    return crypto
        .createHmac('sha256', process.env.JWT_SECRETO)
        .update('personal:' + req.cookies.jwt)
        .digest('hex');
}

function validarFormulario(req, res) {
    if (!esAdmin(req)) {
        res.status(403).send(
            'Acceso restringido a Administración.'
        );
        return false;
    }

    const recibido = texto(req.body?._csrf);
    const esperado = generarCsrf(req);

    if (
        !/^[a-f0-9]{64}$/.test(recibido) ||
        !crypto.timingSafeEqual(
            Buffer.from(recibido),
            Buffer.from(esperado)
        )
    ) {
        res.status(403).send(
            'Formulario inválido o sesión expirada. Recarga la página.'
        );

        return false;
    }

    return true;
}

// ==========================================
// TRANSACCIONES
// ==========================================

async function transaccion(operacion) {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const resultado = await operacion(connection);

        await connection.commit();

        return resultado;

    } catch (error) {

        await connection.rollback().catch(console.error);

        throw error;

    } finally {

        connection.release();

    }
}

async function verificarAdministrador(connection, req) {
    const passwordActual = texto(req.body?.password_actual);

    if (!passwordActual || passwordActual.length > 1024) {
        throw fallo(
            'Confirma tu contraseña de administrador.'
        );
    }

    const [filas] = await connection.query(`
        SELECT id, password, rol, activo, version_sesion

        FROM usuarios

        WHERE id = ?

        FOR UPDATE

    `, [req.usuario.id]);

    const admin = filas[0];

    if (
        !admin ||
        Number(admin.activo) !== 1 ||
        admin.rol !== 'admin' ||
        Number(admin.version_sesion) !== req.versionSesion
    ) {
        throw fallo('Tu sesión ya no es válida.');
    }

    const correcta = await bcryptjs.compare(
        passwordActual,
        admin.password
    );

    if (!correcta) {
        throw fallo(
            'Tu contraseña de administrador es incorrecta.'
        );
    }

    return admin;
}

function manejarError(res, error, mensaje) {

    if (error.code === 'ER_DUP_ENTRY') {
        return regresar(
            res,
            'Ese nombre de usuario ya está registrado.'
        );
    }

    if ([
        'ER_LOCK_DEADLOCK',
        'ER_LOCK_WAIT_TIMEOUT'
    ].includes(error.code)) {
        return regresar(
            res,
            'Otra operación está modificando el personal. Intenta nuevamente.'
        );
    }

    if (error.controlado) {
        return regresar(res, error.message);
    }

    console.error(
        'Error en administración de personal:',
        error.code || 'ERROR_INTERNO'
    );

    return regresar(res, mensaje);
}

// ==========================================
// 1. REGISTRO PÚBLICO DESHABILITADO
// ==========================================

exports.register = (req, res) => {

    return res.status(403).send(
        'El registro público está deshabilitado.'
    );

};

// ==========================================
// 2. INICIAR SESIÓN
// ==========================================

exports.login = async (req, res) => {

    const username = texto(req.body?.username).trim();
    const password = texto(req.body?.password);

    if (
        !username ||
        !password ||
        username.length > 50 ||
        password.length > 1024
    ) {
        return renderLogin(
            res,
            'Ingresa un usuario y contraseña válidos.',
            username,
            400
        );
    }

    try {

        const [usuarios] = await db.query(`
            SELECT
                id,
                username,
                password,
                rol,
                activo,
                version_sesion

            FROM usuarios

            WHERE username = ?

            LIMIT 1

        `, [username]);

        const usuario = usuarios[0];

        if (
            !usuario ||
            Number(usuario.activo) !== 1
        ) {
            return renderLogin(
                res,
                'Usuario o contraseña incorrectos.',
                username
            );
        }

        const correcta = await bcryptjs.compare(
            password,
            usuario.password
        );

        if (!correcta) {
            return renderLogin(
                res,
                'Usuario o contraseña incorrectos.',
                username
            );
        }

        if (!process.env.JWT_SECRETO) {
            throw new Error(
                'JWT_SECRETO no configurado.'
            );
        }

        const token = jwt.sign(
            {
                id: usuario.id,
                version: Number(usuario.version_sesion)
            },
            process.env.JWT_SECRETO,
            {
                algorithm: 'HS256',
                expiresIn:
                    process.env.JWT_TIEMPO_EXPIRA || '8h'
            }
        );

        const configuracion = Number(
            process.env.JWT_COOKIE_EXPIRES
        );

        const dias =
            Number.isFinite(configuracion) &&
            configuracion > 0
                ? configuracion
                : 1;

        res.cookie('jwt', token, {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/',
            maxAge: dias * 24 * 60 * 60 * 1000
        });

        // ==========================================
        // CAJERO: ENTRAR PRIMERO A MI CAJA
        // ==========================================

        if (usuario.rol === 'cajero') {

            return res.redirect('/caja/turno');

        }

        // Los demás roles conservan su acceso habitual.
        return res.redirect('/');

    } catch (error) {

        console.error(
            'Error al iniciar sesión:',
            error.code || error.name
        );

        return renderLogin(
            res,
            'No fue posible iniciar sesión.',
            username,
            500
        );

    }

};

// ==========================================
// 3. VERIFICAR SESIÓN Y TURNO
// ==========================================

exports.isauthenticated = async (req, res, next) => {

    const token = req.cookies?.jwt;

    if (!token) {
        return res.redirect('/login');
    }

    try {

        const datos = jwt.verify(
            token,
            process.env.JWT_SECRETO,
            { algorithms: ['HS256'] }
        );

        if (
            !idValido(datos.id) ||
            !Number.isSafeInteger(datos.version)
        ) {
            limpiarSesion(res);

            return res.redirect('/login');
        }

        const [usuarios] = await db.query(`
            SELECT
                id,
                nombre,
                apellido,
                username,
                rol,
                activo,
                version_sesion

            FROM usuarios

            WHERE id = ?

            LIMIT 1

        `, [datos.id]);

        const usuario = usuarios[0];

        if (
            !usuario ||
            Number(usuario.activo) !== 1 ||
            Number(usuario.version_sesion) !== datos.version
        ) {
            limpiarSesion(res);

            return res.redirect('/login');
        }

        req.usuario = {
            id: usuario.id,
            nombre: usuario.nombre,
            apellido: usuario.apellido,
            username: usuario.username,
            rol: usuario.rol
        };

        req.versionSesion = Number(
            usuario.version_sesion
        );

        // ==========================================
        // VALIDAR CAJA ABIERTA PARA EL CAJERO
        // ==========================================

        return exigirTurnoCajero(req, res, next);

    } catch (error) {

        limpiarSesion(res);

        return res.redirect('/login');

    }

};

// ==========================================
// 4. VERIFICAR ADMINISTRADOR
// ==========================================

exports.soloAdmin = (req, res, next) => {

    if (!esAdmin(req)) {

        return res.status(403).send(
            'Acceso restringido a Administración.'
        );

    }

    return next();

};

// ==========================================
// 5. ACTUALIZACIÓN DE NOMBRE ANTERIOR
// ==========================================

exports.updateName = async (req, res) => {

    if (!req.usuario?.id) {
        return res.redirect('/login');
    }

    try {

        const nombre = texto(
            req.body?.nuevoNombre
        ).trim();

        const apellido = texto(
            req.body?.nuevoApellido
        ).trim();

        if (
            !nombre ||
            !apellido ||
            nombre.length > 100 ||
            apellido.length > 100
        ) {
            return res.redirect('/');
        }

        await db.query(`
            UPDATE usuarios

            SET nombre = ?,
                apellido = ?

            WHERE id = ?
              AND activo = 1
              AND version_sesion = ?

        `, [
            nombre,
            apellido,
            req.usuario.id,
            req.versionSesion
        ]);

        return res.redirect('/');

    } catch (error) {

        return res.status(500).send(
            'No se pudo actualizar el perfil.'
        );

    }

};

// ==========================================
// 6. MOSTRAR PANEL DE PERSONAL
// ==========================================

exports.listUsers = async (req, res) => {

    if (!esAdmin(req)) {
        return res.status(403).send(
            'Acceso restringido.'
        );
    }

    try {

        const [users] = await db.query(`
            SELECT
                u.id,
                u.nombre,
                u.apellido,
                u.username,
                u.rol,
                u.activo,

                DATE_FORMAT(
                    u.creado_en,
                    '%d/%m/%Y'
                ) AS fecha_registro,

                EXISTS (
                    SELECT 1

                    FROM turnos_caja t

                    WHERE t.cajero_id = u.id
                      AND t.estado = 'abierto'

                ) AS turno_abierto

            FROM usuarios u

            ORDER BY
                u.activo DESC,
                u.nombre,
                u.apellido

        `);

        const perfil = users.find(
            u => Number(u.id) === Number(req.usuario.id)
        );

        if (
            !perfil ||
            Number(perfil.activo) !== 1 ||
            perfil.rol !== 'admin'
        ) {
            limpiarSesion(res);

            return res.redirect('/login');
        }

        res.set('Cache-Control', 'no-store');

        return res.render('users', {
            usuario: req.usuario,
            usuarioActivo: req.usuario,
            perfil,
            users,
            csrfToken: generarCsrf(req),
            mensaje: req.query.ok || '',
            error: req.query.error || ''
        });

    } catch (error) {

        console.error(
            'Error al consultar personal:',
            error.code || error.name
        );

        return res.status(500).send(
            'No se pudo consultar el personal.'
        );

    }

};

// ==========================================
// 7. REGISTRAR NUEVO EMPLEADO
// ==========================================

exports.crearEmpleado = async (req, res) => {

    if (!validarFormulario(req, res)) return;

    try {

        const body = req.body || {};
        const datos = datosPersonales(body);

        const rol = texto(body.rol);
        const password = texto(body.password);

        if (!ROLES.includes(rol)) {
            throw fallo('Selecciona un rol válido.');
        }

        validarPassword(
            password,
            texto(body.confirmar_password)
        );

        const hash = await bcryptjs.hash(password, 12);

        await transaccion(async connection => {

            await verificarAdministrador(connection, req);

            await connection.query(`
                INSERT INTO usuarios (
                    nombre,
                    apellido,
                    username,
                    password,
                    rol,
                    activo
                )

                VALUES (?, ?, ?, ?, ?, 1)

            `, [
                datos.nombre,
                datos.apellido,
                datos.username,
                hash,
                rol
            ]);

        });

        return regresar(
            res,
            'Empleado registrado correctamente.',
            true
        );

    } catch (error) {

        return manejarError(
            res,
            error,
            'No se pudo registrar al empleado.'
        );

    }

};

// ==========================================
// 8. EDITAR PERFIL PROPIO
// ==========================================

exports.actualizarPerfil = async (req, res) => {

    if (!validarFormulario(req, res)) return;

    try {

        const datos = datosPersonales(req.body || {});

        const cerrarSesion = await transaccion(
            async connection => {

                await verificarAdministrador(connection, req);

                const [filas] = await connection.query(`
                    SELECT username

                    FROM usuarios

                    WHERE id = ?

                    FOR UPDATE

                `, [req.usuario.id]);

                const cambioUsuario =
                    filas[0].username !== datos.username;

                await connection.query(`
                    UPDATE usuarios

                    SET nombre = ?,
                        apellido = ?,
                        username = ?,
                        version_sesion = version_sesion + ?

                    WHERE id = ?

                `, [
                    datos.nombre,
                    datos.apellido,
                    datos.username,
                    cambioUsuario ? 1 : 0,
                    req.usuario.id
                ]);

                return cambioUsuario;

            }
        );

        if (cerrarSesion) {

            limpiarSesion(res);

            return res.redirect('/login');

        }

        return regresar(
            res,
            'Tu perfil fue actualizado correctamente.',
            true
        );

    } catch (error) {

        return manejarError(
            res,
            error,
            'No se pudo actualizar tu perfil.'
        );

    }

};

// ==========================================
// 9. CAMBIAR CONTRASEÑA PROPIA
// ==========================================

exports.cambiarPassword = async (req, res) => {

    if (!validarFormulario(req, res)) return;

    try {

        const password = texto(req.body?.password);

        validarPassword(
            password,
            texto(req.body?.confirmar_password)
        );

        const hash = await bcryptjs.hash(password, 12);

        await transaccion(async connection => {

            await verificarAdministrador(connection, req);

            await connection.query(`
                UPDATE usuarios

                SET password = ?,
                    version_sesion = version_sesion + 1

                WHERE id = ?

            `, [
                hash,
                req.usuario.id
            ]);

        });

        limpiarSesion(res);

        return res.redirect('/login');

    } catch (error) {

        return manejarError(
            res,
            error,
            'No se pudo cambiar tu contraseña.'
        );

    }

};

// ==========================================
// 10. EDITAR EMPLEADO
// ==========================================

exports.updateUser = async (req, res) => {

    if (!validarFormulario(req, res)) return;

    const id = Number(req.params.id);

    if (!idValido(id)) {
        return regresar(res, 'Empleado inválido.');
    }

    if (id === Number(req.usuario.id)) {
        return regresar(
            res,
            'Utiliza Mi perfil para actualizar tus propios datos.'
        );
    }

    try {

        const body = req.body || {};

        const datos = datosPersonales(body);
        const rol = texto(body.rol);
        const activo = texto(body.activo);
        const password = texto(body.password);
        const confirmacion = texto(body.confirmar_password);

        if (
            !ROLES.includes(rol) ||
            !['0', '1'].includes(activo)
        ) {
            throw fallo(
                'Revisa el rol y estado del empleado.'
            );
        }

        let hash = null;

        if (password || confirmacion) {

            validarPassword(password, confirmacion);

            hash = await bcryptjs.hash(password, 12);

        }

        const nuevoActivo = Number(activo);

        await transaccion(async connection => {

            await verificarAdministrador(connection, req);

            const [filas] = await connection.query(`
                SELECT
                    id,
                    username,
                    password,
                    rol,
                    activo

                FROM usuarios

                WHERE id = ?

                FOR UPDATE

            `, [id]);

            const anterior = filas[0];

            if (!anterior) {
                throw fallo('El empleado no existe.');
            }

            if (
                nuevoActivo === 0 ||
                !['admin', 'cajero'].includes(rol)
            ) {

                const [turnos] = await connection.query(`
                    SELECT id

                    FROM turnos_caja

                    WHERE cajero_id = ?
                      AND estado = 'abierto'

                    LIMIT 1

                    FOR UPDATE

                `, [id]);

                if (turnos.length) {

                    throw fallo(
                        'El empleado debe cerrar su turno de caja ' +
                        'antes de desactivarlo o retirarle los permisos de caja.'
                    );

                }

            }

            const invalidarSesiones =
                anterior.username !== datos.username ||
                anterior.rol !== rol ||
                Number(anterior.activo) !== nuevoActivo ||
                hash !== null;

            await connection.query(`
                UPDATE usuarios

                SET nombre = ?,
                    apellido = ?,
                    username = ?,
                    rol = ?,
                    activo = ?,
                    password = ?,
                    version_sesion = version_sesion + ?

                WHERE id = ?

            `, [
                datos.nombre,
                datos.apellido,
                datos.username,
                rol,
                nuevoActivo,
                hash || anterior.password,
                invalidarSesiones ? 1 : 0,
                id
            ]);

        });

        return regresar(
            res,
            nuevoActivo === 1
                ? 'Empleado actualizado correctamente.'
                : 'Cuenta desactivada. Su historial fue conservado.',
            true
        );

    } catch (error) {

        return manejarError(
            res,
            error,
            'No se pudo actualizar al empleado.'
        );

    }

};

// ==========================================
// 11. ELIMINACIÓN DEFINITIVA DESHABILITADA
// ==========================================

exports.deleteUser = (req, res) => {

    return res.status(405).send(
        'La eliminación definitiva está deshabilitada. ' +
        'Utiliza Administración de personal.'
    );

};

// ==========================================
// 12. CERRAR SESIÓN
// ==========================================

exports.logout = (req, res) => {

    limpiarSesion(res);

    return res.redirect('/login');

};
