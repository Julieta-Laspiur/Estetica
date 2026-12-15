import { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';
import { CajaPagos } from './components/CajaPagos';
import { VentasPedidos } from './components/VentasPedidos';
import { Turnos } from './components/Turnos';
import { Clientes } from './components/Clientes';
import { Profesionales } from './components/Profesionales';
import { Servicios } from './components/Servicios';
import { Productos } from './components/Productos';
import { ProgramaLealtad } from './components/ProgramaLealtad';
import { CalendarioTurnos } from './components/CalendarioTurnos';
import { Configuracion } from './components/Configuracion';
import { NavbarCliente } from './components/cliente/NavbarCliente';
import { InicioCliente } from './components/cliente/InicioCliente';
import { ServiciosCliente } from './components/cliente/ServiciosCliente';
import { ReservarTurno } from './components/cliente/ReservarTurno';
import { ProductosCliente } from './components/cliente/ProductosCliente';
import { TarjetaLealtad } from './components/cliente/TarjetaLealtad';
import { ChatIA } from './components/cliente/ChatIA';
import { Carrito } from './components/cliente/Carrito';
import { ListaDeseos } from './components/cliente/ListaDeseos';
import { AuthPage } from './components/cliente/AuthPage';
import { PerfilCliente } from './components/cliente/PerfilCliente';
import { PanelProfesional } from './components/profesional/PanelProfesional';
import { FloatingChatbotDrawer } from './components/FloatingChatbotDrawer';
import { authApi, pagosApi, ordenesApi, carritoApi, fidelizacionApi, type AuthUser, type CarritoApiDto } from '../services/api';
import { configuracionService } from '../services/configuracionService';
import {
  clienteStorageService,
  type ProductoCarrito,
  type WishlistItem,
} from '../services/clienteStorageService';
import { User, Shield, Menu, Store } from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => authApi.getCurrentUser());
  const [vistaActual, setVistaActual] = useState<'admin' | 'cliente' | 'profesional'>(() => {
    const user = authApi.getCurrentUser();
    if (user?.rol === 'Administrador') return 'admin';
    if (user?.rol === 'Profesional') return 'profesional';
    return 'cliente';
  });
  const [activeSection, setActiveSection] = useState('inicio');
  const [adminMobileMenuOpen, setAdminMobileMenuOpen] = useState(false);
  const [servicioParaReserva, setServicioParaReserva] = useState<string | null>(null);
  const [chatbotOpen, setChatbotOpen] = useState(false);

  // Cargar lista de deseos del cliente activo (no expira, no se borra al cerrar sesión)
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>(() =>
    clienteStorageService.cargarWishlist(currentUser)
  );

  // Cargar carrito del cliente activo (vigencia: 10 días de inactividad según HU-08 de proyecto.md)
  const [carritoItems, setCarritoItems] = useState<ProductoCarrito[]>(() =>
    clienteStorageService.cargarCarrito(currentUser)
  );

  const [searchQuery, setSearchQuery] = useState('');

  const mapCarritoApiAProductos = (dto: CarritoApiDto): ProductoCarrito[] => {
    return (dto.items || []).map(i => ({
      id: String(i.productoId),
      nombre: i.nombreProducto,
      marca: i.marca || 'Estética',
      precio: i.precioUnitario,
      cantidad: i.cantidad,
      imagen: i.imagenUrl || '🧴',
      stockDisponible: i.stockActual,
    }));
  };

  // Sincronizar estado cuando cambia la cuenta autenticada (login, switch o logout)
  useEffect(() => {
    setWishlistItems(clienteStorageService.cargarWishlist(currentUser));
    const localCart = clienteStorageService.cargarCarrito(currentUser);
    setCarritoItems(localCart);

    // Cargar carrito persistido en PostgreSQL (tablas Carritos/ItemsCarrito) para usuarios autenticados
    if (currentUser && currentUser.rol !== 'Administrador' && authApi.isAuthenticated()) {
      let mounted = true;
      carritoApi.getMiCarrito()
        .then(dto => {
          if (!mounted) return;
          const serverItems = mapCarritoApiAProductos(dto);
          if (serverItems.length > 0) {
            setCarritoItems(serverItems);
            clienteStorageService.guardarCarrito(serverItems, currentUser);
          } else if (localCart.length > 0) {
            // Si había ítems locales recientes sin subir al servidor, sincronizarlos con PostgreSQL
            const payload = localCart
              .map(i => ({ productoId: Number(i.id), cantidad: i.cantidad }))
              .filter(i => !Number.isNaN(i.productoId) && i.productoId > 0);
            if (payload.length > 0) {
              void carritoApi.sincronizar(payload).then(synced => {
                if (!mounted) return;
                const mapped = mapCarritoApiAProductos(synced);
                setCarritoItems(mapped);
                clienteStorageService.guardarCarrito(mapped, currentUser);
              }).catch(() => {});
            }
          }
        })
        .catch(() => {
          // Si no hay conexión al backend, mantiene el caché local con vigencia de 10 días
        });
      return () => {
        mounted = false;
      };
    }
  }, [currentUser?.usuarioId, currentUser?.email]);

  // Sincronizar configuración global (logos, nombre, banners, horarios) desde PostgreSQL al cargar o cambiar sesión
  useEffect(() => {
    void configuracionService.syncFromServer();
  }, [currentUser?.usuarioId]);

  const handleUpdateUser = (updatedUser: AuthUser) => {
    setCurrentUser(updatedUser);
  };

  // Detector de retorno desde Mercado Pago (Back URLs) con verificación real contra el backend
  useEffect(() => {
    const procesarRetornoMp = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const pagoStatus = params.get('pago_status') || params.get('collection_status') || params.get('status');
        const paymentId = params.get('payment_id') || params.get('collection_id');
        const externalRef = params.get('external_reference');

        if (!pagoStatus) return;

        // Limpiar parámetros de la URL de inmediato para evitar reprocesar al recargar
        window.history.replaceState({}, document.title, window.location.pathname);

        let estadoConfirmado = pagoStatus;
        if (paymentId && (pagoStatus === 'approved' || pagoStatus === 'pending')) {
          try {
            const verif = await pagosApi.verificarPago(paymentId, externalRef || undefined);
            if (verif?.confirmado) {
              estadoConfirmado = 'approved';
            }
          } catch (err) {
            console.warn('No se pudo verificar el pago al retornar (se procesará vía webhook):', err);
          }
        }

        if (estadoConfirmado === 'approved') {
          try {
            const ordenesLocales = JSON.parse(localStorage.getItem('estetica_ordenes_productos') || '[]');
            if (Array.isArray(ordenesLocales) && ordenesLocales.length > 0) {
              const actualizadas = ordenesLocales.map((o: any) => {
                if (externalRef && o.codigoOperacion === externalRef) {
                  return { ...o, estado: 'Pagada', estadoPago: 'Aprobado' };
                }
                return o;
              });
              localStorage.setItem('estetica_ordenes_productos', JSON.stringify(actualizadas));
            }
          } catch {}

          alert(
            `🎉 ¡PAGO PROCESADO EXITOSAMENTE!\n\n` +
            `Mercado Pago ha procesado tu transacción correctamente (ID: ${paymentId || 'MP-OK'}).\n` +
            `Tu compra o reserva se encuentra confirmada.`
          );
        } else if (estadoConfirmado === 'pending') {
          alert(
            `⏳ PAGO PENDIENTE DE ACREDITACIÓN\n\n` +
            `Mercado Pago reporta que tu pago está pendiente de procesamiento.\n` +
            `Tu compra u orden permanece en estado 'Pendiente de Pago' hasta que se confirmen los fondos.`
          );
        } else {
          alert(
            `ℹ️ PAGO NO COMPLETADO\n\n` +
            `Has regresado a la tienda sin completar el pago en Mercado Pago.\n` +
            `Tu compra permanece en estado 'Pendiente de Pago'. Podés completar el pago en cualquier momento desde tu carrito o historial.`
          );
        }
      } catch (e) {
        console.error('Error al procesar parámetros de retorno MP:', e);
      }
    };

    void procesarRetornoMp();
  }, []);

  // Detector de escaneo QR directo desde cámara nativa del celular (?qr_token=...)
  useEffect(() => {
    const procesarQrDesdeUrl = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const qrTokenUrl = params.get('qr_token');
        const qrTokenPendiente = qrTokenUrl || sessionStorage.getItem('estetica_pending_qr_token');
        if (!qrTokenPendiente) return;

        if (qrTokenUrl) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }

        if (!currentUser || !authApi.isAuthenticated()) {
          sessionStorage.setItem('estetica_pending_qr_token', qrTokenPendiente);
          setVistaActual('cliente');
          setActiveSection('auth');
          alert('📱 Código QR detectado.\n\nIniciá sesión con tu cuenta (Cliente o Administrador) para acreditar la estampita de fidelización.');
          return;
        }

        sessionStorage.removeItem('estetica_pending_qr_token');
        const res = await fidelizacionApi.escanearQr(qrTokenPendiente);
        alert(
          `✅ ¡ESTAMPITA ACREDITADA!\n\n` +
          `${res.mensaje}` +
          (res.cuponGenerado ? `\n\n🎉 Cupón ganado: ${res.cuponGenerado.codigo} (${res.cuponGenerado.descuento}% OFF)` : '')
        );
        if (currentUser.rol === 'Administrador') {
          setVistaActual('admin');
          setActiveSection('lealtad');
        } else {
          setVistaActual('cliente');
          setActiveSection('lealtad');
        }
      } catch (err: any) {
        sessionStorage.removeItem('estetica_pending_qr_token');
        alert(`⚠️ No se pudo acreditar el código QR:\n\n${err?.message || 'El código QR venció o ya fue utilizado.'}`);
      }
    };

    void procesarQrDesdeUrl();
  }, [currentUser?.usuarioId]);

  const handleToggleWishlist = (productId: string, customItem?: Partial<WishlistItem>) => {
    setWishlistItems(prev => {
      let nuevos: WishlistItem[];
      const exists = prev.some(item => item.id === productId);
      if (exists) {
        nuevos = prev.filter(item => item.id !== productId);
      } else {
        nuevos = [...prev, {
          id: productId,
          nombre: customItem?.nombre || 'Producto',
          marca: customItem?.marca || 'Estética',
          precio: customItem?.precio || 0,
          imagenUrl: customItem?.imagenUrl,
          descripcion: customItem?.descripcion,
        }];
      }
      clienteStorageService.guardarWishlist(nuevos, currentUser);
      return nuevos;
    });
  };

  const handleRemoveFromWishlist = (productId: string) => {
    setWishlistItems(prev => {
      const nuevos = prev.filter(item => item.id !== productId);
      clienteStorageService.guardarWishlist(nuevos, currentUser);
      return nuevos;
    });
  };

  const handleClearWishlist = () => {
    clienteStorageService.guardarWishlist([], currentUser);
    setWishlistItems([]);
  };

  const handleAddAllWishlistToCart = () => {
    wishlistItems.forEach(item => {
      handleAddToCart(item.id, {
        nombre: item.nombre,
        marca: item.marca,
        precio: item.precio,
        imagen: item.imagenUrl || '🧴'
      });
    });
    alert('¡Todos los productos de tu lista de deseos fueron agregados al carrito!');
  };

  const handleNavigateCliente = (section: string) => {
    if (section === 'chat') {
      setChatbotOpen(true);
      return;
    }
    setActiveSection(section);
  };

  const handleSelectServiceFromCatalog = (serviceId: string) => {
    if (serviceId === 'chat') {
      setChatbotOpen(true);
      return;
    }
    setServicioParaReserva(serviceId);
    setActiveSection('reservar');
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setActiveSection('productos');
  };

  const handleLogout = () => {
    authApi.logout();
    setCurrentUser(null);
    setChatbotOpen(false);
    // Preservar de forma permanente los datos del usuario desconectado y cargar la vista limpia de invitado
    setWishlistItems(clienteStorageService.cargarWishlist(null));
    setCarritoItems(clienteStorageService.cargarCarrito(null));
    setVistaActual('cliente');
    setActiveSection('inicio');
    setServicioParaReserva(null);
  };

  const handleAddToCart = (productId: string, customItem?: { nombre: string; marca: string; precio: number; imagen?: string; stockDisponible?: number }, quantity = 1) => {
    setCarritoItems(prev => {
      let nuevos: ProductoCarrito[];
      const existingItem = prev.find(item => item.id === productId);
      const maxStock = customItem?.stockDisponible ?? existingItem?.stockDisponible;

      if (existingItem) {
        const nuevaCant = maxStock !== undefined
          ? Math.min(maxStock, existingItem.cantidad + quantity)
          : existingItem.cantidad + quantity;
        nuevos = prev.map(item =>
          item.id === productId
            ? { ...item, cantidad: nuevaCant, stockDisponible: maxStock ?? item.stockDisponible }
            : item
        );
      } else if (customItem) {
        const cantInicial = maxStock !== undefined ? Math.min(maxStock, quantity) : quantity;
        if (cantInicial <= 0) return prev;
        nuevos = [...prev, {
          id: productId,
          nombre: customItem.nombre,
          marca: customItem.marca,
          precio: customItem.precio,
          cantidad: cantInicial,
          imagen: customItem.imagen || '🧴',
          stockDisponible: customItem.stockDisponible,
        }];
      } else {
        const productos = [
          { id: '1', nombre: 'Crema Hidratante Premium', marca: 'La Roche-Posay', precio: 2500, imagen: '🧴' },
          { id: '2', nombre: 'Sérum Vitamina C', marca: 'Vichy', precio: 3200, imagen: '💧' },
          { id: '3', nombre: 'Protector Solar FPS 50+', marca: 'Eucerin', precio: 1800, imagen: '☀️' },
          { id: '4', nombre: 'Aceite Esencial Lavanda', marca: 'doTERRA', precio: 1500, imagen: '🌿' },
          { id: '5', nombre: 'Exfoliante Corporal', marca: 'The Body Shop', precio: 2100, imagen: '🧂' },
          { id: '6', nombre: 'Máscara Facial Purificante', marca: 'Natura', precio: 1900, imagen: '🎭' },
        ];

        const producto = productos.find(p => p.id === productId);
        nuevos = producto ? [...prev, { ...producto, cantidad: quantity }] : prev;
      }

      // Guardar con vigencia de 10 días de inactividad según HU-08
      clienteStorageService.guardarCarrito(nuevos, currentUser);
      return nuevos;
    });

    // Sincronizar con PostgreSQL (tablas Carritos/ItemsCarrito) si el cliente está autenticado
    const prodIdNum = Number(productId);
    if (currentUser && currentUser.rol !== 'Administrador' && !Number.isNaN(prodIdNum) && prodIdNum > 0) {
      void carritoApi.agregarItem(prodIdNum, quantity, currentUser.usuarioId)
        .then(dto => {
          const mapped = mapCarritoApiAProductos(dto);
          setCarritoItems(mapped);
          clienteStorageService.guardarCarrito(mapped, currentUser);
        })
        .catch(err => {
          console.warn('Aviso al sincronizar ítem del carrito con PostgreSQL:', err?.message);
        });
    }
  };

  const handleUpdateQuantity = (productId: string, newQuantity: number) => {
    if (newQuantity <= 0) {
      handleRemoveItem(productId);
      return;
    }
    setCarritoItems(prev => {
      const nuevos = prev.map(item => {
        if (item.id !== productId) return item;
        const cantidadSegura = item.stockDisponible !== undefined
          ? Math.min(item.stockDisponible, newQuantity)
          : newQuantity;
        return { ...item, cantidad: cantidadSegura };
      });
      clienteStorageService.guardarCarrito(nuevos, currentUser);
      return nuevos;
    });

    const prodIdNum = Number(productId);
    if (currentUser && currentUser.rol !== 'Administrador' && !Number.isNaN(prodIdNum) && prodIdNum > 0) {
      void carritoApi.actualizarCantidad(prodIdNum, newQuantity)
        .then(dto => {
          const mapped = mapCarritoApiAProductos(dto);
          setCarritoItems(mapped);
          clienteStorageService.guardarCarrito(mapped, currentUser);
        })
        .catch(err => {
          if (err?.message) {
            alert(err.message);
          }
        });
    }
  };

  const handleRemoveItem = (productId: string) => {
    setCarritoItems(prev => {
      const nuevos = prev.filter(item => item.id !== productId);
      clienteStorageService.guardarCarrito(nuevos, currentUser);
      return nuevos;
    });

    const prodIdNum = Number(productId);
    if (currentUser && currentUser.rol !== 'Administrador' && !Number.isNaN(prodIdNum) && prodIdNum > 0) {
      void carritoApi.quitarItem(prodIdNum, undefined, currentUser.usuarioId)
        .then(dto => {
          const mapped = mapCarritoApiAProductos(dto);
          setCarritoItems(mapped);
          clienteStorageService.guardarCarrito(mapped, currentUser);
        })
        .catch(() => {});
    }
  };

  const handleCheckout = async (datosEntrega?: {
    tipoEntrega: 'retiro' | 'envio';
    costoEnvio: number;
    direccion?: string;
    metodoPago?: 'mercadopago' | 'transferencia' | 'efectivo';
    codigoCupon?: string;
    descuentoCupon?: number;
  }) => {
    if (carritoItems.length > 0) {
      const tipo = datosEntrega?.tipoEntrega || 'retiro';
      const metodo = datosEntrega?.metodoPago || 'mercadopago';
      const codigoCupon = datosEntrega?.codigoCupon?.trim() || undefined;
      const descuentoCupon = Math.max(0, datosEntrega?.descuentoCupon || 0);

      if (metodo === 'mercadopago' && !currentUser) {
        alert('Por favor iniciá sesión con tu cuenta para poder pagar con Mercado Pago.');
        setActiveSection('auth');
        return;
      }

      const subtotal = carritoItems.reduce((acc, item) => acc + item.precio * item.cantidad, 0);
      const cfg = configuracionService.get();
      const minGratis = cfg.montoEnvioGratis || 15000;
      const costoEnv = cfg.costoEnvioEstandar || 1200;
      const envio = tipo === 'retiro' ? 0 : (subtotal >= minGratis ? 0 : costoEnv);

      let descuentoEfectivo = 0;
      if (metodo === 'efectivo' && cfg.descuentoEfectivoPorcentaje && cfg.descuentoEfectivoPorcentaje > 0) {
        descuentoEfectivo = Math.round((subtotal * cfg.descuentoEfectivoPorcentaje) / 100);
      }

      const descuentoTotalLocal = Math.min(subtotal, descuentoEfectivo + descuentoCupon);
      let totalOrden = Math.max(0, subtotal - descuentoTotalLocal + envio);
      let ordenId = Date.now();
      let initPoint = '';
      let codigoOp = `ORD-${ordenId}`;

      const detalleEntrega = tipo === 'retiro'
        ? 'Retiro en Local (Gratis)'
        : (envio === 0 ? 'Envío a Domicilio (Bonificado)' : `Envío a Domicilio ($${envio.toLocaleString('es-AR')} ARS)`);

      const medioDetalle = metodo === 'transferencia'
        ? `Transferencia Bancaria - ${detalleEntrega}`
        : (metodo === 'efectivo' ? `Efectivo en Mostrador - ${detalleEntrega}` : `Mercado Pago - ${detalleEntrega}`);

      const itemsBackend = carritoItems
        .map(item => ({ productoId: Number(item.id), cantidad: item.cantidad }))
        .filter(item => !Number.isNaN(item.productoId) && item.productoId > 0);

      if (metodo === 'mercadopago') {
        try {
          // 1. Crear primero la Orden de Compra real en PostgreSQL (Neon) validando cupón y stock
          const ordenReal = await ordenesApi.checkoutDirecto({
            usuarioId: currentUser?.usuarioId,
            items: itemsBackend,
            costoEnvio: envio,
            descuento: descuentoEfectivo,
            codigoCupon,
          });
          ordenId = ordenReal.ordenId;
          totalOrden = ordenReal.total;

          // 2. Generar la preferencia oficial en Mercado Pago asociada al OrdenId real
          const resPago = await pagosApi.procesar({ ordenId: ordenReal.ordenId, proveedor: 0 });
          if (!resPago || !resPago.initPointUrl) {
            throw new Error('El servidor no devolvió un enlace de pago de Mercado Pago.');
          }

          initPoint = resPago.initPointUrl;
          codigoOp = resPago.referenciaExterna || `ORD-${ordenReal.ordenId}`;
        } catch (err: any) {
          console.error('Error al iniciar checkout de Mercado Pago:', err);
          alert('No se pudo iniciar el pago con Mercado Pago: ' + (err?.message || 'Error de conexión con la pasarela'));
          return;
        }
      } else {
        // Para Transferencia o Efectivo, registrar también la orden en el backend si está autenticado
        if (currentUser && itemsBackend.length > 0) {
          try {
            const ordenReal = await ordenesApi.checkoutDirecto({
              usuarioId: currentUser.usuarioId,
              items: itemsBackend,
              costoEnvio: envio,
              descuento: descuentoEfectivo,
              codigoCupon,
            });
            ordenId = ordenReal.ordenId;
            totalOrden = ordenReal.total;
          } catch (e: any) {
            if (codigoCupon && e?.message) {
              alert('No se pudo aplicar el cupón al confirmar la orden: ' + e.message);
              return;
            }
            console.warn('No se pudo sincronizar orden presencial/transferencia con el servidor:', e);
          }
        }
        codigoOp = metodo === 'transferencia'
          ? `TRF-${ordenId}`
          : `EFE-${ordenId}`;
      }

      const nuevaOrden = {
        ordenId,
        codigoOperacion: codigoOp,
        fecha: new Date().toISOString(),
        total: totalOrden,
        medioPago: metodo === 'transferencia' ? 'Transferencia' : (metodo === 'efectivo' ? 'Efectivo' : 'Mercado Pago'),
        medioDetalle,
        estado: 'Pendiente',
        estadoPago: 'Pendiente',
        clienteId: currentUser?.usuarioId || null,
        clienteEmail: currentUser?.email?.toLowerCase().trim() || null,
        clienteNombre: currentUser ? `${currentUser.nombre} ${currentUser.apellido}`.trim() : 'Cliente Web',
        clienteTelefono: currentUser?.telefono || '',
        tipoEntrega: tipo,
        costoEnvio: envio,
        descuentoAplicado: descuentoTotalLocal,
        codigoCuponAplicado: codigoCupon || null,
        direccionEntrega: datosEntrega?.direccion?.trim() || null,
        detalles: carritoItems.map(item => ({
          detalleId: Math.floor(Math.random() * 10000),
          productoId: item.id,
          nombreProducto: item.nombre,
          cantidad: item.cantidad,
          precioUnitario: item.precio,
          subtotal: item.precio * item.cantidad,
        })),
        initPointUrl: initPoint || undefined,
      };

      const ordenesLocales = JSON.parse(localStorage.getItem('estetica_ordenes_productos') || '[]');
      localStorage.setItem('estetica_ordenes_productos', JSON.stringify([nuevaOrden, ...ordenesLocales]));

      clienteStorageService.limpiarCarrito(currentUser);
      setCarritoItems([]);
      if (currentUser && currentUser.rol !== 'Administrador') {
        void carritoApi.vaciar().catch(() => {});
      }

      // Disparar según el método seleccionado
      if (metodo === 'mercadopago') {
        const mpWindow = window.open(initPoint, '_blank');
        if (!mpWindow || mpWindow.closed || typeof mpWindow.closed === 'undefined') {
          window.location.href = initPoint;
          return;
        }
        alert(`¡Orden #${ordenId} registrada!\n\nModalidad: ${detalleEntrega}${datosEntrega?.direccion ? `\nDirección de envío: ${datosEntrega.direccion}` : ''}\nTotal: $${totalOrden.toLocaleString('es-AR')} ARS\nSe abrió la pasarela oficial de Mercado Pago para completar el abono.`);
      } else if (metodo === 'transferencia') {
        const waNum = (cfg.transferenciaWhatsappComprobante || cfg.whatsapp || '+54 9 11 2345-6789').replace(/[^0-9]/g, '');
        const waMsg = encodeURIComponent(`Hola! Realicé el pedido #${ordenId} en la tienda por $${totalOrden.toLocaleString('es-AR')} ARS (${detalleEntrega}). Adjunto el comprobante de transferencia bancaria.`);
        window.open(`https://wa.me/${waNum}?text=${waMsg}`, '_blank');
        alert(`¡Orden #${ordenId} registrada con éxito!\n\nTu pedido quedó en estado PENDIENTE DE PAGO por Transferencia Bancaria.\nSe abrirá WhatsApp para que envíes el comprobante al equipo de administración.`);
      } else {
        alert(`¡Orden #${ordenId} registrada con éxito!\n\nTu pedido quedó reservado en estado PENDIENTE DE PAGO en Mostrador.\nTotal a abonar en el local: $${totalOrden.toLocaleString('es-AR')} ARS.`);
      }

      setActiveSection('inicio');
    }
  };

  const renderAdminSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <Dashboard onNavigate={setActiveSection} />;
      case 'pedidos':
        return <VentasPedidos />;
      case 'caja':
        return <CajaPagos />;
      case 'calendario':
        return <CalendarioTurnos />;
      case 'turnos':
        return <Turnos />;
      case 'clientes':
        return <Clientes />;
      case 'profesionales':
        return <Profesionales />;
      case 'servicios':
        return <Servicios />;
      case 'productos':
        return <Productos />;
      case 'lealtad':
        return <ProgramaLealtad />;
      case 'configuracion':
        return <Configuracion currentUser={currentUser} />;
      default:
        return <Dashboard />;
    }
  };

  const renderClienteSection = () => {
    switch (activeSection) {
      case 'inicio':
        return (
          <InicioCliente
            onNavigate={handleNavigateCliente}
            onSelectService={handleSelectServiceFromCatalog}
            wishlistIds={wishlistItems.map(item => item.id)}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
          />
        );

      case 'servicios':
        return <ServiciosCliente onSelectService={handleSelectServiceFromCatalog} />;

      case 'reservar':
        return (
          <ReservarTurno
            initialServicioId={servicioParaReserva}
            currentUser={currentUser}
            onNavigate={setActiveSection}
          />
        );

      case 'productos':
        return (
          <ProductosCliente
            onAddToCart={handleAddToCart}
            wishlistIds={wishlistItems.map(item => item.id)}
            onToggleWishlist={handleToggleWishlist}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
          />
        );

      case 'lealtad':
        // El Administrador no usa tarjeta de lealtad como cliente
        if (currentUser?.rol === 'Administrador') {
          return (
            <div className="max-w-xl mx-auto py-16 px-4 text-center">
              <div className="w-14 h-14 bg-[#EDE8E1] rounded-full flex items-center justify-center mx-auto mb-3 text-[#7A3B3B]">
                <Shield className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-[#2A2825] mb-2">Programa de Lealtad (Clientes)</h2>
              <p className="text-sm text-[#8A7F74] mb-6">
                La tarjeta de sellos y recompensas es exclusiva para cuentas de clientes. Como administrador podés configurar las reglas y recompensas desde el panel de control.
              </p>
              <button
                onClick={() => {
                  setVistaActual('admin');
                  setActiveSection('lealtad');
                }}
                className="px-5 py-2.5 bg-[#3C3530] text-white rounded-xl hover:bg-[#2A2825] transition-colors text-xs font-semibold"
              >
                Gestionar Programa en Panel Admin
              </button>
            </div>
          );
        }
        return <TarjetaLealtad currentUser={currentUser} onNavigate={handleNavigateCliente} />;

      case 'chat':
        return (
          <ChatIA
            currentUser={currentUser}
            onAddToCart={handleAddToCart}
            onSelectService={handleSelectServiceFromCatalog}
            wishlistIds={wishlistItems.map(item => item.id)}
            onToggleWishlist={handleToggleWishlist}
          />
        );

      case 'carrito':
        // El Administrador no tiene carrito de compras personal
        if (currentUser?.rol === 'Administrador') {
          return (
            <div className="max-w-xl mx-auto py-16 px-4 text-center">
              <div className="w-14 h-14 bg-[#EDE8E1] rounded-full flex items-center justify-center mx-auto mb-3 text-[#7A3B3B]">
                <Shield className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-[#2A2825] mb-2">Carrito de Compras (Clientes)</h2>
              <p className="text-sm text-[#8A7F74] mb-6">
                El carrito de compras está reservado para clientes. Como administrador podés administrar el inventario, catálogo y precios de productos desde el panel.
              </p>
              <button
                onClick={() => {
                  setVistaActual('admin');
                  setActiveSection('productos');
                }}
                className="px-5 py-2.5 bg-[#3C3530] text-white rounded-xl hover:bg-[#2A2825] transition-colors text-xs font-semibold"
              >
                Gestionar Productos en Panel Admin
              </button>
            </div>
          );
        }
        return (
          <Carrito
            items={carritoItems}
            currentUser={currentUser}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveItem}
            onCheckout={handleCheckout}
            onNavigate={setActiveSection}
          />
        );

      case 'wishlist':
        return (
          <ListaDeseos
            items={wishlistItems}
            onRemoveItem={handleRemoveFromWishlist}
            onAddToCart={handleAddToCart}
            onClearWishlist={() => {
              setWishlistItems([]);
              clienteStorageService.guardarWishlist([], currentUser);
            }}
            onAddAllToCart={() => {
              wishlistItems.forEach(item => {
                handleAddToCart(item.id, {
                  nombre: item.nombre,
                  marca: item.marca,
                  precio: item.precio,
                  imagen: item.imagenUrl || '🧴'
                });
              });
            }}
            onNavigate={setActiveSection}
          />
        );

      case 'perfil':
        if (!currentUser) {
          return (
            <div className="max-w-md mx-auto py-20 px-4 text-center">
              <div className="w-16 h-16 bg-[#EDE8E1] rounded-full flex items-center justify-center mx-auto mb-4 text-[#7A3B3B]">
                <User className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-[#2A2825] mb-2">Mi Perfil</h2>
              <p className="text-sm text-[#8A7F74] mb-6">
                Iniciá sesión o registrate para acceder a tus turnos agendados, beneficios del programa de lealtad y compras.
              </p>
              <button
                onClick={() => setActiveSection('auth')}
                className="px-6 py-3 bg-[#3C3530] text-white rounded-xl hover:bg-[#2A2825] transition-colors font-semibold text-sm shadow-sm"
              >
                Iniciar Sesión / Registrarse
              </button>
            </div>
          );
        }

        return (
          <PerfilCliente
            currentUser={currentUser}
            onUpdateUser={handleUpdateUser}
            onNavigate={setActiveSection}
            onLogout={handleLogout}
          />
        );

      case 'wishlist':
        return (
          <ListaDeseos
            items={wishlistItems}
            onRemoveItem={handleRemoveFromWishlist}
            onAddToCart={(id, custom) => handleAddToCart(id, custom)}
            onClearWishlist={handleClearWishlist}
            onAddAllToCart={handleAddAllWishlistToCart}
            onNavigate={setActiveSection}
          />
        );

      default:
        return <InicioCliente onNavigate={setActiveSection} />;
    }
  };

  // 1. Vista de Autenticación a pantalla completa (sin barra de navegación)
  if (activeSection === 'auth') {
    return (
      <AuthPage
        onLogin={(user) => {
          setCurrentUser(user);
          // Fusionar elecciones de invitado a la cuenta del cliente y restaurar sus productos guardados
          const guestCartPrev = clienteStorageService.cargarCarrito(null);
          const { carrito, wishlist } = clienteStorageService.fusionarDatosInvitadoAlIniciarSesion(user);
          setCarritoItems(carrito);
          setWishlistItems(wishlist);

          // Sincronizar los ítems fusionados con PostgreSQL (tablas Carritos/ItemsCarrito)
          if (user.rol !== 'Administrador') {
            const itemsParaSync = guestCartPrev
              .map(i => ({ productoId: Number(i.id), cantidad: i.cantidad }))
              .filter(i => !Number.isNaN(i.productoId) && i.productoId > 0);
            void carritoApi.sincronizar(itemsParaSync)
              .then(dto => {
                const mapped = mapCarritoApiAProductos(dto);
                if (mapped.length > 0 || itemsParaSync.length > 0) {
                  setCarritoItems(mapped);
                  clienteStorageService.guardarCarrito(mapped, user);
                }
              })
              .catch(() => {});
          }
          if (user.rol === 'Administrador') {
            setVistaActual('admin');
            setActiveSection('dashboard');
          } else if (user.rol === 'Profesional') {
            setVistaActual('profesional');
            setActiveSection('perfil');
          } else {
            setVistaActual('cliente');
            setActiveSection('inicio');
          }
        }}
        onCancel={() => setActiveSection('inicio')}
      />
    );
  }

  // 2. Vista del Panel del Profesional (idéntica a la captura de pantalla)
  if (vistaActual === 'profesional') {
    return (
      <PanelProfesional
        currentUser={currentUser}
        onLogout={handleLogout}
        onSwitchToCliente={() => {
          setVistaActual('cliente');
          setActiveSection('inicio');
        }}
        onSwitchToAdmin={
          currentUser?.rol === 'Administrador'
            ? () => {
                setVistaActual('admin');
                setActiveSection('dashboard');
              }
            : undefined
        }
      />
    );
  }

  // 3. Vista Administrativa (acceso condicionado por rol del usuario)
  if (vistaActual === 'admin') {
    // Si no es administrador, retornar a la vista de cliente
    if (currentUser?.rol !== 'Administrador') {
      setVistaActual('cliente');
      setActiveSection('inicio');
      return null;
    }

    return (
      <div className="flex flex-col lg:flex-row h-screen bg-background overflow-hidden">
        {/* Mobile Header for Admin */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-border shrink-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAdminMobileMenuOpen(true)}
              className="p-1.5 -ml-1.5 rounded-lg text-foreground hover:bg-accent transition-colors"
              aria-label="Abrir menú de navegación"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary shrink-0" />
              <span className="font-bold text-sm text-foreground truncate max-w-[170px]">
                Panel Admin
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setVistaActual('cliente');
                setActiveSection('inicio');
              }}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-accent text-accent-foreground hover:bg-muted transition-colors flex items-center gap-1.5 shadow-2xs"
              title="Ver Tienda"
            >
              <Store className="w-3.5 h-3.5 text-primary" />
              <span>Tienda</span>
            </button>
          </div>
        </header>

        <Sidebar
          activeSection={activeSection}
          onSectionChange={(sec) => {
            setActiveSection(sec);
            setAdminMobileMenuOpen(false);
          }}
          currentUser={currentUser}
          isOpenMobile={adminMobileMenuOpen}
          onCloseMobile={() => setAdminMobileMenuOpen(false)}
          onSwitchToCliente={() => {
            setVistaActual('cliente');
            setActiveSection('inicio');
            setAdminMobileMenuOpen(false);
          }}
          onSwitchToProfesional={() => {
            setVistaActual('profesional');
            setAdminMobileMenuOpen(false);
          }}
          onLogout={handleLogout}
        />
        <main className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-8 min-w-0">
          {renderAdminSection()}
        </main>
      </div>
    );
  }

  // 4. Vista Cliente con Barra de Navegación adaptada al usuario
  return (
    <div className="min-h-screen bg-background">
      <NavbarCliente
        activeSection={activeSection}
        onSectionChange={setActiveSection}
        cartCount={carritoItems.reduce((acc, item) => acc + item.cantidad, 0)}
        wishlistCount={wishlistItems.length}
        currentUser={currentUser}
        onLogout={handleLogout}
        onSearch={handleSearch}
        onSwitchToAdmin={
          currentUser?.rol === 'Administrador'
            ? () => {
                setVistaActual('admin');
                setActiveSection('dashboard');
              }
            : undefined
        }
        onSwitchToProfesional={
          currentUser?.rol === 'Profesional' || currentUser?.rol === 'Administrador'
            ? () => {
                setVistaActual('profesional');
              }
            : undefined
        }
      />
      <main>
        {renderClienteSection()}
      </main>
      {/* El chatbot flotante es exclusivo de la experiencia del cliente y la tienda e-commerce (no para profesionales ni en la sección de perfil) */}
      {currentUser?.rol !== 'Profesional' && activeSection !== 'perfil' && (
        <FloatingChatbotDrawer
          currentUser={currentUser}
          isOpen={chatbotOpen}
          onOpenChange={setChatbotOpen}
          onAddToCart={handleAddToCart}
          onSelectService={handleSelectServiceFromCatalog}
          onNavigate={handleNavigateCliente}
        />
      )}
    </div>
  );
}