namespace Estetica.Domain.Entities;

/// <summary>
/// Bloqueo temporal (soft-lock) de un horario por 5 minutos cuando un cliente lo selecciona
/// en la pantalla de reservas, evitando que dos clientes tomen el mismo horario en simultáneo.
/// </summary>
public class BloqueoHorarioTemporal
{
    public int BloqueoId { get; set; }
    public int ProfesionalId { get; set; }
    public int CabinaId { get; set; }
    public string Fecha { get; set; } = string.Empty; // Formato YYYY-MM-DD
    public string Hora { get; set; } = string.Empty;  // Formato HH:mm
    public string SesionId { get; set; } = string.Empty;
    public int? UsuarioId { get; set; }
    public DateTime FechaCreacion { get; set; } = DateTime.UtcNow;
    public DateTime FechaExpiracion { get; set; } = DateTime.UtcNow.AddMinutes(5);
}
