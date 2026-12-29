using System.Text.Json;
using System.Text.Json.Serialization;
using Folego.Dominio;
using Microsoft.EntityFrameworkCore;

namespace Folego.Infra;

/// <param name="Op">"gravar" cria ou substitui; "criar" só insere se ainda não existir.</param>
public record Mutacao(Guid Id, string Tabela, string Op, JsonElement Dados);
public record Resultado(Guid Id, bool Ok, string? Erro = null, object? Atual = null);
public record Mudancas(long Cursor, Dictionary<string, IReadOnlyList<object>> Tabelas);

public class Sincronizador(FolegoDb db, TimeProvider relogio)
{
    public const int MaximoPorLote = 500;

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };

    private interface ITabela
    {
        Type Tipo { get; }
        Task<List<Registro>> PorIds(FolegoDb db, ICollection<Guid> ids);
        Task<IReadOnlyList<object>> Desde(FolegoDb db, Guid usuario, long seq);
    }

    private sealed class Tabela<T> : ITabela where T : Registro
    {
        public Type Tipo => typeof(T);

        public async Task<List<Registro>> PorIds(FolegoDb db, ICollection<Guid> ids) =>
            [.. await db.Set<T>().Where(x => ids.Contains(x.Id)).ToListAsync()];

        public async Task<IReadOnlyList<object>> Desde(FolegoDb db, Guid usuario, long seq) =>
            [.. await db.Set<T>().AsNoTracking().Where(x => x.UsuarioId == usuario && x.SeqSync > seq).ToListAsync()];
    }

    private static readonly Dictionary<string, ITabela> Tabelas = new()
    {
        ["configuracoes"] = new Tabela<Configuracao>(),
        ["contas"] = new Tabela<Conta>(),
        ["categorias"] = new Tabela<Categoria>(),
        ["fontes"] = new Tabela<Fonte>(),
        ["series"] = new Tabela<Serie>(),
        ["lancamentos"] = new Tabela<Lancamento>(),
        ["movimentos"] = new Tabela<Movimento>(),
        ["importacoes"] = new Tabela<Importacao>(),
        ["cartoes"] = new Tabela<Cartao>(),
        ["compras"] = new Tabela<Compra>(),
        ["dividas"] = new Tabela<Divida>(),
    };

    public async Task<Mudancas> Baixar(Guid usuario, long desde)
    {
        // O contador é lido antes das linhas: o que mudar no meio volta na próxima vez, nunca se perde.
        var cursor = await db.Usuarios.Where(u => u.Id == usuario).Select(u => u.Seq).SingleAsync();
        var saida = new Dictionary<string, IReadOnlyList<object>>();
        if (cursor > desde)
        {
            foreach (var (nome, tabela) in Tabelas)
            {
                var linhas = await tabela.Desde(db, usuario, desde);
                if (linhas.Count > 0) saida[nome] = linhas;
            }
        }
        return new(cursor, saida);
    }

    public async Task<List<Resultado>> Enviar(Guid usuario, IReadOnlyList<Mutacao> mutacoes)
    {
        await using var transacao = await db.Database.BeginTransactionAsync();
        // Trava a linha do usuário: envios simultâneos entram em fila e o contador nunca pula nem repete.
        var dono = (await db.Usuarios.FromSql($"SELECT * FROM usuarios WHERE id = {usuario} FOR UPDATE").ToListAsync()).Single();

        var idsMutacao = mutacoes.Select(m => m.Id).ToList();
        var jaAplicadas = (await db.SyncMutacoes.Where(m => idsMutacao.Contains(m.Id)).Select(m => m.Id).ToListAsync()).ToHashSet();

        var lidas = mutacoes.Select(m => (Mutacao: m, Leitura: Ler(m))).ToList();
        var conhecidos = await Conhecidos(lidas.Select(l => l.Leitura.Registro).OfType<Registro>());

        var agora = relogio.GetUtcNow().UtcDateTime;
        var resultados = new List<Resultado>();
        foreach (var (m, (novo, erroLeitura)) in lidas)
        {
            if (jaAplicadas.Contains(m.Id)) { resultados.Add(new(m.Id, true)); continue; }
            if (novo is null) { resultados.Add(new(m.Id, false, erroLeitura)); continue; }

            conhecidos.TryGetValue((novo.GetType(), novo.Id), out var atual);
            if (atual is not null && atual.UsuarioId != usuario)
            {
                resultados.Add(new(m.Id, false, "Este registro não está disponível."));
                continue;
            }
            if (atual is null || m.Op == "gravar")
            {
                var erro = novo.Validar() ?? (atual is null && novo is Configuracao ? "As configurações já existem." : null);
                if (erro is null && novo.Referencias().Any(r =>
                        !conhecidos.TryGetValue(r, out var alvo) || alvo.UsuarioId != usuario))
                    erro = "Aponta para um registro que não existe mais.";
                if (erro is not null) { resultados.Add(new(m.Id, false, erro, atual)); continue; }

                novo.UsuarioId = usuario;
                novo.CriadoEm = atual?.CriadoEm ?? agora;
                novo.AtualizadoEm = agora;
                novo.SeqSync = ++dono.Seq;
                if (atual is null)
                {
                    db.Add(novo);
                    conhecidos[(novo.GetType(), novo.Id)] = novo;
                }
                else db.Entry(atual).CurrentValues.SetValues(novo);
            }
            db.SyncMutacoes.Add(new() { Id = m.Id, UsuarioId = usuario, AplicadaEm = agora });
            jaAplicadas.Add(m.Id);
            resultados.Add(new(m.Id, true));
        }
        await db.SaveChangesAsync();
        await transacao.CommitAsync();
        return resultados;
    }

    private static (Registro? Registro, string? Erro) Ler(Mutacao m)
    {
        if (m.Tabela is null || !Tabelas.TryGetValue(m.Tabela, out var tabela) || m.Op is not ("gravar" or "criar"))
            return (null, "Operação desconhecida. Atualize o aplicativo.");
        try
        {
            return m.Dados.Deserialize(tabela.Tipo, Json) is Registro r && r.Id != Guid.Empty
                ? (r, null) : (null, "O registro veio sem identificação.");
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException)
        {
            return (null, "O registro veio com um campo inválido.");
        }
    }

    private async Task<Dictionary<(Type, Guid), Registro>> Conhecidos(IEnumerable<Registro> registros)
    {
        var chaves = registros.SelectMany(r => r.Referencias().Append((r.GetType(), r.Id))).ToHashSet();
        var saida = new Dictionary<(Type, Guid), Registro>();
        foreach (var tabela in Tabelas.Values)
        {
            var ids = chaves.Where(c => c.Item1 == tabela.Tipo).Select(c => c.Item2).ToList();
            if (ids.Count == 0) continue;
            foreach (var r in await tabela.PorIds(db, ids)) saida[(tabela.Tipo, r.Id)] = r;
        }
        return saida;
    }
}
