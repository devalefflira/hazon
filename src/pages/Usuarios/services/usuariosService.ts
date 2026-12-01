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

async function chamarFuncaoUsuarios(body: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabaseAuth.functions.invoke<{ error?: string }>('criar-usuario', { body });
  if (error) {
    const resposta: unknown = 'context' in error ? error.context : null;
    const corpo = resposta instanceof Response ? await resposta.json().catch(() => null) : null;
    throw new Error(typeof corpo?.error === 'string' ? corpo.error : error.message);
  }
  if (data?.error) throw new Error(data.error);
}

export const usuariosService = {
  async carregarGestao(): Promise<DadosGestao> {
    const { data, error } = await supabaseAuth.rpc('bv_dados_gestao');
    if (error) throw error;
    return data as DadosGestao;
  },
  async criarUsuario(dados: SalvarUsuario): Promise<void> {
    await chamarFuncaoUsuarios({ acao: 'criar', ...dados });
  },
  async atualizarUsuario(id: string, dados: SalvarUsuario): Promise<void> {
    await chamarFuncaoUsuarios({ acao: 'atualizar', usuario_id: id, ...dados });
  },
  async excluirUsuario(id: string): Promise<void> {
    await chamarFuncaoUsuarios({ acao: 'excluir', usuario_id: id });
  },
};
