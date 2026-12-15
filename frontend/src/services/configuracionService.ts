// Servicio de Configuración General del Centro Estético
// Sincroniza con el Backend (PostgreSQL / Neon) y usa localStorage como caché local rápida
import { configuracionApi } from './api';

export interface ConfiguracionGeneral {
  // 1. Identidad y Datos del Centro
  nombreCentro: string;
  slogan: string;
  tipografiaLogo?: 'cormorant' | 'playfair' | 'cinzel' | 'cinzel-decorative' | 'prata' | 'italiana' | string;
  logoUrl?: string; // Compatibilidad hacia atrás
  logoRectangularUrl?: string; // Logo principal / horizontal de la cabecera superior
  logoRedondoUrl?: string; // Foto circular opcional (solo si el admin decide usarla)
  telefono: string;
  whatsapp: string;
  email: string;
  direccion: string;
  ciudad: string;
  googleMapsUrl?: string;
  instagram: string;
  facebook: string;
  tiktok: string;

  // 2. Horarios y Reglas de Turnos
  horarioSemana: string; // ej. "09:00 - 20:00"
  horarioSabados: string; // ej. "09:00 - 18:00"
  atiendeDomingos: boolean;
  horarioDomingos: string; // ej. "10:00 - 15:00" o "Cerrado"
  intervaloLimpiezaMin: number; // Intervalo de sanitización/buffer (ej. 15 min)
  anticipacionMinimaHoras: number; // ej. 2 horas antes
  anticipacionMaximaDias: number; // ej. 30 días a futuro
  toleranciaEsperaMin: number; // ej. 15 min de tolerancia no-show

  // 3. Políticas de Cancelación, Reembolsos y Términos y Condiciones
  horasCancelacionSinCargo: number; // ej. 24 hs
  politicaCancelacionTexto: string; // Texto legal visible al cliente al reservar
  sinReembolsoPasadas24h: boolean;
  minutosVencimientoReservaPendiente: number; // ej. 30 min para pagar con MP
  exigirAceptacionTerminosRegistro?: boolean; // Checkbox obligatorio al registrarse
  terminosCondicionesTitulo?: string;
  terminosCondicionesTexto?: string;

  // 4. Pasarelas de Pago y Cobranzas
  mercadoPagoHabilitado: boolean;
  mercadoPagoModo: 'sandbox' | 'produccion';
  mercadoPagoPublicKey: string;
  mercadoPagoAccessToken: string;
  mercadoPagoWebhookUrl?: string;
  mercadoPagoWebhookSecret?: string;
  cuotasSinInteres: number; // ej. 3, 6
  
  efectivoHabilitado: boolean;
  descuentoEfectivoPorcentaje: number; // ej. 10% OFF en mostrador

  transferenciaHabilitada: boolean;
  transferenciaBanco: string;
  transferenciaTitular: string;
  transferenciaCuit: string;
  transferenciaCbuCvu: string;
  transferenciaAlias: string;
  transferenciaWhatsappComprobante: string;

  // 5. Tienda Online y Envíos
  montoEnvioGratis: number; // ej. 15000
  costoEnvioEstandar: number; // ej. 1500
  retiroEnLocalHabilitado: boolean;
  alertaStockBajoUnidades: number; // ej. 3

  // 6. Programa de Fidelización (Estampitas)
  estampitasParaRecompensa: number; // ej. 6 sellos
  recompensaTitulo: string; // ej. "Tratamiento Facial Express o $5.000 OFF"
  validezCuponDias: number; // ej. 60 días
  estampitaPorCompraMonto: number; // ej. 1 estampita cada $10.000

  // 7. Banner Promocional y Personalización Web
  bannerPromocional: {
    activo: boolean;
    texto: string;
    textoBoton?: string;
    seccionDestino?: string; // 'reservar' | 'productos' | 'servicios'
    colorFondo: string; // '#7A3B3B' | '#3C3530' | '#B45309' | '#047857'
  };
  bannerHero: {
    imagenUrl: string;
    tag: string;
    titulo: string;
    subtitulo: string;
    cta: string;
    ctaTarget: string; // 'reservar' | 'servicios' | 'productos' | 'lealtad'
  };
  mensajeHeroBienvenida: {
    titulo: string;
    subtitulo: string;
  };
  modoMantenimiento: boolean;
  mensajeMantenimiento?: string;

  // 8. Inteligencia Artificial & Chatbot (Google Gemini)
  geminiApiKey?: string;
  geminiModel?: string;
  geminiHabilitado?: boolean;
  geminiTemperatura?: number;

  // Auditoría
  ultimaActualizacion?: string;
  actualizadoPor?: string;
}

export const procesarArchivoAUrl = (archivo: File, maxDimension: number = 600): Promise<string> => {
  return new Promise((resolve, reject) => {
    // Si es SVG, preservar vectorial directamente
    if (archivo.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Error al leer el archivo SVG'));
      reader.readAsDataURL(archivo);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        return reject(new Error('No se pudo procesar la imagen'));
      }

      // Optimizar y redimensionar con Canvas para evitar QuotaExceededError en localStorage
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve(result);
        }

        ctx.drawImage(img, 0, 0, width, height);

        // 1. Intentar WebP (soporta canal alfa/transparencia y comprime ~90% más que PNG)
        try {
          const webpData = canvas.toDataURL('image/webp', 0.85);
          if (webpData.startsWith('data:image/webp')) {
            return resolve(webpData);
          }
        } catch {}

        // 2. Si el navegador no soporta WebP, exportar en PNG/JPEG
        try {
          const mime = archivo.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
          const fallback = canvas.toDataURL(mime, 0.85);
          resolve(fallback);
        } catch {
          resolve(result);
        }
      };

      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo'));
    reader.readAsDataURL(archivo);
  });
};

export const CONFIGURACION_DEFAULT: ConfiguracionGeneral = {
  nombreCentro: 'Centro Estético',
  slogan: 'Tu santuario de belleza, cuidado dérmico y bienestar integral',
  tipografiaLogo: 'cormorant',
  logoUrl: '',
  logoRectangularUrl: '',
  logoRedondoUrl: '',
  telefono: '+54 11 4820-9900',
  whatsapp: '+54 9 11 2345-6789',
  email: 'contacto@centroestetico.com',
  direccion: 'Av. Santa Fe 1840, Piso 2, Recoleta',
  ciudad: 'Ciudad Autónoma de Buenos Aires',
  googleMapsUrl: 'https://maps.google.com/?q=Av.+Santa+Fe+1840',
  instagram: '@estetica.bienestar',
  facebook: 'CentroEsteticoOficial',
  tiktok: '@estetica.tips',

  horarioSemana: '09:00 - 20:00',
  horarioSabados: '09:00 - 18:00',
  atiendeDomingos: false,
  horarioDomingos: 'Cerrado',
  intervaloLimpiezaMin: 15,
  anticipacionMinimaHoras: 2,
  anticipacionMaximaDias: 45,
  toleranciaEsperaMin: 15,

  horasCancelacionSinCargo: 24,
  politicaCancelacionTexto: 'Aviso con más de 24 hs de anticipación para reprogramar o cancelar sin costo. Pasado este plazo no se realizan reembolsos de la reserva.',
  sinReembolsoPasadas24h: true,
  minutosVencimientoReservaPendiente: 30,
  exigirAceptacionTerminosRegistro: true,
  terminosCondicionesTitulo: 'Términos y Condiciones de Uso y Privacidad',
  terminosCondicionesTexto: `1. ACEPTACIÓN DE LOS TÉRMINOS
Al crear una cuenta y utilizar esta plataforma, aceptás los presentes Términos y Condiciones de uso, reserva de turnos, compras en la tienda online y participación en el programa de fidelidad.

2. CUENTA DE USUARIO Y VERACIDAD DE DATOS
El usuario se compromete a proporcionar datos veraces y actualizados (nombre, correo electrónico y teléfono de contacto) para garantizar una correcta atención en cabina, gestión de turnos y envíos de productos.

3. RESERVAS, REPROGRAMACIONES Y CANCELACIONES
Las reservas de turnos están sujetas a disponibilidad de cabinas y profesionales. Las modificaciones o cancelaciones sin cargo deberán realizarse con al menos 24 horas de anticipación. Pasado dicho plazo, las señas o importes abonados no serán reembolsables.

4. ORIENTACIÓN COSMÉTICA Y ASISTENTE IA
Las recomendaciones brindadas en la plataforma y por el asistente virtual tienen carácter estrictamente cosmético y preventivo. No reemplazan una consulta, diagnóstico ni prescripción médica dermatológica.

5. PROGRAMA DE FIDELIDAD
Los corazones y beneficios de las tarjetas digitales se acreditan únicamente mediante turnos efectivamente realizados y validados en recepción. Los premios no son canjeables por dinero en efectivo.

6. PRIVACIDAD Y PROTECCIÓN DE DATOS
Tus datos personales y ficha dermatológica se utilizan exclusivamente para brindarte una atención personalizada y gestionar tus turnos y pedidos, conforme a la normativa vigente de protección de datos personales.`,

  mercadoPagoHabilitado: true,
  mercadoPagoModo: 'sandbox',
  mercadoPagoPublicKey: '',
  mercadoPagoAccessToken: '',
  mercadoPagoWebhookUrl: '',
  mercadoPagoWebhookSecret: '',
  cuotasSinInteres: 3,

  efectivoHabilitado: true,
  descuentoEfectivoPorcentaje: 10,

  transferenciaHabilitada: true,
  transferenciaBanco: 'Banco Santander Río',
  transferenciaTitular: 'Centro Estético S.R.L.',
  transferenciaCuit: '30-71649281-9',
  transferenciaCbuCvu: '0720182620000000948215',
  transferenciaAlias: 'ESTETICA.BIENESTAR.MP',
  transferenciaWhatsappComprobante: '+54 9 11 2345-6789',

  montoEnvioGratis: 15000,
  costoEnvioEstandar: 1200,
  retiroEnLocalHabilitado: true,
  alertaStockBajoUnidades: 3,

  estampitasParaRecompensa: 6,
  recompensaTitulo: 'Tratamiento Facial Express o $5.000 OFF en Tienda',
  validezCuponDias: 60,
  estampitaPorCompraMonto: 10000,

  bannerPromocional: {
    activo: true,
    texto: '✨ 20% OFF en tu primer tratamiento de Peeling Facial de la temporada · ¡Reservá tu turno online!',
    textoBoton: 'Reservar Turno',
    seccionDestino: 'reservar',
    colorFondo: '#7A3B3B',
  },
  bannerHero: {
    imagenUrl: 'https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1080&q=80',
    tag: 'Promoción Especial',
    titulo: '30% OFF en Faciales Hidratantes',
    subtitulo: 'Durante todo este mes. Reservá tu turno y aprovechá el cuidado exclusivo de tu piel.',
    cta: 'Reservar Ahora',
    ctaTarget: 'reservar',
  },
  mensajeHeroBienvenida: {
    titulo: 'Cuidado profesional para realzar tu belleza natural',
    subtitulo: 'Tratamientos faciales, corporales y masajes diseñados a tu medida con aparatología de última generación.',
  },
  modoMantenimiento: false,
  mensajeMantenimiento: 'Estamos actualizando nuestro sistema de reservas. Volvemos en unos minutos.',

  // 8. Inteligencia Artificial & Chatbot (Google Gemini)
  geminiApiKey: '',
  geminiModel: 'gemini-1.5-flash',
  geminiHabilitado: false,
  geminiTemperatura: 0.3,

  ultimaActualizacion: new Date().toISOString(),
  actualizadoPor: 'Administrador General',
};

const STORAGE_KEY = 'estetica_config_general';
export const EVENTO_CONFIG_ACTUALIZADA = 'estetica_config_changed';

const normalizarConfiguracion = (parsed: Record<string, any>): ConfiguracionGeneral => ({
  ...CONFIGURACION_DEFAULT,
  ...parsed,
  tipografiaLogo: parsed.tipografiaLogo || 'cormorant',
  logoRectangularUrl: parsed.logoRectangularUrl || parsed.logoUrl || '',
  logoRedondoUrl: typeof parsed.logoRedondoUrl === 'string' ? parsed.logoRedondoUrl : '',
  exigirAceptacionTerminosRegistro: parsed.exigirAceptacionTerminosRegistro ?? CONFIGURACION_DEFAULT.exigirAceptacionTerminosRegistro,
  terminosCondicionesTitulo: parsed.terminosCondicionesTitulo || CONFIGURACION_DEFAULT.terminosCondicionesTitulo,
  terminosCondicionesTexto: parsed.terminosCondicionesTexto || CONFIGURACION_DEFAULT.terminosCondicionesTexto,
  bannerPromocional: {
    ...CONFIGURACION_DEFAULT.bannerPromocional,
    ...(parsed.bannerPromocional || {}),
  },
  bannerHero: {
    ...CONFIGURACION_DEFAULT.bannerHero,
    ...(parsed.bannerHero || {}),
  },
  mensajeHeroBienvenida: {
    ...CONFIGURACION_DEFAULT.mensajeHeroBienvenida,
    ...(parsed.mensajeHeroBienvenida || {}),
  },
});

const persistirEnCacheLocal = (configCompleta: ConfiguracionGeneral) => {
  const jsonString = JSON.stringify(configCompleta);
  try {
    localStorage.setItem(STORAGE_KEY, jsonString);
  } catch (e) {
    console.warn('No se pudo guardar directamente en localStorage (posible exceso de cuota). Reintentando limpieza...', e);
    try {
      const clavesTemporales = ['estetica_turnos_cache', 'estetica_temp', 'estetica_debug'];
      clavesTemporales.forEach(k => {
        try { localStorage.removeItem(k); } catch {}
      });
      localStorage.setItem(STORAGE_KEY, jsonString);
    } catch (e2) {
      console.warn('Fallo al escribir en localStorage tras limpieza. Guardando en sessionStorage como respaldo:', e2);
      try {
        sessionStorage.setItem(STORAGE_KEY, jsonString);
      } catch (e3) {
        console.error('Error crítico al persistir configuración:', e3);
      }
    }
  }

  try {
    window.dispatchEvent(
      new CustomEvent(EVENTO_CONFIG_ACTUALIZADA, { detail: configCompleta })
    );
  } catch {}
};

export const configuracionService = {
  get: (): ConfiguracionGeneral => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return normalizarConfiguracion(parsed);
      }
    } catch (e) {
      console.warn('Error leyendo configuración general:', e);
    }
    return { ...CONFIGURACION_DEFAULT };
  },

  /**
   * Descarga la configuración global desde PostgreSQL (Neon) vía API y actualiza la caché local
   * y todos los componentes suscritos (Navbar, AuthPage, Inicio, Sidebar).
   */
  syncFromServer: async (): Promise<{ existeEnServidor: boolean; config: ConfiguracionGeneral }> => {
    try {
      const res = await configuracionApi.get();
      if (res && res.existeEnServidor && res.datos) {
        const merged = normalizarConfiguracion({
          ...res.datos,
          ultimaActualizacion: res.ultimaActualizacion || res.datos.ultimaActualizacion,
          actualizadoPor: res.actualizadoPor || res.datos.actualizadoPor,
        });
        persistirEnCacheLocal(merged);
        return { existeEnServidor: true, config: merged };
      }
      return { existeEnServidor: false, config: configuracionService.get() };
    } catch (e) {
      console.warn('No se pudo sincronizar la configuración desde el servidor (usando caché local):', e);
      return { existeEnServidor: false, config: configuracionService.get() };
    }
  },

  save: (nuevaConfig: ConfiguracionGeneral, usuarioNombre: string = 'Administrador'): ConfiguracionGeneral => {
    const configCompleta: ConfiguracionGeneral = {
      ...nuevaConfig,
      ultimaActualizacion: new Date().toISOString(),
      actualizadoPor: usuarioNombre,
    };
    persistirEnCacheLocal(configCompleta);
    return configCompleta;
  },

  /**
   * Guarda localmente (actualización instantánea) y persiste en PostgreSQL (Neon)
   * para que los cambios (logos, textos, banners, horarios) se reflejen en todos los dispositivos.
   */
  saveAsync: async (
    nuevaConfig: ConfiguracionGeneral,
    usuarioNombre: string = 'Administrador'
  ): Promise<{ config: ConfiguracionGeneral; sincronizadoServidor: boolean; error?: string }> => {
    const configCompleta = configuracionService.save(nuevaConfig, usuarioNombre);
    try {
      await configuracionApi.guardar(configCompleta, usuarioNombre);
      return { config: configCompleta, sincronizadoServidor: true };
    } catch (err: any) {
      console.error('Error guardando configuración en el servidor:', err);
      return {
        config: configCompleta,
        sincronizadoServidor: false,
        error: err?.message || 'No se pudo conectar con el servidor.',
      };
    }
  },

  reset: (usuarioNombre: string = 'Administrador'): ConfiguracionGeneral => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    const configRestaurada = configuracionService.save({ ...CONFIGURACION_DEFAULT }, usuarioNombre);
    return configRestaurada;
  },

  resetAsync: async (
    usuarioNombre: string = 'Administrador'
  ): Promise<{ config: ConfiguracionGeneral; sincronizadoServidor: boolean }> => {
    const configRestaurada = configuracionService.reset(usuarioNombre);
    try {
      await configuracionApi.restaurar();
      return { config: configRestaurada, sincronizadoServidor: true };
    } catch (err) {
      console.error('Error restaurando configuración en el servidor:', err);
      return { config: configRestaurada, sincronizadoServidor: false };
    }
  },

  exportarBackupJson: (): void => {
    const data = {
      version: '1.0',
      fechaExportacion: new Date().toISOString(),
      configuracion: configuracionService.get(),
      serviciosMeta: JSON.parse(localStorage.getItem('estetica_servicios_meta') || '{}'),
      pagosManuales: JSON.parse(localStorage.getItem('estetica_pagos_manuales') || '[]'),
      cierresCaja: JSON.parse(localStorage.getItem('estetica_cierres_caja') || '[]'),
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_estetica_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};

/**
 * Devuelve la clase de Tailwind / Google Fonts asociada a la tipografía elegida
 */
export const obtenerClaseTipografia = (tipo?: string): string => {
  switch (tipo) {
    case 'playfair':
      return 'font-playfair';
    case 'cinzel':
      return 'font-cinzel';
    case 'cinzel-decorative':
      return 'font-cinzel-decorative';
    case 'prata':
      return 'font-prata';
    case 'italiana':
      return 'font-italiana';
    case 'cormorant':
    default:
      return 'font-brand-navin';
  }
};

