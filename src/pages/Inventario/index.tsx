import { useEffect, useState } from 'react';
import { ArrowLeft, ClipboardList, FileDown, Layers, MapPin, Plus, Trash2 } from 'lucide-react';
import { SegmentedTabs } from '../../components/ui/SegmentedTabs';
import { useSessao } from '../../lib/sessao/useSessao';
import CapturaItem from './components/CapturaItem';
import ItensInventariados from './components/ItensInventariados';
import OperadoresOnline from './components/OperadoresOnline';
import RelatoriosInventario from './components/RelatoriosInventario';
import SelecionarEscopo from './components/SelecionarEscopo';
import { inventarioService } from './services/inventarioService';
import { usePresencaInventario } from './services/usePresencaInventario';
import type {
  EscopoInventario, InventarioAtivo, InventarioHistorico, ItemInventariado, LocalCaptura, TipoColeta
} from './types/inventario';
import { dataBrasileira, horaLocal, mensagemErro } from './utils/contagemInventario';
import { descreverEscopo } from './utils/escopoInventario';

interface InventarioProps {
  onVoltarParaHome: () => void;
  usuarioLogado: { id: string } | null;
}

type Aba = 'historico' | 'relatorios' | 'itens';
type AbaColetas = 'andamento' | 'pausadas' | 'finalizadas';
type Etapa = Aba | 'local' | 'tipo' | 'escopo' | 'coleta';

const botao = 'min-h-12 rounded-xl px-4 text-sm font-bold active:scale-95 transition-all disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 bg-white text-slate-800 hover:bg-teal-50`;
const perigo = `${botao} inline-flex items-center gap-2 border border-red-200 bg-white text-red-700 hover:bg-red-50`;
const campo = 'mt-1 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';

function escopoDaColeta(coleta: InventarioAtivo): EscopoInventario | null {
  if (coleta.tipo_coleta === 'Geral' || !coleta.departamento || !coleta.secao) return null;
  return { departamento: coleta.departamento, secao: coleta.secao, categoria: coleta.categoria };
}

export default function Inventario({ onVoltarParaHome, usuarioLogado }: InventarioProps) {
  const { empresaAtiva } = useSessao();
  const [abaColetas, setAbaColetas] = useState<AbaColetas>('andamento');
  const [etapa, setEtapa] = useState<Etapa>('historico');
  const [historico, setHistorico] = useState<InventarioHistorico[]>([]);
  const [locais, setLocais] = useState<LocalCaptura[]>([]);
  const [coleta, setColeta] = useState<InventarioAtivo>();
  const [itens, setItens] = useState<ItemInventariado[]>([]);
  const [localId, setLocalId] = useState('');
  const [somenteConsulta, setSomenteConsulta] = useState(false);
  const [filtroOperador, setFiltroOperador] = useState('');
  const [filtroLocal, setFiltroLocal] = useState('');
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [revisaoHistorico, setRevisaoHistorico] = useState(0);
  const [exportando, setExportando] = useState(false);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  function carregarHistorico() {
    setCarregando(true);
    setErro('');
    setRevisaoHistorico(revisao => revisao + 1);
  }

  const usuarioId = usuarioLogado?.id;
  useEffect(() => {
    if (!usuarioId) return;
    let ativo = true;
    void Promise.all([inventarioService.listarInventarios(), inventarioService.listarLocaisCaptura()])
      .then(([coletas, locaisDisponiveis]) => {
        if (!ativo) return;
        setHistorico(coletas);
        setLocais(locaisDisponiveis);
        setSelecionados(ids => ids.filter(id => coletas.some(inv => inv.id === id && inv.status === 'Finalizado')));
      }).catch(falha => {
        if (ativo) setErro(mensagemErro(falha));
      }).finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => { ativo = false; };
  }, [usuarioId, revisaoHistorico]);

  const editandoColeta = etapa === 'coleta' && !somenteConsulta && coleta?.status !== 'Finalizado' ? coleta?.id ?? null : null;
  const { sessao, online } = usePresencaInventario(empresaAtiva?.id, editandoColeta);

  useEffect(() => {
    if (!usuarioId || (etapa !== 'historico' && etapa !== 'relatorios')) return;
    let ativo = true;
    let consultando = false;
    const timer = window.setInterval(async () => {
      if (consultando) return;
      consultando = true;
      try {
        const coletas = await inventarioService.listarInventarios();
        if (ativo) setHistorico(coletas);
      } catch {
        // Preserva os cards da última consulta até a próxima atualização.
      } finally {
        consultando = false;
      }
    }, 30000);
    return () => {
      ativo = false;
      window.clearInterval(timer);
    };
  }, [usuarioId, etapa]);

  function iniciarColeta() {
    setErro('');
    setAviso('');
    setColeta(undefined);
    setItens([]);
    setLocalId('');
    setEtapa('local');
  }

  async function configurarColeta(tipo: TipoColeta, escopo: EscopoInventario | null) {
    if (!usuarioId || !localId) return;
    setErro('');
    setCarregando(true);
    try {
      const nova = await inventarioService.prepararColeta(usuarioId, localId, tipo, escopo, coleta);
      setColeta(nova);
      setSomenteConsulta(false);
      setEtapa('coleta');
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  }

  async function abrirColeta(inv: InventarioHistorico, editar: boolean) {
    setErro('');
    setAviso('');
    setCarregando(true);
    try {
      const atual = await inventarioService.obterColeta(inv.id);
      const linhas = await inventarioService.listarItensDoInventario(atual.id);
      const padrao = atual.local_padrao_id ?? linhas[0]?.local_captura_id ?? '';
      setColeta(atual);
      setLocalId(padrao);
      setItens(linhas);
      const editarFinalizada = editar && inv.status === 'Finalizado';
      setSomenteConsulta(atual.status === 'Finalizado' && !editarFinalizada);
      if (atual.status !== 'Finalizado' && !atual.tipo_coleta && !escopoDaColeta(atual)) {
        setEtapa(padrao ? 'tipo' : 'local');
      } else if ((editarFinalizada || atual.status !== 'Finalizado') && !padrao) {
        setEtapa('local');
      } else {
        setEtapa('coleta');
      }
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  }

  function fecharColeta(destino?: AbaColetas) {
    if (destino) setAbaColetas(destino);
    setColeta(undefined);
    setItens([]);
    setEtapa('historico');
    carregarHistorico();
  }

  function voltar() {
    setErro('');
    if (etapa === 'escopo') setEtapa('tipo');
    else if (etapa === 'tipo') setEtapa('local');
    else if (etapa === 'local' || etapa === 'relatorios' || etapa === 'itens') setEtapa('historico');
    else onVoltarParaHome();
  }

  async function exportar(coletas: InventarioHistorico[]) {
    if (!empresaAtiva || !coletas.length) return;
    setExportando(true);
    setErro('');
    try {
      const { gerarPdfInventario } = await import('./utils/pdfInventario');
      const dados = [];
      for (const inv of coletas) {
        dados.push({ coleta: inv, itens: await inventarioService.listarItensDoInventario(inv.id) });
      }
      gerarPdfInventario(empresaAtiva.nome_fantasia, dados);
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setExportando(false);
    }
  }

  async function excluirColeta(inv: InventarioHistorico) {
    if (excluindo || exportando) return;
    if (!window.confirm(`Excluir definitivamente a coleta ${inv.codigo_customizado} e todos os itens contabilizados nela?`)) return;

    setExcluindo(inv.id);
    setErro('');
    setAviso('');
    try {
      await inventarioService.excluirColeta(inv);
      setHistorico(atual => atual.filter(item => item.id !== inv.id));
      setSelecionados(atual => atual.filter(id => id !== inv.id));
      setAviso(`Coleta ${inv.codigo_customizado} excluída.`);
    } catch (falha) {
      if (falha && typeof falha === 'object' && 'code' in falha) {
        if (falha.code === '40001' || falha.code === 'P0002') carregarHistorico();
      }
      setErro(mensagemErro(falha));
    } finally {
      setExcluindo(null);
    }
  }

  if (etapa === 'coleta' && coleta && empresaAtiva) {
    return (
      <CapturaItem key={`${coleta.id}:${somenteConsulta ? 'consulta' : 'contagem'}`} coleta={coleta} itensIniciais={itens} locais={locais}
        localPadrao={localId} escopo={escopoDaColeta(coleta)} empresa={empresaAtiva.nome_fantasia}
        sessao={sessao} online={online} usuarioId={usuarioId ?? ''} somenteConsulta={somenteConsulta} onEditar={() => setSomenteConsulta(false)} onFechar={fecharColeta} />
    );
  }

  const abaAtiva = etapa === 'historico' || etapa === 'relatorios' || etapa === 'itens' ? etapa : null;
  const coletasOnline = new Set(online?.map(p => p.inventario_id));
  const abaDaColeta = (inv: InventarioHistorico): AbaColetas => inv.status === 'Finalizado' ? 'finalizadas'
    : online === null || coletasOnline.has(inv.id) ? 'andamento' : 'pausadas';
  const emAndamento = historico.filter(inv => abaDaColeta(inv) === 'andamento').length;
  const pausadas = historico.filter(inv => abaDaColeta(inv) === 'pausadas').length;
  const finalizadas = historico.filter(inv => inv.status === 'Finalizado').length;
  const visiveis = historico.filter(inv => abaDaColeta(inv) === abaColetas &&
    (inv.usuarios?.nome ?? '').toLocaleLowerCase('pt-BR').includes(filtroOperador.trim().toLocaleLowerCase('pt-BR'))
    && (!filtroLocal || inv.local_padrao_id === filtroLocal || inv.inventario_itens.some(item => item.local_captura_id === filtroLocal))
  );
  const relatorioSelecionado = historico.filter(inv => selecionados.includes(inv.id) && inv.status === 'Finalizado');

  return (
    <div className="min-h-dvh bg-slate-100 px-3 py-4 text-slate-900 sm:px-6 sm:py-6">
      <div className={`mx-auto ${abaAtiva ? 'max-w-6xl' : 'max-w-xl'} space-y-4 rounded-3xl bg-white p-4 shadow-sm sm:p-6`}>
        <header className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <button type="button" aria-label="Voltar" onClick={voltar} disabled={carregando || !!excluindo} className={neutro}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-lg font-black text-[#09797a] sm:text-2xl">Inventário</h1>
            {!abaAtiva && <p className="text-sm text-slate-700">Configurar coleta</p>}
          </div>
        </header>
        {abaAtiva && (
          <SegmentedTabs<Aba>
            opcoes={[
              { id: 'historico', label: 'Coletas' }, { id: 'relatorios', label: 'Relatórios' },
              { id: 'itens', label: 'Itens Inventariados' }
            ]}
            valor={abaAtiva}
            onChange={aba => { if (!excluindo && !exportando) setEtapa(aba); }}
          />
        )}
        {abaAtiva && <OperadoresOnline online={online} />}
        {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
        {aviso && <p role="status" className="rounded-xl bg-teal-50 p-3 text-sm font-semibold text-teal-900">{aviso}</p>}
        {etapa === 'itens' && empresaAtiva ? (
          <ItensInventariados key={empresaAtiva.id} />
        ) : carregando ? (
          <p role="status" className="p-4 text-sm font-semibold">Carregando inventário…</p>
        ) : etapa === 'relatorios' && empresaAtiva ? (
          <RelatoriosInventario key={empresaAtiva.id} empresa={empresaAtiva.nome_fantasia} locais={locais} historico={historico} />
        ) : etapa === 'historico' ? (
          <>
            <button type="button" onClick={iniciarColeta} disabled={!!excluindo} className={`${primario} flex w-full items-center justify-center gap-2 sm:w-auto`}>
              <Plus size={20} /> Iniciar uma Nova Coleta
            </button>
            <SegmentedTabs<AbaColetas>
              opcoes={[
                { id: 'andamento', label: 'Em andamento', contador: emAndamento },
                { id: 'pausadas', label: 'Pausadas', contador: pausadas },
                { id: 'finalizadas', label: 'Finalizadas', contador: finalizadas },
              ]}
              valor={abaColetas}
              onChange={setAbaColetas}
            />
            <div className="grid gap-3 rounded-2xl bg-slate-100 p-3 sm:grid-cols-2">
              <label className="text-sm font-semibold">Operador
                <input type="search" value={filtroOperador} onChange={evento => setFiltroOperador(evento.target.value)}
                  className={campo} placeholder="Filtrar por nome" />
              </label>
              <label className="text-sm font-semibold">Local de coleta
                <select value={filtroLocal} onChange={evento => setFiltroLocal(evento.target.value)} className={campo}>
                  <option value="">Todos os locais</option>
                  {locais.map(local => <option key={local.id} value={local.id}>{local.nome}</option>)}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-black">Histórico de coletas</h2>
              {selecionados.length > 0 && <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setSelecionados([])} className={neutro}>Limpar seleção</button>
                <button type="button" disabled={exportando || !!excluindo || !relatorioSelecionado.length} onClick={() => void exportar(relatorioSelecionado)}
                  className={`${primario} flex items-center gap-2`}>
                  <FileDown size={18} /> PDF de {relatorioSelecionado.length} coleta(s)
                </button>
              </div>}
            </div>
            {exportando && <p role="status" className="text-sm font-semibold text-teal-800">Gerando relatório…</p>}
            {erro && !historico.length && <button type="button" onClick={() => carregarHistorico()} className={neutro}>Tentar novamente</button>}
            {visiveis.length === 0 && <p className="py-4 text-sm text-slate-600">Nenhuma coleta encontrada.</p>}
            <div className="grid gap-3 xl:grid-cols-2">
              {visiveis.map(inv => {
                const finalizada = inv.status === 'Finalizado';
                const andamento = abaDaColeta(inv) === 'andamento';
                const semPresenca = !finalizada && online === null;
                const status = finalizada ? 'Finalizada' : semPresenca ? 'Presença indisponível' : andamento ? 'Online' : 'Pausada';
                const cor = finalizada ? 'bg-blue-600' : semPresenca ? 'bg-slate-400' : andamento ? 'bg-emerald-600' : 'bg-amber-500';
                const idsLocais = new Set(inv.inventario_itens.map(item => item.local_captura_id));
                if (idsLocais.size === 0 && inv.local_padrao_id) idsLocais.add(inv.local_padrao_id);
                const nomes = locais.filter(local => idsLocais.has(local.id)).map(local => local.nome);
                const escopo = escopoDaColeta(inv);
                return (
                  <article key={inv.id} className="min-w-0 space-y-2.5 rounded-2xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-black">{inv.codigo_customizado}</h3>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-800">
                        <span aria-hidden="true" className={`size-2 rounded-full ${cor}`} />{status}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">{dataBrasileira(inv.data_registro)} às {horaLocal(inv.data_registro, inv.hora_registro)} · {inv.usuarios?.nome ?? 'Operador não informado'}</p>
                    <p className="break-words text-sm font-semibold">{escopo ? descreverEscopo(escopo) : inv.tipo_coleta ?? (finalizada ? 'Geral' : 'Escopo pendente')}</p>
                    <p className="flex items-start gap-1.5 break-words text-sm text-slate-700">
                      <MapPin size={17} className="mt-0.5 shrink-0" />
                      <span>{nomes.join(', ') || 'Local não informado'}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {finalizada ? (
                        <>
                          <button type="button" className={neutro} disabled={!!excluindo} onClick={() => void abrirColeta(inv, false)}>Ver itens</button>
                          <button type="button" className={neutro} disabled={!!excluindo} onClick={() => void abrirColeta(inv, true)}>Editar</button>
                          <button type="button" className={neutro} disabled={exportando || !!excluindo} onClick={() => void exportar([inv])}>PDF</button>
                          <label className="flex min-h-12 items-center gap-2 px-2 text-sm font-semibold">
                            <input type="checkbox" checked={selecionados.includes(inv.id)} className="h-5 w-5 accent-[#09797a]"
                              onChange={evento => {
                                const marcar = evento.target.checked;
                                setSelecionados(ids => marcar ? [...ids, inv.id] : ids.filter(id => id !== inv.id));
                              }} />
                            Consolidar
                          </label>
                        </>
                      ) : <button type="button" className={primario} disabled={!!excluindo} onClick={() => void abrirColeta(inv, true)}>{andamento ? 'Entrar na contagem' : 'Retomar contagem'}</button>}
                      <button type="button" className={perigo} disabled={!!excluindo || exportando || coletasOnline.has(inv.id)}
                        aria-label={`Excluir coleta ${inv.codigo_customizado}`} onClick={() => void excluirColeta(inv)}>
                        <Trash2 size={16} aria-hidden="true" /> {excluindo === inv.id ? 'Excluindo…' : 'Excluir coleta'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : etapa === 'local' ? (
          <section className="space-y-4">
            <h2 className="text-lg font-black">Onde será feita a coleta?</h2>
            {locais.length === 0 && <p className="text-sm text-slate-700">Nenhum local de coleta está cadastrado para esta empresa.</p>}
            <label className="block text-sm font-bold">Local padrão
              <select value={localId} onChange={evento => setLocalId(evento.target.value)} className={campo}>
                <option value="">Selecione um local</option>
                {locais.map(local => <option key={local.id} value={local.id}>{local.nome}</option>)}
              </select>
            </label>
            <button type="button" disabled={!localId} onClick={() => {
              const escopo = coleta && escopoDaColeta(coleta);
              if (escopo) void configurarColeta('Departamentalizada', escopo);
              else if (coleta?.status === 'Finalizado') void configurarColeta('Geral', null);
              else setEtapa('tipo');
            }} className={`${primario} w-full`}>Continuar</button>
          </section>
        ) : etapa === 'tipo' ? (
          <section className="space-y-3">
            <h2 className="text-lg font-black">Qual é o tipo de coleta?</h2>
            <button type="button" className={`${neutro} flex w-full items-center gap-3 py-3 text-left`} onClick={() => void configurarColeta('Geral', null)}>
              <ClipboardList size={24} className="shrink-0 text-[#09797a]" />
              <span><strong className="block">Geral</strong><span className="font-normal">Conte produtos de qualquer departamento.</span></span>
            </button>
            <button type="button" className={`${neutro} flex w-full items-center gap-3 py-3 text-left`} onClick={() => setEtapa('escopo')}>
              <Layers size={24} className="shrink-0 text-[#09797a]" />
              <span><strong className="block">Departamentalizada</strong><span className="font-normal">Limite a contagem ao departamento, à seção e, se quiser, à categoria.</span></span>
            </button>
          </section>
        ) : etapa === 'escopo' && <SelecionarEscopo onConfirmar={escopo => void configurarColeta('Departamentalizada', escopo)} />}
      </div>
    </div>
  );
}
