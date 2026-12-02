import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Package, Plus, Search } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { SegmentedTabs } from '../../components/ui/SegmentedTabs';
import { useToast } from '../../components/ui/useToast';
import { FormularioReceita } from './components/FormularioReceita';
import { receitasService } from './services/receitasService';
import type { Receita, ReceitaItem } from './types/receitas.types';
import { moeda, resumirCustos, rotuloUnidade } from './utils/custosReceita';

type Aba = 'receitas' | 'itens';
interface EstadoLista {
  revisao: number;
  receitas: Receita[];
  erro: string;
}

const normalizar = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
const NUMERO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
const DATA = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

function CartaoReceita({ receita, onEditar }: { receita: Receita; onEditar: () => void }) {
  const resumo = resumirCustos(receita.itens.map((item) => item.custo_na_receita), receita.outros_custos, receita.rendimento);
  const unidade = receita.unidade_final === 'KG' ? 'kg' : (receita.descricao_rendimento || 'un.');
  return (
    <article className="flex min-w-0 flex-col rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <h2 className="break-words text-base font-black">{receita.nome}</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Rende {NUMERO.format(receita.rendimento)} {unidade} · {receita.itens.length} {receita.itens.length === 1 ? 'ingrediente' : 'ingredientes'}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-teal-50/70 p-3 dark:bg-teal-950/50">
        <div className="min-w-0">
          <p className="text-xs text-slate-600 dark:text-slate-300">Custo do lote</p>
          <strong className="block break-words">{moeda(resumo.total)}</strong>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-slate-600 dark:text-slate-300">{receita.unidade_final === 'KG' ? 'Custo por kg' : 'Custo por unidade'}</p>
          <strong className="block break-words text-[#09797a] dark:text-teal-300">{moeda(resumo.porMedida, true)}</strong>
        </div>
      </div>
      {resumo.pendentes > 0 && <p className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-300">Custo pendente em {resumo.pendentes} {resumo.pendentes === 1 ? 'ingrediente' : 'ingredientes'}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
        <span className="text-xs text-slate-500 dark:text-slate-400">Salva em {DATA.format(new Date(receita.atualizado_em))}</span>
        <button type="button" onClick={onEditar} aria-label={`Editar receita ${receita.nome}`}
          className="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-[#09797a] hover:bg-teal-100 active:scale-95 transition-all dark:bg-slate-800 dark:text-teal-300">
          Editar
        </button>
      </div>
    </article>
  );
}

interface ItemUsado {
  id: string;
  codigo: string;
  nome: string;
  usos: { receita: Receita; ingrediente: ReceitaItem }[];
}

export default function Receitas({ onVoltarParaHome }: { onVoltarParaHome: () => void }) {
  const [aba, setAba] = useState<Aba>('receitas');
  const [busca, setBusca] = useState('');
  const [editor, setEditor] = useState<{ receita: Receita | null } | null>(null);
  const [revisao, setRevisao] = useState(0);
  const [estado, setEstado] = useState<EstadoLista>({ revisao: -1, receitas: [], erro: '' });
  const { mostrarAviso } = useToast();

  useEffect(() => {
    const controle = new AbortController();
    void receitasService.listar(controle.signal).then((receitas) => {
      if (!controle.signal.aborted) setEstado({ revisao, receitas, erro: '' });
    }).catch((falha: unknown) => {
      if (!controle.signal.aborted) {
        setEstado({
          revisao, receitas: [],
          erro: falha instanceof Error ? falha.message : 'Não foi possível carregar as receitas.',
        });
      }
    });
    return () => controle.abort();
  }, [revisao]);

  const itensUsados = useMemo(() => {
    const porProduto = new Map<string, ItemUsado>();
    for (const receita of estado.receitas) {
      for (const ingrediente of receita.itens) {
        const existente = porProduto.get(ingrediente.produto_id);
        const uso = { receita, ingrediente };
        if (existente) existente.usos.push(uso);
        else porProduto.set(ingrediente.produto_id, {
          id: ingrediente.produto_id, codigo: ingrediente.produto_codigo,
          nome: ingrediente.produto_nome, usos: [uso],
        });
      }
    }
    return [...porProduto.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [estado.receitas]);

  const termo = normalizar(busca.trim());
  const receitasFiltradas = estado.receitas.filter((receita) => normalizar(receita.nome).includes(termo));
  const itensFiltrados = itensUsados.filter((item) =>
    normalizar(`${item.nome} ${item.codigo}`).includes(termo)
    || item.usos.some(({ receita }) => normalizar(receita.nome).includes(termo)));
  const carregando = estado.revisao !== revisao;
  const recarregar = () => setRevisao((atual) => atual + 1);

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <PageHeader titulo="Receitas" subtitulo="Fichas de custo da padaria" onVoltar={onVoltarParaHome}
        acoes={<button type="button" onClick={() => setEditor({ receita: null })}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#09797a] px-3 text-xs font-black text-white transition-all hover:bg-[#075f60] active:scale-95 sm:px-4 sm:text-sm">
          <Plus className="h-4 w-4" aria-hidden="true" /> Nova receita
        </button>} />

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
        <SegmentedTabs<Aba> valor={aba} onChange={(nova) => { setAba(nova); setBusca(''); }}
          opcoes={[
            { id: 'receitas', label: 'Receitas cadastradas', contador: estado.receitas.length },
            { id: 'itens', label: 'Itens usados', contador: itensUsados.length },
          ]} />
        <label className="flex min-h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
          <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)}
            aria-label={aba === 'receitas' ? 'Buscar receitas' : 'Buscar ingredientes'}
            placeholder={aba === 'receitas' ? 'Buscar pelo nome da receita' : 'Buscar ingrediente, código ou receita'}
            className="min-h-11 w-full bg-transparent text-sm" />
        </label>

        {carregando && <p role="status" className="rounded-2xl bg-white p-4 text-sm dark:bg-slate-900">Carregando receitas…</p>}
        {!carregando && estado.erro && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
            <p className="font-bold">Não foi possível carregar as receitas.</p>
            <p className="mt-1">{estado.erro}</p>
            <button type="button" onClick={recarregar} className="mt-2 min-h-11 font-bold underline">Tentar novamente</button>
          </div>
        )}
        {!carregando && !estado.erro && (aba === 'receitas' ? (
          receitasFiltradas.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {receitasFiltradas.map((receita) => <CartaoReceita key={receita.id} receita={receita} onEditar={() => setEditor({ receita })} />)}
            </div>
          ) : <EmptyState icone={<BookOpen className="h-6 w-6" />} titulo={termo ? 'Nenhuma receita encontrada' : 'Nenhuma receita cadastrada'}
              descricao={termo ? undefined : 'Use Nova receita para calcular o custo do primeiro lote.'} />
        ) : (
          itensFiltrados.length ? (
            <div className="grid items-start gap-3 lg:grid-cols-2">
              {itensFiltrados.map((item) => (
                <article key={item.id} className="rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="break-words font-black">{item.nome}</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {item.codigo} · {item.usos.length} {item.usos.length === 1 ? 'receita' : 'receitas'}
                  </p>
                  <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                    {item.usos.map(({ receita, ingrediente }) => (
                      <li key={receita.id}>
                        <button type="button" onClick={() => setEditor({ receita })}
                          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 rounded-lg px-1 py-2 text-left hover:bg-teal-50 dark:hover:bg-slate-800">
                          <span className="min-w-0 break-words text-sm font-semibold text-[#09797a] dark:text-teal-300">{receita.nome}</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {NUMERO.format(ingrediente.quantidade)} {rotuloUnidade(ingrediente.unidade)} por lote
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          ) : <EmptyState icone={<Package className="h-6 w-6" />} titulo={termo ? 'Nenhum ingrediente encontrado' : 'Nenhum ingrediente em uso'}
              descricao={termo ? undefined : 'Os ingredientes aparecem aqui depois que uma receita for salva.'} />
        ))}
      </main>

      {editor && <FormularioReceita receita={editor.receita} onVoltar={() => setEditor(null)} onSalvou={() => {
        setEditor(null);
        recarregar();
        mostrarAviso('Receita salva.', 'sucesso');
      }} />}
    </div>
  );
}
