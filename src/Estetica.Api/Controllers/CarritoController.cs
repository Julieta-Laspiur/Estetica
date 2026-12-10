using Estetica.Application.Common.Exceptions;
using Estetica.Application.Interfaces;
using Estetica.Application.UseCases.Carrito.Commands.ActualizarEstadoOrden;
using Estetica.Application.UseCases.Carrito.Commands.AgregarItemCarrito;
using Estetica.Application.UseCases.Carrito.Commands.AplicarCuponDescuento;
using Estetica.Application.UseCases.Carrito.Commands.GenerarOrdenCompra;
using Estetica.Application.UseCases.Carrito.Commands.QuitarItemCarrito;
using Estetica.Application.UseCases.Carrito.Commands.RegistrarDevolucionOrden;
using Estetica.Application.UseCases.Carrito.DTOs;
using Estetica.Application.UseCases.Carrito.Queries.GetOrdenesAdmin;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Estetica.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/v1/[controller]")]
public class CarritoController : ControllerBase
{
    private readonly IMediator _mediator;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;

    public CarritoController(
        IMediator mediator,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService)
    {
        _mediator = mediator;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
    }

    /// <summary>
    /// Agregar un producto al carrito de compras del usuario autenticado.
    /// </summary>
    [HttpPost("items")]
    public async Task<ActionResult<CarritoDto>> AgregarItem([FromBody] AgregarItemCarritoCommand command)
    {
        var carrito = await _mediator.Send(command);
        return Ok(carrito);
    }

    /// <summary>
    /// Quitar un producto o restar unidades del carrito de compras.
    /// </summary>
    [HttpDelete("items")]
    public async Task<ActionResult<CarritoDto>> QuitarItem([FromBody] QuitarItemCarritoCommand command)
    {
        var carrito = await _mediator.Send(command);
        return Ok(carrito);
    }

    /// <summary>
    /// Convertir el carrito de compras en una Orden de Compra y descontar el stock.
    /// </summary>
    [HttpPost("orden")]
    public async Task<ActionResult<OrdenCompraDto>> GenerarOrdenCompra([FromBody] GenerarOrdenCompraCommand command)
    {
        var orden = await _mediator.Send(command);
        return CreatedAtAction(nameof(GenerarOrdenCompra), new { id = orden.OrdenId }, orden);
    }

    /// <summary>
    /// Crea directamente una Orden de Compra en PostgreSQL a partir de los productos del carrito del frontend,
    /// valida y descuenta stock, suma envío y devuelve el OrdenId real para iniciar el checkout en Mercado Pago.
    /// </summary>
    [HttpPost("checkout-directo")]
    public async Task<ActionResult<OrdenCompraDto>> CheckoutDirecto([FromBody] CheckoutDirectoRequest request, CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId ?? request.UsuarioId;
        if (!usuarioId.HasValue || usuarioId.Value <= 0)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para finalizar tu compra." });
        }

        if (request.Items == null || request.Items.Count == 0)
        {
            throw new BusinessRuleException("El carrito se encuentra vacío.");
        }

        var orden = new OrdenCompra
        {
            UsuarioId = usuarioId.Value,
            Fecha = DateTime.UtcNow,
            Estado = EstadoOrden.Pendiente
        };

        decimal subtotal = 0m;
        var detallesDto = new List<DetalleOrdenDto>();

        foreach (var item in request.Items)
        {
            if (item.Cantidad <= 0)
            {
                throw new BusinessRuleException("La cantidad de cada producto debe ser mayor a 0.");
            }

            var producto = await _unitOfWork.Productos.GetByIdAsync(item.ProductoId, cancellationToken);
            if (producto == null || !producto.Activo)
            {
                throw new BusinessRuleException($"El producto #{item.ProductoId} ya no se encuentra disponible.");
            }

            if (producto.StockActual < item.Cantidad)
            {
                throw new BusinessRuleException($"Stock insuficiente para '{producto.Nombre}'. Disponible: {producto.StockActual}.");
            }

            var lineaSubtotal = producto.Precio * item.Cantidad;
            subtotal += lineaSubtotal;

            orden.Detalles.Add(new DetalleOrden
            {
                OrdenCompra = orden,
                ProductoId = producto.ProductoId,
                Cantidad = item.Cantidad,
                PrecioUnitario = producto.Precio
            });

            producto.StockActual -= item.Cantidad;
            _unitOfWork.Productos.Update(producto);

            detallesDto.Add(new DetalleOrdenDto
            {
                ProductoId = producto.ProductoId,
                NombreProducto = producto.Nombre,
                Cantidad = item.Cantidad,
                PrecioUnitario = producto.Precio
            });
        }

        var costoEnvio = Math.Max(0m, request.CostoEnvio);
        var descuento = Math.Max(0m, Math.Min(subtotal, request.Descuento));
        orden.Total = Math.Max(0m, subtotal - descuento + costoEnvio);

        await _unitOfWork.OrdenesCompra.AddAsync(orden, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok(new OrdenCompraDto
        {
            OrdenId = orden.OrdenId,
            UsuarioId = orden.UsuarioId,
            Fecha = orden.Fecha,
            Total = orden.Total,
            Estado = orden.Estado,
            Detalles = detallesDto
        });
    }

    /// <summary>
    /// Validar y aplicar un cupón de descuento promocional sobre un monto total.
    /// </summary>
    [HttpPost("cupon")]
    public async Task<ActionResult<CuponDescuentoDto>> AplicarCupon([FromBody] AplicarCuponDescuentoCommand command)
    {
        var resultado = await _mediator.Send(command);
        return Ok(resultado);
    }

    /// <summary>
    /// HU-06 / HU-16: Listado de todas las órdenes de compra para el dashboard administrativo.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpGet("ordenes")]
    public async Task<ActionResult<IReadOnlyList<OrdenCompraDto>>> GetOrdenesAdmin()
    {
        var ordenes = await _mediator.Send(new GetOrdenesAdminQuery());
        return Ok(ordenes);
    }

    /// <summary>
    /// Cambiar el estado logístico de una orden (EnPreparacion, Enviada, Entregada, Cancelada).
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpPatch("ordenes/{id:int}/estado")]
    public async Task<ActionResult<OrdenCompraDto>> ActualizarEstadoOrden(int id, [FromBody] ActualizarEstadoOrdenRequest request)
    {
        var orden = await _mediator.Send(new ActualizarEstadoOrdenCommand(id, request.Estado));
        return Ok(orden);
    }

    /// <summary>
    /// Registrar devolución de una orden con reposición automática opcional de stock al inventario.
    /// </summary>
    [Authorize(Roles = "Administrador,Recepcionista")]
    [HttpPost("ordenes/{id:int}/devolucion")]
    public async Task<ActionResult<OrdenCompraDto>> RegistrarDevolucion(int id, [FromBody] RegistrarDevolucionRequest request)
    {
        var orden = await _mediator.Send(new RegistrarDevolucionOrdenCommand(id, request.Motivo, request.ReintegrarStock));
        return Ok(orden);
    }
}

public class ActualizarEstadoOrdenRequest
{
    public EstadoOrden Estado { get; set; }
}

public class RegistrarDevolucionRequest
{
    public string Motivo { get; set; } = string.Empty;
    public bool ReintegrarStock { get; set; } = true;
}

public class CheckoutDirectoItemRequest
{
    public int ProductoId { get; set; }
    public int Cantidad { get; set; }
}

public class CheckoutDirectoRequest
{
    public int? UsuarioId { get; set; }
    public List<CheckoutDirectoItemRequest> Items { get; set; } = new();
    public decimal CostoEnvio { get; set; } = 0;
    public decimal Descuento { get; set; } = 0;
}
