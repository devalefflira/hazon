import { supabaseAuth } from '../../../lib/supabaseClient';

export interface EmpresaGestao {
  id: string;
  nome_fantasia: string;
}

export interface PerfilGestao {
  id: string;
  nome: string;
}

export interface UsuarioGestao {
  id: string;
  nome: string;
  email: string;
  setor: string;
  perfil_id: string;
  perfil_nome: string | null;
  acesso_integral: boolean;
  empresas: { id: string; padrao: boolean; modulos: string[] }[];
}

export interface DadosGestao {
  empresas: EmpresaGestao[];
  perfis: PerfilGestao[];
  usuarios: UsuarioGestao[];
}

export interface SalvarUsuario {
  nome: string;
  email: string;
  setor: string;
  perfil_id: string;
  senha?: string;
  acessos: Record<string, string[]> | null;
  empresa_padrao_id: string | null;
}

interface RespostaUsuarios {
  error?: string;
  codigo?: string;
  usuario_id?: string;
  usuario?: { id?: string };
}

function mensagemFuncao(corpo: RespostaUsuarios | null, fallback: string) {
  const mensagem = typeof corpo?.error === 'string' ? corpo.error : fallback;
  if (corpo?.codigo === 'ACAO_INVALIDA' || mensagem.trim() === 'Ação inválida.') {
    return 'A função criar-usuario do Supabase rejeitou esta operação. Atualize a Edge Function e tente novamente.';
  }
  return mensagem;
}

async function chamarFuncaoUsuarios(body: Record<string, unknown>): Promise<RespostaUsuarios | null> {
  const { data, error } = await supabaseAuth.functions.invoke<RespostaUsuarios>('criar-usuario', { body });
  if (error) {
    const resposta: unknown = 'context' in error ? error.context : null;
    const corpo = resposta instanceof Response ? await resposta.json().catch(() => null) : null;
    throw new Error(mensagemFuncao(corpo, error.message));
  }
  if (data?.error) throw new Error(mensagemFuncao(data, data.error));
  return data;
}

export const usuariosService = {
  async carregarGestao(): Promise<DadosGestao> {
    const { data, error } = await supabaseAuth.rpc('bv_dados_gestao');
    if (error) throw error;
    return data as DadosGestao;
  },
  async criarUsuario(dados: SalvarUsuario): Promise<string | null> {
    const resposta = await chamarFuncaoUsuarios({ ...dados, acao: 'criar', acessos: {}, empresa_padrao_id: null });
    return resposta?.usuario_id ?? resposta?.usuario?.id ?? null;
  },
  async atualizarUsuario(id: string, dados: SalvarUsuario): Promise<void> {
    await chamarFuncaoUsuarios({ ...dados, acao: 'atualizar', usuario_id: id });
  },
  async excluirUsuario(id: string): Promise<void> {
    await chamarFuncaoUsuarios({ acao: 'excluir', usuario_id: id });
  },
};
