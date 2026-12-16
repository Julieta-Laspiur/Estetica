using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.FidelizacionHistorial.DTOs;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;

namespace Estetica.Application.UseCases.FidelizacionHistorial.Commands.EscanearQrFidelizacion;

public class EscanearQrFidelizacionCommandHandler : IRequestHandler<EscanearQrFidelizacionCommand, ResultadoEscaneoQrDto>
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IQrCodeGeneratorService _qrCodeGeneratorService;
    private readonly IAuditoriaService _auditoria;

    public EscanearQrFidelizacionCommandHandler(
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IQrCodeGeneratorService qrCodeGeneratorService,
        IAuditoriaService auditoria)
    {
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _qrCodeGeneratorService = qrCodeGeneratorService;
        _auditoria = auditoria;
    }

    public async Task<ResultadoEscaneoQrDto> Handle(EscanearQrFidelizacionCommand request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Token))
        {
            throw new BusinessRuleException("El token del código QR no puede estar vacío.");
        }

        var tokenLimpio = _qrCodeGeneratorService.ExtraerTokenDeContenidoEscaneado(request.Token);
        if (string.IsNullOrWhiteSpace(tokenLimpio))
        {
            throw new BusinessRuleException("El código QR escaneado no contiene un token de fidelización válido.");
        }

        if (!_qrCodeGeneratorService.ValidarFirmaToken(tokenLimpio))
        {
            throw new BusinessRuleException("Firma criptográfica inválida. El código QR fue adulterado o no fue emitido por este centro estético.");
        }

        var qrToken = await _unitOfWork.QrTokens.GetByTokenAsync(tokenLimpio, cancellationToken);
        if (qrToken == null)
        {
            throw new NotFoundException("Código QR de fidelización no encontrado o no emitido por este centro.");
        }

        if (qrToken.Usado)
        {
            throw new BusinessRuleException("Este código QR ya fue utilizado anteriormente. Los códigos son de uso único (One-Time Token).");
        }

        if (DateTime.UtcNow > qrToken.FechaExpiracion)
        {
            throw new BusinessRuleException(
                $"El código QR ha expirado (ventana estricta de 5 minutos). Solicitá generar uno nuevo (expiró a las {qrToken.FechaExpiracion:HH:mm:ss} UTC).");
        }

        if (qrToken.Pago == null || qrToken.Pago.Estado != EstadoPago.Aprobado)
        {
            throw new BusinessRuleException(
                "No se puede acreditar la estampita porque el pago asociado a este código QR no se encuentra Aprobado.");
        }

        int usuarioId = 0;
        string? servicioNombre = null;
        if (qrToken.Pago.TurnoId.HasValue)
        {
            var turno = await _unitOfWork.Turnos.GetWithDetailsAsync(qrToken.Pago.TurnoId.Value, cancellationToken);
            if (turno != null)
            {
                usuarioId = turno.UsuarioId;
                servicioNombre = turno.TurnoServicios.FirstOrDefault()?.Servicio?.Nombre;
            }
        }
        else if (qrToken.Pago.OrdenId.HasValue)
        {
            var orden = await _unitOfWork.OrdenesCompra.GetByIdAsync(qrToken.Pago.OrdenId.Value, cancellationToken);
            if (orden != null)
            {
                usuarioId = orden.UsuarioId;
            }
        }

        if (usuarioId == 0)
        {
            usuarioId = request.UsuarioId ?? _currentUserService.UsuarioId ?? 0;
        }

        if (usuarioId == 0)
        {
            throw new BusinessRuleException(
                "No se pudo determinar el cliente beneficiario para acreditar la estampita de fidelización.");
        }

        bool esStaff = _currentUserService.EstaEnRol("Administrador") ||
                       _currentUserService.EstaEnRol("Recepcionista") ||
                       _currentUserService.EstaEnRol("Profesional");
        if (!esStaff && _currentUserService.UsuarioId.HasValue && _currentUserService.UsuarioId.Value != usuarioId)
        {
            throw new BusinessRuleException(
                "Las estampitas son personales e intransferibles. Este código QR pertenece a otra cuenta de cliente.");
        }

        var usuario = await _unitOfWork.Usuarios.GetByIdAsync(usuarioId, cancellationToken);
        if (usuario == null)
        {
            throw new NotFoundException("Usuario", usuarioId);
        }

        // Regla de negocio: El cliente debe tener al menos una tarjeta de fidelidad habilitada por el Administrador
        var fidelizacion = await _unitOfWork.Fidelizaciones.GetByUsuarioIdAsync(usuarioId, cancellationToken);
        var tarjetasHabilitadas = TarjetasHabilitadasHelper.Deserializar(fidelizacion?.TarjetasHabilitadasJson);

        if (tarjetasHabilitadas.Count == 0)
        {
            throw new BusinessRuleException(
                $"El cliente {usuario.Nombre} {usuario.Apellido} todavía no tiene una tarjeta de fidelidad habilitada. El administrador debe habilitarle primero su tarjeta desde Programa de Fidelización.");
        }

        // Marcar el QR como usado (One-Time Token)
        qrToken.Usado = true;
        _unitOfWork.QrTokens.Update(qrToken);

        var tarjetaDestino = TarjetasHabilitadasHelper.SeleccionarTarjetaDestino(tarjetasHabilitadas, servicioNombre: servicioNombre)!;
        var metaEstampitas = Math.Max(1, tarjetaDestino.EstampitasRequeridas);

        tarjetaDestino.EstampitasActuales += 1;
        tarjetaDestino.UltimaAcreditacion = DateTime.UtcNow;

        bool cicloCompletado = false;
        CuponCanjeadoDto? cuponDto = null;

        if (tarjetaDestino.EstampitasActuales >= metaEstampitas)
        {
            cicloCompletado = true;
            tarjetaDestino.EstampitasActuales -= metaEstampitas;
            tarjetaDestino.TotalCanjeadas += 1;

            var codigoCupon = $"PREMIO-{Guid.NewGuid().ToString()[..6].ToUpper()}";
            var validezDias = tarjetaDestino.ValidezDias > 0 ? tarjetaDestino.ValidezDias : 30;
            var fechaExpiracion = DateTime.UtcNow.AddDays(validezDias);
            var descuentoValor = tarjetaDestino.TipoPremio == "servicio_gratis"
                ? 100m
                : (tarjetaDestino.ValorPremio > 0 ? tarjetaDestino.ValorPremio : 20m);

            var cupon = new Cupon
            {
                UsuarioId = usuarioId,
                Codigo = codigoCupon,
                Descuento = descuentoValor,
                Estado = EstadoCupon.Activo,
                FechaExpiracion = fechaExpiracion
            };

            await _unitOfWork.Cupones.AddAsync(cupon, cancellationToken);

            cuponDto = new CuponCanjeadoDto
            {
                CuponId = cupon.CuponId,
                Codigo = cupon.Codigo,
                Descuento = cupon.Descuento,
                FechaExpiracion = cupon.FechaExpiracion,
                EstampitasRestantes = tarjetaDestino.EstampitasActuales,
                Mensaje = $"¡Felicitaciones! Completaste '{tarjetaDestino.Nombre}' ({metaEstampitas} estampitas). Cupón generado: '{codigoCupon}' ({tarjetaDestino.RecompensaTitulo})."
            };

            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = usuarioId,
                Mensaje = $"¡Completaste tu tarjeta '{tarjetaDestino.Nombre}'! Se generó automáticamente tu cupón '{codigoCupon}' ({tarjetaDestino.RecompensaTitulo}).",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }
        else
        {
            await _unitOfWork.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = usuarioId,
                Mensaje = $"¡Sumaste 1 corazón en '{tarjetaDestino.Nombre}'! Progreso actual: {tarjetaDestino.EstampitasActuales}/{metaEstampitas}.",
                Tipo = TipoNotificacion.Promocion,
                Leida = false,
                Fecha = DateTime.UtcNow
            }, cancellationToken);
        }

        fidelizacion!.TarjetasHabilitadasJson = TarjetasHabilitadasHelper.Serializar(tarjetasHabilitadas);
        fidelizacion.EstampitasActuales = tarjetasHabilitadas.Sum(t => t.EstampitasActuales);
        fidelizacion.UltimaActualizacion = DateTime.UtcNow;

        _unitOfWork.Fidelizaciones.Update(fidelizacion);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await _auditoria.RegistrarEventoAsync(
            "QR_ESTAMPITA_ACREDITADA",
            "QrToken",
            qrToken.QrTokenId.ToString(),
            $"Estampita acreditada al cliente #{usuarioId} ({usuario.Nombre} {usuario.Apellido}) en tarjeta '{tarjetaDestino.Nombre}' desde Pago #{qrToken.PagoId}. Progreso: {tarjetaDestino.EstampitasActuales}/{metaEstampitas}.",
            _currentUserService.UsuarioId,
            _currentUserService.Email,
            cancellationToken);

        return new ResultadoEscaneoQrDto
        {
            Exitoso = true,
            ClienteNombre = $"{usuario.Nombre} {usuario.Apellido}".Trim(),
            EstampitasActuales = tarjetaDestino.EstampitasActuales,
            CicloCompletado = cicloCompletado,
            CuponGenerado = cuponDto,
            Mensaje = cicloCompletado
                ? $"¡Felicitaciones! {usuario.Nombre} {usuario.Apellido} completó '{tarjetaDestino.Nombre}' ({metaEstampitas}/{metaEstampitas}) y ganó el cupón '{cuponDto?.Codigo}'. Tarjeta reiniciada a {tarjetaDestino.EstampitasActuales}/{metaEstampitas}."
                : $"¡Estampita acreditada en '{tarjetaDestino.Nombre}' para {usuario.Nombre} {usuario.Apellido}! Progreso actual: {tarjetaDestino.EstampitasActuales}/{metaEstampitas}."
        };
    }
}
