namespace Estetica.Application.Interfaces;

public interface IQrCodeGeneratorService
{
    /// <summary>
    /// Genera la representación gráfica del código QR en formato SVG de alto contraste con zona silenciosa reglamentaria.
    /// </summary>
    string GenerarQrSvg(string contenido);

    /// <summary>
    /// Genera el código QR como un Data URI PNG de alta nitidez listo para img HTML / React (data:image/png;base64,...).
    /// </summary>
    string GenerarQrPngDataUri(string contenido);

    /// <summary>
    /// Genera un token criptográfico compacto firmado con HMAC-SHA256 ligado al pago y marca de tiempo de expiración (One-Time Token).
    /// </summary>
    string GenerarTokenFirmado(int pagoId, DateTime fechaExpiracionUtc);

    /// <summary>
    /// Valida la firma criptográfica HMAC-SHA256 y la estructura de un token QR firmado.
    /// </summary>
    bool ValidarFirmaToken(string token);

    /// <summary>
    /// Construye el contenido final codificado dentro del código QR (URL escaneable con cámara nativa + app, o token directo).
    /// </summary>
    string ConstruirContenidoEscaneable(string token, string? frontendBaseUrl = null);

    /// <summary>
    /// Extrae el token QR limpio a partir del texto crudo leído por una cámara (acepta URL completa con ?qr_token= o token directo).
    /// </summary>
    string ExtraerTokenDeContenidoEscaneado(string contenidoEscaneado);
}
