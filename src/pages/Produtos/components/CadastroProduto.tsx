import { useState } from 'react';
import type { FormEvent } from 'react';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { produtosService } from '../services/produtosService';
import type { ClassificacaoProduto } from '../types/produtos.types';
import { calcularMargem, calcularVendaPorMargem, lerDecimal } from '../utils/valoresProduto';

interface CadastroProdutoProps {
  classificacoes: ClassificacaoProduto[];
  onSucesso: (codigo: string) => void;
  onCancelar: () => void;
}

const campos = [
  { chave: 'descricao', rotulo: 'Descrição do produto', obrigatorio: true },
  { chave: 'unidade', rotulo: 'Unidade de medida', obrigatorio: true },
  { chave: 'codbarra', rotulo: 'Código de barras / EAN', obrigatorio: false },
  { chave: 'departamento', rotulo: 'Departamento', obrigatorio: false },
  { chave: 'secao', rotulo: 'Seção', obrigatorio: false },
  { chave: 'categoria', rotulo: 'Categoria', obrigatorio: false },
] as const;

const inicial = { descricao: '', unidade: 'UN', codbarra: '', departamento: '', secao: '', categoria: '', custo: '', venda: '' };
const campo = 'w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a] read-only:bg-slate-100';
const botao = 'min-h-12 rounded-xl px-4 py-2 text-sm font-bold active:scale-95 transition-all disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 bg-white text-slate-800 hover:bg-slate-100`;
const decimal = (valor: number) => String(valor).replace('.', ',');
const percentual = (valor: number) => valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const normalizar = (texto: string) => texto.trim().toUpperCase();

export default function CadastroProduto({ classificacoes, onSucesso, onCancelar }: CadastroProdutoProps) {
  const [codigo, setCodigo] = useState('');
  const [situacao, setSituacao] = useState<'novo' | 'existente' | null>(null);
  const [dados, setDados] = useState(inicial);
  const [valoresOriginais, setValoresOriginais] = useState({ custo: null as number | null, venda: null as number | null });
  const [margemDigitada, setMargemDigitada] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  const existente = situacao === 'existente';
  const custo = lerDecimal(dados.custo);
  const vendaCalculada = margemDigitada === null ? null : calcularVendaPorMargem(custo, lerDecimal(margemDigitada));
  const venda = margemDigitada === null ? lerDecimal(dados.venda) : vendaCalculada;
  const margem = custo === null ? null : calcularMargem(custo, venda);
  const vendaTexto = margemDigitada === null ? dados.venda : vendaCalculada === null ? '' : decimal(vendaCalculada);
  const margemTexto = margemDigitada ?? (margem === null ? '' : percentual(margem));
  const secoes = classificacoes.filter(item => normalizar(item.departamento ?? '') === normalizar(dados.departamento));
  const categorias = secoes.filter(item => normalizar(item.secao ?? '') === normalizar(dados.secao));

  function alterar(chave: keyof typeof inicial, valor: string) {
    setDados(atual => ({ ...atual, [chave]: valor }));
  }

  async function consultarCodigo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado || !codigo.trim()) return;
    setOcupado(true);
    setErro('');
    try {
      const produto = await produtosService.buscarCadastroPorCodigo(codigo);
      setCodigo(codigo.trim());
      setSituacao(produto ? 'existente' : 'novo');
      setMargemDigitada(null);
      setValoresOriginais({ custo: produto?.custoreal ?? null, venda: produto?.pvenda ?? null });
      setDados(produto ? {
        descricao: produto.descricao,
        unidade: produto.unidade ?? '',
        codbarra: produto.codbarra ?? '',
        departamento: produto.departamento ?? '',
        secao: produto.secao ?? '',
        categoria: produto.categoria ?? '',
        custo: produto.custoreal === null ? '' : decimal(produto.custoreal),
        venda: produto.pvenda === null ? '' : decimal(produto.pvenda),
      } : inicial);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível consultar o código.');
    } finally {
      setOcupado(false);
    }
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado || !situacao) return;
    if (!dados.descricao.trim() || (!existente && !dados.unidade.trim())) {
      setErro('Preencha a descrição e a unidade de medida.');
      return;
    }
    if ((dados.custo.trim() || !existente) && (custo === null || custo < 0)) {
      setErro('Informe um custo real válido, igual ou maior que zero.');
      return;
    }
    if (margemDigitada !== null && vendaCalculada === null) {
      setErro('Para calcular a venda, informe um custo maior que zero e uma margem abaixo de 100% que resulte em um preço positivo.');
      return;
    }
    if ((vendaTexto.trim() || !existente) && (venda === null || venda < 0)) {
      setErro('Informe um preço de venda válido, igual ou maior que zero.');
      return;
    }

    setOcupado(true);
    setErro('');
    try {
      await produtosService.cadastrarProduto({
        codprod: codigo,
        descricao: dados.descricao,
        unidade: dados.unidade,
        codbarra: dados.codbarra,
        departamento: dados.departamento,
        secao: dados.secao,
        categoria: dados.categoria,
        custoreal: existente && custo === valoresOriginais.custo ? undefined : custo ?? undefined,
        pvenda: existente && venda === valoresOriginais.venda ? undefined : venda ?? undefined,
      });
      onSucesso(codigo);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar o produto.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <ModalTelaCheia titulo="Cadastrar produto" onVoltar={() => { if (!ocupado) onCancelar(); }}>
      <div className="mx-auto max-w-3xl p-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm sm:p-6">
          {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
          <form onSubmit={consultarCodigo} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Código do sistema
              <input className={campo} value={codigo} onChange={evento => setCodigo(evento.target.value)}
                readOnly={situacao !== null || ocupado} required />
            </label>
            {situacao ? (
              <button type="button" className={neutro} disabled={ocupado} onClick={() => { setSituacao(null); setErro(''); }}>
                Trocar código
              </button>
            ) : (
              <button type="submit" className={primario} disabled={ocupado || !codigo.trim()}>
                {ocupado ? 'Consultando…' : 'Consultar código'}
              </button>
            )}
          </form>

          {!situacao && <p className="text-sm text-slate-700">Use o mesmo código do produto no ERP e no arquivo de importação.</p>}
          {situacao && (
            <form onSubmit={salvar} className="space-y-4">
              {existente && <p role="status" className="rounded-xl bg-teal-50 p-3 text-sm text-teal-950">
                Este código já está cadastrado. Você pode atualizar o custo real e o preço de venda. A margem é recalculada.
              </p>}
              <fieldset disabled={ocupado} className="grid gap-3 sm:grid-cols-2">
                {campos.map(({ chave, rotulo, obrigatorio }) => {
                  const opcoes = chave === 'departamento' ? classificacoes.map(item => item.departamento)
                    : chave === 'secao' ? secoes.map(item => item.secao)
                    : chave === 'categoria' ? categorias.map(item => item.categoria) : [];
                  const distintas = [...new Set(opcoes.filter(Boolean))].sort((a, b) => (a ?? '').localeCompare(b ?? '', 'pt-BR'));
                  return (
                    <label key={chave} className={`grid min-w-0 gap-1 text-sm font-semibold ${chave === 'descricao' ? 'sm:col-span-2' : ''}`}>
                      {rotulo}
                      <input className={campo} value={dados[chave]} onChange={evento => alterar(chave, evento.target.value)}
                        readOnly={existente} required={!existente && obrigatorio}
                        list={distintas.length ? `cadastro-produto-${chave}` : undefined} />
                      {distintas.length > 0 && (
                        <datalist id={`cadastro-produto-${chave}`}>
                          {distintas.map(opcao => <option key={opcao} value={opcao ?? ''} />)}
                        </datalist>
                      )}
                    </label>
                  );
                })}
              </fieldset>
              <fieldset disabled={ocupado} className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3">
                <label className="grid min-w-0 gap-1 text-sm font-semibold">
                  Custo real (R$)
                  <input className={campo} inputMode="decimal" value={dados.custo} onChange={evento => alterar('custo', evento.target.value)} />
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-semibold">
                  Preço de venda (R$)
                  <input className={campo} inputMode="decimal" value={vendaTexto} onChange={evento => {
                    setMargemDigitada(null);
                    alterar('venda', evento.target.value);
                  }} />
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-semibold">
                  Margem sobre a venda (%)
                  <input className={campo} inputMode="decimal" value={margemTexto} onChange={evento => {
                    setMargemDigitada(evento.target.value === '' ? null : evento.target.value);
                    if (evento.target.value === '') alterar('venda', vendaTexto);
                  }} />
                </label>
                <p className="text-sm text-slate-700 sm:col-span-3">
                  Informe o preço de venda para calcular a margem ou digite a margem desejada para sugerir o preço.
                  {margemDigitada !== null && margem !== null && ` Margem efetiva de ${percentual(margem)}% com o preço arredondado.`}
                </p>
              </fieldset>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className={neutro} disabled={ocupado} onClick={onCancelar}>Cancelar</button>
                <button type="submit" className={primario} disabled={ocupado}>
                  {ocupado ? 'Salvando…' : existente ? 'Atualizar valores' : 'Cadastrar produto'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </ModalTelaCheia>
  );
}
