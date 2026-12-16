import type { Estado, Resultado } from './tipos';

export const rotulosResultado: Record<Resultado, string> = {
  disponivel: 'Disponível', baixo: 'Baixo estoque', vazio: 'Vazio',
  fora_local: 'Fora do local', fora_mix: 'Fora do mix'
};
export const rotulosEstado: Record<Estado, string> = {
  aberta: 'Aberta', tratamento: 'Em tratamento', reposicao: 'Repor gôndola',
  divergencia: 'Conferir divergência', abastecimento: 'Aguardando abastecimento',
  verificacao: 'Aguardando verificação', resolvida: 'Resolvida', retirada: 'Retirada do mix'
};
export const campo = 'mt-1 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
export const botao = 'inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold transition-all active:scale-95 disabled:opacity-50';
export const primario = `${botao} border-transparent bg-[#09797a] text-white hover:bg-[#075f60]`;
export const painel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4';
export const quantidade = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
const formato = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
export const instante = (data: string) => formato.format(new Date(data));
export const hojeLoja = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza', dateStyle: 'short' }).format(new Date());
export const defasado = (data: string) => Date.now() - new Date(data).getTime() > 36 * 60 * 60 * 1000;
export function horarioLoja(texto: string) {
  // As lojas do Grupo BV operam no fuso UTC−03:00.
  return new Date(`${texto}-03:00`).toISOString();
}
export function mensagem(erro: unknown) {
  if (erro && typeof erro === 'object' && 'message' in erro && typeof erro.message === 'string') {
    if ('code' in erro && ['42P01','PGRST202','PGRST205'].includes(String(erro.code))) return 'Aplique a migração da nova Ruptura de Gôndola no Supabase.';
    return erro.message;
  }
  return 'Não foi possível concluir a operação.';
}
export const qrEndereco = (id: string) => `HAZON:OSA:${id}`;
