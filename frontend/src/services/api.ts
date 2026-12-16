/**
 * API Service Layer para conectar el Frontend React con el Backend .NET 10 y PostgreSQL
 */

const resolveApiBaseUrl = (): string => {
  const envUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (!envUrl) {
    return '/api/v1';
  }
  const cleanUrl = envUrl.replace(/\/+$/, '');
  return cleanUrl.endsWith('/api/v1') ? cleanUrl : `${cleanUrl}/api/v1`;
};

const API_BASE_URL = resolveApiBaseUrl();

// Manejador centralizado de peticiones HTTP con inyección automática de JWT
async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('estetica_token');
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `Error ${response.status}: ${response.statusText}`;
    try {
      const errorJson = await response.json();
      errorMessage = errorJson.message || errorJson.error || errorMessage;
    } catch {
      // Ignorar fallo de parseo
    }
    throw new Error(errorMessage);
  }

  // Si la respuesta no tiene contenido (204 No Content), devolver null
  if (response.status === 204) {
    return null as T;
  }

  return response.json();
}

// 1. Módulo de Autenticación
export interface AuthUser {
  usuarioId: number;
  nombre: string;
  apellido: string;
  email: string;
  rol: 'Cliente' | 'Profesional' | 'Administrador' | 'Recepcionista';
  telefono?: string;
  fotoUrl?: string;
  direccion?: string;
  fechaNacimiento?: string;
}

export interface AuthResponse {
  token: string;
  usuario: AuthUser;
}

function normalizeUserRole(user: any): AuthUser {
  let rolName: 'Cliente' | 'Profesional' | 'Administrador' | 'Recepcionista' = 'Cliente';
  if (typeof user?.rol === 'number') {
    switch (user.rol) {
      case 1:
        rolName = 'Profesional';
        break;
      case 2:
        rolName = 'Administrador';
        break;
      case 3:
        rolName = 'Recepcionista';
        break;
      default:
        rolName = 'Cliente';
        break;
    }
  } else if (typeof user?.rol === 'string') {
    rolName = user.rol as any;
  }
  return { ...user, rol: rolName };
}

export const authApi = {
  login: async (email: string, password: string): Promise<AuthResponse> => {
    const data = await request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    data.usuario = normalizeUserRole(data.usuario);
    localStorage.setItem('estetica_token', data.token);
    localStorage.setItem('estetica_user', JSON.stringify(data.usuario));
    return data;
  },

  register: async (nombre: string, apellido: string, email: string, telefono: string, password: string, rol = 0, aceptoTerminos = false): Promise<AuthResponse> => {
    const data = await request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ nombre, apellido, email, telefono, password, rol, aceptoTerminos }),
    });
    data.usuario = normalizeUserRole(data.usuario);
    localStorage.setItem('estetica_token', data.token);
    localStorage.setItem('estetica_user', JSON.stringify(data.usuario));
    return data;
  },

  getMe: async (): Promise<AuthUser> => {
    return request<AuthUser>('/auth/me');
  },

  cambiarPassword: (passwordActual: string, nuevaPassword: string): Promise<{ message: string }> => {
    return request<{ message: string }>('/auth/cambiar-password', {
      method: 'PUT',
      body: JSON.stringify({ passwordActual, nuevaPassword }),
    });
  },

  logout: () => {
    localStorage.removeItem('estetica_token');
    localStorage.removeItem('estetica_user');
  },

  getCurrentUser: (): AuthUser | null => {
    const userStr = localStorage.getItem('estetica_user');
    if (!userStr) return null;
    try {
      return JSON.parse(userStr);
    } catch {
      return null;
    }
  },

  updateCurrentUser: (usuario: Partial<AuthUser>): AuthUser | null => {
    const current = authApi.getCurrentUser();
    if (!current) return null;
    const updated = { ...current, ...usuario };
    localStorage.setItem('estetica_user', JSON.stringify(updated));
    return updated;
  },

  isAuthenticated: (): boolean => {
    return !!localStorage.getItem('estetica_token');
  },
};

// 2. Módulo de Servicios Estéticos
export interface ServicioDto {
  servicioId: number;
  nombre: string;
  descripcion?: string;
  paraQueSirve?: string;
  imagenUrl?: string;
  precio: number;
  duracionMin: number;
  activo: boolean;
  categoria?: 'Facial' | 'Corporal' | 'Masajes' | 'Pestañas/Cejas' | string;
  requiereCabinaEspecifica?: boolean;
  cabinaEspecificaId?: number;
  cabinaEspecificaNombre?: string;
  profesionalesHabilitadosIds?: number[];
}

export const serviciosApi = {
  getActivos: (): Promise<ServicioDto[]> => {
    return request<ServicioDto[]>('/servicios');
  },

  getTodos: (): Promise<ServicioDto[]> => {
    return request<ServicioDto[]>('/servicios/todos');
  },

  getPorId: (id: number): Promise<ServicioDto> => {
    return request<ServicioDto>(`/servicios/${id}`);
  },

  crear: (servicio: Omit<ServicioDto, 'servicioId'>): Promise<ServicioDto> => {
    return request<ServicioDto>('/servicios', {
      method: 'POST',
      body: JSON.stringify(servicio),
    });
  },

  actualizar: (id: number, servicio: Partial<ServicioDto>): Promise<ServicioDto> => {
    return request<ServicioDto>(`/servicios/${id}`, {
      method: 'PUT',
      body: JSON.stringify(servicio),
    });
  },

  cambiarEstado: (id: number, activo: boolean): Promise<ServicioDto> => {
    return request<ServicioDto>(`/servicios/${id}/estado`, {
      method: 'PUT',
      body: JSON.stringify({ activo }),
    });
  },

  eliminar: (id: number): Promise<{ message: string; desactivadoLogico: boolean }> => {
    return request<{ message: string; desactivadoLogico: boolean }>(`/servicios/${id}`, {
      method: 'DELETE',
    });
  },

  uploadImagen: async (archivo: File): Promise<{ url: string; message: string }> => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    const token = localStorage.getItem('estetica_token');
    const headers: HeadersInit = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const response = await fetch(`${API_BASE_URL}/servicios/upload-imagen`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!response.ok) {
      let msg = 'Error al subir la imagen del servicio';
      try {
        const errJson = await response.json();
        msg = errJson.message || msg;
      } catch {}
      throw new Error(msg);
    }
    return response.json();
  },
};

// 3. Módulo de Productos y Stock
export interface ProductoDto {
  productoId: number;
  nombre: string;
  marca: string;
  descripcion?: string;
  paraQueSirve?: string;
  imagenUrl?: string;
  precio: number;
  stockActual: number;
  stockMinimo: number;
  activo: boolean;
  categoria?: string;
  tiposPiel?: string[];
  tiposPielAptos?: string[];
}

export interface StockAlertaDto {
  productoId: number;
  nombre: string;
  stockActual: number;
  stockMinimo: number;
  alertaStockBajo: boolean;
}

export const productosApi = {
  getProductos: (tipoPiel?: string): Promise<ProductoDto[]> => {
    const query = tipoPiel ? `?tipoPiel=${encodeURIComponent(tipoPiel)}` : '';
    return request<ProductoDto[]>(`/productos${query}`);
  },

  getTodos: (): Promise<ProductoDto[]> => {
    return request<ProductoDto[]>('/productos/todos');
  },

  crear: (producto: Omit<ProductoDto, 'productoId'> & { tiposPiel?: string[] }): Promise<ProductoDto> => {
    return request<ProductoDto>('/productos', {
      method: 'POST',
      body: JSON.stringify(producto),
    });
  },

  actualizar: (id: number, producto: Partial<ProductoDto> & { tiposPiel?: string[] }): Promise<ProductoDto> => {
    return request<ProductoDto>(`/productos/${id}`, {
      method: 'PUT',
      body: JSON.stringify(producto),
    });
  },

  eliminar: (id: number): Promise<{ message: string; desactivadoLogico: boolean }> => {
    return request<{ message: string; desactivadoLogico: boolean }>(`/productos/${id}`, {
      method: 'DELETE',
    });
  },

  uploadImagen: async (archivo: File): Promise<{ url: string; message: string }> => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    const token = localStorage.getItem('estetica_token');
    const headers: HeadersInit = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const response = await fetch(`${API_BASE_URL}/productos/upload-imagen`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!response.ok) {
      let msg = 'Error al subir la imagen';
      try {
        const errJson = await response.json();
        msg = errJson.message || msg;
      } catch {}
      throw new Error(msg);
    }
    return response.json();
  },

  getBajoStock: (): Promise<StockAlertaDto[]> => {
    return request<StockAlertaDto[]>('/productos/bajo-stock');
  },

  ajustarStock: (id: number, tipoAjuste: number, cantidad: number, motivo?: string): Promise<any> => {
    return request<any>(`/productos/${id}/ajustar-stock`, {
      method: 'POST',
      body: JSON.stringify({ tipoAjuste, cantidad, motivo }),
    });
  },

  configurarStockMinimo: (id: number, nuevoStockMinimo: number): Promise<StockAlertaDto> => {
    return request<StockAlertaDto>(`/productos/${id}/stock-minimo`, {
      method: 'PUT',
      body: JSON.stringify({ nuevoStockMinimo }),
    });
  },
};

// 4. Módulo de Turnos y Agenda
export interface TurnoServicioItemDto {
  servicioId: number;
  nombre: string;
  duracionMin: number;
  precio: number;
}

export interface TurnoDto {
  turnoId: number;
  usuarioId: number;
  clienteNombreCompleto?: string;
  profesionalId: number;
  profesionalNombreCompleto?: string;
  cabinaId: number;
  cabinaNombre?: string;
  fechaHoraInicio: string;
  fechaHoraFin: string;
  estado: string | number;
  total: number;
  fechaCreacion?: string;
  motivo?: string;
  metodoPago?: 'mercadopago' | 'efectivo' | 'transferencia' | string;
  estaExpirado?: boolean;
  servicios?: TurnoServicioItemDto[];
}

export interface CabinaDto {
  cabinaId: number;
  nombre: string;
  descripcion?: string;
  estado: string;
}

export interface DisponibilidadResponse {
  disponible: boolean;
  mensaje?: string;
}

export const turnosApi = {
  getTurnos: (params?: { fechaInicio?: string; fechaFin?: string; estado?: number }): Promise<TurnoDto[]> => {
    const searchParams = new URLSearchParams();
    if (params?.fechaInicio) searchParams.append('fechaInicio', params.fechaInicio);
    if (params?.fechaFin) searchParams.append('fechaFin', params.fechaFin);
    if (params?.estado !== undefined) searchParams.append('estado', params.estado.toString());
    const query = searchParams.toString() ? `?${searchParams.toString()}` : '';
    return request<TurnoDto[]>(`/turnos${query}`);
  },

  getCabinas: (): Promise<CabinaDto[]> => {
    return request<CabinaDto[]>('/turnos/cabinas');
  },

  consultarDisponibilidad: (profesionalId: number, cabinaId: number, fechaHoraInicio: string, duracionMin: number): Promise<DisponibilidadResponse> => {
    const params = new URLSearchParams({
      profesionalId: profesionalId.toString(),
      cabinaId: cabinaId.toString(),
      fechaHoraInicio,
      duracionMin: duracionMin.toString(),
    });
    return request<DisponibilidadResponse>(`/turnos/disponibilidad?${params.toString()}`);
  },

  reservar: (turno: { usuarioId?: number; profesionalId: number; cabinaId: number; fechaHoraInicio: string; servicioIds?: number[]; serviciosIds?: number[] }): Promise<TurnoDto> => {
    const ids = turno.servicioIds || turno.serviciosIds || [];
    return request<TurnoDto>('/turnos/reservar', {
      method: 'POST',
      body: JSON.stringify({
        usuarioId: turno.usuarioId,
        profesionalId: turno.profesionalId,
        cabinaId: turno.cabinaId,
        fechaHoraInicio: turno.fechaHoraInicio,
        servicioIds: ids,
      }),
    });
  },

  getMisTurnos: (): Promise<TurnoDto[]> => {
    return request<TurnoDto[]>('/turnos/mis-turnos');
  },

  confirmar: (id: number): Promise<{ message: string }> => {
    return request<{ message: string }>(`/turnos/${id}/confirmar`, { method: 'PUT' });
  },

  completar: (id: number): Promise<{ message: string }> => {
    return request<{ message: string }>(`/turnos/${id}/estado`, {
      method: 'PUT',
      body: JSON.stringify({ nuevoEstado: 3 }), // 3 = EstadoTurno.Completado
    });
  },

  cambiarEstado: (id: number, nuevoEstado: number | string): Promise<{ message: string }> => {
    return request<{ message: string }>(`/turnos/${id}/estado`, {
      method: 'PUT',
      body: JSON.stringify({ nuevoEstado }),
    });
  },

  cancelar: (turnoId: number, motivo?: string): Promise<void> => {
    return request<void>(`/turnos/${turnoId}/cancelar`, {
      method: 'PUT',
      body: JSON.stringify({ motivo: motivo || 'Cancelación administrativa' }),
    });
  },

  reprogramar: (id: number, data: { nuevaFechaHoraInicio: string; nuevaCabinaId?: number; nuevoProfesionalId?: number; motivo?: string }): Promise<TurnoDto> => {
    return request<TurnoDto>(`/turnos/${id}/reprogramar`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  bloquearHorario: (data: { profesionalId: number; cabinaId: number; fechaHoraInicio: string; fechaHoraFin: string; motivo?: string }): Promise<TurnoDto> => {
    return request<TurnoDto>('/turnos/bloquear', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  expirarPendientes: (): Promise<{ turnosLiberados: number; message: string }> => {
    return request<{ turnosLiberados: number; message: string }>('/turnos/expirar-pendientes', { method: 'POST' });
  },

  getPorUsuario: (usuarioId: number): Promise<TurnoDto[]> => {
    return request<TurnoDto[]>(`/turnos/usuario/${usuarioId}`);
  },

  getPorProfesional: (profesionalId: number, fecha?: string): Promise<TurnoDto[]> => {
    const query = fecha ? `?fecha=${encodeURIComponent(fecha)}` : '';
    return request<TurnoDto[]>(`/turnos/profesional/${profesionalId}${query}`);
  },

  marcarAusente: (id: number): Promise<{ message: string }> => {
    return request<{ message: string }>(`/turnos/${id}/ausente`, { method: 'PUT' });
  },

  getHorariosBloqueados: (fecha: string, profesionalId: number, cabinaId: number = 0): Promise<{
    horariosOcupados: string[];
    bloqueosTemporales: {
      hora: string;
      sesionId: string;
      fechaExpiracion: string;
      segundosRestantes: number;
    }[];
  }> => {
    const params = new URLSearchParams({
      fecha,
      profesionalId: profesionalId.toString(),
      cabinaId: cabinaId.toString(),
    });
    return request(`/turnos/horarios-bloqueados?${params.toString()}`, {
      cache: 'no-store',
    });
  },

  bloquearHorarioTemporal: (data: {
    profesionalId: number;
    cabinaId: number;
    fecha: string;
    hora: string;
    sesionId: string;
    duracionMinutos?: number;
  }): Promise<{
    hora: string;
    sesionId: string;
    fechaExpiracion: string;
    segundosRestantes: number;
  }> => {
    return request('/turnos/bloquear-horario-temporal', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  liberarBloqueoTemporal: (sesionId: string): Promise<null> => {
    return request<null>(`/turnos/bloquear-horario-temporal/${encodeURIComponent(sesionId)}`, {
      method: 'DELETE',
    });
  },
};

// 5. Módulo de Gestión de Usuarios y Clientes
export interface UsuarioDetalleDto {
  usuarioId: number;
  nombre: string;
  apellido: string;
  email: string;
  telefono?: string;
  rol: string | number;
  fechaRegistro: string;
  activo: boolean;
  bloqueado: boolean;
  intentosFallidos: number;
}

export interface ProfesionalDto {
  profesionalId: number;
  usuarioId: number;
  nombreCompleto: string;
  nombre: string;
  apellido: string;
  email: string;
  telefono?: string;
  especialidad: string;
  activo: boolean;
  totalTurnos?: number;
  cabinaHabitualId?: number;
  cabinaHabitualNombre?: string;
}

export const usuariosApi = {
  getClientes: (): Promise<UsuarioDetalleDto[]> => {
    return request<UsuarioDetalleDto[]>('/usuarios/rol/Cliente');
  },

  getProfesionales: (): Promise<UsuarioDetalleDto[]> => {
    return request<UsuarioDetalleDto[]>('/usuarios/rol/Profesional');
  },

  getProfesionalesList: (): Promise<ProfesionalDto[]> => {
    return request<ProfesionalDto[]>('/usuarios/profesionales');
  },

  crearProfesional: (data: {
    nombre: string;
    apellido: string;
    email: string;
    telefono?: string;
    password?: string;
    especialidad: string;
  }): Promise<ProfesionalDto> => {
    return request<ProfesionalDto>('/usuarios/crear-profesional', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  gestionarProfesional: (data: {
    usuarioId: number;
    especialidad: string;
    activo?: boolean;
    nombre?: string;
    apellido?: string;
    telefono?: string;
  }): Promise<ProfesionalDto> => {
    return request<ProfesionalDto>('/usuarios/profesionales', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getBloqueados: (): Promise<UsuarioDetalleDto[]> => {
    return request<UsuarioDetalleDto[]>('/usuarios/bloqueados');
  },

  desbloquear: (id: number): Promise<UsuarioDetalleDto> => {
    return request<UsuarioDetalleDto>(`/usuarios/${id}/desbloquear`, { method: 'PUT' });
  },

  cambiarEstado: (id: number, activo: boolean, motivo?: string): Promise<UsuarioDetalleDto> => {
    return request<UsuarioDetalleDto>(`/usuarios/${id}/estado`, {
      method: 'PUT',
      body: JSON.stringify({ activo, motivo: motivo || 'Actualización administrativa' }),
    });
  },

  getPerfil: (id: number): Promise<any> => {
    return request<any>(`/usuarios/perfil/${id}`);
  },

  actualizarPerfil: (data: { usuarioId: number; nombre: string; apellido: string; telefono?: string }): Promise<any> => {
    return request<any>('/usuarios/perfil', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  resetPassword: (id: number, nuevaPassword: string): Promise<{ message: string }> => {
    return request<{ message: string }>(`/usuarios/${id}/reset-password`, {
      method: 'PUT',
      body: JSON.stringify({ nuevaPassword }),
    });
  },
};

// 6. Módulo de Fidelización & QR
export interface CuponCanjeadoDto {
  cuponId: number;
  codigo: string;
  descuento: number;
  fechaExpiracion: string;
  estampitasRestantes?: number;
  mensaje: string;
}

export interface HistorialTratamientoDto {
  historialId: number;
  usuarioId: number;
  profesionalId: number;
  profesionalNombre: string;
  turnoId?: number;
  observaciones?: string;
  recomendaciones?: string;
  fecha: string;
}

export interface TarjetaHabilitadaDto {
  tipoTarjetaId: string;
  nombre: string;
  categoria: string;
  descripcion?: string;
  estampitasRequeridas: number;
  estampitasActuales: number;
  totalCanjeadas: number;
  recompensaTitulo: string;
  tipoPremio: string;
  valorPremio: number;
  validezDias: number;
  colorTema: string;
  icono: string;
  fechaHabilitacion: string;
  habilitadaPor?: string;
  ultimaAcreditacion?: string;
}

export interface TarjetaFidelizacionDto {
  fidelizacionId?: number;
  usuarioId: number;
  clienteNombre?: string;
  tieneTarjetaHabilitada?: boolean;
  estampitasActuales: number;
  metaEstampitas?: number;
  estampitasParaPremio?: number;
  porcentajeProgreso?: number;
  ultimaActualizacion?: string;
  tarjetasHabilitadas?: TarjetaHabilitadaDto[];
  cuponesDisponibles: CuponCanjeadoDto[] | number;
  historialTratamientos?: HistorialTratamientoDto[];
}

export interface QrFidelizacionDto {
  qrTokenId: number;
  pagoId: number;
  turnoId?: number;
  ordenId?: number;
  clienteId?: number;
  clienteNombre?: string;
  servicioNombre?: string;
  profesionalNombre?: string;
  fechaTurno?: string;
  token: string;
  qrContenido?: string;
  qrSvg: string;
  qrImageDataUri: string;
  fechaCreacion: string;
  fechaExpiracion: string;
  minutosValidez: number;
  segundosRestantes: number;
}

export interface ResultadoEscaneoQrDto {
  exitoso: boolean;
  mensaje: string;
  clienteNombre: string;
  estampitasActuales: number;
  progreso: string;
  cicloCompletado: boolean;
  cuponGenerado?: {
    cuponId: number;
    codigo: string;
    descuento: number;
    fechaExpiracion: string;
    mensaje: string;
  };
}

export const fidelizacionApi = {
  getMiTarjeta: (): Promise<TarjetaFidelizacionDto> => {
    return request<TarjetaFidelizacionDto>('/fidelizacion/mi-tarjeta');
  },

  getTarjetaPorUsuario: (usuarioId: number): Promise<TarjetaFidelizacionDto> => {
    return request<TarjetaFidelizacionDto>(`/fidelizacion/usuario/${usuarioId}`);
  },

  generarQrPago: (pagoId: number): Promise<QrFidelizacionDto> => {
    return request<QrFidelizacionDto>(`/fidelizacion/qr/${pagoId}`, {
      method: 'POST',
    });
  },

  generarQrTurno: (turnoId: number): Promise<QrFidelizacionDto> => {
    return request<QrFidelizacionDto>(`/fidelizacion/turno/${turnoId}/qr`, {
      method: 'POST',
    });
  },

  generarQrOrden: (ordenId: number): Promise<QrFidelizacionDto> => {
    return request<QrFidelizacionDto>(`/fidelizacion/orden/${ordenId}/qr`, {
      method: 'POST',
    });
  },

  getMisQrsActivos: (): Promise<QrFidelizacionDto[]> => {
    return request<QrFidelizacionDto[]>('/fidelizacion/mis-qrs-activos');
  },

  getQrsPendientes: (): Promise<QrFidelizacionDto[]> => {
    return request<QrFidelizacionDto[]>('/fidelizacion/qrs-pendientes');
  },

  escanearQr: (token: string): Promise<ResultadoEscaneoQrDto> => {
    return request<ResultadoEscaneoQrDto>('/fidelizacion/escanear-qr', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  acumularEstampitas: (usuarioId: number, cantidadEstampitas: number, tipoTarjetaId?: string, motivo?: string): Promise<any> => {
    return request<any>('/fidelizacion/estampitas', {
      method: 'POST',
      body: JSON.stringify({ usuarioId, cantidadEstampitas, tipoTarjetaId, motivo }),
    });
  },

  habilitarTarjeta: (
    usuarioId: number,
    data: {
      tipoTarjetaId: string;
      nombre: string;
      categoria: string;
      descripcion?: string;
      estampitasRequeridas: number;
      recompensaTitulo: string;
      tipoPremio: string;
      valorPremio: number;
      validezDias: number;
      colorTema: string;
      icono: string;
    }
  ): Promise<TarjetaFidelizacionDto> => {
    return request<TarjetaFidelizacionDto>(`/fidelizacion/usuario/${usuarioId}/habilitar-tarjeta`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  deshabilitarTarjeta: (usuarioId: number, tipoTarjetaId: string): Promise<TarjetaFidelizacionDto> => {
    return request<TarjetaFidelizacionDto>(
      `/fidelizacion/usuario/${usuarioId}/tarjetas/${encodeURIComponent(tipoTarjetaId)}`,
      { method: 'DELETE' }
    );
  },
};

// 6. Asistente Dermatológico IA (Arquitectura RAG - HU-11 y HU-12)
export interface ConversacionIADto {
  conversacionId: number;
  usuarioId: number;
  pregunta: string;
  respuesta: string;
  fecha: string;
  esAclaracionMedicaOExterna: boolean;
  productosRelacionados: ProductoDto[];
  serviciosRelacionados: ServicioDto[];
}

export interface RecomendacionPersonalizadaDto {
  usuarioId: number;
  clienteNombre: string;
  tipoPiel: string;
  alergiasRegistradas?: string;
  observacionDiagnostico: string;
  historialComprasResumen: string[];
  tratamientosPreviosResumen: string[];
  productosRecomendados: ProductoDto[];
  rutinaSugerida: string;
  fechaGeneracion: string;
}

export interface DiagnosticoPielDto {
  diagnosticoId: number;
  usuarioId: number;
  tipoPielId: number;
  tipoPielNombre: string;
  resultado: string;
  alergias?: string;
  fecha: string;
}

export interface GeminiTestResultDto {
  conectado: boolean;
  mensaje: string;
  latenciaMs: number;
  modelo: string;
  guardrailsActivos: boolean;
}

export interface GeminiEstadoDto {
  configurado: boolean;
  modelo: string;
  mensaje: string;
  guardrailsActivos: boolean;
}

export const chatIAApi = {
  consultar: (pregunta: string, usuarioId?: number, apiKey?: string, modelo?: string): Promise<ConversacionIADto> => {
    return request<ConversacionIADto>('/diagnosticoia/consultar-asistente', {
      method: 'POST',
      body: JSON.stringify({ pregunta, usuarioId, apiKey, modelo }),
    });
  },

  testGemini: (apiKey?: string, modelo?: string): Promise<GeminiTestResultDto> => {
    return request<GeminiTestResultDto>('/diagnosticoia/test-gemini', {
      method: 'POST',
      body: JSON.stringify({ apiKey, modelo }),
    });
  },

  getEstadoGemini: (): Promise<GeminiEstadoDto> => {
    return request<GeminiEstadoDto>('/diagnosticoia/estado-gemini');
  },

  getHistorial: (limite: number = 50, usuarioId?: number): Promise<ConversacionIADto[]> => {
    const query = usuarioId ? `?limite=${limite}&usuarioId=${usuarioId}` : `?limite=${limite}`;
    return request<ConversacionIADto[]>(`/diagnosticoia/conversaciones${query}`);
  },

  getRecomendacion: (): Promise<RecomendacionPersonalizadaDto> => {
    return request<RecomendacionPersonalizadaDto>('/diagnosticoia/recomendacion');
  },

  registrarDiagnostico: (tipoPiel: string, resultado: string, alergias?: string, usuarioId?: number): Promise<DiagnosticoPielDto> => {
    return request<DiagnosticoPielDto>('/diagnosticoia/diagnostico', {
      method: 'POST',
      body: JSON.stringify({ tipoPiel, resultado, alergias, usuarioId }),
    });
  },
};

// 7. Módulo de Pagos y Pasarelas (Mercado Pago y Efectivo)
export interface PreferenciaPagoDto {
  pagoId: number;
  referenciaExterna: string;
  initPointUrl: string;
}

export interface PagoPresencialResultadoDto {
  pagoId: number;
  turnoId?: number;
  ordenId?: number;
  monto: number;
  mensaje: string;
  qrToken?: string;
}

export interface MercadoPagoDiagnosticoDto {
  conectado: boolean;
  tokenConfigurado: boolean;
  modoDetectado: string;
  cuentaNickname?: string | null;
  cuentaEmail?: string | null;
  siteId?: string | null;
  webhookConfigurado: boolean;
  webhookUrl?: string | null;
  webhookSecretConfigurado: boolean;
  mensaje: string;
  advertencias: string[];
}

export const pagosApi = {
  procesar: (data: { turnoId?: number; ordenId?: number; proveedor?: number }): Promise<PreferenciaPagoDto> => {
    return request<PreferenciaPagoDto>('/pagos/procesar', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  testMercadoPago: (data?: { accessToken?: string; webhookUrl?: string; webhookSecret?: string }): Promise<MercadoPagoDiagnosticoDto> => {
    return request<MercadoPagoDiagnosticoDto>('/pagos/test-mercadopago', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  registrarPresencial: (data: {
    turnoId?: number;
    ordenId?: number;
    metodoPago?: number;
    monto?: number;
    notasComprobante?: string;
    acreditarEstampitaDirectamente?: boolean;
  }): Promise<PagoPresencialResultadoDto> => {
    return request<PagoPresencialResultadoDto>('/pagos/presencial', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  generarQrToken: (pagoId: number): Promise<{ qrToken: string; expiraEnMinutos: number }> => {
    return request<{ qrToken: string; expiraEnMinutos: number }>(`/pagos/${pagoId}/qr`, {
      method: 'POST',
    });
  },

  simularWebhook: (referenciaExterna: string, estadoPago: number = 1): Promise<any> => {
    return request<any>(`/pagos/simular-webhook/${referenciaExterna}?estado=${estadoPago}`, {
      method: 'POST',
    });
  },

  verificarPago: (paymentId: string, externalReference?: string): Promise<{
    confirmado: boolean;
    sincronizado: boolean;
    estado: string;
    referenciaExterna?: string;
    mensaje: string;
  }> => {
    return request('/pagos/verificar-pago', {
      method: 'POST',
      body: JSON.stringify({ paymentId, externalReference }),
    });
  },
};

// 8. Módulo de Notificaciones y Monitor de Actividades
export interface NotificacionDto {
  notificacionId: number;
  usuarioId: number;
  destinatarioNombre?: string;
  destinatarioEmail?: string;
  mensaje: string;
  tipo: number;
  tipoDescripcion: string;
  categoriaAlerta: string;
  esAlertaCritica: boolean;
  leida: boolean;
  fecha: string;
  fechaFormateada: string;
  horaFormateada: string;
}

export const notificacionesApi = {
  getAlertasAdmin: (soloNoLeidas = false, limite = 100): Promise<NotificacionDto[]> => {
    return request<NotificacionDto[]>(`/notificaciones/admin?soloNoLeidas=${soloNoLeidas}&limite=${limite}`);
  },

  marcarLeida: (id: number): Promise<{ mensaje: string }> => {
    return request<{ mensaje: string }>(`/notificaciones/${id}/leida`, {
      method: 'PUT',
    });
  },

  marcarTodasAdminLeidas: (): Promise<{ mensaje: string }> => {
    return request<{ mensaje: string }>('/notificaciones/admin/marcar-todas-leidas', {
      method: 'PUT',
    });
  },

  getMisNotificaciones: (soloNoLeidas = false): Promise<NotificacionDto[]> => {
    return request<NotificacionDto[]>(`/notificaciones/mis-notificaciones?soloNoLeidas=${soloNoLeidas}`);
  },
};

// 9. Módulo de Órdenes de Compra y Ventas de Productos
export interface DetalleOrdenDto {
  detalleId: number;
  productoId: number;
  nombreProducto: string;
  imagenUrl?: string;
  marca?: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
}

export interface OrdenCompraDto {
  ordenId: number;
  usuarioId: number;
  clienteNombre?: string;
  clienteEmail?: string;
  clienteTelefono?: string;
  fecha: string;
  total: number;
  estado: number | string; // Pendiente, Pagada, EnPreparacion, Enviada, Entregada, Cancelada, Devuelta
  medioPago?: string;
  estadoPago?: number | string;
  referenciaExterna?: string;
  fechaPago?: string;
  motivoDevolucion?: string;
  tipoEntrega?: 'retiro' | 'envio' | string;
  costoEnvio?: number;
  direccionEntrega?: string;
  detalles: DetalleOrdenDto[];
}

export interface ItemCarritoApiDto {
  itemCarritoId: number;
  productoId: number;
  nombreProducto: string;
  marca: string;
  imagenUrl?: string;
  stockActual: number;
  precioUnitario: number;
  cantidad: number;
  subtotal: number;
}

export interface CarritoApiDto {
  carritoId: number;
  usuarioId: number;
  fechaCreacion: string;
  items: ItemCarritoApiDto[];
  total: number;
}

export interface CuponDescuentoDto {
  codigo: string;
  descuento: number;
  totalOriginal: number;
  totalConDescuento: number;
  mensaje: string;
}

export interface CuponDisponibleDto {
  cuponId: number;
  codigo: string;
  descuento: number;
  esPorcentaje: boolean;
  fechaExpiracion: string;
}

export const carritoApi = {
  getMiCarrito: (): Promise<CarritoApiDto> => {
    return request<CarritoApiDto>('/carrito');
  },

  agregarItem: (productoId: number, cantidad: number = 1, usuarioId: number = 0): Promise<CarritoApiDto> => {
    return request<CarritoApiDto>('/carrito/items', {
      method: 'POST',
      body: JSON.stringify({ usuarioId, productoId, cantidad }),
    });
  },

  actualizarCantidad: (productoId: number, cantidad: number): Promise<CarritoApiDto> => {
    return request<CarritoApiDto>(`/carrito/items/${productoId}`, {
      method: 'PUT',
      body: JSON.stringify({ cantidad }),
    });
  },

  quitarItem: (productoId: number, cantidadAQuitar?: number, usuarioId: number = 0): Promise<CarritoApiDto> => {
    return request<CarritoApiDto>('/carrito/items', {
      method: 'DELETE',
      body: JSON.stringify({ usuarioId, productoId, cantidadAQuitar }),
    });
  },

  vaciar: (): Promise<null> => {
    return request<null>('/carrito', { method: 'DELETE' });
  },

  sincronizar: (items: { productoId: number; cantidad: number }[]): Promise<CarritoApiDto> => {
    return request<CarritoApiDto>('/carrito/sincronizar', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  aplicarCupon: (codigoCupon: string, totalOriginal: number, usuarioId: number = 0): Promise<CuponDescuentoDto> => {
    return request<CuponDescuentoDto>('/carrito/cupon', {
      method: 'POST',
      body: JSON.stringify({ usuarioId, codigoCupon, totalOriginal }),
    });
  },

  getMisCupones: (): Promise<CuponDisponibleDto[]> => {
    return request<CuponDisponibleDto[]>('/carrito/mis-cupones');
  },
};

export const ordenesApi = {
  checkoutDirecto: (data: {
    usuarioId?: number;
    items: { productoId: number; cantidad: number }[];
    costoEnvio?: number;
    descuento?: number;
    codigoCupon?: string;
  }): Promise<OrdenCompraDto> => {
    return request<OrdenCompraDto>('/carrito/checkout-directo', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getMisOrdenes: (): Promise<OrdenCompraDto[]> => {
    return request<OrdenCompraDto[]>('/carrito/mis-ordenes');
  },
  getOrdenesAdmin: (): Promise<OrdenCompraDto[]> => {
    return request<OrdenCompraDto[]>('/carrito/ordenes');
  },
  actualizarEstado: (ordenId: number, estado: string | number): Promise<OrdenCompraDto> => {
    return request<OrdenCompraDto>(`/carrito/ordenes/${ordenId}/estado`, {
      method: 'PATCH',
      body: JSON.stringify({ estado }),
    });
  },
  registrarDevolucion: (ordenId: number, motivo: string, reintegrarStock: boolean = true): Promise<OrdenCompraDto> => {
    return request<OrdenCompraDto>(`/carrito/ordenes/${ordenId}/devolucion`, {
      method: 'POST',
      body: JSON.stringify({ motivo, reintegrarStock }),
    });
  },
};

// 10. Módulo de Configuración Global del Sitio (Branding, Logos, Banners, Horarios)
export interface ConfiguracionServidorDto {
  existeEnServidor: boolean;
  datos: Record<string, any> | null;
  ultimaActualizacion?: string | null;
  actualizadoPor?: string | null;
}

export const configuracionApi = {
  get: (): Promise<ConfiguracionServidorDto> => {
    return request<ConfiguracionServidorDto>('/configuracion');
  },
  guardar: (datos: Record<string, any>, actualizadoPor?: string): Promise<ConfiguracionServidorDto> => {
    return request<ConfiguracionServidorDto>('/configuracion', {
      method: 'PUT',
      body: JSON.stringify({ datos, actualizadoPor }),
    });
  },
  restaurar: (): Promise<null> => {
    return request<null>('/configuracion', {
      method: 'DELETE',
    });
  },
};


