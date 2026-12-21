import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calculator, Check, MapPin, Pause, Pencil, Plus, Trash2 } from 'lucide-react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { PageHeader } from '../../../components/ui/PageHeader';
import { BarcodeScannerModal } from '../../RupturaGondola/components/BarcodeScannerModal';
import { inventarioService } from '../services/inventarioService';
import { FORMAS_CONTAGEM } from '../types/inventario';
import type { ContagemAnterior, EscopoInventario, FormaContagem, InventarioAtivo, ItemInventariado, LocalCaptura, PresencaInventario } from '../types/inventario';
import {
  converterQuantidade, custoDoItem, custoUnitario, dataBrasileira, descreverQuantidades,
  lerQuantidade, mensagemErro, mesmoRegistro, numeroColeta, resumirItens, valorEstoque
} from '../utils/contagemInventario';
import { descreverEscopo, validarProdutoNoEscopo } from '../utils/escopoInventario';
import { aplicarMudancas, compararContagens, conciliarContagens, contagensIguais, dadosDaAlteracao } from '../utils/sincronizacaoInventario';
import type { MudancasColeta } from '../utils/sincronizacaoInventario';
import OperadoresOnline from './OperadoresOnline';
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
  sessao: string;
  usuarioId: string;
  online: PresencaInventario[] | null;
  onEditar: () => void;
  onFechar: (destino?: 'andamento' | 'pausadas' | 'finalizadas') => void;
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

function AvisoContagemAnterior({ anterior, local }: { anterior: ContagemAnterior | null; local: string }) {
  const registro = anterior?.contado_em ? new Date(anterior.contado_em) : null;
  const timeZone = 'America/Sao_Paulo';
  const dia = registro?.toLocaleDateString('pt-BR', { timeZone });
  const hora = registro?.toLocaleTimeString('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });

  return (
    <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-bold">Item já inventariado neste local</p>
      <p>{local}</p>
      {anterior ? (
        <p>
          {dia ? `Em ${dia}, às ${hora}` : anterior.dia_coleta
            ? `Coleta de ${dataBrasileira(anterior.dia_coleta)}` : 'Data da contagem indisponível'}
          {anterior.operador ? `, por ${anterior.operador}` : ' · Operador da contagem não registrado'}
          {` · Inventário ${anterior.codigo_coleta}`}
          {!anterior.operador && anterior.responsavel && ` · Responsável pela coleta ${anterior.responsavel}`}
        </p>
      ) : <p>Já há uma linha deste produto na coleta aberta.</p>}
    </div>
  );
}

function recuperarRascunho(
  chave: string, itens: ItemInventariado[], versao: number, somenteConsulta: boolean
) {
  const inicial = { itens, base: itens, versao: versao as number | null };
  if (somenteConsulta) return inicial;
  try {
    const salvo = sessionStorage.getItem(chave);
    if (!salvo) return inicial;
    const rascunho = JSON.parse(salvo) as MudancasColeta & { versao: number | null; originais?: ItemInventariado[] };
    if (!rascunho.originais && rascunho.versao !== versao) return inicial;
    const idsPendentes = new Set([...rascunho.alterados.map(item => item.id), ...rascunho.removidos]);
    const idsOriginais = new Set(rascunho.originais?.map(item => item.id));
    const base = rascunho.originais ? aplicarMudancas(itens, {
      alterados: rascunho.originais,
      removidos: itens.filter(item => idsPendentes.has(item.id) && !idsOriginais.has(item.id)).map(item => item.id)
    }) : itens;

    return { itens: aplicarMudancas(base, rascunho), base, versao: rascunho.originais ? null : versao };
  } catch {
    return inicial;
  }
}

type AcaoContagem = 'auto' | 'pausar' | 'finalizar';

export default function CapturaItem({
  coleta, itensIniciais, locais, localPadrao, escopo, empresa, somenteConsulta, sessao, usuarioId, online, onEditar, onFechar
}: Props) {
  const chaveRascunho = `hazon:inventario:${coleta.id}`;
  const [contagem, setContagem] = useState(() => recuperarRascunho(chaveRascunho, itensIniciais, coleta.versao_contagem, somenteConsulta));
  const { itens } = contagem;
  const setItens = (atualizar: (itensAtuais: ItemInventariado[]) => ItemInventariado[]) =>
    setContagem(atual => ({ ...atual, itens: atualizar(atual.itens) }));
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
  const [historicoItem, setHistoricoItem] = useState<{ chave: string; anterior: ContagemAnterior | null }>();
  const [checandoLocal, setChecandoLocal] = useState(false);
  const [recontagem, setRecontagem] = useState<{ novo: ItemInventariado; anterior: ContagemAnterior | null } | null>(null);
  const consultaAdicao = useRef<AbortController | null>(null);
  const [salvando, setSalvando] = useState<AcaoContagem | null>(null);
  const [ultimoSalvamento, setUltimoSalvamento] = useState<number>();
  const [erroSincronizacao, setErroSincronizacao] = useState('');
  const [conflitos, setConflitos] = useState<string[]>([]);
  const [encerradaRemota, setEncerradaRemota] = useState(false);
  const sincronizando = useRef(false);
  const camposBloqueados = !!duplicado || !!recontagem || checandoLocal;
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [buscaItens, setBuscaItens] = useState('');
  const [filtroLocal, setFiltroLocal] = useState('');
  const topo = useRef<HTMLElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const consultaCamera = useRef<AbortController | null>(null);
  const campoQuantidade = useRef<HTMLInputElement>(null);
  const quantidadeId = useId();
  const { alterados, removidos } = useMemo(() => compararContagens(contagem.base, itens), [contagem.base, itens]);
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
    return () => {
      consultaCamera.current?.abort();
      consultaAdicao.current?.abort();
    };
  }, []);

  const precisaChecarLocal = !editando || editando.local_captura_id !== localId;
  const produtoId = produto?.id;
  const chaveHistorico = produtoId && localId && precisaChecarLocal ? `${produtoId}:${localId}` : null;
  const anterior = chaveHistorico && historicoItem?.chave === chaveHistorico ? historicoItem.anterior : null;
  const jaTemLinha = Boolean(chaveHistorico && itens.some(item => item.produto_id === produtoId && item.local_captura_id === localId));
  const nomeLocal = locais.find(local => local.id === localId)?.nome ?? 'Local selecionado';

  useEffect(() => {
    if (!chaveHistorico || !produtoId) return;
    const consulta = new AbortController();
    void inventarioService.consultarContagemAnterior(produtoId, localId, consulta.signal)
      .then(contagem => {
        if (!consulta.signal.aborted) setHistoricoItem({ chave: chaveHistorico, anterior: contagem });
      })
      .catch(() => {
        // A consulta é refeita antes de adicionar e a falha é exibida no formulário.
      });
    return () => consulta.abort();
  }, [chaveHistorico, produtoId, localId]);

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
        const ids = new Set([...alterados.map(item => item.id), ...removidos]);
        sessionStorage.setItem(chaveRascunho, JSON.stringify({
          versao: contagem.versao, alterados, removidos, originais: contagem.base.filter(item => ids.has(item.id))
        }));
      } else sessionStorage.removeItem(chaveRascunho);
    } catch {
      // A coleta continua disponível em memória quando o navegador bloqueia o armazenamento.
    }
  }, [alterados, chaveRascunho, contagem, removidos, somenteConsulta]);

  useEffect(() => {
    if (!haAlteracoes) return;
    const avisarSaida = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', avisarSaida);
    return () => window.removeEventListener('beforeunload', avisarSaida);
  }, [haAlteracoes]);

  function limparFormulario() {
    consultaAdicao.current?.abort();
    consultaAdicao.current = null;
    setChecandoLocal(false);
    setRecontagem(null);
    setHistoricoItem(undefined);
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

  async function prepararItem() {
    if (sincronizando.current || consultaAdicao.current || recontagem || duplicado) return;
    if (editando && !contagensIguais(editando, itens.find(item => item.id === editando.id))) {
      setErro('Este item foi alterado em outra sessão. Feche o formulário e reabra o item para editar a contagem atual.');
      return;
    }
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
    if (!precisaChecarLocal) {
      adicionarItem(novo);
      return;
    }

    const consulta = new AbortController();
    consultaAdicao.current = consulta;
    setChecandoLocal(true);
    setErro('');
    try {
      const historico = await inventarioService.consultarContagemAnterior(novo.produto_id, novo.local_captura_id, consulta.signal);
      if (consulta.signal.aborted) return;
      if (sincronizando.current) {
        setErro('Aguarde a sincronização da coleta e tente adicionar o item novamente.');
        return;
      }
      if (historico || jaTemLinha) setRecontagem({ novo, anterior: historico });
      else adicionarItem(novo);
    } catch (falha) {
      if (!consulta.signal.aborted) setErro(`Não foi possível verificar se o item já foi contado. ${mensagemErro(falha)}`);
    } finally {
      if (consultaAdicao.current === consulta) {
        consultaAdicao.current = null;
        setChecandoLocal(false);
      }
    }
  }

  function adicionarItem(novo: ItemInventariado) {
    const anteriores = itens.filter(item => item.id !== novo.id && mesmoRegistro(item, novo));
    if (anteriores.length) setDuplicado({ novo, anteriores });
    else confirmarItem(novo);
  }

  function confirmarRecontagem() {
    if (!recontagem || sincronizando.current) return;
    setRecontagem(null);
    if (editando && !contagensIguais(editando, itens.find(item => item.id === editando.id))) {
      setErro('Este item foi alterado em outra sessão. Reabra o item para editar a contagem atual.');
      return;
    }
    adicionarItem(recontagem.novo);
  }

  function resolverDuplicidade(acao: 'somar' | 'substituir') {
    if (sincronizando.current) return;
    if (!duplicado) return;
    const { novo, anteriores } = duplicado;
    if (anteriores.some(item => !contagensIguais(item, itens.find(atual => atual.id === item.id)))) {
      setDuplicado(null);
      setErro('A contagem anterior mudou em outra sessão. Revise o item e tente adicionar novamente.');
      return;
    }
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
    if (sincronizando.current) return;
    if (!window.confirm(`Remover a contagem de ${item.produtos?.descricao ?? 'este item'}?`)) return;
    if (editando?.id === item.id) limparFormulario();
    setDuplicado(null);
    setItens(atuais => atuais.filter(linha => linha.id !== item.id));
    setAviso('Item removido da coleta.');
  }

  function fechar(destino: 'andamento' | 'pausadas' | 'finalizadas') {
    try {
      sessionStorage.removeItem(chaveRascunho);
    } catch {
      // O fechamento também funciona sem armazenamento na sessão.
    }
    onFechar(destino);
  }

  async function sincronizar(acao: AcaoContagem, manterServidor = false) {
    if (sincronizando.current) return;
    if (acao !== 'auto' && (produto || duplicado)) {
      setErro('Adicione o item em preenchimento ou feche o formulário antes de continuar.');
      return;
    }
    sincronizando.current = true;
    setSalvando(acao);
    try {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        const remota = await inventarioService.obterColeta(coleta.id);
        if ((remota.status === 'Finalizado') !== finalizada) {
          setEncerradaRemota(true);
          setErro('Esta coleta foi finalizada em outra sessão. As alterações pendentes ficam nesta aba.');
          return;
        }
        const baseRemota = remota.versao_contagem === contagem.versao
          ? contagem.base : await inventarioService.listarItensDoInventario(coleta.id);
        const mudancas = conciliarContagens(contagem.base, baseRemota, { alterados, removidos });
        const linhasConflitantes = manterServidor ? new Set<string>() : mudancas.conflitos;
        setConflitos([...linhasConflitantes].map(id =>
          itens.find(item => item.id === id)?.produtos?.descricao ??
          contagem.base.find(item => item.id === id)?.produtos?.descricao ?? 'Item sem descrição'
        ));
        if (linhasConflitantes.size && acao !== 'auto') return;

        const delta = {
          alterados: mudancas.alterados.filter(item => !mudancas.conflitos.has(item.id)),
          removidos: mudancas.removidos.filter(id => !mudancas.conflitos.has(id)),
        };
        if (finalizada && acao === 'auto') {
          setContagem({ base: baseRemota, itens: aplicarMudancas(baseRemota, delta), versao: remota.versao_contagem });
          return;
        }
        const precisaGravar = acao !== 'auto' || delta.alterados.length > 0 || delta.removidos.length > 0;
        if (precisaGravar) {
          try {
            await inventarioService.gravarContagem(remota, acao, sessao, finalizada, delta.alterados.map(dadosDaAlteracao), delta.removidos);
            setUltimoSalvamento(Date.now());
          } catch (falha) {
            if (tentativa === 0 && falha && typeof falha === 'object' && 'code' in falha && falha.code === '40001') continue;
            throw falha;
          }
        }

        setErroSincronizacao('');
        if (acao === 'auto') {
          const baseGravada = aplicarMudancas(baseRemota, delta);
          const baseLocal = linhasConflitantes.size ? aplicarMudancas(baseGravada, {
            alterados: contagem.base.filter(item => linhasConflitantes.has(item.id)),
            removidos: baseGravada.filter(item => linhasConflitantes.has(item.id) &&
              !contagem.base.some(original => original.id === item.id)).map(item => item.id),
          }) : baseGravada;
          setContagem({
            itens: aplicarMudancas(baseLocal, {
              alterados: mudancas.alterados.filter(item => linhasConflitantes.has(item.id)),
              removidos: mudancas.removidos.filter(id => linhasConflitantes.has(id)),
            }),
            base: baseLocal,
            versao: precisaGravar || linhasConflitantes.size ? null : remota.versao_contagem,
          });
        } else {
          const outrosOperadores = online?.some(p => p.inventario_id === coleta.id && p.usuario_id !== usuarioId);
          fechar(acao === 'finalizar' || finalizada ? 'finalizadas' : outrosOperadores ? 'andamento' : 'pausadas');
        }
        return;
      }
    } catch (falha) {
      if (acao === 'auto') setErroSincronizacao(`Falha na sincronização. O rascunho continua nesta aba. ${mensagemErro(falha)}`);
      else {
        setErro(mensagemErro(falha));
        topo.current?.scrollIntoView({ block: 'start' });
      }
    } finally {
      sincronizando.current = false;
      setSalvando(null);
    }
  }

  const sincronizarNoIntervalo = useEffectEvent(() => {
    if (!encerradaRemota) void sincronizar('auto');
  });

  useEffect(() => {
    if (somenteConsulta || finalizada) return;
    const timer = window.setInterval(sincronizarNoIntervalo, 30000);
    return () => window.clearInterval(timer);
  }, [somenteConsulta, finalizada]);

  function concluir(acao: 'pausar' | 'finalizar') {
    setErro('');
    if (acao === 'finalizar' && !finalizada && !window.confirm('Finalizar esta coleta? Confira se todos os operadores encerraram a contagem.')) return;
    void sincronizar(acao);
  }

  return (
    <main data-inventario-contagem="" className="min-h-dvh bg-slate-100 text-slate-900">
      <header ref={topo} className="sticky top-0 z-30 border-b border-slate-200 bg-white shadow-sm pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-7xl px-3 py-2 sm:px-6 sm:py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" aria-label="Voltar ao histórico" disabled={!!salvando}
              onClick={() => somenteConsulta || encerradaRemota ? onFechar(finalizada || encerradaRemota ? 'finalizadas' : undefined) : concluir('pausar')} className={neutro}>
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
              <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
                <button type="button" className={neutro} disabled={!!salvando || encerradaRemota} onClick={() => concluir('pausar')}>
                  <span className="flex items-center justify-center gap-1.5"><Pause size={16} /> {finalizada ? 'Pausar edição' : 'Pausar'}</span>
                </button>
                <button type="button" className={primario} disabled={!!salvando || encerradaRemota || !itens.length} onClick={() => concluir('finalizar')}>
                  <span className="flex items-center justify-center gap-1.5"><Check size={16} /> {salvando === 'finalizar' ? 'Finalizando…' : finalizada ? 'Concluir edição' : 'Finalizar'}</span>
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
          {!somenteConsulta && !finalizada && (
            <p role="status" className="mt-2 text-xs font-medium text-slate-700">
              {salvando === 'auto' ? 'Sincronizando a contagem…' : ultimoSalvamento
                ? `Último salvamento às ${new Date(ultimoSalvamento).toLocaleTimeString('pt-BR')}`
                : 'Salvamento automático a cada 30 segundos'}
              {salvando !== 'auto' && !encerradaRemota && (alterados.length > 0 || removidos.length > 0) && ' · Alterações pendentes'}
            </p>
          )}
          {conflitos.length > 0 && <div role="alert" className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
            <p>Contagens alteradas por outra sessão. Suas alterações nessas linhas ainda não foram gravadas.</p>
            <p className="font-semibold">{conflitos.join(', ')}</p>
            <button type="button" className={neutro} disabled={!!salvando || encerradaRemota} onClick={() => {
              if (window.confirm('Manter a versão do servidor nas linhas em conflito? As outras alterações serão preservadas.')) {
                setErro('');
                void sincronizar('auto', true);
              }
            }}>Manter linhas atualizadas</button>
          </div>}
          {erroSincronizacao && !encerradaRemota && <p role="alert" className="mt-2 text-sm text-amber-900">{erroSincronizacao}</p>}
          {erro && !modalAberto && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2 text-sm font-semibold text-red-800">{erro}</p>}
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 px-3 py-4 pb-10 sm:px-6 lg:grid-cols-[minmax(20rem,25rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <OperadoresOnline online={online} />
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

          {!somenteConsulta && !encerradaRemota && (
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
                    <button type="button" disabled={!!salvando || encerradaRemota} onClick={() => editarItem(item)}
                      aria-label={`Editar ${item.produtos.descricao}`}
                      className="relative min-w-0 space-y-1 rounded-xl px-2 py-2 pr-10 text-left hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-teal-700">
                      {detalhes}
                      <Pencil size={17} aria-hidden="true" className="absolute right-3 top-3 text-[#09797a]" />
                    </button>
                  ) : <div className="min-w-0 space-y-1 px-2 py-2">{detalhes}</div>}
                  {!somenteConsulta && (
                    <button type="button" className={`${perigo} flex w-fit items-center gap-2`} disabled={!!salvando || encerradaRemota}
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
              <form className={painel} onSubmit={evento => { evento.preventDefault(); void prepararItem(); }}>
                <fieldset disabled={encerradaRemota || salvando === 'finalizar' || salvando === 'pausar'} className="min-w-0 space-y-4">
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-3">
                    <DadosProduto produto={produto} />
                    <p className="text-sm text-slate-700">Custo unitário <strong>{custoSelecionado == null ? 'Sem custo' : custoUnitario.format(custoSelecionado)}</strong></p>
                  </div>
                  {!recontagem && (anterior || jaTemLinha) && <AvisoContagemAnterior anterior={anterior} local={nomeLocal} />}
                  <label className="block text-sm font-semibold">Forma de contagem
                    <select value={forma} disabled={camposBloqueados} onChange={evento => setForma(evento.target.value as FormaContagem)} className={campo}>
                      {FORMAS_CONTAGEM.map(opcao => <option key={opcao}>{opcao}</option>)}
                    </select>
                  </label>
                  <div className={`grid gap-3 ${forma === 'Unidade' ? '' : 'grid-cols-2'}`}>
                    <div className="min-w-0">
                      <label htmlFor={quantidadeId} className="block text-sm font-semibold">Quantidade</label>
                      <div className="relative">
                        <input id={quantidadeId} ref={campoQuantidade} inputMode="decimal" disabled={camposBloqueados} value={quantidade} onChange={evento => setQuantidade(evento.target.value)}
                          className={`${campo} pr-14`} required />
                        <button type="button" aria-label="Abrir calculadora de contagem" title="Calculadora de contagem"
                          disabled={camposBloqueados} onClick={() => setCalculadoraAberta(true)}
                          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-[#09797a] hover:bg-teal-100 active:scale-95 disabled:opacity-50">
                          <Calculator size={20} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {forma !== 'Unidade' && (
                      <label className="block text-sm font-semibold">Fator de conversão
                        <input inputMode="decimal" disabled={camposBloqueados} value={fator} onChange={evento => setFator(evento.target.value)}
                          placeholder="Ex. 6" className={campo} required />
                        <span className="block text-xs font-normal text-slate-600">{produto.unidade || 'UN'} por embalagem</span>
                      </label>
                    )}
                  </div>
                  <div className="grid gap-3 min-[400px]:grid-cols-2">
                    <label className="block min-w-0 text-sm font-semibold">Lote <span className="font-normal">(opcional)</span>
                      <input disabled={camposBloqueados} value={lote} onChange={evento => setLote(evento.target.value)} className={campo} />
                    </label>
                    <label className="block min-w-0 text-sm font-semibold">Validade <span className="font-normal">(opcional)</span>
                      <input type="date" disabled={camposBloqueados} value={validade} onChange={evento => setValidade(evento.target.value)} className={campo} />
                    </label>
                  </div>
                  {base !== null && (
                    <p className="break-words rounded-xl bg-slate-100 p-3 text-sm font-semibold">
                      Total do item {numeroColeta.format(base)} {produto.unidade || 'UN'}{custoSelecionado != null && ` · ${valorEstoque.format(base * custoSelecionado)}`}
                    </p>
                  )}
                  <label className="flex min-h-12 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold">
                    <input type="checkbox" role="switch" checked={localFixo} disabled={camposBloqueados} className="h-5 w-5 shrink-0 accent-[#09797a]"
                      onChange={evento => {
                        setLocalFixo(evento.target.checked);
                        if (evento.target.checked) setLocalId(localPadrao);
                      }} />
                    Fixar local padrão
                  </label>
                  {!localFixo && (
                    <label className="block text-sm font-semibold">Local deste item
                      <select value={localId} disabled={camposBloqueados} onChange={evento => setLocalId(evento.target.value)} className={campo} required>
                        <option value="">Selecione o local</option>
                        {locais.map(local => <option key={local.id} value={local.id}>{local.nome}</option>)}
                      </select>
                    </label>
                  )}
                  {recontagem && (
                    <section aria-label="Confirmar recontagem" className="space-y-2">
                      <AvisoContagemAnterior anterior={recontagem.anterior} local={nomeLocal} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={neutro} onClick={() => setRecontagem(null)}>Voltar</button>
                        <button type="button" className={primario} disabled={!!salvando} onClick={confirmarRecontagem}>
                          Confirmar recontagem
                        </button>
                      </div>
                    </section>
                  )}
                  {duplicado && (
                    <section role="group" aria-label="Resolver contagem repetida" className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                      <p className="text-sm font-bold">Este produto já foi contado no mesmo local, lote e validade.</p>
                      <p className="mt-1 text-sm">Contagem anterior {numeroColeta.format(duplicado.anteriores.reduce((soma, item) => soma + item.quantidade_contabilizada, 0))} · Nova {numeroColeta.format(duplicado.novo.quantidade_contabilizada)} {produto.unidade || 'UN'}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className={neutro} onClick={() => setDuplicado(null)}>Voltar</button>
                        <button type="button" className={neutro} disabled={!!salvando} onClick={() => resolverDuplicidade('substituir')}>Substituir</button>
                        <button type="button" className={primario} disabled={!!salvando} onClick={() => resolverDuplicidade('somar')}>Somar</button>
                      </div>
                    </section>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={fecharModal} className={neutro}>Cancelar</button>
                    <button disabled={!!salvando || encerradaRemota || base === null || !localId || camposBloqueados} type="submit" className={`${primario} flex flex-1 items-center justify-center gap-2`}>
                      <Plus size={18} /> {checandoLocal ? 'Verificando…' : editando ? 'Aplicar edição' : 'Adicionar item'}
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
