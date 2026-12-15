using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.Usuarios.Commands.ActualizarPerfil;
using Estetica.Application.UseCases.Usuarios.Commands.GestionarProfesional;
using Estetica.Application.UseCases.Usuarios.DTOs;
using Estetica.Application.UseCases.Usuarios.Queries.GetPerfil;
using Estetica.Application.UseCases.Usuarios.Queries.GetUsuariosPorRol;
using Estetica.Domain.Enums;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Estetica.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/v1/[controller]")]
public class UsuariosController : ControllerBase
{
    private readonly IMediator _mediator;
    private readonly ICurrentUserService _currentUserService;

    public UsuariosController(IMediator mediator, ICurrentUserService currentUserService)
    {
        _mediator = mediator;
        _currentUserService = currentUserService;
    }

    /// <summary>
    /// Obtener perfil de usuario (incluye datos condicionales según el rol). Validación anti-IDOR (RNF-03).
    /// </summary>
    [HttpGet("perfil/{id:int}")]
    public async Task<ActionResult<PerfilDto>> GetPerfil(int id)
    {
        bool esStaff = _currentUserService.EstaEnRol("Administrador") ||
                       _currentUserService.EstaEnRol("Recepcionista") ||
                       _currentUserService.EstaEnRol("Profesional");

        if (!esStaff && _currentUserService.UsuarioId != id)
        {
            return Forbid();
        }

        var perfil = await _mediator.Send(new GetPerfilQuery(id));
        return Ok(perfil);
    }

    /// <summary>
    /// Actualizar datos personales del usuario. Validación anti-IDOR (RNF-03).
    /// </summary>
    [HttpPut("perfil")]
    public async Task<ActionResult<UsuarioDto>> ActualizarPerfil([FromBody] ActualizarPerfilCommand command)
    {
        bool esAdmin = _currentUserService.EstaEnRol("Administrador");
        if (!esAdmin)
        {
            if (!_currentUserService.UsuarioId.HasValue)
            {
                return Unauthorized();
            }

            if (command.UsuarioId > 0 && command.UsuarioId != _currentUserService.UsuarioId.Value)
            {
                return Forbid();
            }

            command = command with { UsuarioId = _currentUserService.UsuarioId.Value };
        }

        var usuario = await _mediator.Send(command);
        return Ok(usuario);
    }

    /// <summary>
    /// Listar usuarios según su rol (Solo Administrador y Recepcionista).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpGet("rol/{rol}")]
    public async Task<ActionResult<IReadOnlyList<UsuarioDto>>> GetPorRol(RolUsuario rol)
    {
        var usuarios = await _mediator.Send(new GetUsuariosPorRolQuery(rol));
        return Ok(usuarios);
    }

    /// <summary>
    /// Registrar o actualizar información de profesionales y sus especialidades (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPost("profesionales")]
    public async Task<ActionResult<ProfesionalDto>> GestionarProfesional([FromBody] GestionarProfesionalCommand command)
    {
        var profesional = await _mediator.Send(command);
        return Ok(profesional);
    }

    /// <summary>
    /// Listar todos los profesionales registrados con sus especialidades y métricas.
    /// </summary>
    [AllowAnonymous]
    [HttpGet("profesionales")]
    public async Task<ActionResult<IReadOnlyList<ProfesionalDto>>> GetProfesionales()
    {
        var profesionales = await _mediator.Send(new Application.UseCases.Usuarios.Queries.GetProfesionales.GetProfesionalesQuery());
        return Ok(profesionales);
    }

    /// <summary>
    /// Dar de alta un nuevo profesional con cuenta de acceso y especialidad (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPost("crear-profesional")]
    public async Task<ActionResult<ProfesionalDto>> CrearProfesional([FromBody] Application.UseCases.Usuarios.Commands.CrearProfesional.CrearProfesionalCommand command)
    {
        var profesional = await _mediator.Send(command);
        return Ok(profesional);
    }

    /// <summary>
    /// HU-02: Listar usuarios que se encuentran bloqueados por reiterados intentos fallidos (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpGet("bloqueados")]
    public async Task<ActionResult<IReadOnlyList<UsuarioDto>>> GetUsuariosBloqueados()
    {
        var usuarios = await _mediator.Send(new Application.UseCases.Usuarios.Queries.GetUsuariosBloqueados.GetUsuariosBloqueadosQuery());
        return Ok(usuarios);
    }

    /// <summary>
    /// HU-02: Desbloquear manualmente la cuenta de un usuario bloqueado por seguridad (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPut("{id:int}/desbloquear")]
    public async Task<ActionResult<UsuarioDto>> DesbloquearUsuario(int id)
    {
        var usuario = await _mediator.Send(new Application.UseCases.Usuarios.Commands.DesbloquearCuenta.DesbloquearCuentaUsuarioCommand(id));
        return Ok(usuario);
    }

    /// <summary>
    /// HU-02: Habilitar o deshabilitar una cuenta de usuario (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPut("{id:int}/estado")]
    public async Task<ActionResult<UsuarioDto>> CambiarEstadoUsuario(int id, [FromBody] CambiarEstadoUsuarioRequest request)
    {
        var usuario = await _mediator.Send(new Application.UseCases.Usuarios.Commands.CambiarEstadoActivo.CambiarEstadoActivoUsuarioCommand(id, request.Activo, request.Motivo));
        return Ok(usuario);
    }

    /// <summary>
    /// Resetear la contraseña de un usuario/cliente y desbloquear su cuenta si estaba bloqueada (Solo Administrador).
    /// </summary>
    [Authorize(Roles = "Administrador")]
    [HttpPut("{id:int}/reset-password")]
    public async Task<ActionResult<UsuarioDto>> ResetearPassword(int id, [FromBody] ResetearPasswordRequest request)
    {
        var usuario = await _mediator.Send(new Application.UseCases.Usuarios.Commands.ResetearPassword.ResetearPasswordCommand(id, request.NuevaPassword));
        return Ok(usuario);
    }
}

public record CambiarEstadoUsuarioRequest(bool Activo, string? Motivo = null);
public record ResetearPasswordRequest(string NuevaPassword);
