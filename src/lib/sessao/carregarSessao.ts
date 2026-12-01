import { criarClienteDaEmpresa, supabaseAuth } from '../supabaseClient';
import { CHAVE_PERMISSAO_POR_ROTA } from '../navegacao/permissoes';
import type { EmpresaDisponivel, UsuarioLogado } from './sessaoContext';

export interface SessaoCarregada {
  usuario: UsuarioLogado;
  empresas: EmpresaDisponivel[];
  empresaAtiva: EmpresaDisponivel | null;
  permissoes: string[];
  clienteEmpresa: typeof supabaseAuth | null;
}

interface VinculoEmpresa {
  padrao: boolean;
  empresas: Omit<EmpresaDisponivel, 'padrao'>;
}

const chaveEmpresa = (usuarioId: string) => `hazon:empresa-ativa:${usuarioId}`;

function obterUltimaEmpresa(usuarioId: string): string | null {
  try {
    return localStorage.getItem(chaveEmpresa(usuarioId));
  } catch {
    return null;
  }
}

export function salvarUltimaEmpresa(usuarioId: string, empresaId: string): boolean {
  try {
    localStorage.setItem(chaveEmpresa(usuarioId), empresaId);
    return true;
  } catch {
    return false;
  }
}

export async function carregarSessaoDoUsuario(userId: string): Promise<SessaoCarregada | null> {
  const [cadastro, vinculos, autorizacao] = await Promise.all([
    supabaseAuth.from('usuarios')
      .select('id, nome, setor, perfis ( nome )')
      .eq('id', userId)
      .maybeSingle(),
    supabaseAuth.from('usuario_empresas')
      .select('padrao, empresas!usuario_empresas_empresa_id_fkey!inner ( id, codigo, nome_fantasia )')
      .eq('usuario_id', userId)
      .eq('habilitado', true)
      .returns<VinculoEmpresa[]>(),
    supabaseAuth.rpc('bv_admin_autorizado'),
  ]);

  if (cadastro.error) throw cadastro.error;
  if (vinculos.error) throw vinculos.error;
  if (autorizacao.error) throw autorizacao.error;
  if (!cadastro.data) return null;

  const { id, nome, setor, perfis } = cadastro.data;
  const perfisBruto = perfis as unknown as { nome: string } | { nome: string }[] | null;
  const perfilNome = Array.isArray(perfisBruto) ? perfisBruto[0]?.nome : perfisBruto?.nome;
  const usuario: UsuarioLogado = {
    id,
    nome,
    setor: setor ?? undefined,
    perfil: perfilNome || 'Operacional',
  };

  const empresas = vinculos.data
    .map(({ empresas: empresa, padrao }) => ({ ...empresa, padrao }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo));
  const ultimaEmpresa = obterUltimaEmpresa(userId);
  const empresaAtiva = empresas.find((empresa) => empresa.id === ultimaEmpresa)
    ?? empresas.find((empresa) => empresa.padrao)
    ?? empresas[0]
    ?? null;

  if (!empresaAtiva) return { usuario, empresas, empresaAtiva, permissoes: [], clienteEmpresa: null };

  const clienteEmpresa = criarClienteDaEmpresa(userId, empresaAtiva.id);
  if (autorizacao.data === true) {
    const permissoes = Object.values(CHAVE_PERMISSAO_POR_ROTA).filter((chave) => chave !== null);
    return { usuario, empresas, empresaAtiva, clienteEmpresa, permissoes };
  }
  const { data, error } = await clienteEmpresa.from('usuario_permissoes')
    .select('modulo_nome')
    .eq('empresa_id', empresaAtiva.id)
    .eq('usuario_id', userId)
    .eq('permitido', true)
    .returns<{ modulo_nome: string }[]>();

  if (error) throw error;

  const permissoes = data.map((p) => p.modulo_nome)
    .filter((chave) => chave !== 'Usuarios' && chave !== 'Permissoes');
  return { usuario, empresas, empresaAtiva, clienteEmpresa, permissoes };
}
