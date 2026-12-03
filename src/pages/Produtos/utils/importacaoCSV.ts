import type { CriarProdutoPayload } from '../types/produtos.types';

const COLUNAS = ['CODPROD', 'DESCRICAO', 'CODBARRA', 'UNIDADE', 'CUSTOREAL', 'PVENDA', 'DEPARTAMENTO', 'SECAO', 'CATEGORIA'];
type Registro = { linha: number; campos: string[]; aspasInvalidas: boolean };
export type PendenciaProduto = { linha: number; codigo: string; motivo: string };

function lerRegistros(texto: string, delimitador: string): Registro[] {
  const registros: Registro[] = [];
  let campos: string[] = [];
  let campo = '';
  let modo: 'normal' | 'entre_aspas' | 'fechado' = 'normal';
  let aspasInvalidas = false;
  let linha = 1;
  let inicio = 1;
  const fecharCampo = () => {
    campos.push(campo.trim());
    campo = '';
    modo = 'normal';
  };
  const fecharRegistro = () => {
    fecharCampo();
    if (aspasInvalidas || campos.some(Boolean)) registros.push({ linha: inicio, campos, aspasInvalidas });
    campos = [];
    aspasInvalidas = false;
  };

  for (let i = 0; i < texto.length; i++) {
    const char = texto[i];
    if (char === '\r' || char === '\n') {
      if (char === '\r' && texto[i + 1] === '\n') i++;
      if (modo === 'entre_aspas') campo += '\n';
      else fecharRegistro();
      linha++;
      if (modo !== 'entre_aspas') inicio = linha;
    } else if (modo === 'entre_aspas') {
      if (char !== '"') campo += char;
      else if (texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else {
        modo = 'fechado';
      }
    } else if (char === delimitador) {
      fecharCampo();
    } else if (char === '"' && modo === 'normal' && !campo.trim()) {
      campo = '';
      modo = 'entre_aspas';
    } else if (modo === 'fechado') {
      if (char.trim()) aspasInvalidas = true;
    } else {
      if (char === '"') aspasInvalidas = true;
      campo += char;
    }
  }

  if (modo === 'entre_aspas') aspasInvalidas = true;
  fecharRegistro();
  return registros;
}

function moedaCSV(valor: string): number | undefined {
  if (!valor) return undefined;
  const limpo = valor.replace(/^R\$\s*/i, '').trim();
  const normalizado = /^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(limpo)
    ? limpo.replaceAll('.', '').replace(',', '.')
    : limpo.replace(',', '.');
  return /^[+-]?\d+(\.\d+)?$/.test(normalizado) ? Number(normalizado) : NaN;
}

function normalizarCabecalho(valor: string) {
  return valor.trim().toUpperCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll(/[^A-Z]/g, '');
}

export function interpretarProdutosCSV(conteudo: string) {
  const texto = conteudo.replace(/^\uFEFF/, '');
  const primeiraLinha = texto.trimStart().split(/\r\n|\r|\n/, 1)[0] ?? '';
  const [separador] = [',', ';', '\t'].sort((a, b) =>
    (lerRegistros(primeiraLinha, b)[0]?.campos.length ?? 0) - (lerRegistros(primeiraLinha, a)[0]?.campos.length ?? 0));
  const registros = lerRegistros(texto, separador);
  if (!registros.length) throw new Error('O arquivo está vazio.');

  const cabecalho = registros[0].campos.map(normalizarCabecalho);
  const temCabecalho = cabecalho.includes('CODPROD') || cabecalho.includes('DESCRICAO');
  if (temCabecalho && (!cabecalho.includes('CODPROD') || !cabecalho.includes('DESCRICAO'))) {
    throw new Error('O cabeçalho deve conter CODPROD e DESCRICAO.');
  }
  const layout = temCabecalho ? cabecalho : COLUNAS;
  const indices = COLUNAS.map((coluna) => layout.indexOf(coluna));
  const linhas = temCabecalho ? registros.slice(1) : registros;
  const candidatos: { linha: number; codigo: string; produto: CriarProdutoPayload }[] = [];
  const pendencias: PendenciaProduto[] = [];
  const ocorrencias = new Map<string, number>();

  for (const { linha, campos, aspasInvalidas } of linhas) {
    const [codigo, descricao, codbarra, unidade, custo, venda, departamento, secao, categoria] =
      indices.map((indice) => campos[indice] ?? '');
    if (codigo) ocorrencias.set(codigo, (ocorrencias.get(codigo) ?? 0) + 1);
    const custoreal = moedaCSV(custo);
    const pvenda = moedaCSV(venda);
    const camposSemColuna = campos.some((campo, i) => campo && !layout[i]);
    let motivo = '';
    if (aspasInvalidas || camposSemColuna) motivo = 'Colunas deslocadas ou aspas inválidas. Revise os campos com vírgulas.';
    else if (!codigo || !descricao) motivo = 'Código e descrição são obrigatórios.';
    else if (unidade && !/^\p{L}[\p{L}\p{N} ._-]{0,14}$/u.test(unidade)) motivo = 'Unidade inválida ou deslocada.';
    else if (codbarra && /\s/.test(codbarra)) motivo = 'Código de barras inválido ou deslocado.';
    else if ([custoreal, pvenda].some((valor) => valor !== undefined && !Number.isFinite(valor))) {
      motivo = 'Custo ou preço de venda inválido.';
    }
    if (motivo) pendencias.push({ linha, codigo, motivo });
    else candidatos.push({
      linha, codigo,
      produto: { codprod: codigo, descricao, codbarra, unidade, custoreal, pvenda, departamento, secao, categoria },
    });
  }

  const produtos = candidatos.flatMap(({ linha, codigo, produto }) => {
    if ((ocorrencias.get(codigo) ?? 0) < 2) return [produto];
    pendencias.push({ linha, codigo, motivo: 'Código repetido no arquivo. Mantenha apenas uma linha por produto.' });
    return [];
  });
  pendencias.sort((a, b) => a.linha - b.linha);
  return { produtos, pendencias };
}
