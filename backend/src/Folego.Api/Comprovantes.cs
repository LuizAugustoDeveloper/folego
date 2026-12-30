using System.Security.Claims;
using Folego.Dominio;
using Folego.Infra;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Folego.Api;

public static class Comprovantes
{
    public const int TamanhoMaximo = 1_500_000;
    public record NovaFoto(Guid Id, byte[]? Imagem);

    public static void MapComprovantes(this WebApplication app)
    {
        var g = app.MapGroup("/api/comprovantes").RequireAuthorization().RequireRateLimiting("fotos");

        g.MapPost("/", async (NovaFoto p, ClaimsPrincipal eu, FolegoDb db, TimeProvider relogio, IConfiguration cfg) =>
        {
            var usuario = eu.UsuarioId();
            if (p.Id == Guid.Empty || p.Imagem is null || !EhJpeg(p.Imagem)) return Acesso.Falha("A foto não chegou inteira. Tire outra.");
            if (p.Imagem.Length > TamanhoMaximo) return Acesso.Falha("A foto ficou grande demais.", 413);

            var dono = await db.Comprovantes.Where(x => x.Id == p.Id).Select(x => (Guid?)x.UsuarioId).SingleOrDefaultAsync();
            // O reenvio depois de uma resposta perdida é normal; a foto já guardada não muda.
            if (dono is not null) return dono == usuario ? Results.NoContent() : Acesso.Falha("Esta foto não está disponível.");

            // Fotos que nenhuma compra usa mais. Um dia de folga: a compra pode ainda estar a caminho, ou alguém desfazer a exclusão.
            var agora = relogio.GetUtcNow().UtcDateTime;
            var ontem = agora.AddDays(-1);
            await db.Comprovantes
                .Where(x => x.UsuarioId == usuario && x.CriadoEm < ontem
                    && !db.Compras.Any(c => c.UsuarioId == usuario && c.ComprovanteId == x.Id && c.ExcluidoEm == null))
                .ExecuteDeleteAsync();

            var usado = await db.Comprovantes.Where(x => x.UsuarioId == usuario).SumAsync(x => (long)x.Imagem.Length);
            if (usado + p.Imagem.Length > cfg.GetValue("Comprovantes:MegasPorPessoa", 300) * 1_000_000L)
                return Acesso.Falha("O espaço das fotos acabou. Remova comprovantes antigos para guardar novos.", 413);

            db.Comprovantes.Add(new() { Id = p.Id, UsuarioId = usuario, CriadoEm = agora, Imagem = p.Imagem });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithMetadata(new RequestSizeLimitAttribute(TamanhoMaximo * 2));

        g.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal eu, FolegoDb db) =>
        {
            var usuario = eu.UsuarioId();
            var imagem = await db.Comprovantes.Where(x => x.Id == id && x.UsuarioId == usuario).Select(x => x.Imagem).SingleOrDefaultAsync();
            return imagem is null ? Acesso.Falha("A foto ainda não chegou aqui.", 404) : Results.Ok(new { Imagem = imagem });
        });
    }

    private static bool EhJpeg(byte[] b) => b.Length > 4 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF;
}
