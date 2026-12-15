using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrFidelizacion;

public class GenerarQrFidelizacionCommandHandler : IRequestHandler<GenerarQrFidelizacionCommand, QrFidelizacionDto>
{
    private const int MinutosValidezQr = 5;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;

    public GenerarQrFidelizacionCommandHandler(
        IUnitOfWork unitOfWork,
        IQrCodeGeneratorService qrCodeGeneratorService)
    {
        _unitOfWork = unitOfWork;
        _qrCodeGeneratorService = qrCodeGeneratorService;
    }

    public async Task<QrFidelizacionDto> Handle(GenerarQrFidelizacionCommand request, CancellationToken cancellationToken)
    {
        var pago = await _unitOfWork.Pagos.GetWithQrTokenAsync(request.PagoId, cancellationToken);
        if (pago == null)
        {
            throw new NotFoundException("Pago", request.PagoId);
        }

        if (pago.Estado != EstadoPago.Aprobado)
        {
            throw new BusinessRuleException(
                $"No se puede generar un código QR de fidelización para un pago que no esté Aprobado (Estado actual: '{pago.Estado}').");
        }

        // Seguridad anti-fraude (RF-10 / RN-07): Un pago cuyo QR ya fue acreditado no puede volver a emitir otro QR
        if (pago.QrToken != null && pago.QrToken.Usado)
        {
            throw new BusinessRuleException(
                $"El pago #{pago.PagoId} ya tuvo su código QR acreditado anteriormente. No se permite duplicar estampitas para la misma operación.");
        }

        QrToken qrToken;
        var ahora = DateTime.UtcNow;

        // Reutilizar si ya existe uno activo (no usado y dentro de su ventana de 5 minutos)
        if (pago.QrToken != null && !pago.QrToken.Usado && pago.QrToken.FechaExpiracion > ahora)
        {
            qrToken = pago.QrToken;
        }
        else
        {
            // Generar nuevo token firmado HMAC-SHA256 con expiración estricta de 5 minutos
            var expiracion = ahora.AddMinutes(MinutosValidezQr);
            var tokenFirmado = _qrCodeGeneratorService.GenerarTokenFirmado(pago.PagoId, expiracion);

            if (pago.QrToken != null)
            {
                pago.QrToken.TokenBase64 = tokenFirmado;
                pago.QrToken.FechaCreacion = ahora;
                pago.QrToken.FechaExpiracion = expiracion;
                pago.QrToken.Usado = false;
                qrToken = pago.QrToken;
                _unitOfWork.QrTokens.Update(qrToken);
            }
            else
            {
                qrToken = new QrToken
                {
                    PagoId = pago.PagoId,
                    TokenBase64 = tokenFirmado,
                    FechaCreacion = ahora,
                    FechaExpiracion = expiracion,
                    Usado = false
                };
                pago.QrToken = qrToken;
                await _unitOfWork.QrTokens.AddAsync(qrToken, cancellationToken);
            }

            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        var contenidoQr = _qrCodeGeneratorService.ConstruirContenidoEscaneable(qrToken.TokenBase64);
        var qrSvg = _qrCodeGeneratorService.GenerarQrSvg(contenidoQr);
        var qrPngDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(contenidoQr);

        return new QrFidelizacionDto
        {
            QrTokenId = qrToken.QrTokenId,
            PagoId = qrToken.PagoId,
            TurnoId = pago.TurnoId,
            OrdenId = pago.OrdenId,
            Token = qrToken.TokenBase64,
            QrContenido = contenidoQr,
            QrSvg = qrSvg,
            QrImageDataUri = qrPngDataUri,
            FechaCreacion = qrToken.FechaCreacion,
            FechaExpiracion = qrToken.FechaExpiracion
        };
    }
}
