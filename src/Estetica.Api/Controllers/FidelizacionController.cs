using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.AcumularEstampitas;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.CanjearCuponFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.EscanearQrFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrFidelizacion;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.GenerarQrTurno;
using Estetica.Application.UseCases.FidelizacionHistorial.Commands.RegistrarHistorialTratamiento;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Application.UseCases.FidelizacionHistorial.Queries.GetMiTarjetaFidelizacion;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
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

    private string? ResolverFrontendOrigin()
    {
        var origin = Request.Headers.Origin.ToString()?.Trim();
        if (!string.IsNullOrWhiteSpace(origin) &&
            (origin.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
             origin.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
        {
            return origin.TrimEnd('/');
        }
        return null;
    }

    private void EnriquecerQrConImagen(QrFidelizacionDto dto)
    {
        var contenido = _qrCodeGeneratorService.ConstruirContenidoEscaneable(dto.Token, ResolverFrontendOrigin());
        dto.QrContenido = contenido;
        dto.QrSvg = _qrCodeGeneratorService.GenerarQrSvg(contenido);
        dto.QrImageDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(contenido);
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
        EnriquecerQrConImagen(qrDto);
        return Ok(qrDto);
    }

    /// <summary>
    /// Habilita el código QR dinámico de estampita (5 minutos, firmado HMAC-SHA256) tras finalizar la atención del cliente en un turno.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("turno/{turnoId:int}/qr")]
    public async Task<ActionResult<QrFidelizacionDto>> GenerarQrTurno(int turnoId)
    {
        var qrDto = await _mediator.Send(new GenerarQrTurnoCommand(turnoId));
        EnriquecerQrConImagen(qrDto);
        return Ok(qrDto);
    }

    /// <summary>
    /// RF-10: Genera un código QR dinámico único (5 minutos, firmado HMAC-SHA256) asociado a una Orden de Compra pagada.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpPost("orden/{ordenId:int}/qr")]
    public async Task<ActionResult<QrFidelizacionDto>> GenerarQrOrden(int ordenId, CancellationToken cancellationToken)
    {
        var orden = await _context.OrdenesCompra
            .Include(o => o.Usuario)
            .Include(o => o.Pagos)
            .Include(o => o.Detalles).ThenInclude(d => d.Producto)
            .FirstOrDefaultAsync(o => o.OrdenId == ordenId, cancellationToken);

        if (orden == null)
        {
            throw new NotFoundException("OrdenCompra", ordenId);
        }

        if (orden.Estado == EstadoOrden.Cancelada || orden.Estado == EstadoOrden.Devuelta)
        {
            throw new BusinessRuleException($"No se puede emitir código QR para una orden en estado '{orden.Estado}'.");
        }

        var pago = orden.Pagos.FirstOrDefault(p => p.Estado == EstadoPago.Aprobado);
        if (pago == null && orden.Estado == EstadoOrden.Pendiente)
        {
            throw new BusinessRuleException("La orden aún se encuentra Pendiente de pago. Confirmá el pago antes de generar el código QR.");
        }

        if (pago == null)
        {
            pago = new Pago
            {
                OrdenId = orden.OrdenId,
                Monto = orden.Total,
                Estado = EstadoPago.Aprobado,
                Proveedor = ProveedorPago.Efectivo,
                FechaPago = DateTime.UtcNow,
                ReferenciaExterna = $"ORD-QR-{orden.OrdenId}-{Guid.NewGuid().ToString()[..6].ToUpper()}"
            };
            await _context.Pagos.AddAsync(pago, cancellationToken);
            await _context.SaveChangesAsync(cancellationToken);
        }

        var qrDto = await _mediator.Send(new GenerarQrFidelizacionCommand(pago.PagoId), cancellationToken);
        qrDto.OrdenId = orden.OrdenId;
        qrDto.ClienteId = orden.UsuarioId;
        qrDto.ClienteNombre = orden.Usuario != null ? $"{orden.Usuario.Nombre} {orden.Usuario.Apellido}".Trim() : "Cliente";
        qrDto.ServicioNombre = orden.Detalles.Any()
            ? $"Compra #{orden.OrdenId}: {string.Join(", ", orden.Detalles.Take(2).Select(d => d.Producto?.Nombre ?? $"Producto #{d.ProductoId}"))}"
            : $"Orden de Compra #{orden.OrdenId}";
        qrDto.ProfesionalNombre = "Tienda Online";
        qrDto.FechaTurno = orden.Fecha;
        EnriquecerQrConImagen(qrDto);

        return Ok(qrDto);
    }

    /// <summary>
    /// Devuelve los códigos QR de fidelización activos (pendientes de escaneo y vigentes) del cliente autenticado
    /// tanto de Turnos como de Órdenes de Compra.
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
        var origin = ResolverFrontendOrigin();

        var tokens = await _context.QrTokens
            .AsNoTracking()
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.Profesional!).ThenInclude(pr => pr.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.TurnoServicios).ThenInclude(ts => ts.Servicio)
            .Include(q => q.Pago).ThenInclude(p => p.OrdenCompra!).ThenInclude(o => o.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.OrdenCompra!).ThenInclude(o => o.Detalles).ThenInclude(d => d.Producto)
            .Where(q => !q.Usado
                        && q.FechaExpiracion > ahora
                        && q.Pago.Estado == EstadoPago.Aprobado
                        && ((q.Pago.Turno != null && q.Pago.Turno.UsuarioId == userId) ||
                            (q.Pago.OrdenCompra != null && q.Pago.OrdenCompra.UsuarioId == userId)))
            .OrderByDescending(q => q.FechaCreacion)
            .ToListAsync(cancellationToken);

        var resultado = tokens.Select(q => MapQrTokenDto(q, origin)).ToList();
        return Ok(resultado);
    }

    /// <summary>
    /// Lista los QRs de fidelización activos (turnos y compras) pendientes de escaneo para Administración/Recepción.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpGet("qrs-pendientes")]
    public async Task<ActionResult<IReadOnlyList<QrFidelizacionDto>>> GetQrsPendientes(CancellationToken cancellationToken)
    {
        var ahora = DateTime.UtcNow;
        var origin = ResolverFrontendOrigin();

        var tokens = await _context.QrTokens
            .AsNoTracking()
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.Profesional!).ThenInclude(pr => pr.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.Turno!).ThenInclude(t => t.TurnoServicios).ThenInclude(ts => ts.Servicio)
            .Include(q => q.Pago).ThenInclude(p => p.OrdenCompra!).ThenInclude(o => o.Usuario)
            .Include(q => q.Pago).ThenInclude(p => p.OrdenCompra!).ThenInclude(o => o.Detalles).ThenInclude(d => d.Producto)
            .Where(q => !q.Usado
                        && q.FechaExpiracion > ahora
                        && q.Pago.Estado == EstadoPago.Aprobado
                        && (q.Pago.Turno != null || q.Pago.OrdenCompra != null))
            .OrderByDescending(q => q.FechaCreacion)
            .ToListAsync(cancellationToken);

        var resultado = tokens.Select(q => MapQrTokenDto(q, origin)).ToList();
        return Ok(resultado);
    }

    private QrFidelizacionDto MapQrTokenDto(QrToken q, string? origin)
    {
        var contenido = _qrCodeGeneratorService.ConstruirContenidoEscaneable(q.TokenBase64, origin);
        var turno = q.Pago.Turno;
        var orden = q.Pago.OrdenCompra;

        if (turno != null)
        {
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
                QrContenido = contenido,
                QrSvg = _qrCodeGeneratorService.GenerarQrSvg(contenido),
                QrImageDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(contenido),
                FechaCreacion = q.FechaCreacion,
                FechaExpiracion = q.FechaExpiracion
            };
        }

        var clienteOrdenNombre = orden?.Usuario != null
            ? $"{orden.Usuario.Nombre} {orden.Usuario.Apellido}".Trim()
            : "Cliente";
        var conceptoOrden = orden != null && orden.Detalles.Any()
            ? $"Compra #{orden.OrdenId}: {string.Join(", ", orden.Detalles.Take(2).Select(d => d.Producto?.Nombre ?? $"Producto #{d.ProductoId}"))}"
            : $"Orden de Compra #{orden?.OrdenId ?? q.PagoId}";

        return new QrFidelizacionDto
        {
            QrTokenId = q.QrTokenId,
            PagoId = q.PagoId,
            OrdenId = orden?.OrdenId,
            ClienteId = orden?.UsuarioId,
            ClienteNombre = clienteOrdenNombre,
            ServicioNombre = conceptoOrden,
            ProfesionalNombre = "Tienda Online",
            FechaTurno = orden?.Fecha ?? q.FechaCreacion,
            Token = q.TokenBase64,
            QrContenido = contenido,
            QrSvg = _qrCodeGeneratorService.GenerarQrSvg(contenido),
            QrImageDataUri = _qrCodeGeneratorService.GenerarQrPngDataUri(contenido),
            FechaCreacion = q.FechaCreacion,
            FechaExpiracion = q.FechaExpiracion
        };
    }

    /// <summary>
    /// Escanear el código QR con la cámara (cliente o staff) para acreditar la estampita digital.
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
