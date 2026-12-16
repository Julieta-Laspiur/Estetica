namespace Estetica.Application.UseCases.FidelizacionHistorial.DTOs;

public class HistorialTratamientoDto
{
    public int HistorialId { get; set; }
    public int UsuarioId { get; set; }
    public int ProfesionalId { get; set; }
    public string ProfesionalNombre { get; set; } = string.Empty;
    public int? TurnoId { get; set; }
    public string? Observaciones { get; set; }
    public string? Recomendaciones { get; set; }
    public DateTime Fecha { get; set; }
}

public class FidelizacionDto
{
    public int FidelizacionId { get; set; }
    public int UsuarioId { get; set; }
    public int EstampitasActuales { get; set; }
    public DateTime UltimaActualizacion { get; set; }
    public int EstampitasParaSiguientePremio => Math.Max(0, 10 - EstampitasActuales);
}

public class CuponCanjeadoDto
{
    public int CuponId { get; set; }
    public string Codigo { get; set; } = string.Empty;
    public decimal Descuento { get; set; }
    public DateTime FechaExpiracion { get; set; }
    public int EstampitasRestantes { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}

public class QrFidelizacionDto
{
    public int QrTokenId { get; set; }
    public int PagoId { get; set; }
    public int? TurnoId { get; set; }
    public int? OrdenId { get; set; }
    public int? ClienteId { get; set; }
    public string? ClienteNombre { get; set; }
    public string? ServicioNombre { get; set; }
    public string? ProfesionalNombre { get; set; }
    public DateTime? FechaTurno { get; set; }
    public string Token { get; set; } = string.Empty;
    public string QrContenido { get; set; } = string.Empty;
    public string QrSvg { get; set; } = string.Empty;
    public string QrImageDataUri { get; set; } = string.Empty;
    public DateTime FechaCreacion { get; set; }
    public DateTime FechaExpiracion { get; set; }
    public int MinutosValidez => Math.Max(1, (int)Math.Round((FechaExpiracion - FechaCreacion).TotalMinutes));
    public double SegundosRestantes => Math.Max(0, (FechaExpiracion - DateTime.UtcNow).TotalSeconds);
}

public class ResultadoEscaneoQrDto
{
    public bool Exitoso { get; set; }
    public string Mensaje { get; set; } = string.Empty;
    public string ClienteNombre { get; set; } = string.Empty;
    public int EstampitasActuales { get; set; }
    public string Progreso => $"{EstampitasActuales}/10";
    public bool CicloCompletado { get; set; }
    public CuponCanjeadoDto? CuponGenerado { get; set; }
}

public class TarjetaHabilitadaDto
{
    public string TipoTarjetaId { get; set; } = string.Empty;
    public string Nombre { get; set; } = string.Empty;
    public string Categoria { get; set; } = "Todas";
    public string? Descripcion { get; set; }
    public int EstampitasRequeridas { get; set; } = 10;
    public int EstampitasActuales { get; set; }
    public int TotalCanjeadas { get; set; }
    public string RecompensaTitulo { get; set; } = "Cupón 20% OFF";
    public string TipoPremio { get; set; } = "porcentaje";
    public decimal ValorPremio { get; set; } = 20;
    public int ValidezDias { get; set; } = 30;
    public string ColorTema { get; set; } = "wine";
    public string Icono { get; set; } = "sparkles";
    public DateTime FechaHabilitacion { get; set; } = DateTime.UtcNow;
    public string? HabilitadaPor { get; set; }
    public DateTime? UltimaAcreditacion { get; set; }
}

public class TarjetaFidelizacionDto
{
    public int UsuarioId { get; set; }
    public string ClienteNombre { get; set; } = string.Empty;
    public bool TieneTarjetaHabilitada { get; set; }
    public int EstampitasActuales { get; set; }
    public int MetaEstampitas => 10;
    public double PorcentajeProgreso => Math.Clamp((EstampitasActuales / 10.0) * 100, 0, 100);
    public DateTime UltimaActualizacion { get; set; }
    public IReadOnlyList<TarjetaHabilitadaDto> TarjetasHabilitadas { get; set; } = new List<TarjetaHabilitadaDto>();
    public IReadOnlyList<CuponCanjeadoDto> CuponesDisponibles { get; set; } = new List<CuponCanjeadoDto>();
    public IReadOnlyList<HistorialTratamientoDto> HistorialTratamientos { get; set; } = new List<HistorialTratamientoDto>();
}
