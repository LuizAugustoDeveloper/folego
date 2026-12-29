using System.Security.Cryptography;
using System.Text;
using Konscious.Security.Cryptography;

namespace Folego.Infra;

/// <summary>Argon2id com 19 MiB e 2 passadas. Formato guardado: sal.hash em base64.</summary>
public static class Senhas
{
    public static string Gerar(string senha)
    {
        var sal = RandomNumberGenerator.GetBytes(16);
        return $"{Convert.ToBase64String(sal)}.{Convert.ToBase64String(Calcular(senha, sal))}";
    }

    public static bool Conferir(string senha, string guardada)
    {
        var partes = guardada.Split('.');
        // Argon2 não aceita senha vazia.
        return senha.Length > 0 && partes.Length == 2 && CryptographicOperations.FixedTimeEquals(
            Calcular(senha, Convert.FromBase64String(partes[0])), Convert.FromBase64String(partes[1]));
    }

    public static string? Problema(string? senha) =>
        senha is null || senha.Length < 10 ? "A senha precisa ter pelo menos 10 caracteres." :
        senha.Length > 200 ? "A senha é longa demais." :
        !senha.Any(char.IsLetter) || !senha.Any(char.IsDigit) ? "Use letras e números na senha." : null;

    private static byte[] Calcular(string senha, byte[] sal)
    {
        using var argon = new Argon2id(Encoding.UTF8.GetBytes(senha))
        { Salt = sal, MemorySize = 19456, Iterations = 2, DegreeOfParallelism = 1 };
        return argon.GetBytes(32);
    }
}
