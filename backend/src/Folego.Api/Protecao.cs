using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;

namespace Folego.Api;

/// <summary>
/// Conta as senhas erradas por e-mail, venha de onde vier. O limite por IP sozinho não segura quem troca de IP.
/// Fica em memória: reiniciar a API zera, o que é aceitável com uma instância só.
/// </summary>
public class FalhasPorConta(TimeProvider relogio, IConfiguration cfg)
{
    private static readonly TimeSpan Janela = TimeSpan.FromMinutes(15);
    private readonly ConcurrentDictionary<string, (int Falhas, DateTimeOffset Ate)> contas = new();
    private int Limite => cfg.GetValue("Acesso:FalhasPorConta", 10);

    // Só o resumo do e-mail fica na memória; o tamanho dele não importa.
    private static string Chave(string? email) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(email ?? "")));

    public bool Bloqueada(string? email) =>
        contas.TryGetValue(Chave(email), out var c) && c.Ate > relogio.GetUtcNow() && c.Falhas >= Limite;

    public void Errou(string? email)
    {
        var agora = relogio.GetUtcNow();
        if (contas.Count > 10_000)
            foreach (var (chave, c) in contas) if (c.Ate <= agora) contas.TryRemove(chave, out _);
        contas.AddOrUpdate(Chave(email), _ => (1, agora + Janela), (_, c) => c.Ate <= agora ? (1, agora + Janela) : (c.Falhas + 1, c.Ate));
    }

    public void Acertou(string? email) => contas.TryRemove(Chave(email), out _);
}

public static class Protecao
{
    // O react-native-web escreve estilos em tempo de execução; scripts, só os arquivos do próprio site.
    private const string Politica =
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
        "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

    public static void AddProtecao(this WebApplicationBuilder b)
    {
        b.Services.AddSingleton<FalhasPorConta>();
        b.Services.AddSingleton<CodigosDeSenha>();
        b.Services.AddSingleton<Carteiro>();
        // Só os arquivos públicos do site. Respostas da API ficam de fora: compressão com segredo em HTTPS dá pistas do conteúdo.
        b.Services.AddResponseCompression(o =>
        {
            o.EnableForHttps = true;
            o.MimeTypes = ["text/html", "text/css", "text/javascript", "application/javascript", "font/ttf", "application/x-font-ttf", "image/svg+xml"];
            o.Providers.Add<BrotliCompressionProvider>();
            o.Providers.Add<GzipCompressionProvider>();
        });
        b.Services.AddRateLimiter(o =>
        {
            PorMinuto("acesso", "Acesso:TentativasPorMinuto", 10, PorIp);
            PorMinuto("sessao", "Acesso:RenovacoesPorMinuto", 120, PorIp);
            PorMinuto("sync", "Sync:PorMinuto", 300, h => h.User.FindFirst("sub")?.Value ?? PorIp(h));
            PorMinuto("fotos", "Comprovantes:PorMinuto", 60, h => h.User.FindFirst("sub")?.Value ?? PorIp(h));
            o.OnRejected = async (c, ct) =>
            {
                c.HttpContext.Response.StatusCode = 429;
                await c.HttpContext.Response.WriteAsJsonAsync(new { Mensagem = "Muitas tentativas. Espere um minuto e tente de novo." }, ct);
            };

            void PorMinuto(string nome, string ajuste, int padrao, Func<HttpContext, string> quem) =>
                o.AddPolicy(nome, http => RateLimitPartition.GetFixedWindowLimiter(quem(http), _ => new()
                {
                    PermitLimit = http.RequestServices.GetRequiredService<IConfiguration>().GetValue(ajuste, padrao),
                    Window = TimeSpan.FromMinutes(1),
                }));
        });
    }

    private static string PorIp(HttpContext http) => http.Connection.RemoteIpAddress?.ToString() ?? "";

    public static void UseCabecalhos(this WebApplication app) => app.Use((http, proximo) =>
    {
        var h = http.Response.Headers;
        h.ContentSecurityPolicy = Politica;
        h.XContentTypeOptions = "nosniff";
        h.XFrameOptions = "DENY";
        h["Referrer-Policy"] = "no-referrer";
        h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
        // Dados financeiros não ficam em cache nenhum.
        if (http.Request.Path.StartsWithSegments("/api")) h.CacheControl = "no-store";
        return proximo();
    });

    /// <summary>O pacote tem o conteúdo no nome e pode ficar guardado; a página é conferida a cada visita.</summary>
    public static StaticFileOptions Arquivos() => new()
    {
        OnPrepareResponse = c => c.Context.Response.Headers.CacheControl =
            c.Context.Request.Path.StartsWithSegments("/_expo/static") || c.Context.Request.Path.StartsWithSegments("/assets") ? "public, max-age=31536000, immutable" : "no-cache",
    };
}
