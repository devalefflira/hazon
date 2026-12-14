import type { Agendamento, AgendamentoPosicionado, EventoDoca, StatusDoca } from '../types';

export const STATUS_DOCA: Record<StatusDoca, string> = {
  fila: 'Fila', andamento: 'Em andamento', pausado: 'Pausado', finalizado: 'Finalizado', cancelado: 'Cancelado'
};

export const ACOES_DOCA: Record<EventoDoca['acao'], string> = {
  agendar: 'Agendamento criado', mover: 'Alteração de ordem', iniciar: 'Início', pausar: 'Pausa',
  retomar: 'Retomada', finalizar: 'Finalização', cancelar: 'Cancelamento'
};

const fuso = 'America/Fortaleza';
const formatoDataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: fuso, dateStyle: 'short', timeStyle: 'short'
});

export function hojeNaDoca() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, dateStyle: 'short' }).format(new Date());
}

export function dataDoca(data: string) {
  return data.slice(0, 10).split('-').reverse().join('/');
}

export function chegadaDoca(chegada: string) {
  return `${dataDoca(chegada)} às ${chegada.slice(11, 16)}`;
}

export function registroDoca(instante: string) {
  return formatoDataHora.format(new Date(instante));
}

export function numeroDoca(numero: number) {
  return `REC-${String(numero).padStart(5, '0')}`;
}

export function normalizarCnpj(cnpj: string) {
  return cnpj.toUpperCase().replace(/[./\s-]/g, '');
}

export function formatarCnpj(cnpj: string) {
  return cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
}

export function ordenarAgendamentos(dados: Agendamento[]): AgendamentoPosicionado[] {
  const fila = dados.filter(item => item.status === 'fila').sort((a, b) =>
    a.chegada_prevista.slice(0, 10).localeCompare(b.chegada_prevista.slice(0, 10))
    || a.ordem_fila - b.ordem_fila
    || a.criado_em.localeCompare(b.criado_em) || a.id.localeCompare(b.id)
  );
  const posicoes = new Map<string, number>();
  const porDia = new Map<string, number>();
  for (const item of fila) {
    const dia = item.chegada_prevista.slice(0, 10);
    const posicao = (porDia.get(dia) ?? 0) + 1;
    porDia.set(dia, posicao);
    posicoes.set(item.id, posicao);
  }

  const demais = dados.filter(item => item.status !== 'fila').sort((a, b) =>
    b.chegada_prevista.localeCompare(a.chegada_prevista) || a.id.localeCompare(b.id)
  );
  return [...fila, ...demais].map(item => ({ ...item, posicao: posicoes.get(item.id) ?? null }));
}

const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function filtrarDoca(dados: AgendamentoPosicionado[], texto: string) {
  const termo = normalizar(texto.trim());
  if (!termo) return dados;
  const termoCnpj = normalizarCnpj(termo);
  return dados.filter(item =>
    [numeroDoca(item.numero), item.razao_social, item.numero_nota, item.placa, item.motorista].some(valor =>
      valor && normalizar(valor).includes(termo)
    ) || (!!termoCnpj && item.cnpj.includes(termoCnpj))
  );
}

export function mensagemDoca(erro: unknown) {
  return erro && typeof erro === 'object' && 'message' in erro && typeof erro.message === 'string'
    ? erro.message : 'Não foi possível concluir a operação.';
}

export const COLUNAS_MURAL = ['Ordem', 'Chegada prevista', 'Agendamento', 'Fornecedor', 'Situação'];

export function linhaMural(item: AgendamentoPosicionado) {
  return [item.posicao === null ? '—' : String(item.posicao), chegadaDoca(item.chegada_prevista),
    numeroDoca(item.numero), item.razao_social, STATUS_DOCA[item.status]];
}

