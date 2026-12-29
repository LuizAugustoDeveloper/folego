import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useEstado, useFolego, useGravar, useValor, useVisao } from '../../contexto';
import { transferir } from '../../dominio/acoes';
import { contaPadrao, vivos } from '../../dominio/consultas';
import { mesFalado } from '../../dominio/datas';
import { reais } from '../../dominio/dinheiro';
import { lerPercentual } from '../../dominio/dividas';
import { aporteParaChegar, gastoEssencial, marcoParaComemorar, marcosDa, mesesCobertos, quandoChega, type GastoEssencial } from '../../dominio/reserva';
import { gravar as alterar, type Configuracao } from '../../dominio/tipos';
import { CircleCheck, PartyPopper } from '../../ui/icones';
import { Barra, Botao, Campo, CampoValor, Cartao, Opcoes, Tela, Texto, Vazio } from '../../ui/kit';

const meses = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'mês' : 'meses'}`;
type Salvar = (mudanca: Partial<Configuracao>, texto?: string) => Promise<boolean>;

export default function Reserva() {
  const visao = useVisao();
  const { cores } = useFolego();
  const { dados } = useEstado();
  const valor = useValor();
  const gravar = useGravar();
  const g = gastoEssencial(visao, vivos(dados.movimentos));
  const reservas = visao.contas.filter((c) => c.conta.tipo === 'reserva');
  const saldo = visao.saldoReserva;
  const metaMeses = visao.config.reservaMeses;
  const meta = g.media * metaMeses;
  const comemorar = marcoParaComemorar(saldo, g.media, metaMeses, visao.config.reservaMarco);
  const salvarConfig: Salvar = (mudanca, texto) =>
    gravar([alterar('configuracoes', { ...visao.config, ...mudanca })], texto, texto ? [alterar('configuracoes', visao.config)] : undefined);

  if (!reservas.length || !contaPadrao(visao)) {
    return (
      <Tela titulo="Reserva">
        <Vazio
          titulo="Seu colchão começa aqui"
          texto={`Crie uma conta do tipo reserva. O dinheiro dela fica fora do disponível para gastar.${meta > 0 ? ` Sua meta: ${meses(metaMeses)} de gastos essenciais, uns ${valor.inteiro(meta)}.` : ''}`}
          acao={<Botao titulo="Criar conta de reserva" onPress={() => router.push({ pathname: '/contas', params: { tipo: 'reserva' } })} />}
        />
        <Meta g={g} salvar={salvarConfig} />
      </Tela>
    );
  }

  const cobertos = mesesCobertos(saldo, g.media);
  return (
    <Tela titulo="Reserva">
      <Cartao style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Texto tom="apoio">Guardado na reserva</Texto>
        <Texto tipo="numero" ajustar centro>{valor.inteiro(saldo)}</Texto>
        {g.media > 0 && (
          <View style={{ width: '100%', gap: 8 }}>
            <Barra parte={meta ? saldo / meta : 0} rotulo={`Reserva: ${cobertos} de ${metaMeses} meses`} />
            <Texto centro>{cobertos >= metaMeses ? `Meta de ${meses(metaMeses)} alcançada.` : `${cobertos.toLocaleString('pt-BR')} de ${meses(metaMeses)} de gastos essenciais`}</Texto>
            <Marcos g={g} saldo={saldo} metaMeses={metaMeses} />
          </View>
        )}
        {visao.config.aporteMensal > 0 && (
          <Texto centro>
            {visao.aporteRestante > 0
              ? `Neste mês, faltam ${valor.cheio(visao.aporteRestante)} do que você planejou guardar.`
              : 'O aporte deste mês está feito. Boa!'}
          </Texto>
        )}
      </Cartao>

      {comemorar !== null && (
        <Cartao tom="marcaSuave" style={{ alignItems: 'center' }}>
          <PartyPopper size={40} color={cores.marca} />
          <Texto tipo="secao" centro>Você chegou a {meses(comemorar)} de fôlego!</Texto>
          <Texto centro>Se algo apertar, as contas essenciais de {meses(comemorar)} estão garantidas. Tranquilidade que você construiu.</Texto>
          <Botao titulo="Obrigado!" onPress={() => void salvarConfig({ reservaMarco: comemorar })} />
        </Cartao>
      )}

      <Mover />
      <Meta g={g} salvar={salvarConfig} />
      {g.media > 0 && <Simulador g={g} salvar={salvarConfig} />}
    </Tela>
  );
}

function Marcos({ g, saldo, metaMeses }: { g: GastoEssencial; saldo: number; metaMeses: number }) {
  const { cores } = useFolego();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
      {marcosDa(metaMeses).map((m) => {
        const feito = saldo >= m * g.media;
        return (
          <View key={m}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: feito ? cores.marcaSuave : cores.suave }}>
            {feito && <CircleCheck size={16} color={cores.marca} />}
            <Texto tipo="apoio" tom={feito ? 'marca' : 'apoio'}>{meses(m)}</Texto>
          </View>
        );
      })}
    </View>
  );
}

function Mover() {
  const visao = useVisao();
  const valor = useValor();
  const gravar = useGravar();
  const reservas = visao.contas.filter((c) => c.conta.tipo === 'reserva');
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [quanto, setQuanto] = useState(visao.aporteRestante);
  const dia = contaPadrao(visao)!;
  const reserva = reservas.find((r) => r.conta.id === escolhida) ?? reservas[0]!;
  const saldoDia = visao.contas.find((c) => c.conta.id === dia.id)!.saldo;
  const mover = async (guardando: boolean) => {
    const [de, para] = guardando ? [dia, reserva.conta] : [reserva.conta, dia];
    const a = transferir(de, para, quanto, visao.hoje);
    const volta = a.map((x) => ({ ...x, dados: { ...x.dados, excluido: true } }) as typeof x);
    if (await gravar(a, `${reais(quanto)} ${guardando ? 'guardados na reserva' : `de volta em ${dia.nome}`}.`, volta)) setQuanto(0);
  };
  return (
    <Cartao>
      {reservas.length > 1 && (
        <Opcoes rotulo="Conta de reserva" valor={reserva.conta.id} onChange={setEscolhida} opcoes={reservas.map((r) => ({ valor: r.conta.id, titulo: r.conta.nome }))} />
      )}
      <CampoValor rotulo="Quanto mover" valor={quanto} onChange={setQuanto} dica={`Entre ${dia.nome} (${valor.cheio(saldoDia)}) e ${reserva.conta.nome}`} />
      <Botao titulo="Guardar" desligado={!quanto} onPress={() => void mover(true)} />
      <Botao tipo="suave" titulo="Resgatar" desligado={!quanto || quanto > reserva.saldo} onPress={() => void mover(false)} />
    </Cartao>
  );
}

function Meta({ g, salvar }: { g: GastoEssencial; salvar: Salvar }) {
  const visao = useVisao();
  const valor = useValor();
  const metaMeses = visao.config.reservaMeses;
  const nomesMeses = g.meses.map((m) => mesFalado(m.mes, visao.hoje).slice(0, 3).toLowerCase()).join(', ');
  const opcoes = [...new Set([3, 6, 9, 12, metaMeses])].sort((a, b) => a - b);
  return (
    <Cartao>
      <Texto tipo="secao" titulo>Meta</Texto>
      {g.media > 0 ? (
        <>
          <Texto>Seus gastos essenciais: <Texto tipo="forte">{valor.cheio(g.media)}</Texto> por mês.</Texto>
          <Texto tipo="apoio">{g.previsto ? `Pelo que está previsto (${nomesMeses}).` : `Média de ${nomesMeses}.`} Entram as contas e gastos das categorias marcadas como essenciais.</Texto>
          <Opcoes rotulo="Meta em meses" valor={String(metaMeses)} onChange={(m) => void salvar({ reservaMeses: Number(m) }, `Meta de ${meses(Number(m))}.`)}
            opcoes={opcoes.map((m) => ({ valor: String(m), titulo: meses(m) }))} />
          <Texto>Meta: <Texto tipo="forte">{valor.cheio(g.media * metaMeses)}</Texto></Texto>
        </>
      ) : (
        <Texto>Para calcular a meta, o Fôlego soma as contas das categorias essenciais (moradia, saúde…). Ainda não há nenhuma neste período.</Texto>
      )}
      <Botao tipo="texto" titulo="Escolher as categorias essenciais" onPress={() => router.push('/categorias')} />
    </Cartao>
  );
}

function Simulador({ g, salvar }: { g: GastoEssencial; salvar: Salvar }) {
  const visao = useVisao();
  const valor = useValor();
  const metaMeses = visao.config.reservaMeses;
  const falta = Math.max(0, g.media * metaMeses - visao.saldoReserva);
  const [aporte, setAporte] = useState(visao.config.aporteMensal || aporteParaChegar(falta, 12));
  const [rende, setRende] = useState('');
  const taxa = rende.trim() === '' ? 0 : lerPercentual(rende);
  const marcos = marcosDa(metaMeses);
  const datas = quandoChega(visao.saldoReserva, aporte, taxa ?? 0, marcos.map((m) => m * g.media), visao.hoje);
  return (
    <Cartao>
      <Texto tipo="secao" titulo>Simulador</Texto>
      <CampoValor rotulo="Guardando por mês" valor={aporte} onChange={setAporte} />
      <Campo rotulo="Rendimento ao mês (%), se quiser" value={rende} onChangeText={setRende} inputMode="decimal" placeholder="0,8"
        erro={taxa === null ? 'Escreva como 0,8.' : null} dica="Deixe em branco para ver sem rendimento." />
      {marcos.map((m, i) => (
        <View key={m} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, minHeight: 32, alignItems: 'center' }}>
          <Texto>{meses(m)} ({valor.inteiro(m * g.media)})</Texto>
          <Texto tipo="forte">{visao.saldoReserva >= m * g.media ? 'já chegou' : datas[i] ? mesFalado(datas[i]!, visao.hoje).toLowerCase() : 'não chega'}</Texto>
        </View>
      ))}
      {falta > 0 && (
        <Texto tipo="apoio">
          Para completar a meta em 12 meses: {valor.cheio(aporteParaChegar(falta, 12))} por mês; em 24 meses: {valor.cheio(aporteParaChegar(falta, 24))}.
        </Texto>
      )}
      {aporte !== visao.config.aporteMensal && (
        <Botao tipo="suave" titulo={aporte ? `Planejar guardar ${valor.cheio(aporte)} por mês` : 'Parar de planejar aporte'}
          onPress={() => void salvar({ aporteMensal: aporte }, aporte ? 'Aporte planejado. Ele sai do disponível até você guardar.' : 'Sem aporte planejado.')} />
      )}
    </Cartao>
  );
}
