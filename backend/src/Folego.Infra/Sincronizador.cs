using System.Text.Json;
using System.Text.Json.Nodes;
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
        var recebidos = lidas.Select(l => l.Leitura.Registro).OfType<Registro>().ToList();
        var conhecidos = await Conhecidos(recebidos.Select(r => (r.GetType(), r.Id)));
        // As referências valem para o que chegou e para o que já estava gravado: um campo que não veio continua como era.
        foreach (var (chave, r) in await Conhecidos(recebidos.Concat(conhecidos.Values).SelectMany(r => r.Referencias())))
            conhecidos.TryAdd(chave, r);

        var idsTransferencia = recebidos.OfType<Movimento>().Select(m => m.TransferenciaId).OfType<Guid>().Distinct().ToList();
        var pernasGravadas = idsTransferencia.Count == 0 ? []
            : await db.Movimentos.Where(m => m.UsuarioId == usuario && m.TransferenciaId != null && idsTransferencia.Contains(m.TransferenciaId.Value)).ToListAsync();
        var transferencias = new Dictionary<Guid, string?>();

        var agora = relogio.GetUtcNow().UtcDateTime;
        var resultados = new List<Resultado>();
        foreach (var (m, (lido, erroLeitura)) in lidas)
        {
            if (jaAplicadas.Contains(m.Id)) { resultados.Add(new(m.Id, true)); continue; }
            if (lido is null) { resultados.Add(new(m.Id, false, erroLeitura)); continue; }

            conhecidos.TryGetValue((lido.GetType(), lido.Id), out var atual);
            if (atual is not null && atual.UsuarioId != usuario)
            {
                resultados.Add(new(m.Id, false, "Este registro não está disponível."));
                continue;
            }
            if (atual is null || m.Op == "gravar")
            {
                var novo = Completar(lido, atual, m.Dados);
                var erro = Problema(novo, atual);
                if (erro is null && novo is Movimento { TransferenciaId: { } t })
                {
                    if (!transferencias.TryGetValue(t, out erro)) transferencias[t] = erro = ProblemaNaTransferencia(t);
                }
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

        string? Problema(Registro novo, Registro? atual) =>
            novo.Validar()
            ?? (atual is null && novo is Configuracao ? "As configurações já existem." : null)
            ?? (novo.Referencias().Any(r => !conhecidos.TryGetValue(r, out var alvo) || alvo.UsuarioId != usuario)
                ? "Aponta para um registro que não existe mais." : null);

        // Uma transferência entra ou sai inteira: metade dela criaria ou sumiria com dinheiro.
        string? ProblemaNaTransferencia(Guid id)
        {
            const string incompleta = "A transferência precisa sair de uma conta e entrar em outra, com o mesmo valor.";
            var pernas = pernasGravadas.Where(p => p.TransferenciaId == id).ToDictionary(p => p.Id);
            foreach (var (m, (lido, _)) in lidas)
            {
                if (lido is not Movimento || jaAplicadas.Contains(m.Id)) continue;
                conhecidos.TryGetValue((typeof(Movimento), lido.Id), out var atual);
                if (Completar(lido, atual, m.Dados) is not Movimento perna || perna.TransferenciaId != id) continue;
                if (atual is not null && (atual.UsuarioId != usuario || m.Op != "gravar")) continue;
                if (Problema(perna, atual) is { } erro) return erro;
                pernas[perna.Id] = perna;
            }
            var vivas = pernas.Values.Where(p => !p.Excluido).ToList();
            return vivas.Count == 0 || (vivas.Count == 2 && vivas.Sum(p => p.Valor) == 0 && vivas[0].ContaId != vivas[1].ContaId) ? null : incompleta;
        }
    }

    /// <summary>Um aparelho com versão antiga não manda os campos que não conhece: eles ficam como estavam, em vez de zerar.</summary>
    private static Registro Completar(Registro lido, Registro? atual, JsonElement dados)
    {
        if (atual is null) return lido;
        var tipo = lido.GetType();
        var base_ = JsonSerializer.SerializeToNode(atual, tipo, Json)!.AsObject();
        foreach (var p in dados.EnumerateObject()) base_[JsonNamingPolicy.CamelCase.ConvertName(p.Name)] = JsonSerializer.SerializeToNode(p.Value);
        return (Registro)base_.Deserialize(tipo, Json)!;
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

    private async Task<Dictionary<(Type, Guid), Registro>> Conhecidos(IEnumerable<(Type Tipo, Guid Id)> pedidos)
    {
        var chaves = pedidos.ToHashSet();
        var saida = new Dictionary<(Type, Guid), Registro>();
        foreach (var tabela in Tabelas.Values)
        {
            var ids = chaves.Where(c => c.Tipo == tabela.Tipo).Select(c => c.Id).ToList();
            if (ids.Count == 0) continue;
            foreach (var r in await tabela.PorIds(db, ids)) saida[(tabela.Tipo, r.Id)] = r;
        }
        return saida;
    }
}
