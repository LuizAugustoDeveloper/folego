using Folego.Dominio;

namespace Folego.Infra;

public static class DadosIniciais
{
    private static readonly (string Nome, string Icone, string Cor, bool Essencial)[] Categorias =
    [
        ("Moradia", "casa", "azul", true),
        ("Saúde", "saude", "rosa", true),
        ("Família", "familia", "lilas", true),
        ("Transporte/Carro", "carro", "petroleo", true),
        ("Empréstimos e financiamentos", "banco", "terra", false),
        ("Cartões", "cartao", "indigo", false),
        ("Filhos", "filhos", "ambar", true),
        ("Serviços", "servicos", "verde", true),
        ("Lazer", "lazer", "coral", false),
        ("Outros", "outros", "cinza", false),
    ];

    public static void Criar(FolegoDb db, Usuario usuario, DateTime agora)
    {
        T Novo<T>(T r) where T : Registro
        {
            r.Id = Guid.CreateVersion7();
            r.UsuarioId = usuario.Id;
            r.CriadoEm = r.AtualizadoEm = agora;
            r.SeqSync = ++usuario.Seq;
            return r;
        }
        db.Add(Novo(new Configuracao()));
        foreach (var (c, ordem) in Categorias.Select((c, i) => (c, i)))
            db.Add(Novo(new Categoria { Nome = c.Nome, Icone = c.Icone, Cor = c.Cor, Essencial = c.Essencial, Ordem = ordem }));
    }
}
