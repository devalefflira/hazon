import type { Checagem, Endereco, MixItem, Ocorrencia } from '../operacao/tipos';

export function indicadoresOsa(
  checagens: Checagem[], ocorrencias: Ocorrencia[], mix: MixItem[], enderecos: Endereco[], dia: string
) {
  const esperadas = checagens.filter(item => item.esperado);
  const conferidas = esperadas.filter(item => item.resultado);
  const faltas = conferidas.filter(item => item.resultado === 'vazio' || item.resultado === 'fora_local').length;
  const enderecosVenda = new Set(enderecos.filter(item => item.ativo && item.ambiente === 'venda').map(item => item.id));
  const resolvidas = ocorrencias.filter(item => item.estado === 'resolvida' && item.encerrado_em);
  const vencidas = ocorrencias.filter(item => !item.encerrado_em && item.prazo && Date.parse(item.prazo) < Date.now()).length;
  const tempoMedio = resolvidas.length
    ? resolvidas.reduce((soma, item) => soma + Date.parse(item.encerrado_em ?? '') - Date.parse(item.deteccao_em), 0) / resolvidas.length / 60000
    : null;
  const ultimos = new Map<string, string>();
  let reincidencias = 0;
  for (const item of [...ocorrencias].sort((a,b) => a.deteccao_em.localeCompare(b.deteccao_em))) {
    const chave = `${item.endereco_id}:${item.produto_id}`;
    const anterior = ultimos.get(chave);
    if (anterior && anterior <= item.deteccao_em) reincidencias++;
    if (item.estado === 'resolvida' && item.encerrado_em) ultimos.set(chave,item.encerrado_em);
  }
  const mixAtivo = mix.filter(item => enderecosVenda.has(item.endereco_id) && item.ativo
    && (!item.inicio || item.inicio <= dia) && (!item.fim || item.fim >= dia));
  return { esperadas: esperadas.length, conferidas: conferidas.length, faltas, vencidas, tempoMedio, reincidencias, mixAtivo };
}
