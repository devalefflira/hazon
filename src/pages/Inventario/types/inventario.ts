import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';

export interface LocalCaptura {
  id: string;
  nome: string;
}

export interface EscopoInventario {
  departamento: string;
  secao: string;
  categoria: string | null;
}

export type TipoColeta = 'Geral' | 'Departamentalizada';

export const FORMAS_CONTAGEM = ['Unidade', 'Caixa', 'Fardo', 'Saco', 'Pacote'] as const;
export type FormaContagem = typeof FORMAS_CONTAGEM[number];

export interface InventarioAtivo {
  id: string;
  codigo_customizado: string;
  status: string | null;
  data_registro: string;
  hora_registro: string;
  usuario_id: string;
  usuarios: { nome: string } | null;
  tipo_coleta: TipoColeta | null;
  local_padrao_id: string | null;
  versao_contagem: number;
  departamento: string | null;
  secao: string | null;
  categoria: string | null;
}

export interface InventarioHistorico extends InventarioAtivo {
  inventario_itens: Pick<ItemInventariado, 'local_captura_id'>[];
}

export interface DadosContagem {
  id: string;
  produto_id: string;
  local_captura_id: string;
  quantidade_contabilizada: number;
  forma_contagem: FormaContagem;
  quantidade_informada: number | null;
  fator_conversao: number | null;
  lote: string | null;
  data_validade: string | null;
}

export interface ItemInventariado extends DadosContagem {
  produtos: ProdutoBusca | null;
  locais_captura: LocalCaptura | null;
  custo_unitario_contagem: number | null;
}

export type AlteracaoItem = Pick<DadosContagem, 'id' | 'produto_id' | 'local_captura_id' | 'forma_contagem'
  | 'quantidade_informada' | 'fator_conversao' | 'lote' | 'data_validade'>;

export interface PresencaInventario {
  usuario_id: string;
  nome: string;
  inventario_id: string | null;
  codigo_coleta: string | null;
}

export interface ProdutoInventariado {
  produto_id: string;
  descricao: string;
  codprod: string | null;
  codbarra: string | null;
  locais: {
    id: string | null;
    nome: string;
    dia: string | null;
    codigo_coleta: string | null;
    data_da_coleta: boolean;
  }[];
}

export interface ContagemAnterior {
  codigo_coleta: string;
  contado_em: string | null;
  dia_coleta: string | null;
  operador: string | null;
  responsavel: string | null;
}
