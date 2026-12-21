import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { supabase } from '../../../lib/supabaseClient';
import type {
  AlteracaoItem, ContagemAnterior, EscopoInventario, InventarioAtivo, InventarioHistorico, ItemInventariado, LocalCaptura,
  PresencaInventario, ProdutoInventariado, TipoColeta
} from '../types/inventario';
import { normalizarChaveEscopo } from '../utils/escopoInventario';

import { tipoDaColeta } from '../utils/relatorioInventario';
import type { FiltrosRelatorioInventario, ItemRelatorioInventario } from '../utils/relatorioInventario';

const CAMPOS_ITENS = `
  id, produto_id, local_captura_id, quantidade_contabilizada,
  forma_contagem, quantidade_informada, fator_conversao, custo_unitario_contagem, lote, data_validade,
  produtos!inventario_itens_produto_id_fkey(id, codprod, codbarra, descricao, unidade, custoreal, departamento, secao, categoria),
  locais_captura!inventario_itens_local_captura_id_fkey(id, nome)
`;

const CAMPOS_COLETA = `
  id, codigo_customizado, status, data_registro, hora_registro, usuario_id,
  departamento, secao, categoria, tipo_coleta, local_padrao_id, versao_contagem,
  usuarios!inventarios_usuario_id_fkey (nome)
`;

export const ITENS_INVENTARIADOS_POR_PAGINA = 25;

export const inventarioService = {
  async consultarContagemAnterior(produtoId: string, localId: string, sinal: AbortSignal): Promise<ContagemAnterior | null> {
    const { data, error } = await supabase.rpc('inventario_ultima_contagem', {
      p_produto: produtoId, p_local: localId
    }).abortSignal(sinal).maybeSingle();
    if (error) throw error;
    return data as ContagemAnterior | null;
  },

  async listarProdutosInventariados(
    filtros: { inicio: string; fim: string; busca: string; codigoExato: boolean; pagina: number }, sinal: AbortSignal
  ) {
    const { data, error } = await supabase.rpc('inventario_listar_produtos', {
      p_inicio: filtros.inicio || null, p_fim: filtros.fim || null, p_busca: filtros.busca,
      p_codigo_exato: filtros.codigoExato, p_offset: filtros.pagina * ITENS_INVENTARIADOS_POR_PAGINA
    }).abortSignal(sinal);
    if (error) throw error;
    const produtos = (data ?? []) as ProdutoInventariado[];
    return { produtos: produtos.slice(0, ITENS_INVENTARIADOS_POR_PAGINA), temProxima: produtos.length > ITENS_INVENTARIADOS_POR_PAGINA };
  },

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

  async buscarProdutoBipado(codigo: string, sinal: AbortSignal): Promise<ProdutoBusca[]> {
    const campos = 'id, codprod, codbarra, descricao, unidade, custoreal, pvenda, departamento, secao, categoria';
    const { data, error } = await supabase.from('produtos').select(campos)
      .eq('codbarra', codigo).order('descricao').order('id').abortSignal(sinal);
    if (error) throw error;
    if (data?.length) return data;
    const porCodigo = await supabase.from('produtos').select(campos).eq('codprod', codigo).abortSignal(sinal);
    if (porCodigo.error) throw porCodigo.error;
    return porCodigo.data ?? [];
  },

  async listarItensDoInventario(inventarioId: string): Promise<ItemInventariado[]> {
    const itens: ItemInventariado[] = [];
    const tamanho = 500;
    for (let inicio = 0; ; inicio += tamanho) {
      const { data, error } = await supabase
        .from('inventario_itens')
        .select(CAMPOS_ITENS)
        .eq('inventario_id', inventarioId)
        .order('ordem_captura', { ascending: true, nullsFirst: true })
        .order('id')
        .range(inicio, inicio + tamanho - 1);
      if (error) throw error;
      const linhas = (data ?? []) as unknown as ItemInventariado[];
      itens.push(...linhas);
      if (linhas.length < tamanho) return itens;
    }
  },

  async consultarRelatorio(
    filtros: FiltrosRelatorioInventario, locais: string[], sinal: AbortSignal, produtoIds?: string[]
  ): Promise<ItemRelatorioInventario[]> {
    if (!locais.length || produtoIds?.length === 0) return [];
    const itens: ItemRelatorioInventario[] = [];
    const tamanho = 500;
    // Limita o tamanho do filtro na URL do PostgREST sem limitar quantos produtos podem ser escolhidos.
    const lotes: (string[] | undefined)[] = [];
    if (produtoIds) {
      const ids = [...new Set(produtoIds)];
      for (let inicio = 0; inicio < ids.length; inicio += 40) lotes.push(ids.slice(inicio, inicio + 40));
    } else {
      lotes.push(undefined);
    }

    for (const lote of lotes) {
      let cursor: string | undefined;

      do {
        let consulta = supabase.from('inventario_itens')
          .select(`${CAMPOS_ITENS}, inventarios!inventario_itens_inventario_id_fkey!inner(
            id, codigo_customizado, data_registro, tipo_coleta, departamento, secao
          )`)
          .eq('inventarios.status', 'Finalizado')
          .gte('inventarios.data_registro', filtros.inicio)
          .lte('inventarios.data_registro', filtros.fim)
          .in('local_captura_id', locais)
          .order('id')
          .limit(tamanho)
          .abortSignal(sinal);

        if (filtros.formato === 'inventario' && filtros.inventarioId) consulta = consulta.eq('inventario_id', filtros.inventarioId);
        if (lote) consulta = consulta.in('produto_id', lote);
        if (cursor) consulta = consulta.gt('id', cursor);

        const { data, error } = await consulta;
        if (error) throw error;
        const pagina = (data ?? []) as unknown as ItemRelatorioInventario[];
        for (const item of pagina) {
          if (filtros.escopo === 'todos' || tipoDaColeta(item.inventarios) === filtros.escopo) itens.push(item);
        }
        cursor = pagina.length === tamanho ? pagina.at(-1)?.id : undefined;
      } while (cursor);
    }
    return itens;
  },

  async obterColeta(id: string): Promise<InventarioAtivo> {
    const { data, error } = await supabase.from('inventarios').select(CAMPOS_COLETA).eq('id', id).single();
    if (error) throw error;
    return data as unknown as InventarioAtivo;
  },

  async registrarPresenca(sessao: string, inventario: string | null, sair = false): Promise<PresencaInventario[]> {
    const { data, error } = await supabase.rpc('inventario_presenca', {
      p_sessao: sessao, p_inventario: inventario, p_sair: sair
    });
    if (error) throw error;
    return data ?? [];
  },

  async gravarContagem(
    coleta: InventarioAtivo, acao: 'auto' | 'pausar' | 'finalizar', sessao: string,
    edicaoFinalizada: boolean, alteracoes: AlteracaoItem[], removidos: string[]
  ) {
    const { error } = await supabase.rpc('inventario_sincronizar_contagem', {
      p_inventario: coleta.id, p_versao: coleta.versao_contagem, p_acao: acao,
      p_itens: alteracoes, p_removidos: removidos, p_sessao: sessao, p_edicao_finalizada: edicaoFinalizada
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
