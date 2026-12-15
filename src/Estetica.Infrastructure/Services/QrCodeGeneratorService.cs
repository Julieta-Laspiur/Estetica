using System.Security.Cryptography;
using System.Text;
using Estetica.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using QRCoder;

namespace Estetica.Infrastructure.Services;

public class QrCodeGeneratorService : IQrCodeGeneratorService
{
    private const string TokenPrefix = "EST1";
    private readonly byte[] _signingKey;
    private readonly string? _defaultFrontendBaseUrl;

    public QrCodeGeneratorService(IConfiguration configuration)
    {
        var secret = configuration["Qr:Secret"]
            ?? configuration["Jwt:Secret"]
            ?? "SuperSecretKeyForEsteticaApplication2026!WithEnoughBitsForHmacSha256";
        _signingKey = Encoding.UTF8.GetBytes(secret);
        _defaultFrontendBaseUrl = configuration["MercadoPago:FrontendBaseUrl"]?.Trim().TrimEnd('/');
    }

    public string GenerarQrSvg(string contenido)
    {
        using var qrGenerator = new QRCodeGenerator();
        using var qrCodeData = qrGenerator.CreateQrCode(contenido, QRCodeGenerator.ECCLevel.M);
        var svgQrCode = new SvgQRCode(qrCodeData);
        return svgQrCode.GetGraphic(10, "#000000", "#FFFFFF", drawQuietZones: true);
    }

    public string GenerarQrPngDataUri(string contenido)
    {
        using var qrGenerator = new QRCodeGenerator();
        using var qrCodeData = qrGenerator.CreateQrCode(contenido, QRCodeGenerator.ECCLevel.M);
        var pngByteQrCode = new PngByteQRCode(qrCodeData);
        // 20 px por módulo + quiet zone de 4 módulos = lectura inmediata con cámaras móviles y webcams
        var qrCodeBytes = pngByteQrCode.GetGraphic(20, drawQuietZones: true);
        var base64 = Convert.ToBase64String(qrCodeBytes);
        return $"data:image/png;base64,{base64}";
    }

    public string GenerarTokenFirmado(int pagoId, DateTime fechaExpiracionUtc)
    {
        var expUnix = new DateTimeOffset(DateTime.SpecifyKind(fechaExpiracionUtc, DateTimeKind.Utc)).ToUnixTimeSeconds();
        var nonceBytes = RandomNumberGenerator.GetBytes(6);
        var nonce = Convert.ToHexString(nonceBytes);
        var payload = $"{TokenPrefix}.{pagoId}.{expUnix}.{nonce}";
        var signature = CalcularFirmaHex(payload);
        return $"{payload}.{signature}";
    }

    public bool ValidarFirmaToken(string token)
    {
        if (string.IsNullOrWhiteSpace(token)) return false;
        var limpio = token.Trim();

        // Compatibilidad con tokens heredados ya almacenados en BD antes del formato firmado EST1
        if (!limpio.StartsWith($"{TokenPrefix}.", StringComparison.Ordinal))
        {
            return true;
        }

        var parts = limpio.Split('.');
        if (parts.Length != 5) return false;

        if (!int.TryParse(parts[1], out var pagoId) || pagoId <= 0) return false;
        if (!long.TryParse(parts[2], out var expUnix) || expUnix <= 0) return false;

        var payload = $"{parts[0]}.{parts[1]}.{parts[2]}.{parts[3]}";
        var expectedSig = CalcularFirmaHex(payload);
        var providedSig = parts[4];

        var expectedBytes = Encoding.UTF8.GetBytes(expectedSig);
        var providedBytes = Encoding.UTF8.GetBytes(providedSig);
        if (expectedBytes.Length != providedBytes.Length) return false;

        return CryptographicOperations.FixedTimeEquals(expectedBytes, providedBytes);
    }

    public string ConstruirContenidoEscaneable(string token, string? frontendBaseUrl = null)
    {
        var baseUrl = !string.IsNullOrWhiteSpace(frontendBaseUrl)
            ? frontendBaseUrl.Trim().TrimEnd('/')
            : _defaultFrontendBaseUrl;

        // Si tenemos una URL pública HTTPS (o configurada), codificamos URL escaneable con cámara nativa del celular;
        // si no, codificamos el token firmado compacto (escaneo instantáneo en la app).
        if (!string.IsNullOrWhiteSpace(baseUrl) &&
            (baseUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
             baseUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
        {
            return $"{baseUrl}/?qr_token={Uri.EscapeDataString(token)}";
        }

        return token;
    }

    public string ExtraerTokenDeContenidoEscaneado(string contenidoEscaneado)
    {
        if (string.IsNullOrWhiteSpace(contenidoEscaneado)) return string.Empty;
        var raw = contenidoEscaneado.Trim();

        // Caso 1: URL completa escaneada (ej. https://app.com/?qr_token=EST1.12.177... o #qr_token=...)
        if (Uri.TryCreate(raw, UriKind.Absolute, out var uri))
        {
            var query = uri.Query.TrimStart('?');
            if (!string.IsNullOrWhiteSpace(query))
            {
                foreach (var pair in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
                {
                    var kv = pair.Split('=', 2);
                    if (kv.Length == 2 &&
                        (kv[0].Equals("qr_token", StringComparison.OrdinalIgnoreCase) ||
                         kv[0].Equals("token", StringComparison.OrdinalIgnoreCase)))
                    {
                        return Uri.UnescapeDataString(kv[1]).Trim();
                    }
                }
            }
        }

        // Caso 2: Prefijo manual qr_token=...
        var idx = raw.IndexOf("qr_token=", StringComparison.OrdinalIgnoreCase);
        if (idx >= 0)
        {
            var sub = raw[(idx + "qr_token=".Length)..];
            var amp = sub.IndexOf('&');
            return Uri.UnescapeDataString(amp >= 0 ? sub[..amp] : sub).Trim();
        }

        return raw;
    }

    private string CalcularFirmaHex(string payload)
    {
        using var hmac = new HMACSHA256(_signingKey);
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(payload));
        // 16 caracteres hexadecimales (64 bits de MAC) mantienen el QR compacto y criptográficamente íntegro
        return Convert.ToHexString(hash)[..16];
    }
}
