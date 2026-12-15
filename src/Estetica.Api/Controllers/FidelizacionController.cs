using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.AcumularEstampitas;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.CanjearCuponFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.EscanearQrFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrTurno;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.RegistrarHistorialTratamiento;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Application.UseCases.FidelizacionHistorial.Queries.GetMiTarjetaFidelizacion;
using Estetica.Infrastructure.Data;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/v1/[controller]")]
public class FidelizacionController : ControllerBase
{
    private readonly IMediator _mediator;
    private readonly ICurrentUserService _currentUserService;
    private readonly ApplicationDbContext _context;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;

    public FidelizacionController(
        IMediator mediator,
        ICurrentUserService currentUserService,
        ApplicationDbContext context,
        IQrCodeGeneratorService qrCodeGeneratorService)
    {
        _mediator = mediator;
        _currentUserService = currentUserService;
        _context = context;
        _qrCodeGeneratorService = qrCodeGeneratorService;
    }

    /// <summary>
    /// Consultar la tarjeta virtual de fidelización del cliente autenticado (progreso de 1 a 10 estampitas y cupones ganados).
    /// </summary>
    [HttpGet("mi-tarjeta")]
    public async Task<ActionResult<TarjetaFidelizacionDto>> GetMiTarjeta()
    {
        var tarjeta = await _mediator.Send(new GetMiTarjetaFidelizacionQuery(_currentUserService.UsuarioId));
        return Ok(tarjeta);
    }

    /// <summary>
    /// Consultar la tarjeta virtual de un cliente específico por ID (Solo Administrador, Recepcionista y Profesional).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpGet("usuario/{usuarioId:int}")]
    public async Task<ActionResult<TarjetaFidelizacionDto>> GetTarjetaPorUsuario(int usuarioId)
    {
        var tarjeta = await _mediator.Send(new GetMiTarjetaFidelizacionQuery(usuarioId));
        return Ok(tarjeta);
    }

    /// <summary>
    /// Generar el código QR dinámico de fidelización con vigencia estricta de 5 minutos asociado a un pago aprobado.
    /// Retorna tanto el SVG como el Data URI PNG para visualización inmediata en pantalla.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("qr/{pagoId:int}")]
    public async Task<ActionResult<QrFidelizacionDto>> GenerarQrFidelizacion(int pagoId)
    {
        var qrDto = await _mediator.Send(new GenerarQrFidelizacionCommand(pagoId));
        return Ok(qrDto);
    }

    /// <summary>
    /// Habilita el código QR dinámico de estampita tras finalizar la atención del cliente en un turno.
    /// El QR queda disponible en el perfil del cliente (Mis Tarjetas de Fidelidad) para que la administradora lo escanee.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("turno/{turnoId:int}/qr")]
    public async Task<ActionResult<QrFidelizacionDto>> GenerarQrTurno(int turnoId)
    {
        var qrDto = await _mediator.Send(new GenerarQrTurnoCommand(turnoId));
        return Ok(qrDto);
    }

    /// <summary>
    /// Devuelve los códigos QR de fidelización activos (pendientes de escaneo y vigentes) del cliente autenticado,
    /// para mostrarlos en su sección de Tarjetas de Fidelidad y que la administradora los escanee.
    /// </summary>
    [HttpGet("mis-qrs-activos")]
    public async Task<ActionResult<IReadOnlyList<QrFidelizacionDto>>> GetMisQrsActivos(CancellationToken cancellationToken)
    {
        if (!_currentUserService.UsuarioId.HasValue)
        {
            return Ok(Array.Empty<QrFidelizacionDto>());
        }

        var userId = _currentUserService.UsuarioId.Value;
        var ahora = DateTime.UtcNow;

        var tokens = await _context.QrTokens
            .AsNoTracking()
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.Usuario)
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.Profesional!)
                        .ThenInclude(pr => pr.Usuario)
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.TurnoServicios)
                        .ThenInclude(ts => ts.Servicio)
            .Where(q => !q.Usado
                        && q.FechaExpiracion > ahora
                        && q.Pago.Turno != null
                        && q.Pago.Turno.UsuarioId == userId)
            .OrderByDescending(q => q.FechaCreacion)
            .ToListAsync(cancellationToken);

        var resultado = tokens.Select(q =>
        {
            var turno = q.Pago.Turno!;
            var clienteNombre = turno.Usuario != null
                ? $"{turno.Usuario.Nombre} {turno.Usuario.Apellido}".Trim()
                : "Cliente";
            var profesionalNombre = turno.Profesional?.Usuario != null
                ? $"{turno.Profesional.Usuario.Nombre} {turno.Profesional.Usuario.Apellido}".Trim()
                : "Profesional";
            var servicioNombre = turno.TurnoServicios.FirstOrDefault()?.Servicio?.Nombre ?? "Tratamiento Estético";

            return new QrFidelizacionDto
            {
                QrTokenId = q.QrTokenId,
                PagoId = q.PagoId,
                TurnoId = turno.TurnoId,
                ClienteId = turno.UsuarioId,
                ClienteNombre = clienteNombre,
                ServicioNombre = servicioNombre,
                ProfesionalNombre = profesionalNombre,
                FechaTurno = turno.FechaHoraInicio,
                Token = q.TokenBase64,
                QrSvg = _qrCodeGeneratorService.GenerarQrSvg(q.TokenBase64),
                QrImageDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(q.TokenBase64),
                FechaCreacion = q.FechaCreacion,
                FechaExpiracion = q.FechaExpiracion
            };
        }).ToList();

        return Ok(resultado);
    }

    /// <summary>
    /// Lista los QRs de fidelización habilitados por profesionales que están pendientes de ser escaneados por Administración.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpGet("qrs-pendientes")]
    public async Task<ActionResult<IReadOnlyList<QrFidelizacionDto>>> GetQrsPendientes(CancellationToken cancellationToken)
    {
        var ahora = DateTime.UtcNow;

        var tokens = await _context.QrTokens
            .AsNoTracking()
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.Usuario)
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.Profesional!)
                        .ThenInclude(pr => pr.Usuario)
            .Include(q => q.Pago)
                .ThenInclude(p => p.Turno!)
                    .ThenInclude(t => t.TurnoServicios)
                        .ThenInclude(ts => ts.Servicio)
            .Where(q => !q.Usado
                        && q.FechaExpiracion > ahora
                        && q.Pago.Turno != null)
            .OrderByDescending(q => q.FechaCreacion)
            .ToListAsync(cancellationToken);

        var resultado = tokens.Select(q =>
        {
            var turno = q.Pago.Turno!;
            var clienteNombre = turno.Usuario != null
                ? $"{turno.Usuario.Nombre} {turno.Usuario.Apellido}".Trim()
                : "Cliente";
            var profesionalNombre = turno.Profesional?.Usuario != null
                ? $"{turno.Profesional.Usuario.Nombre} {turno.Profesional.Usuario.Apellido}".Trim()
                : "Profesional";
            var servicioNombre = turno.TurnoServicios.FirstOrDefault()?.Servicio?.Nombre ?? "Tratamiento Estético";

            return new QrFidelizacionDto
            {
                QrTokenId = q.QrTokenId,
                PagoId = q.PagoId,
                TurnoId = turno.TurnoId,
                ClienteId = turno.UsuarioId,
                ClienteNombre = clienteNombre,
                ServicioNombre = servicioNombre,
                ProfesionalNombre = profesionalNombre,
                FechaTurno = turno.FechaHoraInicio,
                Token = q.TokenBase64,
                FechaCreacion = q.FechaCreacion,
                FechaExpiracion = q.FechaExpiracion
            };
        }).ToList();

        return Ok(resultado);
    }

    /// <summary>
    /// Escanear el código QR con la cámara para acreditar la estampita digital.
    /// Si alcanza 10 estampitas, la tarjeta se reinicia automáticamente y se emite un cupón de descuento activo.
    /// </summary>
    [HttpPost("escanear-qr")]
    public async Task<ActionResult<ResultadoEscaneoQrDto>> EscanearQr([FromBody] EscanearQrRequest request)
    {
        var resultado = await _mediator.Send(new EscanearQrFidelizacionCommand(request.Token, _currentUserService.UsuarioId));
        return Ok(resultado);
    }

    /// <summary>
    /// Acumular estampitas al cliente manualmente tras completar servicios (Solo Administrador, Recepcionista y Profesional).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("estampitas")]
    public async Task<ActionResult<FidelizacionDto>> AcumularEstampitas([FromBody] AcumularEstampitasCommand command)
    {
        var fidelizacion = await _mediator.Send(command);
        return Ok(fidelizacion);
    }

    /// <summary>
    /// Canjear estampitas acumuladas por un cupón promocional con descuento. Validación anti-IDOR (RNF-03).
    /// </summary>
    [HttpPost("canjear")]
    public async Task<ActionResult<CuponCanjeadoDto>> CanjearCupon([FromBody] CanjearCuponFidelizacionCommand command)
    {
        bool esStaff = _currentUserService.EstaEnRol("Administrador") || _currentUserService.EstaEnRol("Recepcionista");
        if (!esStaff)
        {
            if (!_currentUserService.UsuarioId.HasValue)
            {
                return Unauthorized();
            }

            command = command with { UsuarioId = _currentUserService.UsuarioId.Value };
        }

        var cupon = await _mediator.Send(command);
        return Ok(cupon);
    }

    /// <summary>
    /// Registrar observaciones clínicas posteriores a la atención de un turno (Solo Profesionales y Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador,Profesional")]
    [HttpPost("historial")]
    public async Task<ActionResult<HistorialTratamientoDto>> RegistrarHistorial([FromBody] RegistrarHistorialTratamientoCommand command)
    {
        var historial = await _mediator.Send(command);
        return CreatedAtAction(nameof(RegistrarHistorial), new { id = historial.HistorialId }, historial);
    }
}

public record EscanearQrRequest(string Token);
