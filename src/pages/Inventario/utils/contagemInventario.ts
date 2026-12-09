import type { FormaContagem, ItemInventariado } from '../types/inventario';
import { normalizarChaveEscopo } from './escopoInventario';

const ordem = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
export const numeroColeta = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 12 });
export const valorEstoque = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const custoUnitario = new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 6
});

export const dataBrasileira = (data: string) => data.split('-').reverse().join('/');
export function horaLocal(data: string, hora: string) {
  const registro = new Date(`${data}T${hora.slice(0, 8)}Z`);
  return Number.isNaN(registro.getTime()) ? '—' : registro.toLocaleTimeString('pt-BR', {
    timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit'
  });
}

export function lerQuantidade(texto: string) {
  const valor = texto.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(valor) ? Number(valor) : NaN;
}

export function converterQuantidade(forma: FormaContagem, quantidade: string, fator: string) {
  const qtd = lerQuantidade(quantidade);
  const multiplicador = forma === 'Unidade' ? 1 : lerQuantidade(fator);
  if (!(qtd > 0 && qtd < 1e15 && multiplicador > 0 && multiplicador < 1e15)) return null;
  return Number((qtd * multiplicador).toPrecision(15));
}

export function mesmoRegistro(a: ItemInventariado, b: ItemInventariado) {
  return a.produto_id === b.produto_id && a.local_captura_id === b.local_captura_id
    && normalizarChaveEscopo(a.lote) === normalizarChaveEscopo(b.lote) && a.data_validade === b.data_validade;
}

export function custoDoItem(item: ItemInventariado) {
  return item.custo_unitario_contagem ?? item.produtos?.custoreal ?? null;
}

export function resumirItens(itens: ItemInventariado[]) {
  return itens.reduce((resumo, item) => {
    const custo = custoDoItem(item);
    if (custo === null) resumo.semCusto++;
    else {
      resumo.total += item.quantidade_contabilizada * custo;
      if (item.custo_unitario_contagem === null) resumo.comCustoAtual++;
    }
    const unidade = item.produtos?.unidade?.trim().toUpperCase() || 'UN';
    resumo.quantidades.set(unidade, (resumo.quantidades.get(unidade) ?? 0) + item.quantidade_contabilizada);
    return resumo;
  }, { total: 0, semCusto: 0, comCustoAtual: 0, quantidades: new Map<string, number>() });
}

export function descreverQuantidades(quantidades: Map<string, number>) {
  return [...quantidades].sort(([a], [b]) => ordem.compare(a, b))
    .map(([unidade, qtd]) => `${numeroColeta.format(qtd)} ${unidade}`).join(' · ') || '0';
}

export function caminhoProduto(item: ItemInventariado) {
  return [
    item.produtos?.departamento?.trim() || 'Sem departamento',
    item.produtos?.secao?.trim() || 'Sem seção',
    item.produtos?.categoria?.trim() || 'Sem categoria'
  ] as const;
}

export function agruparItens<T extends ItemInventariado>(itens: T[]) {
  const grupos = new Map<string, { caminho: ReturnType<typeof caminhoProduto>; itens: T[] }>();
  const ordenados = [...itens].sort((a, b) => ordem.compare(a.produtos?.descricao ?? '', b.produtos?.descricao ?? '')
    || ordem.compare(a.locais_captura?.nome ?? '', b.locais_captura?.nome ?? '')
    || ordem.compare(a.lote ?? '', b.lote ?? ''));
  for (const item of ordenados) {
    const caminho = caminhoProduto(item);
    const chave = JSON.stringify(caminho.map(normalizarChaveEscopo));
    const grupo = grupos.get(chave) ?? { caminho, itens: [] };
    grupo.itens.push(item);
    grupos.set(chave, grupo);
  }
  return [...grupos.entries()].sort(([, a], [, b]) => ordem.compare(a.caminho[0], b.caminho[0])
    || ordem.compare(a.caminho[1], b.caminho[1]) || ordem.compare(a.caminho[2], b.caminho[2]));
}

export function mensagemErro(erro: unknown) {
  if (erro && typeof erro === 'object' && 'message' in erro && typeof erro.message === 'string') {
    if ('code' in erro && ['42703', 'PGRST202', 'PGRST204'].includes(String(erro.code))) {
      return 'Aplique a migração de Inventário no Supabase antes de usar este fluxo.';
    }
    return erro.message;
  }
  return 'Não foi possível concluir a operação. Tente novamente.';
}
