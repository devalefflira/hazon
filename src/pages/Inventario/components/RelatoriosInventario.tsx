import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Eye, FileDown, X } from 'lucide-react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { inventarioService } from '../services/inventarioService';
import type { InventarioHistorico, LocalCaptura } from '../types/inventario';
import { dataBrasileira, descreverQuantidades, mensagemErro, resumirItens, valorEstoque } from '../utils/contagemInventario';
import {
  celulasRelatorio, colunasRelatorio, locaisDoRecorte, montarLinhasRelatorio, rotulosLocal, sugerirGrupoLocal, tipoDaColeta
} from '../utils/relatorioInventario';
import type { FiltrosRelatorioInventario, GrupoLocal, LinhaRelatorioInventario } from '../utils/relatorioInventario';

interface Props {
  empresa: string;
  locais: LocalCaptura[];
  historico: InventarioHistorico[];
}

const campo = 'mt-1 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
const botao = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-all active:scale-95 disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 text-slate-800 hover:bg-teal-50`;
const porPagina = 50;
type AbrangenciaProdutos = 'todos' | 'um' | 'varios';

export default function RelatoriosInventario({ empresa, locais, historico }: Props) {
  const [filtros, setFiltros] = useState<FiltrosRelatorioInventario>(() => {
    const hoje = new Date().toLocaleDateString('sv-SE');
    return { inicio: hoje.slice(0, 7) + '-01', fim: hoje, formato: 'inventario', local: 'ambos', escopo: 'todos', inventarioId: '' };
  });
  const [abrangencia, setAbrangencia] = useState<AbrangenciaProdutos>('todos');
  const [produtosSelecionados, setProdutosSelecionados] = useState<ProdutoBusca[]>([]);
  const [grupos, setGrupos] = useState<Record<string, GrupoLocal | ''>>({});
  const [previa, setPrevia] = useState<{ linhas: LinhaRelatorioInventario[]; resumo: string[] } | null>(null);
  const [pagina, setPagina] = useState(0);
  const [consultando, setConsultando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erro, setErro] = useState('');
  const requisicao = useRef<AbortController | null>(null);

  useEffect(() => () => requisicao.current?.abort(), []);

  const filtrarProdutos = filtros.formato === 'agregado' && abrangencia !== 'todos';
  const idsSelecionados = new Set(produtosSelecionados.map(produto => produto.id));
  const incluidos = locaisDoRecorte(locais, grupos, filtros.local);
  const semGrupo = locais.filter(local => !(grupos[local.id] ?? sugerirGrupoLocal(local.nome)));
  const coletasDisponiveis = historico.filter(coleta => coleta.status === 'Finalizado'
    && coleta.data_registro >= filtros.inicio && coleta.data_registro <= filtros.fim
    && (filtros.escopo === 'todos' || tipoDaColeta(coleta) === filtros.escopo));

  function alterar<K extends keyof FiltrosRelatorioInventario>(chave: K, valor: FiltrosRelatorioInventario[K]) {
    setFiltros(atual => ({
      ...atual,
      ...(chave === 'inicio' || chave === 'fim' || chave === 'escopo' ? { inventarioId: '' } : {}),
      [chave]: valor
    }));
    setPrevia(null);
    setErro('');
  }

  function alterarSelecaoProduto(produto: ProdutoBusca, marcado: boolean) {
    setProdutosSelecionados(atual => {
      if (!marcado) return atual.filter(item => item.id !== produto.id);
      if (abrangencia === 'um') return [produto];
      return atual.some(item => item.id === produto.id) ? atual : [...atual, produto];
    });
    setPrevia(null);
    setErro('');
  }

  async function consultar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (consultando || exportando) return;
    setPrevia(null);
    setErro('');
    if (!filtros.inicio || !filtros.fim || filtros.inicio > filtros.fim) {
      setErro('Informe um período válido.');
      return;
    }
    if (!incluidos.length) {
      setErro('Nenhum local pertence ao grupo selecionado. Confira a classificação dos locais.');
      return;
    }

    if (filtrarProdutos && produtosSelecionados.length < (abrangencia === 'varios' ? 2 : 1)) {
      setErro(abrangencia === 'varios' ? 'Selecione pelo menos dois produtos.' : 'Selecione um produto.');
      return;
    }

    const controle = new AbortController();
    requisicao.current = controle;
    setConsultando(true);
    try {
      const itens = await inventarioService.consultarRelatorio(
        filtros, incluidos.map(local => local.id), controle.signal, filtrarProdutos ? [...idsSelecionados] : undefined
      );
      if (controle.signal.aborted) return;
      const totais = resumirItens(itens);
      const coletas = new Set(itens.map(item => item.inventarios.id)).size;
      const produtos = new Set(itens.map(item => item.produto_id)).size;
      const coleta = coletasDisponiveis.find(item => item.id === filtros.inventarioId);
      const resumo = [
        `Período: ${dataBrasileira(filtros.inicio)} a ${dataBrasileira(filtros.fim)} · Escopo: ${filtros.escopo === 'todos' ? 'Todos' : filtros.escopo}`,
        `Locais: ${rotulosLocal[filtros.local]} (${incluidos.map(local => local.nome).join(', ')})`,
        ...(coleta && filtros.formato === 'inventario' ? [`Inventário: ${coleta.codigo_customizado}`] : []),
        ...(filtrarProdutos ? [abrangencia === 'um'
          ? `Produto selecionado: ${produtosSelecionados[0].descricao} (cód. ${produtosSelecionados[0].codprod})`
          : `Produtos selecionados: ${produtosSelecionados.length}`] : []),
        `${coletas} inventário(s) · ${produtos} produto(s) · ${descreverQuantidades(totais.quantidades)}`,
        `Valor a custo${totais.semCusto ? ' (parcial)' : ''}: ${valorEstoque.format(totais.total)}`,
        ...(totais.semCusto ? [`${totais.semCusto} contagem(ns) sem custo cadastrado.`] : []),
        ...(totais.comCustoAtual ? [`${totais.comCustoAtual} contagem(ns) antigas usam o custo atual do catálogo.`] : [])
      ];
      setPagina(0);
      setPrevia({ linhas: montarLinhasRelatorio(itens, filtros.formato), resumo });
    } catch (falha) {
      if (!controle.signal.aborted) setErro(mensagemErro(falha));
    } finally {
      if (!controle.signal.aborted) setConsultando(false);
    }
  }

  async function exportar() {
    if (!previa?.linhas.length) return;
    setExportando(true);
    setErro('');
    try {
      const { gerarPdfRelatorioInventario } = await import('../utils/pdfRelatorioInventario');
      gerarPdfRelatorioInventario(empresa, filtros.formato, previa.resumo, previa.linhas);
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setExportando(false);
    }
  }

  return (
    <section className="space-y-4" aria-label="Relatórios de inventário">
      <form onSubmit={consultar} className="rounded-2xl bg-slate-100 p-3 sm:p-4">
        <fieldset disabled={consultando || exportando} className="min-w-0 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-semibold">Formato
              <select className={campo} value={filtros.formato} onChange={e => alterar('formato', e.target.value as FiltrosRelatorioInventario['formato'])}>
                <option value="inventario">Por inventário</option>
                <option value="agregado">Agregado por produto</option>
              </select>
            </label>
            <label className="text-sm font-semibold">Local
              <select className={campo} value={filtros.local} onChange={e => alterar('local', e.target.value as FiltrosRelatorioInventario['local'])}>
                <option value="ambos">Ambos</option>
                <option value="gondola">Gôndola</option>
                <option value="deposito">Depósito</option>
              </select>
            </label>
            <label className="text-sm font-semibold">Escopo
              <select className={campo} value={filtros.escopo} onChange={e => alterar('escopo', e.target.value as FiltrosRelatorioInventario['escopo'])}>
                <option value="todos">Todos os escopos</option>
                <option value="Geral">Geral</option>
                <option value="Departamentalizada">Departamentalizado</option>
              </select>
            </label>
            <label className="text-sm font-semibold">Data inicial
              <input className={campo} type="date" required value={filtros.inicio} onChange={e => alterar('inicio', e.target.value)} />
            </label>
            <label className="text-sm font-semibold">Data final
              <input className={campo} type="date" required min={filtros.inicio} value={filtros.fim} onChange={e => alterar('fim', e.target.value)} />
            </label>
            {filtros.formato === 'inventario' && (
              <label className="text-sm font-semibold">Inventário
                <select className={campo} value={filtros.inventarioId} onChange={e => alterar('inventarioId', e.target.value)}>
                  <option value="">Todos do período</option>
                  {coletasDisponiveis.map(coleta => (
                    <option key={coleta.id} value={coleta.id}>{coleta.codigo_customizado} · {dataBrasileira(coleta.data_registro)}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {filtros.formato === 'agregado' && (
            <section className="space-y-3 rounded-xl border border-slate-300 bg-white p-3" aria-label="Filtro de produtos">
              <label className="block text-sm font-semibold">Produtos
                <select className={campo} value={abrangencia} onChange={e => {
                  setAbrangencia(e.target.value as AbrangenciaProdutos);
                  setProdutosSelecionados([]);
                  setPrevia(null);
                  setErro('');
                }}>
                  <option value="todos">Todos</option>
                  <option value="um">Um produto</option>
                  <option value="varios">Vários produtos</option>
                </select>
              </label>
              {filtrarProdutos && (
                <>
                  {abrangencia === 'varios' && <p className="text-sm text-slate-700">
                    Marque os produtos nos resultados. Você pode fazer novas buscas ou bipar outros códigos sem perder a seleção.
                  </p>}
                  <SeletorProdutoScanner key={abrangencia} tituloCard="Buscar ou bipar produto"
                    placeholder="Descrição, código do sistema ou EAN"
                    selecionarAoEnter exibirDescricaoCompleta
                    onSelecionarProduto={produto => alterarSelecaoProduto(produto, true)}
                    selecaoMultipla={abrangencia === 'varios'
                      ? { ids: idsSelecionados, onAlterar: alterarSelecaoProduto } : undefined} />
                  {produtosSelecionados.length > 0 && (
                    <div>
                      <p className="mb-1 text-sm font-bold" aria-live="polite">{produtosSelecionados.length} produto(s) selecionado(s)</p>
                      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                        {produtosSelecionados.map(produto => (
                          <li key={produto.id} className="flex items-center justify-between gap-2 px-3 py-1">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold">{produto.descricao}</p>
                              <p className="break-words text-xs text-slate-600">Cód. {produto.codprod}{produto.codbarra && ` · EAN ${produto.codbarra}`}</p>
                            </div>
                            <button type="button" aria-label={`Remover ${produto.descricao}`} className={`${neutro} shrink-0 px-3`}
                              onClick={() => alterarSelecaoProduto(produto, false)}>
                              <X size={18} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          <p className="text-sm text-slate-700">O relatório usa coletas finalizadas. {filtros.formato === 'agregado'
            ? 'As contagens de todo o período são somadas, inclusive quando um produto aparece em mais de um inventário.'
            : 'Cada contagem mantém o inventário, o local, o lote e a validade.'}</p>
          <details className="rounded-xl border border-slate-300 bg-white p-3">
            <summary className="cursor-pointer text-sm font-bold text-slate-800">Classificação dos locais{semGrupo.length ? ` · ${semGrupo.length} fora dos grupos` : ''}</summary>
            <p className="mt-2 text-sm text-slate-600">Ajuste os grupos para este relatório. Locais fora dos grupos ficam fora das três opções.</p>
            <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {locais.map(local => (
                <li key={local.id}>
                  <label className="block break-words text-sm font-semibold">{local.nome}
                    <select className={campo} value={grupos[local.id] ?? sugerirGrupoLocal(local.nome)} onChange={e => {
                      setGrupos({ ...grupos, [local.id]: e.target.value as GrupoLocal | '' });
                      setPrevia(null);
                      setErro('');
                    }}>
                      <option value="">Fora dos grupos</option>
                      <option value="gondola">Gôndola</option>
                      <option value="deposito">Depósito</option>
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          </details>
          <button type="submit" className={primario}><Eye size={18} /> {consultando ? 'Consultando…' : 'Gerar prévia'}</button>
        </fieldset>
      </form>

      {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
      {consultando && <p role="status" className="text-sm text-slate-700">Buscando contagens do período…</p>}
      {previa && (
        <section className="space-y-3" aria-label="Prévia do relatório">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-black">Prévia do relatório</h2>
            <button type="button" disabled={exportando || !previa.linhas.length} onClick={() => void exportar()} className={primario}>
              <FileDown size={18} /> {exportando ? 'Gerando PDF…' : 'Baixar PDF'}
            </button>
          </div>
          <ul className="space-y-1 rounded-2xl bg-teal-50 p-3 text-sm text-teal-950">
            {previa.resumo.map(texto => <li key={texto}>{texto}</li>)}
          </ul>
          {!previa.linhas.length ? <p role="status" className="text-sm text-slate-700">Nenhuma contagem encontrada para esses filtros.</p> : (
            <>
              <div className="overflow-x-auto whitespace-nowrap rounded-2xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-800">
                    <tr>{colunasRelatorio(filtros.formato).map(coluna => <th key={coluna} scope="col" className="px-3 py-2">{coluna}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {previa.linhas.slice(pagina * porPagina, (pagina + 1) * porPagina).map(linha => (
                      <tr key={linha.id}>
                        {celulasRelatorio(linha).map((celula, indice) => (
                          <td key={indice} className="max-w-72 whitespace-normal break-words px-3 py-2">{celula}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previa.linhas.length > porPagina && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{pagina * porPagina + 1}–{Math.min((pagina + 1) * porPagina, previa.linhas.length)} de {previa.linhas.length}</span>
                  <div className="flex gap-2">
                    <button type="button" className={neutro} disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</button>
                    <button type="button" className={neutro} disabled={(pagina + 1) * porPagina >= previa.linhas.length} onClick={() => setPagina(pagina + 1)}>Próxima</button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}
