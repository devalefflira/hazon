import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calculator, MapPin, Pause, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { PageHeader } from '../../../components/ui/PageHeader';
import { BarcodeScannerModal } from '../../RupturaGondola/components/BarcodeScannerModal';
import { inventarioService } from '../services/inventarioService';
import { FORMAS_CONTAGEM } from '../types/inventario';
import type { EscopoInventario, FormaContagem, InventarioAtivo, ItemInventariado, LocalCaptura } from '../types/inventario';
import {
  converterQuantidade, custoDoItem, custoUnitario, dataBrasileira, descreverQuantidades,
  lerQuantidade, mensagemErro, mesmoRegistro, numeroColeta, resumirItens, valorEstoque
} from '../utils/contagemInventario';
import { descreverEscopo, validarProdutoNoEscopo } from '../utils/escopoInventario';
import CadastroRapidoProduto from './CadastroRapidoProduto';
import CalculadoraContagem from './CalculadoraContagem';

interface Props {
  coleta: InventarioAtivo;
  itensIniciais: ItemInventariado[];
  locais: LocalCaptura[];
  localPadrao: string;
  escopo: EscopoInventario | null;
  empresa: string;
  somenteConsulta: boolean;
  onEditar: () => void;
  onFechar: () => void;
}

const botao = 'min-h-12 rounded-xl px-3 py-2 text-sm font-bold active:scale-95 transition-all disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 bg-white text-slate-800 hover:bg-teal-50`;
const perigo = `${botao} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
const campo = 'block w-full min-h-12 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
const painel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4';
const quantidadeSemAgrupamento = new Intl.NumberFormat('pt-BR', { useGrouping: false, maximumSignificantDigits: 15 });

type Leitura = { codigo: string } & (
  { estado: 'consultando' | 'erro' } | { estado: 'resultado'; produtos: ProdutoBusca[] }
);

const textoBusca = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function DadosProduto({ produto }: { produto: ProdutoBusca }) {
  return (
    <span className="block min-w-0 space-y-1 break-words">
      <span className="block text-base font-extrabold">{produto.descricao}</span>
      <span className="block text-sm text-slate-700">Cód. {produto.codprod} {produto.codbarra && `· EAN ${produto.codbarra}`} · {produto.unidade || 'UN'}</span>
    </span>
  );
}

export default function CapturaItem({
  coleta, itensIniciais, locais, localPadrao, escopo, empresa, somenteConsulta, onEditar, onFechar
}: Props) {
  const chaveRascunho = `hazon:inventario:${coleta.id}`;
  const [itens, setItens] = useState(() => {
    if (somenteConsulta) return itensIniciais;
    try {
      const rascunho = sessionStorage.getItem(chaveRascunho);
      if (!rascunho) return itensIniciais;
      const pendente = JSON.parse(rascunho) as { versao: number; alterados: ItemInventariado[]; removidos: string[] };
      if (pendente.versao !== coleta.versao_contagem) return itensIniciais;
      const alterados = new Map(pendente.alterados.map(item => [item.id, item]));
      const originais = new Set(itensIniciais.map(item => item.id));
      const removidos = new Set(pendente.removidos);
      return [
        ...itensIniciais.filter(item => !removidos.has(item.id)).map(item => alterados.get(item.id) ?? item),
        ...pendente.alterados.filter(item => !originais.has(item.id))
      ];
    } catch {
      return itensIniciais;
    }
  });
  const [produto, setProduto] = useState<ProdutoBusca | null>(null);
  const [camera, setCamera] = useState(false);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [codigoCadastro, setCodigoCadastro] = useState<string | null>(null);
  const [editando, setEditando] = useState<ItemInventariado | null>(null);
  const [localFixo, setLocalFixo] = useState(true);
  const [localId, setLocalId] = useState(localPadrao);
  const [forma, setForma] = useState<FormaContagem>('Unidade');
  const [quantidade, setQuantidade] = useState('1');
  const [calculadoraAberta, setCalculadoraAberta] = useState(false);
  const [fator, setFator] = useState('');
  const [lote, setLote] = useState('');
  const [validade, setValidade] = useState('');
  const [duplicado, setDuplicado] = useState<{ novo: ItemInventariado; anteriores: ItemInventariado[] } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [buscaItens, setBuscaItens] = useState('');
  const [filtroLocal, setFiltroLocal] = useState('');
  const topo = useRef<HTMLElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const consultaCamera = useRef<AbortController | null>(null);
  const campoQuantidade = useRef<HTMLInputElement>(null);
  const quantidadeId = useId();
  const alterados = useMemo(() => {
    const originais = new Map(itensIniciais.map(item => [item.id, item]));
    return itens.filter(item => originais.get(item.id) !== item);
  }, [itens, itensIniciais]);
  const removidos = useMemo(() => {
    const atuais = new Set(itens.map(item => item.id));
    return itensIniciais.filter(item => !atuais.has(item.id)).map(item => item.id);
  }, [itens, itensIniciais]);
  const haAlteracoes = Boolean(alterados.length || removidos.length || produto);
  const finalizada = coleta.status === 'Finalizado';
  const resumo = useMemo(() => resumirItens(itens), [itens]);
  const lista = useMemo(() => {
    const termos = textoBusca(buscaItens).split(/\s+/).filter(Boolean);
    return [...itens].reverse().filter(item => {
      if (filtroLocal && filtroLocal !== item.local_captura_id) return false;
      const dados = textoBusca([item.produtos?.descricao, item.produtos?.codprod, item.produtos?.codbarra, item.lote].join(' '));
      return termos.every(termo => dados.includes(termo));
    });
  }, [buscaItens, filtroLocal, itens]);
  const modalAberto = !somenteConsulta && codigoCadastro === null && Boolean(produto || leitura);
  const base = converterQuantidade(forma, quantidade, fator);
  const custoSelecionado = produto?.id === editando?.produto_id
    ? editando?.custo_unitario_contagem ?? produto?.custoreal
    : produto?.custoreal;

  useEffect(() => {
    window.scrollTo(0, 0);
    return () => consultaCamera.current?.abort();
  }, []);

  useLayoutEffect(() => {
    const modal = dialogo.current;
    if (!modalAberto || !modal) return;
    modal.showModal();
    return () => modal.close();
  }, [modalAberto]);

  useLayoutEffect(() => {
    if (!produto) return;
    campoQuantidade.current?.focus({ preventScroll: true });
    campoQuantidade.current?.select();
  }, [produto, editando]);

  useEffect(() => {
    if (somenteConsulta) return;
    try {
      if (alterados.length || removidos.length) {
        sessionStorage.setItem(chaveRascunho, JSON.stringify({ versao: coleta.versao_contagem, alterados, removidos }));
      } else sessionStorage.removeItem(chaveRascunho);
    } catch {
      // A coleta continua disponível em memória quando o navegador bloqueia o armazenamento.
    }
  }, [alterados, chaveRascunho, coleta.versao_contagem, removidos, somenteConsulta]);

  useEffect(() => {
    if (!haAlteracoes) return;
    const avisarSaida = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', avisarSaida);
    return () => window.removeEventListener('beforeunload', avisarSaida);
  }, [haAlteracoes]);

  function limparFormulario() {
    setProduto(null);
    setEditando(null);
    setCalculadoraAberta(false);
    setLocalId(localPadrao);
    setForma('Unidade');
    setQuantidade('1');
    setFator('');
    setLote('');
    setValidade('');
    setDuplicado(null);
    setErro('');
  }

  function selecionarProduto(selecionado: ProdutoBusca) {
    if (escopo) {
      const validacao = validarProdutoNoEscopo(selecionado, escopo);
      if (!validacao.valido) {
        setErro(validacao.motivo);
        return;
      }
    }
    setErro('');
    setAviso('');
    setLeitura(null);
    setProduto(selecionado);
  }

  async function consultarCodigo(codigo: string) {
    consultaCamera.current?.abort();
    const consulta = new AbortController();
    consultaCamera.current = consulta;
    setErro('');
    setLeitura({ codigo, estado: 'consultando' });
    try {
      const produtos = await inventarioService.buscarProdutoBipado(codigo, consulta.signal);
      if (!consulta.signal.aborted) setLeitura({ codigo, estado: 'resultado', produtos });
    } catch (falha) {
      if (consulta.signal.aborted) return;
      setLeitura({ codigo, estado: 'erro' });
      setErro(mensagemErro(falha));
    }
  }

  function fecharModal() {
    consultaCamera.current?.abort();
    setLeitura(null);
    limparFormulario();
  }

  function tentarOutraLeitura() {
    fecharModal();
    setCamera(true);
  }

  function editarItem(item: ItemInventariado) {
    if (!item.produtos) return;
    if (produto && !window.confirm('Descartar o preenchimento atual deste item?')) return;
    setProduto(item.produtos);
    setEditando(item);
    setLocalId(item.local_captura_id);
    if (item.local_captura_id !== localPadrao) setLocalFixo(false);
    setForma(item.forma_contagem);
    setQuantidade(String(item.quantidade_informada ?? item.quantidade_contabilizada).replace('.', ','));
    setFator(item.fator_conversao === null ? '' : String(item.fator_conversao).replace('.', ','));
    setLote(item.lote ?? '');
    setValidade(item.data_validade ?? '');
    setDuplicado(null);
    setErro('');
    setAviso('');
  }

  function confirmarItem(novo: ItemInventariado, remover: string[] = []) {
    const descartados = new Set(remover);
    setItens(atuais => {
      const mantidos = atuais.filter(item => !descartados.has(item.id));
      return mantidos.some(item => item.id === novo.id)
        ? mantidos.map(item => item.id === novo.id ? novo : item)
        : [...mantidos, novo];
    });
    limparFormulario();
    setAviso(`${novo.produtos?.descricao ?? 'Item'} registrado com ${numeroColeta.format(novo.quantidade_contabilizada)} ${novo.produtos?.unidade || 'UN'}.`);
  }

  function prepararItem() {
    if (!produto || base === null || !localId) {
      setErro('Confira o produto, o local, a quantidade e o fator de conversão.');
      return;
    }

    const novo: ItemInventariado = {
      id: editando?.id ?? crypto.randomUUID(),
      produto_id: produto.id, produtos: produto,
      local_captura_id: localId, locais_captura: locais.find(local => local.id === localId) ?? null,
      quantidade_contabilizada: base, quantidade_informada: lerQuantidade(quantidade),
      forma_contagem: forma, fator_conversao: forma === 'Unidade' ? null : lerQuantidade(fator),
      lote: lote.trim() || null, data_validade: validade || null,
      custo_unitario_contagem: custoSelecionado ?? null
    };
    const anteriores = itens.filter(item => item.id !== novo.id && mesmoRegistro(item, novo));
    if (anteriores.length) setDuplicado({ novo, anteriores });
    else confirmarItem(novo);
  }

  function resolverDuplicidade(acao: 'somar' | 'substituir') {
    if (!duplicado) return;
    const { novo, anteriores } = duplicado;
    const [principal] = anteriores;
    const manterEditado = editando?.id === novo.id;
    const manter = manterEditado ? novo : principal;
    const removidosDaLinha = manterEditado ? anteriores.map(item => item.id) : anteriores.slice(1).map(item => item.id);
    const total = acao === 'somar'
      ? Number((novo.quantidade_contabilizada + anteriores.reduce((soma, item) => soma + item.quantidade_contabilizada, 0)).toPrecision(15))
      : novo.quantidade_contabilizada;
    if (acao === 'somar' && total >= 1e15) {
      setErro('A quantidade somada excede o limite da contagem. Revise as quantidades.');
      setDuplicado(null);
      return;
    }
    const mesmoVolume = novo.forma_contagem !== 'Unidade' && anteriores.every(item =>
      item.forma_contagem === novo.forma_contagem && item.fator_conversao === novo.fator_conversao
    );
    const formaSomada = mesmoVolume ? novo.forma_contagem : 'Unidade';
    const fatorSomado = mesmoVolume ? novo.fator_conversao : null;
    const qtdSomada = Number((total / (fatorSomado ?? 1)).toPrecision(15));
    confirmarItem({
      ...novo, id: manter.id, custo_unitario_contagem: manter.custo_unitario_contagem ?? custoDoItem(manter),
      quantidade_contabilizada: total,
      ...(acao === 'somar' && { forma_contagem: formaSomada, fator_conversao: fatorSomado, quantidade_informada: qtdSomada })
    }, removidosDaLinha);
  }

  function removerItem(item: ItemInventariado) {
    if (!window.confirm(`Remover a contagem de ${item.produtos?.descricao ?? 'este item'}?`)) return;
    if (editando?.id === item.id) limparFormulario();
    setDuplicado(null);
    setItens(atuais => atuais.filter(linha => linha.id !== item.id));
    setAviso('Item removido da coleta.');
  }

  function fechar() {
    try {
      sessionStorage.removeItem(chaveRascunho);
    } catch {
      // O fechamento também funciona sem armazenamento na sessão.
    }
    onFechar();
  }

  async function concluir(acao: 'pausar' | 'salvar' | 'cancelar') {
    setErro('');
    if (acao === 'cancelar') {
      const mensagem = finalizada
        ? 'Descartar as alterações e voltar ao histórico?'
        : 'Cancelar a coleta? Os itens desta coleta também serão removidos.';
      if (!window.confirm(mensagem)) return;
      if (finalizada) {
        fechar();
        return;
      }
    } else if (produto || duplicado) {
      setErro('Adicione o item em preenchimento ou limpe o formulário antes de continuar.');
      return;
    }

    setSalvando(true);
    try {
      await inventarioService.gravarContagem(coleta, acao, alterados.map(item => ({
        id: item.id, produto_id: item.produto_id, local_captura_id: item.local_captura_id,
        forma_contagem: item.forma_contagem, quantidade_informada: item.quantidade_informada,
        fator_conversao: item.fator_conversao, lote: item.lote, data_validade: item.data_validade
      })), removidos);
      fechar();
    } catch (falha) {
      setErro(mensagemErro(falha));
      topo.current?.scrollIntoView({ block: 'start' });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main data-inventario-contagem="" className="min-h-dvh bg-slate-100 text-slate-900">
      <header ref={topo} className="sticky top-0 z-30 border-b border-slate-200 bg-white shadow-sm pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-7xl px-3 py-2 sm:px-6 sm:py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" aria-label="Voltar ao histórico" disabled={salvando}
              onClick={() => somenteConsulta ? onFechar() : void concluir('pausar')} className={neutro}>
              <ArrowLeft size={20} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="font-black text-[#09797a] sm:text-xl">{coleta.codigo_customizado}</h1>
              <p className="break-words text-xs font-semibold text-slate-700">
                {empresa} · {somenteConsulta ? 'Coleta finalizada' : finalizada ? 'Editando coleta finalizada' : 'Coleta em andamento'}
              </p>
            </div>
            {somenteConsulta ? (
              <button type="button" onClick={onEditar} className={primario}>Editar coleta</button>
            ) : (
              <div className="grid w-full grid-cols-3 gap-2 sm:w-auto">
                <button type="button" className={perigo} disabled={salvando} onClick={() => void concluir('cancelar')}>
                  <span className="flex items-center justify-center gap-1.5"><X size={16} /> Cancelar</span>
                </button>
                <button type="button" className={neutro} disabled={salvando} onClick={() => void concluir('pausar')}>
                  <span className="flex items-center justify-center gap-1.5"><Pause size={16} /> Pausar</span>
                </button>
                <button type="button" className={primario} disabled={salvando || !itens.length} onClick={() => void concluir('salvar')}>
                  <span className="flex items-center justify-center gap-1.5"><Save size={16} /> {salvando ? 'Gravando' : 'Salvar'}</span>
                </button>
              </div>
            )}
          </div>
          <div aria-live="polite" className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 rounded-xl bg-teal-50 px-3 py-2 text-sm">
            <div className="min-w-0">
              <strong>{itens.length} {itens.length === 1 ? 'linha' : 'linhas'}</strong>
              <p className="break-words text-xs text-slate-700">{descreverQuantidades(resumo.quantidades)}</p>
            </div>
            <div className="text-right">
              <span className="block text-xs text-slate-700">{resumo.semCusto ? 'Valor parcial a custo' : 'Valor a custo'}</span>
              <strong className="text-[#09797a]">{valorEstoque.format(resumo.total)}</strong>
            </div>
            {resumo.semCusto > 0 && <p className="col-span-2 text-xs font-semibold text-amber-900">{resumo.semCusto} linha(s) sem custo cadastrado.</p>}
          </div>
          {erro && !modalAberto && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2 text-sm font-semibold text-red-800">{erro}</p>}
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 px-3 py-4 pb-10 sm:px-6 lg:grid-cols-[minmax(20rem,25rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className={painel}>
            <p className="text-sm font-bold">{escopo ? 'Departamentalizada' : 'Geral'}</p>
            <p className="break-words text-sm text-slate-700">{escopo ? descreverEscopo(escopo) : 'Todos os departamentos'}</p>
            <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-700">
              <MapPin size={17} className="mt-0.5 shrink-0" />
              <span>Local padrão <strong>{locais.find(local => local.id === localPadrao)?.nome ?? 'Não informado'}</strong></span>
            </p>
            {resumo.comCustoAtual > 0 && (
              <p className="mt-2 text-xs text-slate-700">{resumo.comCustoAtual} linha(s) com custo atual do catálogo.</p>
            )}
          </section>

          {!somenteConsulta && (
            <section className={painel} aria-label="Contar produto">
              <SeletorProdutoScanner
                onSelecionarProduto={selecionarProduto}
                onCadastroRapido={setCodigoCadastro}
                onAbrirCamera={() => setCamera(true)}
                tituloCard="Buscar ou bipar produto"
                placeholder="Descrição, código ou EAN"
                exibirDescricaoCompleta
                selecionarAoEnter
              />
              {aviso && <p role="status" className="mt-3 break-words text-sm font-semibold text-teal-800">{aviso}</p>}
            </section>
          )}
        </div>

        <section className={painel} aria-label="Itens contabilizados">
          <h2 className="mb-3 text-lg font-black">Itens contabilizados</h2>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <label className="block min-w-0 text-sm font-semibold">Buscar itens da coleta
              <input type="search" value={buscaItens} onChange={evento => setBuscaItens(evento.target.value)}
                placeholder="Descrição, código, EAN ou lote" className={campo} />
            </label>
            <label className="block min-w-0 text-sm font-semibold">Local
              <select value={filtroLocal} onChange={evento => setFiltroLocal(evento.target.value)} className={campo}>
                <option value="">Todos os locais</option>
                {locais.map(local => <option key={local.id} value={local.id}>{local.nome}</option>)}
              </select>
            </label>
          </div>
          <p aria-live="polite" className="mt-3 text-sm text-slate-700">
            {itens.length ? `${lista.length} de ${itens.length} linhas · Mais recentes primeiro` : 'Nenhum item contabilizado.'}
          </p>
          {itens.length > 0 && lista.length === 0 && <p className="mt-2 text-sm text-slate-700">Nenhum item corresponde aos filtros.</p>}
          <ul className="divide-y divide-slate-200">
            {lista.map(item => {
              const custo = custoDoItem(item);
              const detalhes = (
                <>
                  {item.produtos ? <DadosProduto produto={item.produtos} /> : <span className="font-bold">Produto indisponível</span>}
                  <span className="block break-words text-sm text-slate-700">
                    {item.locais_captura?.nome ?? 'Local indisponível'}{item.lote && ` · Lote ${item.lote}`}{item.data_validade && ` · Val. ${dataBrasileira(item.data_validade)}`}
                  </span>
                  {item.forma_contagem !== 'Unidade' && (
                    <span className="block text-sm text-slate-700">{numeroColeta.format(item.quantidade_informada ?? 0)} × {item.forma_contagem} de {numeroColeta.format(item.fator_conversao ?? 0)}</span>
                  )}
                  <span className="block text-sm font-bold">{numeroColeta.format(item.quantidade_contabilizada)} {item.produtos?.unidade || 'UN'} · {custo === null ? 'Sem custo' : valorEstoque.format(item.quantidade_contabilizada * custo)}</span>
                </>
              );
              return (
                <li key={item.id} className="grid min-w-0 gap-1 py-2">
                  {!somenteConsulta && item.produtos ? (
                    <button type="button" disabled={salvando} onClick={() => editarItem(item)}
                      aria-label={`Editar ${item.produtos.descricao}`}
                      className="relative min-w-0 space-y-1 rounded-xl px-2 py-2 pr-10 text-left hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-teal-700">
                      {detalhes}
                      <Pencil size={17} aria-hidden="true" className="absolute right-3 top-3 text-[#09797a]" />
                    </button>
                  ) : <div className="min-w-0 space-y-1 px-2 py-2">{detalhes}</div>}
                  {!somenteConsulta && (
                    <button type="button" className={`${perigo} flex w-fit items-center gap-2`} disabled={salvando}
                      onClick={() => removerItem(item)}><Trash2 size={16} /> Remover</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      {modalAberto && (
        <dialog ref={dialogo} aria-label={produto ? editando ? 'Editar item' : 'Contar produto' : 'Confirmar leitura'}
          onCancel={evento => { evento.preventDefault(); fecharModal(); }}
          className="fixed inset-0 m-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto overscroll-contain bg-slate-100 text-slate-900 backdrop:bg-black/60 sm:h-fit sm:max-h-[92dvh] sm:max-w-xl sm:rounded-3xl">
          <PageHeader titulo={produto ? editando ? 'Editar item' : 'Contar produto' : 'Confirmar leitura'} onVoltar={fecharModal} />
          <div className="space-y-3 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4">
            {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
            {leitura && (
              <section className={`${painel} space-y-3`} aria-label="Resultado da leitura">
                <p className="break-all text-sm text-slate-700">Código lido <strong>{leitura.codigo}</strong></p>
                {leitura.estado === 'consultando' && <p role="status">Consultando catálogo…</p>}
                {leitura.estado === 'resultado' && (
                  leitura.produtos.length === 0 ? (
                    <p role="status" className="font-semibold">Nenhum produto encontrado para este código.</p>
                  ) : (
                    <>
                      <p className="text-sm text-slate-700">
                        {leitura.produtos.length > 1 ? 'Mais de um produto usa este código. Confira a descrição e selecione o item certo.'
                          : 'Confira se o produto abaixo corresponde à embalagem.'}
                      </p>
                      <ul className="space-y-2">
                        {leitura.produtos.map(candidato => {
                          const validacao = escopo ? validarProdutoNoEscopo(candidato, escopo) : null;
                          return (
                            <li key={candidato.id} className="space-y-2 rounded-xl border border-teal-200 bg-teal-50 p-3">
                              <DadosProduto produto={candidato} />
                              {validacao && !validacao.valido
                                ? <p className="text-sm font-semibold text-amber-900">{validacao.motivo}</p>
                                : <button type="button" className={primario} onClick={() => selecionarProduto(candidato)}>Confirmar produto</button>}
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={neutro} onClick={tentarOutraLeitura}>Ler novamente</button>
                  {leitura.estado === 'resultado' && !leitura.produtos.length && (
                    <button type="button" className={primario} onClick={() => setCodigoCadastro(leitura.codigo)}>Cadastro rápido</button>
                  )}
                  {leitura.estado === 'erro' && (
                    <button type="button" className={primario} onClick={() => void consultarCodigo(leitura.codigo)}>Consultar novamente</button>
                  )}
                </div>
              </section>
            )}
            {produto && (
              <form className={painel} onSubmit={evento => { evento.preventDefault(); prepararItem(); }}>
                <fieldset disabled={salvando} className="min-w-0 space-y-4">
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-3">
                    <DadosProduto produto={produto} />
                    <p className="text-sm text-slate-700">Custo unitário <strong>{custoSelecionado == null ? 'Sem custo' : custoUnitario.format(custoSelecionado)}</strong></p>
                  </div>
                  <label className="block text-sm font-semibold">Forma de contagem
                    <select value={forma} disabled={!!duplicado} onChange={evento => setForma(evento.target.value as FormaContagem)} className={campo}>
                      {FORMAS_CONTAGEM.map(opcao => <option key={opcao}>{opcao}</option>)}
                    </select>
                  </label>
                  <div className={`grid gap-3 ${forma === 'Unidade' ? '' : 'grid-cols-2'}`}>
                    <div className="min-w-0">
                      <label htmlFor={quantidadeId} className="block text-sm font-semibold">Quantidade</label>
                      <div className="relative">
                        <input id={quantidadeId} ref={campoQuantidade} inputMode="decimal" disabled={!!duplicado} value={quantidade} onChange={evento => setQuantidade(evento.target.value)}
                          className={`${campo} pr-14`} required />
                        <button type="button" aria-label="Abrir calculadora de contagem" title="Calculadora de contagem"
                          disabled={!!duplicado} onClick={() => setCalculadoraAberta(true)}
                          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-[#09797a] hover:bg-teal-100 active:scale-95 disabled:opacity-50">
                          <Calculator size={20} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {forma !== 'Unidade' && (
                      <label className="block text-sm font-semibold">Fator de conversão
                        <input inputMode="decimal" disabled={!!duplicado} value={fator} onChange={evento => setFator(evento.target.value)}
                          placeholder="Ex. 6" className={campo} required />
                        <span className="block text-xs font-normal text-slate-600">{produto.unidade || 'UN'} por embalagem</span>
                      </label>
                    )}
                  </div>
                  <div className="grid gap-3 min-[400px]:grid-cols-2">
                    <label className="block min-w-0 text-sm font-semibold">Lote <span className="font-normal">(opcional)</span>
                      <input disabled={!!duplicado} value={lote} onChange={evento => setLote(evento.target.value)} className={campo} />
                    </label>
                    <label className="block min-w-0 text-sm font-semibold">Validade <span className="font-normal">(opcional)</span>
                      <input type="date" disabled={!!duplicado} value={validade} onChange={evento => setValidade(evento.target.value)} className={campo} />
                    </label>
                  </div>
                  {base !== null && (
                    <p className="break-words rounded-xl bg-slate-100 p-3 text-sm font-semibold">
                      Total do item {numeroColeta.format(base)} {produto.unidade || 'UN'}{custoSelecionado != null && ` · ${valorEstoque.format(base * custoSelecionado)}`}
                    </p>
                  )}
                  <label className="flex min-h-12 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold">
                    <input type="checkbox" role="switch" checked={localFixo} disabled={!!duplicado} className="h-5 w-5 shrink-0 accent-[#09797a]"
                      onChange={evento => {
                        setLocalFixo(evento.target.checked);
                        if (evento.target.checked) setLocalId(localPadrao);
                      }} />
                    Fixar local padrão
                  </label>
                  {!localFixo && (
                    <label className="block text-sm font-semibold">Local deste item
                      <select value={localId} disabled={!!duplicado} onChange={evento => setLocalId(evento.target.value)} className={campo} required>
                        <option value="">Selecione o local</option>
                        {locais.map(local => <option key={local.id} value={local.id}>{local.nome}</option>)}
                      </select>
                    </label>
                  )}
                  {duplicado && (
                    <section role="group" aria-label="Resolver contagem repetida" className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                      <p className="text-sm font-bold">Este produto já foi contado no mesmo local, lote e validade.</p>
                      <p className="mt-1 text-sm">Contagem anterior {numeroColeta.format(duplicado.anteriores.reduce((soma, item) => soma + item.quantidade_contabilizada, 0))} · Nova {numeroColeta.format(duplicado.novo.quantidade_contabilizada)} {produto.unidade || 'UN'}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className={neutro} onClick={() => setDuplicado(null)}>Voltar</button>
                        <button type="button" className={neutro} onClick={() => resolverDuplicidade('substituir')}>Substituir</button>
                        <button type="button" className={primario} onClick={() => resolverDuplicidade('somar')}>Somar</button>
                      </div>
                    </section>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={fecharModal} className={neutro}>Cancelar</button>
                    <button disabled={base === null || !localId || !!duplicado} type="submit" className={`${primario} flex flex-1 items-center justify-center gap-2`}>
                      <Plus size={18} /> {editando ? 'Aplicar edição' : 'Adicionar item'}
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
          </div>
        </dialog>
      )}
      {modalAberto && produto && calculadoraAberta && (
        <CalculadoraContagem descricao={produto.descricao} unidade={produto.unidade || 'UN'}
          onCancelar={() => setCalculadoraAberta(false)}
          onConfirmar={total => {
            setForma('Unidade');
            setFator('');
            setQuantidade(quantidadeSemAgrupamento.format(total));
            setCalculadoraAberta(false);
          }} />
      )}
      {camera && <BarcodeScannerModal leituraRestrita onScanSuccess={codigo => void consultarCodigo(codigo)} onFechar={() => setCamera(false)} />}
      {codigoCadastro !== null && (
        <CadastroRapidoProduto
          inventarioId={coleta.id}
          codigoInicial={codigoCadastro}
          onCancelar={() => setCodigoCadastro(null)}
          onSalvar={(novoProduto) => {
            setCodigoCadastro(null);
            setLeitura(null);
            selecionarProduto(novoProduto);
          }}
        />
      )}
    </main>
  );
}
