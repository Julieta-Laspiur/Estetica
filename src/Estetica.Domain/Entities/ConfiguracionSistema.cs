namespace Estetica.Domain.Entities;

/// <summary>
/// Almacena la configuración global del centro estético (identidad, logos, banners, horarios, políticas)
/// en PostgreSQL para que se sincronice en tiempo real en todos los dispositivos (PC, celulares, tablets).
/// </summary>
public class ConfiguracionSistema
{
    public int ConfiguracionId { get; set; } = 1;
    public string DatosJson { get; set; } = "{}";
    public DateTime UltimaActualizacion { get; set; } = DateTime.UtcNow;
    public string ActualizadoPor { get; set; } = "Administrador";
}
