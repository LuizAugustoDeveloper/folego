using System.Text.Json.Serialization;

namespace Folego.Dominio;

/// <summary>Marca valores guardados em centavos no código e em DECIMAL(14,2) no banco.</summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class CentavosAttribute : Attribute;

/// <summary>Base de tudo que sincroniza com os aparelhos. Os ids nascem no aparelho.</summary>
public abstract class Registro
{
    public Guid Id { get; set; }
    [JsonIgnore] public Guid UsuarioId { get; set; }
    [JsonIgnore] public DateTime CriadoEm { get; set; }
    [JsonIgnore] public DateTime AtualizadoEm { get; set; }
    [JsonIgnore] public DateTime? ExcluidoEm { get; set; }
    [JsonIgnore] public long SeqSync { get; set; }

    public bool Excluido
    {
        get => ExcluidoEm is not null;
        set => ExcluidoEm = value ? ExcluidoEm ?? DateTime.UtcNow : null;
    }

    /// <summary>Devolve a mensagem do primeiro problema encontrado, ou null se estiver tudo certo.</summary>
    public abstract string? Validar();

    /// <summary>Registros de que este depende; precisam existir e ser do mesmo usuário.</summary>
    public virtual IEnumerable<(Type Tipo, Guid Id)> Referencias() => [];

    protected static IEnumerable<(Type, Guid)> Refs(params (Type Tipo, Guid? Id)[] refs) =>
        refs.Where(r => r.Id is not null).Select(r => (r.Tipo, r.Id!.Value));
}

public static class Regras
{
    public const long ValorMaximo = 1_000_000_000_000; // R$ 10 bilhões, em centavos

    public static string? Texto(string? valor, string campo, int max = 200) =>
        string.IsNullOrWhiteSpace(valor) ? $"Informe {campo}." :
        valor.Length > max ? $"O texto de {campo} passou de {max} caracteres." : null;

    public static string? Positivo(long centavos, string campo) =>
        centavos is <= 0 or > ValorMaximo ? $"O valor de {campo} precisa ser maior que zero." : null;

    public static string? NaoNegativo(long centavos, string campo) =>
        centavos is < 0 or > ValorMaximo ? $"O valor de {campo} não é válido." : null;

    public static string? Data(DateOnly data) =>
        data.Year is < 2000 or > 2100 ? "A data não é válida." : null;
}
