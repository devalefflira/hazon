import { supabase } from '../../../lib/supabaseClient';
import type { Agendamento, DadosAgendamento, EventoDoca, MovimentoDoca, StatusDoca } from '../types';
import { normalizarCnpj } from '../utils/doca';

const CAMPOS = `id, numero, responsavel, criado_em, cnpj, razao_social, numero_nota, emissao_nota,
  placa, motorista, chegada_prevista, ordem_fila, status, revisao, iniciado_em, encerrado_em, motivo_status`;

export const docaService = {
  async listar(inicio: string, fim: string, status: StatusDoca[], sinal: AbortSignal): Promise<Agendamento[]> {
    const agendamentos: Agendamento[] = [];
    const tamanho = 300;
    let cursor: string | undefined;
    do {
      let consulta = supabase.from('doca_agendamentos').select(CAMPOS).order('id').limit(tamanho).abortSignal(sinal);
      if (inicio) consulta = consulta.gte('chegada_prevista', `${inicio}T00:00:00`);
      if (fim) {
        const proximoDia = new Date(`${fim}T00:00:00Z`);
        proximoDia.setUTCDate(proximoDia.getUTCDate() + 1);
        consulta = consulta.lt('chegada_prevista', proximoDia.toISOString().slice(0, 19));
      }
      if (status.length) consulta = consulta.in('status', status);
      if (cursor) consulta = consulta.gt('id', cursor);
      const { data, error } = await consulta;
      if (error) throw error;
      const pagina = (data ?? []) as Agendamento[];
      agendamentos.push(...pagina);
      cursor = pagina.length === tamanho ? pagina.at(-1)?.id : undefined;
    } while (cursor);
    return agendamentos;
  },

  async agendar(dados: DadosAgendamento) {
    const { error } = await supabase.rpc('doca_agendar', {
      p_cnpj: normalizarCnpj(dados.cnpj), p_razao: dados.razao_social.trim(), p_nota: dados.numero_nota.trim(),
      p_emissao: dados.emissao_nota, p_placa: dados.placa || null, p_motorista: dados.motorista.trim() || null,
      p_chegada: dados.chegada_prevista
    });
    if (error) throw error;
  },

  async operar({ item, acao, destino }: MovimentoDoca, motivo?: string, detalhe?: string) {
    const { error } = await supabase.rpc('doca_operar', {
      p_id: item.id, p_revisao: item.revisao, p_acao: acao, p_motivo: motivo ?? null,
      p_destino: destino?.id ?? null, p_posicao: item.posicao, p_posicao_destino: destino?.posicao ?? null,
      p_detalhe: detalhe ?? null
    });
    if (error) throw error;
  },

  async historico(id: string, sinal: AbortSignal): Promise<EventoDoca[]> {
    const { data, error } = await supabase.from('doca_eventos')
      .select('id, criado_em, responsavel, acao, motivo, posicao_anterior, posicao_nova')
      .eq('agendamento_id', id).order('criado_em', { ascending: false }).order('id').abortSignal(sinal);
    if (error) throw error;
    return (data ?? []) as EventoDoca[];
  }
};
