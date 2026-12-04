import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ArrowUp,
  RotateCcw,
  ShoppingCart,
  Calendar,
  Check,
  AlertCircle
} from 'lucide-react';
import {
  chatIAApi,
  type AuthUser,
  type ProductoDto,
  type ServicioDto
} from '../../services/api';
import defaultLogo from '../../assets/chatbot-logo.jpg';

export interface FloatingChatMessage {
  id: string;
  text: string;
  sender: 'user' | 'bot';
  timestamp: string; // ISO string para serializar en sessionStorage
  esAclaracionMedicaOExterna?: boolean;
  productosRelacionados?: ProductoDto[];
  serviciosRelacionados?: ServicioDto[];
}

export interface FloatingChatbotDrawerProps {
  currentUser?: AuthUser | null;
  logoUrl?: string;
  onAddToCart?: (
    productId: string,
    customItem?: { nombre: string; marca: string; precio: number; imagen?: string }
  ) => void;
  onSelectService?: (serviceId: string) => void;
  onNavigate?: (section: string) => void;
}

// Clave dinámica en sessionStorage por usuario para aislar completamente las conversaciones
const getStorageKey = (user?: AuthUser | null) =>
  user ? `estetica_navin_drawer_messages_user_${user.usuarioId}` : 'estetica_navin_drawer_messages_guest';

const getWelcomeMessage = (user?: AuthUser | null): FloatingChatMessage => ({
  id: `navin-welcome-${user?.usuarioId ?? 'guest'}`,
  text: user
    ? `¡Hola ${user.nombre}! Soy tu Asistente Dermatológico Nàvin.\n\nCuento con acceso en tiempo real a nuestros turnos disponibles en cabina, inventario en stock y catálogo de tratamientos. ¿En qué puedo orientarte hoy?`
    : `¡Hola! Te damos la bienvenida a Nàvin.\n\nSoy tu Asistente con Inteligencia Artificial. Puedo asesorarte sobre nuestros tratamientos en cabina, disponibilidad de turnos, productos en stock y rutinas ideales para tu piel.\n\n¿Qué consulta tenés hoy?`,
  sender: 'bot',
  timestamp: new Date().toISOString()
});

const loadInitialMessages = (user?: AuthUser | null): FloatingChatMessage[] => {
  try {
    const key = getStorageKey(user);
    const saved = sessionStorage.getItem(key);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Si falla lectura de sessionStorage, continuar con mensaje por defecto
  }
  return [getWelcomeMessage(user)];
};

export function FloatingChatbotDrawer({
  currentUser,
  logoUrl = defaultLogo,
  onAddToCart,
  onSelectService,
  onNavigate
}: FloatingChatbotDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [addedCartIds, setAddedCartIds] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Inicializar mensajes desde sessionStorage con aislamiento por usuario
  const [messages, setMessages] = useState<FloatingChatMessage[]>(() => loadInitialMessages(currentUser));

  // Limpiar clave compartida obsoleta de versiones anteriores
  useEffect(() => {
    try {
      sessionStorage.removeItem('estetica_navin_drawer_messages');
    } catch {}
  }, []);

  // Sincronizar o conmutar la conversación de forma reactiva al cambiar de cuenta (ej. Admin <-> Cliente Demo <-> Invitado)
  useEffect(() => {
    setMessages(loadInitialMessages(currentUser));
  }, [currentUser?.usuarioId]);

  // Guardar mensajes en sessionStorage bajo la clave exclusiva del usuario autenticado
  useEffect(() => {
    try {
      const key = getStorageKey(currentUser);
      sessionStorage.setItem(key, JSON.stringify(messages));
    } catch (e) {
      console.warn('No se pudo guardar la conversación en sessionStorage:', e);
    }
  }, [messages, currentUser?.usuarioId]);

  // Scroll automático hacia el final del chat
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      // Foco en el input al abrir
      setTimeout(() => {
        inputRef.current?.focus();
      }, 200);
    }
  }, [isOpen, messages, isTyping]);

  // Cerrar con tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Reiniciar conversación
  const handleResetChat = () => {
    const confirmReset = window.confirm('¿Deseás reiniciar la conversación con el asistente?');
    if (!confirmReset) return;

    const bienvenida = currentUser
      ? `¡Hola de nuevo, ${currentUser.nombre}! He reiniciado nuestro canal. ¿Qué tratamiento, rutina o turno querés consultar?`
      : `¡Hola! He reiniciado la conversación. ¿En qué puedo ayudarte hoy sobre turnos, servicios o productos?`;

    const initial: FloatingChatMessage[] = [
      {
        id: `reset-${Date.now()}`,
        text: bienvenida,
        sender: 'bot',
        timestamp: new Date().toISOString()
      }
    ];

    setMessages(initial);
    try {
      const key = getStorageKey(currentUser);
      sessionStorage.setItem(key, JSON.stringify(initial));
    } catch {}
  };

  // Envío de consulta al asistente RAG
  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputMessage).trim();
    if (!query || isTyping) return;

    const userMsg: FloatingChatMessage = {
      id: `user-${Date.now()}`,
      text: query,
      sender: 'user',
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) setInputMessage('');
    setIsTyping(true);

    try {
      const res = await chatIAApi.consultar(query, currentUser?.usuarioId);

      const botMsg: FloatingChatMessage = {
        id: `bot-${res.conversacionId || Date.now()}`,
        text: res.respuesta,
        sender: 'bot',
        timestamp: res.fecha || new Date().toISOString(),
        esAclaracionMedicaOExterna: res.esAclaracionMedicaOExterna,
        productosRelacionados: res.productosRelacionados,
        serviciosRelacionados: res.serviciosRelacionados
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (error) {
      const errorMsg: FloatingChatMessage = {
        id: `bot-err-${Date.now()}`,
        text: 'Disculpá, tuvimos un inconveniente momentáneo al conectar con el asistente de IA. Por favor, volvé a intentar en unos instantes.',
        sender: 'bot',
        timestamp: new Date().toISOString()
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsTyping(false);
    }
  };

  // Manejo de Enter en el input
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Agregar producto al carrito desde la tarjeta del chat
  const handleAddProduct = (prod: ProductoDto) => {
    if (onAddToCart) {
      onAddToCart(prod.productoId.toString(), {
        nombre: prod.nombre,
        marca: prod.marca,
        precio: prod.precio,
        imagen: prod.imagenUrl || '🧴'
      });

      setAddedCartIds(prev => ({ ...prev, [prod.productoId]: true }));
      setTimeout(() => {
        setAddedCartIds(prev => ({ ...prev, [prod.productoId]: false }));
      }, 2500);
    }
  };

  // Formato de hora en "hh:mm a. m./p. m."
  const formatTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return '';
    }
  };

  return (
    <>
      {/* 1. BOTÓN FLOTANTE PERMANENTE (TRIGGER) */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        aria-label={isOpen ? 'Cerrar Consultorio Nàvin' : 'Abrir Consultorio Nàvin'}
        aria-expanded={isOpen}
        className="fixed bottom-6 right-6 z-50 w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#4A151B] border-2 border-[#E6DDD6] shadow-xl hover:shadow-2xl transition-all duration-300 hover:scale-105 active:scale-95 flex items-center justify-center overflow-hidden focus:outline-none focus:ring-4 focus:ring-[#4A151B]/30 group cursor-pointer"
        title="Consultorio Nàvin (IA)"
      >
        <img
          src={logoUrl}
          alt="Consultorio Nàvin"
          className="w-full h-full object-cover scale-[1.25] pointer-events-none select-none transition-transform duration-300 group-hover:scale-[1.32]"
        />
      </button>

      {/* 2. BACKDROP / OVERLAY OSCURO SUTIL */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 bg-black/35 backdrop-blur-[2px] z-40 transition-opacity duration-300 animate-in fade-in"
          aria-hidden="true"
        />
      )}

      {/* 3. DRAWER / PANEL LATERAL DEL CHAT */}
      <aside
        className={`fixed top-0 right-0 z-50 h-screen h-[100dvh] w-full sm:w-[400px] md:w-[420px] max-w-full bg-[#FAF7F5] shadow-2xl flex flex-col transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
        }`}
        role="dialog"
        aria-label="Panel del Consultorio Nàvin"
      >
        {/* ENCABEZADO DEL DRAWER */}
        <header className="bg-[#EAE0D8] border-b border-[#DECFC3] px-4 py-3.5 flex items-center justify-between shrink-0 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            {/* Avatar circular pequeño */}
            <div className="w-10 h-10 rounded-full overflow-hidden border border-[#D5C5B8] bg-[#4A151B] shrink-0 shadow-2xs">
              <img
                src={logoUrl}
                alt="Logo Nàvin"
                className="w-full h-full object-cover scale-[1.25]"
              />
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="font-serif font-bold text-base sm:text-lg text-[#3C2D2B] leading-tight truncate tracking-wide">
                Consultorio Nàvin
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-[#6B5A55] font-medium truncate">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 inline-block"></span>
                <span>En línea · Stock y turnos</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Botón para reiniciar conversación */}
            <button
              type="button"
              onClick={handleResetChat}
              className="p-2 rounded-full text-[#6B5A55] hover:text-[#3C2D2B] hover:bg-black/5 transition-colors"
              title="Reiniciar conversación"
              aria-label="Reiniciar conversación"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {/* Botón cerrar X */}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-2 rounded-full text-[#5C4D4A] hover:text-[#2C2221] hover:bg-black/5 transition-colors"
              title="Cerrar panel"
              aria-label="Cerrar panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* ÁREA DE MENSAJES */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scroll-smooth">
          {messages.map(msg => (
            <div key={msg.id} className="flex flex-col">
              {msg.sender === 'user' ? (
                // Mensaje del usuario (Alineado a la derecha, fondo bordo oscuro #4A181D)
                <div className="flex flex-col items-end ml-auto max-w-[85%]">
                  <div className="bg-[#4A181D] text-white px-4 py-2.5 rounded-2xl rounded-tr-xs text-[13.5px] leading-relaxed shadow-xs break-words">
                    {msg.text}
                  </div>
                  <span className="text-[10.5px] text-[#9A8B85] mt-1 pr-1 font-sans">
                    {formatTime(msg.timestamp)}
                  </span>
                </div>
              ) : (
                // Mensaje del asistente (Alineado a la izquierda, fondo blanco #FFFFFF)
                <div className="flex flex-col items-start mr-auto max-w-[92%]">
                  <div className="bg-[#FFFFFF] text-[#2C2221] border border-[#EBE3DC] px-4 py-3 rounded-2xl rounded-tl-xs text-[13.5px] leading-relaxed shadow-xs break-words">
                    <p className="whitespace-pre-wrap">{msg.text}</p>

                    {/* Aclaración médica o guardrail */}
                    {msg.esAclaracionMedicaOExterna && (
                      <div className="mt-3 pt-2.5 border-t border-[#F0EAE4] flex items-start gap-2 text-xs text-[#8A766F] italic">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          Orientación cosmética preventiva. Ante patologías dermatológicas severas, consultá siempre con un médico especialista.
                        </span>
                      </div>
                    )}

                    {/* Servicios relacionados recomendados */}
                    {msg.serviciosRelacionados && msg.serviciosRelacionados.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#F0EAE4] space-y-2">
                        <span className="text-xs font-semibold text-[#4A181D] tracking-wide block uppercase">
                          Tratamientos Sugeridos en Cabina:
                        </span>
                        {msg.serviciosRelacionados.map(srv => (
                          <div
                            key={srv.servicioId}
                            className="p-2.5 rounded-xl bg-[#FAF7F5] border border-[#EAE0D8] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-[#3C2D2B] truncate">
                                {srv.nombre}
                              </h4>
                              <p className="text-[11px] text-[#7A6B65]">
                                {srv.duracionMin} min · ${srv.precio.toLocaleString('es-AR')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (onSelectService) {
                                  onSelectService(srv.servicioId.toString());
                                } else if (onNavigate) {
                                  onNavigate('reservar');
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#4A181D] hover:bg-[#381014] text-white text-xs font-medium shrink-0 flex items-center gap-1 shadow-2xs transition-colors"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>Reservar</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Productos relacionados recomendados */}
                    {msg.productosRelacionados && msg.productosRelacionados.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#F0EAE4] space-y-2">
                        <span className="text-xs font-semibold text-[#4A181D] tracking-wide block uppercase">
                          Productos Recomendados en Stock:
                        </span>
                        {msg.productosRelacionados.map(prod => (
                          <div
                            key={prod.productoId}
                            className="p-2.5 rounded-xl bg-[#FAF7F5] border border-[#EAE0D8] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="text-base shrink-0">
                                {prod.imagenUrl && prod.imagenUrl.length < 5 ? prod.imagenUrl : '🧴'}
                              </span>
                              <div className="min-w-0">
                                <h4 className="text-xs font-bold text-[#3C2D2B] truncate">
                                  {prod.nombre}
                                </h4>
                                <p className="text-[11px] text-[#7A6B65]">
                                  {prod.marca} · ${prod.precio.toLocaleString('es-AR')}
                                </p>
                              </div>
                            </div>

                            {onAddToCart && (
                              <button
                                type="button"
                                onClick={() => handleAddProduct(prod)}
                                disabled={addedCartIds[prod.productoId]}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 flex items-center gap-1 shadow-2xs transition-colors ${
                                  addedCartIds[prod.productoId]
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-[#4A181D] hover:bg-[#381014] text-white'
                                }`}
                              >
                                {addedCartIds[prod.productoId] ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Agregado</span>
                                  </>
                                ) : (
                                  <>
                                    <ShoppingCart className="w-3.5 h-3.5" />
                                    <span>Agregar</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="text-[10.5px] text-[#9A8B85] mt-1 pl-1 font-sans">
                    {formatTime(msg.timestamp)}
                  </span>
                </div>
              )}
            </div>
          ))}

          {/* Indicador de escribiendo (3 puntos animados) */}
          {isTyping && (
            <div className="flex flex-col items-start mr-auto">
              <div className="bg-[#FFFFFF] border border-[#EBE3DC] px-4 py-3 rounded-2xl rounded-tl-xs shadow-xs flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#8A766F] animate-bounce"></span>
                <span className="w-2 h-2 rounded-full bg-[#8A766F] animate-bounce [animation-delay:0.2s]"></span>
                <span className="w-2 h-2 rounded-full bg-[#8A766F] animate-bounce [animation-delay:0.4s]"></span>
              </div>
              <span className="text-[10.5px] text-[#9A8B85] mt-1 pl-1 italic font-sans">
                Consultorio Nàvin escribiendo...
              </span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* FOOTER / ÁREA DE INPUT */}
        <footer className="border-t border-[#EAE0D8] bg-[#FAF7F5]/95 backdrop-blur-xs p-3 sm:p-4 shrink-0">
          {/* Campo de texto con botón enviar tipo píldora */}
          <form
            onSubmit={e => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputMessage}
              onChange={e => setInputMessage(e.target.value)}
              onKeyDown={handleInputKeyDown}
              disabled={isTyping}
              placeholder="Escribí tu consulta..."
              className="flex-1 rounded-full bg-white border border-[#E6DDD6] focus:border-[#4A181D] focus:ring-2 focus:ring-[#4A181D]/15 px-4 py-2.5 text-sm text-[#2C2221] placeholder-[#A0938C] outline-none shadow-2xs transition-all disabled:opacity-60"
            />

            <button
              type="submit"
              disabled={!inputMessage.trim() || isTyping}
              aria-label="Enviar consulta"
              className="w-10 h-10 rounded-full bg-[#4A181D] hover:bg-[#381014] text-white flex items-center justify-center shrink-0 shadow-sm transition-transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowUp className="w-5 h-5 text-white stroke-[2.5]" />
            </button>
          </form>
        </footer>
      </aside>
    </>
  );
}
