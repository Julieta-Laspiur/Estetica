import { useState, useEffect } from 'react';
import {
    Trash2, Plus, Minus, ShoppingBag, ShieldCheck, Truck, Sparkles,
    ArrowRight, Package, CheckCircle, ExternalLink, RotateCcw,
    Clock, AlertTriangle, FileText, Store, MapPin, CreditCard,
    Building2, Banknote, Check, Copy, CheckCheck, MessageCircle,
    Tag, X, Loader2
} from 'lucide-react';
import {
    productosApi,
    carritoApi,
    ordenesApi,
    type AuthUser,
    type CuponDescuentoDto,
    type CuponDisponibleDto
} from '../../../services/api';
import { configuracionService } from '../../../services/configuracionService';

interface ProductoCarrito {
    id: string;
    nombre: string;
    marca: string;
    precio: number;
    cantidad: number;
    imagen: string;
    stockDisponible?: number;
}

export interface DatosEntregaCarrito {
    tipoEntrega: 'retiro' | 'envio';
    costoEnvio: number;
    direccion?: string;
    metodoPago?: 'mercadopago' | 'transferencia' | 'efectivo';
    codigoCupon?: string;
    descuentoCupon?: number;
}

interface CarritoProps {
    items: ProductoCarrito[];
    currentUser?: AuthUser | null;
    onUpdateQuantity: (productId: string, newQuantity: number) => void;
    onRemoveItem: (productId: string) => void;
    onCheckout: (datosEntrega?: DatosEntregaCarrito) => void;
    onNavigate?: (section: string) => void;
}

export function Carrito({ items, currentUser, onUpdateQuantity, onRemoveItem, onCheckout, onNavigate }: CarritoProps) {
    const config = configuracionService.get();
    const [activeTab, setActiveTab] = useState<'carrito' | 'mis_pedidos'>('carrito');
    const [misOrdenes, setMisOrdenes] = useState<any[]>([]);
    const [tipoEntrega, setTipoEntrega] = useState<'retiro' | 'envio'>('retiro');
    const [direccionEnvio, setDireccionEnvio] = useState<string>('');
    const [metodoPago, setMetodoPago] = useState<'mercadopago' | 'transferencia' | 'efectivo'>('mercadopago');
    const [copiadoTipo, setCopiadoTipo] = useState<string | null>(null);

    // Control de stock real en tiempo real (HU-08)
    const [stockPorProducto, setStockPorProducto] = useState<Record<string, number>>({});

    // Estado de cupones de descuento (HU-13 / Tabla Cupon)
    const [codigoCuponInput, setCodigoCuponInput] = useState('');
    const [cuponAplicado, setCuponAplicado] = useState<CuponDescuentoDto | null>(null);
    const [cuponesDisponibles, setCuponesDisponibles] = useState<CuponDisponibleDto[]>([]);
    const [aplicandoCupon, setAplicandoCupon] = useState(false);
    const [errorCupon, setErrorCupon] = useState<string | null>(null);

    useEffect(() => {
        let mounted = true;
        productosApi.getProductos()
            .then(prods => {
                if (!mounted || !Array.isArray(prods)) return;
                const mapa: Record<string, number> = {};
                prods.forEach(p => {
                    mapa[String(p.productoId)] = p.stockActual;
                });
                setStockPorProducto(mapa);
            })
            .catch(() => {});

        if (currentUser) {
            carritoApi.getMisCupones()
                .then(lista => {
                    if (mounted && Array.isArray(lista)) {
                        setCuponesDisponibles(lista);
                    }
                })
                .catch(() => {});
        } else {
            setCuponesDisponibles([]);
        }

        return () => {
            mounted = false;
        };
    }, [currentUser?.usuarioId]);

    const handleCopiarTexto = (texto: string, tipo: string) => {
        navigator.clipboard.writeText(texto);
        setCopiadoTipo(tipo);
        setTimeout(() => setCopiadoTipo(null), 2000);
    };

    const cargarOrdenesLocales = async () => {
        if (!currentUser) {
            setMisOrdenes([]);
            return;
        }

        let ordenesServidor: any[] = [];
        try {
            const apiRes = await ordenesApi.getMisOrdenes();
            if (Array.isArray(apiRes)) {
                ordenesServidor = apiRes.map(o => ({
                    ...o,
                    codigoOperacion: o.referenciaExterna || `ORD-${o.ordenId}`,
                    clienteId: o.usuarioId,
                }));
            }
        } catch {
            // Fallback local si el servidor no responde
        }

        try {
            const guardadas = JSON.parse(localStorage.getItem('estetica_ordenes_productos') || '[]');
            const filtradasLocales = Array.isArray(guardadas)
                ? guardadas.filter((o: any) => {
                    if (currentUser.usuarioId && o.clienteId && Number(o.clienteId) === Number(currentUser.usuarioId)) {
                        return true;
                    }
                    if (currentUser.email && o.clienteEmail && o.clienteEmail.toLowerCase() === currentUser.email.toLowerCase().trim()) {
                        return true;
                    }
                    return false;
                })
                : [];

            // Priorizar estado oficial de PostgreSQL (actualizado por webhook de Mercado Pago) y complementar con locales
            const mapa = new Map<string, any>();
            for (const o of ordenesServidor) {
                mapa.set(String(o.ordenId), o);
            }
            for (const ol of filtradasLocales) {
                const key = String(ol.ordenId);
                if (!mapa.has(key)) {
                    mapa.set(key, ol);
                } else {
                    const srv = mapa.get(key);
                    mapa.set(key, {
                        ...ol,
                        ...srv,
                        initPointUrl: ol.initPointUrl,
                        medioDetalle: ol.medioDetalle || srv.medioPago,
                    });
                }
            }

            const combinadas = Array.from(mapa.values()).sort(
                (a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
            );
            setMisOrdenes(combinadas);
        } catch {
            setMisOrdenes(ordenesServidor);
        }
    };

    useEffect(() => {
        cargarOrdenesLocales();
    }, [currentUser]);

    const subtotal = items.reduce((acc, item) => acc + item.precio * item.cantidad, 0);
    const montoMinimoEnvio = config.montoEnvioGratis || 15000;
    const costoEnvioBase = config.costoEnvioEstandar || 1200;
    
    // Si el cliente elige Retiro en Local, el envío es $0 siempre.
    // Si elige Envío a Domicilio, es $0 si supera el mínimo de envío gratis, o el costo estándar.
    const envio = tipoEntrega === 'retiro' 
        ? 0 
        : (subtotal >= montoMinimoEnvio ? 0 : costoEnvioBase);

    // Descuento en efectivo si está configurado
    const descuentoEfectivoPct = config.descuentoEfectivoPorcentaje || 0;
    const descuentoEfectivoMonto = (metodoPago === 'efectivo' && descuentoEfectivoPct > 0)
        ? Math.round((subtotal * descuentoEfectivoPct) / 100)
        : 0;

    // Descuento por cupón validado en el backend
    const descuentoCuponMonto = cuponAplicado
        ? Math.min(subtotal, Math.round(cuponAplicado.descuento))
        : 0;

    const total = Math.max(0, subtotal - descuentoEfectivoMonto - descuentoCuponMonto + envio);

    const getStockMaximo = (item: ProductoCarrito): number | undefined => {
        if (stockPorProducto[item.id] !== undefined) return stockPorProducto[item.id];
        return item.stockDisponible;
    };

    const hayExcesoStock = items.some(item => {
        const max = getStockMaximo(item);
        return max !== undefined && item.cantidad > max;
    });

    const handleAplicarCupon = async (codigoOverride?: string) => {
        const codigo = (codigoOverride ?? codigoCuponInput).trim().toUpperCase();
        if (!codigo) {
            setErrorCupon('Ingresá un código de cupón.');
            return;
        }
        if (!currentUser) {
            setErrorCupon('Iniciá sesión para validar y aplicar cupones de descuento.');
            return;
        }

        setAplicandoCupon(true);
        setErrorCupon(null);
        try {
            const res = await carritoApi.aplicarCupon(codigo, subtotal, currentUser.usuarioId);
            setCuponAplicado(res);
            setCodigoCuponInput(res.codigo);
        } catch (err: any) {
            setCuponAplicado(null);
            setErrorCupon(err?.message || 'El cupón ingresado no es válido o venció.');
        } finally {
            setAplicandoCupon(false);
        }
    };

    // Recalcular el cupón automáticamente si cambia el subtotal (ej. al sumar o restar unidades)
    useEffect(() => {
        if (!cuponAplicado || !currentUser || subtotal <= 0) return;
        let mounted = true;
        carritoApi.aplicarCupon(cuponAplicado.codigo, subtotal, currentUser.usuarioId)
            .then(res => {
                if (mounted) setCuponAplicado(res);
            })
            .catch(() => {
                if (mounted) setCuponAplicado(null);
            });
        return () => {
            mounted = false;
        };
    }, [subtotal]);

    return (
        <div className="min-h-screen bg-[#F7F4F0] py-10 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto space-y-8">
                {/* Header con switcher de pestañas */}
                <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#EDE8E1] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                    <div>
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EDE8E1] text-[#7A3B3B] mb-2">
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>Tienda & Carrito Oficial</span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-bold text-[#2A2825]">
                            {activeTab === 'carrito' ? 'Carrito de Compras' : 'Mis Pedidos Realizados'}
                        </h1>
                        <p className="text-sm text-[#8A7F74] mt-1">
                            {activeTab === 'carrito'
                                ? `Tenés ${items.length} ${items.length === 1 ? 'producto seleccionado' : 'productos seleccionados'} listos para confirmar.`
                                : 'Historial de compras y estado de pago de tus pedidos en Mercado Pago.'}
                        </p>
                    </div>

                    {/* Switcher de Pestañas */}
                    <div className="flex items-center bg-[#FAF8F5] p-1.5 rounded-2xl border border-[#EDE8E1]">
                        <button
                            type="button"
                            onClick={() => setActiveTab('carrito')}
                            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-1.5 ${
                                activeTab === 'carrito'
                                    ? 'bg-[#7A3B3B] text-white shadow-xs'
                                    : 'text-[#5A524A] hover:text-[#2A2825]'
                            }`}
                        >
                            <span>Bolsa</span>
                            {items.length > 0 && (
                                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                                    activeTab === 'carrito' ? 'bg-white text-[#7A3B3B]' : 'bg-[#7A3B3B]/15 text-[#7A3B3B]'
                                }`}>
                                    {items.length}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                cargarOrdenesLocales();
                                setActiveTab('mis_pedidos');
                            }}
                            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-1.5 ${
                                activeTab === 'mis_pedidos'
                                    ? 'bg-[#7A3B3B] text-white shadow-xs'
                                    : 'text-[#5A524A] hover:text-[#2A2825]'
                            }`}
                        >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Mis Pedidos</span>
                            {misOrdenes.length > 0 && (
                                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                                    activeTab === 'mis_pedidos' ? 'bg-white text-[#7A3B3B]' : 'bg-[#7A3B3B]/15 text-[#7A3B3B]'
                                }`}>
                                    {misOrdenes.length}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                {/* VISTA 1: PESTAÑA CARRITO / BOLSA */}
                {activeTab === 'carrito' && (
                    <>
                        {items.length === 0 ? (
                            <div className="bg-white rounded-3xl border border-[#EDE8E1] p-12 text-center shadow-xs max-w-xl mx-auto space-y-4">
                                <div className="w-20 h-20 bg-[#FAF8F5] rounded-3xl border border-[#EDE8E1] flex items-center justify-center mx-auto text-[#7A3B3B] shadow-2xs">
                                    <ShoppingBag className="w-10 h-10" />
                                </div>
                                <h2 className="text-2xl font-bold text-[#2A2825]">Tu carrito está vacío</h2>
                                <p className="text-sm text-[#8A7F74] max-w-md mx-auto leading-relaxed">
                                    Explorá nuestro catálogo de dermoestética y sumá los mejores productos para el cuidado de tu piel.
                                </p>
                                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                                    {onNavigate && (
                                        <button
                                            onClick={() => onNavigate('productos')}
                                            className="bg-[#3C3530] text-white py-3 px-6 rounded-xl hover:bg-[#7A3B3B] font-semibold text-xs sm:text-sm transition-colors shadow-xs flex items-center justify-center gap-2"
                                        >
                                            <span>Explorar Catálogo</span>
                                            <ArrowRight className="w-4 h-4" />
                                        </button>
                                    )}

                                    {misOrdenes.length > 0 && (
                                        <button
                                            onClick={() => setActiveTab('mis_pedidos')}
                                            className="bg-[#FAF8F5] text-[#3C3530] border border-[#EDE8E1] py-3 px-6 rounded-xl hover:bg-[#EDE8E1] font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2"
                                        >
                                            <FileText className="w-4 h-4 text-[#7A3B3B]" />
                                            <span>Ver Mis Pedidos ({misOrdenes.length})</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                                {/* Lista de Items */}
                                <div className="lg:col-span-2 space-y-4">
                                    {items.map((item) => {
                                        const isImage = item.imagen && (
                                            item.imagen.startsWith('http://') ||
                                            item.imagen.startsWith('https://') ||
                                            item.imagen.startsWith('/') ||
                                            item.imagen.startsWith('data:')
                                        );

                                        return (
                                            <div
                                                key={item.id}
                                                className="bg-white rounded-3xl border border-[#EDE8E1] p-5 sm:p-6 shadow-xs hover:shadow-md transition-shadow"
                                            >
                                                <div className="flex gap-4 sm:gap-6 items-center">
                                                    {/* Contenedor de Imagen adaptativo */}
                                                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#FAF8F5] border border-[#EDE8E1] overflow-hidden flex items-center justify-center flex-shrink-0 shadow-2xs">
                                                        {isImage ? (
                                                            <img
                                                                src={item.imagen}
                                                                alt={item.nombre}
                                                                className="w-full h-full object-cover"
                                                                onError={(e) => {
                                                                    (e.target as HTMLElement).style.display = 'none';
                                                                }}
                                                            />
                                                        ) : item.imagen && item.imagen.length <= 4 ? (
                                                            <span className="text-3xl">{item.imagen}</span>
                                                        ) : (
                                                            <Package className="w-8 h-8 text-[#7A3B3B]" />
                                                        )}
                                                    </div>

                                                    {/* Información del Producto */}
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-start justify-between gap-2 mb-2">
                                                            <div className="min-w-0">
                                                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A3B3B] block mb-0.5">
                                                                    {item.marca}
                                                                </span>
                                                                <h3 className="font-bold text-sm sm:text-base text-[#2A2825] truncate">
                                                                    {item.nombre}
                                                                </h3>
                                                            </div>
                                                            <button
                                                                onClick={() => onRemoveItem(item.id)}
                                                                className="p-2 text-[#8A7F74] hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors flex-shrink-0"
                                                                title="Eliminar del carrito"
                                                                aria-label="Eliminar producto"
                                                            >
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                        </div>

                                                        {/* Controles de Cantidad y Precio */}
                                                        {(() => {
                                                            const stockMax = getStockMaximo(item);
                                                            const alcanzoStockMax = stockMax !== undefined && item.cantidad >= stockMax;
                                                            const excedeStock = stockMax !== undefined && item.cantidad > stockMax;

                                                            return (
                                                                <div className="pt-2 border-t border-[#F5F2EB] space-y-1.5">
                                                                    <div className="flex items-center justify-between gap-3">
                                                                        {/* Selector de cantidad con límite de stock real (HU-08) */}
                                                                        <div className="flex items-center gap-2.5 flex-wrap">
                                                                            <div className="flex items-center border border-[#DDD5C8] rounded-xl overflow-hidden bg-[#FAF8F5]">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => onUpdateQuantity(item.id, item.cantidad - 1)}
                                                                                    disabled={item.cantidad <= 1}
                                                                                    className="p-2 text-[#5A524A] hover:bg-[#EDE8E1] hover:text-[#2A2825] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                                                                    aria-label="Disminuir cantidad"
                                                                                >
                                                                                    <Minus className="w-3.5 h-3.5" />
                                                                                </button>
                                                                                <span className="w-9 text-center font-bold text-xs sm:text-sm text-[#3C3530]">
                                                                                    {item.cantidad}
                                                                                </span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        if (!alcanzoStockMax) {
                                                                                            onUpdateQuantity(item.id, item.cantidad + 1);
                                                                                        }
                                                                                    }}
                                                                                    disabled={alcanzoStockMax}
                                                                                    title={alcanzoStockMax ? `Stock máximo disponible: ${stockMax} u.` : 'Aumentar cantidad'}
                                                                                    className="p-2 text-[#5A524A] hover:bg-[#EDE8E1] hover:text-[#2A2825] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                                                                    aria-label="Aumentar cantidad"
                                                                                >
                                                                                    <Plus className="w-3.5 h-3.5" />
                                                                                </button>
                                                                            </div>

                                                                            {stockMax !== undefined && (
                                                                                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                                                                    excedeStock
                                                                                        ? 'bg-red-100 text-red-700'
                                                                                        : alcanzoStockMax
                                                                                        ? 'bg-amber-100 text-amber-800'
                                                                                        : 'bg-[#FAF8F5] text-[#8A7F74] border border-[#EDE8E1]'
                                                                                }`}>
                                                                                    {excedeStock
                                                                                        ? `Supera stock (${stockMax} disp.)`
                                                                                        : alcanzoStockMax
                                                                                        ? `Máx. disponible (${stockMax} u.)`
                                                                                        : `Stock: ${stockMax} u.`}
                                                                                </span>
                                                                            )}
                                                                        </div>

                                                                        {/* Precios */}
                                                                        <div className="text-right">
                                                                            <span className="text-[11px] text-[#8A7F74] block">
                                                                                ${item.precio.toLocaleString('es-AR')} c/u
                                                                            </span>
                                                                            <span className="text-base sm:text-lg font-bold text-[#3C3530]">
                                                                                ${(item.precio * item.cantidad).toLocaleString('es-AR')} ARS
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Resumen del Pedido */}
                                <div className="lg:col-span-1">
                                    <div className="bg-white rounded-3xl border border-[#EDE8E1] p-6 shadow-xs sticky top-24 space-y-5">
                                        <h2 className="font-bold text-lg text-[#2A2825] pb-3 border-b border-[#EDE8E1]">
                                            Resumen del Pedido
                                        </h2>

                                        {/* Selector de Método de Entrega: Retiro en Local vs Envío */}
                                        <div className="space-y-2.5">
                                            <label className="block text-xs font-bold uppercase tracking-wider text-[#3C3530]">
                                                Forma de Entrega
                                            </label>
                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setTipoEntrega('retiro')}
                                                    className={`p-3 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                                                        tipoEntrega === 'retiro'
                                                            ? 'border-[#7A3B3B] bg-[#7A3B3B]/5 ring-1 ring-[#7A3B3B]/20 shadow-xs'
                                                            : 'border-[#EDE8E1] bg-white hover:border-[#DDD5C8]'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <Store className="w-4 h-4 text-[#7A3B3B]" />
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                                            Gratis
                                                        </span>
                                                    </div>
                                                    <span className="text-xs font-bold text-[#2A2825] block">Retiro en Local</span>
                                                    <span className="text-[10px] text-[#8A7F74]">Paso a retirar</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => setTipoEntrega('envio')}
                                                    className={`p-3 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                                                        tipoEntrega === 'envio'
                                                            ? 'border-[#7A3B3B] bg-[#7A3B3B]/5 ring-1 ring-[#7A3B3B]/20 shadow-xs'
                                                            : 'border-[#EDE8E1] bg-white hover:border-[#DDD5C8]'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <Truck className="w-4 h-4 text-[#7A3B3B]" />
                                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                                            subtotal >= montoMinimoEnvio
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : 'bg-amber-100 text-amber-900'
                                                        }`}>
                                                            {subtotal >= montoMinimoEnvio ? '¡Gratis!' : `$${costoEnvioBase.toLocaleString('es-AR')}`}
                                                        </span>
                                                    </div>
                                                    <span className="text-xs font-bold text-[#2A2825] block">Envío a Domicilio</span>
                                                    <span className="text-[10px] text-[#8A7F74]">A tu dirección</span>
                                                </button>
                                            </div>

                                            {/* Detalles según el método de entrega seleccionado */}
                                            {tipoEntrega === 'retiro' ? (
                                                <div className="p-3 bg-[#FAF8F5] border border-[#EDE8E1] rounded-2xl text-[11px] text-[#5A524A] flex items-start gap-2 animate-in fade-in">
                                                    <Store className="w-4 h-4 text-[#7A3B3B] shrink-0 mt-0.5" />
                                                    <div>
                                                        <strong className="text-[#2A2825] block">Retiro en Recepción (Sin costo de envío)</strong>
                                                        <p className="mt-0.5 text-[#8A7F74] leading-relaxed">
                                                            {config.direccion || 'Av. Santa Fe 1234'}, {config.ciudad || 'CABA'}. Podés pasar a retirar tu pedido en nuestros horarios de atención.
                                                        </p>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="space-y-2 animate-in fade-in">
                                                    {subtotal >= montoMinimoEnvio ? (
                                                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-xs text-emerald-800 font-medium flex items-center gap-1.5">
                                                            <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                                                            <span>¡Tu compra califica para Envío a Domicilio Gratis!</span>
                                                        </div>
                                                    ) : (
                                                        <div className="bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl p-3">
                                                            <p className="text-xs text-[#5A524A] leading-relaxed">
                                                                Sumá <span className="font-bold text-[#7A3B3B]">${(montoMinimoEnvio - subtotal).toLocaleString('es-AR')}</span> más para obtener <span className="font-semibold text-emerald-700">envío gratis</span>.
                              </p>
                                                            <div className="w-full bg-[#EDE8E1] h-1.5 rounded-full mt-2 overflow-hidden">
                                                                <div
                                                                    className="bg-[#7A3B3B] h-full rounded-full transition-all duration-300"
                                                                    style={{ width: `${Math.min(100, (subtotal / montoMinimoEnvio) * 100)}%` }}
                                                                />
                                                            </div>
                                                        </div>
                                                    )}

                                                    <div>
                                                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#8A7F74] mb-1">
                                                            <MapPin className="w-3.5 h-3.5 text-[#7A3B3B]" />
                                                            Dirección de Entrega (Calle, Altura, Ciudad):
                                                        </label>
                                                        <input
                                                            type="text"
                                                            placeholder="Ej. Av. Corrientes 1500, Piso 3, CABA"
                                                            value={direccionEnvio}
                                                            onChange={(e) => setDireccionEnvio(e.target.value)}
                                                            className="w-full px-3 py-1.5 bg-white border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Selector de Método de Pago */}
                                        <div className="space-y-2.5 pt-2 border-t border-[#EDE8E1]">
                                            <div className="flex items-center justify-between">
                                                <label className="block text-xs font-bold uppercase tracking-wider text-[#3C3530]">
                                                    Forma de Pago
                                                </label>
                                                {metodoPago === 'efectivo' && descuentoEfectivoPct > 0 && (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 animate-pulse">
                                                        {descuentoEfectivoPct}% OFF en Efectivo
                                                    </span>
                                                )}
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                {/* Opción 1: Mercado Pago */}
                                                <button
                                                    type="button"
                                                    onClick={() => setMetodoPago('mercadopago')}
                                                    className={`p-3 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                                                        metodoPago === 'mercadopago'
                                                            ? 'border-[#009EE3] bg-[#009EE3]/5 ring-1 ring-[#009EE3]/30 shadow-xs'
                                                            : 'border-[#EDE8E1] bg-white hover:border-[#DDD5C8]'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <CreditCard className="w-4 h-4 text-[#009EE3]" />
                                                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                                            metodoPago === 'mercadopago' ? 'border-[#009EE3] bg-[#009EE3]' : 'border-[#DDD5C8]'
                                                        }`}>
                                                            {metodoPago === 'mercadopago' && <Check className="w-2.5 h-2.5 text-white" />}
                                                        </div>
                                                    </div>
                                                    <span className="text-xs font-bold text-[#2A2825] block">Mercado Pago</span>
                                                    <span className="text-[10px] text-[#8A7F74]">Tarjetas o Dinero</span>
                                                </button>

                                                {/* Opción 2: Transferencia Bancaria */}
                                                <button
                                                    type="button"
                                                    onClick={() => setMetodoPago('transferencia')}
                                                    className={`p-3 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                                                        metodoPago === 'transferencia'
                                                            ? 'border-purple-600 bg-purple-500/5 ring-1 ring-purple-600/30 shadow-xs'
                                                            : 'border-[#EDE8E1] bg-white hover:border-[#DDD5C8]'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <Building2 className="w-4 h-4 text-purple-700" />
                                                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                                            metodoPago === 'transferencia' ? 'border-purple-600 bg-purple-600' : 'border-[#DDD5C8]'
                                                        }`}>
                                                            {metodoPago === 'transferencia' && <Check className="w-2.5 h-2.5 text-white" />}
                                                        </div>
                                                    </div>
                                                    <span className="text-xs font-bold text-[#2A2825] block">Transferencia</span>
                                                    <span className="text-[10px] text-[#8A7F74]">CBU o Alias</span>
                                                </button>

                                                {/* Opción 3: Efectivo en Mostrador */}
                                                <button
                                                    type="button"
                                                    onClick={() => setMetodoPago('efectivo')}
                                                    className={`p-3 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                                                        metodoPago === 'efectivo'
                                                            ? 'border-emerald-600 bg-emerald-500/5 ring-1 ring-emerald-600/30 shadow-xs'
                                                            : 'border-[#EDE8E1] bg-white hover:border-[#DDD5C8]'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <Banknote className="w-4 h-4 text-emerald-700" />
                                                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                                            metodoPago === 'efectivo' ? 'border-emerald-600 bg-emerald-600' : 'border-[#DDD5C8]'
                                                        }`}>
                                                            {metodoPago === 'efectivo' && <Check className="w-2.5 h-2.5 text-white" />}
                                                        </div>
                                                    </div>
                                                    <span className="text-xs font-bold text-[#2A2825] block">Efectivo</span>
                                                    <span className="text-[10px] text-[#8A7F74]">En mostrador</span>
                                                </button>
                                            </div>

                                            {/* Detalles bancarios si selecciona Transferencia */}
                                            {metodoPago === 'transferencia' && (
                                                <div className="p-3.5 bg-purple-50/70 border border-purple-200 rounded-2xl text-[11px] text-purple-950 space-y-2 animate-in fade-in">
                                                    <div className="flex items-center justify-between border-b border-purple-200/80 pb-1.5">
                                                        <span className="font-bold flex items-center gap-1.5">
                                                            <Building2 className="w-3.5 h-3.5 text-purple-700" />
                                                            Datos para la Transferencia:
                                                        </span>
                                                        <span className="text-[10px] font-bold text-purple-800 bg-purple-100 px-2 py-0.5 rounded-full">
                                                            Abonar: ${total.toLocaleString('es-AR')}
                                                        </span>
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                                                        <p>Banco: <strong>{config.transferenciaBanco || 'Banco Santander'}</strong></p>
                                                        <p>Titular: <strong>{config.transferenciaTitular || 'Centro Estético'}</strong></p>
                                                        <p>CUIT: <strong>{config.transferenciaCuit || '30-71649281-9'}</strong></p>
                                                    </div>
                                                    <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-xl border border-purple-200">
                                                        <span className="font-mono text-[11px] font-bold truncate">Alias: {config.transferenciaAlias || 'ESTETICA.BIENESTAR.MP'}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopiarTexto(config.transferenciaAlias || 'ESTETICA.BIENESTAR.MP', 'alias')}
                                                            className="text-purple-700 hover:text-purple-900 font-bold flex items-center gap-1 ml-2 shrink-0"
                                                        >
                                                            {copiadoTipo === 'alias' ? <CheckCheck className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                                                            <span>{copiadoTipo === 'alias' ? 'Copiado' : 'Copiar'}</span>
                                                        </button>
                                                    </div>
                                                    <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-xl border border-purple-200">
                                                        <span className="font-mono text-[10px] font-bold truncate">CBU: {config.transferenciaCbuCvu || '0720182620000000948215'}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopiarTexto(config.transferenciaCbuCvu || '0720182620000000948215', 'cbu')}
                                                            className="text-purple-700 hover:text-purple-900 font-bold flex items-center gap-1 ml-2 shrink-0"
                                                        >
                                                            {copiadoTipo === 'cbu' ? <CheckCheck className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                                                            <span>{copiadoTipo === 'cbu' ? 'Copiado' : 'Copiar'}</span>
                                                        </button>
                                                    </div>
                                                    <p className="text-[10px] text-purple-800 italic pt-0.5">
                                                        Al confirmar, se abrirá WhatsApp para enviar tu comprobante al administrador.
                                                    </p>
                                                </div>
                                            )}

                                            {/* Nota para Efectivo en Mostrador */}
                                            {metodoPago === 'efectivo' && (
                                                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-[11px] text-emerald-900 flex items-start gap-2 animate-in fade-in">
                                                    <Banknote className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                                                    <div>
                                                        <strong className="block font-bold">Pago en mostrador al retirar</strong>
                                                        <p className="text-[10px] text-emerald-800 leading-relaxed mt-0.5">
                                                            {descuentoEfectivoPct > 0 
                                                                ? `¡Aprovechá un ${descuentoEfectivoPct}% de descuento directo! Abonás $${total.toLocaleString('es-AR')} en efectivo en nuestro local.` 
                                                                : `Abonás el total de $${total.toLocaleString('es-AR')} directamente en caja al retirar tus productos.`}
                                                        </p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Cupón de Descuento (HU-13 / Tabla Cupon) */}
                                        <div className="space-y-2.5 pt-2 border-t border-[#EDE8E1]">
                                            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3C3530]">
                                                <Tag className="w-3.5 h-3.5 text-[#7A3B3B]" />
                                                <span>Cupón de Descuento</span>
                                            </label>

                                            {cuponAplicado ? (
                                                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <span className="font-mono text-xs font-bold text-emerald-900 block">
                                                            {cuponAplicado.codigo}
                                                        </span>
                                                        <span className="text-[11px] text-emerald-700 block truncate">
                                                            {cuponAplicado.mensaje}
                                                        </span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setCuponAplicado(null);
                                                            setCodigoCuponInput('');
                                                            setErrorCupon(null);
                                                        }}
                                                        className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100 transition-colors shrink-0"
                                                        title="Quitar cupón"
                                                    >
                                                        <X className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="space-y-2">
                                                    <div className="flex gap-2">
                                                        <input
                                                            type="text"
                                                            placeholder="Ej. PREMIO-ABC123"
                                                            value={codigoCuponInput}
                                                            onChange={(e) => {
                                                                setCodigoCuponInput(e.target.value.toUpperCase());
                                                                if (errorCupon) setErrorCupon(null);
                                                            }}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    void handleAplicarCupon();
                                                                }
                                                            }}
                                                            className="flex-1 min-w-0 px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs font-mono uppercase text-[#2A2825] focus:outline-none focus:ring-2 focus:ring-[#7A3B3B]"
                                                        />
                                                        <button
                                                            type="button"
                                                            disabled={aplicandoCupon || !codigoCuponInput.trim()}
                                                            onClick={() => void handleAplicarCupon()}
                                                            className="px-3.5 py-2 rounded-xl bg-[#3C3530] hover:bg-[#7A3B3B] text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                                                        >
                                                            {aplicandoCupon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Aplicar'}
                                                        </button>
                                                    </div>

                                                    {errorCupon && (
                                                        <p className="text-[11px] text-red-600 font-medium">{errorCupon}</p>
                                                    )}

                                                    {cuponesDisponibles.length > 0 && (
                                                        <div className="pt-1 space-y-1.5">
                                                            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8A7F74] block">
                                                                Tus cupones activos:
                                                            </span>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {cuponesDisponibles.map(c => (
                                                                    <button
                                                                        key={c.cuponId}
                                                                        type="button"
                                                                        onClick={() => void handleAplicarCupon(c.codigo)}
                                                                        className="px-2.5 py-1 rounded-lg bg-[#FAF0F0] border border-[#7A3B3B]/30 text-[#7A3B3B] hover:bg-[#7A3B3B] hover:text-white text-[11px] font-mono font-bold transition-colors"
                                                                    >
                                                                        {c.codigo} ({c.esPorcentaje ? `${c.descuento}% OFF` : `$${c.descuento.toLocaleString('es-AR')}`})
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <div className="space-y-3 pt-2 border-t border-[#EDE8E1] text-sm">
                                            <div className="flex justify-between text-[#5A524A]">
                                                <span>Subtotal productos</span>
                                                <span className="font-semibold text-[#3C3530]">
                                                    ${subtotal.toLocaleString('es-AR')} ARS
                                                </span>
                                            </div>

                                            {descuentoEfectivoMonto > 0 && (
                                                <div className="flex justify-between text-emerald-700 items-center font-medium">
                                                    <span>Descuento Pago Efectivo ({descuentoEfectivoPct}%)</span>
                                                    <span>-${descuentoEfectivoMonto.toLocaleString('es-AR')} ARS</span>
                                                </div>
                                            )}

                                            {descuentoCuponMonto > 0 && cuponAplicado && (
                                                <div className="flex justify-between text-emerald-700 items-center font-medium">
                                                    <span>Cupón ({cuponAplicado.codigo})</span>
                                                    <span>-${descuentoCuponMonto.toLocaleString('es-AR')} ARS</span>
                                                </div>
                                            )}

                                            <div className="flex justify-between text-[#5A524A] items-center">
                                                <span className="flex items-center gap-1.5">
                                                    {tipoEntrega === 'retiro' ? <Store className="w-3.5 h-3.5 text-[#7A3B3B]" /> : <Truck className="w-3.5 h-3.5 text-[#7A3B3B]" />}
                                                    <span>{tipoEntrega === 'retiro' ? 'Retiro en Local' : 'Costo de Envío'}</span>
                                                </span>
                                                <span className="font-semibold">
                                                    {tipoEntrega === 'retiro' ? (
                                                        <span className="text-emerald-700 font-bold">¡Gratis ($0)!</span>
                                                    ) : envio === 0 ? (
                                                        <span className="text-emerald-700 font-bold">¡Gratis!</span>
                                                    ) : (
                                                        `$${envio.toLocaleString('es-AR')} ARS`
                                                    )}
                                                </span>
                                            </div>

                                            <div className="border-t border-[#EDE8E1] pt-3">
                                                <div className="flex items-baseline justify-between">
                                                    <span className="font-bold text-base text-[#2A2825]">Total a Pagar</span>
                                                    <div className="text-right">
                                                        <span className="font-extrabold text-2xl text-[#3C3530] block">
                                                            ${total.toLocaleString('es-AR')}
                                                        </span>
                                                        <span className="text-[10px] text-[#8A7F74]">ARS • IVA incluido</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {hayExcesoStock && (
                                            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                                <span>Ajustá las cantidades de los productos marcados antes de finalizar la compra para no superar el stock disponible.</span>
                                            </div>
                                        )}

                                        {/* Botón de Checkout Dinámico */}
                                        <button
                                            disabled={hayExcesoStock}
                                            onClick={() => onCheckout({
                                                tipoEntrega,
                                                costoEnvio: envio,
                                                direccion: direccionEnvio,
                                                metodoPago,
                                                codigoCupon: cuponAplicado?.codigo,
                                                descuentoCupon: descuentoCuponMonto,
                                            })}
                                            className={`w-full text-white py-3.5 px-4 rounded-xl active:scale-[0.99] transition-all font-semibold text-sm shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                                                metodoPago === 'mercadopago'
                                                    ? 'bg-[#009EE3] hover:bg-[#0081B9]'
                                                    : metodoPago === 'transferencia'
                                                    ? 'bg-purple-700 hover:bg-purple-800'
                                                    : 'bg-emerald-700 hover:bg-emerald-800'
                                            }`}
                                        >
                                            {metodoPago === 'mercadopago' ? (
                                                <>
                                                    <CreditCard className="w-4 h-4" />
                                                    <span>Pagar con Mercado Pago (${total.toLocaleString('es-AR')})</span>
                                                </>
                                            ) : metodoPago === 'transferencia' ? (
                                                <>
                                                    <Building2 className="w-4 h-4" />
                                                    <span>Confirmar por Transferencia (${total.toLocaleString('es-AR')})</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Banknote className="w-4 h-4" />
                                                    <span>Confirmar Pedido en Efectivo (${total.toLocaleString('es-AR')})</span>
                                                </>
                                            )}
                                        </button>

                                        {/* Garantías y Beneficios */}
                                        <div className="pt-2 border-t border-[#EDE8E1] space-y-2.5 text-xs text-[#8A7F74]">
                                            <div className="flex items-center gap-2">
                                                <ShieldCheck className="w-4 h-4 text-[#7A3B3B] flex-shrink-0" />
                                                <span>Pago seguro con pasarela Mercado Pago SSL</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Truck className="w-4 h-4 text-[#7A3B3B] flex-shrink-0" />
                                                <span>{tipoEntrega === 'retiro' ? 'Retiro coordinado en recepción' : 'Envío a todo el país'}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Sparkles className="w-4 h-4 text-[#7A3B3B] flex-shrink-0" />
                                                <span>Productos originales certificados</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </>
                )}

                {/* VISTA 2: PESTAÑA MIS PEDIDOS REALIZADOS */}
                {activeTab === 'mis_pedidos' && (
                    <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#EDE8E1] shadow-xs space-y-6">
                        <div className="flex items-center justify-between border-b border-[#EDE8E1] pb-4">
                            <div>
                                <h2 className="text-xl font-bold text-[#2A2825]">Historial de Mis Compras</h2>
                                <p className="text-xs text-[#8A7F74]">
                                    Controlá el estado de acreditación de tus pagos y pedidos de productos
                                </p>
                            </div>
                            <button
                                onClick={cargarOrdenesLocales}
                                className="p-2 rounded-xl border border-[#EDE8E1] text-[#7A3B3B] hover:bg-[#FAF8F5] text-xs font-semibold flex items-center gap-1.5 shadow-2xs"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Actualizar</span>
                            </button>
                        </div>

                        {misOrdenes.length === 0 ? (
                            <div className="py-14 text-center space-y-3">
                                <Package className="w-12 h-12 text-[#DDD5C8] mx-auto" />
                                <h3 className="font-bold text-base text-[#2A2825]">No tenés compras registradas</h3>
                                <p className="text-xs text-[#8A7F74] max-w-sm mx-auto">
                                    Cuando adquieras productos cosméticos o de cuidado facial, podrás hacer el seguimiento de tu pago aquí.
                                </p>
                                {onNavigate && (
                                    <button
                                        onClick={() => onNavigate('productos')}
                                        className="mt-3 px-6 py-2.5 bg-[#7A3B3B] text-white rounded-xl text-xs font-bold hover:bg-[#5C2B2B] transition-colors"
                                    >
                                        Ir al Catálogo de Productos
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {misOrdenes.map((orden: any) => {
                                    const estNorm = String(orden.estado || '').toLowerCase().trim();
                                    const pagoNorm = String(orden.estadoPago || '').toLowerCase().trim();
                                    const isPendiente = orden.estado === 0 || orden.estado === '0' || estNorm === 'pendiente' || estNorm.includes('pend') || pagoNorm.includes('pend');
                                    const isCancelada = !isPendiente && (orden.estado === 5 || orden.estado === '5' || estNorm.includes('canc') || pagoNorm.includes('rech'));
                                    const isPagada = !isPendiente && !isCancelada && (orden.estado === 1 || orden.estado === '1' || estNorm === 'pagada' || estNorm.includes('entreg') || estNorm.includes('env') || estNorm.includes('prep') || pagoNorm.includes('aprob'));

                                    const esTransferencia = orden.medioPago === 'Transferencia' || String(orden.medioDetalle || '').toLowerCase().includes('transferencia');
                                    const esEfectivo = orden.medioPago === 'Efectivo' || String(orden.medioDetalle || '').toLowerCase().includes('efectivo');

                                    const fechaFormat = orden.fecha
                                        ? new Date(orden.fecha).toLocaleDateString('es-AR', {
                                            weekday: 'short',
                                            day: '2-digit',
                                            month: 'short',
                                            year: 'numeric',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                        })
                                        : 'Fecha reciente';

                                    const waNum = (config.transferenciaWhatsappComprobante || config.whatsapp || '+54 9 11 2345-6789').replace(/[^0-9]/g, '');
                                    const waMsg = encodeURIComponent(`Hola! Adjunto el comprobante de pago de mi Orden #${orden.ordenId} ($${Number(orden.total || 0).toLocaleString('es-AR')} ARS) realizada en la tienda.`);

                                    return (
                                        <div
                                            key={orden.ordenId}
                                            className="p-5 sm:p-6 rounded-2xl border border-[#EDE8E1] bg-[#FAF8F5] hover:border-[#7A3B3B]/40 transition-all space-y-4 shadow-2xs"
                                        >
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EDE8E1] pb-3">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-xl bg-white border border-[#EDE8E1] flex items-center justify-center text-[#7A3B3B] font-bold text-xs shadow-2xs">
                                                        <Package className="w-5 h-5 text-[#7A3B3B]" />
                                                    </div>
                                                    <div>
                                                        <h3 className="font-bold text-sm text-[#2A2825]">
                                                            Orden #{orden.ordenId}
                                                        </h3>
                                                        <p className="text-xs text-[#8A7F74]">
                                                            Registrada el {fechaFormat} hs
                                                        </p>
                                                    </div>
                                                </div>

                                                {/* Badge de Estado del Pedido */}
                                                <div>
                                                    {isPendiente && (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                                            <Clock className="w-3.5 h-3.5" />
                                                            <span>🟡 Pendiente de Pago ({orden.medioPago || 'Pendiente'})</span>
                                                        </span>
                                                    )}
                                                    {isPagada && (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                            <CheckCircle className="w-3.5 h-3.5" />
                                                            <span>🟢 Pago Acreditado ({orden.estado === 'EnPreparacion' ? 'En Preparación' : (orden.estado === 'Enviada' ? 'Listo / Enviado' : 'Aprobado')})</span>
                                                        </span>
                                                    )}
                                                    {isCancelada && (
                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
                                                            <span>🔴 Cancelada</span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Detalles de los productos incluidos */}
                                            <div className="space-y-2">
                                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8A7F74] block">
                                                    Artículos en el pedido:
                                                </span>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#3C3530]">
                                                    {orden.detalles?.map((det: any, idx: number) => (
                                                        <div key={idx} className="p-2.5 bg-white rounded-xl border border-[#EDE8E1] flex justify-between items-center">
                                                            <span className="font-medium truncate mr-2">
                                                                {det.nombreProducto} (x{det.cantidad})
                                                            </span>
                                                            <span className="font-bold text-[#7A3B3B] shrink-0">
                                                                ${Number(det.subtotal || det.precioUnitario * det.cantidad || 0).toLocaleString('es-AR')}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            {/* Total, Medio de Pago y Modalidad de Entrega */}
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#EDE8E1] text-xs">
                                                <div className="text-[#5A524A] space-y-1">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span>Medio: <strong>{orden.medioPago || 'Mercado Pago'}</strong> {orden.codigoOperacion ? `• Ref: ${orden.codigoOperacion}` : ''}</span>
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            orden.tipoEntrega === 'retiro' || String(orden.medioDetalle || '').toLowerCase().includes('retiro')
                                                                ? 'bg-purple-100 text-purple-900 border border-purple-200'
                                                                : 'bg-blue-100 text-blue-900 border border-blue-200'
                                                        }`}>
                                                            {orden.tipoEntrega === 'retiro' || String(orden.medioDetalle || '').toLowerCase().includes('retiro')
                                                                ? '🏬 Retiro en Local'
                                                                : '🚚 Envío a Domicilio'}
                                                        </span>
                                                    </div>
                                                    {orden.direccionEntrega && (
                                                        <p className="text-[11px] text-[#8A7F74]">
                                                            Dirección: <strong>{orden.direccionEntrega}</strong>
                                                        </p>
                                                    )}
                                                </div>
                                                <div className="text-right">
                                                    <span className="text-[#8A7F74] mr-2">Total:</span>
                                                    <span className="text-base font-extrabold text-[#2A2825]">
                                                        ${Number(orden.total || 0).toLocaleString('es-AR')} ARS
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Acciones y aviso si está pendiente de pago */}
                                            {isPendiente && (
                                                <div className="space-y-2.5 pt-2">
                                                    {esTransferencia ? (
                                                        <div className="p-3.5 bg-purple-50 rounded-xl border border-purple-200 text-[11px] text-purple-950 flex items-start gap-2.5">
                                                            <Building2 className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                                                            <div>
                                                                <p className="font-bold">Transferencia Bancaria - Esperando Comprobante</p>
                                                                <p className="mt-0.5 text-purple-800 leading-relaxed">
                                                                    Tu pedido está reservado. Si ya realizaste la transferencia bancaria, podés enviar el comprobante directamente a nuestro WhatsApp oficial para que el Administrador confirme la acreditación.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ) : esEfectivo ? (
                                                        <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-200 text-[11px] text-emerald-950 flex items-start gap-2.5">
                                                            <Banknote className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                                                            <div>
                                                                <p className="font-bold">Pago en Mostrador Pendiente</p>
                                                                <p className="mt-0.5 text-emerald-800 leading-relaxed">
                                                                    Podés abonar ${Number(orden.total || 0).toLocaleString('es-AR')} en efectivo directamente al retirar tu compra en la recepción del centro estético.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2.5">
                                                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                                            <div>
                                                                <p className="font-bold">Pago Mercado Pago en espera</p>
                                                                <p className="mt-0.5 text-amber-800 leading-relaxed">
                                                                    Si saliste de la pasarela sin completar el pago, podés reanudarlo con el botón inferior. Una vez acreditado, tu pedido pasará a preparación.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    )}

                                                    <div className="flex flex-wrap items-center gap-2 pt-1">
                                                        {esTransferencia && (
                                                            <a
                                                                href={`https://wa.me/${waNum}?text=${waMsg}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-all"
                                                            >
                                                                <MessageCircle className="w-3.5 h-3.5" />
                                                                <span>Enviar Comprobante por WhatsApp</span>
                                                            </a>
                                                        )}

                                                        {!esTransferencia && !esEfectivo && orden.initPointUrl && (
                                                            <a
                                                                href={orden.initPointUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="px-4 py-2 rounded-xl bg-[#009EE3] hover:bg-[#0089C7] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-all"
                                                            >
                                                                <ExternalLink className="w-3.5 h-3.5" />
                                                                <span>Completar Pago en Mercado Pago</span>
                                                            </a>
                                                        )}

                                                        <button
                                                            onClick={cargarOrdenesLocales}
                                                            className="px-3.5 py-2 rounded-xl bg-white border border-[#EDE8E1] hover:bg-[#FAF8F5] text-[#3C3530] text-xs font-semibold inline-flex items-center gap-1.5 transition-all shadow-2xs"
                                                        >
                                                            <RotateCcw className="w-3.5 h-3.5 text-[#7A3B3B]" />
                                                            <span>Actualizar Estado</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {isPagada && (
                                                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-[11px] text-emerald-900 flex items-center gap-2">
                                                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                                                    <span>
                                                        ¡Tu pago ha sido acreditado exitosamente! La administración está preparando tus productos para retiro o despacho.
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export default Carrito;
