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
    private readonly IMediator _mediator;
    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ApplicationDbContext _context;

    public PagosController(
        IMediator mediator,
        IConfiguration configuration,
        IHttpClientFactory httpClientFactory,
        ApplicationDbContext context)
    {
        _mediator = mediator;
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
        _context = context;
    }

    private async Task<string?> ResolverAccessTokenAsync(CancellationToken cancellationToken)
    {
        var envToken = _configuration["MercadoPago:AccessToken"]?.Trim();
        if (!string.IsNullOrWhiteSpace(envToken) && !envToken.Contains("TU_ACCESS_TOKEN", StringComparison.OrdinalIgnoreCase))
        {
            return envToken;
        }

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
        catch { }

        return null;
    }

    private static string? LeerJsonComoString(JsonElement prop) => prop.ValueKind switch
    {
        JsonValueKind.String => prop.GetString(),
        JsonValueKind.Number => prop.GetRawText(),
        _ => null
    };

    /// <summary>
    /// Iniciar preferencia de pago con pasarela externa (Mercado Pago) para un turno o una orden.
    /// </summary>
    [HttpPost("procesar")]
    public async Task<ActionResult<PreferenciaPagoDto>> ProcesarPago([FromBody] ProcesarPagoCommand command)
    {
        var preferencia = await _mediator.Send(command);
        return Ok(preferencia);
    }

    /// <summary>
    /// Registrar cobro presencial en mostrador (Efectivo, Transferencia, Tarjeta física).
    /// Permite al staff acreditar la estampita de fidelización directamente al cliente o generar el QR dinámico en pantalla para que lo escanee.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista,Profesional")]
    [HttpPost("presencial")]
    public async Task<ActionResult<PagoPresencialResultadoDto>> RegistrarPagoPresencial([FromBody] RegistrarPagoPresencialCommand command)
    {
        var resultado = await _mediator.Send(command);
        return Ok(resultado);
    }

    /// <summary>
    /// Webhook para recibir notificaciones automáticas de la pasarela y confirmar la transacción (Acceso público para pasarelas).
    /// Admite tanto el comando directo con ReferenciaExterna como payloads nativos de Mercado Pago (IPN / Webhooks).
    /// </summary>
    [AllowAnonymous]
    [HttpPost("webhook")]
    public async Task<IActionResult> ConfirmarPagoWebhook(
        [FromQuery] string? id,
        [FromQuery] string? topic,
        [FromQuery(Name = "data.id")] string? dataId,
        [FromQuery] string? type,
        [FromBody] JsonElement? body)
    {
        // 1. Caso A: Payload directo del frontend o simulador con ReferenciaExterna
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
                    txId = txProp.GetString();
                }

                await _mediator.Send(new ConfirmarPagoWebhookCommand(refExt, estadoPago, txId));
                return Ok(new { message = "Webhook procesado correctamente." });
            }
        }

        // 2. Caso B: Webhook oficial nativo de Mercado Pago con ID de pago (query o body, string o número)
        var paymentId = id ?? dataId;
        if (string.IsNullOrWhiteSpace(paymentId) && body.HasValue && body.Value.ValueKind == JsonValueKind.Object)
        {
            if (body.Value.TryGetProperty("data", out var dataObj) && dataObj.ValueKind == JsonValueKind.Object)
            {
                if (dataObj.TryGetProperty("id", out var idProp))
                {
                    paymentId = LeerJsonComoString(idProp);
                }
            }
            else if (body.Value.TryGetProperty("id", out var rootIdProp))
            {
                paymentId = LeerJsonComoString(rootIdProp);
            }
        }

        var accessToken = await ResolverAccessTokenAsync(HttpContext.RequestAborted);
        if (!string.IsNullOrWhiteSpace(paymentId) && !string.IsNullOrWhiteSpace(accessToken))
        {
            try
            {
                var resultado = await ConsultarYSincronizarPagoMercadoPagoAsync(paymentId, accessToken, HttpContext.RequestAborted);
                if (resultado.Sincronizado)
                {
                    return Ok(new { message = resultado.Mensaje, estado = resultado.Estado });
                }
            }
            catch
            {
                // Devolvemos 200 OK a Mercado Pago para evitar reintentos continuos si hay un fallo transitorio de red
            }
        }

        return Ok(new { message = $"Notificación recibida exitosamente{(paymentId != null ? $" para el pago {paymentId}" : "")}." });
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

        var accessToken = await ResolverAccessTokenAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(accessToken))
        {
            return BadRequest(new { confirmado = false, mensaje = "Access Token de Mercado Pago no configurado en el servidor." });
        }

        var resultado = await ConsultarYSincronizarPagoMercadoPagoAsync(request.PaymentId.Trim(), accessToken, cancellationToken);
        return Ok(new
        {
            confirmado = resultado.Estado == EstadoPago.Aprobado.ToString(),
            sincronizado = resultado.Sincronizado,
            estado = resultado.Estado,
            referenciaExterna = resultado.ReferenciaExterna,
            mensaje = resultado.Mensaje
        });
    }

    private async Task<(bool Sincronizado, string Estado, string? ReferenciaExterna, string Mensaje)> ConsultarYSincronizarPagoMercadoPagoAsync(
        string paymentId,
        string accessToken,
        CancellationToken cancellationToken)
    {
        var client = _httpClientFactory.CreateClient();
        using var requestMsg = new HttpRequestMessage(HttpMethod.Get, $"https://api.mercadopago.com/v1/payments/{Uri.EscapeDataString(paymentId)}");
        requestMsg.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);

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
            "cancelled" => EstadoPago.Cancelado,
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
    /// Generar o consultar el código QR de acceso tras concretar un pago aprobado.
    /// </summary>
    [HttpPost("{id:int}/qr")]
    public async Task<ActionResult<QrTokenDto>> GenerarQrToken(int id)
    {
        var qrToken = await _mediator.Send(new GenerarQrTokenCommand(id));
        return Ok(qrToken);
    }
}

public record VerificarPagoRequest(string PaymentId, string? ExternalReference = null);
