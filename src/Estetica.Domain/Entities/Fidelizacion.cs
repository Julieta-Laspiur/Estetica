namespace Estetica.Domain.Entities;

public class Fidelizacion
{
    public int FidelizacionId { get; set; }
    public int UsuarioId { get; set; }
    public int EstampitasActuales { get; set; }
    public DateTime UltimaActualizacion { get; set; } = DateTime.UtcNow;

    /// <summary>
    /// JSON con las tarjetas de membresía habilitadas explícitamente por el Administrador para este cliente.
    /// Si está vacío o nulo, el cliente aún no posee tarjetas habilitadas.
    /// </summary>
    public string? TarjetasHabilitadasJson { get; set; }

    // Relaciones de navegación
    public Usuario Usuario { get; set; } = null!;
}
