using System.Text.Json;
using System.Text.Json.Nodes;
using Estetica.Application.Interfaces;
using Estetica.Domain.Entities;
using Estetica.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Controllers;

[ApiController]
[Route("api/v1/configuracion")]
public class ConfiguracionController : ControllerBase
{
    private const int SingletonConfigId = 1;
    private static readonly string[] CamposSensibles =
    [
        "geminiApiKey",
        "mercadoPagoAccessToken",
        "mercadoPagoWebhookSecret"
    ];

    private readonly ApplicationDbContext _context;
    private readonly ICurrentUserService _currentUserService;

    public ConfiguracionController(
        ApplicationDbContext context,
        ICurrentUserService currentUserService)
    {
        _context = context;
        _currentUserService = currentUserService;
    }

    /// <summary>
    /// Obtiene la configuración global de la tienda (logos, identidad, banners, horarios, políticas).
    /// Accesible de forma pública para que todos los dispositivos y celulares muestren el mismo branding.
    /// Los campos sensibles (API Keys / Access Tokens) solo se devuelven a usuarios con rol Administrador.
    /// </summary>
    [AllowAnonymous]
    [HttpGet]
    public async Task<ActionResult<ConfiguracionResponseDto>> GetConfiguracion(CancellationToken cancellationToken)
    {
        var registro = await _context.ConfiguracionesSistema
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.ConfiguracionId == SingletonConfigId, cancellationToken);

        if (registro == null || string.IsNullOrWhiteSpace(registro.DatosJson))
        {
            return Ok(new ConfiguracionResponseDto(
                ExisteEnServidor: false,
                Datos: null,
                UltimaActualizacion: null,
                ActualizadoPor: null
            ));
        }

        JsonNode? jsonNode;
        try
        {
            jsonNode = JsonNode.Parse(registro.DatosJson);
        }
        catch
        {
            return Ok(new ConfiguracionResponseDto(
                ExisteEnServidor: false,
                Datos: null,
                UltimaActualizacion: null,
                ActualizadoPor: null
            ));
        }

        var esAdmin = _currentUserService.EstaEnRol("Administrador");
        if (!esAdmin && jsonNode is JsonObject obj)
        {
            foreach (var campo in CamposSensibles)
            {
                if (obj.ContainsKey(campo))
                {
                    obj[campo] = string.Empty;
                }
            }
        }

        var datosElement = JsonSerializer.Deserialize<JsonElement>(jsonNode?.ToJsonString() ?? "{}");

        return Ok(new ConfiguracionResponseDto(
            ExisteEnServidor: true,
            Datos: datosElement,
            UltimaActualizacion: registro.UltimaActualizacion,
            ActualizadoPor: registro.ActualizadoPor
        ));
    }

    /// <summary>
    /// Guarda o actualiza la configuración global (logos, nombre, banners, horarios, políticas, etc.) en PostgreSQL.
    /// Solo disponible para Administradores.
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPut]
    public async Task<ActionResult<ConfiguracionResponseDto>> GuardarConfiguracion(
        [FromBody] GuardarConfiguracionRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Datos.ValueKind != JsonValueKind.Object)
        {
            return BadRequest(new { message = "Los datos de configuración deben ser un objeto JSON válido." });
        }

        var actualizadoPor = string.IsNullOrWhiteSpace(request.ActualizadoPor)
            ? (_currentUserService.Email ?? "Administrador")
            : request.ActualizadoPor.Trim();

        var ahora = DateTime.UtcNow;
        var rawJson = request.Datos.GetRawText();

        var existente = await _context.ConfiguracionesSistema
            .FirstOrDefaultAsync(c => c.ConfiguracionId == SingletonConfigId, cancellationToken);

        if (existente == null)
        {
            existente = new ConfiguracionSistema
            {
                ConfiguracionId = SingletonConfigId,
                DatosJson = rawJson,
                UltimaActualizacion = ahora,
                ActualizadoPor = actualizadoPor
            };
            await _context.ConfiguracionesSistema.AddAsync(existente, cancellationToken);
        }
        else
        {
            existente.DatosJson = rawJson;
            existente.UltimaActualizacion = ahora;
            existente.ActualizadoPor = actualizadoPor;
        }

        await _context.SaveChangesAsync(cancellationToken);

        return Ok(new ConfiguracionResponseDto(
            ExisteEnServidor: true,
            Datos: request.Datos,
            UltimaActualizacion: existente.UltimaActualizacion,
            ActualizadoPor: existente.ActualizadoPor
        ));
    }

    /// <summary>
    /// Restaura la configuración del servidor a los valores por defecto eliminando el registro personalizado.
    /// Solo disponible para Administradores.
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpDelete]
    public async Task<IActionResult> RestaurarConfiguracion(CancellationToken cancellationToken)
    {
        var existente = await _context.ConfiguracionesSistema
            .FirstOrDefaultAsync(c => c.ConfiguracionId == SingletonConfigId, cancellationToken);

        if (existente != null)
        {
            _context.ConfiguracionesSistema.Remove(existente);
            await _context.SaveChangesAsync(cancellationToken);
        }

        return NoContent();
    }
}

public record GuardarConfiguracionRequest(JsonElement Datos, string? ActualizadoPor = null);

public record ConfiguracionResponseDto(
    bool ExisteEnServidor,
    JsonElement? Datos,
    DateTime? UltimaActualizacion,
    string? ActualizadoPor
);
