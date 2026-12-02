import { useState } from 'react';
import type { FormEvent } from 'react';
import { Calculator, RefreshCw, Trash2 } from 'lucide-react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { BarraAcaoFixa } from '../../../components/ui/BarraAcaoFixa';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { receitasService } from '../services/receitasService';
import type { Receita, UnidadeFinal } from '../types/receitas.types';
import {
  converterMedida, custoCatalogo, custoIngrediente, moeda, numeroDecimal, opcoesDeMedida,
  resumirCustos, rotuloUnidade, unidadeCadastro, valorParaCampo,
} from '../utils/custosReceita';

interface IngredienteForm {
  produtoId: string;
  codigo: string;
  nome: string;
  quantidade: string;
  unidade: string;
  unidadeCusto: string;
  custo: number | null;
  atualizarCusto: boolean;
}

interface Props {
  receita: Receita | null;
  onVoltar: () => void;
  onSalvou: () => void;
}

const CAMPO = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
const SECAO = 'space-y-4 rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5';

export function FormularioReceita({ receita, onVoltar, onSalvou }: Props) {
  const [nome, setNome] = useState(receita?.nome ?? '');
  const [unidadeFinal, setUnidadeFinal] = useState<UnidadeFinal>(receita?.unidade_final ?? 'UN');
  const [rendimento, setRendimento] = useState(receita ? valorParaCampo(receita.rendimento) : '');
  const [descricaoRendimento, setDescricaoRendimento] = useState(receita?.descricao_rendimento ?? '');
  const [outrosCustos, setOutrosCustos] = useState(receita?.outros_custos ? valorParaCampo(receita.outros_custos) : '');
  const [observacoes, setObservacoes] = useState(receita?.observacoes ?? '');
  const [itens, setItens] = useState<IngredienteForm[]>(() => (receita?.itens ?? [])
    .slice().sort((a, b) => a.ordem - b.ordem).map((item) => ({
      produtoId: item.produto_id, codigo: item.produto_codigo, nome: item.produto_nome,
      quantidade: valorParaCampo(item.quantidade), unidade: item.unidade, unidadeCusto: item.unidade_custo,
      custo: item.custo_unitario, atualizarCusto: false,
    })));
  const [chaveBusca, setChaveBusca] = useState(0);
  const [ocupado, setOcupado] = useState<'salvando' | 'atualizando' | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [alterado, setAlterado] = useState(false);

  const quantidades = itens.map((item) => numeroDecimal(item.quantidade, 6));
  const rend = numeroDecimal(rendimento, unidadeFinal === 'KG' ? 3 : 0);
  const outros = outrosCustos.trim() ? numeroDecimal(outrosCustos, 2) : 0;
  const subtotais = itens.map((item, i) => custoIngrediente(quantidades[i], item.unidade, item.unidadeCusto, item.custo));
  const resumo = resumirCustos(subtotais, outros, rend);

  const voltar = () => {
    if (!ocupado && (!alterado || window.confirm('Sair e descartar as alterações desta receita?'))) onVoltar();
  };

  const adicionar = (produto: ProdutoBusca) => {
    if (itens.some((item) => item.produtoId === produto.id)) {
      setAviso('Este ingrediente já está na receita. Ajuste a quantidade na linha existente.');
      return;
    }
    if (itens.length >= 60) {
      setAviso('Cada receita aceita até 60 ingredientes.');
      return;
    }
    const unidade = unidadeCadastro(produto.unidade);
    setItens((prev) => [...prev, {
      produtoId: produto.id, codigo: produto.codprod, nome: produto.descricao, quantidade: '',
      unidade, unidadeCusto: unidade, custo: custoCatalogo(produto.custoreal), atualizarCusto: true,
    }]);
    setChaveBusca((chave) => chave + 1);
    setAlterado(true);
    setAviso('');
  };

  const editarItem = (id: string, campos: Partial<Pick<IngredienteForm, 'quantidade' | 'unidade'>>) => {
    setItens((prev) => prev.map((item) => item.produtoId === id ? { ...item, ...campos } : item));
  };

  const atualizarCustos = async () => {
    if (!itens.length || ocupado) return;
    setOcupado('atualizando');
    setErro('');
    try {
      const produtos = await receitasService.buscarProdutos(itens.map((item) => item.produtoId));
      const porId = new Map(produtos.map((produto) => [produto.id, produto]));
      if (porId.size !== itens.length) throw new Error('Há ingredientes que não estão mais disponíveis no cadastro.');
      let mudouMedida = false;
      const atualizados = itens.map((item) => {
        const produto = porId.get(item.produtoId);
        if (!produto) return item;
        const base = unidadeCadastro(produto.unidade);
        const compativel = converterMedida(item.unidade, base) !== null;
        mudouMedida ||= !compativel;
        return {
          ...item, nome: produto.descricao, codigo: produto.codprod, unidadeCusto: base,
          quantidade: compativel ? item.quantidade : '', unidade: compativel ? item.unidade : base,
          custo: custoCatalogo(produto.custoreal), atualizarCusto: true,
        };
      });
      setItens(atualizados);
      setAlterado(true);
      setAviso(mudouMedida
        ? 'Custos atualizados. Repreencha a quantidade dos ingredientes cuja unidade de cadastro mudou.'
        : 'Custos atualizados no formulário. Salve para aplicar à receita.');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível atualizar os custos.');
    } finally {
      setOcupado(null);
    }
  };

  const salvar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (ocupado) return;
    setErro('');

    if (!nome.trim() || rend === null || rend <= 0 || rend >= 1000000) {
      setErro(unidadeFinal === 'UN'
        ? 'Informe o nome e um rendimento inteiro maior que zero.'
        : 'Informe o nome e o peso final em kg, com até três casas decimais.');
      return;
    }
    if (outros === null || outros > 999999) {
      setErro('Informe outros custos do lote em reais, com até duas casas decimais e valor de até R$ 999.999.');
      return;
    }
    const ingredientes = itens.flatMap((item, i) => {
      const quantidade = quantidades[i];
      return quantidade !== null && quantidade > 0 && quantidade < 1000000
        ? [{ produto_id: item.produtoId, quantidade, unidade: item.unidade, atualizar_custo: item.atualizarCusto }]
        : [];
    });
    if (ingredientes.length === 0 || ingredientes.length !== itens.length) {
      setErro('Adicione ingredientes e informe uma quantidade válida para cada um, com até seis casas decimais.');
      return;
    }

    setOcupado('salvando');
    try {
      await receitasService.salvar({
        id: receita?.id ?? null, revisao: receita?.revisao ?? null, nome: nome.trim(),
        unidade_final: unidadeFinal, rendimento: rend,
        descricao_rendimento: unidadeFinal === 'UN' ? descricaoRendimento.trim() : '',
        outros_custos: outros, observacoes, itens: ingredientes,
      });
      onSalvou();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar a receita.');
    } finally {
      setOcupado(null);
    }
  };

  return (
    <ModalTelaCheia titulo={receita ? 'Editar receita' : 'Nova receita'} onVoltar={voltar}>
      <form onSubmit={salvar} onChange={() => setAlterado(true)} className="min-h-full flex flex-col">
        <fieldset disabled={ocupado !== null} className="mx-auto w-full max-w-5xl flex-1 space-y-4 p-4 sm:p-6">
          <section className={SECAO}>
            <h2 className="text-base font-black">Produto final e rendimento</h2>
            <label className="block text-sm font-semibold">
              Nome da receita
              <input className={CAMPO} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} required placeholder="Ex.: Bolo de chocolate" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                Como o produto é vendido?
                <select className={CAMPO} value={unidadeFinal} onChange={(e) => setUnidadeFinal(e.target.value === 'KG' ? 'KG' : 'UN')}>
                  <option value="UN">Por unidade</option>
                  <option value="KG">Por quilo</option>
                </select>
              </label>
              <label className="text-sm font-semibold">
                {unidadeFinal === 'KG' ? 'Peso final do lote (kg)' : 'Quantas unidades o lote rende?'}
                <input className={CAMPO} inputMode={unidadeFinal === 'KG' ? 'decimal' : 'numeric'} required
                  placeholder={unidadeFinal === 'KG' ? 'Ex.: 3,5' : 'Ex.: 12'} value={rendimento} onChange={(e) => setRendimento(e.target.value)} />
              </label>
            </div>
            {unidadeFinal === 'UN' && (
              <label className="block text-sm font-semibold">
                Como você chama as unidades? <span className="font-normal text-slate-500">(opcional)</span>
                <input className={CAMPO} value={descricaoRendimento} onChange={(e) => setDescricaoRendimento(e.target.value)} maxLength={48} placeholder="Ex.: fatias, porções ou bolos" />
              </label>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">Use o rendimento pronto para venda, depois de assar, aparar ou porcionar.</p>
          </section>

          <section className={SECAO}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-black">Ingredientes</h2>
              {itens.length > 0 && (
                <button type="button" onClick={() => void atualizarCustos()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-[#09797a] hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-slate-800">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {ocupado === 'atualizando' ? 'Atualizando…' : 'Atualizar custos do cadastro'}
                </button>
              )}
            </div>
            <SeletorProdutoScanner key={chaveBusca} onSelecionarProduto={adicionar}
              tituloCard="Adicionar ingrediente" placeholder="Busque por nome ou código" selecionarAoEnter />
            {aviso && <p role="status" className="text-sm text-teal-800 dark:text-teal-300">{aviso}</p>}
            {itens.length > 0 && (
              <ul className="space-y-2">
                {itens.map((item, i) => (
                  <li key={item.produtoId} className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-bold">{item.nome}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-300">
                          {item.codigo} · {item.custo === null ? 'Custo pendente no cadastro' : `${moeda(item.custo, true)} / ${rotuloUnidade(item.unidadeCusto)}`}
                        </p>
                      </div>
                      <button type="button" aria-label={`Remover ${item.nome}`} onClick={() => {
                        setItens((prev) => prev.filter((linha) => linha.produtoId !== item.produtoId));
                        setAlterado(true);
                      }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-rose-700 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-slate-700">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr]">
                      <label className="text-xs font-semibold">
                        Quantidade
                        <input className={CAMPO} inputMode="decimal" required
                          value={item.quantidade} onChange={(e) => editarItem(item.produtoId, { quantidade: e.target.value })} />
                      </label>
                      <label className="text-xs font-semibold">
                        Medida
                        <select className={CAMPO} value={item.unidade} onChange={(e) => {
                          const nova = e.target.value;
                          const fator = converterMedida(item.unidade, nova);
                          const quantidade = quantidades[i];
                          const convertido = quantidade !== null && fator !== null ? quantidade * fator : null;
                          const aproximado = convertido === null ? null : Number(convertido.toFixed(6));
                          if (convertido !== null && aproximado !== null && Math.abs(convertido - aproximado) > 1e-9) {
                            setAviso('Essa conversão perde precisão. Mantenha a medida original ou informe uma nova quantidade.');
                            return;
                          }
                          editarItem(item.produtoId, {
                            unidade: nova,
                            quantidade: aproximado === null ? '' : valorParaCampo(aproximado),
                          });
                        }}>
                          {opcoesDeMedida(item.unidadeCusto).map((medida) => <option key={medida} value={medida}>{rotuloUnidade(medida)}</option>)}
                        </select>
                      </label>
                      <div className="col-span-2 pt-1 text-right sm:col-span-1 sm:p-2">
                        <p className="text-xs text-slate-500 dark:text-slate-300">Custo na receita</p>
                        <strong>{moeda(subtotais[i] ?? null)}</strong>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">Para produtos cadastrados por pacote, caixa ou unidade, use a fração da embalagem. Ex.: 0,25 para um quarto.</p>
          </section>

          <section className={SECAO}>
            <h2 className="text-base font-black">Custos adicionais e observações</h2>
            <label className="block text-sm font-semibold">
              Outros custos do lote (R$)
              <input className={CAMPO} inputMode="decimal" value={outrosCustos} onChange={(e) => setOutrosCustos(e.target.value)} placeholder="Ex.: embalagem ou energia" />
            </label>
            <label className="block text-sm font-semibold">
              Observações
              <textarea className={`${CAMPO} py-2`} rows={2} maxLength={1000} value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)} placeholder="Ex.: forma utilizada ou perdas do processo" />
            </label>
          </section>

          <section className="rounded-3xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-900 dark:bg-teal-950/50 sm:p-5" aria-live="polite">
            <h2 className="flex items-center gap-2 text-base font-black"><Calculator className="h-5 w-5" aria-hidden="true" />Resumo do custo</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3">
              <div><dt className="text-sm">Custo do lote</dt><dd className="text-lg font-black">{moeda(resumo.total)}</dd></div>
              <div><dt className="text-sm">{unidadeFinal === 'KG' ? 'Custo por kg' : 'Custo por unidade'}</dt>
                <dd className="text-lg font-black text-[#09797a] dark:text-teal-300">{moeda(resumo.porMedida, true)}</dd>
              </div>
            </dl>
            {itens.some((item) => item.custo === null) && (
              <p className="mt-3 text-sm text-amber-900 dark:text-amber-300">Há ingredientes sem custo cadastrado. A ficha pode ser salva, mas o custo final fica pendente.</p>
            )}
          </section>
        </fieldset>
        <BarraAcaoFixa>
          <div className="mx-auto flex w-full max-w-5xl flex-col items-end gap-2">
            {erro && <p role="alert" className="w-full text-sm font-semibold text-rose-700 dark:text-rose-300">{erro}</p>}
            <button type="submit" disabled={ocupado !== null}
              className="min-h-12 w-full rounded-2xl bg-[#09797a] px-5 text-sm font-black text-white transition-all hover:bg-[#075f60] active:scale-95 disabled:opacity-50 sm:w-auto">
              {ocupado === 'salvando' ? 'Salvando…' : 'Salvar receita'}
            </button>
          </div>
        </BarraAcaoFixa>
      </form>
    </ModalTelaCheia>
  );
}
