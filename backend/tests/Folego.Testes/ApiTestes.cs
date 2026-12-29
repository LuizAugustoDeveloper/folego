using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Folego.Infra;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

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
