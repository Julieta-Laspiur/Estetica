using Estetica.Application.Interfaces;
using QRCoder;

namespace Estetica.Infrastructure.Services;

public class QrCodeGeneratorService : IQrCodeGeneratorService
{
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
        var qrCodeBytes = pngByteQrCode.GetGraphic(16, drawQuietZones: true);
        var base64 = Convert.ToBase64String(qrCodeBytes);
        return $"data:image/png;base64,{base64}";
    }
}
