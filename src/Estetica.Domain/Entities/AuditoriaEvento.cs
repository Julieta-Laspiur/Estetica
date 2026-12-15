namespace Estetica.Domain.Entities;

/// <summary>
/// Registro centralizado e inmutable (solo lectura / append-only) de operaciones críticas del sistema:
/// inicios de sesión, bloqueos de cuenta, transacciones de pago, alteraciones de inventario e historiales estéticos.
/// </summary>
public class AuditoriaEvento
{
    public int AuditoriaId { get; set; }
    public int? UsuarioId { get; set; }
    public string? UsuarioEmail { get; set; }
    public string Accion { get; set; } = string.Empty;
    public string Entidad { get; set; } = string.Empty;
    public string? EntidadId { get; set; }
    public string Detalle { get; set; } = string.Empty;
    public DateTime Fecha { get; set; } = DateTime.UtcNow;
}
