using System.Net;
using System.Text.Json;
using Estetica.Application.Common.Exceptions;
using Estetica.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace Estetica.Api.Middleware;

public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    public ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Excepción capturada en middleware: {Message}", ex.Message);
            await HandleExceptionAsync(context, ex);
        }
    }

    private static Task HandleExceptionAsync(HttpContext context, Exception exception)
    {
        context.Response.ContentType = "application/json";

        if (exception is ValidationException valEx)
        {
            context.Response.StatusCode = (int)HttpStatusCode.BadRequest;
            var valResponse = new
            {
                status = (int)HttpStatusCode.BadRequest,
                error = "ValidationError",
                message = "La solicitud contiene errores de validación en uno o más campos.",
                errors = valEx.Errors,
                timestamp = DateTime.UtcNow
            };
            return context.Response.WriteAsync(JsonSerializer.Serialize(valResponse));
        }

        if (exception is DbUpdateConcurrencyException)
        {
            context.Response.StatusCode = (int)HttpStatusCode.Conflict;
            var conflictResponse = new
            {
                status = (int)HttpStatusCode.Conflict,
                error = "ConcurrencyConflict",
                message = "El inventario o recurso fue modificado por otra operación simultánea. Por favor actualizá e intentá nuevamente.",
                timestamp = DateTime.UtcNow
            };
            return context.Response.WriteAsync(JsonSerializer.Serialize(conflictResponse));
        }

        var statusCode = exception switch
        {
            NotFoundException => HttpStatusCode.NotFound,
            EntidadNoEncontradaException => HttpStatusCode.NotFound,
            BusinessRuleException => HttpStatusCode.BadRequest,
            DomainException => HttpStatusCode.BadRequest,
            UnauthorizedAccessException => HttpStatusCode.Unauthorized,
            _ => HttpStatusCode.InternalServerError
        };

        context.Response.StatusCode = (int)statusCode;

        var response = new
        {
            status = (int)statusCode,
            error = statusCode.ToString(),
            message = exception.Message,
            timestamp = DateTime.UtcNow
        };

        return context.Response.WriteAsync(JsonSerializer.Serialize(response));
    }
}
