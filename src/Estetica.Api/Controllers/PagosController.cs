using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Estetica.Application.UseCases.Pagos.Commands.ConfirmarPagoWebhook;
using Estetica.Application.UseCases.Pagos.Commands.GenerarQrToken;
using Estetica.Application.UseCases.Pagos.Commands.ProcesarPago;
using Estetica.Application.UseCases.Pagos.Commands.RegistrarPagoPresencial;
using Estetica.Application.UseCases.Pagos.DTOs;
using Estetica.Domain.Enums;
using Estetica.Infrastructure.Data;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/v1/[controller]")]
public class PagosController : ControllerBase
{
    private const string DummyDefaultToken = "TEST-4882199042940822-110309-88065fbd7e4ba398246bc6ce1ba395f1-33924701";

    private readonly IMediator _mediator;
    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ApplicationDbContext _context;
    private readonly ILogger<PagosController> _logger;

    public PagosController(
        IMediator mediator,
        IConfiguration configuration,
        IHttpClientFactory httpClientFactory,
        ApplicationDbContext context,
        ILogger<PagosController> logger)
    {
        _mediator = mediator;
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
        _context = context;
        _logger = logger;
    }

    private static bool EsTokenPlaceholderOInvalido(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return true;
        var t = token.Trim();
        return t.Contains("TU_ACCESS_TOKEN", StringComparison.OrdinalIgnoreCase)
               || t.Equals(DummyDefaultToken, StringComparison.OrdinalIgnoreCase);
    }

    private async Task<(string? AccessToken, string? WebhookUrl, string? WebhookSecret, bool UseSandbox)> ResolverConfiguracionMpAsync(CancellationToken cancellationToken)
    {
        string? dbToken = null;
        string? dbWebhookUrl = null;
        string? dbWebhookSecret = null;
        string? dbModo = null;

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
                if (doc.RootElement.TryGetProperty("mercadoPagoWebhookUrl", out var whUrlProp))
                    dbWebhookUrl = whUrlProp.GetString()?.Trim();
                if (doc.RootElement.TryGetProperty("mercadoPagoWebhookSecret", out var whSecProp))
                    dbWebhookSecret = whSecProp.GetString()?.Trim();
                if (doc.RootElement.TryGetProperty("mercadoPagoModo", out var modoProp))
                    dbModo = modoProp.GetString()?.Trim();
            }
        }
        catch { }

        var envToken = _configuration["MercadoPago:AccessToken"]?.Trim();
        var accessToken = !EsTokenPlaceholderOInvalido(envToken)
            ? envToken
            : (!EsTokenPlaceholderOInvalido(dbToken) ? dbToken : null);

        var envWebhookUrl = _configuration["MercadoPago:WebhookUrl"]?.Trim();
        var webhookUrl = !string.IsNullOrWhiteSpace(envWebhookUrl) ? envWebhookUrl : dbWebhookUrl;

        var envWebhookSecret = _configuration["MercadoPago:WebhookSecret"]?.Trim();
        var webhookSecret = !string.IsNullOrWhiteSpace(envWebhookSecret) ? envWebhookSecret : dbWebhookSecret;

        var envSandbox = _configuration["MercadoPago:UseSandbox"];
        bool useSandbox = bool.TryParse(envSandbox, out var parsedSandbox)
            ? parsedSandbox
            : (dbModo?.Equals("sandbox", StringComparison.OrdinalIgnoreCase)
               ?? (accessToken?.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase) ?? false));

        return (accessToken, webhookUrl, webhookSecret, useSandbox);
    }

    private static string? LeerJsonComoString(JsonElement prop) => prop.ValueKind switch
    {
        JsonValueKind.String => prop.GetString(),
        JsonValueKind.Number => prop.GetRawText(),
        _ => null
    };

    /// <summary>
    /// Valida la firma HMAC-SHA256 oficial enviada por Mercado Pago en los headers x-signature y x-request-id.
    /// </summary>
    private static bool ValidarFirmaWebhookMercadoPago(
        string? xSignature,
        string? xRequestId,
        string? dataId,
        string webhookSecret)
    {
        if (string.IsNullOrWhiteSpace(xSignature) || string.IsNullOrWhiteSpace(dataId))
        {
            return false;
        }

        string? ts = null;
        string? v1 = null;
        foreach (var part in xSignature.Split(',', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = part.Split('=', 2, StringSplitOptions.TrimEntries);
            if (kv.Length != 2) continue;
            if (kv[0].Equals("ts", StringComparison.OrdinalIgnoreCase)) ts = kv[1];
            else if (kv[0].Equals("v1", StringComparison.OrdinalIgnoreCase)) v1 = kv[1];
        }

        if (string.IsNullOrWhiteSpace(ts) || string.IsNullOrWhiteSpace(v1))
        {
            return false;
        }

        var manifestBuilder = new StringBuilder();
        manifestBuilder.Append($"id:{dataId.ToLowerInvariant()};");
        if (!string.IsNullOrWhiteSpace(xRequestId))
        {
            manifestBuilder.Append($"request-id:{xRequestId};");
        }
        manifestBuilder.Append($"ts:{ts};");

        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(webhookSecret));
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(manifestBuilder.ToString()));
        var computedHex = Convert.ToHexString(hash).ToLowerInvariant();

        var expectedBytes = Encoding.UTF8.GetBytes(computedHex);
        var providedBytes = Encoding.UTF8.GetBytes(v1.Trim().ToLowerInvariant());
        if (expectedBytes.Length != providedBytes.Length) return false;

        return CryptographicOperations.FixedTimeEquals(expectedBytes, providedBytes);
    }

    /// <summary>
    /// Iniciar preferencia de pago con pasarela externa (Mercado Pago) para un turno o una orden.
    /// </summary>
    [HttpPost("procesar")]
    public async Task<ActionResult<PreferenciaPagoDto>> ProcesarPago([FromBody] ProcesarPagoCommand command)
    {
        var origin = Request.Headers.Origin.ToString()?.Trim();
        if (string.IsNullOrWhiteSpace(command.FrontendBaseUrl) &&
            !string.IsNullOrWhiteSpace(origin) &&
            (origin.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
             origin.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
        {
            command = command with { FrontendBaseUrl = origin };
        }

        var preferencia = await _mediator.Send(command);
        return Ok(preferencia);
    }

    /// <summary>
    /// Registrar cobro presencial en mostrador (Efectivo, Transferencia, Tarjeta física).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("presencial")]
    public async Task<ActionResult<PagoPresencialResultadoDto>> RegistrarPagoPresencial([FromBody] RegistrarPagoPresencialCommand command)
    {
        var resultado = await _mediator.Send(command);
        return Ok(resultado);
    }

    /// <summary>
    /// Webhook oficial para recibir notificaciones automáticas de Mercado Pago (Webhooks v2 + IPN v1)
    /// y también payloads directos con ReferenciaExterna.
    /// Nota: Lee el cuerpo manualmente para aceptar notificaciones IPN sin body JSON o sin Content-Type: application/json.
    /// </summary>
    [AllowAnonymous]
    [HttpPost("webhook")]
    public async Task<IActionResult> ConfirmarPagoWebhook(
        [FromQuery] string? id,
        [FromQuery] string? topic,
        [FromQuery(Name = "data.id")] string? dataId,
        [FromQuery] string? type)
    {
        JsonElement? body = null;
        try
        {
            if (Request.ContentLength is > 0 || Request.Body.CanRead)
            {
                using var reader = new StreamReader(Request.Body, Encoding.UTF8, leaveOpen: true);
                var rawBody = await reader.ReadToEndAsync(HttpContext.RequestAborted);
                if (!string.IsNullOrWhiteSpace(rawBody))
                {
                    using var parsedDoc = JsonDocument.Parse(rawBody);
                    body = parsedDoc.RootElement.Clone();
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Webhook recibido con body no JSON; se intentará procesar por query params.");
        }

        // 1. Caso A: Payload directo del frontend/simulador con ReferenciaExterna
        if (body.HasValue && body.Value.ValueKind == JsonValueKind.Object)
        {
            if (body.Value.TryGetProperty("referenciaExterna", out var refProp) && refProp.GetString() is { Length: > 0 } refExt)
            {
                var estadoPago = EstadoPago.Aprobado;
                if (body.Value.TryGetProperty("estadoPago", out var stProp))
                {
                    if (stProp.ValueKind == JsonValueKind.Number)
                    {
                        estadoPago = (EstadoPago)stProp.GetInt32();
                    }
                    else if (stProp.ValueKind == JsonValueKind.String && Enum.TryParse<EstadoPago>(stProp.GetString(), true, out var parsed))
                    {
                        estadoPago = parsed;
                    }
                }
                string? txId = null;
                if (body.Value.TryGetProperty("transaccionIdPasarela", out var txProp))
                {
                    txId = LeerJsonComoString(txProp);
                }

                await _mediator.Send(new ConfirmarPagoWebhookCommand(refExt, estadoPago, txId), HttpContext.RequestAborted);
                return Ok(new { message = "Webhook procesado correctamente." });
            }
        }

        // 2. Caso B: Webhook oficial de Mercado Pago (v2: type=payment & data.id=... / IPN v1: topic=payment & id=...)
        var notifType = type ?? topic;
        if (string.IsNullOrWhiteSpace(notifType) && body.HasValue && body.Value.ValueKind == JsonValueKind.Object)
        {
            if (body.Value.TryGetProperty("type", out var tProp)) notifType = tProp.GetString();
            else if (body.Value.TryGetProperty("topic", out var topProp)) notifType = topProp.GetString();
        }

        var resourceId = dataId ?? id;
        if (string.IsNullOrWhiteSpace(resourceId) && body.HasValue && body.Value.ValueKind == JsonValueKind.Object)
        {
            if (body.Value.TryGetProperty("data", out var dataObj) && dataObj.ValueKind == JsonValueKind.Object &&
                dataObj.TryGetProperty("id", out var idProp))
            {
                resourceId = LeerJsonComoString(idProp);
            }
            else if (body.Value.TryGetProperty("id", out var rootIdProp))
            {
                resourceId = LeerJsonComoString(rootIdProp);
            }
        }

        var mpCfg = await ResolverConfiguracionMpAsync(HttpContext.RequestAborted);

        // Validar firma HMAC-SHA256 oficial de Mercado Pago si WebhookSecret está configurado
        if (!string.IsNullOrWhiteSpace(mpCfg.WebhookSecret))
        {
            var xSignature = Request.Headers["x-signature"].FirstOrDefault();
            var xRequestId = Request.Headers["x-request-id"].FirstOrDefault();
            if (!ValidarFirmaWebhookMercadoPago(xSignature, xRequestId, resourceId, mpCfg.WebhookSecret))
            {
                _logger.LogWarning("Webhook de Mercado Pago rechazado por firma x-signature inválida (resourceId={ResourceId}).", resourceId);
                return Unauthorized(new { message = "Firma de webhook x-signature inválida." });
            }
        }

        if (!string.IsNullOrWhiteSpace(resourceId) && !string.IsNullOrWhiteSpace(mpCfg.AccessToken))
        {
            try
            {
                // Manejar notificaciones de tipo merchant_order (IPN v1)
                if (string.Equals(notifType, "merchant_order", StringComparison.OrdinalIgnoreCase))
                {
                    var sincronizados = await SincronizarMerchantOrderMercadoPagoAsync(resourceId, mpCfg.AccessToken, HttpContext.RequestAborted);
                    return Ok(new { message = $"Merchant order {resourceId} procesada ({sincronizados} pago(s) sincronizado(s))." });
                }

                // Por defecto o cuando type/topic == payment
                if (string.IsNullOrWhiteSpace(notifType) ||
                    notifType.Contains("payment", StringComparison.OrdinalIgnoreCase))
                {
                    var resultado = await ConsultarYSincronizarPagoMercadoPagoAsync(resourceId, mpCfg.AccessToken, HttpContext.RequestAborted);
                    if (resultado.Sincronizado)
                    {
                        return Ok(new { message = resultado.Mensaje, estado = resultado.Estado });
                    }
                    _logger.LogWarning("Webhook MP pago {PaymentId} no sincronizado: {Mensaje}", resourceId, resultado.Mensaje);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error procesando webhook de Mercado Pago para resourceId={ResourceId}", resourceId);
            }
        }

        return Ok(new { message = $"Notificación recibida exitosamente{(resourceId != null ? $" para el recurso {resourceId}" : "")}." });
    }

    /// <summary>
    /// Diagnóstico en vivo de la integración de Mercado Pago (Access Token, cuenta, modo y Webhook) (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPost("test-mercadopago")]
    public async Task<ActionResult<MercadoPagoDiagnosticoDto>> TestMercadoPago(
        [FromBody] TestMercadoPagoRequest? request,
        CancellationToken cancellationToken)
    {
        var cfg = await ResolverConfiguracionMpAsync(cancellationToken);
        var tokenAProbar = !EsTokenPlaceholderOInvalido(request?.AccessToken)
            ? request!.AccessToken!.Trim()
            : cfg.AccessToken;
        var webhookUrl = !string.IsNullOrWhiteSpace(request?.WebhookUrl) ? request!.WebhookUrl!.Trim() : cfg.WebhookUrl;
        var webhookSecret = !string.IsNullOrWhiteSpace(request?.WebhookSecret) ? request!.WebhookSecret!.Trim() : cfg.WebhookSecret;

        var advertencias = new List<string>();
        bool webhookHttpsValido = !string.IsNullOrWhiteSpace(webhookUrl)
            && webhookUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            && !webhookUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase)
            && !webhookUrl.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase);

        if (!webhookHttpsValido)
        {
            advertencias.Add("No hay una Webhook URL HTTPS pública configurada. En local necesitás un túnel activo (ngrok/Cloudflare Tunnel) o desplegar el backend con HTTPS; mientras tanto el retorno por back_urls (/verificar-pago) sincroniza los pagos cuando el cliente vuelve a la tienda.");
        }
        else if (webhookUrl!.Contains("ngrok", StringComparison.OrdinalIgnoreCase))
        {
            advertencias.Add("La Webhook URL apunta a ngrok: verificá que el túnel siga abierto y coincida con la URL configurada en Mercado Pago Developers.");
        }

        if (string.IsNullOrWhiteSpace(webhookSecret))
        {
            advertencias.Add("WebhookSecret está vacío. Para producción, configurá la clave secreta de Webhooks de Mercado Pago para validar la firma x-signature.");
        }

        if (string.IsNullOrWhiteSpace(tokenAProbar))
        {
            return Ok(new MercadoPagoDiagnosticoDto(
                Conectado: false,
                TokenConfigurado: false,
                ModoDetectado: cfg.UseSandbox ? "Sandbox" : "Producción",
                CuentaNickname: null,
                CuentaEmail: null,
                SiteId: null,
                WebhookConfigurado: webhookHttpsValido,
                WebhookUrl: webhookUrl,
                WebhookSecretConfigurado: !string.IsNullOrWhiteSpace(webhookSecret),
                Mensaje: "No hay un Access Token válido de Mercado Pago configurado.",
                Advertencias: advertencias
            ));
        }

        try
        {
            var client = _httpClientFactory.CreateClient();
            using var msg = new HttpRequestMessage(HttpMethod.Get, "https://api.mercadopago.com/users/me");
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokenAProbar);

            var resp = await client.SendAsync(msg, cancellationToken);
            var bodyStr = await resp.Content.ReadAsStringAsync(cancellationToken);

            if (!resp.IsSuccessStatusCode)
            {
                return Ok(new MercadoPagoDiagnosticoDto(
                    Conectado: false,
                    TokenConfigurado: true,
                    ModoDetectado: tokenAProbar.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase) ? "Sandbox (TEST)" : (cfg.UseSandbox ? "Sandbox" : "Producción"),
                    CuentaNickname: null,
                    CuentaEmail: null,
                    SiteId: null,
                    WebhookConfigurado: webhookHttpsValido,
                    WebhookUrl: webhookUrl,
                    WebhookSecretConfigurado: !string.IsNullOrWhiteSpace(webhookSecret),
                    Mensaje: $"Mercado Pago rechazó el Access Token (HTTP {(int)resp.StatusCode}). Verificá que el token esté vigente y pertenezca a tu aplicación en Mercado Pago Developers.",
                    Advertencias: advertencias
                ));
            }

            using var doc = JsonDocument.Parse(bodyStr);
            var nickname = doc.RootElement.TryGetProperty("nickname", out var nick) ? nick.GetString() : null;
            var email = doc.RootElement.TryGetProperty("email", out var em) ? em.GetString() : null;
            var siteId = doc.RootElement.TryGetProperty("site_id", out var site) ? site.GetString() : null;
            var esCuentaTest = (nickname?.Contains("TEST", StringComparison.OrdinalIgnoreCase) ?? false)
                               || tokenAProbar.StartsWith("TEST-", StringComparison.OrdinalIgnoreCase);

            return Ok(new MercadoPagoDiagnosticoDto(
                Conectado: true,
                TokenConfigurado: true,
                ModoDetectado: esCuentaTest ? "Sandbox / Cuenta de Prueba" : "Producción",
                CuentaNickname: nickname,
                CuentaEmail: email,
                SiteId: siteId,
                WebhookConfigurado: webhookHttpsValido,
                WebhookUrl: webhookUrl,
                WebhookSecretConfigurado: !string.IsNullOrWhiteSpace(webhookSecret),
                Mensaje: $"Conexión verificada con Mercado Pago ({siteId ?? "MLA"} · cuenta {nickname ?? email ?? "OK"}).",
                Advertencias: advertencias
            ));
        }
        catch (Exception ex)
        {
            return Ok(new MercadoPagoDiagnosticoDto(
                Conectado: false,
                TokenConfigurado: true,
                ModoDetectado: cfg.UseSandbox ? "Sandbox" : "Producción",
                CuentaNickname: null,
                CuentaEmail: null,
                SiteId: null,
                WebhookConfigurado: webhookHttpsValido,
                WebhookUrl: webhookUrl,
                WebhookSecretConfigurado: !string.IsNullOrWhiteSpace(webhookSecret),
                Mensaje: $"Error de red al conectar con Mercado Pago: {ex.Message}",
                Advertencias: advertencias
            ));
        }
    }

    /// <summary>
    /// Verifica directamente contra la API de Mercado Pago un payment_id recibido en la URL de retorno (back_urls)
    /// y sincroniza el estado del turno u orden en PostgreSQL sin depender únicamente del webhook.
    /// </summary>
    [AllowAnonymous]
    [HttpPost("verificar-pago")]
    public async Task<IActionResult> VerificarPagoRetorno([FromBody] VerificarPagoRequest request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.PaymentId))
        {
            return BadRequest(new { confirmado = false, mensaje = "Se requiere el paymentId de Mercado Pago." });
        }

        var cfg = await ResolverConfiguracionMpAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(cfg.AccessToken))
        {
            return BadRequest(new { confirmado = false, mensaje = "Access Token de Mercado Pago no configurado en el servidor." });
        }

        var resultado = await ConsultarYSincronizarPagoMercadoPagoAsync(request.PaymentId.Trim(), cfg.AccessToken, cancellationToken);
        return Ok(new
        {
            confirmado = resultado.Estado == EstadoPago.Aprobado.ToString(),
            sincronizado = resultado.Sincronizado,
            estado = resultado.Estado,
            referenciaExterna = resultado.ReferenciaExterna,
            mensaje = resultado.Mensaje
        });
    }

    private async Task<int> SincronizarMerchantOrderMercadoPagoAsync(
        string orderId,
        string accessToken,
        CancellationToken cancellationToken)
    {
        var client = _httpClientFactory.CreateClient();
        using var req = new HttpRequestMessage(HttpMethod.Get, $"https://api.mercadopago.com/merchant_orders/{Uri.EscapeDataString(orderId)}");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        var resp = await client.SendAsync(req, cancellationToken);
        if (!resp.IsSuccessStatusCode) return 0;

        var json = await resp.Content.ReadAsStringAsync(cancellationToken);
        using var doc = JsonDocument.Parse(json);

        int count = 0;
        if (doc.RootElement.TryGetProperty("payments", out var payments) && payments.ValueKind == JsonValueKind.Array)
        {
            foreach (var p in payments.EnumerateArray())
            {
                if (p.TryGetProperty("id", out var pidProp))
                {
                    var pid = LeerJsonComoString(pidProp);
                    if (!string.IsNullOrWhiteSpace(pid))
                    {
                        var r = await ConsultarYSincronizarPagoMercadoPagoAsync(pid, accessToken, cancellationToken);
                        if (r.Sincronizado) count++;
                    }
                }
            }
        }
        return count;
    }

    private async Task<(bool Sincronizado, string Estado, string? ReferenciaExterna, string Mensaje)> ConsultarYSincronizarPagoMercadoPagoAsync(
        string paymentId,
        string accessToken,
        CancellationToken cancellationToken)
    {
        var client = _httpClientFactory.CreateClient();
        using var requestMsg = new HttpRequestMessage(HttpMethod.Get, $"https://api.mercadopago.com/v1/payments/{Uri.EscapeDataString(paymentId)}");
        requestMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        var mpResponse = await client.SendAsync(requestMsg, cancellationToken);
        if (!mpResponse.IsSuccessStatusCode)
        {
            return (false, "Desconocido", null, $"Mercado Pago respondió {(int)mpResponse.StatusCode} al consultar el pago {paymentId}.");
        }

        var mpJson = await mpResponse.Content.ReadAsStringAsync(cancellationToken);
        using var doc = JsonDocument.Parse(mpJson);

        var extRef = doc.RootElement.TryGetProperty("external_reference", out var er) ? er.GetString() : null;
        var status = doc.RootElement.TryGetProperty("status", out var st) ? st.GetString() : null;

        if (string.IsNullOrWhiteSpace(extRef))
        {
            return (false, status ?? "Desconocido", null, $"El pago {paymentId} no contiene external_reference.");
        }

        var estado = status switch
        {
            "approved" => EstadoPago.Aprobado,
            "rejected" => EstadoPago.Rechazado,
            "cancelled" or "refunded" or "charged_back" => EstadoPago.Cancelado,
            _ => EstadoPago.Pendiente
        };

        await _mediator.Send(new ConfirmarPagoWebhookCommand(extRef, estado, paymentId), cancellationToken);
        return (true, estado.ToString(), extRef, $"Pago {paymentId} sincronizado con éxito. Estado: {estado}.");
    }

    /// <summary>
    /// Simular la acreditación de un pago vía Webhook para entorno de desarrollo / pruebas locales sin requerir túnel ngrok.
    /// </summary>
    [AllowAnonymous]
    [HttpPost("simular-webhook/{referenciaExterna}")]
    public async Task<IActionResult> SimularWebhook(string referenciaExterna, [FromQuery] EstadoPago estado = EstadoPago.Aprobado)
    {
        await _mediator.Send(new ConfirmarPagoWebhookCommand(referenciaExterna, estado, $"SIM-MP-{Guid.NewGuid():N}"));
        return Ok(new { message = $"Webhook simulado exitosamente para '{referenciaExterna}' con estado '{estado}'." });
    }

    /// <summary>
    /// Generar o consultar el código QR de acceso tras concretar un pago aprobado (expiración estricta 5 min).
    /// </summary>
    [HttpPost("{id:int}/qr")]
    public async Task<ActionResult<QrTokenDto>> GenerarQrToken(int id)
    {
        var qrToken = await _mediator.Send(new GenerarQrTokenCommand(id));
        return Ok(qrToken);
    }
}

public record VerificarPagoRequest(string PaymentId, string? ExternalReference = null);

public record TestMercadoPagoRequest(
    string? AccessToken = null,
    string? WebhookUrl = null,
    string? WebhookSecret = null
);

public record MercadoPagoDiagnosticoDto(
    bool Conectado,
    bool TokenConfigurado,
    string ModoDetectado,
    string? CuentaNickname,
    string? CuentaEmail,
    string? SiteId,
    bool WebhookConfigurado,
    string? WebhookUrl,
    bool WebhookSecretConfigurado,
    string Mensaje,
    IReadOnlyList<string> Advertencias
);
