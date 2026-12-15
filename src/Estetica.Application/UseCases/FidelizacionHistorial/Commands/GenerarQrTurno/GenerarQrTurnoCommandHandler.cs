using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrTurno;

public class GenerarQrTurnoCommandHandler : IRequestHandler<GenerarQrTurnoCommand, QrFidelizacionDto>
{
    private const int MinutosValidezQr = 5;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;

    public GenerarQrTurnoCommandHandler(
        IUnitOfWork unitOfWork,
        IQrCodeGeneratorService qrCodeGeneratorService)
    {
        _unitOfWork = unitOfWork;
        _qrCodeGeneratorService = qrCodeGeneratorService;
    }

    public async Task<QrFidelizacionDto> Handle(GenerarQrTurnoCommand request, CancellationToken cancellationToken)
    {
        var turno = await _unitOfWork.Turnos.GetWithDetailsAsync(request.TurnoId, cancellationToken);
        if (turno == null)
        {
            throw new NotFoundException("Turno", request.TurnoId);
        }

        if (turno.Estado == EstadoTurno.Cancelado || turno.Estado == EstadoTurno.Ausente || turno.Estado == EstadoTurno.Bloqueado)
        {
            throw new BusinessRuleException($"No se puede habilitar código QR de estampita para un turno en estado '{turno.Estado}'.");
        }

        // Seguridad anti-fraude (RN-07): Un turno pendiente sin pago aprobado no puede generar QR de fidelización
        var pago = turno.Pagos.FirstOrDefault(p => p.Estado == EstadoPago.Aprobado);
        if (pago == null && turno.Estado == EstadoTurno.Pendiente)
        {
            throw new BusinessRuleException(
                "No se puede habilitar el código QR porque el turno aún se encuentra Pendiente de pago. Confirmá o registrá el pago primero.");
        }

        // Si el turno ya fue Confirmado/EnProceso/Completado por administración pero no tenía registro Pago asociado,
        // registramos el pago aprobado correspondiente para garantizar trazabilidad contable con el QrToken.
        if (pago == null)
        {
            pago = new Pago
            {
                TurnoId = turno.TurnoId,
                Monto = turno.Total,
                Estado = EstadoPago.Aprobado,
                Proveedor = ProveedorPago.Efectivo,
                FechaPago = DateTime.UtcNow,
                ReferenciaExterna = $"TURNO-QR-{turno.TurnoId}-{Guid.NewGuid().ToString()[..6].ToUpper()}"
            };
            await _unitOfWork.Pagos.AddAsync(pago, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        // Marcar el turno como Completado si aún estaba Confirmado o EnProceso
        if (turno.Estado != EstadoTurno.Completado)
        {
            turno.Estado = EstadoTurno.Completado;
            _unitOfWork.Turnos.Update(turno);
        }

        // Cargar pago con su QrToken
        var pagoConQr = await _unitOfWork.Pagos.GetWithQrTokenAsync(pago.PagoId, cancellationToken);
        if (pagoConQr == null)
        {
            throw new NotFoundException("Pago", pago.PagoId);
        }

        // Si ya fue usado el QR, no permitir duplicar estampitas para este turno (One-Time Token)
        if (pagoConQr.QrToken != null && pagoConQr.QrToken.Usado)
        {
            throw new BusinessRuleException(
                $"El turno #{turno.TurnoId} ya tiene su estampita acreditada exitosamente. No se permite generar estampitas duplicadas para el mismo turno.");
        }

        QrToken qrToken;
        bool recienGenerado = false;
        var ahora = DateTime.UtcNow;

        // Reutilizar si ya existe uno activo (no usado y dentro de su ventana estricta de 5 minutos)
        if (pagoConQr.QrToken != null && !pagoConQr.QrToken.Usado && pagoConQr.QrToken.FechaExpiracion > ahora)
        {
            qrToken = pagoConQr.QrToken;
        }
        else
        {
            recienGenerado = true;
            // Expiración estricta de 5 minutos + firma criptográfica HMAC-SHA256 (proyecto.md / RN-07)
            var expiracion = ahora.AddMinutes(MinutosValidezQr);
            var tokenFirmado = _qrCodeGeneratorService.GenerarTokenFirmado(pagoConQr.PagoId, expiracion);

            if (pagoConQr.QrToken != null)
            {
                pagoConQr.QrToken.TokenBase64 = tokenFirmado;
                pagoConQr.QrToken.FechaCreacion = ahora;
                pagoConQr.QrToken.FechaExpiracion = expiracion;
                pagoConQr.QrToken.Usado = false;
                qrToken = pagoConQr.QrToken;
                _unitOfWork.QrTokens.Update(qrToken);
            }
            else
            {
                qrToken = new QrToken
                {
                    PagoId = pagoConQr.PagoId,
                    TokenBase64 = tokenFirmado,
                    FechaCreacion = ahora,
                    FechaExpiracion = expiracion,
                    Usado = false
                };
                pagoConQr.QrToken = qrToken;
                await _unitOfWork.QrTokens.AddAsync(qrToken, cancellationToken);
            }

            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        var contenidoQr = _qrCodeGeneratorService.ConstruirContenidoEscaneable(qrToken.TokenBase64);
        var qrSvg = _qrCodeGeneratorService.GenerarQrSvg(contenidoQr);
        var qrPngDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(contenidoQr);

        var clienteNombre = turno.Usuario != null
            ? $"{turno.Usuario.Nombre} {turno.Usuario.Apellido}".Trim()
            : "Cliente";

        var profesionalNombre = turno.Profesional?.Usuario != null
            ? $"{turno.Profesional.Usuario.Nombre} {turno.Profesional.Usuario.Apellido}".Trim()
            : "Profesional";

        var servicioNombre = turno.TurnoServicios.FirstOrDefault()?.Servicio?.Nombre ?? "Tratamiento Estético";

        // Notificar a Administradores y al Cliente cuando se habilita el QR
        if (recienGenerado)
        {
            var admins = await _unitOfWork.Usuarios.GetByRolAsync(RolUsuario.Administrador, cancellationToken);
            foreach (var admin in admins.Where(a => a.Activo))
            {
                await _unitOfWork.Notificaciones.AddAsync(new Notificacion
                {
                    UsuarioId = admin.UsuarioId,
                    Mensaje = $"QR de fidelización habilitado (5 min) para {clienteNombre} ({servicioNombre} - Turno #{turno.TurnoId}). Escaneá el código desde su perfil para acreditar su corazón.",
                    Tipo = TipoNotificacion.Promocion,
                    Leida = false,
                    Fecha = ahora
                }, cancellationToken);
            }

            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = turno.UsuarioId,
                Mensaje = $"¡Tu código QR de fidelización para {servicioNombre} ya está habilitado por 5 minutos! Abrí 'Mi Tarjeta' y mostralo en recepción para sumar tu corazón.",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = ahora
            }, cancellationToken);

            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return new QrFidelizacionDto
        {
            QrTokenId = qrToken.QrTokenId,
            PagoId = qrToken.PagoId,
            TurnoId = turno.TurnoId,
            ClienteId = turno.UsuarioId,
            ClienteNombre = clienteNombre,
            ServicioNombre = servicioNombre,
            ProfesionalNombre = profesionalNombre,
            FechaTurno = turno.FechaHoraInicio,
            Token = qrToken.TokenBase64,
            QrContenido = contenidoQr,
            QrSvg = qrSvg,
            QrImageDataUri = qrPngDataUri,
            FechaCreacion = qrToken.FechaCreacion,
            FechaExpiracion = qrToken.FechaExpiracion
        };
    }
}
