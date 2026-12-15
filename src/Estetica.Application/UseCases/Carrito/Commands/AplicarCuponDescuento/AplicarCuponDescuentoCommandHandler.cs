using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.Carrito.DTOs;
using MediatR;

namespace Estetica.Application.UseCases.Carrito.Commands.AplicarCuponDescuento;

public class AplicarCuponDescuentoCommandHandler : IRequestHandler<AplicarCuponDescuentoCommand, CuponDescuentoDto>
{
    private readonly IUnitOfWork _unitOfWork;

    public AplicarCuponDescuentoCommandHandler(IUnitOfWork unitOfWork)
    {
        _unitOfWork = unitOfWork;
    }

    public async Task<CuponDescuentoDto> Handle(AplicarCuponDescuentoCommand request, CancellationToken cancellationToken)
    {
        var cupon = await _unitOfWork.Cupones.GetByCodigoValidoAsync(
            request.CodigoCupon, request.UsuarioId, cancellationToken);

        if (cupon == null)
        {
            throw new BusinessRuleException($"El cupón '{request.CodigoCupon}' no es válido, se encuentra vencido o ya fue utilizado.");
        }

        // Si el valor del cupón es <= 100 se interpreta como porcentaje (ej. 20 = 20% OFF);
        // si es > 100 se interpreta como monto fijo en ARS (ej. 5000 = $5.000 OFF).
        bool esPorcentaje = cupon.Descuento > 0m && cupon.Descuento <= 100m;
        decimal montoDescuento = esPorcentaje
            ? Math.Round(request.TotalOriginal * (cupon.Descuento / 100m), 2)
            : Math.Min(request.TotalOriginal, cupon.Descuento);

        var totalConDescuento = Math.Max(0m, request.TotalOriginal - montoDescuento);

        return new CuponDescuentoDto
        {
            Codigo = cupon.Codigo,
            Descuento = montoDescuento,
            TotalOriginal = request.TotalOriginal,
            TotalConDescuento = totalConDescuento,
            Mensaje = esPorcentaje
                ? $"Cupón aplicado con éxito ({cupon.Descuento:0.##}% OFF: -${montoDescuento:N0} ARS)."
                : $"Cupón aplicado con éxito. Descuento: -${montoDescuento:N0} ARS."
        };
    }
}
