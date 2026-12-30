import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useEstado, useGravar, useValor, useVisao } from '../contexto';
import { gastar, lancar, valorDaParcela } from '../dominio/acoes';
import { comprar, faturaDaCompra, venceEm } from '../dominio/cartoes';
import { dataCurta, mesFalado } from '../dominio/datas';
import { contaPadrao, semAcento, sugestoes, type LancamentoVisto } from '../dominio/consultas';
import { reais } from '../dominio/dinheiro';
import { novoId } from '../dominio/ids';
import { gravar as alterar, type Alteracao } from '../dominio/tipos';
import { CampoData } from '../ui/CampoData';
import { CampoFoto, fotoEmMaos, levarFoto } from '../ui/Comprovante';
import { Botao, Campo, CampoValor, Cartao, IconeCategoria, Interruptor, Opcoes, Tela, Texto, fechar } from '../ui/kit';

type Tipo = 'pagar' | 'receber' | 'gasto' | 'cartao';
const PARCELAS_RAPIDAS = ['1', '2', '3', '4', '5', '6', '10', '12'];
type Repeticao = 'uma-vez' | 'todo-mes' | 'parcelado';

/** Lançar em 3 toques: "+", uma sugestão, "Salvar". O teclado de números já abre com a tela. */
export default function Novo() {
  const p = useLocalSearchParams<{ tipo?: string; cartao?: string; foto?: string }>();
  const visao = useVisao();
  const { dados } = useEstado();
  const valorVisto = useValor();
  const gravar = useGravar();
  const [tipo, setTipo] = useState<Tipo>(p.tipo === 'receber' || p.tipo === 'cartao' ? p.tipo : 'pagar');
  const ativos = visao.cartoes.filter((c) => !c.cartao.arquivado);
  // Padrão: o cartão pedido, senão o da última compra, senão o primeiro.
  const [cartaoId, setCartaoId] = useState<string | null>(
    ativos.find((c) => c.cartao.id === p.cartao)?.cartao.id
    ?? ativos.find((c) => c.cartao.id === visao.compras[0]?.cartaoId)?.cartao.id
    ?? ativos[0]?.cartao.id ?? null);
  const [vezes, setVezes] = useState('1');
  const [outraVez, setOutraVez] = useState(false);
  const [valor, setValor] = useState(0);
  const [descricao, setDescricao] = useState('');
  const [data, setData] = useState(visao.hoje);
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [fonteId, setFonteId] = useState<string | null>(null);
  const [clienteNovo, setClienteNovo] = useState('');
  const [firme, setFirme] = useState(true);
  const [repeticao, setRepeticao] = useState<Repeticao>('uma-vez');
  const [total, setTotal] = useState('');
  const [atual, setAtual] = useState('1');
  const [ehTotal, setEhTotal] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mostrarErros, setMostrarErros] = useState(false);
  const [foto, setFoto] = useState<string | null>(() => (p.foto ? fotoEmMaos() : null));
  useEffect(() => levarFoto(null), []);

  const conta = contaPadrao(visao);
  const nTotal = Number(total);
  const nAtual = Number(atual);
  const parcelasOk = repeticao !== 'parcelado' || (nTotal >= 1 && nTotal <= 600 && nAtual >= 1 && nAtual <= nTotal);
  const parcela = repeticao === 'parcelado' && ehTotal && nTotal > 0 ? valorDaParcela(valor, nTotal) : valor;
  const semConta = tipo === 'gasto' && !conta;
  const cartao = ativos.find((c) => c.cartao.id === cartaoId)?.cartao;
  const nVezes = Number(vezes);
  const vezesOk = nVezes >= 1 && nVezes <= 120 && valor >= nVezes;
  const ok = valor > 0 && (tipo === 'gasto' || descricao.trim() !== '') && parcelasOk && !semConta && (tipo !== 'cartao' || (!!cartao && vezesOk));

  const usar = (v: LancamentoVisto) => {
    setDescricao(v.l.descricao);
    setCategoriaId(v.l.categoriaId);
    setFonteId(v.l.fonteId);
    if (!valor) setValor(v.valor);
  };

  const salvar = async () => {
    if (!ok) { setMostrarErros(true); return; }
    setSalvando(true);
    let a: Alteracao[] = [];
    const comprovante = tipo === 'cartao' && foto ? { id: novoId(), imagem: foto } : null;
    if (tipo === 'cartao') a = comprar(dados, { cartao: cartao!, descricao, data, valorTotal: valor, parcelas: nVezes, parcelaInicial: 1, categoriaId, comprovanteId: comprovante?.id ?? null });
    else if (tipo === 'gasto') a = gastar(conta!.id, valor, visao.hoje, descricao, categoriaId);
    else {
      let fonte = tipo === 'receber' ? fonteId : null;
      const nome = clienteNovo.trim();
      if (tipo === 'receber' && !fonte && nome) {
        const igual = visao.fontes.find((f) => semAcento(f.nome) === semAcento(nome));
        fonte = igual?.id ?? novoId();
        if (!igual) a.push(alterar('fontes', { id: fonte, excluido: false, nome, principal: false, observacao: null }));
      }
      a.push(...lancar({
        natureza: tipo, descricao, valor: parcela, vencimento: data, confirmado: firme, fonteId: fonte,
        categoriaId: tipo === 'pagar' ? categoriaId : null,
        repeticao: repeticao === 'parcelado' ? { parcelaInicial: nAtual, total: nTotal } : repeticao,
      }, visao.hoje));
    }
    const deu = await gravar(a, tipo === 'cartao' ? `${descricao.trim()} lançada no ${cartao!.nome}.` : `${descricao.trim() || 'Gasto'} lançado.`, undefined, comprovante);
    setSalvando(false);
    if (deu) fechar();
  };

  const mudarTipo = (t: Tipo) => {
    setTipo(t);
    // Receita nova começa como prevista: só conta no disponível depois de confirmada.
    setFirme(t !== 'receber');
  };
  const sugeridas = tipo === 'gasto' || tipo === 'cartao' ? [] : sugestoes(visao, tipo, descricao).filter((s) => s.l.descricao !== descricao);
  const busca = semAcento(descricao);
  const comprasAntes = tipo !== 'cartao' ? [] : [...new Map(visao.compras
    .filter((c) => semAcento(c.descricao).includes(busca) && c.descricao !== descricao)
    .map((c) => [semAcento(c.descricao), c])).values()].slice(0, 5);
  const fatura = cartao ? faturaDaCompra(cartao, data) : null;

  // Com foto, ela sobe para o topo: dá para ler o valor enquanto digita.
  const campoFoto = <CampoFoto nova={foto} onNova={setFoto} onTirar={() => setFoto(null)} />;

  return (
    <Tela titulo="Lançar" voltar rodape={<Botao titulo="Salvar" ocupado={salvando} onPress={() => void salvar()} />}>
      <Opcoes<Tipo> rotulo="Tipo" valor={tipo} onChange={mudarTipo}
        opcoes={[{ valor: 'pagar', titulo: 'A pagar' }, { valor: 'receber', titulo: 'A receber' }, { valor: 'gasto', titulo: 'Gasto de hoje' }, { valor: 'cartao', titulo: 'No cartão' }]} />
      {tipo === 'cartao' && foto && campoFoto}
      <CampoValor grande autoFocus rotulo={tipo === 'cartao' ? 'Valor da compra' : repeticao === 'parcelado' && tipo !== 'gasto' ? (ehTotal ? 'Valor total' : 'Valor de cada parcela') : 'Valor'} valor={valor} onChange={setValor} />
      {mostrarErros && !valor && <Texto tom="vermelho" centro>Digite o valor.</Texto>}

      <View style={{ gap: 8 }}>
        <Campo
          rotulo={tipo === 'gasto' ? 'Com o quê? (opcional)' : tipo === 'cartao' ? 'O que comprou?' : 'Descrição'} value={descricao} onChangeText={setDescricao} maxLength={200}
          placeholder={tipo === 'pagar' ? 'Energia, aluguel, carro…' : tipo === 'receber' ? 'Mensalidade, projeto…' : 'Mercado, combustível…'}
          erro={mostrarErros && tipo !== 'gasto' && !descricao.trim() ? 'Escreva uma descrição.' : null}
        />
        {sugeridas.length > 0 && (
          <Opcoes rotulo="Usadas antes" valor={null} onChange={(id) => usar(sugeridas.find((s) => s.l.id === id)!)}
            opcoes={sugeridas.map((s) => ({ valor: s.l.id, titulo: valor ? s.l.descricao : `${s.l.descricao} · ${valorVisto.inteiro(s.valor)}` }))} />
        )}
        {comprasAntes.length > 0 && (
          <Opcoes rotulo="Compradas antes" valor={null}
            onChange={(id) => { const c = comprasAntes.find((x) => x.id === id)!; setDescricao(c.descricao); setCategoriaId(c.categoriaId); }}
            opcoes={comprasAntes.map((c) => ({ valor: c.id, titulo: c.descricao }))} />
        )}
      </View>

      {tipo === 'cartao' && !foto && campoFoto}
      {tipo === 'cartao' ? (
        ativos.length === 0 ? (
          <Cartao>
            <Texto>Cadastre o cartão com os dias de fechamento e vencimento. Depois as compras caem sozinhas na fatura certa.</Texto>
            <Botao tipo="suave" titulo="Cadastrar cartão" onPress={() => router.push('/cartao/novo')} />
          </Cartao>
        ) : (
          <>
            {ativos.length > 1 && (
              <View style={{ gap: 8 }}>
                <Texto tipo="forte">Cartão</Texto>
                <Opcoes rotulo="Cartão" valor={cartaoId} onChange={setCartaoId} opcoes={ativos.map((c) => ({ valor: c.cartao.id, titulo: c.cartao.nome }))} />
              </View>
            )}
            <CampoData rotulo="Data da compra" valor={data} onChange={setData} />
            <View style={{ gap: 8 }}>
              <Texto tipo="forte">Parcelas</Texto>
              <Opcoes rotulo="Parcelas" valor={outraVez ? 'outra' : vezes}
                onChange={(v) => { if (v === 'outra') { setOutraVez(true); setVezes(''); } else { setOutraVez(false); setVezes(v); } }}
                opcoes={[...PARCELAS_RAPIDAS.map((n) => ({ valor: n, titulo: n === '1' ? 'À vista' : `${n}x` })), { valor: 'outra', titulo: 'Outra' }]} />
              {outraVez && <Campo rotulo="Quantas parcelas?" inputMode="numeric" maxLength={3} value={vezes} autoFocus onChangeText={(t) => setVezes(t.replace(/\D/g, ''))} />}
            </View>
            {cartao && fatura && (
              <Texto tom="apoio">
                {nVezes > 1 && vezesOk ? `${nVezes} × ${reais(Math.floor(valor / nVezes))}, a primeira na fatura` : 'Cai na fatura'} de {mesFalado(fatura, visao.hoje).toLowerCase()}, que vence em {dataCurta(venceEm(cartao, fatura)).slice(0, 5)}.
              </Texto>
            )}
            {mostrarErros && !vezesOk && <Texto tom="vermelho">Confira o número de parcelas.</Texto>}
          </>
        )
      ) : tipo === 'gasto' ? (
        <Texto tipo="apoio">{conta ? `Sai agora de ${conta.nome}.` : 'Cadastre uma conta em Mais > Contas e saldos para lançar gastos.'}</Texto>
      ) : (
        <>
          <CampoData rotulo={repeticao === 'uma-vez' ? (tipo === 'pagar' ? 'Vence em' : 'Entra em') : repeticao === 'todo-mes' ? 'Primeiro vencimento' : 'Vencimento da parcela atual'} valor={data} onChange={setData} />
          <View style={{ gap: 8 }}>
            <Texto tipo="forte">Repete?</Texto>
            <Opcoes<Repeticao> rotulo="Repetição" valor={repeticao} onChange={setRepeticao}
              opcoes={[{ valor: 'uma-vez', titulo: 'Uma vez' }, { valor: 'todo-mes', titulo: 'Todo mês' }, { valor: 'parcelado', titulo: 'Parcelado' }]} />
          </View>
          {repeticao === 'parcelado' && (
            <Cartao>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                <View style={{ flex: 1, minWidth: 140 }}><Campo rotulo="Parcela atual" inputMode="numeric" value={atual} onChangeText={(t) => setAtual(t.replace(/\D/g, ''))} maxLength={3} /></View>
                <View style={{ flex: 1, minWidth: 140 }}><Campo rotulo="Total de parcelas" inputMode="numeric" value={total} onChangeText={(t) => setTotal(t.replace(/\D/g, ''))} maxLength={3} placeholder="60" /></View>
              </View>
              <Interruptor titulo="Digitei o valor total" dica="Divido pelas parcelas para você" valor={ehTotal} onChange={setEhTotal} />
              {parcelasOk && valor > 0
                ? <Texto tom="apoio">{descricao.trim() || 'Conta'} {nAtual}/{nTotal} até {nTotal}/{nTotal}: {nTotal - nAtual + 1} × {reais(parcela)}</Texto>
                : mostrarErros && !parcelasOk && <Texto tom="vermelho">Confira o número de parcelas.</Texto>}
            </Cartao>
          )}
          <Interruptor
            titulo={tipo === 'pagar' ? 'O valor é certo' : 'Já está confirmado'}
            dica={tipo === 'pagar' ? 'Desligue para contas que variam, como energia e água' : 'Só o que está confirmado entra no disponível para gastar'}
            valor={firme} onChange={setFirme}
          />
        </>
      )}

      {tipo === 'receber' ? (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Cliente</Texto>
          {visao.fontes.length > 0 && (
            <Opcoes rotulo="Cliente" valor={fonteId} onChange={(id) => { setFonteId(id === fonteId ? null : id); setClienteNovo(''); }}
              opcoes={visao.fontes.map((f) => ({ valor: f.id, titulo: f.nome }))} />
          )}
          {!fonteId && <Campo rotulo="Novo cliente (opcional)" value={clienteNovo} onChangeText={setClienteNovo} maxLength={120} />}
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Texto tipo="forte">Categoria</Texto>
          <Opcoes rotulo="Categoria" valor={categoriaId} onChange={(id) => setCategoriaId(id === categoriaId ? null : id)}
            opcoes={visao.categorias.map((c) => ({ valor: c.id, titulo: c.nome, icone: <IconeCategoria icone={c.icone} cor={c.cor} tamanho={26} /> }))} />
        </View>
      )}
    </Tela>
  );
}
