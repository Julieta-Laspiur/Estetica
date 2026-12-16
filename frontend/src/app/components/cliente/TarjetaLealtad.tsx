import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Gift, Award, Clock, CheckCircle2, Trophy, ShieldCheck, Layers, Heart, Sparkles, Calendar, Loader2, QrCode, RefreshCw, Camera, Upload, Copy, Check, AlertCircle, Tag } from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { turnosApi, fidelizacionApi, type AuthUser, type TurnoDto, type QrFidelizacionDto, type CuponCanjeadoDto, type ResultadoEscaneoQrDto, type TarjetaHabilitadaDto } from '../../../services/api';
import {
  lealtadService,
  type TarjetaClienteLocal,
  type TipoTarjetaMembresia,
  type ColorTemaTarjeta,
  EVENTO_ESTAMPITA_ACREDITADA,
  EVENTO_TIPOS_TARJETAS_ACTUALIZADOS
} from '../../../services/lealtadService';

interface TarjetaLealtadProps {
  currentUser?: AuthUser | null;
  onNavigate?: (section: string) => void;
}

export function TarjetaLealtad({ currentUser, onNavigate }: TarjetaLealtadProps) {
  const clienteNombre = currentUser ? `${currentUser.nombre} ${currentUser.apellido || ''}`.trim() : 'Invitado';
  const clienteId = currentUser?.usuarioId || (currentUser?.email ? currentUser.email.toLowerCase().trim() : 'guest');
  const clienteCodigo = currentUser?.usuarioId ? `#CLI-${String(currentUser.usuarioId).padStart(3, '0')}-VIP` : '#INVITADO';

  const [tarjetaCliente, setTarjetaCliente] = useState<TarjetaClienteLocal>(() =>
    lealtadService.getTarjetaCliente(clienteId, clienteNombre)
  );
  const [tiposTarjetas, setTiposTarjetas] = useState<TipoTarjetaMembresia[]>(() =>
    lealtadService.getTiposTarjetas().filter(t => t.activa)
  );
  const [turnosUsuario, setTurnosUsuario] = useState<TurnoDto[]>([]);
  const [cargandoTurnos, setCargandoTurnos] = useState<boolean>(Boolean(currentUser));
  const [qrsActivos, setQrsActivos] = useState<QrFidelizacionDto[]>([]);
  const [refrescandoQrs, setRefrescandoQrs] = useState(false);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const prevQrsCountRef = useRef<number>(0);
  const [nuevaEstampitaCelebracion, setNuevaEstampitaCelebracion] = useState(false);
  const [mensajeCelebracion, setMensajeCelebracion] = useState<string | null>(null);

  // Datos reales del backend (tarjetas habilitadas por Admin, cupones ganados y estampitas oficiales)
  const [tarjetasHabilitadas, setTarjetasHabilitadas] = useState<TarjetaHabilitadaDto[]>([]);
  const [cuponesReales, setCuponesReales] = useState<CuponCanjeadoDto[]>([]);
  const [estampitasBackend, setEstampitasBackend] = useState<number>(0);
  const [cuponCopiado, setCuponCopiado] = useState<string | null>(null);

  // Escáner QR integrado con cámara del cliente (HU-13)
  const [mostrarEscanerCliente, setMostrarEscanerCliente] = useState(false);
  const [camaraClienteActiva, setCamaraClienteActiva] = useState(false);
  const [tokenManualCliente, setTokenManualCliente] = useState('');
  const [validandoQrCliente, setValidandoQrCliente] = useState(false);
  const [errorQrCliente, setErrorQrCliente] = useState<string | null>(null);
  const [resultadoQrCliente, setResultadoQrCliente] = useState<ResultadoEscaneoQrDto | null>(null);
  const scannerClienteRef = useRef<Html5Qrcode | null>(null);
  const fileQrInputRef = useRef<HTMLInputElement | null>(null);

  const cargarTurnosYQrs = useCallback(async (silencioso: boolean = false) => {
    if (!currentUser) {
      setTurnosUsuario([]);
      setQrsActivos([]);
      setTarjetasHabilitadas([]);
      setCuponesReales([]);
      setEstampitasBackend(0);
      setCargandoTurnos(false);
      return;
    }

    if (!silencioso) {
      setCargandoTurnos(true);
    } else {
      setRefrescandoQrs(true);
    }

    try {
      const [turnosRes, qrsRes, tarjetaApiRes] = await Promise.all([
        turnosApi.getMisTurnos().catch(async () => {
          if (currentUser.usuarioId) {
            return turnosApi.getPorUsuario(currentUser.usuarioId).catch(() => [] as TurnoDto[]);
          }
          return [] as TurnoDto[];
        }),
        fidelizacionApi.getMisQrsActivos().catch(() => [] as QrFidelizacionDto[]),
        fidelizacionApi.getMiTarjeta().catch(() => null),
      ]);

      if (tarjetaApiRes) {
        const habilitadas = Array.isArray(tarjetaApiRes.tarjetasHabilitadas) ? tarjetaApiRes.tarjetasHabilitadas : [];
        setTarjetasHabilitadas(habilitadas);
        setEstampitasBackend(
          habilitadas.length > 0
            ? habilitadas.reduce((acc, t) => acc + (t.estampitasActuales || 0), 0)
            : 0
        );
        if (Array.isArray(tarjetaApiRes.cuponesDisponibles)) {
          setCuponesReales(tarjetaApiRes.cuponesDisponibles);
        } else {
          setCuponesReales([]);
        }
      } else {
        setTarjetasHabilitadas([]);
        setEstampitasBackend(0);
      }

      const listaTurnos = Array.isArray(turnosRes) ? turnosRes : [];
      const listaQrs = Array.isArray(qrsRes) ? qrsRes : [];

      // Si antes había un QR activo y ahora desapareció (porque Administración lo escaneó), celebrar en vivo
      if (prevQrsCountRef.current > listaQrs.length && listaQrs.length < prevQrsCountRef.current) {
        const algunQrAunVigenteDesaparecio = prevQrsCountRef.current > 0;
        if (algunQrAunVigenteDesaparecio && silencioso) {
          setMensajeCelebracion('¡Tu código QR fue escaneado en recepción! Se acreditó tu corazón.');
          setNuevaEstampitaCelebracion(true);
          setTimeout(() => setNuevaEstampitaCelebracion(false), 8000);
        }
      }
      prevQrsCountRef.current = listaQrs.length;

      setTurnosUsuario(listaTurnos);
      setQrsActivos(listaQrs);
    } finally {
      setCargandoTurnos(false);
      setRefrescandoQrs(false);
    }
  }, [currentUser]);

  // Cargar los turnos reales y los QRs activos del usuario autenticado
  useEffect(() => {
    const actual = lealtadService.getTarjetaCliente(clienteId, clienteNombre);
    setTarjetaCliente(actual);
    prevQrsCountRef.current = 0;
    void cargarTurnosYQrs(false);
  }, [currentUser?.usuarioId, clienteId, clienteNombre, cargarTurnosYQrs]);

  // Polling suave para detectar automáticamente cuando el profesional habilita un QR o Administración lo escanea
  useEffect(() => {
    if (!currentUser) return;
    const intervaloMs = qrsActivos.length > 0 ? 4000 : 12000;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void cargarTurnosYQrs(true);
      }
    }, intervaloMs);
    return () => clearInterval(timer);
  }, [currentUser, qrsActivos.length, cargarTurnosYQrs]);

  // Reloj de cuenta regresiva cuando hay QRs activos en pantalla
  useEffect(() => {
    if (qrsActivos.length === 0) return;
    const tick = setInterval(() => setAhoraMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [qrsActivos.length]);

  const detenerCamaraCliente = useCallback(async () => {
    if (scannerClienteRef.current) {
      try {
        if (scannerClienteRef.current.isScanning) {
          await scannerClienteRef.current.stop();
        }
        scannerClienteRef.current.clear();
      } catch {}
      scannerClienteRef.current = null;
    }
    setCamaraClienteActiva(false);
  }, []);

  const procesarQrCliente = useCallback(async (rawText: string) => {
    const limpio = rawText.trim();
    if (!limpio) return;
    setValidandoQrCliente(true);
    setErrorQrCliente(null);
    setResultadoQrCliente(null);
    try {
      const res = await fidelizacionApi.escanearQr(limpio);
      setResultadoQrCliente(res);
      setTokenManualCliente('');
      setMensajeCelebracion(res.mensaje);
      setNuevaEstampitaCelebracion(true);
      setTimeout(() => setNuevaEstampitaCelebracion(false), 8000);
      await cargarTurnosYQrs(true);
    } catch (err: any) {
      setErrorQrCliente(err?.message || 'No se pudo validar el código QR. Verificá que esté vigente (5 min) y no haya sido utilizado.');
    } finally {
      setValidandoQrCliente(false);
    }
  }, [cargarTurnosYQrs]);

  useEffect(() => {
    if (!camaraClienteActiva || !mostrarEscanerCliente) return;
    let cancelled = false;

    const iniciar = async () => {
      try {
        const html5QrCode = new Html5Qrcode('cliente-qr-reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        scannerClienteRef.current = html5QrCode;
        const scanConfig = {
          fps: 12,
          qrbox: (w: number, h: number) => {
            const size = Math.max(180, Math.min(250, Math.floor(Math.min(w, h) * 0.72)));
            return { width: size, height: size };
          },
        };
        const onSuccess = async (decodedText: string) => {
          if (cancelled) return;
          await detenerCamaraCliente();
          await procesarQrCliente(decodedText);
        };
        try {
          await html5QrCode.start({ facingMode: 'environment' }, scanConfig, onSuccess, () => {});
        } catch {
          await html5QrCode.start({ facingMode: 'user' }, scanConfig, onSuccess, () => {});
        }
      } catch {
        if (!cancelled) {
          setErrorQrCliente('No se pudo acceder a la cámara. Otorgá permisos al navegador o usá HTTPS, o subí una foto del QR.');
          setCamaraClienteActiva(false);
        }
      }
    };

    void iniciar();
    return () => {
      cancelled = true;
      void detenerCamaraCliente();
    };
  }, [camaraClienteActiva, mostrarEscanerCliente, detenerCamaraCliente, procesarQrCliente]);

  const handleSubirImagenQrCliente = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorQrCliente(null);
    setValidandoQrCliente(true);
    try {
      const tempScanner = new Html5Qrcode('cliente-qr-file-decoder', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      const decoded = await tempScanner.scanFile(file, false);
      tempScanner.clear();
      await procesarQrCliente(decoded);
    } catch {
      setErrorQrCliente('No se detectó un código QR legible en la imagen seleccionada. Intentá con una foto más nítida.');
      setValidandoQrCliente(false);
    } finally {
      if (fileQrInputRef.current) fileQrInputRef.current.value = '';
    }
  };

  const handleCopiarCupon = async (codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCuponCopiado(codigo);
      setTimeout(() => setCuponCopiado(null), 2500);
    } catch {}
  };

  useEffect(() => {
    const handler = (e: any) => {
      const actual = lealtadService.getTarjetaCliente(clienteId, clienteNombre);
      setTarjetaCliente(actual);
      setNuevaEstampitaCelebracion(true);
      if (e?.detail?.tipoTarjeta?.nombre) {
        setMensajeCelebracion(`¡Sumaste 1 corazón en ${e.detail.tipoTarjeta.nombre}!`);
      } else {
        setMensajeCelebracion('¡Recepción acaba de acreditarte un corazón en tu tarjeta!');
      }
      setTimeout(() => setNuevaEstampitaCelebracion(false), 8000);
    };

    const handleTipos = () => {
      setTiposTarjetas(lealtadService.getTiposTarjetas().filter(t => t.activa));
    };

    window.addEventListener(EVENTO_ESTAMPITA_ACREDITADA, handler);
    window.addEventListener(EVENTO_TIPOS_TARJETAS_ACTUALIZADOS, handleTipos);

    return () => {
      window.removeEventListener(EVENTO_ESTAMPITA_ACREDITADA, handler);
      window.removeEventListener(EVENTO_TIPOS_TARJETAS_ACTUALIZADOS, handleTipos);
    };
  }, [currentUser?.usuarioId, clienteId, clienteNombre]);

  // Estilos de borde fino de color y detalles según la especialidad
  const getCardStyle = (tema: ColorTemaTarjeta) => {
    switch (tema) {
      case 'rose':
        return {
          borderStyle: 'border-[#E08A97]',
          badgeColor: 'bg-pink-50 text-[#A04355] border-pink-200',
          accentColor: '#A04355',
          progressBg: 'bg-[#A04355]',
          accentText: 'text-[#A04355]',
          lightBg: 'bg-pink-50/60',
        };
      case 'wine':
        return {
          borderStyle: 'border-[#7A3B3B]',
          badgeColor: 'bg-[#FAF0F0] text-[#7A3B3B] border-[#7A3B3B]/30',
          accentColor: '#7A3B3B',
          progressBg: 'bg-[#7A3B3B]',
          accentText: 'text-[#7A3B3B]',
          lightBg: 'bg-[#FAF0F0]/60',
        };
      case 'emerald':
        return {
          borderStyle: 'border-[#4A8068]',
          badgeColor: 'bg-emerald-50 text-[#2D5A46] border-emerald-200',
          accentColor: '#2D5A46',
          progressBg: 'bg-[#2D5A46]',
          accentText: 'text-[#2D5A46]',
          lightBg: 'bg-emerald-50/60',
        };
      case 'dark':
        return {
          borderStyle: 'border-[#4A423A]',
          badgeColor: 'bg-stone-100 text-[#3C3530] border-stone-300',
          accentColor: '#3C3530',
          progressBg: 'bg-[#3C3530]',
          accentText: 'text-[#3C3530]',
          lightBg: 'bg-stone-100/60',
        };
      case 'gold':
        return {
          borderStyle: 'border-[#C5A358]',
          badgeColor: 'bg-amber-50 text-[#8C6D2E] border-amber-200',
          accentColor: '#B38E46',
          progressBg: 'bg-[#B38E46]',
          accentText: 'text-[#8C6D2E]',
          lightBg: 'bg-amber-50/60',
        };
      case 'violet':
        return {
          borderStyle: 'border-[#8F5B9B]',
          badgeColor: 'bg-purple-50 text-[#694273] border-purple-200',
          accentColor: '#694273',
          progressBg: 'bg-[#694273]',
          accentText: 'text-[#694273]',
          lightBg: 'bg-purple-50/60',
        };
      default:
        return {
          borderStyle: 'border-[#7A3B3B]',
          badgeColor: 'bg-[#FAF0F0] text-[#7A3B3B] border-[#7A3B3B]/30',
          accentColor: '#7A3B3B',
          progressBg: 'bg-[#7A3B3B]',
          accentText: 'text-[#7A3B3B]',
          lightBg: 'bg-[#FAF0F0]/60',
        };
    }
  };

  // Filtrar QRs todavía vigentes según reloj local
  const qrsVigentes = useMemo(() => {
    return qrsActivos.filter(qr => {
      const exp = new Date(qr.fechaExpiracion).getTime();
      return Number.isNaN(exp) || exp > ahoraMs;
    });
  }, [qrsActivos, ahoraMs]);

  const formatCountdown = (fechaExpiracion: string) => {
    const diffSec = Math.max(0, Math.floor((new Date(fechaExpiracion).getTime() - ahoraMs) / 1000));
    const min = Math.floor(diffSec / 60);
    const sec = diffSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // Mostrar EXCLUSIVAMENTE las tarjetas habilitadas explícitamente por el Administrador en PostgreSQL.
  // Un usuario recién registrado no tiene tarjetas asignadas hasta que la administración las habilite.
  const tarjetasActivas = useMemo(() => {
    if (!currentUser || tarjetasHabilitadas.length === 0) return [];

    return tarjetasHabilitadas.map(th => {
      const tipoCatalogo = tiposTarjetas.find(t => t.id === th.tipoTarjetaId);
      const tipo: TipoTarjetaMembresia = tipoCatalogo || {
        id: th.tipoTarjetaId,
        nombre: th.nombre,
        categoria: (th.categoria as TipoTarjetaMembresia['categoria']) || 'Todas',
        descripcion: th.descripcion || '',
        estampitasRequeridas: th.estampitasRequeridas || 6,
        recompensaTitulo: th.recompensaTitulo || 'Beneficio Exclusivo',
        tipoPremio: (th.tipoPremio as TipoTarjetaMembresia['tipoPremio']) || 'porcentaje',
        valorPremio: th.valorPremio || 20,
        validezDias: th.validezDias || 45,
        colorTema: (th.colorTema as ColorTemaTarjeta) || 'wine',
        icono: th.icono || 'sparkles',
        activa: true,
        fechaCreacion: th.fechaHabilitacion,
      };

      return {
        tipo,
        estampitasActuales: th.estampitasActuales || 0,
        turnosCompletados: th.estampitasActuales || 0,
        turnosProgramados: 0,
        totalCanjeadas: th.totalCanjeadas || 0,
        serviciosUsados: [] as string[],
        ultimaVisita: th.ultimaAcreditacion || th.fechaHabilitacion,
      };
    });
  }, [currentUser, tarjetasHabilitadas, tiposTarjetas]);

  // Historial real de movimientos / premios del cliente (sin datos ficticios compartidos)
  const historialReal = useMemo(() => {
    if (!currentUser) return [];

    const items: { fecha: string; servicio: string; tarjeta: string; completado: boolean }[] = [];

    // 1. Movimientos acreditados por QR o mostrador
    if (tarjetaCliente.historial && tarjetaCliente.historial.length > 0) {
      for (const h of tarjetaCliente.historial) {
        items.push({
          fecha: h.fecha,
          servicio: h.servicio,
          tarjeta: h.tarjetaNombre || 'Membresía Nàvin',
          completado: true,
        });
      }
    }

    // 2. Turnos completados del usuario que aún no figuran en el historial local
    for (const t of turnosUsuario) {
      const esCompletado =
        t.estado === 3 || String(t.estado).toLowerCase().trim() === 'completado';
      if (!esCompletado) continue;

      const fechaStr = t.fechaHoraInicio
        ? new Date(t.fechaHoraInicio).toLocaleDateString('es-AR')
        : '';
      const nombresServicios = (t.servicios || []).map(s => s.nombre).join(', ') || 'Tratamiento en cabina';
      const primerServicio = t.servicios?.[0]?.nombre || nombresServicios;
      const tipo = lealtadService.determinarTipoTarjetaParaServicio(primerServicio);

      const yaExiste = items.some(
        i => i.servicio.toLowerCase() === nombresServicios.toLowerCase() && i.fecha === fechaStr
      );
      if (!yaExiste) {
        items.push({
          fecha: fechaStr,
          servicio: nombresServicios,
          tarjeta: tipo.nombre,
          completado: true,
        });
      }
    }

    // 3. Premios desbloqueados por completar una tarjeta
    for (const card of tarjetasActivas) {
      if (card.estampitasActuales >= card.tipo.estampitasRequeridas) {
        items.unshift({
          fecha: card.ultimaVisita ? new Date(card.ultimaVisita).toLocaleDateString('es-AR') : 'Disponible hoy',
          servicio: card.tipo.recompensaTitulo,
          tarjeta: card.tipo.nombre,
          completado: false,
        });
      }
    }

    return items;
  }, [currentUser, tarjetaCliente.historial, turnosUsuario, tarjetasActivas]);

  const totalEstampillas = tarjetasActivas.length > 0
    ? Math.max(estampitasBackend, tarjetasActivas.reduce((acc, item) => acc + item.estampitasActuales, 0))
    : 0;
  const recompensasDesbloqueadas = Math.max(
    cuponesReales.length,
    tarjetasActivas.reduce((acc, item) => acc + item.totalCanjeadas, 0)
  );

  // Renderizador de Estampitas de CORAZÓN que se vuelven ROJAS al obtenerlas
  const renderEstampillas = (actual: number, total: number) => {
    return (
      <div className="flex flex-wrap gap-2.5 sm:gap-3">
        {Array.from({ length: total }).map((_, idx) => {
          const isStamped = idx < actual;
          return (
            <div
              key={idx}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex flex-col items-center justify-center transition-all ${
                isStamped
                  ? 'bg-rose-50 border border-red-200 shadow-xs scale-105'
                  : 'bg-[#FAF8F5] border border-[#EDE8E1] hover:border-[#DDD5C8]'
              }`}
            >
              {isStamped ? (
                <Heart className="w-6 h-6 sm:w-7 sm:h-7 text-red-500 fill-red-500 drop-shadow-xs transition-all duration-300 animate-in zoom-in-75" />
              ) : (
                <Heart className="w-5 h-5 sm:w-6 sm:h-6 text-[#DDD5C8] stroke-[1.5]" />
              )}
              <span className={`text-[9px] font-mono font-bold mt-0.5 ${isStamped ? 'text-red-500 font-extrabold' : 'text-[#8A7F74]'}`}>
                {isStamped ? '✓' : idx + 1}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F7F4F0] py-10 px-4 sm:px-6 lg:px-8">
      {/* Toast de Estampita Acreditada en vivo */}
      {nuevaEstampitaCelebracion && (
        <div className="fixed top-6 right-6 z-50 px-5 py-4 rounded-3xl shadow-2xl flex items-center gap-3.5 border bg-white text-[#2A2825] border-red-200 animate-in fade-in slide-in-from-top-6">
          <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-red-200 flex items-center justify-center shrink-0">
            <Heart className="w-6 h-6 text-red-500 fill-red-500 animate-pulse" />
          </div>
          <div>
            <p className="font-extrabold text-sm text-[#2A2825]">¡Nuevo Corazón Acreditado!</p>
            <p className="text-xs text-[#8A7F74]">
              {mensajeCelebracion || 'Recepción acaba de sellar tu tarjeta digital de fidelidad.'}
            </p>
          </div>
        </div>
      )}

      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header principal */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-[#EDE8E1] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EDE8E1] text-[#7A3B3B] mb-2">
              <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500" />
              <span>Club de Fidelidad & Membresías</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2A2825]">
              Mis Tarjetas de Fidelidad
            </h1>
            <p className="text-sm text-[#8A7F74] mt-1">
              Juntá corazones en cada cita y obtené tratamientos bonificados y descuentos exclusivos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
            {currentUser && (
              <button
                type="button"
                onClick={() => {
                  const abrir = !mostrarEscanerCliente;
                  if (!abrir) void detenerCamaraCliente();
                  setMostrarEscanerCliente(abrir);
                  setErrorQrCliente(null);
                  setResultadoQrCliente(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#7A3B3B] hover:bg-[#5E2C2C] text-white text-xs sm:text-sm font-bold shadow-xs transition-all cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>{mostrarEscanerCliente ? 'Ocultar Escáner QR' : 'Escanear QR en Local'}</span>
              </button>
            )}
            <div className="flex items-center gap-3 bg-[#FAF8F5] px-4 py-3 rounded-2xl border border-[#EDE8E1]">
              <div className="w-10 h-10 rounded-full bg-[#7A3B3B] text-white flex items-center justify-center font-bold text-sm shadow-xs">
                {clienteNombre.charAt(0)}
              </div>
              <div>
                <p className="text-xs text-[#8A7F74]">Titular de Membresía</p>
                <p className="text-sm font-bold text-[#2A2825]">{clienteNombre}</p>
              </div>
            </div>
          </div>
        </div>

        {/* ESCÁNER QR INTEGRADO PARA EL CLIENTE (HU-13) */}
        {currentUser && mostrarEscanerCliente && (
          <div className="bg-white rounded-3xl border-2 border-[#7A3B3B]/30 p-6 sm:p-8 shadow-sm space-y-5 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EDE8E1] pb-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-[#2A2825] flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#7A3B3B]" />
                  <span>Escanear Código QR de Fidelización</span>
                </h2>
                <p className="text-xs text-[#8A7F74] mt-0.5">
                  Apuntá tu cámara al código QR exhibido en mostrador (vigencia 5 min) o subí una captura para sumar tu estampita al instante.
                </p>
              </div>
            </div>

            {resultadoQrCliente && (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm space-y-1.5">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{resultadoQrCliente.mensaje}</span>
                </div>
                {resultadoQrCliente.cuponGenerado && (
                  <p className="font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    🎉 Cupón desbloqueado: <code>{resultadoQrCliente.cuponGenerado.codigo}</code> ({resultadoQrCliente.cuponGenerado.descuento}% OFF)
                  </p>
                )}
              </div>
            )}

            {errorQrCliente && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorQrCliente}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              <div className="space-y-3">
                <div id="cliente-qr-reader" className="rounded-2xl overflow-hidden bg-[#FAF8F5] border border-[#EDE8E1] min-h-[220px]" />
                <div id="cliente-qr-file-decoder" className="hidden" />
                <div className="flex flex-wrap gap-2">
                  {camaraClienteActiva ? (
                    <button
                      type="button"
                      onClick={() => void detenerCamaraCliente()}
                      className="flex-1 py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Detener Cámara
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorQrCliente(null);
                        setCamaraClienteActiva(true);
                      }}
                      className="flex-1 py-2.5 px-4 bg-[#7A3B3B] hover:bg-[#5E2C2C] text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Abrir Cámara</span>
                    </button>
                  )}

                  <input
                    ref={fileQrInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleSubirImagenQrCliente}
                    className="hidden"
                    id="cliente-qr-upload-input"
                  />
                  <label
                    htmlFor="cliente-qr-upload-input"
                    className="py-2.5 px-4 bg-[#FAF8F5] hover:bg-[#EDE8E1] text-[#3C3530] border border-[#DDD5C8] rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Leer desde Foto</span>
                  </label>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void procesarQrCliente(tokenManualCliente);
                }}
                className="space-y-3 bg-[#FAF8F5] p-5 rounded-2xl border border-[#EDE8E1]"
              >
                <label className="block text-xs font-bold text-[#2A2825]">
                  Código de respaldo manual
                </label>
                <p className="text-[11px] text-[#8A7F74]">
                  Si tu cámara no enfoca, ingresá o pegá el código del QR provisto en recepción:
                </p>
                <input
                  type="text"
                  value={tokenManualCliente}
                  onChange={(e) => setTokenManualCliente(e.target.value)}
                  placeholder="Ej: EST1.12.177..."
                  className="w-full px-3.5 py-2.5 bg-white border border-[#EDE8E1] rounded-xl text-xs font-mono text-[#2A2825]"
                />
                <button
                  type="submit"
                  disabled={validandoQrCliente || !tokenManualCliente.trim()}
                  className="w-full py-2.5 bg-[#3C3530] hover:bg-[#2A2825] text-white rounded-xl text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {validandoQrCliente ? 'Validando QR...' : 'Acreditar Estampita'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* BILLETERA DE CUPONES GANADOS (HU-13 / RF-11) */}
        {currentUser && cuponesReales.length > 0 && (
          <div className="bg-white rounded-3xl border border-emerald-200 p-6 sm:p-8 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[#EDE8E1] pb-3">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-[#2A2825] flex items-center gap-2">
                  <Tag className="w-5 h-5 text-emerald-700" />
                  <span>Tus Cupones de Descuento Disponibles</span>
                </h2>
                <p className="text-xs text-[#8A7F74]">
                  Usá estos códigos en tu carrito de compras para aplicar automáticamente tu recompensa
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold">
                {cuponesReales.length} activo{cuponesReales.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {cuponesReales.map(cupon => (
                <div
                  key={cupon.cuponId}
                  className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EDE8E1] flex items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <code className="px-2.5 py-1 rounded-lg bg-white border border-[#7A3B3B]/30 text-[#7A3B3B] font-mono font-extrabold text-sm">
                        {cupon.codigo}
                      </code>
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        {cupon.descuento <= 100 ? `${cupon.descuento}% OFF` : `$${cupon.descuento.toLocaleString('es-AR')} OFF`}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8A7F74]">
                      Válido hasta {new Date(cupon.fechaExpiracion).toLocaleDateString('es-AR')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopiarCupon(cupon.codigo)}
                    className="px-3 py-2 rounded-xl bg-white hover:bg-[#EDE8E1] border border-[#DDD5C8] text-xs font-bold text-[#3C3530] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {cuponCopiado === cupon.codigo ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Métricas / Stats de Fidelidad */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {/* Métrica 1: Corazones Totales */}
          <div className="bg-white rounded-3xl p-6 border border-[#EDE8E1] shadow-xs flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-red-500 shadow-2xs">
              <Heart className="w-7 h-7 fill-red-500 text-red-500" />
            </div>
            <div>
              <p className="text-3xl sm:text-4xl font-extrabold text-[#2A2825] leading-none">
                {totalEstampillas}
              </p>
              <p className="text-xs uppercase tracking-wider text-[#8A7F74] font-semibold mt-1.5">
                Corazones Acumulados
              </p>
            </div>
          </div>

          {/* Métrica 2: Tarjetas Disponibles */}
          <div className="bg-white rounded-3xl p-6 border border-[#EDE8E1] shadow-xs flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FAF8F5] border border-[#EDE8E1] flex items-center justify-center text-[#3C3530] shadow-2xs">
              <Layers className="w-7 h-7" />
            </div>
            <div>
              <p className="text-3xl sm:text-4xl font-extrabold text-[#2A2825] leading-none">
                {tarjetasActivas.length}
              </p>
              <p className="text-xs uppercase tracking-wider text-[#8A7F74] font-semibold mt-1.5">
                Membresías Activas
              </p>
            </div>
          </div>

          {/* Métrica 3: Recompensas Desbloqueadas */}
          <div className="bg-white rounded-3xl p-6 border border-[#EDE8E1] shadow-xs flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FAF8F5] border border-[#EDE8E1] flex items-center justify-center text-[#7A3B3B] shadow-2xs">
              <Award className="w-7 h-7" />
            </div>
            <div>
              <p className="text-3xl sm:text-4xl font-extrabold text-[#2A2825] leading-none">
                {recompensasDesbloqueadas}
              </p>
              <p className="text-xs uppercase tracking-wider text-[#8A7F74] font-semibold mt-1.5">
                Premios Desbloqueados
              </p>
            </div>
          </div>
        </div>

        {/* BLOQUE DE CÓDIGO QR HABILITADO PARA ESCANEAR EN RECEPCIÓN */}
        {currentUser && qrsVigentes.length > 0 && (
          <div className="space-y-4">
            {qrsVigentes.map(qr => {
              const tarjetaDestino = lealtadService.determinarTipoTarjetaParaServicio(qr.servicioNombre || '');
              return (
                <div
                  key={qr.qrTokenId}
                  className="bg-white rounded-3xl border-2 border-[#7A3B3B] shadow-md p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6 animate-in fade-in"
                >
                  <div className="space-y-3 text-center md:text-left flex-1">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-[#7A3B3B] text-xs font-bold">
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR Habilitado · Listo para escanear</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#2A2825]">
                      Mostrá este QR a la administradora
                    </h2>
                    <p className="text-sm text-[#5A524A] leading-relaxed">
                      Tu profesional habilitó tu código para acreditar un corazón en{' '}
                      <strong className="text-[#7A3B3B]">{tarjetaDestino.nombre}</strong>
                      {qr.servicioNombre ? ` (${qr.servicioNombre})` : ''}. Presentá esta pantalla en recepción para que lo escaneen.
                    </p>

                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-1 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 font-semibold">
                        <Clock className="w-3.5 h-3.5 text-amber-700" />
                        Válido por {formatCountdown(qr.fechaExpiracion)}
                      </span>
                      {qr.turnoId && (
                        <span className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] text-[#5A524A] border border-[#EDE8E1] font-mono font-semibold">
                          Turno #{qr.turnoId}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void cargarTurnosYQrs(true)}
                        disabled={refrescandoQrs}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF8F5] hover:bg-[#EDE8E1] text-[#3C3530] border border-[#DDD5C8] font-semibold transition-colors cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refrescandoQrs ? 'animate-spin' : ''}`} />
                        <span>Verificar estado</span>
                      </button>
                    </div>
                  </div>

                  {/* Imagen del Código QR real (QRCoder) nítida y de alto contraste para escaneo con cámara */}
                  <div className="flex flex-col items-center shrink-0">
                    <div className="p-4 bg-white rounded-2xl border-2 border-[#EDE8E1] shadow-sm">
                      {qr.qrImageDataUri ? (
                        <img
                          src={qr.qrImageDataUri}
                          alt={`Código QR Turno #${qr.turnoId}`}
                          className="w-52 h-52 sm:w-56 sm:h-56 object-contain [image-rendering:pixelated]"
                        />
                      ) : qr.qrSvg ? (
                        <div
                          className="w-52 h-52 sm:w-56 sm:h-56 [&>svg]:w-full [&>svg]:h-full"
                          dangerouslySetInnerHTML={{ __html: qr.qrSvg }}
                        />
                      ) : null}
                    </div>
                    <code className="text-[11px] font-mono font-bold text-[#7A3B3B] mt-2 bg-[#FAF8F5] px-2.5 py-0.5 rounded-lg border border-[#EDE8E1]">
                      {qr.token}
                    </code>
                    <span className="text-[10px] text-[#8A7F74] mt-1 font-medium">
                      Se actualiza automáticamente al ser escaneado
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sección: Mis Tarjetas en Blanco con Borde Fino de Color */}
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#2A2825]">
                Tus Tarjetas Habilitadas por el Centro
              </h2>
              <p className="text-xs text-[#8A7F74]">
                Solo se muestran las tarjetas de estampitas que la administración habilitó para tu cuenta
              </p>
            </div>
            <span className="text-xs text-[#7A3B3B] font-bold bg-[#FAF8F5] px-3 py-1.5 rounded-full border border-[#EDE8E1] self-start sm:self-auto">
              Habilitadas por Administración
            </span>
          </div>

          {cargandoTurnos ? (
            <div className="bg-white rounded-3xl border border-[#EDE8E1] p-12 text-center shadow-xs">
              <Loader2 className="w-8 h-8 text-[#7A3B3B] animate-spin mx-auto mb-3" />
              <p className="text-sm font-medium text-[#5A524A]">Cargando tus tarjetas habilitadas...</p>
            </div>
          ) : !currentUser ? (
            <div className="bg-white rounded-3xl border border-[#EDE8E1] p-10 text-center shadow-xs space-y-4">
              <div className="w-16 h-16 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
                <Heart className="w-8 h-8 text-[#7A3B3B]" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-lg font-bold text-[#2A2825]">Iniciá sesión para ver tus tarjetas</h3>
                <p className="text-sm text-[#8A7F74]">
                  Las tarjetas de fidelidad son habilitadas por la administración del centro cuando comenzás a realizar tus tratamientos.
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('auth')}
                  className="px-6 py-2.5 rounded-xl bg-[#7A3B3B] hover:bg-[#5E2C2C] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Iniciar Sesión / Registrarse
                </button>
              )}
            </div>
          ) : tarjetasActivas.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#EDE8E1] p-10 text-center shadow-xs space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#FAF8F5] border border-[#EDE8E1] flex items-center justify-center mx-auto">
                <ShieldCheck className="w-8 h-8 text-[#7A3B3B]" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-lg font-bold text-[#2A2825]">Todavía no tenés tarjetas habilitadas</h3>
                <p className="text-sm text-[#8A7F74]">
                  Al registrarte aún no tenés una tarjeta asignada. Cuando realices un servicio, el administrador del centro habilitará tu tarjeta de estampitas correspondiente para que comiences a acumular corazones.
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('reservar')}
                  className="px-6 py-2.5 rounded-xl bg-[#7A3B3B] hover:bg-[#5E2C2C] text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Reservar mi primer turno</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {tarjetasActivas.map(({ tipo: tarjeta, estampitasActuales: estampitas, turnosProgramados, serviciosUsados }) => {
                const estilo = getCardStyle(tarjeta.colorTema);
                const porcentaje = Math.min(100, Math.round((estampitas / tarjeta.estampitasRequeridas) * 100));
                const isComplete = estampitas >= tarjeta.estampitasRequeridas;
                const faltan = Math.max(0, tarjeta.estampitasRequeridas - estampitas);

                return (
                  <div
                    key={tarjeta.id}
                    className={`bg-white text-[#2A2825] rounded-3xl p-6 sm:p-8 shadow-xs hover:shadow-md transition-all duration-300 border ${estilo.borderStyle} relative overflow-hidden`}
                  >
                    {/* Detalle visual superior de la tarjeta */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                      <div className="flex items-center gap-4">
                        <div className={`w-14 h-14 rounded-2xl ${estilo.lightBg} border ${estilo.borderStyle} flex items-center justify-center shadow-2xs shrink-0`}>
                          {tarjeta.categoria === 'Masajes' ? (
                            <Layers className="w-6 h-6 text-[#4A8068]" />
                          ) : tarjeta.categoria === 'Facial' ? (
                            <Award className="w-6 h-6 text-[#7A3B3B]" />
                          ) : tarjeta.categoria === 'Todas' ? (
                            <ShieldCheck className="w-6 h-6 text-[#4A423A]" />
                          ) : (
                            <Sparkles className="w-6 h-6 text-[#A04355]" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${estilo.badgeColor}`}>
                              {tarjeta.categoria}
                            </span>
                            {turnosProgramados > 0 && (
                              <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                {turnosProgramados} turno{turnosProgramados === 1 ? '' : 's'} próximo{turnosProgramados === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                          <h3 className="text-xl sm:text-2xl font-bold text-[#2A2825] tracking-wide">
                            {tarjeta.nombre}
                          </h3>
                          <p className="text-xs text-[#8A7F74] mt-0.5">
                            {estampitas} de {tarjeta.estampitasRequeridas} corazones acumulados
                            {serviciosUsados.length > 0 && ` · ${serviciosUsados.join(', ')}`}
                          </p>
                        </div>
                      </div>

                      {isComplete ? (
                        <div className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-4 py-2 rounded-full font-bold text-xs flex items-center gap-1.5 shadow-2xs self-start sm:self-auto">
                          <Gift className="w-4 h-4 text-emerald-600" />
                          <span>¡Tarjeta Completa! Lista para Canjear</span>
                        </div>
                      ) : (
                        <div className="bg-[#FAF8F5] px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#5A524A] border border-[#EDE8E1] self-start sm:self-auto">
                          Faltan {faltan} corazón{faltan === 1 ? '' : 'es'} para el premio
                        </div>
                      )}
                    </div>

                    {/* Barra de progreso */}
                    <div className="mb-6 bg-[#FAF8F5] p-4 rounded-2xl border border-[#EDE8E1]">
                      <div className="w-full bg-[#EDE8E1] rounded-full h-2.5 overflow-hidden">
                        <div
                          className={`${estilo.progressBg} h-full rounded-full transition-all duration-700 shadow-xs`}
                          style={{ width: `${porcentaje}%` }}
                        />
                      </div>
                      <div className="flex justify-between items-center text-xs text-[#5A524A] mt-2.5">
                        <span>Progreso: <strong>{porcentaje}%</strong></span>
                        <span className={estilo.accentText}>
                          {isComplete
                            ? '¡Meta alcanzada!'
                            : `${estampitas}/${tarjeta.estampitasRequeridas} visitas completadas en ${tarjeta.categoria}`}
                        </span>
                      </div>
                    </div>

                    {/* Grilla de estampillas: CORAZONES QUE SE PONEN ROJOS */}
                    <div className="mb-6">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#8A7F74] mb-3">
                        Estampillas acumuladas ({tarjeta.estampitasRequeridas} corazones requeridos):
                      </p>
                      {renderEstampillas(estampitas, tarjeta.estampitasRequeridas)}
                    </div>

                    {/* Bloque Recompensa */}
                    <div className="pt-5 border-t border-[#EDE8E1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8A7F74]">
                          Premio al completar {tarjeta.estampitasRequeridas} corazones:
                        </p>
                        <p className={`text-base sm:text-lg font-bold ${estilo.accentText}`}>
                          {tarjeta.recompensaTitulo}
                        </p>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] text-[#8A7F74] block font-mono">
                          {clienteCodigo}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Historial de Movimientos y Recompensas */}
        <div className="bg-white rounded-3xl border border-[#EDE8E1] p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#EDE8E1]">
            <h2 className="text-xl font-bold text-[#2A2825]">
              Historial de Corazones y Recompensas
            </h2>
            <span className="text-xs text-[#8A7F74]">
              {historialReal.length} registro{historialReal.length === 1 ? '' : 's'}
            </span>
          </div>

          {historialReal.length === 0 ? (
            <p className="text-sm text-[#8A7F74] py-4 text-center">
              Aún no tenés movimientos ni recompensas registradas en tu cuenta.
            </p>
          ) : (
            <div className="divide-y divide-[#EDE8E1]">
              {historialReal.map((item, idx) => (
                <div
                  key={idx}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF8F5] px-2 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                      <Trophy className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#2A2825]">
                        {item.servicio}
                      </h3>
                      <p className="text-xs text-[#8A7F74]">
                        {item.tarjeta}{item.fecha ? ` • ${item.fecha}` : ''}
                      </p>
                    </div>
                  </div>

                  <div>
                    {item.completado ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Corazón Acreditado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                        <Clock className="w-3.5 h-3.5" />
                        Premio Disponible
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
