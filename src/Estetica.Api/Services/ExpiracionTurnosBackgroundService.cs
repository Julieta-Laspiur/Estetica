using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using Estetica.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Services;

/// <summary>
/// Servicio en segundo plano (HU-03 / RN-04) que libera automáticamente turnos pendientes
/// de pago online (Mercado Pago) que superaron los 10 minutos sin acreditación.
/// Respeta turnos presenciales (Efectivo/Transferencia) que aún no iniciaron pasarela online.
/// </summary>
public sealed class ExpiracionTurnosBackgroundService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<ExpiracionTurnosBackgroundService> _logger;

    public ExpiracionTurnosBackgroundService(
        IServiceScopeFactory scopeFactory,
        ILogger<ExpiracionTurnosBackgroundService> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken);
                await ExpirarTurnosMercadoPagoVencidosAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Error en el ciclo de expiración automática de turnos pendientes.");
            }
        }
    }

    private async Task ExpirarTurnosMercadoPagoVencidosAsync(CancellationToken cancellationToken)
    {
        using var scope = _scopeFactory.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        var limite = DateTime.UtcNow.AddMinutes(-10);
        var ahora = DateTime.UtcNow;

        var turnosVencidos = await context.Turnos
            .Include(t => t.Pagos)
            .Where(t => t.Estado == EstadoTurno.Pendiente
                        && t.FechaCreacion <= limite
                        && t.Pagos.Any(p => p.Proveedor == ProveedorPago.MercadoPago && p.Estado == EstadoPago.Pendiente)
                        && !t.Pagos.Any(p => p.Estado == EstadoPago.Aprobado))
            .ToListAsync(cancellationToken);

        if (turnosVencidos.Count == 0) return;

        foreach (var turno in turnosVencidos)
        {
            turno.Estado = EstadoTurno.Cancelado;
            turno.Motivo = "Expirado automáticamente tras 10 minutos sin confirmación de pago en Mercado Pago (HU-03).";

            foreach (var pagoPend in turno.Pagos.Where(p => p.Estado == EstadoPago.Pendiente))
            {
                pagoPend.Estado = EstadoPago.Cancelado;
            }

            await context.Notificaciones.AddAsync(new Notificacion
            {
                UsuarioId = turno.UsuarioId,
                Mensaje = $"Tu reserva para el {turno.FechaHoraInicio:dd/MM/yyyy HH:mm} expiró automáticamente al superar los 10 minutos sin completarse el pago online.",
                Tipo = TipoNotificacion.Sistema,
                Leida = false,
                Fecha = ahora
            }, cancellationToken);
        }

        await context.SaveChangesAsync(cancellationToken);
        _logger.LogInformation("ExpiracionTurnosBackgroundService liberó {Count} turno(s) vencido(s) de Mercado Pago.", turnosVencidos.Count);
    }
}
