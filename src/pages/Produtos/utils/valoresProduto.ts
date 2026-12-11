export function calcularMargem(custo: number | null | undefined, venda: number | null | undefined): number | null {
  const precoVenda = Number(venda) || 0;
  if (precoVenda <= 0) return null;
  return ((precoVenda - (Number(custo) || 0)) / precoVenda) * 100;
}

export function lerDecimal(texto: string): number | null {
  const normalizado = texto.trim().replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalizado)) return null;
  const valor = Number(normalizado);
  return Number.isFinite(valor) ? valor : null;
}

export function calcularVendaPorMargem(custo: number | null, margem: number | null): number | null {
  if (custo === null || custo <= 0 || margem === null || margem >= 100) return null;
  const venda = Number((custo / (1 - margem / 100)).toFixed(2));
  return Number.isFinite(venda) && venda > 0 ? venda : null;
}

export function calcularCustoPorMargem(venda: number | null, margem: number | null): number | null {
  if (venda === null || venda <= 0 || margem === null || margem > 100) return null;
  const custo = venda * (1 - margem / 100);
  return Number.isFinite(custo) ? Math.round((custo + custo * Number.EPSILON) * 100) / 100 : null;
}
