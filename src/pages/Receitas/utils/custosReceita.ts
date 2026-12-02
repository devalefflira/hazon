const UNIDADES: Record<string, string> = {
  KILO: 'KG', QUILO: 'KG', K: 'KG', KGS: 'KG',
  GR: 'G', GRAMA: 'G', LT: 'L', LITRO: 'L',
  UNID: 'UN', UNIDADE: 'UN', UND: 'UN',
};

const MEDIDAS: Record<string, { grupo: string; escala: number }> = {
  KG: { grupo: 'massa', escala: 1000 },
  G: { grupo: 'massa', escala: 1 },
  L: { grupo: 'volume', escala: 1000 },
  ML: { grupo: 'volume', escala: 1 },
};

const ROTULOS: Record<string, string> = { KG: 'kg', G: 'g', L: 'L', ML: 'mL', UN: 'un.' };

export function unidadeCadastro(unidade?: string | null) {
  const chave = unidade?.trim().toUpperCase() || 'UN';
  return UNIDADES[chave] ?? chave;
}

export const rotuloUnidade = (unidade: string) => ROTULOS[unidade] ?? unidade;

export function converterMedida(origem: string, destino: string): number | null {
  if (origem === destino) return 1;
  const a = MEDIDAS[origem];
  const b = MEDIDAS[destino];
  return a && b && a.grupo === b.grupo ? a.escala / b.escala : null;
}

export function opcoesDeMedida(unidade: string) {
  const alternativas = Object.keys(MEDIDAS).filter((opcao) => opcao !== unidade && converterMedida(opcao, unidade) !== null);
  return [unidade, ...alternativas];
}

export function numeroDecimal(valor: string, casas: number): number | null {
  const limpo = valor.trim().replace(',', '.');
  const partes = limpo.split('.');
  if (!/^\d+(\.\d+)?$/.test(limpo) || (partes[1]?.length ?? 0) > casas) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : null;
}

export function custoCatalogo(custo?: number | null) {
  const numero = Number(custo);
  return numero > 0 && numero < 1000000 ? numero : null;
}

export function custoIngrediente(quantidade: number | null, unidade: string, base: string, custo: number | null) {
  const fator = converterMedida(unidade, base);
  if (quantidade === null || quantidade <= 0 || fator === null || custo === null) return null;
  const valor = quantidade * fator * custo;
  return Math.round((valor + Number.EPSILON * valor) * 100) / 100;
}

export function resumirCustos(subtotais: (number | null)[], outros: number | null, rendimento: number | null) {
  const pendentes = subtotais.filter((valor) => valor === null).length;
  if (subtotais.length === 0 || pendentes || outros === null) {
    return { pendentes, total: null, porMedida: null };
  }
  const centavos = subtotais.reduce<number>((soma, valor) => soma + Math.round((valor ?? 0) * 100), Math.round(outros * 100));
  const total = centavos / 100;
  return { pendentes, total, porMedida: rendimento !== null && rendimento > 0 ? total / rendimento : null };
}

const REAL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const REAL_UNITARIO = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 });
export const moeda = (valor: number | null, unitario = false) =>
  valor === null ? '—' : (unitario ? REAL_UNITARIO : REAL).format(valor);
export const valorParaCampo = (valor: number) => String(valor).replace('.', ',');
