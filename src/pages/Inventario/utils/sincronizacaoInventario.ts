import type { AlteracaoItem, ItemInventariado } from '../types/inventario';

export interface MudancasColeta {
  alterados: ItemInventariado[];
  removidos: string[];
}

export function dadosDaAlteracao(item: ItemInventariado): AlteracaoItem {
  return {
    id: item.id, produto_id: item.produto_id, local_captura_id: item.local_captura_id,
    forma_contagem: item.forma_contagem, quantidade_informada: item.quantidade_informada,
    fator_conversao: item.fator_conversao, lote: item.lote, data_validade: item.data_validade
  };
}

export function contagensIguais(a: ItemInventariado | undefined, b: ItemInventariado | undefined) {
  if (a === b) return true;
  return !!a && !!b && (a.quantidade_informada !== null || a.quantidade_contabilizada === b.quantidade_contabilizada) &&
    JSON.stringify(dadosDaAlteracao(a)) === JSON.stringify(dadosDaAlteracao(b));
}

export function compararContagens(base: ItemInventariado[], atual: ItemInventariado[]): MudancasColeta {
  const originais = new Map(base.map(item => [item.id, item]));
  const idsAtuais = new Set(atual.map(item => item.id));
  return {
    alterados: atual.filter(item => !contagensIguais(item, originais.get(item.id))),
    removidos: base.filter(item => !idsAtuais.has(item.id)).map(item => item.id)
  };
}

export function aplicarMudancas(base: ItemInventariado[], { alterados, removidos }: MudancasColeta) {
  const alteracoes = new Map(alterados.map(item => [item.id, item]));
  const removidosSet = new Set(removidos);
  const originais = new Set(base.map(item => item.id));
  return [
    ...base.filter(item => !removidosSet.has(item.id)).map(item => alteracoes.get(item.id) ?? item),
    ...alterados.filter(item => !originais.has(item.id))
  ];
}

export function conciliarContagens(base: ItemInventariado[], remoto: ItemInventariado[], mudancas: MudancasColeta) {
  const antes = new Map(base.map(item => [item.id, item]));
  const agora = new Map(remoto.map(item => [item.id, item]));
  const conflitos = new Set<string>();
  const alterados = mudancas.alterados.filter(item => {
    const servidor = agora.get(item.id);
    if (contagensIguais(item, servidor)) return false;
    if (!contagensIguais(antes.get(item.id), servidor)) conflitos.add(item.id);
    return true;
  });
  const removidos = mudancas.removidos.filter(id => {
    const servidor = agora.get(id);
    if (!servidor) return false;
    if (!contagensIguais(antes.get(id), servidor)) conflitos.add(id);
    return true;
  });
  return { alterados, removidos, conflitos };
}
