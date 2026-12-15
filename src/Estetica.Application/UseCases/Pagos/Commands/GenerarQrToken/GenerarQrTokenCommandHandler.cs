using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.Pagos.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.Pagos.Commands.GenerarQrToken;

public class GenerarQrTokenCommandHandler : IRequestHandler<GenerarQrTokenCommand, QrTokenDto>
{
    private const int MinutosValidezQr = 5;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;

    public GenerarQrTokenCommandHandler(
        IUnitOfWork unitOfWork,
        IQrCodeGeneratorService qrCodeGeneratorService)
    {
        _unitOfWork = unitOfWork;
        _qrCodeGeneratorService = qrCodeGeneratorService;
    }

    public async Task<QrTokenDto> Handle(GenerarQrTokenCommand request, CancellationToken cancellationToken)
    {
        var pago = await _unitOfWork.Pagos.GetWithQrTokenAsync(request.PagoId, cancellationToken);
        if (pago == null)
        {
            throw new NotFoundException("Pago", request.PagoId);
        }

        if (pago.Estado != EstadoPago.Aprobado)
        {
            throw new BusinessRuleException($"No se puede generar un código QR para un pago que no se encuentra Aprobado (Estado actual: '{pago.Estado}').");
        }

        if (pago.QrToken != null && pago.QrToken.Usado)
        {
            throw new BusinessRuleException($"El código QR del pago #{pago.PagoId} ya fue utilizado. Los códigos son de un solo uso.");
        }

        var ahora = DateTime.UtcNow;
        if (pago.QrToken != null && !pago.QrToken.Usado && pago.QrToken.FechaExpiracion > ahora)
        {
            return new QrTokenDto
            {
                QrTokenId = pago.QrToken.QrTokenId,
                PagoId = pago.PagoId,
                TokenBase64 = pago.QrToken.TokenBase64,
                FechaCreacion = pago.QrToken.FechaCreacion,
                FechaExpiracion = pago.QrToken.FechaExpiracion,
                Usado = pago.QrToken.Usado
            };
        }

        var expiracion = ahora.AddMinutes(MinutosValidezQr);
        var tokenFirmado = _qrCodeGeneratorService.GenerarTokenFirmado(pago.PagoId, expiracion);

        QrToken qrToken;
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

        return new QrTokenDto
        {
            QrTokenId = qrToken.QrTokenId,
            PagoId = qrToken.PagoId,
            TokenBase64 = qrToken.TokenBase64,
            FechaCreacion = qrToken.FechaCreacion,
            FechaExpiracion = qrToken.FechaExpiracion,
            Usado = qrToken.Usado
        };
    }
}
