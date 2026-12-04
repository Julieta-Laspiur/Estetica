using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.DiagnosticoIA.Commands.ConsultarAsistenteIA;
using Estetica.Application.UseCases.DiagnosticoIA.Commands.RegistrarDiagnosticoPiel;
using Estetica.Application.UseCases.DiagnosticoIA.DTOs;
using Estetica.Application.UseCases.DiagnosticoIA.Queries.GenerarRecomendacionPersonalizada;
using Estetica.Application.UseCases.DiagnosticoIA.Queries.GetHistorialConversaciones;
using Estetica.Domain.Enums;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Estetica.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/v1/[controller]")]
public class DiagnosticoIAController : ControllerBase
{
    private readonly IMediator _mediator;
    private readonly ICurrentUserService _currentUserService;
    private readonly IIAService _iaService;

    public DiagnosticoIAController(
        IMediator mediator,
        ICurrentUserService currentUserService,
        IIAService iaService)
    {
        _mediator = mediator;
        _currentUserService = currentUserService;
        _iaService = iaService;
    }

    /// <summary>
    /// Registrar el resultado del análisis dermatológico y alérgenos de un cliente.
    /// </summary>
    [HttpPost("diagnostico")]
    public async Task<ActionResult<DiagnosticoPielDto>> RegistrarDiagnostico([FromBody] RegistrarDiagnosticoRequest request)
    {
        int usuarioId = request.UsuarioId.HasValue && (_currentUserService.EstaEnRol("Administrador") || _currentUserService.EstaEnRol("Recepcionista") || _currentUserService.EstaEnRol("Profesional"))
            ? request.UsuarioId.Value
            : _currentUserService.UsuarioId ?? throw new UnauthorizedAccessException("Usuario no autenticado.");

        var command = new RegistrarDiagnosticoPielCommand(usuarioId, request.TipoPiel, request.Resultado, request.Alergias);
        var diagnostico = await _mediator.Send(command);
        return CreatedAtAction(nameof(RegistrarDiagnostico), new { id = diagnostico.DiagnosticoId }, diagnostico);
    }

    /// <summary>
    /// HU-12: Enviar una consulta al Chatbot Inteligente 24/7 (Arquitectura RAG acoplada a Gemini / Fallback local).
    /// El asistente evalúa el tipo de piel, catálogo de tratamientos, stock real disponible y guardrails médicos.
    /// </summary>
    [AllowAnonymous]
    [HttpPost("consultar-asistente")]
    public async Task<ActionResult<ConversacionIADto>> ConsultarAsistente([FromBody] ConsultarAsistenteRequest request)
    {
        int? usuarioId = _currentUserService.UsuarioId ?? request.UsuarioId;
        if (request.UsuarioId.HasValue && (_currentUserService.EstaEnRol("Administrador") || _currentUserService.EstaEnRol("Recepcionista") || _currentUserService.EstaEnRol("Profesional")))
        {
            usuarioId = request.UsuarioId.Value;
        }

        var command = new ConsultarAsistenteIACommand(usuarioId, request.Pregunta, request.ApiKey, request.Modelo);
        var conversacion = await _mediator.Send(command);
        return Ok(conversacion);
    }

    /// <summary>
    /// HU-12: Probar conectividad en vivo con Google Gemini y validar la latencia y activación de guardrails (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPost("test-gemini")]
    public async Task<ActionResult<GeminiTestResultDto>> TestGemini([FromBody] TestGeminiRequest request)
    {
        var resultado = await _iaService.TestConexionGeminiAsync(request.ApiKey, request.Modelo);
        return Ok(resultado);
    }

    /// <summary>
    /// HU-12: Consultar estado de configuración de Gemini en el servidor.
    /// </summary>
    [AllowAnonymous]
    [HttpGet("estado-gemini")]
    public async Task<ActionResult<GeminiEstadoDto>> GetEstadoGemini()
    {
        var test = await _iaService.TestConexionGeminiAsync();
        return Ok(new GeminiEstadoDto(
            Configurado: test.Conectado,
            Modelo: test.Modelo,
            Mensaje: test.Mensaje,
            GuardrailsActivos: true
        ));
    }

    /// <summary>
    /// HU-12: Consultar el historial de preguntas y respuestas del asistente conversacional del cliente autenticado.
    /// </summary>
    [HttpGet("conversaciones")]
    public async Task<ActionResult<IReadOnlyList<ConversacionIADto>>> GetHistorialConversaciones([FromQuery] int limite = 50, [FromQuery] int? usuarioId = null)
    {
        int? targetUserId = _currentUserService.UsuarioId ?? usuarioId;
        if (usuarioId.HasValue && (_currentUserService.EstaEnRol("Administrador") || _currentUserService.EstaEnRol("Recepcionista") || _currentUserService.EstaEnRol("Profesional")))
        {
            targetUserId = usuarioId.Value;
        }

        if (!targetUserId.HasValue)
        {
            return Ok(Array.Empty<ConversacionIADto>());
        }

        var historial = await _mediator.Send(new GetHistorialConversacionesQuery(targetUserId.Value, limite));
        return Ok(historial);
    }

    /// <summary>
    /// HU-11: Obtener sugerencias automáticas de productos según biotipo cutáneo, alergias e historial de compras del usuario autenticado.
    /// </summary>
    [HttpGet("recomendacion")]
    public async Task<ActionResult<RecomendacionPersonalizadaDto>> GenerarMiRecomendacion()
    {
        if (!_currentUserService.UsuarioId.HasValue)
        {
            return Unauthorized();
        }

        var recomendacion = await _mediator.Send(new GenerarRecomendacionPersonalizadaQuery(_currentUserService.UsuarioId.Value));
        return Ok(recomendacion);
    }

    /// <summary>
    /// HU-11: Obtener recomendación personalizada de un cliente específico por ID (Solo Administrador, Recepcionista y Profesional).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpGet("recomendacion/{usuarioId:int}")]
    public async Task<ActionResult<RecomendacionPersonalizadaDto>> GenerarRecomendacionPorUsuario(int usuarioId)
    {
        var recomendacion = await _mediator.Send(new GenerarRecomendacionPersonalizadaQuery(usuarioId));
        return Ok(recomendacion);
    }
}

public record RegistrarDiagnosticoRequest(TipoPielEnum TipoPiel, string Resultado, string? Alergias = null, int? UsuarioId = null);
public record ConsultarAsistenteRequest(string Pregunta, int? UsuarioId = null, string? ApiKey = null, string? Modelo = null);
public record TestGeminiRequest(string? ApiKey = null, string? Modelo = null);
public record GeminiEstadoDto(bool Configurado, string Modelo, string Mensaje, bool GuardrailsActivos);
