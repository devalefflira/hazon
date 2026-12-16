import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { osaService } from './service';
import type { Endereco, Evento, Ocorrencia } from './tipos';
import { botao, campo, defasado, horarioLoja, instante, mensagem, painel, primario, quantidade, rotulosEstado, rotulosResultado } from './visual';

const acoes = {
  atribuir: 'Definir responsável e prazo', localizar: 'Mercadoria encontrada no depósito',
  outro_ponto: 'Mercadoria encontrada em outro ponto de venda', divergencia: 'Encaminhar para conferência de estoque',
  abastecer: 'Encaminhar ao Abastecimento', repor: 'Registrar quantidade reposta',
  verificar: 'Confirmar presença na prateleira', conferir_disponivel: 'Confirmar disponibilidade na prateleira',
  retirar_mix: 'Registrar retirada autorizada do mix', observacao: 'Observação da ronda'
} as const;
type Acao = Exclude<keyof typeof acoes,'observacao'>;
const peso = { urgente: 0, alta: 1, normal: 2 };

function Historico({ id }: { id: string }) {
  const [eventos,setEventos] = useState<Evento[]>();
  const [nomes,setNomes] = useState(new Map<string,string>());
  const [erro,setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    void (async () => {
      try {
        const lista = await osaService.eventos(id);
        if (ativo) setEventos(lista);
        const responsaveis = await osaService.nomes([...new Set(lista.map(item => item.autor))]);
        if (ativo) setNomes(responsaveis);
      } catch (falha) { if (ativo) setErro(mensagem(falha)); }
    })();
    return () => { ativo = false; };
  }, [id]);
  return <div className="space-y-2">
    {erro && <p role="alert" className="text-red-800">{erro}</p>}
    {!eventos && !erro && <p role="status">Carregando histórico…</p>}
    {eventos?.map(evento => <div key={evento.id} className="rounded-xl bg-slate-100 p-2 text-sm">
      <p className="font-bold">{acoes[evento.acao as keyof typeof acoes] ?? evento.acao} · {instante(evento.criado_em)}</p>
      <p>{nomes.get(evento.autor) ?? 'Usuário'}</p>
      <p className="break-words">{evento.acao === 'observacao' && evento.detalhe
        ? rotulosResultado[evento.detalhe as keyof typeof rotulosResultado] : evento.detalhe}</p>
      <p>{evento.local_verificado}{evento.quantidade !== null && ` · ${quantidade.format(evento.quantidade)}`}</p>
    </div>)}
  </div>;
}

function ContagemAnterior({ produto }: { produto: string }) {
  const [linhas,setLinhas] = useState<Awaited<ReturnType<typeof osaService.ultimaContagemEmpresa>>>();
  const [erro,setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    osaService.ultimaContagemEmpresa(produto).then(dados => { if (ativo) setLinhas(dados); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, [produto]);
  if (erro) return <p role="alert" className="text-red-800">{erro}</p>;
  if (!linhas) return <p role="status">Consultando Inventário…</p>;
  if (!linhas.length) return <p>Nenhuma contagem finalizada encontrada.</p>;
  const contagem = linhas[0].inventarios;
  const locais = new Map<string,number>();
  for (const item of linhas) {
    const local = item.locais_captura?.nome ?? 'Local sem identificação';
    locais.set(local,(locais.get(local) ?? 0) + Number(item.quantidade_contabilizada));
  }
  return <div className="text-sm">
    <p><strong>{contagem.codigo_customizado} · {instante(contagem.created_at)}</strong></p>
    <p>Contagem anterior da empresa. Confirme a loja e o local físico antes de repor.</p>
    <ul>{[...locais].map(([nome,qtd]) => <li key={nome}>{nome} · {quantidade.format(qtd)}</li>)}</ul>
  </div>;
}

function Tratar({ item, enderecos, onFechar, onSalvar }: {
  item: Ocorrencia; enderecos: Endereco[]; onFechar: () => void; onSalvar: () => void
}) {
  const [acao,setAcao] = useState<Acao>('atribuir');
  const [responsavel,setResponsavel] = useState(item.responsavel ?? '');
  const [prazo,setPrazo] = useState(item.prazo ? new Date(new Date(item.prazo).getTime() - 10800000).toISOString().slice(0,16) : '');
  const [prioridade,setPrioridade] = useState(item.prioridade);
  const [detalhe,setDetalhe] = useState('');
  const [local,setLocal] = useState('');
  const [qtd,setQtd] = useState('');
  const [confirmado,setConfirmado] = useState(false);
  const [ocupado,setOcupado] = useState(false);
  const [erro,setErro] = useState('');
  const [mostrarContagem,setMostrarContagem] = useState(false);
  const pedeLocal = acao === 'localizar' || acao === 'outro_ponto' || acao === 'divergencia';
  const pedeRelato = acao === 'divergencia' || acao === 'abastecer' || acao === 'retirar_mix' || acao === 'conferir_disponivel';
  const pedeConfirmacao = acao === 'verificar' || acao === 'conferir_disponivel';

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true); setErro('');
    try {
      await osaService.tratar(item, {
        p_acao: acao, p_detalhe: detalhe.trim() || null, p_local: pedeLocal ? local : null,
        p_quantidade: (pedeLocal || acao === 'repor') && qtd ? Number(qtd) : null,
        p_responsavel: acao === 'atribuir' ? responsavel : null, p_prazo: acao === 'atribuir' && prazo ? horarioLoja(prazo) : null,
        p_prioridade: acao === 'atribuir' ? prioridade : null
      });
      onSalvar();
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  return <ModalTelaCheia titulo="Tratar ocorrência" onVoltar={() => { if (!ocupado) onFechar(); }}>
    <form className="mx-auto max-w-xl p-3 sm:p-6" onSubmit={salvar}>
      <fieldset disabled={ocupado} className={`${painel} space-y-3`}>
        <h2 className="break-words font-black">{item.produtos?.descricao ?? item.produto_id}</h2>
        <button type="button" className={botao} aria-expanded={mostrarContagem} onClick={() => setMostrarContagem(!mostrarContagem)}>
          Última contagem do Inventário
        </button>
        {mostrarContagem && <ContagemAnterior produto={item.produto_id} />}
        <label className="block text-sm font-bold">Ação
          <select value={acao} className={campo} onChange={e => {
            setAcao(e.target.value as Acao); setQtd(''); setLocal(''); setDetalhe(''); setConfirmado(false); setErro('');
          }}>
            {Object.entries(acoes).filter(([valor]) => valor !== 'observacao' && (valor !== 'verificar' || item.estado === 'verificacao'))
              .map(([valor,rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </label>
        {acao === 'atribuir' && <>
          <label className="block text-sm font-bold">Responsável ou equipe<input required maxLength={120} className={campo}
            value={responsavel} onChange={e => setResponsavel(e.target.value)} /></label>
          <label className="block text-sm font-bold">Prazo na hora da loja<input type="datetime-local" className={campo} value={prazo} onChange={e => setPrazo(e.target.value)} /></label>
          <label className="block text-sm font-bold">Prioridade<select className={campo} value={prioridade} onChange={e => setPrioridade(e.target.value as Ocorrencia['prioridade'])}>
            <option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option>
          </select></label>
        </>}
        {pedeLocal && <label className="block text-sm font-bold">{acao === 'divergencia' ? 'Locais já conferidos' : 'Local onde encontrou'}
          <input required className={campo} value={local} onChange={e => setLocal(e.target.value)} list="osa-locais-tratamento" />
          <datalist id="osa-locais-tratamento">{enderecos.filter(e => e.ativo && e.loja === item.loja && (acao !== 'localizar' || e.ambiente === 'deposito'))
            .map(e => <option key={e.id} value={`${e.codigo} · ${e.estrutura}`} />)}</datalist>
        </label>}
        {(acao === 'repor' || acao === 'localizar' || acao === 'outro_ponto') && <label className="block text-sm font-bold">
          {acao === 'repor' ? 'Quantidade reposta' : 'Quantidade encontrada'}
          <input className={campo} type="number" min={acao === 'repor' ? '0.000001' : '0'} step="any" required={acao === 'repor'} value={qtd} onChange={e => setQtd(e.target.value)} />
        </label>}
        <label className="block text-sm font-bold">{pedeRelato ? 'Registre o motivo ou o encaminhamento' : 'Observação (opcional)'}
          <textarea className={campo} rows={3} maxLength={1000} required={pedeRelato} value={detalhe} onChange={e => setDetalhe(e.target.value)} />
        </label>
        {pedeConfirmacao && <label className="flex gap-2 text-sm font-bold">
          <input type="checkbox" required checked={confirmado} onChange={e => setConfirmado(e.target.checked)} /> Confirmei a presença no ponto auditado
        </label>}
        {erro && <p role="alert" className="text-sm text-red-800">{erro}</p>}
        <button type="submit" className={primario}>{ocupado ? 'Salvando…' : 'Registrar ação'}</button>
      </fieldset>
    </form>
  </ModalTelaCheia>;
}

export default function OcorrenciasOsa({ loja, enderecos }: { loja: string; enderecos: Endereco[] }) {
  const [itens,setItens] = useState<Ocorrencia[]>();
  const [versao,setVersao] = useState(0);
  const [erro,setErro] = useState('');
  const [busca,setBusca] = useState('');
  const [situacao,setSituacao] = useState('abertas');
  const [editar,setEditar] = useState<Ocorrencia>();
  const [historico,setHistorico] = useState('');
  useEffect(() => {
    let ativo = true;
    osaService.ocorrencias(loja).then(lista => { if (ativo) setItens(lista); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, [loja,versao]);
  const localPorId = new Map(enderecos.map(item => [item.id,item]));
  const vistos = (itens ?? []).filter(item =>
    (situacao === 'todas' || (situacao === 'abertas' ? !item.encerrado_em : situacao === 'encerradas' ? !!item.encerrado_em : item.estado === situacao))
    && `${item.produtos?.descricao ?? ''} ${item.produtos?.codprod ?? ''} ${localPorId.get(item.endereco_id)?.codigo ?? ''} ${item.responsavel ?? ''}`.toLowerCase().includes(busca.trim().toLowerCase())
  ).sort((a,b) => peso[a.prioridade] - peso[b.prioridade] || (a.prazo ?? 'Z').localeCompare(b.prazo ?? 'Z') || a.deteccao_em.localeCompare(b.deteccao_em));
  return <section className="space-y-3">
    <div className={`${painel} grid gap-3 sm:grid-cols-2`}>
      <label className="text-sm font-bold">Buscar produto, endereço ou responsável<input type="search" className={campo} value={busca} onChange={e => setBusca(e.target.value)} /></label>
      <label className="text-sm font-bold">Situação<select className={campo} value={situacao} onChange={e => setSituacao(e.target.value)}>
        <option value="abertas">Abertas</option><option value="encerradas">Encerradas</option><option value="todas">Todas</option>
        {Object.entries(rotulosEstado).map(([id,rotulo]) => <option value={id} key={id}>{rotulo}</option>)}
      </select></label>
    </div>
    {erro && <p role="alert" className="text-red-800">{erro}</p>}
    {!itens && !erro && <p role="status">Carregando ocorrências…</p>}
    {itens && !vistos.length && <p className={painel}>Nenhuma ocorrência para este filtro.</p>}
    {vistos.map(item => {
      const vencida = !item.encerrado_em && item.prazo && new Date(item.prazo).getTime() < Date.now();
      return <article key={item.id} className={`${painel} space-y-2`}>
        <div className="flex flex-wrap justify-between gap-2"><h2 className="break-words font-black">{item.produtos?.descricao ?? item.produto_id}</h2>
          <span className="rounded-lg bg-teal-50 px-2 py-1 text-xs font-bold">{rotulosEstado[item.estado]}</span></div>
        <p className="text-sm">{localPorId.get(item.endereco_id)?.codigo ?? 'Endereço'} · {rotulosResultado[item.tipo]} · {instante(item.deteccao_em)}</p>
        <p className="text-sm">{item.responsavel ?? 'Sem responsável'} · Prioridade {item.prioridade}
          {item.prazo && ` · Prazo ${instante(item.prazo)}`}{vencida && ' · Vencida'}</p>
        <p className="rounded-xl bg-slate-100 p-2 text-sm">
          ERP na detecção: {item.saldo_erp === null ? 'sem saldo informado' : quantidade.format(item.saldo_erp)}
          {item.referencia_erp && ` · ${instante(item.referencia_erp)}${defasado(item.referencia_erp) ? ' · referência antiga' : ''}`}
        </p>
        {!item.encerrado_em && item.estado === 'aberta' && <p className="text-sm">
          {item.saldo_erp === null || !item.referencia_erp || defasado(item.referencia_erp)
            ? 'Próxima ação: conferir o estoque físico e validar a referência.'
            : item.saldo_erp > 0 ? 'Próxima ação: procurar a mercadoria no depósito e nos demais pontos.'
            : 'Próxima ação: se não houver produto nos pontos conferidos, acionar Abastecimento.'}
        </p>}
        <div className="flex flex-wrap gap-2">
          {!item.encerrado_em && <button type="button" className={primario} onClick={() => setEditar(item)}>Tratar</button>}
          <button type="button" className={botao} aria-expanded={historico === item.id} onClick={() => setHistorico(historico === item.id ? '' : item.id)}>Histórico</button>
        </div>
        {historico === item.id && <Historico key={`${item.id}:${item.revisao}`} id={item.id} />}
      </article>;
    })}
    {editar && <Tratar item={editar} enderecos={enderecos} onFechar={() => setEditar(undefined)} onSalvar={() => {
      setEditar(undefined); setErro(''); setVersao(v => v + 1);
    }} />}
  </section>;
}
