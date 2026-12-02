import { supabase } from '../../../lib/supabaseClient';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import type { Receita, SalvarReceita } from '../types/receitas.types';

const TAMANHO_PAGINA = 100;

export const receitasService = {
  async listar(signal: AbortSignal): Promise<Receita[]> {
    const receitas: Receita[] = [];
    for (let inicio = 0; ; inicio += TAMANHO_PAGINA) {
      const { data, error } = await supabase.from('receitas')
        .select(`
          id, nome, unidade_final, rendimento, descricao_rendimento, outros_custos, observacoes, revisao, atualizado_em,
          itens:receitas_itens!receitas_itens_receita_fkey(
            produto_id, produto_codigo, produto_nome, ordem, quantidade, unidade, unidade_custo, custo_unitario, custo_na_receita
          )
        `)
        .order('nome').order('id')
        .range(inicio, inicio + TAMANHO_PAGINA - 1)
        .abortSignal(signal)
        .returns<Receita[]>();
      if (error) throw new Error(error.message);
      receitas.push(...data);
      if (data.length < TAMANHO_PAGINA) return receitas;
    }
  },

  async buscarProdutos(ids: string[]) {
    const { data, error } = await supabase.from('produtos')
      .select('id, codprod, descricao, unidade, custoreal')
      .in('id', ids)
      .returns<ProdutoBusca[]>();
    if (error) throw new Error(error.message);
    return data;
  },

  async salvar(receita: SalvarReceita): Promise<string> {
    const { data, error } = await supabase.rpc('salvar_receita', {
      p_id: receita.id,
      p_revisao: receita.revisao,
      p_nome: receita.nome,
      p_unidade_final: receita.unidade_final,
      p_rendimento: receita.rendimento,
      p_descricao_rendimento: receita.descricao_rendimento,
      p_outros_custos: receita.outros_custos,
      p_observacoes: receita.observacoes,
      p_itens: receita.itens,
    });
    if (error) throw new Error(error.message);
    return data as string;
  },
};
