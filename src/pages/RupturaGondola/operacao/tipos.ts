import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';

export interface Endereco {
  id: string; loja: string; codigo: string; area: string; ambiente: 'venda' | 'deposito';
  tipo: string; corredor: string | null; lado: string | null; estrutura: string;
  posicao: string | null; referencia: string | null; ativo: boolean;
}

export interface MixItem {
  endereco_id: string; produto_id: string; ordem: number; minimo: number | null;
  exposicao: 'principal' | 'extra'; inicio: string | null; fim: string | null; ativo: boolean;
  produtos: ProdutoBusca | null;
}

export interface Ronda {
  id: string; endereco_id: string; loja: string; endereco_codigo: string; endereco_area: string;
  criado_em: string; concluido_em: string | null;
}

export type Resultado = 'disponivel' | 'baixo' | 'vazio' | 'fora_local' | 'fora_mix';
export interface Checagem {
  ronda_id: string; produto_id: string; codigo: string; descricao: string; unidade: string | null;
  esperado: boolean; ordem: number; minimo: number | null; exposicao: string | null;
  resultado: Resultado | null; quantidade: number | null; verificado_em: string | null;
}

export type Estado = 'aberta' | 'tratamento' | 'reposicao' | 'divergencia' | 'abastecimento' | 'verificacao' | 'resolvida' | 'retirada';
export interface Ocorrencia {
  id: string; endereco_id: string; produto_id: string; loja: string; tipo: Exclude<Resultado, 'disponivel'>;
  estado: Estado; prioridade: 'normal' | 'alta' | 'urgente'; responsavel: string | null; prazo: string | null;
  saldo_erp: number | null; referencia_erp: string | null; deteccao_em: string; ultima_observacao_em: string; encerrado_em: string | null;
  revisao: number; produtos: ProdutoBusca | null;
}

export interface Evento {
  id: number; autor: string; criado_em: string; acao: string; detalhe: string | null;
  local_verificado: string | null; quantidade: number | null;
}

export interface PosicaoEstoque {
  id: string; loja: string; referencia: string; arquivo: string; total_esperado: number;
  publicado_em: string;
}

export interface SaldoImportacao { codigo: string; local: string; saldo: number }
export interface SaldoEstoque { produto_id: string; local: string; saldo: number }
