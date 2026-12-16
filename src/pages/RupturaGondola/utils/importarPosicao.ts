import type { SheetData } from 'read-excel-file/browser';
import type { SaldoImportacao } from '../operacao/tipos';

export interface ColunasEstoque { cabecalho: number; codigo: number; saldo: number; local: number }

const normalizar = (valor: unknown) => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

function lerSaldo(valor: unknown): number {
  if (typeof valor === 'number') return valor;
  if (typeof valor !== 'string') return NaN;
  const limpo = valor.trim().replace(/\s/g,'');
  const normalizado = limpo.includes(',') ? limpo.replaceAll('.', '').replace(',', '.') : limpo;
  return /^-?\d+(\.\d+)?$/.test(normalizado) ? Number(normalizado) : NaN;
}

export function sugerirColunas(linhas: SheetData): ColunasEstoque {
  for (let cabecalho = 0; cabecalho < Math.min(30, linhas.length); cabecalho++) {
    const textos = linhas[cabecalho].map(normalizar);
    const codigo = textos.findIndex(t => /^(CODPROD|COD PROD|CODIGO|CODIGO (DO )?PRODUTO|COD(IGO)? ITEM|SKU|COD PRODUTO)$/.test(t));
    const saldo = textos.findIndex(t => /^(SALDO|ESTOQUE|SALDO (ATUAL|ESTOQUE|DISPONIVEL|FISICO)|ESTOQUE (ATUAL|DISPONIVEL|FISICO)|QT ESTOQUE|QTESTOQUE|QTD ESTOQUE|QTDE ESTOQUE)$/.test(t));
    if (codigo >= 0 && saldo >= 0) {
      return { cabecalho, codigo, saldo, local: textos.findIndex(t => /^(LOCAL|DEPOSITO|ALMOXARIFADO)$/.test(t)) };
    }
  }
  return { cabecalho: 0, codigo: -1, saldo: -1, local: -1 };
}

export function lerPosicao(linhas: SheetData, colunas: ColunasEstoque) {
  const valores: SaldoImportacao[] = [];
  const problemas: string[] = [];
  const chaves = new Set<string>();
  if (colunas.codigo < 0 || colunas.saldo < 0 || colunas.codigo === colunas.saldo
    || colunas.local === colunas.codigo || colunas.local === colunas.saldo) {
    throw new Error('Selecione colunas diferentes para código, saldo e local.');
  }
  for (const [i, linha] of linhas.entries()) {
    if (i <= colunas.cabecalho || linha.every(valor => valor === null || valor === '')) continue;
    const bruto = linha[colunas.codigo];
    const codigo = typeof bruto === 'string' || (typeof bruto === 'number' && Number.isSafeInteger(bruto)) ? String(bruto).trim() : '';
    const saldo = lerSaldo(linha[colunas.saldo]);
    const local = colunas.local < 0 ? '' : String(linha[colunas.local] ?? '').trim().toUpperCase();
    const chave = JSON.stringify([codigo, local]);
    if (!codigo || !Number.isFinite(saldo) || Math.abs(saldo) >= 1e12) problemas.push(`Linha ${i + 1}: código ou saldo inválido.`);
    else if (chaves.has(chave)) problemas.push(`Linha ${i + 1}: código ${codigo} repetido no mesmo local.`);
    else {
      chaves.add(chave);
      valores.push({ codigo, local, saldo });
    }
  }
  const totais = new Set(valores.filter(item => !item.local).map(item => item.codigo));
  const misturados = new Set(valores.filter(item => item.local && totais.has(item.codigo)).map(item => item.codigo));
  for (const codigo of misturados) problemas.push(`Código ${codigo}: há saldo total e saldo por local para o mesmo produto.`);
  return { valores, problemas };
}
