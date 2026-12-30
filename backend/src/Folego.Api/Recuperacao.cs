using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;

namespace Folego.Api;

/// <summary>
/// Códigos para criar uma senha nova: 8 números, 15 minutos, 5 tentativas, uso único, no máximo 3 por hora por conta.
/// Fica em memória, como as senhas erradas: se a API reiniciar, a pessoa pede outro código.
/// </summary>
public class CodigosDeSenha(TimeProvider relogio)
{
    private sealed class Pedido
    {
        public string? Resumo;
        public DateTimeOffset ValeAte;
        public int Erros;
        public List<DateTimeOffset> Envios = [];
    }

    private readonly Dictionary<Guid, Pedido> pedidos = [];

    /// <summary>Cria um código e cancela o anterior; null se a conta já pediu demais na última hora.</summary>
    public string? Criar(Guid usuario)
    {
        lock (pedidos)
        {
            var agora = relogio.GetUtcNow();
            if (!pedidos.TryGetValue(usuario, out var p)) pedidos[usuario] = p = new();
            p.Envios.RemoveAll(e => e <= agora.AddHours(-1));
            if (p.Envios.Count >= 3) return null;
            var codigo = RandomNumberGenerator.GetInt32(100_000_000).ToString("D8");
            p.Envios.Add(agora);
            (p.Resumo, p.ValeAte, p.Erros) = (Resumir(codigo), agora.AddMinutes(15), 0);
            return codigo;
        }
    }

    /// <summary>Confere e, se estiver certo, gasta o código.</summary>
    public bool Usar(Guid usuario, string? codigo)
    {
        lock (pedidos)
        {
            if (!pedidos.TryGetValue(usuario, out var p) || p.Resumo is null || p.ValeAte <= relogio.GetUtcNow()) return false;
            var digitos = new string((codigo ?? "").Where(char.IsAsciiDigit).Take(20).ToArray());
            var certo = p.Resumo == Resumir(digitos);
            if (certo || ++p.Erros >= 5) p.Resumo = null;
            return certo;
        }
    }

    private static string Resumir(string codigo) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(codigo)));
}

/// <summary>Envia e-mails por SMTP com TLS. Sem Email:De configurado, a recuperação de senha nem aparece.</summary>
public class Carteiro(IConfiguration cfg, ILogger<Carteiro> log)
{
    public virtual bool Ativo => !string.IsNullOrEmpty(cfg["Email:De"]);

    public virtual async Task Enviar(string para, string assunto, string texto)
    {
        try
        {
            using var m = new MailMessage(new MailAddress(cfg["Email:De"]!, "Fôlego", Encoding.UTF8), new MailAddress(para))
            { Subject = assunto, Body = texto, SubjectEncoding = Encoding.UTF8, BodyEncoding = Encoding.UTF8 };
            using var smtp = new SmtpClient();
            if (cfg["Email:Pasta"] is { Length: > 0 } pasta)
            {
                // Só para testes: grava o e-mail num arquivo em vez de enviar.
                smtp.DeliveryMethod = SmtpDeliveryMethod.SpecifiedPickupDirectory;
                smtp.PickupDirectoryLocation = pasta;
            }
            else
            {
                (smtp.Host, smtp.Port, smtp.EnableSsl) = (cfg["Email:Servidor"]!, cfg.GetValue("Email:Porta", 587), true);
                smtp.Credentials = new NetworkCredential(cfg["Email:Usuario"] ?? cfg["Email:De"], cfg["Email:Senha"]);
            }
            using var prazo = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            await smtp.SendMailAsync(m, prazo.Token);
        }
        catch (Exception e)
        {
            // Sem endereço nem conteúdo no registro.
            log.LogError("Não consegui enviar um e-mail: {Tipo} {Situacao}", e.GetType().Name, (e as SmtpException)?.StatusCode);
        }
    }
}
