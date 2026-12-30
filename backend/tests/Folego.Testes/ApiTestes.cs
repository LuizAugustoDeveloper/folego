using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Folego.Api;
using Folego.Infra;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;

namespace Folego.Testes;

public sealed class Relogio : TimeProvider
{
    public TimeSpan Avanco { get; set; }
    public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Avanco;
}

/// <summary>Sobe a API de verdade contra o MariaDB local, sempre no schema dbfolego_testes.</summary>
public sealed class Api : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Senha = "senha-boa-123";
    public Relogio Relogio { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseEnvironment("Development");
        b.UseSetting("Banco:AplicarMigrations", "false");
        b.UseSetting("Acesso:TentativasPorMinuto", "1000");
        b.UseSetting("Acesso:RenovacoesPorMinuto", "1000");
        b.ConfigureServices(s =>
        {
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(Relogio);
            s.RemoveAll<DbContextOptions<FolegoDb>>();
            s.AddDbContext<FolegoDb>((sp, o) =>
            {
                var conexao = sp.GetRequiredService<IConfiguration>().GetConnectionString("FolegoTestes");
                if (conexao is null || !conexao.Contains("Database=dbfolego_testes;"))
                    throw new InvalidOperationException("Os testes só rodam no schema dbfolego_testes.");
                o.UseMySql(conexao, FolegoDb.Versao);
            });
        });
    }

    public async Task InitializeAsync()
    {
        using var escopo = Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<FolegoDb>();
        if (db.Database.GetDbConnection().Database != "dbfolego_testes") throw new InvalidOperationException("Banco errado.");
        await db.Database.EnsureDeletedAsync();
        await db.Database.MigrateAsync();
        var r = await CreateClient().PostAsJsonAsync("/api/acesso/cadastrar", new { nome = "Teste", email = "eu@teste.local", senha = Senha });
        r.EnsureSuccessStatusCode();
    }

    Task IAsyncLifetime.DisposeAsync() => Task.CompletedTask;

    public async Task<HttpClient> Entrar(string email = "eu@teste.local")
    {
        var c = CreateClient();
        var r = await c.PostAsJsonAsync("/api/acesso/entrar", new { email, senha = Senha });
        r.EnsureSuccessStatusCode();
        var j = await r.Content.ReadFromJsonAsync<JsonElement>();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", j.GetProperty("acesso").GetString());
        return c;
    }
}

[CollectionDefinition("api")]
public class ColecaoApi : ICollectionFixture<Api>;

[Collection("api")]
public class AcessoTestes(Api api)
{
    private static async Task<string> Renovacao(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("renovacao").GetString()!;

    private static Task<HttpResponseMessage> Renovar(HttpClient c, string token) =>
        c.PostAsJsonAsync("/api/acesso/renovar", new { token });

    [Fact]
    public async Task Segundo_cadastro_e_recusado()
    {
        var r = await api.CreateClient().PostAsJsonAsync("/api/acesso/cadastrar", new { nome = "Outro", email = "x@y.z", senha = Api.Senha });
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
    }

    [Fact]
    public async Task Com_convite_cada_pessoa_cria_o_seu_e_comeca_vazio()
    {
        using var comConvite = api.WithWebHostBuilder(b => b.UseSetting("Cadastro:Codigo", "convite-123"));
        var c = comConvite.CreateClient();
        var email = $"{Guid.NewGuid():N}@teste.local";
        Task<HttpResponseMessage> Cadastrar(string? codigo) =>
            c.PostAsJsonAsync("/api/acesso/cadastrar", new { nome = "Convidada", email, senha = Api.Senha, codigo });
        Assert.True((await c.GetFromJsonAsync<JsonElement>("/api/acesso/estado")).GetProperty("aceitaConvite").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, (await Cadastrar(null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Cadastrar("convite-errado")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Cadastrar(" convite-123 ")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Cadastrar("convite-123")).StatusCode);

        var nova = await api.Entrar(email);
        var j = await nova.GetFromJsonAsync<JsonElement>("/api/sync?desde=0");
        Assert.Equal(["categorias", "configuracoes"], j.GetProperty("tabelas").EnumerateObject().Select(p => p.Name).Order());
    }

    [Fact]
    public async Task Muitas_senhas_erradas_bloqueiam_a_conta_por_um_tempo()
    {
        using var curto = api.WithWebHostBuilder(b => b.UseSetting("Acesso:FalhasPorConta", "3"));
        var c = curto.CreateClient();
        async Task<HttpStatusCode> Entrar(string senha, string email = "eu@teste.local") =>
            (await c.PostAsJsonAsync("/api/acesso/entrar", new { email, senha })).StatusCode;
        for (var i = 0; i < 2; i++) Assert.Equal(HttpStatusCode.Unauthorized, await Entrar("errada-123456"));
        // Acertar zera a conta.
        Assert.Equal(HttpStatusCode.OK, await Entrar(Api.Senha));
        for (var i = 0; i < 3; i++) Assert.Equal(HttpStatusCode.Unauthorized, await Entrar("errada-123456", i == 1 ? " EU@teste.local " : "eu@teste.local"));
        Assert.Equal(HttpStatusCode.TooManyRequests, await Entrar(Api.Senha));
        Assert.Equal(HttpStatusCode.Unauthorized, await Entrar(Api.Senha, "ninguem@teste.local"));
        api.Relogio.Avanco = TimeSpan.FromMinutes(16);
        try { Assert.Equal(HttpStatusCode.OK, await Entrar(Api.Senha)); }
        finally { api.Relogio.Avanco = TimeSpan.Zero; }
    }

    private sealed class CarteiroFalso(IConfiguration cfg) : Carteiro(cfg, NullLogger<Carteiro>.Instance)
    {
        public System.Threading.Channels.Channel<(string Para, string Texto)> Caixa { get; } = System.Threading.Channels.Channel.CreateUnbounded<(string, string)>();
        public override bool Ativo => true;
        public override async Task Enviar(string para, string assunto, string texto) => await Caixa.Writer.WriteAsync((para, texto));
    }

    [Fact]
    public async Task Esqueci_a_senha_codigo_de_uso_unico_troca_e_derruba_as_sessoes()
    {
        CarteiroFalso? carteiro = null;
        using var comEmail = api.WithWebHostBuilder(b => b.UseSetting("Cadastro:Codigo", "convite-123").ConfigureServices(s =>
            s.AddSingleton<Carteiro>(sp => carteiro = new(sp.GetRequiredService<IConfiguration>()))));
        var c = comEmail.CreateClient();
        var (email, outro) = ($"{Guid.NewGuid():N}@teste.local", $"{Guid.NewGuid():N}@teste.local");
        async Task<string> Cadastrar(string e) => await Renovacao(await c.PostAsJsonAsync("/api/acesso/cadastrar", new { nome = "Ana", email = e, senha = Api.Senha, codigo = "convite-123" }));
        var (sessao, _) = (await Cadastrar(email), await Cadastrar(outro));
        async Task<HttpStatusCode> Pedir(string e) => (await c.PostAsJsonAsync("/api/acesso/recuperar", new { email = e })).StatusCode;
        async Task<string> Receber()
        {
            using var prazo = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var (para, texto) = await carteiro!.Caixa.Reader.ReadAsync(prazo.Token);
            Assert.Equal(email, para);
            return System.Text.RegularExpressions.Regex.Match(texto, @"\b\d{8}\b").Value;
        }
        Task<HttpResponseMessage> Redefinir(string codigo, string e, string senha = "senha-nova-456") => c.PostAsJsonAsync("/api/acesso/redefinir", new { email = e, codigo, senha });
        string Errado(string codigo) => codigo == "00000000" ? "00000001" : "00000000";

        // Quem não tem acesso recebe a mesma resposta, e nenhum e-mail sai.
        Assert.Equal(HttpStatusCode.NoContent, await Pedir("ninguem@teste.local"));
        Assert.Equal(HttpStatusCode.NoContent, await Pedir($" {email.ToUpperInvariant()} "));
        var primeiro = await Receber();

        // Cinco erros gastam o código, mesmo que depois venha o certo.
        for (var i = 0; i < 5; i++) Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(Errado(primeiro), email)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(primeiro, email)).StatusCode);

        // Vencido.
        await Pedir(email);
        var segundo = await Receber();
        api.Relogio.Avanco = TimeSpan.FromMinutes(16);
        try { Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(segundo, email)).StatusCode); }
        finally { api.Relogio.Avanco = TimeSpan.Zero; }

        // Senha fraca não gasta o código; ele não serve para outra conta; funciona uma vez só.
        await Pedir(email);
        var terceiro = await Receber();
        Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(terceiro, email, "curta1")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(terceiro, outro)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Redefinir(terceiro, email)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Redefinir(terceiro, email)).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Renovar(c, sessao)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/acesso/entrar", new { email, senha = Api.Senha })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/acesso/entrar", new { email, senha = "senha-nova-456" })).StatusCode);

        // Quarto pedido na mesma hora: resposta igual, sem e-mail.
        Assert.Equal(HttpStatusCode.NoContent, await Pedir(email));
        await Task.Delay(300);
        Assert.False(carteiro!.Caixa.Reader.TryRead(out _));
    }

    [Fact]
    public async Task Sem_email_configurado_a_recuperacao_fica_desligada()
    {
        var c = api.CreateClient();
        Assert.False((await c.GetFromJsonAsync<JsonElement>("/api/acesso/estado")).GetProperty("recuperaSenha").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsJsonAsync("/api/acesso/recuperar", new { email = "eu@teste.local" })).StatusCode);
    }

    [Fact]
    public async Task Respostas_levam_os_cabecalhos_de_protecao()
    {
        var r = await api.CreateClient().GetAsync("/api/acesso/estado");
        Assert.Contains("frame-ancestors 'none'", Assert.Single(r.Headers.GetValues("Content-Security-Policy")));
        Assert.Equal("nosniff", Assert.Single(r.Headers.GetValues("X-Content-Type-Options")));
        Assert.True(r.Headers.CacheControl!.NoStore);
    }

    [Theory]
    [InlineData("eu@teste.local", "errada-123456")]
    [InlineData("ninguem@teste.local", Api.Senha)]
    [InlineData("eu@teste.local", "")]
    public async Task Entrada_errada_da_401(string email, string senha)
    {
        var r = await api.CreateClient().PostAsJsonAsync("/api/acesso/entrar", new { email, senha });
        Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
    }

    [Fact]
    public async Task Sync_sem_token_da_401() =>
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync("/api/sync?desde=0")).StatusCode);

    [Fact]
    public async Task Renovacao_gira_o_token_e_reuso_tardio_derruba_a_sessao()
    {
        var c = api.CreateClient();
        var t1 = await Renovacao(await c.PostAsJsonAsync("/api/acesso/entrar", new { email = "eu@teste.local", senha = Api.Senha }));
        var t2 = await Renovacao(await Renovar(c, t1));
        Assert.NotEqual(t1, t2);

        // Resposta perdida na rede: o token anterior ainda vale por instantes.
        var t3 = await Renovacao(await Renovar(c, t1));
        Assert.Equal(HttpStatusCode.OK, (await Renovar(c, t3)).StatusCode);

        api.Relogio.Avanco = TimeSpan.FromMinutes(5);
        try
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await Renovar(c, t3)).StatusCode);
        }
        finally { api.Relogio.Avanco = TimeSpan.Zero; }
    }

    [Fact]
    public async Task Sair_invalida_a_renovacao()
    {
        var c = api.CreateClient();
        var t = await Renovacao(await c.PostAsJsonAsync("/api/acesso/entrar", new { email = "eu@teste.local", senha = Api.Senha }));
        await c.PostAsJsonAsync("/api/acesso/sair", new { token = t });
        Assert.Equal(HttpStatusCode.Unauthorized, (await Renovar(c, t)).StatusCode);
    }

    [Fact]
    public async Task Na_web_o_token_vai_so_no_cookie_httponly()
    {
        var c = api.CreateClient();
        c.DefaultRequestHeaders.Add("X-Cliente", "web");
        var r = await c.PostAsJsonAsync("/api/acesso/entrar", new { email = "eu@teste.local", senha = Api.Senha });
        Assert.Equal(JsonValueKind.Null, (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("renovacao").ValueKind);
        var cookie = Assert.Single(r.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie);
        Assert.Contains("samesite=strict", cookie);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/acesso/renovar", new { })).StatusCode);
    }
}

[Collection("api")]
public class SyncTestes(Api api)
{
    private static object M(string tabela, object dados, string op = "gravar", Guid? id = null) =>
        new { id = id ?? Guid.CreateVersion7(), tabela, op, dados };

    private static object Lancamento(Guid id, long valor = 38_000, string descricao = "Energia", Guid? categoriaId = null, bool excluido = false) => new
    {
        id, natureza = "pagar", descricao, valorPrevisto = valor, vencimento = "2026-12-22", competencia = "2026-12-01",
        confirmado = false, quitado = false, categoriaId, excluido,
    };

    private static async Task<JsonElement> Enviar(HttpClient c, params object[] mutacoes)
    {
        var r = await c.PostAsJsonAsync("/api/sync", mutacoes);
        r.EnsureSuccessStatusCode();
        return await r.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<(long Cursor, List<JsonElement> Linhas)> Baixar(HttpClient c, string tabela, long desde = 0)
    {
        var j = await c.GetFromJsonAsync<JsonElement>($"/api/sync?desde={desde}");
        var linhas = j.GetProperty("tabelas").TryGetProperty(tabela, out var t) ? t.EnumerateArray().ToList() : [];
        return (j.GetProperty("cursor").GetInt64(), linhas);
    }

    private static JsonElement Linha(IEnumerable<JsonElement> linhas, Guid id) => linhas.Single(l => l.GetProperty("id").GetGuid() == id);
    private static bool Ok(JsonElement r, int i = 0) => r[i].GetProperty("ok").GetBoolean();

    [Fact]
    public async Task Cadastro_ja_traz_categorias_e_configuracao()
    {
        var c = await api.Entrar();
        Assert.True((await Baixar(c, "categorias")).Linhas.Count >= 10);
        var cfg = Assert.Single((await Baixar(c, "configuracoes")).Linhas);
        Assert.Equal(10_000, cfg.GetProperty("alertaPorDia").GetInt64());
        Assert.Equal(6, cfg.GetProperty("reservaMeses").GetInt32());
        Assert.Equal("avalanche", cfg.GetProperty("estrategiaDivida").GetString());
    }

    [Fact]
    public async Task Grava_em_centavos_e_devolve_so_o_que_mudou()
    {
        var c = await api.Entrar();
        var (antes, _) = await Baixar(c, "lancamentos");
        var id = Guid.CreateVersion7();
        Assert.True(Ok(await Enviar(c, M("lancamentos", Lancamento(id, 38_057)))));

        var (depois, linhas) = await Baixar(c, "lancamentos", antes);
        var linha = Linha(linhas, id);
        Assert.Equal(38_057, linha.GetProperty("valorPrevisto").GetInt64());
        Assert.Equal("2026-12-22", linha.GetProperty("vencimento").GetString());
        Assert.False(linha.TryGetProperty("usuarioId", out _));
        Assert.Empty((await Baixar(c, "lancamentos", depois)).Linhas);
    }

    [Fact]
    public async Task Reenvio_da_mesma_mutacao_nao_aplica_duas_vezes()
    {
        var c = await api.Entrar();
        var id = Guid.CreateVersion7();
        var primeira = M("lancamentos", Lancamento(id, 100));
        await Enviar(c, primeira);
        await Enviar(c, M("lancamentos", Lancamento(id, 200)));
        Assert.True(Ok(await Enviar(c, primeira)));
        Assert.Equal(200, Linha((await Baixar(c, "lancamentos")).Linhas, id).GetProperty("valorPrevisto").GetInt64());
    }

    [Fact]
    public async Task Criar_nao_sobrescreve_o_que_ja_existe()
    {
        var c = await api.Entrar();
        var id = Guid.CreateVersion7();
        await Enviar(c, M("lancamentos", Lancamento(id, 500)));
        Assert.True(Ok(await Enviar(c, M("lancamentos", Lancamento(id, 1), "criar"))));
        Assert.Equal(500, Linha((await Baixar(c, "lancamentos")).Linhas, id).GetProperty("valorPrevisto").GetInt64());
    }

    [Fact]
    public async Task Invalido_e_recusado_sem_derrubar_o_resto_do_lote()
    {
        var c = await api.Entrar();
        var (bom, ruim) = (Guid.CreateVersion7(), Guid.CreateVersion7());
        var r = await Enviar(c,
            M("lancamentos", Lancamento(ruim, valor: 0)),
            M("lancamentos", new { id = ruim, valorPrevisto = "abc" }),
            M("lancamentos", Lancamento(ruim, categoriaId: Guid.CreateVersion7())),
            M("tabela_que_nao_existe", new { id = ruim }),
            M("lancamentos", Lancamento(bom)));
        Assert.Equal([false, false, false, false, true], Enumerable.Range(0, 5).Select(i => Ok(r, i)));
        var linhas = (await Baixar(c, "lancamentos")).Linhas;
        Assert.DoesNotContain(linhas, l => l.GetProperty("id").GetGuid() == ruim);
        Linha(linhas, bom);
    }

    [Fact]
    public async Task Exclusao_chega_aos_outros_aparelhos()
    {
        var c = await api.Entrar();
        var id = Guid.CreateVersion7();
        await Enviar(c, M("lancamentos", Lancamento(id)));
        var (cursor, _) = await Baixar(c, "lancamentos");
        await Enviar(c, M("lancamentos", Lancamento(id, excluido: true)));
        Assert.True(Linha((await Baixar(c, "lancamentos", cursor)).Linhas, id).GetProperty("excluido").GetBoolean());
    }

    [Fact]
    public async Task Referencia_criada_no_mesmo_lote_vale()
    {
        var c = await api.Entrar();
        var (conta, lanc) = (Guid.CreateVersion7(), Guid.CreateVersion7());
        var r = await Enviar(c,
            M("contas", new { id = conta, nome = "Inter", tipo = "corrente", saldoInicial = -120_050, saldoInicialEm = "2026-12-21", limiteChequeEspecial = 0 }),
            M("lancamentos", Lancamento(lanc)),
            M("movimentos", new { id = Guid.CreateVersion7(), contaId = conta, lancamentoId = lanc, tipo = "pagamento", valor = -38_000, data = "2026-12-21" }));
        Assert.All(Enumerable.Range(0, 3), i => Assert.True(Ok(r, i), r[i].ToString()));
        Assert.Equal(-120_050, Linha((await Baixar(c, "contas")).Linhas, conta).GetProperty("saldoInicial").GetInt64());
    }

    private static object Conta(Guid id) =>
        new { id, nome = "Conta", tipo = "corrente", saldoInicial = 0, saldoInicialEm = "2026-12-01", limiteChequeEspecial = 0 };

    [Fact]
    public async Task Transferencia_entra_inteira_ou_nao_entra()
    {
        var c = await api.Entrar();
        var (a, b) = (Guid.CreateVersion7(), Guid.CreateVersion7());
        await Enviar(c, M("contas", Conta(a)), M("contas", Conta(b)));
        object Perna(Guid id, Guid conta, long valor, Guid transferenciaId, bool excluido = false) =>
            M("movimentos", new { id, contaId = conta, tipo = "transferencia", valor, data = "2026-12-22", transferenciaId, excluido });
        async Task<int> Gravadas(params Guid[] ids) =>
            (await Baixar(c, "movimentos")).Linhas.Count(l => ids.Contains(l.GetProperty("id").GetGuid()) && !l.GetProperty("excluido").GetBoolean());
        var (sai, entra, t) = (Guid.CreateVersion7(), Guid.CreateVersion7(), Guid.CreateVersion7());

        // Só um lado; valores diferentes; um lado apontando para conta que não existe; a mesma conta dos dois lados.
        foreach (var lote in new object[][]
        {
            [Perna(sai, a, -500, t)],
            [Perna(sai, a, -500, t), Perna(entra, b, 400, t)],
            [Perna(sai, a, -500, t), Perna(entra, Guid.CreateVersion7(), 500, t)],
            [Perna(sai, a, -500, t), Perna(entra, a, 500, t)],
        })
        {
            var r = await Enviar(c, lote);
            Assert.All(Enumerable.Range(0, lote.Length), i => Assert.False(Ok(r, i)));
            Assert.Equal(0, await Gravadas(sai, entra));
        }

        var certa = await Enviar(c, Perna(sai, a, -500, t), Perna(entra, b, 500, t));
        Assert.True(Ok(certa) && Ok(certa, 1), certa.ToString());
        Assert.Equal(2, await Gravadas(sai, entra));
        // Desfazer um lado só também não pode; os dois, sim.
        Assert.False(Ok(await Enviar(c, Perna(sai, a, -500, t, excluido: true))));
        Assert.Equal(2, await Gravadas(sai, entra));
        var volta = await Enviar(c, Perna(sai, a, -500, t, excluido: true), Perna(entra, b, 500, t, excluido: true));
        Assert.True(Ok(volta) && Ok(volta, 1), volta.ToString());
        Assert.Equal(0, await Gravadas(sai, entra));
    }

    [Fact]
    public async Task Campo_que_nao_veio_continua_como_estava()
    {
        var c = await api.Entrar();
        var (conta, divida) = (Guid.CreateVersion7(), Guid.CreateVersion7());
        await Enviar(c, M("contas", Conta(conta)),
            M("dividas", new { id = divida, nome = "Cheque", tipo = "chequeEspecial", saldoDevedor = 10_000, saldoEm = "2026-12-22", jurosMes = 800, parcelaMinima = 500, contaId = conta }));
        // Aparelho antigo: não conhece juros, parcela nem conta.
        Assert.True(Ok(await Enviar(c, M("dividas", new { id = divida, nome = "Cheque novo", saldoDevedor = 9_000 }))));
        var d = Linha((await Baixar(c, "dividas")).Linhas, divida);
        Assert.Equal(("Cheque novo", 9_000, 800, 500), (d.GetProperty("nome").GetString(), d.GetProperty("saldoDevedor").GetInt64(), d.GetProperty("jurosMes").GetInt32(), d.GetProperty("parcelaMinima").GetInt64()));
        Assert.Equal(conta, d.GetProperty("contaId").GetGuid());
        // Vazio de propósito é diferente de ausente.
        Assert.True(Ok(await Enviar(c, M("dividas", new { id = divida, contaId = (Guid?)null }))));
        Assert.Equal(JsonValueKind.Null, Linha((await Baixar(c, "dividas")).Linhas, divida).GetProperty("contaId").ValueKind);
    }

    [Fact]
    public async Task Envios_simultaneos_nao_se_perdem()
    {
        var c = await api.Entrar();
        var (cursor, _) = await Baixar(c, "lancamentos");
        var ids = Enumerable.Range(0, 20).Select(_ => Guid.CreateVersion7()).ToList();
        await Task.WhenAll(ids.Select(id => Enviar(c, M("lancamentos", Lancamento(id)))));
        var (depois, linhas) = await Baixar(c, "lancamentos", cursor);
        Assert.Equal(20, linhas.Count);
        Assert.Equal(cursor + 20, depois);
    }

    [Fact]
    public async Task Um_usuario_nao_le_nem_altera_dados_de_outro()
    {
        var eu = await api.Entrar();
        var id = Guid.CreateVersion7();
        await Enviar(eu, M("lancamentos", Lancamento(id, 777)));
        using (var escopo = api.Services.CreateScope())
        {
            var db = escopo.ServiceProvider.GetRequiredService<FolegoDb>();
            db.Usuarios.Add(new() { Id = Guid.CreateVersion7(), Email = "outro@teste.local", Nome = "Outro", SenhaHash = Senhas.Gerar(Api.Senha), CriadoEm = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }
        var outro = await api.Entrar("outro@teste.local");
        Assert.Empty((await Baixar(outro, "lancamentos")).Linhas);
        var r = await Enviar(outro, M("lancamentos", Lancamento(id, 1)));
        Assert.False(Ok(r));
        Assert.Equal(JsonValueKind.Null, r[0].GetProperty("atual").ValueKind);
        Assert.Equal(777, Linha((await Baixar(eu, "lancamentos")).Linhas, id).GetProperty("valorPrevisto").GetInt64());
    }
    [Fact]
    public async Task Cartao_compra_fatura_e_importacao_vao_e_voltam()
    {
        var c = await api.Entrar();
        var (imp, cartao, fatura, compra) = (Guid.CreateVersion7(), Guid.CreateVersion7(), Guid.CreateVersion7(), Guid.CreateVersion7());
        var r = await Enviar(c,
            M("importacoes", new { id = imp, arquivoNome = "contas.xlsx", arquivoHash = "a1b2c3d4e5f60718", importadaEm = "2026-12-22", itens = 3 }),
            M("cartoes", new { id = cartao, nome = "Nubank", cor = "indigo", diaFechamento = 3, diaVencimento = 10, limite = 500_000, importacaoId = imp }),
            // Fatura sem valor informado: vale a soma das compras.
            M("lancamentos", new
            {
                id = fatura, natureza = "pagar", descricao = "Fatura Nubank", valorPrevisto = 0, vencimento = "2027-01-10", competencia = "2027-01-01",
                confirmado = false, quitado = false, cartaoId = cartao, importacaoId = imp,
            }, "criar"),
            M("compras", new { id = compra, cartaoId = cartao, descricao = "Geladeira", data = "2026-12-22", valorTotal = 300_001, parcelas = 3, parcelaInicial = 1, primeiraFatura = "2027-01-01" }));
        Assert.All(Enumerable.Range(0, 4), i => Assert.True(Ok(r, i), r[i].ToString()));

        Assert.Equal(500_000, Linha((await Baixar(c, "cartoes")).Linhas, cartao).GetProperty("limite").GetInt64());
        Assert.Equal(300_001, Linha((await Baixar(c, "compras")).Linhas, compra).GetProperty("valorTotal").GetInt64());
        var f = Linha((await Baixar(c, "lancamentos")).Linhas, fatura);
        Assert.Equal(cartao, f.GetProperty("cartaoId").GetGuid());
        Assert.Equal(imp, f.GetProperty("importacaoId").GetGuid());
        Assert.Equal("a1b2c3d4e5f60718", Linha((await Baixar(c, "importacoes")).Linhas, imp).GetProperty("arquivoHash").GetString());
    }

    private async Task<HttpClient> OutraPessoa()
    {
        var email = $"{Guid.NewGuid():N}@teste.local";
        using var escopo = api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<FolegoDb>();
        db.Usuarios.Add(new() { Id = Guid.CreateVersion7(), Email = email, Nome = "Outra", SenhaHash = Senhas.Gerar(Api.Senha), CriadoEm = DateTime.UtcNow });
        await db.SaveChangesAsync();
        return await api.Entrar(email);
    }

    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, .. new byte[500]];

    [Fact]
    public async Task Foto_do_comprovante_sobe_uma_vez_e_so_o_dono_ve()
    {
        var c = await api.Entrar();
        var id = Guid.CreateVersion7();
        Task<HttpResponseMessage> Subir(HttpClient quem, Guid foto, byte[] imagem) => quem.PostAsJsonAsync("/api/comprovantes", new { id = foto, imagem });
        Assert.Equal(HttpStatusCode.Unauthorized, (await Subir(api.CreateClient(), id, Jpeg)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync($"/api/comprovantes/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Subir(c, id, Jpeg)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Subir(c, id, Jpeg)).StatusCode);
        Assert.Equal(Jpeg, (await c.GetFromJsonAsync<JsonElement>($"/api/comprovantes/{id}")).GetProperty("imagem").GetBytesFromBase64());

        Assert.Equal(HttpStatusCode.BadRequest, (await Subir(c, Guid.CreateVersion7(), [.. "<svg onload=x>"u8])).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await Subir(c, Guid.CreateVersion7(), [.. Jpeg, .. new byte[Comprovantes.TamanhoMaximo]])).StatusCode);

        var outra = await OutraPessoa();
        Assert.Equal(HttpStatusCode.NotFound, (await outra.GetAsync($"/api/comprovantes/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Subir(outra, id, Jpeg)).StatusCode);
    }

    [Fact]
    public async Task Foto_sem_compra_sai_depois_de_um_dia_e_a_usada_fica()
    {
        var c = await OutraPessoa();
        Guid cartao = Guid.CreateVersion7(), usada = Guid.CreateVersion7(), solta = Guid.CreateVersion7(), compra = Guid.CreateVersion7();
        object Compra(bool excluido) => new { id = compra, cartaoId = cartao, descricao = "Mercado", data = "2026-12-20", valorTotal = 9_000, parcelas = 1, parcelaInicial = 1, primeiraFatura = "2027-01-01", comprovanteId = usada, excluido };
        var r = await Enviar(c, M("cartoes", new { id = cartao, nome = "Nubank", cor = "#820AD1", diaFechamento = 3, diaVencimento = 10 }), M("compras", Compra(false)));
        Assert.True(Ok(r) && Ok(r, 1), r.ToString());
        async Task Subir(Guid id) => (await c.PostAsJsonAsync("/api/comprovantes", new { id, imagem = Jpeg })).EnsureSuccessStatusCode();
        async Task<bool> Existe(Guid id) => (await c.GetAsync($"/api/comprovantes/{id}")).IsSuccessStatusCode;
        await Subir(usada);
        await Subir(solta);
        await Subir(Guid.CreateVersion7());
        Assert.True(await Existe(solta));

        // As datas são recuadas no banco: adiantar o relógio encerraria a sessão.
        async Task Envelhecer()
        {
            using var escopo = api.Services.CreateScope();
            await escopo.ServiceProvider.GetRequiredService<FolegoDb>().Comprovantes.Where(x => x.Id == usada || x.Id == solta)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.CriadoEm, x => x.CriadoEm.AddDays(-2)));
        }
        await Envelhecer();
        await Subir(Guid.CreateVersion7());
        Assert.True(await Existe(usada));
        Assert.False(await Existe(solta));

        await Enviar(c, M("compras", Compra(true)));
        await Subir(Guid.CreateVersion7());
        Assert.False(await Existe(usada));
    }

    [Fact]
    public async Task Cartao_e_compra_invalidos_sao_recusados()
    {
        var c = await api.Entrar();
        var cartao = Guid.CreateVersion7();
        await Enviar(c, M("cartoes", new { id = cartao, nome = "Inter", cor = "laranja", diaFechamento = 28, diaVencimento = 5, limite = 0 }));
        object Compra(int parcelas = 2, int inicial = 1, string mes = "2027-01-01", long total = 10_000, Guid? cartaoId = null) => new
        {
            id = Guid.CreateVersion7(), cartaoId = cartaoId ?? cartao, descricao = "X", data = "2026-12-22", valorTotal = total, parcelas,
            parcelaInicial = inicial, primeiraFatura = mes,
        };
        var r = await Enviar(c,
            M("cartoes", new { id = Guid.CreateVersion7(), nome = "Sem dia", cor = "azul", diaFechamento = 0, diaVencimento = 10, limite = 0 }),
            M("compras", Compra(parcelas: 0)),
            M("compras", Compra(inicial: 3)),
            M("compras", Compra(mes: "2027-01-15")),
            M("compras", Compra(parcelas: 3, total: 2)),
            M("compras", Compra(cartaoId: Guid.CreateVersion7())),
            M("lancamentos", new
            {
                id = Guid.CreateVersion7(), natureza = "pagar", descricao = "Fatura", valorPrevisto = 0, vencimento = "2027-01-05",
                competencia = "2027-01-01", confirmado = false, quitado = false, cartaoId = cartao, serieId = Guid.CreateVersion7(),
            }),
            M("compras", Compra()));
        Assert.Equal([false, false, false, false, false, false, false, true], Enumerable.Range(0, 8).Select(i => Ok(r, i)));
    }

    [Fact]
    public async Task Divida_vai_e_volta_e_a_invalida_e_recusada()
    {
        var c = await api.Entrar();
        var (conta, serie, divida) = (Guid.CreateVersion7(), Guid.CreateVersion7(), Guid.CreateVersion7());
        object Divida(Guid? id = null, int juros = 299, long saldo = 1_234_567, string nome = "Empréstimo Sicoob", Guid? serieId = null) => new
        {
            id = id ?? Guid.CreateVersion7(), nome, tipo = "chequeEspecial", saldoDevedor = saldo, saldoEm = "2026-12-22", jurosMes = juros,
            parcelaMinima = 159_926, serieId, contaId = conta,
        };
        var r = await Enviar(c,
            M("contas", new { id = conta, nome = "Sicoob", tipo = "corrente", saldoInicial = 0, saldoInicialEm = "2026-12-01", limiteChequeEspecial = 570_000 }),
            M("series", new
            {
                id = serie, natureza = "pagar", tipo = "parcelada", descricao = "Empréstimo", valor = 159_926, confirmado = true, diaVencimento = 10,
                primeiraData = "2026-01-10", parcelaInicial = 1, totalParcelas = 48,
            }),
            M("dividas", Divida(divida, serieId: serie)),
            M("dividas", Divida(juros: 5001)),
            M("dividas", Divida(saldo: -1)),
            M("dividas", Divida(nome: " ")),
            M("dividas", Divida(serieId: Guid.CreateVersion7())));
        Assert.Equal([true, true, true, false, false, false, false], Enumerable.Range(0, 7).Select(i => Ok(r, i)));
        var d = Linha((await Baixar(c, "dividas")).Linhas, divida);
        Assert.Equal(1_234_567, d.GetProperty("saldoDevedor").GetInt64());
        Assert.Equal(299, d.GetProperty("jurosMes").GetInt32());
        Assert.Equal("chequeEspecial", d.GetProperty("tipo").GetString());
        Assert.Equal(serie, d.GetProperty("serieId").GetGuid());
    }
}
