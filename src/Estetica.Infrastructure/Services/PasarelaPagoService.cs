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
    private const string DummyDefaultToken = "TEST-4882199042940822-110309-88065fbd7e4ba398246bc6ce1ba395f1-33924701";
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

    private sealed record MpConfigResuelta(
        string? AccessToken,
        bool UseSandbox,
        string? WebhookUrl,
        string FrontendBaseUrl);

    private static bool EsTokenPlaceholderOInvalido(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return true;
        var t = token.Trim();
        return t.Contains("TU_ACCESS_TOKEN", StringComparison.OrdinalIgnoreCase)
               || t.Equals(DummyDefaultToken, StringComparison.OrdinalIgnoreCase);
    }

    private async Task<MpConfigResuelta> ResolverConfiguracionAsync(string? frontendBaseUrlOverride, CancellationToken cancellationToken)
    {
        string? accessToken = null;
        bool? useSandbox = null;
        string? webhookUrl = null;

        // 1. Intentar leer desde ConfiguracionesSistema en PostgreSQL (panel Admin)
        string? dbToken = null;
        string? dbModo = null;
        string? dbWebhookUrl = null;
        try
        {
            var config = await _context.ConfiguracionesSistema
                .AsNoTracking()
                .FirstOrDefaultAsync(c => c.ConfiguracionId == 1, cancellationToken);

            if (config != null && !string.IsNullOrWhiteSpace(config.DatosJson))
            {
                using var doc = JsonDocument.Parse(config.DatosJson);
                if (doc.RootElement.TryGetProperty("mercadoPagoAccessToken", out var tokenProp))
                    dbToken = tokenProp.GetString()?.Trim();
                if (doc.RootElement.TryGetProperty("mercadoPagoModo", out var modoProp))
                    dbModo = modoProp.GetString()?.Trim();
                if (doc.RootElement.TryGetProperty("mercadoPagoWebhookUrl", out var whProp))
                    dbWebhookUrl = whProp.GetString()?.Trim();
            }
        }
        catch
        {
            // Ignorar si la tabla aún no fue inicializada
        }

        // 2. Prioridad de Access Token: Config/Env (appsettings.Local.json / Render) -> Panel Admin en BD
        var envToken = _configuration["MercadoPago:AccessToken"]?.Trim();
        if (!EsTokenPlaceholderOInvalido(envToken))
        {
            accessToken = envToken;
        }
        else if (!EsTokenPlaceholderOInvalido(dbToken))
        {
            accessToken = dbToken;
        }

        // 3. Modo Sandbox vs Producción
        var envUseSandboxStr = _configuration["MercadoPago:UseSandbox"];
        if (bool.TryParse(envUseSandboxStr, out var envUseSandbox))
        {
            useSandbox = envUseSandbox;
        }
        else if (!string.IsNullOrWhiteSpace(dbModo))
        {
            useSandbox = dbModo.Equals("sandbox", StringComparison.OrdinalIgnoreCase);
        }

        var esSandbox = useSandbox ?? (accessToken?.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase) ?? false);

        // 4. Webhook URL (prioridad: appsettings / env -> BD)
        var envWebhook = _configuration["MercadoPago:WebhookUrl"]?.Trim();
        webhookUrl = !string.IsNullOrWhiteSpace(envWebhook) ? envWebhook : dbWebhookUrl;

        // 5. FrontendBaseUrl: override del Origin HTTP -> appsettings -> fallback localhost
        var envFrontend = _configuration["MercadoPago:FrontendBaseUrl"]?.Trim().TrimEnd('/');
        var frontendUrl = !string.IsNullOrWhiteSpace(envFrontend)
            ? envFrontend
            : (!string.IsNullOrWhiteSpace(frontendBaseUrlOverride)
                ? frontendBaseUrlOverride.Trim().TrimEnd('/')
                : "http://localhost:5173");

        return new MpConfigResuelta(accessToken, esSandbox, webhookUrl, frontendUrl);
    }

    public async Task<string> CrearPreferenciaPagoAsync(
        decimal monto,
        string descripcion,
        string referenciaExterna,
        CancellationToken cancellationToken = default,
        string? frontendBaseUrlOverride = null)
    {
        var cfg = await ResolverConfiguracionAsync(frontendBaseUrlOverride, cancellationToken);

        if (string.IsNullOrWhiteSpace(cfg.AccessToken))
        {
            throw new BusinessRuleException(
                "Mercado Pago no tiene configurado un Access Token válido en el servidor. Configuralo en appsettings.Local.json, en las variables de entorno (MercadoPago__AccessToken) o desde Panel Admin → Configuración → Pasarelas & Cobros.");
        }

        try
        {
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
                    success = $"{cfg.FrontendBaseUrl}/?pago_status=approved",
                    failure = $"{cfg.FrontendBaseUrl}/?pago_status=failure",
                    pending = $"{cfg.FrontendBaseUrl}/?pago_status=pending"
                }
            };

            // auto_return solo es válido en Mercado Pago si la URL de retorno es HTTPS pública (no localhost / IP privada)
            if (cfg.FrontendBaseUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                && !cfg.FrontendBaseUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase)
                && !cfg.FrontendBaseUrl.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase))
            {
                requestPayload["auto_return"] = "approved";
            }

            // notification_url solo debe enviarse si es una URL HTTPS pública válida
            if (!string.IsNullOrWhiteSpace(cfg.WebhookUrl)
                && cfg.WebhookUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                && !cfg.WebhookUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase)
                && !cfg.WebhookUrl.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase))
            {
                requestPayload["notification_url"] = cfg.WebhookUrl;
            }

            var json = JsonSerializer.Serialize(requestPayload);
            using var requestMessage = new HttpRequestMessage(HttpMethod.Post, "https://api.mercadopago.com/checkout/preferences");
            requestMessage.Headers.Authorization = new AuthenticationHeaderValue("Bearer", cfg.AccessToken);
            requestMessage.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var response = await _httpClient.SendAsync(requestMessage, cancellationToken);
            var responseJson = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                var detalle = ExtraerMensajeErrorMercadoPago(responseJson);
                if ((int)response.StatusCode == 401)
                {
                    throw new BusinessRuleException(
                        $"Mercado Pago rechazó las credenciales (401 Unauthorized): el Access Token configurado es inválido o expiró. Revisá tus credenciales en Mercado Pago Developers. Detalle: {detalle}");
                }
                throw new BusinessRuleException($"Mercado Pago devolvió un error ({(int)response.StatusCode}) al crear la preferencia: {detalle}");
            }

            using var doc = JsonDocument.Parse(responseJson);
            var esTokenTest = cfg.AccessToken.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase);

            // Con credenciales TEST-... o UseSandbox=true priorizar sandbox_init_point; con producción usar init_point
            if (esTokenTest || cfg.UseSandbox)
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

    private static string ExtraerMensajeErrorMercadoPago(string responseJson)
    {
        try
        {
            using var doc = JsonDocument.Parse(responseJson);
            if (doc.RootElement.TryGetProperty("message", out var msg) && msg.ValueKind == JsonValueKind.String)
            {
                return msg.GetString() ?? responseJson;
            }
        }
        catch { }
        return responseJson;
    }
}
