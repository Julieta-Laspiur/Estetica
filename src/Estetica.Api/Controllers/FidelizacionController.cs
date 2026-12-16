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
    private readonly IAuditoriaService _auditoria;

    public FidelizacionController(
        IMediator mediator,
        ICurrentUserService currentUserService,
        ApplicationDbContext context,
        IQrCodeGeneratorService qrCodeGeneratorService,
        IAuditoriaService auditoria)
    {
        _mediator = mediator;
        _currentUserService = currentUserService;
        _context = context;
        _qrCodeGeneratorService = qrCodeGeneratorService;
        _auditoria = auditoria;
    }

    private async Task EnsureTarjetasColumnAsync(CancellationToken cancellationToken)
    {
        try
        {
            await _context.Database.ExecuteSqlRawAsync(
                "ALTER TABLE \"Fidelizaciones\" ADD COLUMN IF NOT EXISTS \"TarjetasHabilitadasJson\" text NULL;",
                cancellationToken);
        }
        catch { }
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
    /// Habilita explícitamente una tarjeta de estampitas/membresía para un cliente (Solo Administrador y Recepcionista).
    /// Un cliente recién registrado no posee tarjetas hasta que la administración las habilite.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpPost("usuario/{usuarioId:int}/habilitar-tarjeta")]
    public async Task<ActionResult<TarjetaFidelizacionDto>> HabilitarTarjetaCliente(
        int usuarioId,
        [FromBody] HabilitarTarjetaClienteRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.TipoTarjetaId) || string.IsNullOrWhiteSpace(request.Nombre))
        {
            throw new BusinessRuleException("Debe indicar el tipo y nombre de la tarjeta de membresía a habilitar.");
        }

        await EnsureTarjetasColumnAsync(cancellationToken);

        var usuario = await _context.Usuarios.FirstOrDefaultAsync(u => u.UsuarioId == usuarioId, cancellationToken);
        if (usuario == null)
        {
            throw new NotFoundException("Usuario", usuarioId);
        }

        var fidelizacion = await _context.Fidelizaciones.FirstOrDefaultAsync(f => f.UsuarioId == usuarioId, cancellationToken);
        var tarjetas = TarjetasHabilitadasHelper.Deserializar(fidelizacion?.TarjetasHabilitadasJson);

        var tipoIdLimpio = request.TipoTarjetaId.Trim();
        if (tarjetas.Any(t => t.TipoTarjetaId.Equals(tipoIdLimpio, StringComparison.OrdinalIgnoreCase)))
        {
            throw new BusinessRuleException($"La tarjeta '{request.Nombre}' ya se encuentra habilitada para {usuario.Nombre} {usuario.Apellido}.");
        }

        var nuevaTarjeta = new TarjetaHabilitadaDto
        {
            TipoTarjetaId = tipoIdLimpio,
            Nombre = request.Nombre.Trim(),
            Categoria = string.IsNullOrWhiteSpace(request.Categoria) ? "Todas" : request.Categoria.Trim(),
            Descripcion = request.Descripcion?.Trim(),
            EstampitasRequeridas = Math.Clamp(request.EstampitasRequeridas > 0 ? request.EstampitasRequeridas : 6, 3, 20),
            EstampitasActuales = 0,
            TotalCanjeadas = 0,
            RecompensaTitulo = string.IsNullOrWhiteSpace(request.RecompensaTitulo) ? "Beneficio Exclusivo" : request.RecompensaTitulo.Trim(),
            TipoPremio = string.IsNullOrWhiteSpace(request.TipoPremio) ? "porcentaje" : request.TipoPremio.Trim(),
            ValorPremio = request.ValorPremio > 0 ? request.ValorPremio : 20,
            ValidezDias = request.ValidezDias > 0 ? request.ValidezDias : 45,
            ColorTema = string.IsNullOrWhiteSpace(request.ColorTema) ? "wine" : request.ColorTema.Trim(),
            Icono = string.IsNullOrWhiteSpace(request.Icono) ? "sparkles" : request.Icono.Trim(),
            FechaHabilitacion = DateTime.UtcNow,
            HabilitadaPor = _currentUserService.Email ?? "Administrador"
        };

        tarjetas.Add(nuevaTarjeta);
        var jsonActualizado = TarjetasHabilitadasHelper.Serializar(tarjetas);

        if (fidelizacion == null)
        {
            fidelizacion = new Fidelizacion
            {
                UsuarioId = usuarioId,
                EstampitasActuales = 0,
                UltimaActualizacion = DateTime.UtcNow,
                TarjetasHabilitadasJson = jsonActualizado
            };
            await _context.Fidelizaciones.AddAsync(fidelizacion, cancellationToken);
        }
        else
        {
            fidelizacion.TarjetasHabilitadasJson = jsonActualizado;
            fidelizacion.UltimaActualizacion = DateTime.UtcNow;
            _context.Fidelizaciones.Update(fidelizacion);
        }

        await _context.Notificaciones.AddAsync(new Notificacion
        {
            UsuarioId = usuarioId,
            Mensaje = $"¡Administración habilitó tu tarjeta de fidelidad '{nuevaTarjeta.Nombre}'! Ya podés comenzar a acumular corazones ({nuevaTarjeta.EstampitasRequeridas} para tu premio).",
            Tipo = TipoNotificacion.Promocion,
            Leida = false,
            Fecha = DateTime.UtcNow
        }, cancellationToken);

        await _context.SaveChangesAsync(cancellationToken);

        await _auditoria.RegistrarEventoAsync(
            "TARJETA_FIDELIDAD_HABILITADA",
            "Fidelizacion",
            usuarioId.ToString(),
            $"Se habilitó la tarjeta '{nuevaTarjeta.Nombre}' ({nuevaTarjeta.TipoTarjetaId}) para {usuario.Nombre} {usuario.Apellido}.",
            _currentUserService.UsuarioId,
            _currentUserService.Email,
            cancellationToken);

        var resultado = await _mediator.Send(new GetMiTarjetaFidelizacionQuery(usuarioId), cancellationToken);
        return Ok(resultado);
    }

    /// <summary>
    /// Deshabilita o revoca una tarjeta de fidelidad previamente asignada a un cliente (Solo Administrador y Recepcionista).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpDelete("usuario/{usuarioId:int}/tarjetas/{tipoTarjetaId}")]
    public async Task<ActionResult<TarjetaFidelizacionDto>> DeshabilitarTarjetaCliente(
        int usuarioId,
        string tipoTarjetaId,
        CancellationToken cancellationToken)
    {
        await EnsureTarjetasColumnAsync(cancellationToken);

        var fidelizacion = await _context.Fidelizaciones.FirstOrDefaultAsync(f => f.UsuarioId == usuarioId, cancellationToken);
        if (fidelizacion == null)
        {
            throw new NotFoundException("Fidelizacion", usuarioId);
        }

        var tarjetas = TarjetasHabilitadasHelper.Deserializar(fidelizacion.TarjetasHabilitadasJson);
        var removidas = tarjetas.RemoveAll(t => t.TipoTarjetaId.Equals(tipoTarjetaId.Trim(), StringComparison.OrdinalIgnoreCase));
        if (removidas == 0)
        {
            throw new NotFoundException($"La tarjeta '{tipoTarjetaId}' no se encuentra habilitada para este cliente.");
        }

        fidelizacion.TarjetasHabilitadasJson = TarjetasHabilitadasHelper.Serializar(tarjetas);
        fidelizacion.EstampitasActuales = tarjetas.Sum(t => t.EstampitasActuales);
        fidelizacion.UltimaActualizacion = DateTime.UtcNow;
        _context.Fidelizaciones.Update(fidelizacion);
        await _context.SaveChangesAsync(cancellationToken);

        await _auditoria.RegistrarEventoAsync(
            "TARJETA_FIDELIDAD_DESHABILITADA",
            "Fidelizacion",
            usuarioId.ToString(),
            $"Se deshabilitó la tarjeta '{tipoTarjetaId}' para el cliente #{usuarioId}.",
            _currentUserService.UsuarioId,
            _currentUserService.Email,
            cancellationToken);

        var resultado = await _mediator.Send(new GetMiTarjetaFidelizacionQuery(usuarioId), cancellationToken);
        return Ok(resultado);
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

public record HabilitarTarjetaClienteRequest(
    string TipoTarjetaId,
    string Nombre,
    string Categoria = "Todas",
    string? Descripcion = null,
    int EstampitasRequeridas = 6,
    string RecompensaTitulo = "Beneficio Exclusivo",
    string TipoPremio = "porcentaje",
    decimal ValorPremio = 20,
    int ValidezDias = 45,
    string ColorTema = "wine",
    string Icono = "sparkles"
);
