namespace Estetica.Application.Interfaces;

public interface IAuditoriaService
{
    Task RegistrarEventoAsync(
        string accion,
        string entidad,
        string? entidadId,
        string detalle,
        int? usuarioId = null,
        string? usuarioEmail = null,
        CancellationToken cancellationToken = default);
}
