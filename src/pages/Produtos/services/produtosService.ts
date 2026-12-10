// Arquivo: src/pages/Produtos/services/produtosService.ts
import { supabase } from '../../../lib/supabaseClient';
import type { ProdutoDTO, CriarProdutoPayload, FiltrosProdutos, ClassificacaoProduto, ProdutoCadastro } from '../types/produtos.types';

function serializarProduto(p: CriarProdutoPayload) {
  return {
    codprod: p.codprod,
    descricao: p.descricao,
    codbarra: p.codbarra || p.codigo_barras || p.ean,
    unidade: p.unidade || p.unidade_medida_id,
    custoreal: p.custoreal,
    pvenda: p.pvenda,
    departamento: p.departamento || p.setor_id || p.setor,
    secao: p.secao || p.subsetor_id || p.subsetor,
    categoria: p.categoria,
  };
}

async function gravarLote(lote: ReturnType<typeof serializarProduto>[]) {
  const { data, error } = await supabase.rpc('importar_catalogo_produtos', { p_produtos: lote });
  if (error) {
    if (error.code === 'PGRST202') {
      throw new Error('A migração do catálogo compartilhado ainda precisa ser aplicada no Supabase.');
    }
    throw new Error(error.message);
  }
  if (typeof data !== 'number' || data !== lote.length) {
    throw new Error('O banco não confirmou todos os produtos do lote.');
  }
  return data;
}

export const produtosService = {
  async listarProdutos(page = 0, limit = 50, filtros?: FiltrosProdutos): Promise<{ data: ProdutoDTO[]; count: number }> {
    let query = supabase
      .from('produtos')
      .select('*', { count: 'exact' });

    if (filtros?.termo) {
      query = query.or(`descricao.ilike.%${filtros.termo}%,codbarra.ilike.%${filtros.termo}%,codprod.ilike.%${filtros.termo}%`);
    }

    if (filtros?.setorId) {
      query = query.eq('departamento', filtros.setorId);
    }

    if (filtros?.departamento) {
      query = query.eq('departamento', filtros.departamento);
    }

    if (filtros?.secao) {
      query = query.eq('secao', filtros.secao);
    }

    if (filtros?.categoria) {
      query = query.eq('categoria', filtros.categoria);
    }

    const start = page * limit;
    const end = start + limit - 1;

    const { data, count, error } = await query
      .order('descricao', { ascending: true })
      .range(start, end);

    if (error) throw error;

    // Normalização completa de todos os aliases para o estado da aplicação
    const dataTratada: ProdutoDTO[] = (data || []).map((p: any) => {
      const eanCalculado = String(p.codbarra || p.codigo_barras || p.codprod || '');
      const setorCalculado = String(p.departamento || p.secao || p.categoria || 'GERAL');

      return {
        ...p,
        codbarra: eanCalculado,
        codigo_barras: eanCalculado,
        ean: eanCalculado,            // Garante string pura (corrige erro index.tsx)
        setor: setorCalculado,        // Garante string pura (corrige erro index.tsx)
        subsetor: p.secao || '',
        setor_id: p.departamento || null,
        subsetor_id: p.secao || null,
        unidade_medida_id: p.unidade || 'UN'
      };
    });

    return { data: dataTratada, count: count || 0 };
  },

  // Lista as combinações distintas de Departamento / Seção / Categoria já cadastradas
  // (lê em páginas de 1000 linhas, que é o limite padrão do Supabase por requisição)
  async listarClassificacoes(): Promise<ClassificacaoProduto[]> {
    const PAGINA = 1000;
    const distintos = new Map<string, ClassificacaoProduto>();

    for (let inicio = 0; ; inicio += PAGINA) {
      const { data, error } = await supabase
        .from('produtos')
        .select('departamento, secao, categoria')
        .order('id', { ascending: true })
        .range(inicio, inicio + PAGINA - 1);

      if (error) throw error;

      const linhas = (data || []) as ClassificacaoProduto[];

      for (const linha of linhas) {
        const chave = `${linha.departamento ?? ''}|${linha.secao ?? ''}|${linha.categoria ?? ''}`;
        if (!distintos.has(chave)) {
          distintos.set(chave, {
            departamento: linha.departamento ?? null,
            secao: linha.secao ?? null,
            categoria: linha.categoria ?? null
          });
        }
      }

      if (linhas.length < PAGINA) break;
    }

    return Array.from(distintos.values());
  },

  async buscarCadastroPorCodigo(codigo: string) {
    const { data, error } = await supabase.from('produtos')
      .select('codprod, descricao, codbarra, unidade, departamento, secao, categoria, custoreal, pvenda')
      .eq('codprod', codigo.trim())
      .maybeSingle<ProdutoCadastro>();
    if (error) throw new Error(error.message);
    return data;
  },

  async cadastrarProduto(payload: CriarProdutoPayload): Promise<void> {
    await gravarLote([serializarProduto(payload)]);
  },

  async importarMassaProdutos(
    produtos: CriarProdutoPayload[],
    onProgresso: (processados: number) => void,
  ): Promise<number> {
    const tamanhoLote = 400;
    let processados = 0;
    for (let inicio = 0; inicio < produtos.length; inicio += tamanhoLote) {
      const lote = produtos.slice(inicio, inicio + tamanhoLote).map(serializarProduto);
      processados += await gravarLote(lote);
      onProgresso(processados);
    }
    return processados;
  },
};
