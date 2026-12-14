import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { FileDown, Plus, RefreshCw } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { PageHeader } from '../../components/ui/PageHeader';
import { SegmentedTabs } from '../../components/ui/SegmentedTabs';
import { useSessao } from '../../lib/sessao/useSessao';
import CartaoDoca from './components/CartaoDoca';
import ConfirmarAcaoDoca from './components/ConfirmarAcaoDoca';
import { docaService } from './services/docaService';
import type { AbaDoca, Agendamento, AgendamentoPosicionado, MovimentoDoca, StatusDoca } from './types';
import { COLUNAS_MURAL, dataDoca, filtrarDoca, hojeNaDoca, linhaMural, mensagemDoca, ordenarAgendamentos } from './utils/doca';

const abas = [
  { id: 'fila', label: 'Fila' }, { id: 'andamento', label: 'Em andamento' },
  { id: 'finalizado', label: 'Finalizados' }, { id: 'cancelado', label: 'Cancelados' },
  { id: 'relatorio', label: 'Relatório' }
] satisfies { id: AbaDoca; label: string }[];

type Situacao = Exclude<AbaDoca, 'relatorio'> | 'todas';
const statusPorAba: Record<Situacao, StatusDoca[]> = {
  fila: ['fila'], andamento: ['andamento', 'pausado'], finalizado: ['finalizado'], cancelado: ['cancelado'], todas: []
};
const campo = 'mt-1 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base focus:outline-2 focus:outline-[#09797a]';
const botao = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-all active:scale-95 disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 bg-white text-slate-800 hover:bg-teal-50`;
const rotuloSituacao = (situacao: Situacao) => abas.find(aba => aba.id === situacao)?.label ?? 'Todas as situações';

export default function ControleRecebimentos({ onVoltar }: { onVoltar: () => void }) {
  const { empresaAtiva } = useSessao();
  const localizacao = useLocation();
  const [aba, setAba] = useState<AbaDoca>('fila');
  const [situacaoRelatorio, setSituacaoRelatorio] = useState<Situacao>('fila');
  const [periodoLista, setPeriodoLista] = useState({ inicio: '', fim: '' });
  const [periodoRelatorio, setPeriodoRelatorio] = useState(() => {
    const hoje = hojeNaDoca();
    return { inicio: hoje, fim: hoje };
  });
  const [busca, setBusca] = useState('');
  const [dados, setDados] = useState<Agendamento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [operando, setOperando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState(localizacao.state?.agendado === true ? 'Agendamento criado.' : '');
  const [atualizacao, setAtualizacao] = useState(0);
  const [movimento, setMovimento] = useState<MovimentoDoca | null>(null);
  const [alvoArrasto, setAlvoArrasto] = useState<string | null>(null);
  const arrasto = useRef<AgendamentoPosicionado | null>(null);
  const relatorio = aba === 'relatorio';
  const situacao = relatorio ? situacaoRelatorio : aba;
  const { inicio, fim } = relatorio ? periodoRelatorio : periodoLista;
  const periodoValido = !inicio || !fim || inicio <= fim;
  const empresaId = empresaAtiva?.id;
  const status = statusPorAba[situacao];

  useEffect(() => {
    if (!empresaId || !periodoValido) return;
    const controle = new AbortController();
    docaService.listar(inicio, fim, status, controle.signal).then(resultados => {
      if (!controle.signal.aborted) setDados(resultados);
    }).catch(falha => {
      if (!controle.signal.aborted) setErro(mensagemDoca(falha));
    }).finally(() => {
      if (!controle.signal.aborted) setCarregando(false);
    });
    return () => controle.abort();
  }, [empresaId, periodoValido, inicio, fim, status, atualizacao]);

  const ordenados = useMemo(() => ordenarAgendamentos(dados), [dados]);
  const visiveis = filtrarDoca(ordenados, busca);

  function recarregar() {
    setCarregando(true);
    setDados([]);
    setAtualizacao(valor => valor + 1);
  }

  function mudarDados() {
    setCarregando(true);
    setDados([]);
    setErro('');
    setAviso('');
  }

  function alterarPeriodo(chave: 'inicio' | 'fim', valor: string) {
    if ((chave === 'inicio' ? inicio : fim) === valor) return;
    const alterar = relatorio ? setPeriodoRelatorio : setPeriodoLista;
    mudarDados();
    alterar(atual => ({ ...atual, [chave]: valor }));
  }

  function cancelarArrasto() {
    arrasto.current = null;
    setAlvoArrasto(null);
  }

  function iniciarArrasto(evento: PointerEvent<HTMLButtonElement>, item: AgendamentoPosicionado) {
    if (evento.button !== 0) return;
    evento.currentTarget.setPointerCapture(evento.pointerId);
    arrasto.current = item;
    setAlvoArrasto(item.id);
  }

  function obterAlvo(evento: PointerEvent<HTMLButtonElement>) {
    const origem = arrasto.current;
    const id = document.elementFromPoint(evento.clientX, evento.clientY)
      ?.closest<HTMLElement>('[data-agendamento-doca]')?.dataset.agendamentoDoca;
    return origem && visiveis.find(item => item.id === id && item.status === 'fila'
      && item.chegada_prevista.slice(0, 10) === origem.chegada_prevista.slice(0, 10));
  }

  function soltar(evento: PointerEvent<HTMLButtonElement>) {
    const item = arrasto.current;
    const destino = obterAlvo(evento);
    cancelarArrasto();
    if (item && destino && item.id !== destino.id) setMovimento({ item, destino, acao: 'mover' });
  }

  async function concluir(acao: MovimentoDoca, motivo = '', detalhe = '') {
    try {
      await docaService.operar(acao, motivo, detalhe);
    } catch (falha) {
      if (falha && typeof falha === 'object' && 'code' in falha && ['40001', 'P0002'].includes(String(falha.code))) {
        setMovimento(null);
        setErro(mensagemDoca(falha));
        recarregar();
        return;
      }
      throw falha;
    }
    const novaAba: AbaDoca = acao.acao === 'iniciar' ? 'andamento'
      : acao.acao === 'finalizar' ? 'finalizado' : acao.acao === 'cancelar' ? 'cancelado' : aba;
    setMovimento(null);
    setAba(novaAba);
    setErro('');
    setAviso('Recebimento atualizado.');
    recarregar();
  }

  async function solicitarAcao(acao: MovimentoDoca) {
    if (operando) return;
    if (acao.acao !== 'iniciar' && acao.acao !== 'retomar') {
      setMovimento(acao);
      return;
    }
    setOperando(true);
    setErro('');
    setAviso('');
    try {
      await concluir(acao);
    } catch (falha) {
      setErro(mensagemDoca(falha));
    } finally {
      setOperando(false);
    }
  }

  async function baixar() {
    if (!empresaAtiva || !visiveis.length || exportando) return;
    setExportando(true);
    setErro('');
    try {
      const { baixarPdfDoca } = await import('./utils/pdfDoca');
      const periodo = inicio && fim ? `${dataDoca(inicio)} a ${dataDoca(fim)}`
        : inicio ? `a partir de ${dataDoca(inicio)}` : fim ? `até ${dataDoca(fim)}` : 'todos os dias';
      const recorte = `${rotuloSituacao(situacao)} · ${periodo}${busca.trim() ? ' · com filtro de busca' : ''}`;
      baixarPdfDoca(empresaAtiva.nome_fantasia, recorte, visiveis);
    } catch (falha) {
      setErro(mensagemDoca(falha));
    } finally {
      setExportando(false);
    }
  }

  return (
    <main className="min-h-dvh bg-slate-100 text-slate-900">
      <PageHeader titulo="Controle de Recebimentos" subtitulo={empresaAtiva?.nome_fantasia} onVoltar={onVoltar} />
      <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-6">
        <div className="flex flex-wrap gap-2">
          <Link to="/controle-recebimentos/novo" className={primario}><Plus size={19} /> Novo agendamento</Link>
          <button type="button" className={neutro} disabled={operando || (carregando && periodoValido)} onClick={() => { setErro(''); recarregar(); }}>
            <RefreshCw size={17} /> Atualizar
          </button>
        </div>
        <SegmentedTabs<AbaDoca> opcoes={abas} valor={aba} onChange={nova => {
          if (nova !== aba && !operando) {
            mudarDados();
            setAtualizacao(valor => valor + 1);
            setAba(nova);
          }
        }} />
        <section aria-label="Filtros da doca" className="grid gap-3 rounded-2xl bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="min-w-0 text-sm font-semibold">Chegada a partir de
            <input type="date" className={campo} value={inicio} onChange={e => alterarPeriodo('inicio', e.target.value)} />
          </label>
          <label className="min-w-0 text-sm font-semibold">Chegada até
            <input type="date" className={campo} min={inicio || undefined} value={fim} onChange={e => alterarPeriodo('fim', e.target.value)} />
          </label>
          <label className="min-w-0 text-sm font-semibold">Buscar agendamento
            <input type="search" className={campo} value={busca} onChange={e => setBusca(e.target.value)}
              placeholder="Fornecedor, CNPJ, NF, placa..." />
          </label>
          {relatorio && (
            <label className="min-w-0 text-sm font-semibold">Situação
              <select className={campo} value={situacaoRelatorio} onChange={e => {
                mudarDados();
                setSituacaoRelatorio(e.target.value as Situacao);
              }}>
                <option value="todas">Todas</option>
                {abas.filter(opcao => opcao.id !== 'relatorio').map(opcao => <option key={opcao.id} value={opcao.id}>{opcao.label}</option>)}
              </select>
            </label>
          )}
        </section>
        {aviso && <p role="status" className="rounded-xl bg-teal-50 p-3 text-sm font-semibold text-teal-950">{aviso}</p>}
        {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
        {!periodoValido && <p role="alert" className="text-sm font-semibold text-red-800">A data inicial deve ser anterior ou igual à data final.</p>}
        {periodoValido && (carregando ? <p role="status" className="text-sm">Carregando recebimentos…</p> : !visiveis.length ? (
          <p className="rounded-2xl bg-white p-4 text-sm">Nenhum recebimento para estes filtros.</p>
        ) : relatorio ? (
          <section aria-label="Prévia do relatório para o mural" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black">Programação para o mural · {visiveis.length}</h2>
              <button type="button" className={primario} disabled={exportando} onClick={() => void baixar()}>
                <FileDown size={18} /> {exportando ? 'Gerando…' : 'Baixar PDF'}
              </button>
            </div>
            {visiveis.length > 50 && <p className="text-sm">Prévia dos primeiros 50 registros. O PDF inclui todos os resultados.</p>}
            <div className="overflow-x-auto whitespace-nowrap rounded-2xl bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-teal-50"><tr>{COLUNAS_MURAL.map(titulo => <th key={titulo} scope="col" className="px-3 py-2">{titulo}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {visiveis.slice(0, 50).map(item => <tr key={item.id}>{linhaMural(item).map((valor, i) => <td key={i} className="px-3 py-2">{valor}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <section aria-label="Agendamentos da doca" className={`grid gap-3 ${aba !== 'fila' ? 'lg:grid-cols-2' : ''}`}>
            {aba === 'fila' && <p className="text-sm text-slate-700">
              Inicie o primeiro caminhão de cada dia. Para mudar a ordem, {busca.trim() ? 'limpe a busca.' : 'arraste pelo ícone ou use as setas.'}
            </p>}
            {visiveis.map((item, i) => {
              const dia = item.chegada_prevista.slice(0, 10);
              const diaAnterior = visiveis[i - 1]?.chegada_prevista.slice(0, 10);
              const diaSeguinte = visiveis[i + 1]?.chegada_prevista.slice(0, 10);
              const podeMover = aba === 'fila' && !busca.trim();
              return (
                <div key={item.id} className="min-w-0">
                  {aba === 'fila' && dia !== diaAnterior && <h2 className="mb-2 font-black">{dataDoca(dia)}</h2>}
                  <CartaoDoca item={item} anterior={podeMover && dia === diaAnterior ? visiveis[i - 1] : undefined}
                    seguinte={podeMover && dia === diaSeguinte ? visiveis[i + 1] : undefined}
                    ocupado={!!movimento || operando} destacado={alvoArrasto === item.id} onAcao={acao => void solicitarAcao(acao)}
                    onArrastar={iniciarArrasto} onArrastarSobre={evento => setAlvoArrasto(obterAlvo(evento)?.id ?? null)}
                    onSoltar={soltar} onCancelarArrasto={cancelarArrasto} />
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {movimento && <ConfirmarAcaoDoca movimento={movimento} onFechar={() => setMovimento(null)} onConfirmar={(motivo, detalhe) => concluir(movimento, motivo, detalhe)} />}
    </main>
  );
}
