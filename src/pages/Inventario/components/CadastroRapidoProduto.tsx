import { useState } from 'react';
import type { FormEvent } from 'react';
import { Camera } from 'lucide-react';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { calcularCustoPorMargem, lerDecimal } from '../../Produtos/utils/valoresProduto';
import { BarcodeScannerModal } from '../../RupturaGondola/components/BarcodeScannerModal';
import { inventarioService } from '../services/inventarioService';
import { mensagemErro, valorEstoque } from '../utils/contagemInventario';

interface Props {
  inventarioId: string;
  codigoInicial: string;
  onSalvar: (produto: ProdutoBusca) => void;
  onCancelar: () => void;
}

const campo = 'w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
const botao = 'min-h-12 rounded-xl px-4 py-2 text-sm font-bold transition-all active:scale-95 disabled:opacity-50';

export default function CadastroRapidoProduto({ inventarioId, codigoInicial, onSalvar, onCancelar }: Props) {
  const [codigo, setCodigo] = useState(codigoInicial);
  const [descricao, setDescricao] = useState('');
  const [venda, setVenda] = useState('');
  const [margem, setMargem] = useState('');
  const [camera, setCamera] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const preco = lerDecimal(venda);
  const percentual = lerDecimal(margem);
  const custo = calcularCustoPorMargem(preco, percentual);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvando) return;
    if (!codigo.trim() || /\s/.test(codigo.trim()) || !descricao.trim()) {
      setErro('Informe a descrição e um código de barras sem espaços.');
      return;
    }
    if (custo === null || preco === null || percentual === null) {
      setErro('Informe um preço de venda maior que zero e uma margem de até 100%.');
      return;
    }

    setSalvando(true);
    setErro('');
    try {
      const produto = await inventarioService.cadastrarProdutoRapido(inventarioId, codigo.trim(), descricao.trim(), preco, percentual);
      onSalvar(produto);
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <ModalTelaCheia titulo="Cadastro rápido de produto" onVoltar={() => { if (!salvando) onCancelar(); }}>
        <div className="mx-auto max-w-2xl p-3 sm:p-6">
          <form onSubmit={salvar} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 sm:p-6">
            {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
            <fieldset disabled={salvando} className="min-w-0 space-y-4">
              <div className="flex items-end gap-2">
                <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
                  Código de barras
                  <input value={codigo} onChange={evento => setCodigo(evento.target.value)} className={campo} maxLength={64} required />
                </label>
                <button type="button" aria-label="Ler código de barras com a câmera" onClick={() => setCamera(true)}
                  className={`${botao} shrink-0 bg-[#09797a] text-white hover:bg-[#075f60]`}>
                  <Camera size={20} aria-hidden="true" />
                </button>
              </div>
              <label className="grid gap-1 text-sm font-semibold">
                Descrição do produto
                <input value={descricao} onChange={evento => setDescricao(evento.target.value)} className={campo} maxLength={200} required />
              </label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm font-semibold">
                  Preço de venda (R$)
                  <input value={venda} onChange={evento => setVenda(evento.target.value)} className={campo} inputMode="decimal" required />
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  Margem sobre a venda (%)
                  <input value={margem} onChange={evento => setMargem(evento.target.value)} className={campo} inputMode="decimal" required />
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  Custo calculado
                  <input value={custo === null ? '' : valorEstoque.format(custo)} placeholder="—" className={`${campo} bg-slate-100`} readOnly />
                </label>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={onCancelar} className={`${botao} border border-slate-300 bg-white hover:bg-teal-50`}>Cancelar</button>
                <button type="submit" className={`${botao} bg-[#09797a] text-white hover:bg-[#075f60]`}>
                  {salvando ? 'Salvando…' : 'Salvar e selecionar'}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      </ModalTelaCheia>
      {camera && <BarcodeScannerModal leituraRestrita onScanSuccess={setCodigo} onFechar={() => setCamera(false)} />}
    </>
  );
}
