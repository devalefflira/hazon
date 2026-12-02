export type UnidadeFinal = 'KG' | 'UN';

export interface ReceitaItem {
  produto_id: string;
  produto_codigo: string;
  produto_nome: string;
  ordem: number;
  quantidade: number;
  unidade: string;
  unidade_custo: string;
  custo_unitario: number | null;
  custo_na_receita: number | null;
}

export interface Receita {
  id: string;
  nome: string;
  unidade_final: UnidadeFinal;
  rendimento: number;
  descricao_rendimento: string;
  outros_custos: number;
  observacoes: string;
  revisao: number;
  atualizado_em: string;
  itens: ReceitaItem[];
}

export type SalvarReceita = Omit<Receita, 'atualizado_em' | 'id' | 'revisao' | 'itens'> & {
  id: string | null;
  revisao: number | null;
  itens: (Pick<ReceitaItem, 'produto_id' | 'quantidade' | 'unidade'> & { atualizar_custo: boolean })[];
};
