using Estetica.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Controllers;

/// <summary>
/// Consulta de solo lectura sobre la tabla inmutable AuditoriaEventos (Solo Administrador).
/// No expone endpoints de modificación ni eliminación para garantizar la integridad de los registros.
/// </summary>
[Authorize(Roles = "Administrador")]
[ApiController]
[Route("api/v1/[controller]")]
public class AuditoriaController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public AuditoriaController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    public async Task<IActionResult> GetEventos(
        [FromQuery] string? accion = null,
        [FromQuery] string? entidad = null,
        [FromQuery] int limite = 100,
        CancellationToken cancellationToken = default)
    {
        var max = Math.Clamp(limite, 1, 500);
        var query = _context.AuditoriaEventos.AsNoTracking().AsQueryable();

        if (!string.IsNullOrWhiteSpace(accion))
        {
            var a = accion.Trim().ToUpperInvariant();
            query = query.Where(e => e.Accion.ToUpper() == a);
        }

        if (!string.IsNullOrWhiteSpace(entidad))
        {
            var ent = entidad.Trim().ToLowerInvariant();
            query = query.Where(e => e.Entidad.ToLower() == ent);
        }

        var eventos = await query
            .OrderByDescending(e => e.Fecha)
            .Take(max)
            .ToListAsync(cancellationToken);

        return Ok(eventos);
    }
}
