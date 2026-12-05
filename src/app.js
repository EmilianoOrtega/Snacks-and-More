
const express = require('express');
const path = require('path');
const dotenv = require('dotenv');
const cookieParser = require('cookie-parser');

// ==========================================
// SNACKS & MORE
// CONFIGURACIÓN PRINCIPAL
// ==========================================

const app = express();

// ==========================================
// 1. VARIABLES DE ENTORNO
// ==========================================

dotenv.config({
    path: path.join(__dirname, 'env/.env')
});

// ==========================================
// 2. CONFIGURACIÓN DE EJS
// ==========================================

app.set(
    'views',
    path.join(__dirname, 'views')
);

app.set('view engine', 'ejs');

// ==========================================
// 3. ARCHIVOS ESTÁTICOS
// ==========================================

// Permite acceder a:
// /css/login.css
// /js/login.js
// /img/logo.jpg

app.use(
    express.static(
        path.join(__dirname, 'public')
    )
);

// ==========================================
// 4. FORMULARIOS Y JSON
// ==========================================

app.use(
    express.urlencoded({
        extended: true
    })
);

app.use(express.json());

// ==========================================
// 5. COOKIES
// ==========================================

app.use(cookieParser());

// ==========================================
// 6. ENCABEZADOS DE SEGURIDAD
// ==========================================

// Ocultar información innecesaria del servidor.
app.disable('x-powered-by');

// Impedir almacenar en caché las páginas
// dinámicas con información privada.
//
// Los recursos estáticos se atienden antes
// de este middleware.

app.use((req, res, next) => {

    res.set(
        'Cache-Control',
        'private, no-store, no-cache, must-revalidate'
    );

    next();

});

// ==========================================
// 7. RUTAS DEL SISTEMA
// ==========================================

app.use(
    '/',
    require('./routes/routes')
);

// ==========================================
// 8. PÁGINAS NO ENCONTRADAS
// ==========================================

app.use((req, res) => {

    return res.status(404).send(
        'La página solicitada no existe.'
    );

});

// ==========================================
// 9. INICIAR SERVIDOR
// ==========================================

const PORT = Number(process.env.PORT) || 3001;

app.listen(PORT, () => {

    console.log(
        `Snacks & More activo en http://localhost:${PORT}`
    );

});
