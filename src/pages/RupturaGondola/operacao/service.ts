import { supabase } from '../../../lib/supabaseClient';
import type {
  Checagem, Endereco, Evento, MixItem, Ocorrencia, PosicaoEstoque, Resultado, Ronda, SaldoEstoque, SaldoImportacao
} from './tipos';

const produto = 'produtos(id,codprod,codbarra,descricao,unidade)';

async function paginar<T>(ler: (de: number, ate: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const resultado: T[] = [];
  const passo = 500;
  for (let de = 0; ; de += passo) {
    const { data, error } = await ler(de, de + passo - 1);
    if (error) throw error;
    const pagina = (data ?? []) as T[];
    resultado.push(...pagina);
    if (pagina.length < passo) return resultado;
  }
}

async function rpc(nome: string, campos: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(nome, campos);
  if (error) throw error;
  return data;
}

export const osaService = {
  enderecos: () => paginar<Endereco>((de, ate) => supabase.from('osa_enderecos').select('*')
    .order('loja').order('codigo').order('id').range(de, ate)),
  mix: (endereco?: string) => paginar<MixItem>((de, ate) => {
    const consulta = supabase.from('osa_mix').select(`*,${produto}`).order('ordem').order('endereco_id').order('produto_id');
    return (endereco ? consulta.eq('endereco_id', endereco) : consulta).range(de, ate);
  }),
  async salvarEndereco(campos: Omit<Endereco, 'id'>, id?: string) {
    // A loja é parte do histórico do endereço.
    const { loja, ...alteracao } = campos;

    const tabela = supabase.from('osa_enderecos');
    const { data, error } = await (id ? tabela.update(alteracao).eq('id', id) : tabela.insert({ loja, ...alteracao })).select('id').single();
    if (error) throw error;
    return data.id as string;
  },
  async salvarMix(item: Omit<MixItem, 'produtos'>) {
    const { error } = await supabase.from('osa_mix').upsert(item, { onConflict: 'empresa_id,endereco_id,produto_id' });
    if (error) throw error;
  },
  rondas: (loja: string, periodo?: { inicio: string; fim: string }) => paginar<Ronda>((de, ate) => {
    let consulta = supabase.from('osa_rondas').select('*').eq('loja', loja);
    if (periodo) {
      consulta = consulta.gte('criado_em', `${periodo.inicio}T00:00:00-03:00`)
        .lte('criado_em', `${periodo.fim}T23:59:59.999999-03:00`);
    }
    return consulta.order('criado_em', { ascending: false }).order('id').range(de, ate);
  }),
  async abrirRonda(endereco: string) {
    return await rpc('osa_abrir_ronda', { p_endereco: endereco }) as string;
  },
  async fecharRonda(ronda: string) { await rpc('osa_fechar_ronda', { p_ronda: ronda }); },
  checagens: (ronda: string) => paginar<Checagem>((de, ate) => supabase.from('osa_checagens').select('*')
    .eq('ronda_id', ronda).order('ordem').order('produto_id').range(de, ate)),
  async checagensEmLote(rondas: string[]) {
    const itens: Checagem[] = [];
    for (let inicio = 0; inicio < rondas.length; inicio += 40) {
      const lote = rondas.slice(inicio, inicio + 40);
      itens.push(...await paginar<Checagem>((de, ate) => supabase.from('osa_checagens').select('*')
        .in('ronda_id', lote).order('ronda_id').order('ordem').order('produto_id').range(de, ate)));
    }
    return itens;
  },
  async checar(ronda: string, produtoId: string, resultado: Resultado, quantidade: number | null) {
    await rpc('osa_checar', { p_ronda: ronda, p_produto: produtoId, p_resultado: resultado, p_quantidade: quantidade });
  },
  ocorrencias: (loja: string, periodo?: { inicio: string; fim: string }) => paginar<Ocorrencia>((de, ate) => {
    let consulta = supabase.from('osa_ocorrencias').select(`*,${produto}`).eq('loja', loja);
    if (periodo) {
      consulta = consulta.gte('deteccao_em', `${periodo.inicio}T00:00:00-03:00`)
        .lte('deteccao_em', `${periodo.fim}T23:59:59.999999-03:00`);
    }
    return consulta.order('deteccao_em', { ascending: false }).order('id').range(de, ate);
  }),
  eventos: (id: string) => paginar<Evento>((de, ate) => supabase.from('osa_eventos').select('*')
    .eq('ocorrencia_id', id).order('id', { ascending: false }).range(de, ate)),
  async ultimaContagemEmpresa(produtoId: string) {
    const consulta = supabase.from('inventario_itens')
      .select('inventario_id, quantidade_contabilizada, locais_captura!inventario_itens_local_captura_id_fkey(nome), inventarios!inventario_itens_inventario_id_fkey!inner(id, codigo_customizado, created_at)')
      .eq('produto_id', produtoId).eq('inventarios.status', 'Finalizado');
    const { data, error } = await consulta
      .order('inventarios(created_at)', { ascending: false }).order('inventario_id').limit(1);
    if (error) throw error;
    const id = data?.[0]?.inventario_id;
    if (!id) return [];
    return paginar<{ quantidade_contabilizada: number; locais_captura: { nome: string } | null;
      inventarios: { codigo_customizado: string; created_at: string } }>((de, ate) =>
      supabase.from('inventario_itens')
        .select('quantidade_contabilizada, locais_captura!inventario_itens_local_captura_id_fkey(nome), inventarios!inventario_itens_inventario_id_fkey!inner(codigo_customizado,created_at)')
        .eq('inventario_id', id).eq('produto_id', produtoId).order('id').range(de, ate));
  },
  async nomes(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const { data, error } = await supabase.from('usuarios').select('id,nome').in('id', ids);
    if (error) throw error;
    return new Map<string, string>((data ?? []).map(item => [item.id, item.nome]));
  },
  async tratar(item: Ocorrencia, campos: Record<string, unknown>) {
    await rpc('osa_tratar', { p_id: item.id, p_revisao: item.revisao, ...campos });
  },
  posicoes: (loja: string) => paginar<PosicaoEstoque>((de, ate) => supabase.from('osa_posicoes').select('*')
    .eq('loja', loja).not('publicado_em', 'is', null).order('referencia', { ascending: false }).order('id').range(de, ate)),
  async ultimaPosicao(loja: string) {
    const { data, error } = await supabase.from('osa_posicoes').select('*').eq('loja', loja).not('publicado_em', 'is', null)
      .order('referencia', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data as PosicaoEstoque | null;
  },
  saldos: (id: string) => paginar<SaldoEstoque>((de, ate) => supabase.from('osa_saldos').select('produto_id,local,saldo')
    .eq('posicao_id', id).order('produto_id').order('local').range(de, ate)),
  async codigosCadastrados(codigos: string[]) {
    const encontrados = new Set<string>();
    for (let inicio = 0; inicio < codigos.length; inicio += 100) {
      const { data, error } = await supabase.from('produtos').select('codprod').in('codprod', codigos.slice(inicio, inicio + 100));
      if (error) throw error;
      for (const item of data ?? []) encontrados.add(item.codprod);
    }
    return encontrados;
  },
  async importar(loja: string, referencia: string, arquivo: string, linhas: SaldoImportacao[], progresso: (total: number) => void) {
    const id = await rpc('osa_iniciar_posicao', { p_loja: loja, p_referencia: referencia, p_arquivo: arquivo, p_total: linhas.length }) as string;
    try {
      for (let inicio = 0; inicio < linhas.length; inicio += 500) {
        const lote = linhas.slice(inicio, inicio + 500);
        await rpc('osa_gravar_saldos', { p_posicao: id, p_linhas: lote });
        progresso(inicio + lote.length);
      }
      await rpc('osa_finalizar_posicao', { p_posicao: id });
    } catch (erro) {
      try { await rpc('osa_finalizar_posicao', { p_posicao: id, p_cancelar: true }); } catch { /* Somente posições publicadas entram no saldo. */ }
      throw erro;
    }
  }
};
