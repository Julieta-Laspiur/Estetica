using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.Turnos.Commands.CambiarEstadoTurno;

public class CambiarEstadoTurnoCommandHandler : IRequestHandler<CambiarEstadoTurnoCommand, bool>
{
    private readonly IUnitOfWork _unitOfWork;

    public CambiarEstadoTurnoCommandHandler(IUnitOfWork unitOfWork)
    {
        _unitOfWork = unitOfWork;
    }

    public async Task<bool> Handle(CambiarEstadoTurnoCommand request, CancellationToken cancellationToken)
    {
        var turno = await _unitOfWork.Turnos.GetByIdAsync(request.TurnoId, cancellationToken);
        if (turno == null)
        {
            throw new NotFoundException("Turno", request.TurnoId);
        }

        turno.Estado = request.NuevoEstado;

        // Nota de seguridad (RF-11 / RN-07): La estampita de fidelización se acredita exclusivamente al escanear el código QR
        // o mediante acreditación explícita en mostrador, evitando duplicaciones al marcar el turno como Completado.

        _unitOfWork.Turnos.Update(turno);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return true;
    }
}
