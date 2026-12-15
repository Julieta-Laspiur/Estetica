using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.Usuarios.Commands.Login;
using Estetica.Application.UseCases.Usuarios.Commands.RegistrarUsuario;
using Estetica.Application.UseCases.Usuarios.DTOs;
using Estetica.Application.UseCases.Usuarios.Queries.GetPerfil;
using Estetica.Domain.Enums;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Estetica.Api.Controllers;

[ApiController]
[Route("api/v1/[controller]")]
public class AuthController : ControllerBase
{
    private readonly IMediator _mediator;

    public AuthController(IMediator mediator)
    {
        _mediator = mediator;
    }

    /// <summary>
    /// Registrar una nueva cuenta de cliente (HU-01: el auto-registro público siempre asigna rol Cliente).
    /// </summary>
    [AllowAnonymous]
    [EnableRateLimiting("AuthPolicy")]
    [HttpPost("register")]
    public async Task<ActionResult<AuthResponseDto>> Register([FromBody] RegistrarUsuarioCommand command)
    {
        // Regla HU-01 / Seguridad: El auto-registro público siempre otorga únicamente el rol Cliente
        var comandoSeguro = command with { Rol = RolUsuario.Cliente, Especialidad = null };
        var response = await _mediator.Send(comandoSeguro);
        return CreatedAtAction(nameof(Register), new { id = response.Usuario.UsuarioId }, response);
    }

    /// <summary>
    /// Autenticar usuario con email y contraseña, devolviendo token JWT.
    /// </summary>
    [AllowAnonymous]
    [EnableRateLimiting("AuthPolicy")]
    [HttpPost("login")]
    public async Task<ActionResult<AuthResponseDto>> Login([FromBody] LoginCommand command)
    {
        var response = await _mediator.Send(command);
        return Ok(response);
    }

    /// <summary>
    /// Obtener los datos del usuario autenticado actual a partir del token JWT.
    /// </summary>
    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<PerfilDto>> GetCurrentUser([FromServices] ICurrentUserService currentUserService)
    {
        if (currentUserService.UsuarioId == null)
        {
            return Unauthorized(new { message = "No se pudo determinar el usuario a partir del token provisto." });
        }

        var perfil = await _mediator.Send(new GetPerfilQuery(currentUserService.UsuarioId.Value));
        return Ok(perfil);
    }

    /// <summary>
    /// Cambiar la contraseña del propio usuario autenticado (Cliente, Profesional, Recepcionista o Administrador).
    /// </summary>
    [Authorize]
    [HttpPut("cambiar-password")]
    public async Task<IActionResult> CambiarPassword(
        [FromBody] CambiarPasswordPropioRequest request,
        [FromServices] ICurrentUserService currentUserService,
        [FromServices] IUnitOfWork unitOfWork,
        [FromServices] IPasswordHasher passwordHasher,
        [FromServices] IAuditoriaService auditoria,
        CancellationToken cancellationToken)
    {
        if (!currentUserService.UsuarioId.HasValue)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para cambiar tu contraseña." });
        }

        if (string.IsNullOrWhiteSpace(request.PasswordActual) || string.IsNullOrWhiteSpace(request.NuevaPassword))
        {
            throw new BusinessRuleException("Debés ingresar tu contraseña actual y la nueva contraseña.");
        }

        if (request.NuevaPassword.Length < 6)
        {
            throw new BusinessRuleException("La nueva contraseña debe tener al menos 6 caracteres.");
        }

        var usuario = await unitOfWork.Usuarios.GetByIdAsync(currentUserService.UsuarioId.Value, cancellationToken);
        if (usuario == null)
        {
            throw new NotFoundException("Usuario", currentUserService.UsuarioId.Value);
        }

        if (!passwordHasher.Verify(request.PasswordActual, usuario.PasswordHash))
        {
            throw new BusinessRuleException("La contraseña actual ingresada es incorrecta.");
        }

        usuario.PasswordHash = passwordHasher.Hash(request.NuevaPassword);
        unitOfWork.Usuarios.Update(usuario);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditoria.RegistrarEventoAsync(
            "CAMBIO_PASSWORD",
            "Usuario",
            usuario.UsuarioId.ToString(),
            "El usuario actualizó su contraseña personal.",
            usuario.UsuarioId,
            usuario.Email,
            cancellationToken);

        return Ok(new { message = "Contraseña actualizada exitosamente." });
    }
}

public record CambiarPasswordPropioRequest(string PasswordActual, string NuevaPassword);
