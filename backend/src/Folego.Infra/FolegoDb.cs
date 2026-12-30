using System.Reflection;
using System.Text.RegularExpressions;
using Folego.Dominio;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Folego.Infra;

public partial class FolegoDb(DbContextOptions<FolegoDb> opcoes) : DbContext(opcoes)
{
    public static readonly ServerVersion Versao = new MariaDbServerVersion(new Version(10, 11, 0));

    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<Sessao> Sessoes => Set<Sessao>();
    public DbSet<SyncMutacao> SyncMutacoes => Set<SyncMutacao>();
    public DbSet<Configuracao> Configuracoes => Set<Configuracao>();
    public DbSet<Conta> Contas => Set<Conta>();
    public DbSet<Categoria> Categorias => Set<Categoria>();
    public DbSet<Fonte> Fontes => Set<Fonte>();
    public DbSet<Serie> Series => Set<Serie>();
    public DbSet<Lancamento> Lancamentos => Set<Lancamento>();
    public DbSet<Movimento> Movimentos => Set<Movimento>();
    public DbSet<Importacao> Importacoes => Set<Importacao>();
    public DbSet<Cartao> Cartoes => Set<Cartao>();
    public DbSet<Compra> Compras => Set<Compra>();
    public DbSet<Divida> Dividas => Set<Divida>();
    public DbSet<Comprovante> Comprovantes => Set<Comprovante>();

    protected override void ConfigureConventions(ModelConfigurationBuilder c)
    {
        c.Properties<string>().HaveMaxLength(200);
        c.Properties<TipoConta>().HaveConversion<string>().HaveMaxLength(20);
        c.Properties<Natureza>().HaveConversion<string>().HaveMaxLength(20);
        c.Properties<TipoSerie>().HaveConversion<string>().HaveMaxLength(20);
        c.Properties<TipoMovimento>().HaveConversion<string>().HaveMaxLength(20);
        c.Properties<TipoDivida>().HaveConversion<string>().HaveMaxLength(20);
        c.Properties<Estrategia>().HaveConversion<string>().HaveMaxLength(20);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Usuario>().HasIndex(x => x.Email).IsUnique();
        b.Entity<Sessao>(e =>
        {
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => x.TokenAnteriorHash);
            e.HasOne<Usuario>().WithMany().HasForeignKey(x => x.UsuarioId);
        });
        b.Entity<SyncMutacao>().HasOne<Usuario>().WithMany().HasForeignKey(x => x.UsuarioId);

        b.Entity<Configuracao>().HasOne<Usuario>().WithOne().HasForeignKey<Configuracao>(x => x.UsuarioId);
        b.Entity<Fonte>().Property(x => x.Observacao).HasMaxLength(500);
        b.Entity<Serie>(e =>
        {
            e.HasOne<Categoria>().WithMany().HasForeignKey(x => x.CategoriaId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Fonte>().WithMany().HasForeignKey(x => x.FonteId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Importacao>().WithMany().HasForeignKey(x => x.ImportacaoId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Lancamento>(e =>
        {
            e.HasOne<Cartao>().WithMany().HasForeignKey(x => x.CartaoId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Importacao>().WithMany().HasForeignKey(x => x.ImportacaoId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => new { x.UsuarioId, x.Vencimento });
            e.HasOne<Serie>().WithMany().HasForeignKey(x => x.SerieId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Categoria>().WithMany().HasForeignKey(x => x.CategoriaId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Fonte>().WithMany().HasForeignKey(x => x.FonteId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Cartao>(e =>
        {
            e.HasOne<Conta>().WithMany().HasForeignKey(x => x.ContaId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Importacao>().WithMany().HasForeignKey(x => x.ImportacaoId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Compra>(e =>
        {
            e.HasOne<Cartao>().WithMany().HasForeignKey(x => x.CartaoId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Categoria>().WithMany().HasForeignKey(x => x.CategoriaId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Comprovante>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.Imagem).HasColumnType("mediumblob");
            e.HasOne<Usuario>().WithMany().HasForeignKey(x => x.UsuarioId);
        });
        b.Entity<Importacao>().Property(x => x.ArquivoHash).HasMaxLength(64);
        b.Entity<Divida>(e =>
        {
            e.HasOne<Serie>().WithMany().HasForeignKey(x => x.SerieId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Conta>().WithMany().HasForeignKey(x => x.ContaId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Movimento>(e =>
        {
            e.HasOne<Conta>().WithMany().HasForeignKey(x => x.ContaId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Lancamento>().WithMany().HasForeignKey(x => x.LancamentoId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Categoria>().WithMany().HasForeignKey(x => x.CategoriaId).OnDelete(DeleteBehavior.Restrict);
        });

        foreach (var tipo in b.Model.GetEntityTypes().Select(t => t.ClrType).Where(typeof(Registro).IsAssignableFrom).ToList())
        {
            var e = b.Entity(tipo);
            e.Ignore(nameof(Registro.Excluido));
            e.Property(nameof(Registro.Id)).ValueGeneratedNever();
            e.HasIndex(nameof(Registro.UsuarioId), nameof(Registro.SeqSync));
            if (tipo != typeof(Configuracao)) e.HasOne(typeof(Usuario)).WithMany().HasForeignKey(nameof(Registro.UsuarioId));
        }

        var centavos = new ValueConverter<long, decimal>(v => v / 100m, v => (long)(v * 100m));
        foreach (var tipo in b.Model.GetEntityTypes())
        {
            tipo.SetTableName(Cobra(tipo.GetTableName()!));
            foreach (var p in tipo.GetProperties())
            {
                p.SetColumnName(Cobra(p.Name));
                if (p.PropertyInfo?.GetCustomAttribute<CentavosAttribute>() is null) continue;
                p.SetValueConverter(centavos);
                p.SetPrecision(14);
                p.SetScale(2);
            }
        }
    }

    private static string Cobra(string nome) => MaiusculaInterna().Replace(nome, "_$1").ToLowerInvariant();

    [GeneratedRegex("(?<=[a-z0-9])([A-Z])")]
    private static partial Regex MaiusculaInterna();
}
