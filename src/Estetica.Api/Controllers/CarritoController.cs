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

    private static CarritoDto MapCarritoDto(Domain.Entities.Carrito? carrito, int usuarioId)
    {
        if (carrito == null)
        {
            return new CarritoDto
            {
                CarritoId = 0,
                UsuarioId = usuarioId,
                FechaCreacion = DateTime.UtcNow,
                Items = new List<ItemCarritoDto>()
            };
        }

        return new CarritoDto
        {
            CarritoId = carrito.CarritoId,
            UsuarioId = carrito.UsuarioId,
            FechaCreacion = carrito.FechaCreacion,
            Items = carrito.Items.Select(i => new ItemCarritoDto
            {
                ItemCarritoId = i.ItemCarritoId,
                ProductoId = i.ProductoId,
                NombreProducto = i.Producto?.Nombre ?? string.Empty,
                Marca = i.Producto?.Marca ?? string.Empty,
                ImagenUrl = i.Producto?.ImagenUrl,
                StockActual = i.Producto?.StockActual ?? 0,
                PrecioUnitario = i.Producto?.Precio ?? i.PrecioUnitario,
                Cantidad = i.Cantidad
            }).ToList()
        };
    }

    /// <summary>
    /// Obtener el carrito activo del usuario autenticado desde PostgreSQL (expira automáticamente tras 10 días de inactividad - HU-08).
    /// </summary>
    [HttpGet]
    public async Task<ActionResult<CarritoDto>> GetMiCarrito(CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para consultar tu carrito." });
        }

        var carrito = await _unitOfWork.Carritos.GetCarritoActivoByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        return Ok(MapCarritoDto(carrito, usuarioId.Value));
    }

    /// <summary>
    /// Agregar un producto al carrito de compras del usuario autenticado (persistido en PostgreSQL).
    /// </summary>
    [HttpPost("items")]
    public async Task<ActionResult<CarritoDto>> AgregarItem([FromBody] AgregarItemCarritoCommand command)
    {
        var usuarioId = _currentUserService.UsuarioId ?? command.UsuarioId;
        var carrito = await _mediator.Send(command with { UsuarioId = usuarioId });
        return Ok(carrito);
    }

    /// <summary>
    /// Actualizar la cantidad exacta de un producto en el carrito activo de PostgreSQL, validando stock máximo (HU-08).
    /// Si cantidad &lt;= 0, elimina el ítem del carrito.
    /// </summary>
    [HttpPut("items/{productoId:int}")]
    public async Task<ActionResult<CarritoDto>> ActualizarCantidadItem(
        int productoId,
        [FromBody] ActualizarCantidadCarritoRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para modificar tu carrito." });
        }

        var carrito = await _unitOfWork.Carritos.GetCarritoActivoByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        if (carrito == null)
        {
            return Ok(MapCarritoDto(null, usuarioId.Value));
        }

        var item = carrito.Items.FirstOrDefault(i => i.ProductoId == productoId);
        if (item == null)
        {
            return Ok(MapCarritoDto(carrito, usuarioId.Value));
        }

        if (request.Cantidad <= 0)
        {
            carrito.Items.Remove(item);
        }
        else
        {
            var producto = await _unitOfWork.Productos.GetByIdAsync(productoId, cancellationToken);
            if (producto == null || !producto.Activo)
            {
                throw new BusinessRuleException("El producto ya no se encuentra disponible.");
            }

            if (request.Cantidad > producto.StockActual)
            {
                throw new BusinessRuleException($"No podés superar el stock disponible ({producto.StockActual} unidades) para '{producto.Nombre}'.");
            }

            item.Cantidad = request.Cantidad;
            item.PrecioUnitario = producto.Precio;
        }

        carrito.FechaCreacion = DateTime.UtcNow;
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok(MapCarritoDto(carrito, usuarioId.Value));
    }

    /// <summary>
    /// Quitar un producto o restar unidades del carrito de compras.
    /// </summary>
    [HttpDelete("items")]
    public async Task<ActionResult<CarritoDto>> QuitarItem([FromBody] QuitarItemCarritoCommand command)
    {
        var usuarioId = _currentUserService.UsuarioId ?? command.UsuarioId;
        var carrito = await _mediator.Send(command with { UsuarioId = usuarioId });
        return Ok(carrito);
    }

    /// <summary>
    /// Vaciar completamente el carrito activo del usuario autenticado en PostgreSQL.
    /// </summary>
    [HttpDelete]
    public async Task<IActionResult> VaciarCarrito(CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized();
        }

        var carrito = await _unitOfWork.Carritos.GetCarritoActivoByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        if (carrito != null && carrito.Items.Any())
        {
            carrito.Items.Clear();
            carrito.FechaCreacion = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return NoContent();
    }

    /// <summary>
    /// Fusiona ítems del carrito de invitado con el carrito activo del cliente en PostgreSQL al iniciar sesión (HU-08).
    /// </summary>
    [HttpPost("sincronizar")]
    public async Task<ActionResult<CarritoDto>> SincronizarCarrito(
        [FromBody] SincronizarCarritoRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para sincronizar el carrito." });
        }

        var carrito = await _unitOfWork.Carritos.GetCarritoActivoByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        if (request.Items != null && request.Items.Count > 0)
        {
            if (carrito == null)
            {
                carrito = new Domain.Entities.Carrito
                {
                    UsuarioId = usuarioId.Value,
                    FechaCreacion = DateTime.UtcNow,
                    Estado = EstadoCarrito.Activo
                };
                await _unitOfWork.Carritos.AddAsync(carrito, cancellationToken);
            }

            foreach (var itemReq in request.Items.Where(i => i.ProductoId > 0 && i.Cantidad > 0))
            {
                var producto = await _unitOfWork.Productos.GetByIdAsync(itemReq.ProductoId, cancellationToken);
                if (producto == null || !producto.Activo || producto.StockActual <= 0)
                {
                    continue;
                }

                var existente = carrito.Items.FirstOrDefault(i => i.ProductoId == producto.ProductoId);
                if (existente != null)
                {
                    existente.Cantidad = Math.Min(producto.StockActual, existente.Cantidad + itemReq.Cantidad);
                    existente.PrecioUnitario = producto.Precio;
                }
                else
                {
                    carrito.Items.Add(new ItemCarrito
                    {
                        Carrito = carrito,
                        ProductoId = producto.ProductoId,
                        Producto = producto,
                        Cantidad = Math.Min(producto.StockActual, itemReq.Cantidad),
                        PrecioUnitario = producto.Precio
                    });
                }
            }

            carrito.FechaCreacion = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return Ok(MapCarritoDto(carrito, usuarioId.Value));
    }

    /// <summary>
    /// Listar los cupones de descuento activos y vigentes disponibles para el usuario autenticado.
    /// </summary>
    [HttpGet("mis-cupones")]
    public async Task<ActionResult<IReadOnlyList<CuponDisponibleDto>>> GetMisCupones(CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized();
        }

        var cupones = await _unitOfWork.Cupones.GetActivosByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        var resultado = cupones.Select(c => new CuponDisponibleDto
        {
            CuponId = c.CuponId,
            Codigo = c.Codigo,
            Descuento = c.Descuento,
            EsPorcentaje = c.Descuento > 0m && c.Descuento <= 100m,
            FechaExpiracion = c.FechaExpiracion
        }).ToList();

        return Ok(resultado);
    }

    /// <summary>
    /// Convertir el carrito de compras en una Orden de Compra y descontar el stock. Validación anti-IDOR (RNF-03).
    /// </summary>
    [HttpPost("orden")]
    public async Task<ActionResult<OrdenCompraDto>> GenerarOrdenCompra([FromBody] GenerarOrdenCompraCommand command)
    {
        if (!_currentUserService.UsuarioId.HasValue)
        {
            return Unauthorized();
        }

        var comandoSeguro = command with { UsuarioId = _currentUserService.UsuarioId.Value };
        var orden = await _mediator.Send(comandoSeguro);
        return CreatedAtAction(nameof(GenerarOrdenCompra), new { id = orden.OrdenId }, orden);
    }

    /// <summary>
    /// Crea directamente una Orden de Compra en PostgreSQL a partir de los productos del carrito del frontend,
    /// valida y descuenta stock, suma envío y devuelve el OrdenId real para iniciar el checkout en Mercado Pago.
    /// </summary>
    [HttpPost("checkout-directo")]
    public async Task<ActionResult<OrdenCompraDto>> CheckoutDirecto([FromBody] CheckoutDirectoRequest request, CancellationToken cancellationToken)
    {
        bool esStaff = _currentUserService.EstaEnRol("Administrador") || _currentUserService.EstaEnRol("Recepcionista");
        var usuarioId = esStaff
            ? (request.UsuarioId ?? _currentUserService.UsuarioId)
            : _currentUserService.UsuarioId;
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

            // RF-07: Emitir alerta administrativa inmediata si el producto cae al umbral de stock mínimo
            if (producto.StockActual <= producto.StockMinimo)
            {
                var admins = await _unitOfWork.Usuarios.GetByRolAsync(RolUsuario.Administrador, cancellationToken);
                foreach (var admin in admins.Where(a => a.Activo))
                {
                    await _unitOfWork.Notificaciones.AddAsync(new Notificacion
                    {
                        UsuarioId = admin.UsuarioId,
                        Mensaje = $"ALERTA DE INVENTARIO: El producto '{producto.Nombre}' alcanzó su umbral mínimo tras una venta (Stock actual: {producto.StockActual}, Mínimo: {producto.StockMinimo}).",
                        Tipo = TipoNotificacion.AlertaStock,
                        Leida = false,
                        Fecha = DateTime.UtcNow
                    }, cancellationToken);
                }
            }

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

        // Validar y marcar como usado el cupón de descuento si se envió código (HU-13 / HU-09)
        if (!string.IsNullOrWhiteSpace(request.CodigoCupon))
        {
            var cupon = await _unitOfWork.Cupones.GetByCodigoValidoAsync(request.CodigoCupon, usuarioId.Value, cancellationToken);
            if (cupon == null)
            {
                throw new BusinessRuleException($"El cupón '{request.CodigoCupon}' no es válido, se encuentra vencido o ya fue utilizado.");
            }

            bool esPorcentaje = cupon.Descuento > 0m && cupon.Descuento <= 100m;
            var descuentoCupon = esPorcentaje
                ? Math.Round(subtotal * (cupon.Descuento / 100m), 2)
                : Math.Min(subtotal, cupon.Descuento);

            descuento = Math.Min(subtotal, descuento + descuentoCupon);
            cupon.Estado = EstadoCupon.Usado;
            _unitOfWork.Cupones.Update(cupon);
        }

        orden.Total = Math.Max(0m, subtotal - descuento + costoEnvio);

        await _unitOfWork.OrdenesCompra.AddAsync(orden, cancellationToken);

        // Marcar como procesado el carrito activo en PostgreSQL para mantenerlo sincronizado
        var carritoActivo = await _unitOfWork.Carritos.GetCarritoActivoByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        if (carritoActivo != null)
        {
            carritoActivo.Estado = EstadoCarrito.Procesado;
            _unitOfWork.Carritos.Update(carritoActivo);
        }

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
        var usuarioId = _currentUserService.UsuarioId ?? command.UsuarioId;
        var resultado = await _mediator.Send(command with { UsuarioId = usuarioId });
        return Ok(resultado);
    }

    /// <summary>
    /// Listar las órdenes de compra del cliente autenticado directamente desde PostgreSQL (anti-IDOR RNF-03).
    /// </summary>
    [HttpGet("mis-ordenes")]
    public async Task<ActionResult<IReadOnlyList<OrdenCompraDto>>> GetMisOrdenes(CancellationToken cancellationToken)
    {
        var usuarioId = _currentUserService.UsuarioId;
        if (!usuarioId.HasValue)
        {
            return Unauthorized(new { message = "Debés iniciar sesión para consultar tus pedidos." });
        }

        var ordenes = await _unitOfWork.OrdenesCompra.GetByUsuarioIdAsync(usuarioId.Value, cancellationToken);
        var resultado = ordenes.Select(o =>
        {
            var ultimoPago = o.Pagos?.OrderByDescending(p => p.PagoId).FirstOrDefault();
            var estadoPago = ultimoPago?.Estado ?? (
                o.Estado == EstadoOrden.Pagada || o.Estado == EstadoOrden.EnPreparacion || o.Estado == EstadoOrden.Enviada || o.Estado == EstadoOrden.Entregada
                    ? EstadoPago.Aprobado
                    : (o.Estado == EstadoOrden.Cancelada ? EstadoPago.Rechazado : EstadoPago.Pendiente)
            );

            return new OrdenCompraDto
            {
                OrdenId = o.OrdenId,
                UsuarioId = o.UsuarioId,
                Fecha = o.Fecha,
                Total = o.Total,
                Estado = o.Estado,
                MedioPago = ultimoPago != null ? ultimoPago.Proveedor.ToString() : "MercadoPago",
                EstadoPago = estadoPago,
                ReferenciaExterna = ultimoPago?.ReferenciaExterna ?? $"ORD-{o.OrdenId}",
                FechaPago = ultimoPago?.FechaPago ?? (o.Estado != EstadoOrden.Pendiente ? o.Fecha : null),
                Detalles = o.Detalles.Select(d => new DetalleOrdenDto
                {
                    DetalleId = d.DetalleId,
                    ProductoId = d.ProductoId,
                    NombreProducto = d.Producto?.Nombre ?? $"Producto #{d.ProductoId}",
                    ImagenUrl = d.Producto?.ImagenUrl,
                    Marca = d.Producto?.Marca,
                    Cantidad = d.Cantidad,
                    PrecioUnitario = d.PrecioUnitario
                }).ToList()
            };
        }).ToList();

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
    public string? CodigoCupon { get; set; }
}

public class ActualizarCantidadCarritoRequest
{
    public int Cantidad { get; set; }
}

public class SincronizarCarritoRequest
{
    public List<CheckoutDirectoItemRequest> Items { get; set; } = new();
}

public class CuponDisponibleDto
{
    public int CuponId { get; set; }
    public string Codigo { get; set; } = string.Empty;
    public decimal Descuento { get; set; }
    public bool EsPorcentaje { get; set; }
    public DateTime FechaExpiracion { get; set; }
}
