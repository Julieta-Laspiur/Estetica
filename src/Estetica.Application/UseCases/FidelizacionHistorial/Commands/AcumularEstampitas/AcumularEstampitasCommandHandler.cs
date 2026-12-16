using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.FidelizacionHistorial.Commands.AcumularEstampitas;

public class AcumularEstampitasCommandHandler : IRequestHandler<AcumularEstampitasCommand, FidelizacionDto>
{
    private readonly IUnitOfWork _unitOfWork;

    public AcumularEstampitasCommandHandler(IUnitOfWork unitOfWork)
    {
        _unitOfWork = unitOfWork;
    }

    public async Task<FidelizacionDto> Handle(AcumularEstampitasCommand request, CancellationToken cancellationToken)
    {
        if (request.CantidadEstampitas <= 0)
        {
            throw new BusinessRuleException("La cantidad de estampitas a acumular debe ser mayor a cero.");
        }

        var usuario = await _unitOfWork.Usuarios.GetByIdAsync(request.UsuarioId, cancellationToken);
        if (usuario == null)
        {
            throw new NotFoundException("Usuario", request.UsuarioId);
        }

        var fidelizacion = await _unitOfWork.Fidelizaciones.GetByUsuarioIdAsync(request.UsuarioId, cancellationToken);
        var tarjetas = TarjetasHabilitadasHelper.Deserializar(fidelizacion?.TarjetasHabilitadasJson);

        if (fidelizacion == null || tarjetas.Count == 0)
        {
            throw new BusinessRuleException(
                $"El cliente {usuario.Nombre} {usuario.Apellido} aún no tiene ninguna tarjeta de fidelidad habilitada. Habilitale primero una tarjeta desde el panel de Administración.");
        }

        var tarjetaDestino = TarjetasHabilitadasHelper.SeleccionarTarjetaDestino(tarjetas, request.TipoTarjetaId)!;
        var meta = Math.Max(1, tarjetaDestino.EstampitasRequeridas);
        tarjetaDestino.EstampitasActuales += request.CantidadEstampitas;
        tarjetaDestino.UltimaAcreditacion = DateTime.UtcNow;

        if (tarjetaDestino.EstampitasActuales >= meta)
        {
            tarjetaDestino.EstampitasActuales -= meta;
            tarjetaDestino.TotalCanjeadas += 1;

            var codigoCupon = $"PREMIO-{Guid.NewGuid().ToString()[..6].ToUpper()}";
            var validezDias = tarjetaDestino.ValidezDias > 0 ? tarjetaDestino.ValidezDias : 30;
            var descuentoValor = tarjetaDestino.TipoPremio == "servicio_gratis"
                ? 100m
                : (tarjetaDestino.ValorPremio > 0 ? tarjetaDestino.ValorPremio : 20m);

            await _unitOfWork.Cupones.AddAsync(new Cupon
            {
                UsuarioId = request.UsuarioId,
                Codigo = codigoCupon,
                Descuento = descuentoValor,
                Estado = EstadoCupon.Activo,
                FechaExpiracion = DateTime.UtcNow.AddDays(validezDias)
            }, cancellationToken);

            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = request.UsuarioId,
                Mensaje = $"¡Completaste tu tarjeta '{tarjetaDestino.Nombre}'! Ganaste el cupón '{codigoCupon}' ({tarjetaDestino.RecompensaTitulo}).",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }
        else
        {
            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = request.UsuarioId,
                Mensaje = $"¡Sumaste {request.CantidadEstampitas} corazón(es) en '{tarjetaDestino.Nombre}'! Progreso: {tarjetaDestino.EstampitasActuales}/{meta}.",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }

        fidelizacion.TarjetasHabilitadasJson = TarjetasHabilitadasHelper.Serializar(tarjetas);
        fidelizacion.EstampitasActuales = tarjetas.Sum(t => t.EstampitasActuales);
        fidelizacion.UltimaActualizacion = DateTime.UtcNow;
        _unitOfWork.Fidelizaciones.Update(fidelizacion);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return new FidelizacionDto
        {
            FidelizacionId = fidelizacion.FidelizacionId,
            UsuarioId = fidelizacion.UsuarioId,
            EstampitasActuales = fidelizacion.EstampitasActuales,
            UltimaActualizacion = fidelizacion.UltimaActualizacion
        };
    }
}
