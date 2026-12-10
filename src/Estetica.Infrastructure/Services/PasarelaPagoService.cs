using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Estetica.Infrastructure.Services;

public class PasarelaPagoService : IPasarelaPagoService
{
    private static readonly HttpClient _httpClient = new();
    private readonly IConfiguration _configuration;
    private readonly ApplicationDbContext _context;

    public PasarelaPagoService(
        IConfiguration configuration,
        ApplicationDbContext context)
    {
        _configuration = configuration;
        _context = context;
    }

    private async Task<string?> ResolverAccessTokenAsync(CancellationToken cancellationToken)
    {
        var envToken = _configuration["MercadoPago:AccessToken"]?.Trim();
        if (!string.IsNullOrWhiteSpace(envToken) && !envToken.Contains("TU_ACCESS_TOKEN", StringComparison.OrdinalIgnoreCase))
        {
            return envToken;
        }

        // Respaldo: leer el Access Token configurado desde el panel Admin (guardado en PostgreSQL/Neon)
        try
        {
            var config = await _context.ConfiguracionesSistema
                .AsNoTracking()
                .FirstOrDefaultAsync(c => c.ConfiguracionId == 1, cancellationToken);

            if (config != null && !string.IsNullOrWhiteSpace(config.DatosJson))
            {
                using var doc = JsonDocument.Parse(config.DatosJson);
                if (doc.RootElement.TryGetProperty("mercadoPagoAccessToken", out var tokenProp))
                {
                    var dbToken = tokenProp.GetString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(dbToken) && !dbToken.Contains("TU_ACCESS_TOKEN", StringComparison.OrdinalIgnoreCase))
                    {
                        return dbToken;
                    }
                }
            }
        }
        catch
        {
            // Ignorar si la tabla aún no fue inicializada
        }

        return null;
    }

    public async Task<string> CrearPreferenciaPagoAsync(
        decimal monto,
        string descripcion,
        string referenciaExterna,
        CancellationToken cancellationToken = default)
    {
        var accessToken = await ResolverAccessTokenAsync(cancellationToken);

        if (string.IsNullOrWhiteSpace(accessToken))
        {
            throw new BusinessRuleException(
                "Mercado Pago no tiene configurado un Access Token válido en el servidor (variable MercadoPago__AccessToken en Render o panel Configuración).");
        }

        try
        {
            var frontendUrl = (_configuration["MercadoPago:FrontendBaseUrl"] ?? "http://localhost:5173").Trim().TrimEnd('/');
            var webhookUrl = _configuration["MercadoPago:WebhookUrl"]?.Trim();

            var requestPayload = new Dictionary<string, object>
            {
                ["items"] = new[]
                {
                    new
                    {
                        title = descripcion,
                        quantity = 1,
                        currency_id = "ARS",
                        unit_price = Math.Round(monto, 2)
                    }
                },
                ["external_reference"] = referenciaExterna,
                ["back_urls"] = new
                {
                    success = $"{frontendUrl}/?pago_status=approved",
                    failure = $"{frontendUrl}/?pago_status=failure",
                    pending = $"{frontendUrl}/?pago_status=pending"
                }
            };

            // auto_return solo es válido en Mercado Pago si la URL de retorno es HTTPS pública (no localhost)
            if (frontendUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !frontendUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase))
            {
                requestPayload["auto_return"] = "approved";
            }

            // notification_url solo debe enviarse si es una URL HTTPS pública válida
            if (!string.IsNullOrWhiteSpace(webhookUrl)
                && webhookUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                && !webhookUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase))
            {
                requestPayload["notification_url"] = webhookUrl;
            }

            var json = JsonSerializer.Serialize(requestPayload);
            using var requestMessage = new HttpRequestMessage(HttpMethod.Post, "https://api.mercadopago.com/checkout/preferences");
            requestMessage.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            requestMessage.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var response = await _httpClient.SendAsync(requestMessage, cancellationToken);
            var responseJson = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                throw new BusinessRuleException($"Mercado Pago devolvió un error ({(int)response.StatusCode}) al crear la preferencia: {responseJson}");
            }

            using var doc = JsonDocument.Parse(responseJson);
            var esSandbox = accessToken.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase);

            // Con credenciales TEST-... usar sandbox_init_point; con APP_USR-... usar init_point
            if (esSandbox)
            {
                if (doc.RootElement.TryGetProperty("sandbox_init_point", out var sandboxElem) && !string.IsNullOrWhiteSpace(sandboxElem.GetString()))
                {
                    return sandboxElem.GetString()!;
                }
                if (doc.RootElement.TryGetProperty("init_point", out var initFallback) && !string.IsNullOrWhiteSpace(initFallback.GetString()))
                {
                    return initFallback.GetString()!;
                }
            }
            else
            {
                if (doc.RootElement.TryGetProperty("init_point", out var initPointElem) && !string.IsNullOrWhiteSpace(initPointElem.GetString()))
                {
                    return initPointElem.GetString()!;
                }
                if (doc.RootElement.TryGetProperty("sandbox_init_point", out var sandboxFallback) && !string.IsNullOrWhiteSpace(sandboxFallback.GetString()))
                {
                    return sandboxFallback.GetString()!;
                }
            }

            throw new BusinessRuleException("Mercado Pago no devolvió una URL de checkout válida.");
        }
        catch (BusinessRuleException)
        {
            throw;
        }
        catch (Exception ex)
        {
            throw new BusinessRuleException($"Fallo de comunicación con la pasarela de Mercado Pago: {ex.Message}");
        }
    }
}
