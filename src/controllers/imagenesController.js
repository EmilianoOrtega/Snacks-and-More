
const sharp = require('sharp');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const conexion = require('../database/db');
const db = conexion.promise();

const PUBLIC = path.join(__dirname, '../public');

// CATÁLOGOS AUTORIZADOS
const TIPOS = new Map([
    ['productos', 'productos'],
    ['ingredientes', 'ingredientes'],
    ['salones', 'salones_evento'],
    ['brincolines', 'brincolines']
]);

function obtenerRegistro(req) {
    const tipo = req.params.tipo;
    const tabla = TIPOS.get(tipo);
    const id = Number(req.params.id);

    if (!tabla || !Number.isSafeInteger(id) || id < 1) {
        return null;
    }

    return { tipo, tabla, id };
}

function errorRespuesta(res, status, error) {
    return res.status(status).json({
        ok: false,
        error
    });
}

function solicitudAutorizada(req) {
    return (
        req.usuario?.rol === 'admin' &&
        req.get('X-Snacks-Imagen') === '1' &&
        req.get('Sec-Fetch-Site') !== 'cross-site'
    );
}

// ==========================================
// VALIDAR FORMATO REAL DEL ARCHIVO
// ==========================================

function formatoPermitido(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
        return false;
    }

    const jpeg =
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff;

    const png = buffer.subarray(0, 8).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );

    const webp =
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP';

    return jpeg || png || webp;
}

// ==========================================
// CARGAR O REEMPLAZAR IMAGEN
// ==========================================

exports.guardarImagen = async (req, res) => {
    if (!solicitudAutorizada(req)) {
        return errorRespuesta(
            res, 403, 'Solicitud no autorizada.'
        );
    }

    const registro = obtenerRegistro(req);

    if (!registro) {
        return errorRespuesta(
            res, 400, 'Registro inválido.'
        );
    }

    const { tipo, tabla, id } = registro;

    if (!formatoPermitido(req.file?.buffer)) {
        return errorRespuesta(
            res, 415,
            'Solo se permiten imágenes JPG, PNG y WebP.'
        );
    }

    let imagenOptimizada;

    try {
        const procesador = sharp(req.file.buffer, {
            limitInputPixels: 25000000,
            failOn: 'error'
        });

        const metadata = await procesador.metadata();

        if (
            !['jpeg', 'png', 'webp'].includes(metadata.format) ||
            !metadata.width ||
            !metadata.height ||
            (metadata.pages || 1) > 1
        ) {
            return errorRespuesta(
                res, 415,
                'Selecciona una imagen estática válida.'
            );
        }

        imagenOptimizada = await procesador
            .rotate()
            .resize({
                width: 1000,
                height: 1000,
                fit: 'inside',
                withoutEnlargement: true
            })
            .webp({ quality: 82 })
            .toBuffer();

    } catch (error) {
        return errorRespuesta(
            res, 422,
            'La imagen está dañada o supera la resolución permitida.'
        );
    }

    try {
        const [registros] = await db.query(`
            SELECT id
            FROM ${tabla}
            WHERE id = ?
            LIMIT 1
        `, [id]);

        if (!registros.length) {
            return errorRespuesta(
                res, 404, 'El registro no existe.'
            );
        }

        // Crear automáticamente el directorio del catálogo.
        const carpeta = path.join(
            PUBLIC, 'img', tipo, 'subidas'
        );

        await fs.mkdir(carpeta, { recursive: true });

        const nombre = `${randomUUID()}.webp`;
        const archivo = path.join(carpeta, nombre);
        const ruta = `/img/${tipo}/subidas/${nombre}`;

        // Nunca sobrescribir imágenes existentes.
        await fs.writeFile(archivo, imagenOptimizada, {
            flag: 'wx'
        });

        const [resultado] = await db.query(`
            UPDATE ${tabla}
            SET imagen = ?
            WHERE id = ?
        `, [ruta, id]);

        if (!resultado.affectedRows) {
            await fs.unlink(archivo).catch(console.error);

            return errorRespuesta(
                res, 404, 'El registro ya no existe.'
            );
        }

        return res.json({
            ok: true,
            imagen: ruta,
            mensaje: 'Imagen guardada correctamente.'
        });

    } catch (error) {
        console.error('Error al guardar imagen:', error);

        return errorRespuesta(
            res, 500, 'No se pudo guardar la imagen.'
        );
    }
};

// ==========================================
// QUITAR IMAGEN DEL CATÁLOGO
// ==========================================

exports.eliminarImagen = async (req, res) => {
    if (!solicitudAutorizada(req)) {
        return errorRespuesta(
            res, 403, 'Solicitud no autorizada.'
        );
    }

    const registro = obtenerRegistro(req);

    if (!registro) {
        return errorRespuesta(
            res, 400, 'Registro inválido.'
        );
    }

    try {
        const { tabla, id } = registro;

        const [registros] = await db.query(`
            SELECT id
            FROM ${tabla}
            WHERE id = ?
            LIMIT 1
        `, [id]);

        if (!registros.length) {
            return errorRespuesta(
                res, 404, 'El registro no existe.'
            );
        }

        // Retirar solamente la referencia de la base de datos.
        // Conservar el archivo físico para no afectar otras imágenes.
        const [resultado] = await db.query(`
            UPDATE ${tabla}
            SET imagen = ''
            WHERE id = ?
        `, [id]);

        if (!resultado.affectedRows) {
            // Si no hubo cambios, comprobar que todavía exista.
            const [existentes] = await db.query(`
                SELECT id
                FROM ${tabla}
                WHERE id = ?
            `, [id]);

            if (!existentes.length) {
                return errorRespuesta(
                    res, 404, 'El registro ya no existe.'
                );
            }
        }

        return res.json({
            ok: true,
            imagen: '',
            mensaje: 'Imagen retirada correctamente.'
        });

    } catch (error) {
        console.error('Error al quitar imagen:', error);

        return errorRespuesta(
            res, 500, 'No se pudo quitar la imagen.'
        );
    }
};
