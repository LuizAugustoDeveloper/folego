using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Folego.Dominio;
using Folego.Infra;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace Folego.Api;

public record PedidoCadastro(string? Nome, string? Email, string? Senha, string? Codigo);
public record PedidoEntrada(string? Email, string? Senha);
public record PedidoRenovacao(string? Token);
public record PedidoCodigo(string? Email);
public record PedidoRedefinir(string? Email, string? Codigo, string? Senha);
public record PedidoSenha(string? Atual, string? Nova);
public record RespostaAcesso(string Acesso, int ExpiraEmSegundos, string? Renovacao, Guid UsuarioId, string Nome);

public static class Acesso
{
    private const string Cookie = "folego_sessao";
    private static readonly TimeSpan ValidadeAcesso = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan ValidadeSessao = TimeSpan.FromDays(30);
    private static readonly TimeSpan Tolerancia = TimeSpan.FromMinutes(2);
    // Conferido quando o e-mail não existe, para a resposta levar o mesmo tempo.
    private static readonly string HashFalso = Senhas.Gerar(Guid.NewGuid().ToString());

    public static SymmetricSecurityKey Chave(IConfiguration c) =>
        c["Jwt:Chave"] is { Length: >= 32 } chave
            ? new(Encoding.UTF8.GetBytes(chave))
            : throw new InvalidOperationException("Configure Jwt:Chave com pelo menos 32 caracteres.");

    public static Guid UsuarioId(this ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue(JwtRegisteredClaimNames.Sub)!);

    public static IResult Falha(string mensagem, int status = 400) => Results.Json(new { Mensagem = mensagem }, statusCode: status);

    public static void MapAcesso(this WebApplication app)
    {
        var g = app.MapGroup("/api/acesso");

        g.MapGet("/estado", async (FolegoDb db, IConfiguration cfg, Carteiro carteiro) => new
        {
            PrecisaCadastro = !await db.Usuarios.AnyAsync(),
            PedeCodigo = !string.IsNullOrEmpty(cfg["Cadastro:Codigo"]),
            // Com um código de convite definido, cada pessoa cria o próprio acesso, com dados só dela.
            AceitaConvite = !string.IsNullOrEmpty(cfg["Cadastro:Codigo"]),
            RecuperaSenha = carteiro.Ativo,
        });

        g.MapPost("/cadastrar", async (PedidoCadastro p, FolegoDb db, HttpContext http, IConfiguration cfg, IWebHostEnvironment amb, TimeProvider relogio) =>
        {
            // Todo cadastro exige o código de convite. Sem código definido, só o primeiro, e só em desenvolvimento.
            var codigo = cfg["Cadastro:Codigo"];
            if (string.IsNullOrEmpty(codigo) ? !amb.IsDevelopment() : !Iguais(codigo, p.Codigo?.Trim()))
                return Falha("Confira o código de convite.", 403);
            var email = p.Email?.Trim().ToLowerInvariant() ?? "";
            if (Regras.Texto(p.Nome, "o seu nome", 80) is { } semNome) return Falha(semNome);
            if (!System.Net.Mail.MailAddress.TryCreate(email, out _) || email.Length > 200) return Falha("Confira o e-mail.");
            if (Senhas.Problema(p.Senha) is { } fraca) return Falha(fraca);

            await using var t = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            if (string.IsNullOrEmpty(codigo) && await db.Usuarios.AnyAsync()) return Falha("O cadastro está fechado. Peça um convite.", 409);
            if (await db.Usuarios.AnyAsync(x => x.Email == email)) return Falha("Este e-mail já tem acesso. Entre com ele.", 409);
            var agora = relogio.GetUtcNow().UtcDateTime;
            var u = new Usuario { Id = Guid.CreateVersion7(), Email = email, Nome = p.Nome!.Trim(), SenhaHash = Senhas.Gerar(p.Senha!), CriadoEm = agora };
            db.Usuarios.Add(u);
            DadosIniciais.Criar(db, u, agora);
            var resposta = AbrirSessao(db, u, http, cfg, agora);
            await db.SaveChangesAsync();
            await t.CommitAsync();
            return Results.Ok(resposta);
        }).RequireRateLimiting("acesso");

        g.MapPost("/entrar", async (PedidoEntrada p, FolegoDb db, HttpContext http, IConfiguration cfg, TimeProvider relogio, FalhasPorConta falhas) =>
        {
            var email = p.Email?.Trim().ToLowerInvariant();
            if (falhas.Bloqueada(email)) return Falha(MuitasFalhas, 429);
            var u = await db.Usuarios.SingleOrDefaultAsync(x => x.Email == email);
            if (!Senhas.Conferir(p.Senha ?? "", u?.SenhaHash ?? HashFalso) || u is null)
            {
                falhas.Errou(email);
                return Falha("E-mail ou senha não conferem.", 401);
            }
            falhas.Acertou(email);
            var resposta = AbrirSessao(db, u, http, cfg, relogio.GetUtcNow().UtcDateTime);
            await db.SaveChangesAsync();
            return Results.Ok(resposta);
        }).RequireRateLimiting("acesso");

        g.MapPost("/recuperar", async (PedidoCodigo p, FolegoDb db, CodigosDeSenha codigos, Carteiro carteiro) =>
        {
            if (!carteiro.Ativo) return Falha("A recuperação de senha não está ligada neste servidor.", 404);
            var email = p.Email?.Trim().ToLowerInvariant();
            var u = await db.Usuarios.SingleOrDefaultAsync(x => x.Email == email);
            // A resposta é a mesma, e sem esperar o envio, para não revelar quem tem acesso aqui.
            if (u is not null && codigos.Criar(u.Id) is { } codigo)
                _ = Task.Run(() => carteiro.Enviar(u.Email, "Seu código do Fôlego",
                    $"Seu código para criar uma senha nova no Fôlego: {codigo}\n\nEle vale por 15 minutos e só funciona uma vez.\n" +
                    "Se não foi você que pediu, pode ignorar este e-mail: sua senha continua a mesma.\n"));
            return Results.NoContent();
        }).RequireRateLimiting("acesso");

        g.MapPost("/redefinir", async (PedidoRedefinir p, FolegoDb db, HttpContext http, IConfiguration cfg, TimeProvider relogio, CodigosDeSenha codigos, FalhasPorConta falhas) =>
        {
            // Antes de gastar o código, para a pessoa poder corrigir a senha.
            if (Senhas.Problema(p.Senha) is { } fraca) return Falha(fraca);
            var email = p.Email?.Trim().ToLowerInvariant();
            var u = await db.Usuarios.SingleOrDefaultAsync(x => x.Email == email);
            if (u is null || !codigos.Usar(u.Id, p.Codigo)) return Falha("O código não confere ou já venceu. Confira o e-mail ou peça outro.");
            falhas.Acertou(email);
            var resposta = await TrocarSenha(db, u, p.Senha!, http, cfg, relogio.GetUtcNow().UtcDateTime);
            return Results.Ok(resposta);
        }).RequireRateLimiting("acesso");

        g.MapPost("/renovar", async (PedidoRenovacao p, FolegoDb db, HttpContext http, IConfiguration cfg, TimeProvider relogio) =>
        {
            var token = EhWeb(http) ? http.Request.Cookies[Cookie] : p.Token;
            if (string.IsNullOrEmpty(token)) return Falha("Entre de novo para continuar.", 401);
            var hash = Resumo(token);
            var agora = relogio.GetUtcNow().UtcDateTime;

            await using var t = await db.Database.BeginTransactionAsync();
            var s = (await db.Sessoes.FromSql(
                $"SELECT * FROM sessoes WHERE token_hash = {hash} OR token_anterior_hash = {hash} FOR UPDATE").ToListAsync()).SingleOrDefault();
            if (s is null || s.RevogadaEm is not null || s.ExpiraEm <= agora) return Falha("Entre de novo para continuar.", 401);
            if (s.TokenHash != hash && agora - s.RenovadaEm > Tolerancia)
            {
                // Token antigo reaparecendo depois da tolerância: alguém pode ter copiado. Encerra a sessão.
                s.RevogadaEm = agora;
                await db.SaveChangesAsync();
                await t.CommitAsync();
                return Falha("Entre de novo para continuar.", 401);
            }
            var u = await db.Usuarios.SingleAsync(x => x.Id == s.UsuarioId);
            var novo = NovoToken();
            s.TokenAnteriorHash = hash;
            s.TokenHash = Resumo(novo);
            s.RenovadaEm = agora;
            s.ExpiraEm = agora + ValidadeSessao;
            await db.SaveChangesAsync();
            await t.CommitAsync();
            return Results.Ok(Responder(u, s, novo, http, cfg, agora));
        }).RequireRateLimiting("sessao");

        g.MapPost("/sair", async (PedidoRenovacao p, FolegoDb db, HttpContext http, TimeProvider relogio) =>
        {
            var token = EhWeb(http) ? http.Request.Cookies[Cookie] : p.Token;
            if (!string.IsNullOrEmpty(token))
            {
                var hash = Resumo(token);
                var agora = relogio.GetUtcNow().UtcDateTime;
                await db.Sessoes.Where(s => s.TokenHash == hash || s.TokenAnteriorHash == hash)
                    .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevogadaEm, agora));
            }
            http.Response.Cookies.Delete(Cookie, OpcoesCookie(http));
            return Results.NoContent();
        });

        g.MapPost("/senha", async (PedidoSenha p, ClaimsPrincipal eu, FolegoDb db, HttpContext http, IConfiguration cfg, TimeProvider relogio, FalhasPorConta falhas) =>
        {
            var id = eu.UsuarioId();
            var u = await db.Usuarios.SingleAsync(x => x.Id == id);
            if (falhas.Bloqueada(u.Email)) return Falha(MuitasFalhas, 429);
            if (!Senhas.Conferir(p.Atual ?? "", u.SenhaHash))
            {
                falhas.Errou(u.Email);
                return Falha("A senha atual não confere.");
            }
            falhas.Acertou(u.Email);
            if (Senhas.Problema(p.Nova) is { } fraca) return Falha(fraca);
            return Results.Ok(await TrocarSenha(db, u, p.Nova!, http, cfg, relogio.GetUtcNow().UtcDateTime));
        }).RequireAuthorization().RequireRateLimiting("acesso");
    }

    /// <summary>Trocar a senha derruba todas as sessões; quem trocou recebe uma nova.</summary>
    private static async Task<RespostaAcesso> TrocarSenha(FolegoDb db, Usuario u, string nova, HttpContext http, IConfiguration cfg, DateTime agora)
    {
        u.SenhaHash = Senhas.Gerar(nova);
        foreach (var s in await db.Sessoes.Where(s => s.UsuarioId == u.Id && s.RevogadaEm == null).ToListAsync()) s.RevogadaEm = agora;
        var resposta = AbrirSessao(db, u, http, cfg, agora);
        await db.SaveChangesAsync();
        return resposta;
    }

    private const string MuitasFalhas = "Muitas senhas erradas nesta conta. Espere 15 minutos e tente de novo.";
    private static bool Iguais(string a, string? b) =>
        CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(a)), SHA256.HashData(Encoding.UTF8.GetBytes(b ?? "")));
    private static bool EhWeb(HttpContext http) => http.Request.Headers["X-Cliente"] == "web";
    private static string NovoToken() => Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(32));
    private static string Resumo(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static CookieOptions OpcoesCookie(HttpContext http) => new()
    { HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = http.Request.IsHttps, Path = "/api/acesso" };

    private static RespostaAcesso AbrirSessao(FolegoDb db, Usuario u, HttpContext http, IConfiguration cfg, DateTime agora)
    {
        var token = NovoToken();
        var s = new Sessao { Id = Guid.CreateVersion7(), UsuarioId = u.Id, TokenHash = Resumo(token), RenovadaEm = agora, ExpiraEm = agora + ValidadeSessao };
        db.Sessoes.Add(s);
        return Responder(u, s, token, http, cfg, agora);
    }

    private static RespostaAcesso Responder(Usuario u, Sessao s, string token, HttpContext http, IConfiguration cfg, DateTime agora)
    {
        var jwt = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: "folego", audience: "folego",
            claims: [new(JwtRegisteredClaimNames.Sub, u.Id.ToString()), new("sessao", s.Id.ToString())],
            notBefore: agora, expires: agora + ValidadeAcesso,
            signingCredentials: new(Chave(cfg), SecurityAlgorithms.HmacSha256)));
        var web = EhWeb(http);
        if (web)
        {
            var opcoes = OpcoesCookie(http);
            opcoes.Expires = s.ExpiraEm;
            http.Response.Cookies.Append(Cookie, token, opcoes);
        }
        // Na web o token de renovação fica só no cookie HttpOnly, fora do alcance do JavaScript.
        return new(jwt, (int)ValidadeAcesso.TotalSeconds, web ? null : token, u.Id, u.Nome);
    }
}
