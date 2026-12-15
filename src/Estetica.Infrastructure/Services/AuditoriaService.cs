using Estetica.Application.Interfaces;
using Estetica.Domain.Entities;
using Estetica.Infrastructure.Data;
using Microsoft.Extensions.Logging;

namespace Estetica.Infrastructure.Services;

public class AuditoriaService : IAuditoriaService
{
    private readonly ApplicationDbContext _context;
    private readonly ILogger<AuditoriaService> _logger;

    public AuditoriaService(ApplicationDbContext context, ILogger<AuditoriaService> logger)
    {
        _context = context;
        _logger = logger;
    }

    public async Task RegistrarEventoAsync(
        string accion,
        string entidad,
        string? entidadId,
        string detalle,
        int? usuarioId = null,
        string? usuarioEmail = null,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var evento = new AuditoriaEvento
            {
                UsuarioId = usuarioId,
                UsuarioEmail = usuarioEmail,
                Accion = accion,
                Entidad = entidad,
                EntidadId = entidadId,
                Detalle = detalle,
                Fecha = DateTime.UtcNow
            };

            await _context.AuditoriaEventos.AddAsync(evento, cancellationToken);
            await _context.SaveChangesAsync(cancellationToken);

            _logger.LogInformation(
                "[AUDITORIA] {Accion} | {Entidad}#{EntidadId} | Usuario: {UsuarioEmail} ({UsuarioId}) | {Detalle}",
                accion, entidad, entidadId ?? "-", usuarioEmail ?? "-", usuarioId, detalle);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "No se pudo persistir el evento de auditoría {Accion} para {Entidad}.", accion, entidad);
        }
    }
}
