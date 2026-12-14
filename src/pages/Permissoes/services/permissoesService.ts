// Arquivo: src/pages/Permissoes/services/permissoesService.ts
import { supabase } from '../../../lib/supabaseClient';

// Exemplo no permissoesService.ts:
export const LISTA_MODULOS_SISTEMA = [
  'Usuarios',
  'Categorias',
  'Permissoes',
  'Fornecedores',
  'Vendedores',
  'Produtos',
  'Inventario',
  'ControleRecebimentos',
  'Nota de Falta',
  'Dashboard',
  'Relatorios',
  'Cotacoes',
  'Orcamentos',
  'Avarias',
  'Pedidos',
  'Tarefas',
  'Conf. Cega',
  'Temperatura',
  'Clientes',
  'Ofertas',
  'Vencimentos',
  'Trocas',
  'ConsumoLoja',
  'PesquisaPrecos',
  'Receitas',
  'AssistentePrecificacao',
  'AuditoriaPrecificacao',
  'Organograma'
];

export const permissoesService = {
  async salvarPermissoesUsuario(usuarioId: string, modulosPermitidos: string[]): Promise<void> {
    const { error } = await supabase.rpc('bv_salvar_modulos', {
      p_usuario: usuarioId,
      p_modulos: modulosPermitidos,
    });
    if (error) throw new Error(error.message);
  },
};
