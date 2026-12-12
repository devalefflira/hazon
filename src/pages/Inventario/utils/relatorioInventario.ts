import type { InventarioAtivo, ItemInventariado, LocalCaptura, TipoColeta } from '../types/inventario';
import { custoDoItem, dataBrasileira, numeroColeta, valorEstoque } from './contagemInventario';

export type GrupoLocal = 'gondola' | 'deposito';
export type RecorteLocal = GrupoLocal | 'ambos';
export type FormatoRelatorio = 'inventario' | 'agregado';

export interface FiltrosRelatorioInventario {
  inicio: string;
  fim: string;
  formato: FormatoRelatorio;
  local: RecorteLocal;
  escopo: TipoColeta | 'todos';
  inventarioId: string;
}

export type ColetaRelatorio = Pick<InventarioAtivo, 'id' | 'codigo_customizado' | 'data_registro'
  | 'tipo_coleta' | 'departamento' | 'secao'>;

export interface ItemRelatorioInventario extends ItemInventariado {
  inventarios: ColetaRelatorio;
}

export interface LinhaRelatorioInventario {
  id: string;
  coleta?: ColetaRelatorio;
  nome: string;
  codigo: string;
  ean: string;
  quantidade: number;
  unidade: string;
  local?: string;
  lote?: string | null;
  validade?: string | null;
  valor: number;
  semCusto: number;
}

export const rotulosLocal: Record<RecorteLocal, string> = {
  gondola: 'Gôndola',
  deposito: 'Depósito',
  ambos: 'Gôndola e depósito'
};

const ordem = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function tipoDaColeta(coleta: ColetaRelatorio): TipoColeta {
  return coleta.tipo_coleta ?? (coleta.departamento && coleta.secao ? 'Departamentalizada' : 'Geral');
}

export function sugerirGrupoLocal(nome: string): GrupoLocal | '' {
  const palavras = nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]+/g) ?? [];
  if (palavras.some(palavra => /^(depositos?|estoques?|almoxarifados?)$/.test(palavra))) return 'deposito';
  if (palavras.some(palavra => /^(gondolas?|ponta|pontas|paletes?|pallets?|exposicao|loja)$/.test(palavra))) return 'gondola';
  return '';
}

export function locaisDoRecorte(
  locais: LocalCaptura[], grupos: Record<string, GrupoLocal | ''>, recorte: RecorteLocal
): LocalCaptura[] {
  return locais.filter(local => {
    const grupo = grupos[local.id] ?? sugerirGrupoLocal(local.nome);
    return grupo && (recorte === 'ambos' || grupo === recorte);
  });
}

export function montarLinhasRelatorio(itens: ItemRelatorioInventario[], formato: FormatoRelatorio) {
  const porChave = new Map<string, LinhaRelatorioInventario>();
  for (const item of itens) {
    const agregado = formato === 'agregado';
    const chave = agregado ? item.produto_id : item.id;
    const existente = porChave.get(chave);
    const custo = custoDoItem(item);
    const valor = custo === null ? 0 : item.quantidade_contabilizada * custo;
    if (existente) {
      existente.quantidade += item.quantidade_contabilizada;
      existente.valor += valor;
      existente.semCusto += Number(custo === null);
    } else {
      porChave.set(chave, {
        id: chave,
        coleta: agregado ? undefined : item.inventarios,
        nome: item.produtos?.descricao ?? 'Produto indisponível',
        codigo: item.produtos?.codprod ?? item.produto_id,
        ean: item.produtos?.codbarra ?? '',
        unidade: item.produtos?.unidade?.trim().toUpperCase() || 'UN',
        quantidade: item.quantidade_contabilizada,
        local: agregado ? undefined : item.locais_captura?.nome ?? 'Local indisponível',
        lote: agregado ? undefined : item.lote,
        validade: agregado ? undefined : item.data_validade,
        valor,
        semCusto: Number(custo === null),
      });
    }
  }
  return [...porChave.values()].sort((a, b) =>
    (b.coleta?.data_registro ?? '').localeCompare(a.coleta?.data_registro ?? '')
    || ordem.compare(a.coleta?.codigo_customizado ?? '', b.coleta?.codigo_customizado ?? '')
    || ordem.compare(a.nome, b.nome) || ordem.compare(a.codigo, b.codigo)
    || ordem.compare(a.local ?? '', b.local ?? '') || ordem.compare(a.lote ?? '', b.lote ?? '')
  );
}

export function formatarQuantidadeRelatorio(linha: LinhaRelatorioInventario) {
  return `${numeroColeta.format(linha.quantidade)} ${linha.unidade}`;
}

export function colunasRelatorio(formato: FormatoRelatorio) {
  return formato === 'agregado'
    ? ['Produto', 'Cód. / EAN', 'Quantidade', 'Valor a custo']
    : ['Inventário', 'Produto', 'Cód. / EAN', 'Local', 'Lote / validade', 'Quantidade', 'Valor a custo'];
}

export function celulasRelatorio(linha: LinhaRelatorioInventario) {
  const dadosProduto = [linha.nome, [linha.codigo, linha.ean].filter(Boolean).join(' / ')];
  const totais = [
    formatarQuantidadeRelatorio(linha),
    `${valorEstoque.format(linha.valor)}${linha.semCusto ? ' (parcial)' : ''}`
  ];
  return linha.coleta
    ? [
        `${linha.coleta.codigo_customizado} · ${dataBrasileira(linha.coleta.data_registro)}`, ...dadosProduto, linha.local ?? '—',
        [linha.lote, linha.validade && dataBrasileira(linha.validade)].filter(Boolean).join(' / ') || '—', ...totais
      ]
    : [...dadosProduto, ...totais];
}
