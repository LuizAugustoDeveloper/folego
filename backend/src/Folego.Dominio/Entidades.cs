namespace Folego.Dominio;

public enum TipoConta { Corrente, Carteira, Reserva }
public enum Natureza { Pagar, Receber }
public enum TipoSerie { Recorrente, Parcelada }
public enum TipoMovimento { Pagamento, Recebimento, Gasto, Ajuste, Transferencia }
public enum TipoDivida { Emprestimo, Financiamento, Cartao, ChequeEspecial, Outro }
public enum Estrategia { Avalanche, BolaDeNeve }

public class Configuracao : Registro
{
    [Centavos] public long MargemSeguranca { get; set; }
    public bool IncluirPrevistas { get; set; }
    [Centavos] public long AporteMensal { get; set; }
    /// <summary>Abaixo deste valor por dia o semáforo fica amarelo.</summary>
    [Centavos] public long AlertaPorDia { get; set; } = 100_00;
    public bool PrimeirosPassosFeitos { get; set; }
    /// <summary>Meta da reserva, em meses de gastos essenciais.</summary>
    public int ReservaMeses { get; set; } = 6;
    /// <summary>Maior marco (em meses) já comemorado.</summary>
    public int ReservaMarco { get; set; }
    public Estrategia EstrategiaDivida { get; set; }
    /// <summary>Além das parcelas mínimas, quanto vai para as dívidas por mês.</summary>
    [Centavos] public long ExtraDivida { get; set; }

    public override string? Validar() =>
        Regras.NaoNegativo(MargemSeguranca, "margem de segurança")
        ?? Regras.NaoNegativo(AporteMensal, "aporte mensal")
        ?? Regras.NaoNegativo(AlertaPorDia, "alerta por dia")
        ?? (ReservaMeses is < 1 or > 36 ? "A meta da reserva vai de 1 a 36 meses." : null)
        ?? (ReservaMarco is < 0 or > 36 ? "Marco da reserva inválido." : null)
        ?? Regras.NaoNegativo(ExtraDivida, "extra para as dívidas");
}

public class Conta : Registro
{
    public string Nome { get; set; } = "";
    public TipoConta Tipo { get; set; }
    [Centavos] public long SaldoInicial { get; set; }
    public DateOnly SaldoInicialEm { get; set; }
    [Centavos] public long LimiteChequeEspecial { get; set; }

    public override string? Validar() =>
        Regras.Texto(Nome, "o nome da conta", 80)
        ?? (SaldoInicial is < -Regras.ValorMaximo or > Regras.ValorMaximo ? "O saldo inicial não é válido." : null)
        ?? Regras.Data(SaldoInicialEm)
        ?? Regras.NaoNegativo(LimiteChequeEspecial, "limite do cheque especial");
}

public class Categoria : Registro
{
    public string Nome { get; set; } = "";
    public string Icone { get; set; } = "";
    public string Cor { get; set; } = "";
    public bool Essencial { get; set; }
    public int Ordem { get; set; }
    public bool Arquivada { get; set; }

    public override string? Validar() =>
        Regras.Texto(Nome, "o nome da categoria", 60)
        ?? Regras.Texto(Icone, "o ícone", 40)
        ?? Regras.Texto(Cor, "a cor", 20);
}

/// <summary>Cliente ou fonte de onde vem uma receita.</summary>
public class Fonte : Registro
{
    public string Nome { get; set; } = "";
    public bool Principal { get; set; }
    public string? Observacao { get; set; }

    public override string? Validar() =>
        Regras.Texto(Nome, "o nome do cliente", 120)
        ?? (Observacao?.Length > 500 ? "A observação passou de 500 caracteres." : null);
}

public class Serie : Registro
{
    public Natureza Natureza { get; set; }
    public TipoSerie Tipo { get; set; }
    public string Descricao { get; set; } = "";
    public Guid? CategoriaId { get; set; }
    public Guid? FonteId { get; set; }
    [Centavos] public long Valor { get; set; }
    /// <summary>O que as próximas ocorrências herdam: false = estimado (pagar) ou previsto (receber).</summary>
    public bool Confirmado { get; set; }
    public int DiaVencimento { get; set; }
    public DateOnly PrimeiraData { get; set; }
    public int ParcelaInicial { get; set; } = 1;
    public int? TotalParcelas { get; set; }
    public DateOnly? EncerradaEm { get; set; }
    public Guid? ImportacaoId { get; set; }

    public override string? Validar() =>
        Regras.Texto(Descricao, "a descrição")
        ?? Regras.Positivo(Valor, "cada parcela")
        ?? (DiaVencimento is < 1 or > 31 ? "O dia de vencimento vai de 1 a 31." : null)
        ?? Regras.Data(PrimeiraData)
        ?? (Tipo == TipoSerie.Parcelada && (TotalParcelas is null or < 1 or > 600 || ParcelaInicial < 1 || ParcelaInicial > TotalParcelas)
            ? "Confira o número de parcelas." : null);

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Categoria), CategoriaId), (typeof(Fonte), FonteId), (typeof(Importacao), ImportacaoId));
}

public class Lancamento : Registro
{
    public Natureza Natureza { get; set; }
    public string Descricao { get; set; } = "";
    [Centavos] public long ValorPrevisto { get; set; }
    public DateOnly Vencimento { get; set; }
    /// <summary>Mês a que a conta pertence, sempre no dia 1.</summary>
    public DateOnly Competencia { get; set; }
    public bool Confirmado { get; set; }
    /// <summary>Encerrado mesmo que o valor efetivo seja menor que o previsto.</summary>
    public bool Quitado { get; set; }
    public Guid? SerieId { get; set; }
    public int? ParcelaNumero { get; set; }
    public Guid? CategoriaId { get; set; }
    public Guid? FonteId { get; set; }
    /// <summary>Preenchido na fatura de cartão. Aí o valor previsto é o informado e pode ser zero (vale a soma das compras).</summary>
    public Guid? CartaoId { get; set; }
    public Guid? ImportacaoId { get; set; }

    public override string? Validar() =>
        Regras.Texto(Descricao, "a descrição")
        ?? (CartaoId is null ? Regras.Positivo(ValorPrevisto, "lançamento") : Regras.NaoNegativo(ValorPrevisto, "fatura"))
        ?? (CartaoId is not null && SerieId is not null ? "Uma fatura não pode fazer parte de uma série." : null)
        ?? Regras.Data(Vencimento)
        ?? Regras.Data(Competencia)
        ?? (Competencia.Day != 1 ? "A competência precisa ser o primeiro dia do mês." : null);

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Serie), SerieId), (typeof(Categoria), CategoriaId), (typeof(Fonte), FonteId),
            (typeof(Cartao), CartaoId), (typeof(Importacao), ImportacaoId));
}

public class Cartao : Registro
{
    public string Nome { get; set; } = "";
    public string Cor { get; set; } = "";
    public int DiaFechamento { get; set; }
    public int DiaVencimento { get; set; }
    [Centavos] public long Limite { get; set; }
    public Guid? ContaId { get; set; }
    public bool Arquivado { get; set; }
    public Guid? ImportacaoId { get; set; }

    public override string? Validar() =>
        Regras.Texto(Nome, "o nome do cartão", 80)
        ?? Regras.Texto(Cor, "a cor", 20)
        ?? (DiaFechamento is < 1 or > 31 || DiaVencimento is < 1 or > 31 ? "Os dias de fechamento e vencimento vão de 1 a 31." : null)
        ?? Regras.NaoNegativo(Limite, "limite");

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Conta), ContaId), (typeof(Importacao), ImportacaoId));
}

/// <summary>Compra no cartão. Não mexe no saldo; as parcelas são calculadas a partir do total.</summary>
public class Compra : Registro
{
    public Guid CartaoId { get; set; }
    public string Descricao { get; set; } = "";
    public DateOnly Data { get; set; }
    [Centavos] public long ValorTotal { get; set; }
    public int Parcelas { get; set; } = 1;
    public int ParcelaInicial { get; set; } = 1;
    /// <summary>Mês (dia 1) da fatura em que cai a parcela inicial.</summary>
    public DateOnly PrimeiraFatura { get; set; }
    public Guid? CategoriaId { get; set; }
    /// <summary>Foto do comprovante. Não entra em Referencias: ela sobe depois da compra.</summary>
    public Guid? ComprovanteId { get; set; }

    public override string? Validar() =>
        Regras.Texto(Descricao, "a descrição")
        ?? Regras.Positivo(ValorTotal, "compra")
        ?? (Parcelas is < 1 or > 120 || ParcelaInicial < 1 || ParcelaInicial > Parcelas ? "Confira o número de parcelas." : null)
        ?? (ValorTotal < Parcelas ? "Cada parcela precisa ter pelo menos um centavo." : null)
        ?? Regras.Data(Data)
        ?? Regras.Data(PrimeiraFatura)
        ?? (PrimeiraFatura.Day != 1 ? "O mês da fatura precisa ser o primeiro dia do mês." : null);

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Cartao), (Guid?)CartaoId), (typeof(Categoria), CategoriaId));
}

/// <summary>Dívida para o plano de quitação. As parcelas continuam sendo lançamentos a pagar.</summary>
public class Divida : Registro
{
    public string Nome { get; set; } = "";
    public TipoDivida Tipo { get; set; }
    [Centavos] public long SaldoDevedor { get; set; }
    public DateOnly SaldoEm { get; set; }
    /// <summary>Juros ao mês em centésimos de ponto percentual: 2,99% = 299.</summary>
    public int JurosMes { get; set; }
    [Centavos] public long ParcelaMinima { get; set; }
    public Guid? SerieId { get; set; }
    /// <summary>Cheque especial: o saldo devedor segue o saldo negativo desta conta.</summary>
    public Guid? ContaId { get; set; }
    public DateOnly? QuitadaEm { get; set; }

    public override string? Validar() =>
        Regras.Texto(Nome, "o nome da dívida", 80)
        ?? Regras.NaoNegativo(SaldoDevedor, "saldo devedor")
        ?? Regras.Data(SaldoEm)
        ?? (JurosMes is < 0 or > 5000 ? "Os juros vão de 0% a 50% ao mês." : null)
        ?? Regras.NaoNegativo(ParcelaMinima, "parcela mínima")
        ?? (QuitadaEm is { } q ? Regras.Data(q) : null);

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Serie), SerieId), (typeof(Conta), ContaId));
}

/// <summary>Uma planilha importada. Tudo o que veio dela aponta para cá, para poder desfazer.</summary>
public class Importacao : Registro
{
    public string ArquivoNome { get; set; } = "";
    public string ArquivoHash { get; set; } = "";
    public DateOnly ImportadaEm { get; set; }
    public int Itens { get; set; }

    public override string? Validar() =>
        Regras.Texto(ArquivoNome, "o nome do arquivo")
        ?? Regras.Texto(ArquivoHash, "a impressão digital do arquivo", 64)
        ?? Regras.Data(ImportadaEm)
        ?? (Itens is < 0 or > 100_000 ? "Quantidade de itens inválida." : null);
}

/// <summary>Tudo que muda o saldo de uma conta. O valor tem sinal: entrada positiva, saída negativa.</summary>
public class Movimento : Registro
{
    public Guid ContaId { get; set; }
    public Guid? LancamentoId { get; set; }
    public TipoMovimento Tipo { get; set; }
    [Centavos] public long Valor { get; set; }
    public DateOnly Data { get; set; }
    public string? Descricao { get; set; }
    public Guid? CategoriaId { get; set; }
    public Guid? TransferenciaId { get; set; }

    public override string? Validar()
    {
        if (Valor is 0 or < -Regras.ValorMaximo or > Regras.ValorMaximo) return "O valor do movimento não é válido.";
        if (Descricao?.Length > 200) return "A descrição passou de 200 caracteres.";
        if (Tipo is TipoMovimento.Pagamento or TipoMovimento.Recebimento && LancamentoId is null)
            return "O pagamento precisa estar ligado a um lançamento.";
        if (Tipo is TipoMovimento.Pagamento or TipoMovimento.Gasto && Valor > 0) return "Uma saída precisa ter valor negativo.";
        if (Tipo == TipoMovimento.Recebimento && Valor < 0) return "Um recebimento precisa ter valor positivo.";
        if (Tipo == TipoMovimento.Transferencia && TransferenciaId is null) return "A transferência está incompleta.";
        return Regras.Data(Data);
    }

    public override IEnumerable<(Type, Guid)> Referencias() =>
        Refs((typeof(Conta), ContaId), (typeof(Lancamento), LancamentoId), (typeof(Categoria), CategoriaId));
}
