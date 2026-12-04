using Estetica.Application.Interfaces;
using Estetica.Domain.Entities;
using Estetica.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Estetica.Infrastructure.Data;

public static class DbSeeder
{
    public static async Task SeedAsync(IServiceProvider serviceProvider)
    {
        using var scope = serviceProvider.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var passwordHasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
        var logger = scope.ServiceProvider.GetRequiredService<ILogger<ApplicationDbContext>>();

        try
        {
            // 0. Asegurar columnas opcionales y tabla de Configuración Global si no existen
            try
            {
                await context.Database.ExecuteSqlRawAsync(
                    "ALTER TABLE \"Productos\" ADD COLUMN IF NOT EXISTS \"ParaQueSirve\" text; " +
                    "ALTER TABLE \"Productos\" ADD COLUMN IF NOT EXISTS \"ImagenUrl\" text; " +
                    "ALTER TABLE \"Servicios\" ADD COLUMN IF NOT EXISTS \"ParaQueSirve\" text; " +
                    "ALTER TABLE \"Servicios\" ADD COLUMN IF NOT EXISTS \"ImagenUrl\" text; " +
                    "CREATE TABLE IF NOT EXISTS \"ConfiguracionesSistema\" (" +
                    "\"ConfiguracionId\" integer PRIMARY KEY, " +
                    "\"DatosJson\" text NOT NULL, " +
                    "\"UltimaActualizacion\" timestamp with time zone NOT NULL, " +
                    "\"ActualizadoPor\" text NOT NULL);");
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Aviso de inicialización de esquema opcional (Productos, Servicios y ConfiguracionesSistema).");
            }

            // 1. Tipos de Piel
            if (!await context.TiposPiel.AnyAsync())
            {
                var tipos = new[]
                {
                    new TipoPiel { Nombre = TipoPielEnum.Normal },
                    new TipoPiel { Nombre = TipoPielEnum.Seca },
                    new TipoPiel { Nombre = TipoPielEnum.Grasa },
                    new TipoPiel { Nombre = TipoPielEnum.Mixta },
                    new TipoPiel { Nombre = TipoPielEnum.Sensible }
                };
                await context.TiposPiel.AddRangeAsync(tipos);
                await context.SaveChangesAsync();
            }

            // 2. Cabinas
            if (!await context.Cabinas.AnyAsync())
            {
                var cabinas = new[]
                {
                    new Cabina { Nombre = "Cabina 1 - Facial", Descripcion = "Equipada con vaporizador de ozono y radiofrecuencia", Estado = EstadoCabina.Disponible },
                    new Cabina { Nombre = "Cabina 2 - Corporal", Descripcion = "Equipada para masajes, drenaje y aparatología corporal", Estado = EstadoCabina.Disponible },
                    new Cabina { Nombre = "Cabina 3 - Spa Relax", Descripcion = "Ambiente holístico para aromaterapia y relajación", Estado = EstadoCabina.Disponible }
                };
                await context.Cabinas.AddRangeAsync(cabinas);
                await context.SaveChangesAsync();
            }

            // 3. Usuarios base (Admin, Profesional, Cliente)
            Usuario? adminUser = await context.Usuarios.FirstOrDefaultAsync(u => u.Email == "admin@estetica.com");
            if (adminUser == null)
            {
                adminUser = new Usuario
                {
                    Nombre = "Administradora",
                    Apellido = "Principal",
                    Email = "admin@estetica.com",
                    Telefono = "+5491112345678",
                    Rol = RolUsuario.Administrador,
                    PasswordHash = passwordHasher.Hash("Admin123!"),
                    Activo = true,
                    FechaRegistro = DateTime.UtcNow
                };
                await context.Usuarios.AddAsync(adminUser);
                await context.SaveChangesAsync();
            }

            Usuario? profUser = await context.Usuarios.FirstOrDefaultAsync(u => u.Email == "profesional@estetica.com");
            if (profUser == null)
            {
                profUser = new Usuario
                {
                    Nombre = "Dra. Camila",
                    Apellido = "Rossi",
                    Email = "profesional@estetica.com",
                    Telefono = "+5491122334455",
                    Rol = RolUsuario.Profesional,
                    PasswordHash = passwordHasher.Hash("Pro123!"),
                    Activo = true,
                    FechaRegistro = DateTime.UtcNow
                };
                await context.Usuarios.AddAsync(profUser);
                await context.SaveChangesAsync();

                var profesional = new Profesional
                {
                    UsuarioId = profUser.UsuarioId,
                    Especialidad = "Dermatocosmiatría y Estética Avanzada",
                    Activo = true
                };
                await context.Profesionales.AddAsync(profesional);
                await context.SaveChangesAsync();
            }

            // Profesionales adicionales para pruebas de gestión
            if (!await context.Usuarios.AnyAsync(u => u.Email == "marcos.benitez@estetica.com"))
            {
                var marcosUser = new Usuario
                {
                    Nombre = "Lic. Marcos",
                    Apellido = "Benítez",
                    Email = "marcos.benitez@estetica.com",
                    Telefono = "+5491133445566",
                    Rol = RolUsuario.Profesional,
                    PasswordHash = passwordHasher.Hash("Pro123!"),
                    Activo = true,
                    FechaRegistro = DateTime.UtcNow.AddDays(-30)
                };
                await context.Usuarios.AddAsync(marcosUser);
                await context.SaveChangesAsync();

                await context.Profesionales.AddAsync(new Profesional
                {
                    UsuarioId = marcosUser.UsuarioId,
                    Especialidad = "Cosmiatría y Peeling Químico",
                    Activo = true
                });
                await context.SaveChangesAsync();
            }

            if (!await context.Usuarios.AnyAsync(u => u.Email == "luciana.herrera@estetica.com"))
            {
                var lucianaUser = new Usuario
                {
                    Nombre = "Dra. Luciana",
                    Apellido = "Herrera",
                    Email = "luciana.herrera@estetica.com",
                    Telefono = "+5491144556677",
                    Rol = RolUsuario.Profesional,
                    PasswordHash = passwordHasher.Hash("Pro123!"),
                    Activo = true,
                    FechaRegistro = DateTime.UtcNow.AddDays(-20)
                };
                await context.Usuarios.AddAsync(lucianaUser);
                await context.SaveChangesAsync();

                await context.Profesionales.AddAsync(new Profesional
                {
                    UsuarioId = lucianaUser.UsuarioId,
                    Especialidad = "Aparatología, Lifting y Rejuvenecimiento",
                    Activo = true
                });
                await context.SaveChangesAsync();
            }

            Usuario? clienteUser = await context.Usuarios.FirstOrDefaultAsync(u => u.Email == "cliente@estetica.com");
            if (clienteUser == null)
            {
                clienteUser = new Usuario
                {
                    Nombre = "Valentina",
                    Apellido = "Gómez",
                    Email = "cliente@estetica.com",
                    Telefono = "+5491199887766",
                    Rol = RolUsuario.Cliente,
                    PasswordHash = passwordHasher.Hash("Cliente123!"),
                    Activo = true,
                    FechaRegistro = DateTime.UtcNow
                };
                await context.Usuarios.AddAsync(clienteUser);
                await context.SaveChangesAsync();

                // Tarjeta de fidelización inicial con 3 estampitas
                var fidelizacion = new Fidelizacion
                {
                    UsuarioId = clienteUser.UsuarioId,
                    EstampitasActuales = 3,
                    UltimaActualizacion = DateTime.UtcNow
                };
                await context.Fidelizaciones.AddAsync(fidelizacion);
                await context.SaveChangesAsync();
            }
            else
            {
                // Sincronizar contraseña documentada y desbloquear si estaba bloqueado
                clienteUser.PasswordHash = passwordHasher.Hash("Cliente123!");
                clienteUser.Activo = true;
                clienteUser.Bloqueado = false;
                clienteUser.IntentosFallidos = 0;
                await context.SaveChangesAsync();
            }

            // Diagnóstico dermatológico inicial para el cliente de prueba (HU-11)
            var clienteTest = await context.Usuarios.FirstOrDefaultAsync(u => u.Email == "cliente@estetica.com");
            if (clienteTest != null && !await context.DiagnosticosPiel.AnyAsync(d => d.UsuarioId == clienteTest.UsuarioId))
            {
                var tipoPielMixta = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Mixta);
                if (tipoPielMixta != null)
                {
                    var diagInicial = new DiagnosticoPiel
                    {
                        UsuarioId = clienteTest.UsuarioId,
                        TipoPielId = tipoPielMixta.TipoPielId,
                        Resultado = "Biotipo cutáneo mixto: zona T con leve brillo sebáceo, mejillas con tendencia a deshidratación y poros visibles en nariz.",
                        Alergias = "Fragancias sintéticas fuertes, Parabenos",
                        Fecha = DateTime.UtcNow
                    };
                    await context.DiagnosticosPiel.AddAsync(diagInicial);
                    await context.SaveChangesAsync();
                }
            }

            // 4. Servicios estéticos
            if (!await context.Servicios.AnyAsync())
            {
                var servicios = new[]
                {
                    new Servicio
                    {
                        Nombre = "Limpieza Facial Profunda",
                        Descripcion = "Higiene cutánea completa con punta de diamante, extracción suave y máscara descongestiva.",
                        ParaQueSirve = "Remueve impurezas, células muertas y puntos negros, desobstruyendo los poros y devolviendo vitalidad y oxigenación a la piel.",
                        ImagenUrl = "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=800",
                        Precio = 4500m,
                        DuracionMin = 60,
                        Activo = true
                    },
                    new Servicio
                    {
                        Nombre = "Masaje Relajante & Descontracturante",
                        Descripcion = "Sesión corporal con aceites esenciales botánicos y piedras calientes para aliviar tensiones.",
                        ParaQueSirve = "Alivia contracturas musculares, reduce el estrés físico y mental, y estimula la circulación sanguínea mediante maniobras lentas y profundas.",
                        ImagenUrl = "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800",
                        Precio = 5200m,
                        DuracionMin = 50,
                        Activo = true
                    },
                    new Servicio
                    {
                        Nombre = "Drenaje Linfático Manual",
                        Descripcion = "Técnica manual especializada para reducir retención de líquidos y mejorar circulación.",
                        ParaQueSirve = "Favorece la eliminación de toxinas acumuladas, combate la retención de líquidos, disminuye edemas y alivia piernas cansadas.",
                        ImagenUrl = "https://images.unsplash.com/photo-1519823551278-64ac92734fb1?w=800",
                        Precio = 4800m,
                        DuracionMin = 45,
                        Activo = true
                    },
                    new Servicio
                    {
                        Nombre = "Radiofrecuencia Facial Tensora",
                        Descripcion = "Estímulo térmico de colágeno y elastina para efecto lifting no invasivo y luminosidad.",
                        ParaQueSirve = "Reafirma el tejido dérmico, estimula la formación de nuevo colágeno, combate la flacidez facial y redefine el óvalo del rostro.",
                        ImagenUrl = "https://images.unsplash.com/photo-1512290900672-1f4153ae5891?w=800",
                        Precio = 6500m,
                        DuracionMin = 45,
                        Activo = true
                    },
                    new Servicio
                    {
                        Nombre = "Peeling Químico Renovador",
                        Descripcion = "Exfoliación química adaptada a cada biotipo cutáneo para unificar tono y textura.",
                        ParaQueSirve = "Acelera la renovación celular, aclara manchas solares o de acné, suaviza arrugas finas y aporta un brillo radiante y parejo.",
                        ImagenUrl = "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=800",
                        Precio = 5800m,
                        DuracionMin = 40,
                        Activo = true
                    }
                };
                await context.Servicios.AddRangeAsync(servicios);
                await context.SaveChangesAsync();
            }
            else
            {
                var s1 = await context.Servicios.FirstOrDefaultAsync(s => s.Nombre == "Limpieza Facial Profunda");
                if (s1 != null && string.IsNullOrEmpty(s1.ParaQueSirve))
                {
                    s1.ParaQueSirve = "Remueve impurezas, células muertas y puntos negros, desobstruyendo los poros y devolviendo vitalidad y oxigenación a la piel.";
                    s1.ImagenUrl = "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=800";
                }
                var s2 = await context.Servicios.FirstOrDefaultAsync(s => s.Nombre == "Masaje Relajante & Descontracturante");
                if (s2 != null && string.IsNullOrEmpty(s2.ParaQueSirve))
                {
                    s2.ParaQueSirve = "Alivia contracturas musculares, reduce el estrés físico y mental, y estimula la circulación sanguínea mediante maniobras lentas y profundas.";
                    s2.ImagenUrl = "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800";
                }
                var s3 = await context.Servicios.FirstOrDefaultAsync(s => s.Nombre == "Drenaje Linfático Manual");
                if (s3 != null && string.IsNullOrEmpty(s3.ParaQueSirve))
                {
                    s3.ParaQueSirve = "Favorece la eliminación de toxinas acumuladas, combate la retención de líquidos, disminuye edemas y alivia piernas cansadas.";
                    s3.ImagenUrl = "https://images.unsplash.com/photo-1519823551278-64ac92734fb1?w=800";
                }
                var s4 = await context.Servicios.FirstOrDefaultAsync(s => s.Nombre == "Radiofrecuencia Facial Tensora");
                if (s4 != null && string.IsNullOrEmpty(s4.ParaQueSirve))
                {
                    s4.ParaQueSirve = "Reafirma el tejido dérmico, estimula la formación de nuevo colágeno, combate la flacidez facial y redefine el óvalo del rostro.";
                    s4.ImagenUrl = "https://images.unsplash.com/photo-1512290900672-1f4153ae5891?w=800";
                }
                var s5 = await context.Servicios.FirstOrDefaultAsync(s => s.Nombre == "Peeling Químico Renovador");
                if (s5 != null && string.IsNullOrEmpty(s5.ParaQueSirve))
                {
                    s5.ParaQueSirve = "Acelera la renovación celular, aclara manchas solares o de acné, suaviza arrugas finas y aporta un brillo radiante y parejo.";
                    s5.ImagenUrl = "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=800";
                }
                await context.SaveChangesAsync();
            }

            // 5. Productos de catálogo
            if (!await context.Productos.AnyAsync())
            {
                var p1 = new Producto
                {
                    Nombre = "Crema Hidratante Premium",
                    Marca = "La Roche-Posay",
                    Descripcion = "Crema hidratante intensiva con ácido hialurónico y ceramidas para restaurar la barrera cutánea.",
                    Precio = 2500m,
                    StockActual = 45,
                    StockMinimo = 10,
                    Activo = true
                };

                var p2 = new Producto
                {
                    Nombre = "Sérum Vitamina C Pura",
                    Marca = "Vichy",
                    Descripcion = "Sérum antioxidante concentrado con 15% de vitamina C para iluminar y combatir radicales libres.",
                    Precio = 3200m,
                    StockActual = 28,
                    StockMinimo = 8,
                    Activo = true
                };

                var p3 = new Producto
                {
                    Nombre = "Protector Solar FPS 50+ Toque Seco",
                    Marca = "Eucerin",
                    Descripcion = "Fotoprotección de amplio espectro contra rayos UVA/UVB con acabado mate no graso.",
                    Precio = 1800m,
                    StockActual = 62,
                    StockMinimo = 15,
                    Activo = true
                };

                var p4 = new Producto
                {
                    Nombre = "Aceite Esencial Puro Lavanda",
                    Marca = "doTERRA",
                    Descripcion = "Aceite 100% puro de lavanda francesa para aromaterapia, relajación y calmar la piel.",
                    Precio = 1500m,
                    StockActual = 8,
                    StockMinimo = 10,
                    Activo = true
                };

                var p5 = new Producto
                {
                    Nombre = "Exfoliante Corporal Sales Marinas",
                    Marca = "The Body Shop",
                    Descripcion = "Exfoliante revitalizante enriquecido con microcristales marinos y manteca de karité.",
                    Precio = 2100m,
                    StockActual = 33,
                    StockMinimo = 10,
                    Activo = true
                };

                var p6 = new Producto
                {
                    Nombre = "Máscara Facial Arcilla Purificante",
                    Marca = "Natura",
                    Descripcion = "Máscara mineral de arcilla caolín para purificar poros y regular el exceso de sebo.",
                    Precio = 1900m,
                    StockActual = 5,
                    StockMinimo = 8,
                    Activo = true
                };

                await context.Productos.AddRangeAsync(p1, p2, p3, p4, p5, p6);
                await context.SaveChangesAsync();

                // Asociar biotipos de piel a productos
                var tipoSeca = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Seca);
                var tipoNormal = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Normal);
                var tipoGrasa = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Grasa);
                var tipoMixta = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Mixta);
                var tipoSensible = await context.TiposPiel.FirstOrDefaultAsync(t => t.Nombre == TipoPielEnum.Sensible);

                if (tipoSeca != null && tipoNormal != null)
                {
                    await context.ProductosTiposPiel.AddRangeAsync(
                        new ProductoTipoPiel { ProductoId = p1.ProductoId, TipoPielId = tipoSeca.TipoPielId },
                        new ProductoTipoPiel { ProductoId = p1.ProductoId, TipoPielId = tipoNormal.TipoPielId }
                    );
                }

                if (tipoMixta != null && tipoNormal != null)
                {
                    await context.ProductosTiposPiel.AddRangeAsync(
                        new ProductoTipoPiel { ProductoId = p2.ProductoId, TipoPielId = tipoMixta.TipoPielId },
                        new ProductoTipoPiel { ProductoId = p2.ProductoId, TipoPielId = tipoNormal.TipoPielId }
                    );
                }

                if (tipoGrasa != null && tipoMixta != null)
                {
                    await context.ProductosTiposPiel.AddRangeAsync(
                        new ProductoTipoPiel { ProductoId = p6.ProductoId, TipoPielId = tipoGrasa.TipoPielId },
                        new ProductoTipoPiel { ProductoId = p6.ProductoId, TipoPielId = tipoMixta.TipoPielId }
                    );
                }

                await context.SaveChangesAsync();
            }

            // Actualizar ParaQueSirve e ImagenUrl para productos existentes que tengan null
            var productosSinDetalle = await context.Productos.Where(p => p.ParaQueSirve == null).ToListAsync();
            foreach (var prod in productosSinDetalle)
            {
                if (prod.Nombre.Contains("Hidratante"))
                {
                    prod.ParaQueSirve = "Hidratación profunda, restauración de la barrera cutánea y prevención de tirantez.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1608248597359-242858b2e1bf?w=500&auto=format&fit=crop&q=80";
                }
                else if (prod.Nombre.Contains("Vitamina C"))
                {
                    prod.ParaQueSirve = "Aporta luminosidad, combate manchas superficiales, unifica el tono y protege del fotoenvejecimiento.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=500&auto=format&fit=crop&q=80";
                }
                else if (prod.Nombre.Contains("Solar"))
                {
                    prod.ParaQueSirve = "Protección solar diaria de amplio espectro para prevenir manchas solares, arrugas y daño celular.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1556228720-195a672e8a03?w=500&auto=format&fit=crop&q=80";
                }
                else if (prod.Nombre.Contains("Lavanda"))
                {
                    prod.ParaQueSirve = "Alivio de tensiones, relajación muscular y efecto calmante sobre pieles irritadas o reactivas.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?w=500&auto=format&fit=crop&q=80";
                }
                else if (prod.Nombre.Contains("Exfoliante"))
                {
                    prod.ParaQueSirve = "Elimina células muertas, suaviza la textura de la piel corporal y estimula la renovación celular.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&auto=format&fit=crop&q=80";
                }
                else
                {
                    prod.ParaQueSirve = "Cuidado dermoestético avanzado, nutrición y purificación cutánea profunda.";
                    prod.ImagenUrl ??= "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&auto=format&fit=crop&q=80";
                }
            }
            if (productosSinDetalle.Count > 0)
            {
                await context.SaveChangesAsync();
            }

            // 6. Clientes adicionales para pruebas
            var clientesNuevos = new[]
            {
                new { Nombre = "María", Apellido = "González", Email = "maria.gonzalez@email.com", Tel = "+5491123456789" },
                new { Nombre = "Ana", Apellido = "Rodríguez", Email = "ana.rodriguez@email.com", Tel = "+5491134567890" },
                new { Nombre = "Laura", Apellido = "Fernández", Email = "laura.fernandez@email.com", Tel = "+5491145678901" },
                new { Nombre = "Sofía", Apellido = "Pérez", Email = "sofia.perez@email.com", Tel = "+5491156789012" }
            };

            foreach (var cl in clientesNuevos)
            {
                if (!await context.Usuarios.AnyAsync(u => u.Email == cl.Email))
                {
                    var u = new Usuario
                    {
                        Nombre = cl.Nombre,
                        Apellido = cl.Apellido,
                        Email = cl.Email,
                        Telefono = cl.Tel,
                        Rol = RolUsuario.Cliente,
                        PasswordHash = passwordHasher.Hash("Cliente123!"),
                        Activo = true,
                        FechaRegistro = DateTime.UtcNow.AddDays(-15)
                    };
                    await context.Usuarios.AddAsync(u);
                    await context.SaveChangesAsync();

                    await context.Fidelizaciones.AddAsync(new Fidelizacion
                    {
                        UsuarioId = u.UsuarioId,
                        EstampitasActuales = 4,
                        UltimaActualizacion = DateTime.UtcNow
                    });
                    await context.SaveChangesAsync();
                }
            }

            // 7. Turnos de ejemplo para agenda y métricas
            if (!await context.Turnos.AnyAsync())
            {
                var prof = await context.Profesionales.Include(p => p.Usuario).FirstOrDefaultAsync();
                var cabinasList = await context.Cabinas.ToListAsync();
                var serviciosList = await context.Servicios.ToListAsync();
                var clientesList = await context.Usuarios.Where(u => u.Rol == RolUsuario.Cliente).ToListAsync();

                if (prof != null && cabinasList.Count > 0 && serviciosList.Count > 0 && clientesList.Count > 0)
                {
                    var c1 = clientesList.First();
                    var c2 = clientesList.Skip(1).FirstOrDefault() ?? c1;
                    var c3 = clientesList.Skip(2).FirstOrDefault() ?? c1;

                    var hoy = DateTime.UtcNow.Date;

                    var t1 = new Turno
                    {
                        UsuarioId = c1.UsuarioId,
                        ProfesionalId = prof.ProfesionalId,
                        CabinaId = cabinasList[0].CabinaId,
                        FechaHoraInicio = hoy.AddHours(10),
                        FechaHoraFin = hoy.AddHours(11),
                        Estado = EstadoTurno.Confirmado,
                        Total = serviciosList[0].Precio,
                        FechaCreacion = hoy.AddDays(-1),
                    };
                    t1.TurnoServicios.Add(new TurnoServicio { ServicioId = serviciosList[0].ServicioId, Turno = t1 });

                    var t2 = new Turno
                    {
                        UsuarioId = c2.UsuarioId,
                        ProfesionalId = prof.ProfesionalId,
                        CabinaId = cabinasList[Math.Min(1, cabinasList.Count - 1)].CabinaId,
                        FechaHoraInicio = hoy.AddHours(11).AddMinutes(30),
                        FechaHoraFin = hoy.AddHours(12).AddMinutes(30),
                        Estado = EstadoTurno.Pendiente,
                        Total = serviciosList[Math.Min(1, serviciosList.Count - 1)].Precio,
                        FechaCreacion = hoy.AddHours(-1),
                    };
                    t2.TurnoServicios.Add(new TurnoServicio { ServicioId = serviciosList[Math.Min(1, serviciosList.Count - 1)].ServicioId, Turno = t2 });

                    var t3 = new Turno
                    {
                        UsuarioId = c3.UsuarioId,
                        ProfesionalId = prof.ProfesionalId,
                        CabinaId = cabinasList[0].CabinaId,
                        FechaHoraInicio = hoy.AddHours(14),
                        FechaHoraFin = hoy.AddHours(15),
                        Estado = EstadoTurno.Confirmado,
                        Total = serviciosList[Math.Min(2, serviciosList.Count - 1)].Precio,
                        FechaCreacion = hoy.AddDays(-2),
                    };
                    t3.TurnoServicios.Add(new TurnoServicio { ServicioId = serviciosList[Math.Min(2, serviciosList.Count - 1)].ServicioId, Turno = t3 });

                    var t4 = new Turno
                    {
                        UsuarioId = c1.UsuarioId,
                        ProfesionalId = prof.ProfesionalId,
                        CabinaId = cabinasList[Math.Min(2, cabinasList.Count - 1)].CabinaId,
                        FechaHoraInicio = hoy.AddDays(1).AddHours(15),
                        FechaHoraFin = hoy.AddDays(1).AddHours(16),
                        Estado = EstadoTurno.Confirmado,
                        Total = serviciosList[Math.Min(3, serviciosList.Count - 1)].Precio,
                        FechaCreacion = hoy.AddDays(-1),
                    };
                    t4.TurnoServicios.Add(new TurnoServicio { ServicioId = serviciosList[Math.Min(3, serviciosList.Count - 1)].ServicioId, Turno = t4 });

                    await context.Turnos.AddRangeAsync(t1, t2, t3, t4);
                    await context.SaveChangesAsync();
                }
            }

            // 8. Clientes registrados este mes actual para métricas de nuevos registros
            var clientesMesActual = new[]
            {
                new { Nombre = "Camila", Apellido = "Torres", Email = "camila.torres@email.com", Tel = "+5491167890123" },
                new { Nombre = "Lucía", Apellido = "Méndez", Email = "lucia.mendez@email.com", Tel = "+5491178901234" }
            };

            foreach (var cl in clientesMesActual)
            {
                if (!await context.Usuarios.AnyAsync(u => u.Email == cl.Email))
                {
                    var u = new Usuario
                    {
                        Nombre = cl.Nombre,
                        Apellido = cl.Apellido,
                        Email = cl.Email,
                        Telefono = cl.Tel,
                        Rol = RolUsuario.Cliente,
                        PasswordHash = passwordHasher.Hash("Cliente123!"),
                        Activo = true,
                        FechaRegistro = DateTime.UtcNow.AddDays(-1)
                    };
                    await context.Usuarios.AddAsync(u);
                    await context.SaveChangesAsync();

                    await context.Fidelizaciones.AddAsync(new Fidelizacion
                    {
                        UsuarioId = u.UsuarioId,
                        EstampitasActuales = 1,
                        UltimaActualizacion = DateTime.UtcNow
                    });
                    await context.SaveChangesAsync();
                }
            }

            // 9. Órdenes de compra iniciales (Productos vendidos para desglose de ingresos)
            if (!await context.OrdenesCompra.AnyAsync())
            {
                var clientesList = await context.Usuarios.Where(u => u.Rol == RolUsuario.Cliente).ToListAsync();
                var productosList = await context.Productos.Where(p => p.Activo).ToListAsync();

                if (clientesList.Count > 0 && productosList.Count >= 2)
                {
                    var c1 = clientesList[0];
                    var c2 = clientesList.Count > 1 ? clientesList[1] : c1;

                    var p1 = productosList[0];
                    var p2 = productosList[1];
                    var p3 = productosList.Count > 2 ? productosList[2] : p1;

                    var orden1 = new OrdenCompra
                    {
                        UsuarioId = c1.UsuarioId,
                        Fecha = DateTime.UtcNow.AddDays(-2),
                        Estado = EstadoOrden.Pagada,
                        Total = p1.Precio * 2,
                    };
                    orden1.Detalles.Add(new DetalleOrden
                    {
                        OrdenCompra = orden1,
                        ProductoId = p1.ProductoId,
                        Cantidad = 2,
                        PrecioUnitario = p1.Precio
                    });

                    var orden2 = new OrdenCompra
                    {
                        UsuarioId = c2.UsuarioId,
                        Fecha = DateTime.UtcNow.AddHours(-6),
                        Estado = EstadoOrden.Pagada,
                        Total = p2.Precio,
                    };
                    orden2.Detalles.Add(new DetalleOrden
                    {
                        OrdenCompra = orden2,
                        ProductoId = p2.ProductoId,
                        Cantidad = 1,
                        PrecioUnitario = p2.Precio
                    });

                    var orden3 = new OrdenCompra
                    {
                        UsuarioId = c1.UsuarioId,
                        Fecha = DateTime.UtcNow.AddDays(-4),
                        Estado = EstadoOrden.Entregada,
                        Total = p3.Precio,
                    };
                    orden3.Detalles.Add(new DetalleOrden
                    {
                        OrdenCompra = orden3,
                        ProductoId = p3.ProductoId,
                        Cantidad = 1,
                        PrecioUnitario = p3.Precio
                    });

                    await context.OrdenesCompra.AddRangeAsync(orden1, orden2, orden3);
                    await context.SaveChangesAsync();
                }
            }

            // 10. Notificaciones y monitor centralizado de eventos para el Administrador
            if (!await context.Notificaciones.AnyAsync())
            {
                var admin = await context.Usuarios.FirstOrDefaultAsync(u => u.Rol == RolUsuario.Administrador);
                if (admin != null)
                {
                    var notificacionesIniciales = new List<Notificacion>
                    {
                        new Notificacion
                        {
                            UsuarioId = admin.UsuarioId,
                            Mensaje = "Pago de seña acreditado: $4.500 recibido vía Mercado Pago para el turno de Valentina Gómez.",
                            Tipo = TipoNotificacion.AlertaPago,
                            Leida = false,
                            Fecha = DateTime.UtcNow.AddMinutes(-20)
                        },
                        new Notificacion
                        {
                            UsuarioId = admin.UsuarioId,
                            Mensaje = "Alerta de inventario: 'Sérum Ácido Hialurónico Puro' cuenta con 3 unidades restantes (umbral mínimo: 5).",
                            Tipo = TipoNotificacion.AlertaStock,
                            Leida = false,
                            Fecha = DateTime.UtcNow.AddHours(-2)
                        },
                        new Notificacion
                        {
                            UsuarioId = admin.UsuarioId,
                            Mensaje = "Turno completado: Atendido por Dra. Camila Rossi y estampita QR acreditada exitosamente.",
                            Tipo = TipoNotificacion.ConfirmacionTurno,
                            Leida = false,
                            Fecha = DateTime.UtcNow.AddHours(-4)
                        },
                        new Notificacion
                        {
                            UsuarioId = admin.UsuarioId,
                            Mensaje = "Orden de compra #1002 de cosméticos abonada y lista para retiro en mostrador.",
                            Tipo = TipoNotificacion.ActualizacionOrden,
                            Leida = true,
                            Fecha = DateTime.UtcNow.AddDays(-1)
                        },
                        new Notificacion
                        {
                            UsuarioId = admin.UsuarioId,
                            Mensaje = "Auditoría del sistema y respaldo de datos completado exitosamente sin advertencias.",
                            Tipo = TipoNotificacion.Sistema,
                            Leida = true,
                            Fecha = DateTime.UtcNow.AddDays(-2)
                        }
                    };

                    await context.Notificaciones.AddRangeAsync(notificacionesIniciales);
                    await context.SaveChangesAsync();
                }
            }

            logger.LogInformation("Base de datos inicializada y sembrada con datos de prueba exitosamente.");
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Ocurrió un error al sembrar los datos iniciales en la base de datos.");
        }
    }
}
