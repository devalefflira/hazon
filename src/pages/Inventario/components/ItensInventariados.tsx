import { useEffect, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { BarcodeScannerModal } from '../../RupturaGondola/components/BarcodeScannerModal';
import { inventarioService, ITENS_INVENTARIADOS_POR_PAGINA } from '../services/inventarioService';
import { dataBrasileira, mensagemErro } from '../utils/contagemInventario';

type Pagina = Awaited<ReturnType<typeof inventarioService.listarProdutosInventariados>>;
type Resultado = { chave: string } & ({ dados: Pagina } | { erro: string });

const campo = 'mt-1 block w-full min-w-0 min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
const botao = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-teal-50 disabled:opacity-50';

export default function ItensInventariados() {
  const [filtros, setFiltros] = useState({ inicio: '', fim: '', busca: '', codigoExato: false, pagina: 0 });
  const [camera, setCamera] = useState(false);
  const [revisao, setRevisao] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const { inicio, fim, busca, codigoExato, pagina } = filtros;
  const periodoInvalido = inicio && fim && inicio > fim;
  const chave = JSON.stringify([inicio, fim, busca, codigoExato, pagina, revisao]);

  useEffect(() => {
    if (periodoInvalido) return;
    const controle = new AbortController();
    const timer = window.setTimeout(() => {
      void inventarioService.listarProdutosInventariados({
        inicio, fim, busca: busca.trim(), codigoExato, pagina,
      }, controle.signal).then(dados => {
        if (!controle.signal.aborted) setResultado({ chave, dados });
      }).catch(falha => {
        if (!controle.signal.aborted) setResultado({ chave, erro: mensagemErro(falha) });
      });
    }, busca && !codigoExato ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      controle.abort();
    };
  }, [chave, inicio, fim, busca, codigoExato, pagina, periodoInvalido]);

  const atual = resultado?.chave === chave ? resultado : null;
  const dados = atual && 'dados' in atual ? atual.dados : null;

  function buscar(termo: string, leitura = false) {
    setFiltros(anteriores => ({ ...anteriores, busca: termo, codigoExato: leitura, pagina: 0 }));
    if (leitura) setRevisao(valor => valor + 1);
  }

  function mudarPagina(passo: number) {
    setFiltros(anteriores => ({ ...anteriores, pagina: anteriores.pagina + passo }));
  }

  return (
    <section aria-label="Itens inventariados" className="space-y-4">
      <div className="space-y-3 rounded-2xl bg-slate-100 p-3">
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-semibold">
            Buscar produto
            <span className="relative block">
              <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
              <input type="search" value={busca} onChange={evento => buscar(evento.target.value)}
                placeholder="Código, EAN ou descrição" className={`${campo} pl-9`} />
            </span>
          </label>
          <button type="button" onClick={() => setCamera(true)} aria-label="Ler código de barras pela câmera"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#09797a] text-white hover:bg-[#075f60]">
            <Camera size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-sm font-semibold">Contado a partir de
            <input type="date" value={inicio} max={fim || undefined} className={campo}
              onChange={evento => setFiltros(anteriores => ({ ...anteriores, inicio: evento.target.value, pagina: 0 }))} />
          </label>
          <label className="min-w-0 text-sm font-semibold">Contado até
            <input type="date" value={fim} min={inicio || undefined} className={campo}
              onChange={evento => setFiltros(anteriores => ({ ...anteriores, fim: evento.target.value, pagina: 0 }))} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-slate-600">
            {codigoExato ? 'Busca por código de barras lido' : 'As datas em branco incluem todo o histórico.'}
          </span>
          <button type="button" className={botao} disabled={!!periodoInvalido || !atual} onClick={() => setRevisao(valor => valor + 1)}>
            <RefreshCw size={15} aria-hidden="true" /> Atualizar
          </button>
        </div>
      </div>

      {periodoInvalido ? <p role="alert" className="text-sm font-medium text-red-800">A data inicial deve ser anterior ou igual à final.</p>
        : !atual ? <p role="status" className="py-4 text-sm text-slate-600">Buscando produtos inventariados…</p>
        : 'erro' in atual ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{atual.erro}</p>
        : !atual.dados.produtos.length ? <p role="status" className="py-4 text-sm text-slate-600">Nenhum produto inventariado para esta busca e período.</p>
        : (
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {atual.dados.produtos.map(produto => (
              <li key={produto.produto_id} className="space-y-2 p-3 sm:p-4">
                <h2 className="break-words text-sm font-bold text-slate-900 sm:text-base">{produto.descricao}</h2>
                <p className="break-all text-xs text-slate-600">
                  {[produto.codprod && `Cód. ${produto.codprod}`, produto.codbarra && `EAN ${produto.codbarra}`].filter(Boolean).join(' · ')}
                </p>
                <ul aria-label="Última contagem por local no período" className="flex flex-wrap gap-2">
                  {produto.locais.map(local => (
                    <li key={local.id ?? 'sem-local'} className="max-w-full rounded-xl border border-teal-100 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-950">
                      <strong className="block break-words">{local.nome}</strong>
                      <span className="break-words">
                        {local.dia ? `${local.data_da_coleta ? 'Data da coleta' : 'Última contagem'} ${dataBrasileira(local.dia)}` : 'Data indisponível'}
                        {local.codigo_coleta && ` · ${local.codigo_coleta}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}

      {!periodoInvalido && (pagina > 0 || dados?.temProxima) && (
        <nav aria-label="Paginação dos itens inventariados" className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className={botao} disabled={pagina === 0} onClick={() => mudarPagina(-1)}>
            <ChevronLeft size={16} aria-hidden="true" /> Anterior
          </button>
          <span aria-live="polite" className="text-sm font-semibold text-slate-700">
            Página {pagina + 1}
            {dados?.produtos.length ? ` · ${pagina * ITENS_INVENTARIADOS_POR_PAGINA + 1}–${pagina * ITENS_INVENTARIADOS_POR_PAGINA + dados.produtos.length}` : ''}
          </span>
          <button type="button" className={botao} disabled={!dados?.temProxima} onClick={() => mudarPagina(1)}>
            Próxima <ChevronRight size={16} aria-hidden="true" />
          </button>
        </nav>
      )}

      {camera && <BarcodeScannerModal leituraRestrita onScanSuccess={codigo => buscar(codigo, true)} onFechar={() => setCamera(false)} />}
    </section>
  );
}
