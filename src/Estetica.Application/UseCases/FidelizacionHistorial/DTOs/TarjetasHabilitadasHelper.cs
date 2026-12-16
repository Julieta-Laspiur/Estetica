using System.Text.Json;

namespace Estetica.Application.UseCases.FidelizacionHistorial.DTOs;

public static class TarjetasHabilitadasHelper
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    public static List<TarjetaHabilitadaDto> Deserializar(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return new List<TarjetaHabilitadaDto>();
        }

        try
        {
            var list = JsonSerializer.Deserialize<List<TarjetaHabilitadaDto>>(json, JsonOptions);
            return list ?? new List<TarjetaHabilitadaDto>();
        }
        catch
        {
            return new List<TarjetaHabilitadaDto>();
        }
    }

    public static string Serializar(IEnumerable<TarjetaHabilitadaDto> tarjetas)
    {
        return JsonSerializer.Serialize(tarjetas.ToList(), JsonOptions);
    }

    /// <summary>
    /// Encuentra la tarjeta habilitada más adecuada según el tipoTarjetaId explícito o el nombre del servicio realizado.
    /// Si ninguna coincide por categoría, devuelve la tarjeta "Todas" (VIP) o la primera tarjeta habilitada del cliente.
    /// </summary>
    public static TarjetaHabilitadaDto? SeleccionarTarjetaDestino(
        List<TarjetaHabilitadaDto> tarjetas,
        string? tipoTarjetaId = null,
        string? servicioNombre = null)
    {
        if (tarjetas.Count == 0) return null;

        if (!string.IsNullOrWhiteSpace(tipoTarjetaId))
        {
            var exacta = tarjetas.FirstOrDefault(t =>
                t.TipoTarjetaId.Equals(tipoTarjetaId.Trim(), StringComparison.OrdinalIgnoreCase));
            if (exacta != null) return exacta;
        }

        if (!string.IsNullOrWhiteSpace(servicioNombre))
        {
            var s = servicioNombre.ToLowerInvariant();
            string? categoriaBuscada = null;

            if (s.Contains("uña") || s.Contains("manic") || s.Contains("pedic") || s.Contains("semi") || s.Contains("kapping") || s.Contains("esmalte") || s.Contains("esculpida") || s.Contains("soft gel"))
                categoriaBuscada = "Uñas";
            else if (s.Contains("facial") || s.Contains("peeling") || s.Contains("derm") || s.Contains("diamante") || s.Contains("higiene") || s.Contains("limpieza") || s.Contains("radiofrecuencia") || s.Contains("hifu"))
                categoriaBuscada = "Facial";
            else if (s.Contains("masaje") || s.Contains("spa") || s.Contains("piedras") || s.Contains("relaj") || s.Contains("descontracturante") || s.Contains("aromaterapia"))
                categoriaBuscada = "Masajes";
            else if (s.Contains("corporal") || s.Contains("reductor") || s.Contains("drenaje") || s.Contains("linf") || s.Contains("maderoterapia") || s.Contains("presoterapia"))
                categoriaBuscada = "Corporal";
            else if (s.Contains("pestaña") || s.Contains("ceja") || s.Contains("lash") || s.Contains("lifting") || s.Contains("laminado"))
                categoriaBuscada = "Pestañas/Cejas";

            if (categoriaBuscada != null)
            {
                var porCat = tarjetas.FirstOrDefault(t =>
                    t.Categoria.Equals(categoriaBuscada, StringComparison.OrdinalIgnoreCase));
                if (porCat != null) return porCat;
            }
        }

        return tarjetas.FirstOrDefault(t => t.Categoria.Equals("Todas", StringComparison.OrdinalIgnoreCase))
               ?? tarjetas[0];
    }
}
