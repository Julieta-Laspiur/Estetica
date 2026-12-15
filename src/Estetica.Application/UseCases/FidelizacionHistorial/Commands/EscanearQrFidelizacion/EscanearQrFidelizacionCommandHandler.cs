using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.FidelizacionHistorial.Commands.EscanearQrFidelizacion;

public class EscanearQrFidelizacionCommandHandler : IRequestHandler<EscanearQrFidelizacionCommand, ResultadoEscaneoQrDto>
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;
    private readonly IAuditoriaService _auditoria;

    public EscanearQrFidelizacionCommandHandler(
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IQrCodeGeneratorService qrCodeGeneratorService,
        IAuditoriaService auditoria)
    {
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _qrCodeGeneratorService = qrCodeGeneratorService;
        _auditoria = auditoria;
    }

    public async Task<ResultadoEscaneoQrDto> Handle(EscanearQrFidelizacionCommand request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Token))
        {
            throw new BusinessRuleException("El token del código QR no puede estar vacío.");
        }

        // Extraer el token limpio incluso si la cámara leyó la URL completa (?qr_token=...)
        var tokenLimpio = _qrCodeGeneratorService.ExtraerTokenDeContenidoEscaneado(request.Token);
        if (string.IsNullOrWhiteSpace(tokenLimpio))
        {
            throw new BusinessRuleException("El código QR escaneado no contiene un token de fidelización válido.");
        }

        // Verificar integridad criptográfica HMAC-SHA256 antes de consultar BD
        if (!_qrCodeGeneratorService.ValidarFirmaToken(tokenLimpio))
        {
            throw new BusinessRuleException("Firma criptográfica inválida. El código QR fue adulterado o no fue emitido por este centro estético.");
        }

        var qrToken = await _unitOfWork.QrTokens.GetByTokenAsync(tokenLimpio, cancellationToken);
        if (qrToken == null)
        {
            throw new NotFoundException("Código QR de fidelización no encontrado o no emitido por este centro.");
        }

        if (qrToken.Usado)
        {
            throw new BusinessRuleException("Este código QR ya fue utilizado anteriormente. Los códigos son de uso único (One-Time Token).");
        }

        if (DateTime.UtcNow > qrToken.FechaExpiracion)
        {
            throw new BusinessRuleException(
                $"El código QR ha expirado (ventana estricta de 5 minutos). Solicitá generar uno nuevo (expiró a las {qrToken.FechaExpiracion:HH:mm:ss} UTC).");
        }

        // Validación Transaccional Unicista (proyecto.md): El QR debe estar ligado a un pago real y Aprobado
        if (qrToken.Pago == null || qrToken.Pago.Estado != EstadoPago.Aprobado)
        {
            throw new BusinessRuleException(
                "No se puede acreditar la estampita porque el pago asociado a este código QR no se encuentra Aprobado.");
        }

        // Determinar a qué usuario corresponde la estampita:
        // Si el QR está asociado a un Pago de un Turno o una Orden, el beneficiario es SIEMPRE el cliente titular de esa operación (RN: personales e intransferibles)
        int usuarioId = 0;
        if (qrToken.Pago.TurnoId.HasValue)
        {
            var turno = await _unitOfWork.Turnos.GetByIdAsync(qrToken.Pago.TurnoId.Value, cancellationToken);
            if (turno != null)
            {
                usuarioId = turno.UsuarioId;
            }
        }
        else if (qrToken.Pago.OrdenId.HasValue)
        {
            var orden = await _unitOfWork.OrdenesCompra.GetByIdAsync(qrToken.Pago.OrdenId.Value, cancellationToken);
            if (orden != null)
            {
                usuarioId = orden.UsuarioId;
            }
        }

        if (usuarioId == 0)
        {
            usuarioId = request.UsuarioId ?? _currentUserService.UsuarioId ?? 0;
        }

        if (usuarioId == 0)
        {
            throw new BusinessRuleException(
                "No se pudo determinar el cliente beneficiario para acreditar la estampita de fidelización.");
        }

        // Anti-fraude / Intransferibilidad (HU-13): Si escanea un cliente (no staff), solo puede acreditar sus propios QRs
        bool esStaff = _currentUserService.EstaEnRol("Administrador") ||
                       _currentUserService.EstaEnRol("Recepcionista") ||
                       _currentUserService.EstaEnRol("Profesional");
        if (!esStaff && _currentUserService.UsuarioId.HasValue && _currentUserService.UsuarioId.Value != usuarioId)
        {
            throw new BusinessRuleException(
                "Las estampitas son personales e intransferibles. Este código QR pertenece a otra cuenta de cliente.");
        }

        var usuario = await _unitOfWork.Usuarios.GetByIdAsync(usuarioId, cancellationToken);
        if (usuario == null)
        {
            throw new NotFoundException("Usuario", usuarioId);
        }

        // Marcar el QR como usado (One-Time Token)
        qrToken.Usado = true;
        _unitOfWork.QrTokens.Update(qrToken);

        // Obtener o inicializar la tarjeta de fidelización del cliente
        var fidelizacion = await _unitOfWork.Fidelizaciones.GetByUsuarioIdAsync(usuarioId, cancellationToken);
        if (fidelizacion == null)
        {
            fidelizacion = new Fidelizacion
            {
                UsuarioId = usuarioId,
                EstampitasActuales = 0,
                UltimaActualizacion = DateTime.UtcNow
            };
            await _unitOfWork.Fidelizaciones.AddAsync(fidelizacion, cancellationToken);
        }

        fidelizacion.EstampitasActuales += 1;
        fidelizacion.UltimaActualizacion = DateTime.UtcNow;

        bool cicloCompletado = false;
        CuponCanjeadoDto? cuponDto = null;

        // Regla HU-13 y RF-11: Al alcanzar 10 estampitas, la tarjeta se reinicia a 0 y se genera un cupón automáticamente
        if (fidelizacion.EstampitasActuales >= 10)
        {
            cicloCompletado = true;
            fidelizacion.EstampitasActuales -= 10;

            var codigoCupon = $"PREMIO-{Guid.NewGuid().ToString()[..6].ToUpper()}";
            var fechaExpiracion = DateTime.UtcNow.AddDays(30);

            var cupon = new Cupon
            {
                UsuarioId = usuarioId,
                Codigo = codigoCupon,
                Descuento = 20, // 20% de descuento de recompensa por completar las 10 estampitas
                Estado = EstadoCupon.Activo,
                FechaExpiracion = fechaExpiracion
            };

            await _unitOfWork.Cupones.AddAsync(cupon, cancellationToken);

            cuponDto = new CuponCanjeadoDto
            {
                CuponId = cupon.CuponId,
                Codigo = cupon.Codigo,
                Descuento = cupon.Descuento,
                FechaExpiracion = cupon.FechaExpiracion,
                EstampitasRestantes = fidelizacion.EstampitasActuales,
                Mensaje = $"¡Felicitaciones! Has completado tu cuponera de 10 estampitas. Se ha generado tu cupón '{codigoCupon}'."
            };

            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = usuarioId,
                Mensaje = $"¡Completaste tu cuponera de 10 estampitas! Canje automático realizado: cupón '{codigoCupon}' del 20% listo para usar.",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }
        else
        {
            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = usuarioId,
                Mensaje = $"¡Sumaste 1 estampita digital! Tu tarjeta virtual ahora tiene {fidelizacion.EstampitasActuales}/10 estampitas.",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }

        _unitOfWork.Fidelizaciones.Update(fidelizacion);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await _auditoria.RegistrarEventoAsync(
            "QR_ESTAMPITA_ACREDITADA",
            "QrToken",
            qrToken.QrTokenId.ToString(),
            $"Estampita acreditada al cliente #{usuarioId} ({usuario.Nombre} {usuario.Apellido}) desde Pago #{qrToken.PagoId}. Progreso: {fidelizacion.EstampitasActuales}/10.",
            _currentUserService.UsuarioId,
            _currentUserService.Email,
            cancellationToken);

        return new ResultadoEscaneoQrDto
        {
            Exitoso = true,
            ClienteNombre = $"{usuario.Nombre} {usuario.Apellido}",
            EstampitasActuales = fidelizacion.EstampitasActuales,
            CicloCompletado = cicloCompletado,
            CuponGenerado = cuponDto,
            Mensaje = cicloCompletado
                ? $"¡Felicitaciones! {usuario.Nombre} {usuario.Apellido} completó 10 estampitas y ganó el cupón '{cuponDto?.Codigo}'. Tarjeta reiniciada a {fidelizacion.EstampitasActuales}/10."
                : $"¡Estampita acreditada con éxito para {usuario.Nombre} {usuario.Apellido}! Progreso actual: {fidelizacion.EstampitasActuales}/10 estampitas."
        };
    }
}
