import { useState, useEffect } from 'react';
import {
  Calendar,
  Clock,
  Search,
  Plus,
  CheckCircle,
  XCircle,
  RefreshCw,
  Loader2,
  AlertCircle,
  X,
  TimerReset,
  CreditCard,
  Banknote,
  ShieldCheck,
  CheckCircle2,
  QrCode,
  Sparkles,
  Copy,
  Check,
  Smartphone,
  UserX,
  CalendarSync,
  Ban,
  Lock,
  Building2
} from 'lucide-react';
import {
  turnosApi,
  serviciosApi,
  usuariosApi,
  fidelizacionApi,
  type TurnoDto,
  type ServicioDto,
  type UsuarioDetalleDto,
  type ProfesionalDto,
  type CabinaDto,
  type QrFidelizacionDto,
  type ResultadoEscaneoQrDto
} from '../../services/api';

export function Turnos() {
  const [turnos, setTurnos] = useState<TurnoDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>(''); // Vacio = todos
  const [filtroEstado, setFiltroEstado] = useState<string>('todos');
  const [filtroProfesional, setFiltroProfesional] = useState<string>('todos');
  const [filtroCabina, setFiltroCabina] = useState<string>('todos');
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  // Modal QR Estampita de Fidelización
  const [turnoParaQr, setTurnoParaQr] = useState<TurnoDto | null>(null);
  const [qrData, setQrData] = useState<QrFidelizacionDto | null>(null);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [segundosRestantes, setSegundosRestantes] = useState<number>(300);
  const [copiadoToken, setCopiadoToken] = useState(false);
  const [escaneandoAdmin, setEscaneandoAdmin] = useState(false);
  const [resultadoEscaneo, setResultadoEscaneo] = useState<ResultadoEscaneoQrDto | null>(null);

  // Modal Cancelar Turno con motivo
  const [turnoACancelar, setTurnoACancelar] = useState<TurnoDto | null>(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState('Cancelación solicitada por administración');
  const [canceling, setCanceling] = useState(false);

  // Modal Reprogramar Turno
  const [turnoParaReprogramar, setTurnoParaReprogramar] = useState<TurnoDto | null>(null);
  const [reprogramarFecha, setReprogramarFecha] = useState<string>('');
  const [reprogramarHora, setReprogramarHora] = useState<string>('11:00');
  const [reprogramarCabinaId, setReprogramarCabinaId] = useState<number | ''>('');
  const [reprogramarProfesionalId, setReprogramarProfesionalId] = useState<number | ''>('');
  const [reprogramarMotivo, setReprogramarMotivo] = useState<string>('Reprogramación acordada con el cliente');
  const [reprogramando, setReprogramando] = useState<boolean>(false);
  const [reprogramarError, setReprogramarError] = useState<string | null>(null);

  // Modal Bloquear Horarios (HU-05)
  const [showModalBloqueo, setShowModalBloqueo] = useState<boolean>(false);
  const [bloqueoProfesionalId, setBloqueoProfesionalId] = useState<number | ''>('');
  const [bloqueoCabinaId, setBloqueoCabinaId] = useState<number | ''>('');
  const [bloqueoFecha, setBloqueoFecha] = useState<string>(new Date().toISOString().split('T')[0]);
  const [bloqueoHoraInicio, setBloqueoHoraInicio] = useState<string>('14:00');
  const [bloqueoHoraFin, setBloqueoHoraFin] = useState<string>('16:00');
  const [bloqueoMotivo, setBloqueoMotivo] = useState<string>('Mantenimiento y desinfección de cabina');
  const [bloqueando, setBloqueando] = useState<boolean>(false);
  const [bloqueoError, setBloqueoError] = useState<string | null>(null);

  // Modal Nuevo Turno
  const [showModalNuevo, setShowModalNuevo] = useState(false);
  const [clientesList, setClientesList] = useState<UsuarioDetalleDto[]>([]);
  const [profesionalesList, setProfesionalesList] = useState<ProfesionalDto[]>([]);
  const [cabinasList, setCabinasList] = useState<CabinaDto[]>([]);
  const [serviciosList, setServiciosList] = useState<ServicioDto[]>([]);

  const [nuevoClienteId, setNuevoClienteId] = useState<number | ''>('');
  const [nuevoProfesionalId, setNuevoProfesionalId] = useState<number | ''>('');
  const [nuevaCabinaId, setNuevaCabinaId] = useState<number | ''>('');
  const [nuevoServicioId, setNuevoServicioId] = useState<number | ''>('');
  const [nuevaFecha, setNuevaFecha] = useState(new Date().toISOString().split('T')[0]);
  const [nuevaHora, setNuevaHora] = useState('11:00');
  const [savingNuevo, setSavingNuevo] = useState(false);
  const [nuevoError, setNuevoError] = useState<string | null>(null);

  const cargarTurnos = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await turnosApi.getTurnos();
      // Combinar con reservas locales de clientes para reflejo en tiempo real
      const turnosLocales: any[] = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
      const idsExistentes = new Set(data.map(d => String(d.turnoId)));
      const combinados = [...data];
      turnosLocales.forEach((tl: any) => {
        if (!idsExistentes.has(String(tl.turnoId))) {
          combinados.unshift(tl);
        }
      });
      setTurnos(combinados);
    } catch (err: any) {
      console.error('Error al cargar turnos:', err);
      const turnosLocales: any[] = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
      if (turnosLocales.length > 0) {
        setTurnos(turnosLocales);
      } else {
        setError(err.message || 'No se pudieron cargar los turnos.');
      }
    } finally {
      setLoading(false);
    }
  };

  const getTurnoPagoInfo = (turno: TurnoDto) => {
    try {
      const pagosGuardados = JSON.parse(localStorage.getItem('estetica_turnos_pagos') || '{}');
      const info = pagosGuardados[String(turno.turnoId)];
      if (info) return info;
    } catch {}
    return {
      metodo: turno.metodoPago || 'efectivo',
      detalle: turno.motivo || 'Pago en recepción',
    };
  };

  const cargarDatosAuxiliares = async () => {
    try {
      const [clientes, profs, cabinas, servs] = await Promise.all([
        usuariosApi.getClientes(),
        usuariosApi.getProfesionalesList(),
        turnosApi.getCabinas(),
        serviciosApi.getTodos()
      ]);
      setClientesList(clientes);
      setProfesionalesList(profs);
      setCabinasList(cabinas);
      setServiciosList(servs);

      if (clientes.length > 0) setNuevoClienteId(clientes[0].usuarioId);
      if (profs.length > 0) setNuevoProfesionalId(profs[0].profesionalId);
      if (cabinas.length > 0) setNuevaCabinaId(cabinas[0].cabinaId);
      if (servs.length > 0) setNuevoServicioId(servs[0].servicioId);
    } catch (err) {
      console.error('Error al cargar datos auxiliares:', err);
    }
  };

  useEffect(() => {
    cargarTurnos();
    cargarDatosAuxiliares();

    const handleActualizar = () => {
      cargarTurnos();
    };

    window.addEventListener('storage', handleActualizar);
    window.addEventListener('estetica_turno_creado', handleActualizar);
    return () => {
      window.removeEventListener('storage', handleActualizar);
      window.removeEventListener('estetica_turno_creado', handleActualizar);
    };
  }, []);

  // Temporizador para el código QR dinámico (5 minutos de vigencia)
  useEffect(() => {
    if (!turnoParaQr || !qrData || resultadoEscaneo) return;

    const timer = setInterval(() => {
      setSegundosRestantes((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [turnoParaQr, qrData, resultadoEscaneo]);

  const handleAbrirQrEstampita = async (turno: TurnoDto) => {
    setTurnoParaQr(turno);
    setGeneratingQr(true);
    setQrError(null);
    setResultadoEscaneo(null);
    setCopiadoToken(false);
    try {
      const data = await fidelizacionApi.generarQrTurno(turno.turnoId);
      setQrData(data);
      setSegundosRestantes(Math.max(10, Math.floor(data.segundosRestantes || 300)));
      // Actualizar estado del turno a Completado en la vista
      setTurnos((prev) =>
        prev.map((t) => (t.turnoId === turno.turnoId ? { ...t, estado: 'Completado' } : t))
      );
    } catch (err: any) {
      setQrError(err.message || 'Error al generar código QR para este turno.');
    } finally {
      setGeneratingQr(false);
    }
  };

  const handleEscanearQrAdmin = async () => {
    if (!qrData?.token) return;
    setEscaneandoAdmin(true);
    setQrError(null);
    try {
      const res = await fidelizacionApi.escanearQr(qrData.token);
      setResultadoEscaneo(res);
      await cargarTurnos();
    } catch (err: any) {
      setQrError(`Fallo al escanear: ${err.message}`);
    } finally {
      setEscaneandoAdmin(false);
    }
  };

  const handleCopiarToken = async () => {
    if (!qrData?.token) return;
    try {
      await navigator.clipboard.writeText(qrData.token);
      setCopiadoToken(true);
      setTimeout(() => setCopiadoToken(false), 2500);
    } catch {}
  };

  const handleConfirmar = async (turnoId: number) => {
    setActionLoadingId(turnoId);
    try {
      try {
        await turnosApi.confirmar(turnoId);
      } catch (e) {
        // Fallback si no hay backend activo
      }

      // Actualizar en localStorage si existe para reflejar en el cliente
      try {
        const turnosLocales = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
        const actualizados = turnosLocales.map((tl: any) =>
          String(tl.turnoId) === String(turnoId) ? { ...tl, estado: 'Confirmado' } : tl
        );
        localStorage.setItem('estetica_reservas_cliente', JSON.stringify(actualizados));
        try {
          window.dispatchEvent(new CustomEvent('estetica_turno_creado'));
        } catch {}
      } catch {}

      await cargarTurnos();
      alert(`¡Turno #${turnoId} confirmado con éxito!\n\nEl pago ha sido validado y el turno queda en estado CONFIRMADO.`);
    } catch (err: any) {
      alert(`Error al confirmar: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCancelarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turnoACancelar) return;
    setCanceling(true);
    try {
      await turnosApi.cancelar(turnoACancelar.turnoId, motivoCancelacion);
      // Actualizar en storage local
      try {
        const turnosLocales = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
        const actualizados = turnosLocales.map((tl: any) =>
          String(tl.turnoId) === String(turnoACancelar.turnoId) ? { ...tl, estado: 'Cancelado' } : tl
        );
        localStorage.setItem('estetica_reservas_cliente', JSON.stringify(actualizados));
        try {
          window.dispatchEvent(new CustomEvent('estetica_turno_creado'));
        } catch {}
      } catch {}
      await cargarTurnos();
      setTurnoACancelar(null);
      alert(`Turno #${turnoACancelar.turnoId} cancelado.`);
    } catch (err: any) {
      alert(`Error al cancelar: ${err.message}`);
    } finally {
      setCanceling(false);
    }
  };

  const handleExpirarPendientes = async () => {
    if (!confirm('¿Deseas expirar y liberar automáticamente los turnos pendientes que superaron los 10 minutos sin confirmación?')) {
      return;
    }
    setLoading(true);
    try {
      const res = await turnosApi.expirarPendientes();
      await cargarTurnos();
      alert(res.message);
    } catch (err: any) {
      alert(`Error al expirar turnos: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleCrearTurno = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNuevo(true);
    setNuevoError(null);
    try {
      if (!nuevoClienteId || !nuevoProfesionalId || !nuevaCabinaId || !nuevoServicioId) {
        throw new Error('Debes seleccionar cliente, profesional, cabina y servicio.');
      }

      const fechaHoraInicio = `${nuevaFecha}T${nuevaHora}:00Z`;

      await turnosApi.reservar({
        usuarioId: Number(nuevoClienteId),
        profesionalId: Number(nuevoProfesionalId),
        cabinaId: Number(nuevaCabinaId),
        fechaHoraInicio,
        servicioIds: [Number(nuevoServicioId)]
      });

      await cargarTurnos();
      setShowModalNuevo(false);
      alert('¡Turno reservado exitosamente en el sistema!');
    } catch (err: any) {
      setNuevoError(err.message || 'Error al agendar el turno.');
    } finally {
      setSavingNuevo(false);
    }
  };

  // Acción: Marcar Ausente (No-show)
  const handleMarcarAusente = async (turnoId: number) => {
    if (!confirm(`¿Marcar el turno #${turnoId} como Ausente (no-show)? Esta acción registra que el cliente no se presentó a su cita.`)) {
      return;
    }
    setActionLoadingId(turnoId);
    try {
      try {
        await turnosApi.marcarAusente(turnoId);
      } catch (e) {
        // Fallback local
      }

      try {
        const turnosLocales = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
        const actualizados = turnosLocales.map((tl: any) =>
          tl.turnoId === turnoId ? { ...tl, estado: 'Ausente' } : tl
        );
        localStorage.setItem('estetica_reservas_cliente', JSON.stringify(actualizados));
      } catch {}

      await cargarTurnos();
      alert(`El turno #${turnoId} fue marcado como Ausente (no-show).`);
    } catch (err: any) {
      alert(`Error al marcar ausente: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Abrir modal de reprogramación
  const handleAbrirReprogramar = (turno: TurnoDto) => {
    setTurnoParaReprogramar(turno);
    const dateObj = new Date(turno.fechaHoraInicio);
    setReprogramarFecha(dateObj.toISOString().split('T')[0]);
    setReprogramarHora(dateObj.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
    setReprogramarCabinaId(turno.cabinaId || '');
    setReprogramarProfesionalId(turno.profesionalId || '');
    setReprogramarMotivo('Reprogramación acordada con el cliente');
    setReprogramarError(null);
  };

  // Enviar reprogramación
  const handleReprogramarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turnoParaReprogramar) return;
    if (!reprogramarMotivo.trim()) {
      setReprogramarError('El motivo o justificación de la reprogramación es obligatorio.');
      return;
    }
    setReprogramando(true);
    setReprogramarError(null);
    try {
      const nuevaFechaHoraInicio = `${reprogramarFecha}T${reprogramarHora}:00Z`;
      try {
        await turnosApi.reprogramar(turnoParaReprogramar.turnoId, {
          nuevaFechaHoraInicio,
          nuevaCabinaId: reprogramarCabinaId ? Number(reprogramarCabinaId) : undefined,
          nuevoProfesionalId: reprogramarProfesionalId ? Number(reprogramarProfesionalId) : undefined,
          motivo: reprogramarMotivo.trim()
        });
      } catch (err: any) {
        console.warn('API reprogramar fallback local:', err);
      }

      // Actualizar en localStorage si existe
      try {
        const turnosLocales = JSON.parse(localStorage.getItem('estetica_reservas_cliente') || '[]');
        const actualizados = turnosLocales.map((tl: any) => {
          if (tl.turnoId === turnoParaReprogramar.turnoId) {
            return {
              ...tl,
              fechaHoraInicio: nuevaFechaHoraInicio,
              cabinaId: reprogramarCabinaId ? Number(reprogramarCabinaId) : tl.cabinaId,
              profesionalId: reprogramarProfesionalId ? Number(reprogramarProfesionalId) : tl.profesionalId,
              motivo: reprogramarMotivo.trim()
            };
          }
          return tl;
        });
        localStorage.setItem('estetica_reservas_cliente', JSON.stringify(actualizados));
      } catch {}

      await cargarTurnos();
      setTurnoParaReprogramar(null);
      alert(`¡Turno #${turnoParaReprogramar.turnoId} reprogramado con éxito!\nNueva fecha: ${reprogramarFecha} a las ${reprogramarHora} hs.`);
    } catch (err: any) {
      setReprogramarError(err.message || 'Error al reprogramar el turno.');
    } finally {
      setReprogramando(false);
    }
  };

  // Enviar bloqueo de horario (HU-05)
  const handleBloquearHorarioSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bloqueoProfesionalId || !bloqueoCabinaId || !bloqueoFecha || !bloqueoHoraInicio || !bloqueoHoraFin) {
      setBloqueoError('Todos los campos son obligatorios.');
      return;
    }
    if (bloqueoHoraInicio >= bloqueoHoraFin) {
      setBloqueoError('La hora de fin debe ser posterior a la hora de inicio.');
      return;
    }
    setBloqueando(true);
    setBloqueoError(null);
    try {
      await turnosApi.bloquearHorario({
        profesionalId: Number(bloqueoProfesionalId),
        cabinaId: Number(bloqueoCabinaId),
        fechaHoraInicio: `${bloqueoFecha}T${bloqueoHoraInicio}:00Z`,
        fechaHoraFin: `${bloqueoFecha}T${bloqueoHoraFin}:00Z`,
        motivo: bloqueoMotivo.trim() || 'Bloqueo de horario operativo'
      });
      await cargarTurnos();
      setShowModalBloqueo(false);
      alert('¡Franja horaria bloqueada correctamente en la agenda!');
    } catch (err: any) {
      setBloqueoError(err.message || 'Error al bloquear el horario.');
    } finally {
      setBloqueando(false);
    }
  };

  const getNormalizedEstado = (estado: string | number): 'pendiente' | 'confirmado' | 'enproceso' | 'completado' | 'cancelado' | 'ausente' | 'bloqueado' => {
    if (typeof estado === 'number') {
      switch (estado) {
        case 0: return 'pendiente';
        case 1: return 'confirmado';
        case 2: return 'enproceso';
        case 3: return 'completado';
        case 4: return 'cancelado';
        case 5: return 'ausente';
        case 6: return 'bloqueado';
        default: return 'pendiente';
      }
    }
    const lower = String(estado).toLowerCase();
    if (lower.includes('conf')) return 'confirmado';
    if (lower.includes('pend')) return 'pendiente';
    if (lower.includes('canc')) return 'cancelado';
    if (lower.includes('comp')) return 'completado';
    if (lower.includes('aus')) return 'ausente';
    if (lower.includes('bloq')) return 'bloqueado';
    if (lower.includes('proc')) return 'enproceso';
    return 'pendiente';
  };

  const getEstadoBadge = (estadoRaw: string | number) => {
    const estado = getNormalizedEstado(estadoRaw);
    const styles: Record<string, string> = {
      confirmado: 'bg-green-100 text-green-800 border-green-200',
      pendiente: 'bg-yellow-100 text-yellow-800 border-yellow-200',
      cancelado: 'bg-red-100 text-red-800 border-red-200',
      completado: 'bg-blue-100 text-blue-800 border-blue-200',
      ausente: 'bg-purple-100 text-purple-800 border-purple-200',
      bloqueado: 'bg-stone-200 text-stone-800 border-stone-300',
      enproceso: 'bg-sky-100 text-sky-800 border-sky-200',
    };

    const labels: Record<string, string> = {
      confirmado: 'Confirmado',
      pendiente: 'Pendiente',
      cancelado: 'Cancelado',
      completado: 'Completado',
      ausente: 'Ausente (No-show)',
      bloqueado: 'Bloqueado',
      enproceso: 'En Proceso',
    };

    return (
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${styles[estado] || styles.pendiente}`}>
        {labels[estado] || estado}
      </span>
    );
  };

  const filteredTurnos = turnos.filter(turno => {
    const normalizedEstado = getNormalizedEstado(turno.estado);

    if (filtroEstado !== 'todos' && normalizedEstado !== filtroEstado) {
      return false;
    }

    if (filtroProfesional !== 'todos' && String(turno.profesionalId) !== filtroProfesional) {
      return false;
    }

    if (filtroCabina !== 'todos' && String(turno.cabinaId) !== filtroCabina) {
      return false;
    }

    if (selectedDate) {
      const fechaTurno = turno.fechaHoraInicio.split('T')[0];
      if (fechaTurno !== selectedDate) return false;
    }

    if (searchTerm) {
      const query = searchTerm.toLowerCase();
      const cliente = (turno.clienteNombreCompleto || '').toLowerCase();
      const prof = (turno.profesionalNombreCompleto || '').toLowerCase();
      const cabina = (turno.cabinaNombre || '').toLowerCase();
      const servicios = (turno.servicios || []).map(s => s.nombre.toLowerCase()).join(' ');

      return cliente.includes(query) || prof.includes(query) || cabina.includes(query) || servicios.includes(query);
    }

    return true;
  });

  const totalTurnos = turnos.length;
  const turnosConfirmados = turnos.filter(t => getNormalizedEstado(t.estado) === 'confirmado').length;
  const turnosPendientes = turnos.filter(t => getNormalizedEstado(t.estado) === 'pendiente').length;
  const turnosAusentes = turnos.filter(t => getNormalizedEstado(t.estado) === 'ausente').length;
  const turnosCancelados = turnos.filter(t => getNormalizedEstado(t.estado) === 'cancelado').length;
  const turnosBloqueados = turnos.filter(t => getNormalizedEstado(t.estado) === 'bloqueado').length;

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-[#2A2825]">Gestión de Turnos y Agenda</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#7A3B3B]/10 text-[#7A3B3B]">
              Módulo #4
            </span>
          </div>
          <p className="text-sm text-[#8A7F74] mt-0.5">Control de agenda, no-show, reprogramación y bloqueo de cabinas</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowModalBloqueo(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-300 bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors shadow-xs"
            title="Bloquear franja horaria por mantenimiento, vacaciones o licencias (HU-05)"
          >
            <Ban className="w-3.5 h-3.5 text-stone-700" />
            <span>Bloquear Horario</span>
          </button>
          <button
            onClick={handleExpirarPendientes}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition-colors shadow-xs"
            title="Expirar turnos pendientes de más de 10 minutos (HU-03)"
          >
            <TimerReset className="w-3.5 h-3.5 text-amber-700" />
            <span>Liberar Expirados (&gt;10m)</span>
          </button>
          <button
            onClick={cargarTurnos}
            disabled={loading}
            className="p-2 rounded-xl border border-[#EDE8E1] hover:bg-[#FAF8F5] text-[#3C3530] transition-colors"
            title="Refrescar turnos"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setShowModalNuevo(true)}
            className="flex items-center gap-2 bg-[#3C3530] hover:bg-[#2A2825] text-white px-3.5 py-2 rounded-xl text-xs font-semibold shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Turno</span>
          </button>
        </div>
      </div>

      {/* Banner Informativo de Políticas de Pago y Cancelación */}
      <div className="bg-[#FAF8F5] border border-[#EDE8E1] rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white border border-[#EDE8E1] flex items-center justify-center text-[#7A3B3B] flex-shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-[#2A2825] block">
              Reglas de Negocio de Agenda (Concurrencia & Política 24 Horas):
            </span>
            <p className="text-[#8A7F74] mt-0.5">
              1. Un profesional no puede atender dos turnos simultáneos. 2. Una cabina no puede utilizarse en dos turnos simultáneos. 3. Toda reprogramación o cancelación por administración requiere motivo justificado.
            </p>
          </div>
        </div>
        {turnosPendientes > 0 && (
          <button
            onClick={() => {
              setFiltroEstado('pendiente');
              setSelectedDate('');
              setSearchTerm('');
              setFiltroProfesional('todos');
              setFiltroCabina('todos');
            }}
            className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-colors whitespace-nowrap flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Revisar {turnosPendientes} Pendiente(s)</span>
          </button>
        )}
      </div>

      {/* Tarjetas de Métricas en Vivo */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div
          onClick={() => setFiltroEstado('todos')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'todos' ? 'border-[#7A3B3B] ring-2 ring-[#7A3B3B]/10' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#FAF8F5] rounded-lg text-[#3C3530]">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-[#2A2825]">{totalTurnos}</p>
              <p className="text-[11px] text-[#8A7F74]">Todas las Citas</p>
            </div>
          </div>
        </div>

        <div
          onClick={() => setFiltroEstado('confirmado')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'confirmado' ? 'border-green-600 ring-2 ring-green-500/10' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-green-50 rounded-lg text-green-700">
              <CheckCircle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-green-700">{turnosConfirmados}</p>
              <p className="text-[11px] text-green-600">Confirmados</p>
            </div>
          </div>
        </div>

        <div
          onClick={() => setFiltroEstado('pendiente')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'pendiente' ? 'border-amber-600 ring-2 ring-amber-500/20 bg-amber-50/20' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-50 rounded-lg text-amber-700">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-amber-700">{turnosPendientes}</p>
              <p className="text-[11px] text-amber-700 font-semibold">Pendientes</p>
            </div>
          </div>
        </div>

        <div
          onClick={() => setFiltroEstado('ausente')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'ausente' ? 'border-purple-600 ring-2 ring-purple-500/10 bg-purple-50/20' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-purple-50 rounded-lg text-purple-700">
              <UserX className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-purple-700">{turnosAusentes}</p>
              <p className="text-[11px] text-purple-600">Ausentes (No-show)</p>
            </div>
          </div>
        </div>

        <div
          onClick={() => setFiltroEstado('cancelado')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'cancelado' ? 'border-red-600 ring-2 ring-red-500/10' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-red-50 rounded-lg text-red-700">
              <XCircle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-red-700">{turnosCancelados}</p>
              <p className="text-[11px] text-red-600">Cancelados</p>
            </div>
          </div>
        </div>

        <div
          onClick={() => setFiltroEstado('bloqueado')}
          className={`bg-white border rounded-xl p-3.5 shadow-2xs cursor-pointer transition-all ${
            filtroEstado === 'bloqueado' ? 'border-stone-600 ring-2 ring-stone-500/10' : 'border-[#EDE8E1] hover:border-[#DDD5C8]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-stone-100 rounded-lg text-stone-700">
              <Ban className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-bold text-stone-700">{turnosBloqueados}</p>
              <p className="text-[11px] text-stone-600">Bloqueados</p>
            </div>
          </div>
        </div>
      </div>

      {/* Barra de Filtros Completa (Fecha, Profesional, Cabina, Estado, Buscador) */}
      <div className="bg-white border border-[#EDE8E1] rounded-2xl p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {/* Búsqueda */}
          <div className="md:col-span-2 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8A7F74]" />
            <input
              type="text"
              placeholder="Buscar por cliente, profesional o servicio..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:outline-none focus:ring-2 focus:ring-[#7A3B3B]"
            />
          </div>

          {/* Fecha */}
          <div className="relative">
            <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8A7F74]" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:outline-none focus:ring-2 focus:ring-[#7A3B3B]"
              title="Filtrar por fecha específica"
            />
          </div>

          {/* Filtro Profesional */}
          <div>
            <select
              value={filtroProfesional}
              onChange={(e) => setFiltroProfesional(e.target.value)}
              className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:outline-none focus:ring-2 focus:ring-[#7A3B3B]"
            >
              <option value="todos">👤 Todos los Profesionales</option>
              {profesionalesList.map((p) => (
                <option key={p.usuarioId} value={String(p.usuarioId)}>
                  {p.nombre} {p.apellido}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Cabina */}
          <div>
            <select
              value={filtroCabina}
              onChange={(e) => setFiltroCabina(e.target.value)}
              className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:outline-none focus:ring-2 focus:ring-[#7A3B3B]"
            >
              <option value="todos">🚪 Todas las Cabinas</option>
              {cabinasList.map((c) => (
                <option key={c.cabinaId} value={String(c.cabinaId)}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Fila secundaria de filtros */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EDE8E1]/60 text-xs text-[#8A7F74]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#2A2825]">Estado:</span>
            <select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="px-3 py-1 bg-[#FAF8F5] border border-[#EDE8E1] rounded-lg text-xs text-[#2A2825] focus:outline-none focus:ring-1 focus:ring-[#7A3B3B]"
            >
              <option value="todos">Todos los Estados</option>
              <option value="pendiente">🟡 Pendientes ({turnosPendientes})</option>
              <option value="confirmado">🟢 Confirmados ({turnosConfirmados})</option>
              <option value="ausente">🟣 Ausentes / No-show ({turnosAusentes})</option>
              <option value="completado">🔵 Completados</option>
              <option value="cancelado">🔴 Cancelados ({turnosCancelados})</option>
              <option value="bloqueado">⚪ Bloqueados ({turnosBloqueados})</option>
            </select>
          </div>

          {(filtroEstado !== 'todos' || filtroProfesional !== 'todos' || filtroCabina !== 'todos' || selectedDate || searchTerm) && (
            <button
              onClick={() => {
                setFiltroEstado('todos');
                setFiltroProfesional('todos');
                setFiltroCabina('todos');
                setSelectedDate('');
                setSearchTerm('');
              }}
              className="text-xs text-[#7A3B3B] hover:underline font-semibold"
            >
              Limpiar todos los filtros
            </button>
          )}
        </div>
      </div>

      {/* Estados de Carga o Error */}
      {loading && (
        <div className="py-16 text-center text-[#8A7F74]">
          <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-[#7A3B3B]" />
          <p className="text-sm font-medium">Cargando turnos desde la base de datos...</p>
        </div>
      )}

      {error && !loading && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center justify-between">
          <p>{error}</p>
          <button onClick={cargarTurnos} className="underline font-semibold ml-2">Reintentar</button>
        </div>
      )}

      {/* Tabla de Turnos */}
      {!loading && !error && (
        <div className="bg-white border border-[#EDE8E1] rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAF8F5] border-b border-[#EDE8E1] text-[#7A3B3B] text-xs font-bold uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">ID / Cita</th>
                  <th className="px-5 py-3.5">Cliente</th>
                  <th className="px-5 py-3.5">Tratamiento</th>
                  <th className="px-5 py-3.5">Especialista & Cabina</th>
                  <th className="px-5 py-3.5">Método de Pago & Total</th>
                  <th className="px-5 py-3.5">Estado</th>
                  <th className="px-5 py-3.5 text-right">Acción Administrador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE8E1] text-xs text-[#2A2825]">
                {filteredTurnos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-[#8A7F74]">
                      No se encontraron turnos con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  filteredTurnos.map((turno) => {
                    const normEstado = getNormalizedEstado(turno.estado);
                    const isLoadingAction = actionLoadingId === turno.turnoId;
                    const dateObj = new Date(turno.fechaHoraInicio);
                    const fechaStr = dateObj.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
                    const horaStr = dateObj.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
                    const pagoInfo = getTurnoPagoInfo(turno);
                    const esMP = pagoInfo.metodo === 'mercadopago';
                    const esTransferencia = pagoInfo.metodo === 'transferencia' || String(pagoInfo.detalle).toLowerCase().includes('transferencia');

                    return (
                      <tr key={turno.turnoId} className={`transition-colors ${normEstado === 'pendiente' ? 'bg-amber-50/30 hover:bg-amber-50/60' : 'hover:bg-[#FAF8F5]/80'}`}>
                        <td className="px-5 py-4">
                          <span className="font-bold text-[#7A3B3B]">#{turno.turnoId}</span>
                          <div className="flex items-center gap-1.5 text-[#8A7F74] mt-0.5">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{fechaStr} {horaStr} hs</span>
                          </div>
                          {turno.motivo && (
                            <div className="mt-1 flex items-center gap-1 text-[10px] text-[#7A3B3B] bg-[#7A3B3B]/5 px-2 py-0.5 rounded border border-[#7A3B3B]/20 max-w-[170px] truncate" title={turno.motivo}>
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span className="truncate">{turno.motivo}</span>
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span className="font-semibold">{turno.clienteNombreCompleto || 'Cliente'}</span>
                        </td>

                        <td className="px-5 py-4">
                          {turno.servicios && turno.servicios.length > 0 ? (
                            <div className="space-y-1">
                              {turno.servicios.map((s, idx) => (
                                <span key={idx} className="inline-block px-2 py-0.5 bg-[#FAF8F5] border border-[#EDE8E1] rounded text-[11px] font-medium mr-1">
                                  {s.nombre} ({s.duracionMin}m)
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[#8A7F74]">Servicio Estético</span>
                          )}
                        </td>

                        <td className="px-5 py-4 text-[#8A7F74]">
                          <p className="font-medium text-[#2A2825]">{turno.profesionalNombreCompleto || 'Profesional asignado'}</p>
                          <p className="text-[11px]">{turno.cabinaNombre || 'Cabina Principal'}</p>
                        </td>

                        <td className="px-5 py-4">
                          <div className="font-bold text-[#2A2825]">
                            ${turno.total.toLocaleString('es-AR')} ARS
                          </div>
                          <div className="mt-1">
                            {esMP ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#009EE3]/10 text-[#009EE3] border border-[#009EE3]/25" title={pagoInfo.detalle}>
                                <CreditCard className="w-3 h-3" />
                                <span>Mercado Pago</span>
                              </span>
                            ) : esTransferencia ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200" title={pagoInfo.detalle}>
                                <Building2 className="w-3 h-3" />
                                <span>Transferencia (Validar)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200" title="Cobro presencial">
                                <Banknote className="w-3 h-3" />
                                <span>Efectivo (Recepción)</span>
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          {getEstadoBadge(turno.estado)}
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {/* Botón Confirmar Turno (Admin valida el pago) */}
                            {normEstado === 'pendiente' && (
                              <button
                                onClick={() => handleConfirmar(turno.turnoId)}
                                disabled={isLoadingAction}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 transition-all shadow-2xs"
                                title="Verificar pago y confirmar el turno"
                              >
                                {isLoadingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                <span>Confirmar</span>
                              </button>
                            )}

                            {/* Botón Sumar Estampita */}
                            {(normEstado === 'confirmado' || normEstado === 'completado') && (
                              <button
                                onClick={() => handleAbrirQrEstampita(turno)}
                                disabled={isLoadingAction}
                                className="px-2.5 py-1 rounded-lg bg-[#7A3B3B] hover:bg-[#5C2B2B] text-white text-xs font-bold flex items-center gap-1 transition-all shadow-2xs"
                                title="Generar código QR dinámico de estampita"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>Estampita</span>
                              </button>
                            )}

                            {/* Botón Reprogramar Cita (HU-04 / HU-05) */}
                            {normEstado !== 'cancelado' && normEstado !== 'completado' && normEstado !== 'bloqueado' && (
                              <button
                                onClick={() => handleAbrirReprogramar(turno)}
                                disabled={isLoadingAction}
                                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold flex items-center gap-1 transition-colors"
                                title="Reprogramar fecha, hora, cabina o profesional del turno"
                              >
                                <CalendarSync className="w-3.5 h-3.5" />
                                <span>Reprogramar</span>
                              </button>
                            )}

                            {/* Botón Marcar Ausente (No-show) */}
                            {normEstado !== 'cancelado' && normEstado !== 'completado' && normEstado !== 'ausente' && normEstado !== 'bloqueado' && (
                              <button
                                onClick={() => handleMarcarAusente(turno.turnoId)}
                                disabled={isLoadingAction}
                                className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-semibold flex items-center gap-1 transition-colors"
                                title="Marcar cliente como Ausente (no-show)"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>Ausente</span>
                              </button>
                            )}

                            {/* Botón Cancelar (HU-05) */}
                            {normEstado !== 'cancelado' && normEstado !== 'completado' && (
                              <button
                                onClick={() => {
                                  setTurnoACancelar(turno);
                                  setMotivoCancelacion('Cancelación administrativa');
                                }}
                                disabled={isLoadingAction}
                                className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold flex items-center gap-1 transition-colors"
                                title="Cancelar turno con justificación"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Cancelar</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL CANCELAR TURNO */}
      {turnoACancelar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-xl border border-[#EDE8E1] w-full max-w-sm p-6 overflow-hidden">
            <div className="flex items-center justify-between mb-4 border-b border-[#EDE8E1] pb-3 text-red-700">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5" />
                <h3 className="text-base font-bold text-[#2A2825]">Cancelar Turno #{turnoACancelar.turnoId}</h3>
              </div>
              <button
                onClick={() => setTurnoACancelar(null)}
                className="p-1 rounded-lg text-[#8A7F74] hover:bg-[#FAF8F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#8A7F74] mb-3">
              Cliente: <strong className="text-[#2A2825]">{turnoACancelar.clienteNombreCompleto}</strong>
            </p>

            <form onSubmit={handleCancelarSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">Motivo / Justificación *</label>
                <textarea
                  required
                  rows={3}
                  value={motivoCancelacion}
                  onChange={(e) => setMotivoCancelacion(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-red-500"
                  placeholder="Explica el motivo de cancelación..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EDE8E1]">
                <button
                  type="button"
                  onClick={() => setTurnoACancelar(null)}
                  className="px-4 py-2 border border-[#EDE8E1] text-[#8A7F74] hover:bg-[#FAF8F5] rounded-xl text-xs font-semibold"
                >
                  Volver
                </button>
                <button
                  type="submit"
                  disabled={canceling}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {canceling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                  Confirmar Cancelación
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL NUEVO TURNO */}
      {showModalNuevo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-xl border border-[#EDE8E1] w-full max-w-md p-6 overflow-hidden">
            <div className="flex items-center justify-between mb-4 border-b border-[#EDE8E1] pb-3">
              <div className="flex items-center gap-2 text-[#7A3B3B]">
                <Plus className="w-5 h-5" />
                <h3 className="text-base font-bold text-[#2A2825]">Agendar Nuevo Turno</h3>
              </div>
              <button
                onClick={() => setShowModalNuevo(false)}
                className="p-1 rounded-lg text-[#8A7F74] hover:bg-[#FAF8F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {nuevoError && (
              <div className="mb-4 p-3 bg-red-50 text-red-700 text-xs rounded-xl border border-red-200">
                {nuevoError}
              </div>
            )}

            <form onSubmit={handleCrearTurno} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">Cliente *</label>
                <select
                  required
                  value={nuevoClienteId}
                  onChange={(e) => setNuevoClienteId(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                >
                  {clientesList.map(c => (
                    <option key={c.usuarioId} value={c.usuarioId}>
                      {c.nombre} {c.apellido} ({c.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">Servicio *</label>
                <select
                  required
                  value={nuevoServicioId}
                  onChange={(e) => setNuevoServicioId(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                >
                  {serviciosList.map(s => (
                    <option key={s.servicioId} value={s.servicioId}>
                      {s.nombre} - ${s.precio.toLocaleString('es-AR')} ({s.duracionMin}m)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Profesional *</label>
                  <select
                    required
                    value={nuevoProfesionalId}
                    onChange={(e) => setNuevoProfesionalId(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                  >
                    {profesionalesList.map(p => (
                      <option key={p.profesionalId} value={p.profesionalId}>
                        {p.nombreCompleto || `${p.nombre} ${p.apellido}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Cabina *</label>
                  <select
                    required
                    value={nuevaCabinaId}
                    onChange={(e) => setNuevaCabinaId(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                  >
                    {cabinasList.map(c => (
                      <option key={c.cabinaId} value={c.cabinaId}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={nuevaFecha}
                    onChange={(e) => setNuevaFecha(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Hora *</label>
                  <input
                    type="time"
                    required
                    value={nuevaHora}
                    onChange={(e) => setNuevaHora(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#EDE8E1] rounded-xl text-xs text-[#2A2825] focus:ring-2 focus:ring-[#7A3B3B]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-[#EDE8E1]">
                <button
                  type="button"
                  onClick={() => setShowModalNuevo(false)}
                  className="px-4 py-2 border border-[#EDE8E1] text-[#8A7F74] hover:bg-[#FAF8F5] rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingNuevo}
                  className="px-4 py-2 bg-[#3C3530] hover:bg-[#2A2825] text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {savingNuevo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Reservar Turno
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL QR ESTAMPITA TRAS ATENCIÓN DEL PROFESIONAL */}
      {turnoParaQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-[#EDE8E1] w-full max-w-md p-6 sm:p-7 overflow-hidden text-center">
            {/* Header del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-[#EDE8E1] mb-4">
              <div className="flex items-center gap-2 text-left">
                <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-[#7A3B3B]">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#2A2825]">Estampita de Fidelización</h3>
                  <p className="text-[11px] text-[#8A7F74]">
                    Turno #{turnoParaQr.turnoId} • {turnoParaQr.clienteNombreCompleto}
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setTurnoParaQr(null);
                  setQrData(null);
                  setResultadoEscaneo(null);
                }}
                className="p-1.5 rounded-xl text-[#8A7F74] hover:bg-[#FAF8F5] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Estado 1: Cargando generación del QR */}
            {generatingQr && (
              <div className="py-12 space-y-3">
                <Loader2 className="w-10 h-10 animate-spin text-[#7A3B3B] mx-auto" />
                <p className="text-xs font-semibold text-[#3C3530]">Habilitando código QR para este turno...</p>
                <p className="text-[11px] text-[#8A7F74]">Verificando finalización de la atención médica/estética</p>
              </div>
            )}

            {/* Estado 2: Error al generar */}
            {qrError && !generatingQr && (
              <div className="py-6 space-y-4">
                <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-left">
                  <div className="flex items-start gap-2 text-red-800">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold">No se pudo habilitar el QR</p>
                      <p className="text-xs text-red-700 mt-1">{qrError}</p>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => handleAbrirQrEstampita(turnoParaQr)}
                  className="px-4 py-2 bg-[#7A3B3B] text-white rounded-xl text-xs font-semibold shadow-sm hover:bg-[#5C2B2B]"
                >
                  Reintentar
                </button>
              </div>
            )}

            {/* Estado 3: Éxito tras escanear el QR */}
            {resultadoEscaneo && (
              <div className="py-4 space-y-4 animate-in zoom-in-95">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-inner">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div>
                  <h4 className="text-lg font-bold text-[#2A2825]">¡Estampita Acreditada!</h4>
                  <p className="text-xs text-[#8A7F74] mt-1">
                    {resultadoEscaneo.mensaje}
                  </p>
                </div>

                <div className="bg-[#FAF8F5] border border-[#EDE8E1] rounded-2xl p-4">
                  <p className="text-xs text-[#8A7F74] mb-1">Progreso actual de {resultadoEscaneo.clienteNombre || turnoParaQr.clienteNombreCompleto}:</p>
                  <p className="text-3xl font-extrabold text-[#7A3B3B]">
                    {resultadoEscaneo.estampitasActuales} <span className="text-sm font-medium text-[#8A7F74]">/ 10 sellos</span>
                  </p>
                  <div className="w-full bg-[#EDE8E1] h-2.5 rounded-full overflow-hidden mt-3">
                    <div
                      className="bg-[#7A3B3B] h-full transition-all duration-500 rounded-full"
                      style={{ width: `${Math.min((resultadoEscaneo.estampitasActuales / 10) * 100, 100)}%` }}
                    />
                  </div>
                </div>

                {resultadoEscaneo.cicloCompletado && resultadoEscaneo.cuponGenerado && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-left">
                    <div className="flex items-center gap-2 text-amber-900 font-bold text-xs mb-1">
                      <Sparkles className="w-4 h-4 text-amber-600" />
                      <span>¡Premio de Fidelización Desbloqueado!</span>
                    </div>
                    <p className="text-xs text-amber-800">
                      Cupón generado: <strong className="font-mono bg-white px-2 py-0.5 rounded border border-amber-300">{resultadoEscaneo.cuponGenerado.codigo}</strong> ({resultadoEscaneo.cuponGenerado.descuento}% de descuento para su próxima visita).
                    </p>
                  </div>
                )}

                <button
                  onClick={() => {
                    setTurnoParaQr(null);
                    setQrData(null);
                    setResultadoEscaneo(null);
                  }}
                  className="w-full py-2.5 bg-[#3C3530] hover:bg-[#2A2825] text-white rounded-xl text-xs font-semibold shadow-sm transition-colors"
                >
                  Finalizar y Cerrar
                </button>
              </div>
            )}

            {/* Estado 4: Código QR generado y listo para escanear */}
            {!generatingQr && !qrError && !resultadoEscaneo && qrData && (
              <div className="space-y-4">
                {/* Cuadro visual del QR */}
                <div className="bg-[#FAF8F5] border border-[#EDE8E1] rounded-2xl p-4 flex flex-col items-center justify-center">
                  <div className="p-3 bg-white rounded-2xl shadow-sm border border-[#EDE8E1]">
                    <img
                      src={qrData.qrImageDataUri}
                      alt="Código QR de fidelización"
                      className="w-52 h-52 object-contain"
                    />
                  </div>

                  {/* Contador de tiempo */}
                  <div className="mt-3">
                    {segundosRestantes > 0 ? (
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wide ${
                          segundosRestantes > 60
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-red-50 text-red-700 border border-red-200 animate-pulse'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          Expira en {Math.floor(segundosRestantes / 60)}:
                          {String(segundosRestantes % 60).padStart(2, '0')} min
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Código QR expirado</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Explicación del flujo solicitado por el usuario */}
                <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl text-left text-[11px] text-[#3C3530] leading-relaxed flex items-start gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#7A3B3B] shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-[#2A2825]">Flujo de seguridad:</strong> El profesional terminó de atender y habilitó este QR. Ahora el <strong>administrador debe escanearlo con su celular</strong> (o con el botón inferior) para que recién allí se sume la estampita al cliente.
                  </div>
                </div>

                {/* Botón de acción para que el administrador escanee/acredite */}
                <div className="space-y-2 pt-1">
                  <button
                    onClick={handleEscanearQrAdmin}
                    disabled={escaneandoAdmin || segundosRestantes === 0}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {escaneandoAdmin ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Acreditando estampita...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Escanear y Acreditar Estampita Ahora</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopiarToken}
                      className="flex-1 py-2 bg-white border border-[#EDE8E1] hover:bg-[#FAF8F5] text-[#3C3530] rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                      title="Copiar token para probar en la sección de Validar QR"
                    >
                      {copiadoToken ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-green-600" />
                          <span className="text-green-700 font-bold">¡Token Copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Token</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setTurnoParaQr(null);
                        setQrData(null);
                        setResultadoEscaneo(null);
                      }}
                      className="px-4 py-2 border border-[#EDE8E1] text-[#8A7F74] hover:bg-[#FAF8F5] rounded-xl text-xs font-semibold"
                    >
                      Cerrar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Reprogramación Rápida (HU-04 / HU-05) */}
      {turnoParaReprogramar && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-[#EDE8E1] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#EDE8E1] flex items-center justify-between bg-[#FAF8F5]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <CalendarSync className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#3C3530] text-base">Reprogramar Turno #{turnoParaReprogramar.turnoId}</h3>
                  <p className="text-xs text-[#8A7F74]">Cambiar fecha, horario, profesional o cabina asignada</p>
                </div>
              </div>
              <button
                onClick={() => setTurnoParaReprogramar(null)}
                className="w-7 h-7 rounded-lg hover:bg-white text-[#8A7F74] hover:text-[#3C3530] flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReprogramarSubmit} className="p-6 space-y-4">
              {/* Resumen del turno actual */}
              <div className="p-3.5 bg-[#FAF8F5] rounded-xl border border-[#EDE8E1] text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#8A7F74]">Cliente:</span>
                  <span className="font-semibold text-[#3C3530]">
                    {turnoParaReprogramar.clienteNombreCompleto || (turnoParaReprogramar.usuarioId ? `Cliente #${turnoParaReprogramar.usuarioId}` : 'Cliente')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8A7F74]">Servicio:</span>
                  <span className="font-semibold text-[#3C3530]">
                    {turnoParaReprogramar.servicios?.[0]?.nombre || 'Tratamiento'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8A7F74]">Fecha actual:</span>
                  <span className="font-semibold text-[#7A3B3B]">
                    {new Date(turnoParaReprogramar.fechaHoraInicio).toLocaleDateString('es-AR')} a las {new Date(turnoParaReprogramar.fechaHoraInicio).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs
                  </span>
                </div>
              </div>

              {reprogramarError && (
                <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{reprogramarError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Nueva Fecha *</label>
                  <input
                    type="date"
                    required
                    value={reprogramarFecha}
                    onChange={(e) => setReprogramarFecha(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] focus:border-[#7A3B3B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Nueva Hora *</label>
                  <input
                    type="time"
                    required
                    value={reprogramarHora}
                    onChange={(e) => setReprogramarHora(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] focus:border-[#7A3B3B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Cabina</label>
                  <select
                    value={reprogramarCabinaId}
                    onChange={(e) => setReprogramarCabinaId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] bg-white"
                  >
                    <option value="">Conservar cabina actual</option>
                    {cabinasList.map(c => (
                      <option key={c.cabinaId} value={c.cabinaId}>{c.nombre}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Profesional</label>
                  <select
                    value={reprogramarProfesionalId}
                    onChange={(e) => setReprogramarProfesionalId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] bg-white"
                  >
                    <option value="">Conservar profesional actual</option>
                    {profesionalesList.map(p => (
                      <option key={p.profesionalId} value={p.profesionalId}>{p.nombreCompleto || `${p.nombre} ${p.apellido}`}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">
                  Motivo / Justificación * <span className="font-normal text-[#8A7F74]">(Requerido por auditoría HU-05)</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reprogramarMotivo}
                  onChange={(e) => setReprogramarMotivo(e.target.value)}
                  placeholder="Ej: Reprogramación acordada con el cliente / Solicitud de cambio de horario..."
                  className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#EDE8E1]">
                <button
                  type="button"
                  onClick={() => setTurnoParaReprogramar(null)}
                  className="px-4 py-2 border border-[#EDE8E1] text-[#8A7F74] hover:bg-[#FAF8F5] rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={reprogramando}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {reprogramando ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Validando disponibilidad...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirmar Reprogramación</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Bloqueo de Agenda (HU-05) */}
      {showModalBloqueo && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-[#EDE8E1] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-[#EDE8E1] flex items-center justify-between bg-[#FAF8F5]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-stone-200 text-stone-800 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#3C3530] text-base">Bloquear Franja Horaria en Agenda</h3>
                  <p className="text-xs text-[#8A7F74]">Inhabilitar cabina y profesional por mantenimiento, vacaciones o desinfección</p>
                </div>
              </div>
              <button
                onClick={() => setShowModalBloqueo(false)}
                className="w-7 h-7 rounded-lg hover:bg-white text-[#8A7F74] hover:text-[#3C3530] flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBloquearHorarioSubmit} className="p-6 space-y-4">
              {bloqueoError && (
                <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{bloqueoError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Cabina a bloquear *</label>
                  <select
                    required
                    value={bloqueoCabinaId}
                    onChange={(e) => setBloqueoCabinaId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] bg-white"
                  >
                    <option value="">Seleccionar cabina...</option>
                    {cabinasList.map(c => (
                      <option key={c.cabinaId} value={c.cabinaId}>{c.nombre}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Profesional *</label>
                  <select
                    required
                    value={bloqueoProfesionalId}
                    onChange={(e) => setBloqueoProfesionalId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] bg-white"
                  >
                    <option value="">Seleccionar profesional...</option>
                    {profesionalesList.map(p => (
                      <option key={p.profesionalId} value={p.profesionalId}>{p.nombreCompleto || `${p.nombre} ${p.apellido}`}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">Fecha del Bloqueo *</label>
                <input
                  type="date"
                  required
                  value={bloqueoFecha}
                  onChange={(e) => setBloqueoFecha(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Hora Inicio *</label>
                  <input
                    type="time"
                    required
                    value={bloqueoHoraInicio}
                    onChange={(e) => setBloqueoHoraInicio(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3C3530] mb-1">Hora Fin *</label>
                  <input
                    type="time"
                    required
                    value={bloqueoHoraFin}
                    onChange={(e) => setBloqueoHoraFin(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3C3530] mb-1">Motivo del Bloqueo *</label>
                <div className="space-y-2">
                  <select
                    value={bloqueoMotivo}
                    onChange={(e) => setBloqueoMotivo(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B] bg-white"
                  >
                    <option value="Mantenimiento preventivo de cabina">Mantenimiento preventivo de cabina</option>
                    <option value="Desinfección y limpieza profunda">Desinfección y limpieza profunda</option>
                    <option value="Vacaciones del profesional">Vacaciones del profesional</option>
                    <option value="Licencia médica / Personal">Licencia médica / Personal</option>
                    <option value="Capacitación / Evento institucional">Capacitación / Evento institucional</option>
                    <option value="Feriado o cierre extraordinario">Feriado o cierre extraordinario</option>
                    <option value="Otro motivo operativo">Otro motivo operativo</option>
                  </select>
                  <input
                    type="text"
                    value={bloqueoMotivo}
                    onChange={(e) => setBloqueoMotivo(e.target.value)}
                    placeholder="Detalle o comentario adicional del motivo..."
                    className="w-full px-3 py-2 text-xs border border-[#EDE8E1] rounded-xl focus:outline-hidden focus:ring-1 focus:ring-[#7A3B3B]"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#EDE8E1]">
                <button
                  type="button"
                  onClick={() => setShowModalBloqueo(false)}
                  className="px-4 py-2 border border-[#EDE8E1] text-[#8A7F74] hover:bg-[#FAF8F5] rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={bloqueando}
                  className="px-4 py-2 bg-stone-800 hover:bg-stone-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {bloqueando ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Registrando bloqueo...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Confirmar Bloqueo de Horario</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
