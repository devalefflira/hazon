import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { supabase } from '../../../lib/supabaseClient';
import type {
  AlteracaoItem, EscopoInventario, InventarioAtivo, InventarioHistorico, ItemInventariado, LocalCaptura, TipoColeta
} from '../types/inventario';
import { normalizarChaveEscopo } from '../utils/escopoInventario';

const CAMPOS_COLETA = `
  id, codigo_customizado, status, data_registro, hora_registro, usuario_id,
  departamento, secao, categoria, tipo_coleta, local_padrao_id, versao_contagem,
  usuarios!inventarios_usuario_id_fkey (nome)
`;

export const inventarioService = {
  async listarInventarios(): Promise<InventarioHistorico[]> {
    const coletas: InventarioHistorico[] = [];
    const tamanho = 100;
    for (let inicio = 0; ; inicio += tamanho) {
      const { data, error } = await supabase
        .from('inventarios')
        .select(`${CAMPOS_COLETA}, inventario_itens!inventario_itens_inventario_id_fkey(local_captura_id)`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(inicio, inicio + tamanho - 1);

      if (error) throw error;
      const pagina = (data ?? []) as unknown as InventarioHistorico[];
      coletas.push(...pagina);
      if (pagina.length < tamanho) return coletas;
    }
  },

  async prepararColeta(
    usuarioId: string, localId: string, tipo: TipoColeta, escopo: EscopoInventario | null, coleta?: InventarioAtivo
  ): Promise<InventarioAtivo> {
    const configuracao = {
      local_padrao_id: localId,
      tipo_coleta: tipo,
      departamento: escopo?.departamento ?? null,
      secao: escopo?.secao ?? null,
      categoria: escopo?.categoria ?? null
    };
    const tabela = supabase.from('inventarios');
    const consulta = coleta
      ? tabela.update({ ...configuracao, versao_contagem: coleta.versao_contagem + 1 })
          .eq('id', coleta.id).eq('versao_contagem', coleta.versao_contagem).is('tipo_coleta', null)
      : tabela.insert({
          ...configuracao,
          usuario_id: usuarioId,
          codigo_customizado: `INV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          status: 'Em Andamento'
        });

    const { data, error } = await consulta.select(CAMPOS_COLETA).single();
    if (error) throw error;
    return data as unknown as InventarioAtivo;
  },

  async cadastrarProdutoRapido(inventarioId: string, codigo: string, descricao: string, venda: number, margem: number): Promise<ProdutoBusca> {
    const { data, error } = await supabase.rpc('inventario_cadastrar_produto', {
      p_inventario: inventarioId, p_codbarra: codigo, p_descricao: descricao, p_pvenda: venda, p_margem: margem
    });
    if (error) throw error;
    return data as ProdutoBusca;
  },

  async listarLocaisCaptura(): Promise<LocalCaptura[]> {
    const { data, error } = await supabase.from('locais_captura').select('id, nome').order('nome');
    if (error) throw error;
    return data ?? [];
  },

  async listarItensDoInventario(inventarioId: string): Promise<ItemInventariado[]> {
    const itens: ItemInventariado[] = [];
    const tamanho = 500;
    for (let inicio = 0; ; inicio += tamanho) {
      const { data, error } = await supabase
        .from('inventario_itens')
        .select(`
          id, produto_id, local_captura_id, quantidade_contabilizada,
          forma_contagem, quantidade_informada, fator_conversao, custo_unitario_contagem, lote, data_validade,
          produtos!inventario_itens_produto_id_fkey(id, codprod, codbarra, descricao, unidade, custoreal, departamento, secao, categoria),
          locais_captura!inventario_itens_local_captura_id_fkey(id, nome)
        `)
        .eq('inventario_id', inventarioId)
        .order('id')
        .range(inicio, inicio + tamanho - 1);
      if (error) throw error;
      const linhas = (data ?? []) as unknown as ItemInventariado[];
      itens.push(...linhas);
      if (linhas.length < tamanho) return itens;
    }
  },

  async gravarContagem(
    coleta: InventarioAtivo, acao: 'pausar' | 'salvar' | 'cancelar',
    alteracoes: AlteracaoItem[] = [], removidos: string[] = []
  ) {
    const { error } = await supabase.rpc('inventario_gravar_contagem', {
      p_inventario: coleta.id, p_versao: coleta.versao_contagem, p_acao: acao,
      p_itens: alteracoes, p_removidos: removidos
    });
    if (error) throw error;
  },

  async excluirColeta(coleta: InventarioAtivo) {
    const { error } = await supabase.rpc('inventario_excluir_coleta', {
      p_inventario: coleta.id,
      p_versao: coleta.versao_contagem
    });
    if (error) throw error;
  },

  // O catálogo do grupo é paginado pelo limite de linhas do PostgREST.
  async listarHierarquiaProdutos(): Promise<EscopoInventario[]> {
    const TAMANHO_PAGINA = 1000;
    const mapa = new Map<string, EscopoInventario>();
    let inicio = 0;

    while (true) {
      const { data, error } = await supabase
        .from('produtos')
        .select('id, departamento, secao, categoria')
        .order('id', { ascending: true })
        .range(inicio, inicio + TAMANHO_PAGINA - 1);

      if (error) throw error;

      const linhas = data || [];
      for (const linha of linhas) {
        const departamento = (linha.departamento ?? '').trim();
        const secao = (linha.secao ?? '').trim();
        const categoria = (linha.categoria ?? '').trim();
        if (!departamento || !secao) continue;

        const chave = [
          normalizarChaveEscopo(departamento),
          normalizarChaveEscopo(secao),
          normalizarChaveEscopo(categoria)
        ].join('|');

        if (!mapa.has(chave)) {
          mapa.set(chave, { departamento, secao, categoria: categoria || null });
        }
      }

      if (linhas.length < TAMANHO_PAGINA) break;
      inicio += TAMANHO_PAGINA;
    }

    return Array.from(mapa.values());
  }
};
