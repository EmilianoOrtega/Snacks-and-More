
const router = require('express').Router();

// ==========================================
// CONTROLADORES
// ==========================================

const auth = require('../controllers/authController');
const venta = require('../controllers/ventaController');
const cocina = require('../controllers/cocinaController');

const dashboard = require('../controllers/dashboardController');
const mesas = require('../controllers/mesasController');
const ingredientes = require('../controllers/ingredientesController');
const productos = require('../controllers/productosController');

const salones = require('../controllers/salonesController');
const reservaciones = require('../controllers/reservacionesController');
const eventos = require('../controllers/eventosController');
const controlEventos = require('../controllers/controlEventosController');

const brincolines = require('../controllers/brincolinesController');
const rentas = require('../controllers/rentasBrincolinesController');
const domicilio = require('../controllers/rentasDomicilioController');
const pagosBrincolines = require('../controllers/pagosBrincolinesController');
const incidencias = require('../controllers/incidenciasBrincolinesController');

const caja = require('../controllers/cajaController');

const imagenes = require('../controllers/imagenesController');
const uploadImagen = require('../middlewares/uploadImagen');

const proteger = auth.isauthenticated;
const soloAdmin = auth.soloAdmin;

// ==========================================
// AUTENTICACIÓN
// ==========================================

router.get('/', proteger, dashboard.getInicio);

router.get('/login', (req, res) => {
    res.set('Cache-Control', 'no-store');

    return res.render('login', {
        error: null,
        username: ''
    });
});

router.post('/login', auth.login);
router.get('/logout', auth.logout);
router.post('/actualizar', proteger, auth.updateName);

// ==========================================
// PROTECCIÓN ADMINISTRATIVA
// ==========================================

router.use('/admin', proteger, soloAdmin);

// ==========================================
// ADMINISTRACIÓN DE PERSONAL
// ==========================================

router.get(
    '/users',
    proteger,
    soloAdmin,
    auth.listUsers
);

router.post(
    '/users/nuevo',
    proteger,
    soloAdmin,
    auth.crearEmpleado
);

router.post(
    '/users/perfil',
    proteger,
    soloAdmin,
    auth.actualizarPerfil
);

router.post(
    '/users/perfil/password',
    proteger,
    soloAdmin,
    auth.cambiarPassword
);

router.post(
    '/update-user/:id',
    proteger,
    soloAdmin,
    auth.updateUser
);

// No existe registro público ni eliminación definitiva.

// ==========================================
// GESTIÓN DE IMÁGENES
// ==========================================

router.post(
    '/admin/imagenes/:tipo/:id',
    uploadImagen,
    imagenes.guardarImagen
);

router.post(
    '/admin/imagenes/:tipo/:id/eliminar',
    imagenes.eliminarImagen
);

// ==========================================
// DASHBOARD
// ==========================================

router.get(
    '/admin/dashboard/indicadores',
    dashboard.getIndicadores
);

// ==========================================
// GESTIÓN DE MESAS
// ==========================================

router.get('/admin/mesas', mesas.getMesas);
router.post('/admin/mesas/add', mesas.addMesa);
router.post('/admin/mesas/delete/:id', mesas.deleteMesa);
router.post('/admin/mesas/capacidad', mesas.actualizarCapacidad);
router.post('/admin/mesas/:id/estado', mesas.cambiarEstadoMesa);

// ==========================================
// PRODUCTOS
// ==========================================

router.get('/admin/productos', productos.getProductos);
router.post('/admin/productos/add', productos.addProducto);
router.post('/admin/productos/editar/:id', productos.editProducto);
router.post('/admin/productos/delete/:id', productos.deleteProducto);

// ==========================================
// INGREDIENTES
// ==========================================

router.get('/admin/ingredientes', ingredientes.getIngredientes);
router.post('/admin/ingredientes/add', ingredientes.addIngrediente);
router.post('/admin/ingredientes/editar/:id', ingredientes.editIngrediente);
router.post('/admin/ingredientes/delete/:id', ingredientes.deleteIngrediente);
router.post('/admin/ingredientes/rapido', ingredientes.addIngredienteRapido);

// ==========================================
// PUNTO DE VENTA
// ==========================================

router.get('/caja/nueva-orden', proteger, venta.getNuevaOrden);
router.post('/caja/ordenes', proteger, venta.crearOrden);
router.get('/caja/ordenes/:id/ticket', proteger, venta.generarTicket);

// ==========================================
// COCINA
// ==========================================

router.get('/cocina', proteger, cocina.getCocina);
router.get('/cocina/comandas', proteger, cocina.getComandas);
router.post('/cocina/detalles/:id/estado', proteger, cocina.cambiarEstado);
router.post('/cocina/detalles/:id/cancelar', proteger, cocina.cancelarDetalle);

// ==========================================
// SUPERVISIÓN DE ÓRDENES
// ==========================================

router.get('/admin/ordenes', cocina.getAdminOrdenes);
router.post('/admin/ordenes/:id/cancelar', cocina.cancelarOrden);

// ==========================================
// REPARTIDOR
// ==========================================

router.get('/repartidor', proteger, cocina.getRepartidor);
router.get('/repartidor/ordenes', proteger, cocina.getEntregas);
router.post('/repartidor/ordenes/:id/entregar', proteger, cocina.entregarOrden);

// ==========================================
// SALONES
// ==========================================

router.get('/admin/salones', salones.getSalones);
router.post('/admin/salones/add', salones.crearSalon);
router.post('/admin/salones/:id/editar', salones.editarSalon);
router.post('/admin/salones/:id/estado', salones.cambiarEstadoSalon);

// ==========================================
// RESERVACIONES DE EVENTOS
// ==========================================

router.get(
    '/caja/eventos',
    proteger,
    reservaciones.getEventos
);

router.get(
    '/caja/eventos/disponibilidad',
    proteger,
    reservaciones.getDisponibilidad
);

router.post(
    '/caja/eventos/reservar',
    proteger,
    reservaciones.crearReservacion
);

// ==========================================
// PAGOS DE EVENTOS
// ==========================================

router.get(
    '/caja/eventos/:id/pagos',
    proteger,
    eventos.getPagos
);

router.post(
    '/caja/eventos/:id/pagos',
    proteger,
    eventos.registrarPago
);

router.post(
    '/admin/eventos/:id/garantia',
    eventos.configurarGarantia
);

router.post(
    '/caja/eventos/:id/confirmar',
    proteger,
    eventos.confirmarReservacion
);

// ==========================================
// CONTROL DE EVENTOS
// ==========================================

router.get(
    '/eventos/:id/control',
    proteger,
    controlEventos.getControlEvento
);

router.post(
    '/eventos/:id/iniciar',
    proteger,
    reservaciones.validarAsignacionSalon,
    controlEventos.iniciarEvento
);

router.post(
    '/admin/eventos/:id/inspeccion',
    controlEventos.guardarInspeccion
);

router.post(
    '/admin/eventos/:id/garantia/resolver',
    controlEventos.resolverGarantia
);

router.post(
    '/eventos/:id/multa',
    proteger,
    controlEventos.registrarMulta
);

router.post(
    '/admin/eventos/:id/finalizar',
    controlEventos.finalizarEvento
);

// ==========================================
// INVENTARIO DE BRINCOLINES
// ==========================================

router.get('/admin/brincolines', brincolines.getBrincolines);
router.post('/admin/brincolines/nuevo', brincolines.crearBrincolin);
router.post('/admin/brincolines/:id/editar', brincolines.editarBrincolin);
router.post('/admin/brincolines/:id/estado', brincolines.cambiarEstadoBrincolin);

// ==========================================
// RENTAS A DOMICILIO
// ==========================================

router.get(
    '/caja/brincolines',
    proteger,
    domicilio.getRentas
);

router.get(
    '/caja/brincolines/disponibilidad',
    proteger,
    domicilio.getDisponibilidad
);

router.post(
    '/caja/brincolines/rentas',
    proteger,
    domicilio.crearRenta
);

// ==========================================
// VISTA UNIFICADA DE RENTAS
// ==========================================

router.get(
    '/caja/brincolines/rentas/:id/control',
    proteger,
    domicilio.getDetalle
);

router.get(
    '/caja/brincolines/rentas/:id/pagos',
    proteger,
    domicilio.getDetalle
);

router.get(
    '/caja/brincolines/rentas/:id/incidencias',
    proteger,
    domicilio.getDetalle
);

// ==========================================
// ENTREGA Y RECEPCIÓN
// ==========================================

router.post(
    '/caja/brincolines/rentas/:id/entregar',
    proteger,
    domicilio.entregarRenta
);

router.post(
    '/caja/brincolines/rentas/:id/devolver',
    proteger,
    pagosBrincolines.devolverRenta
);

// ==========================================
// CANCELACIÓN
// ==========================================

router.post(
    '/admin/brincolines/rentas/:id/cancelar',
    pagosBrincolines.cancelarRenta
);

// ==========================================
// PAGOS Y GARANTÍAS DE BRINCOLINES
// ==========================================

router.post(
    '/caja/brincolines/rentas/:id/pagos',
    proteger,
    domicilio.validarTurno,
    pagosBrincolines.registrarPago
);

router.post(
    '/admin/brincolines/rentas/:id/garantia',
    pagosBrincolines.resolverGarantia
);

router.post(
    '/admin/brincolines/rentas/:id/devolucion',
    domicilio.validarTurno,
    pagosBrincolines.registrarDevolucion
);

// ==========================================
// INCIDENCIAS Y REEMBOLSOS
// ==========================================

router.post(
    '/admin/brincolines/rentas/:id/sustituir',
    domicilio.sustituir
);

router.post(
    '/admin/brincolines/rentas/:id/reembolso/autorizar',
    incidencias.autorizarReembolso
);

router.post(
    '/admin/brincolines/rentas/:id/reembolso/registrar',
    domicilio.validarTurno,
    incidencias.registrarReembolso
);

// ==========================================
// ASIGNACIONES A SALONES
// ==========================================

router.get(
    '/admin/brincolines/asignaciones',
    reservaciones.getAsignaciones
);

router.post(
    '/admin/brincolines/asignaciones/:id',
    reservaciones.asignarSalon
);

router.post(
    '/admin/brincolines/asignaciones/:id/liberar',
    rentas.liberarSalon
);

// ==========================================
// MI CAJA
// ==========================================

router.get('/caja/turno', proteger, caja.getMiCaja);
router.post('/caja/turno/abrir', proteger, caja.abrirTurno);
router.post('/caja/turno/cerrar', proteger, caja.cerrarTurno);

// ==========================================
// CORTES DE CAJA
// ==========================================

router.get('/admin/caja/cortes', caja.getCortes);
router.get('/admin/caja/cortes/:id', caja.getCortes);
router.post('/admin/caja/cortes/:id/revisar', caja.revisarCorte);

module.exports = router;
