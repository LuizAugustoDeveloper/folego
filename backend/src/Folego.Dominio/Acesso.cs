namespace Folego.Dominio;

public class Usuario
{
    public Guid Id { get; set; }
    public string Email { get; set; } = "";
    public string SenhaHash { get; set; } = "";
    public string Nome { get; set; } = "";
    /// <summary>Contador de alterações do usuário; cada gravação recebe o próximo número.</summary>
    public long Seq { get; set; }
    public DateTime CriadoEm { get; set; }
}

public class Sessao
{
    public Guid Id { get; set; }
    public Guid UsuarioId { get; set; }
    public string TokenHash { get; set; } = "";
    /// <summary>Token anterior: aceito por pouco tempo, para o caso de a resposta da renovação se perder.</summary>
    public string? TokenAnteriorHash { get; set; }
    public DateTime RenovadaEm { get; set; }
    public DateTime ExpiraEm { get; set; }
    public DateTime? RevogadaEm { get; set; }
}

public class SyncMutacao
{
    public Guid Id { get; set; }
    public Guid UsuarioId { get; set; }
    public DateTime AplicadaEm { get; set; }
}
