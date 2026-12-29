using System.Security.Claims;
using System.Threading.RateLimiting;
using Folego.Api;
using Folego.Infra;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddDbContext<FolegoDb>((sp, o) => o.UseMySql(
    sp.GetRequiredService<IConfiguration>().GetConnectionString("Folego"), FolegoDb.Versao));
builder.Services.AddScoped<Sincronizador>();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    foreach (var c in Sincronizador.Json.Converters) o.SerializerOptions.Converters.Add(c);
});
builder.Services.AddAuthorization();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new()
    {
        ValidIssuer = "folego",
        ValidAudience = "folego",
        IssuerSigningKey = Acesso.Chave(builder.Configuration),
        ClockSkew = TimeSpan.FromSeconds(30),
    };
});
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origens").Get<string[]>() ?? [])
    .WithHeaders("Authorization", "Content-Type", "X-Cliente").AllowAnyMethod().AllowCredentials()));
builder.Services.AddRateLimiter(o =>
{
    o.AddPolicy("acesso", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "",
        _ => new()
        {
            PermitLimit = http.RequestServices.GetRequiredService<IConfiguration>().GetValue("Acesso:TentativasPorMinuto", 10),
            Window = TimeSpan.FromMinutes(1),
        }));
    o.OnRejected = async (c, ct) =>
    {
        c.HttpContext.Response.StatusCode = 429;
        await c.HttpContext.Response.WriteAsJsonAsync(new { Mensagem = "Muitas tentativas. Espere um minuto e tente de novo." }, ct);
    };
});

var app = builder.Build();

if (app.Configuration.GetValue("Banco:AplicarMigrations", false))
{
    using var escopo = app.Services.CreateScope();
    await escopo.ServiceProvider.GetRequiredService<FolegoDb>().Database.MigrateAsync();
}

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler(e => e.Run(c =>
    {
        c.Response.StatusCode = 500;
        return c.Response.WriteAsJsonAsync(new { Mensagem = "Algo não saiu como esperado. Tente de novo em instantes." });
    }));
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/saude", async (FolegoDb db) =>
    await db.Database.CanConnectAsync() ? Results.Ok(new { Ok = true }) : Results.StatusCode(503));
app.MapAcesso();

var sync = app.MapGroup("/api/sync").RequireAuthorization();
sync.MapGet("/", (long desde, ClaimsPrincipal eu, Sincronizador s) => s.Baixar(eu.UsuarioId(), desde));
sync.MapPost("/", async (List<Mutacao> mutacoes, ClaimsPrincipal eu, Sincronizador s) =>
    mutacoes.Count > Sincronizador.MaximoPorLote
        ? Acesso.Falha($"Envie no máximo {Sincronizador.MaximoPorLote} alterações por vez.")
        : Results.Ok(await s.Enviar(eu.UsuarioId(), mutacoes)));

// Rotas do app web, quando publicado em wwwroot; o que for /api e não existir continua 404.
app.Map("/api/{**resto}", () => Results.NotFound());
app.MapFallbackToFile("index.html");

app.Run();

public partial class Program;
