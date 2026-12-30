namespace Folego.Dominio;

/// <summary>
/// Foto do comprovante de uma compra. Fica fora da sincronização: sobe depois da compra e só desce quando alguém abre.
/// A compra aponta para ela sem chave estrangeira, porque a foto pode chegar bem depois.
/// </summary>
public class Comprovante
{
    public Guid Id { get; set; }
    public Guid UsuarioId { get; set; }
    public DateTime CriadoEm { get; set; }
    public byte[] Imagem { get; set; } = [];
}
