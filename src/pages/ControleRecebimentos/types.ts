export type StatusDoca = 'fila' | 'andamento' | 'pausado' | 'finalizado' | 'cancelado';
export type AbaDoca = 'fila' | 'andamento' | 'finalizado' | 'cancelado' | 'relatorio';
export type AcaoDoca = 'mover' | 'iniciar' | 'pausar' | 'retomar' | 'finalizar' | 'cancelar';

export const MOTIVOS_FILA = ['Mercadoria de Urgência', 'Ordem de Superior', 'Comum Acordo Demais Motoristas', 'Outros'] as const;

export interface DadosAgendamento {
  cnpj: string;
  razao_social: string;
  numero_nota: string;
  emissao_nota: string;
  placa: string;
  motorista: string;
  chegada_prevista: string;
}

export interface Agendamento extends Omit<DadosAgendamento, 'placa' | 'motorista'> {
  placa: string | null;
  motorista: string | null;
  id: string;
  numero: number;
  responsavel: string;
  criado_em: string;
  ordem_fila: number;
  status: StatusDoca;
  revisao: number;
  iniciado_em: string | null;
  encerrado_em: string | null;
  motivo_status: string | null;
}

export interface AgendamentoPosicionado extends Agendamento {
  posicao: number | null;
}

export interface EventoDoca {
  id: string;
  criado_em: string;
  responsavel: string;
  acao: AcaoDoca | 'agendar';
  motivo: string | null;
  posicao_anterior: number | null;
  posicao_nova: number | null;
}

export interface MovimentoDoca {
  item: AgendamentoPosicionado;
  acao: AcaoDoca;
  destino?: AgendamentoPosicionado;
}
