import { useLayoutEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { lerQuantidade, numeroColeta } from '../utils/contagemInventario';

interface Props {
  descricao: string;
  unidade: string;
  onCancelar: () => void;
  onConfirmar: (total: number) => void;
}

type Modo = 'unidades' | 'conversao';
type Parcela = { id: string; calculo: string; total: number };

const limite = 1e15;
const campo = 'block w-full min-h-12 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-base text-slate-900 focus:outline-2 focus:outline-[#09797a]';
const botao = 'min-h-12 rounded-xl px-3 py-2 text-sm font-bold transition-all active:scale-95 disabled:opacity-50';
const primario = `${botao} bg-[#09797a] text-white hover:bg-[#075f60]`;
const neutro = `${botao} border border-slate-300 bg-white text-slate-800 hover:bg-teal-50`;
const arredondar = (valor: number) => Number(valor.toPrecision(15));
const quantidadeValida = (valor: number) => valor > 0 && valor < limite;

export default function CalculadoraContagem({ descricao, unidade, onCancelar, onConfirmar }: Props) {
  const [modo, setModo] = useState<Modo>('unidades');
  const [unidades, setUnidades] = useState(['']);
  const [volumes, setVolumes] = useState('');
  const [embalagem, setEmbalagem] = useState('');
  const [parcelas, setParcelas] = useState<Parcela[]>([]);
  const dialogo = useRef<HTMLDialogElement>(null);
  const primeiroCampo = useRef<HTMLInputElement>(null);
  const entradasUnidades = unidades.filter(valor => valor.trim()).map(lerQuantidade);
  const temUnidades = entradasUnidades.length > 0;
  const subtotalUnidades = arredondar(entradasUnidades.reduce((soma, valor) => soma + valor, 0));
  const unidadesValidas = entradasUnidades.every(quantidadeValida) && quantidadeValida(subtotalUnidades);
  const temVolumes = Boolean(volumes.trim() || embalagem.trim());
  const qtdVolumes = lerQuantidade(volumes);
  const qtdEmbalagem = lerQuantidade(embalagem);
  const subtotalVolumes = arredondar(qtdVolumes * qtdEmbalagem);
  const volumesValidos = [qtdVolumes, qtdEmbalagem, subtotalVolumes].every(quantidadeValida);
  const subtotal = modo === 'unidades' ? subtotalUnidades : subtotalVolumes;
  const parcelaValida = modo === 'unidades' ? unidadesValidas : volumesValidos;
  const acumulado = arredondar(parcelas.reduce((soma, parcela) => soma + parcela.total, 0));
  const total = arredondar(acumulado + (unidadesValidas ? subtotalUnidades : 0) + (volumesValidos ? subtotalVolumes : 0));
  const temPendencia = (temUnidades && !unidadesValidas) || (temVolumes && !volumesValidos);

  useLayoutEffect(() => {
    const modal = dialogo.current;
    if (!modal) return;
    modal.showModal();
    return () => modal.close();
  }, []);

  function limparCampos() {
    if (modo === 'unidades') setUnidades(['']);
    else {
      setVolumes('');
      setEmbalagem('');
    }
  }

  function salvarContagem() {
    if (!parcelaValida || !quantidadeValida(arredondar(acumulado + subtotal))) return;
    const calculo = modo === 'unidades' ? entradasUnidades.map(valor => numeroColeta.format(valor)).join(' + ')
      : `${numeroColeta.format(qtdVolumes)} × ${numeroColeta.format(qtdEmbalagem)}`;
    const parcela = { id: crypto.randomUUID(), calculo, total: subtotal };
    setParcelas(anteriores => [...anteriores, parcela]);
    limparCampos();
    primeiroCampo.current?.focus({ preventScroll: true });
  }

  return (
    <dialog ref={dialogo} aria-label="Calculadora de contagem"
      onCancel={evento => { evento.preventDefault(); onCancelar(); }}
      className="fixed inset-0 m-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto overscroll-contain bg-slate-100 text-slate-900 backdrop:bg-black/60 sm:h-fit sm:max-h-[92dvh] sm:max-w-lg sm:rounded-3xl">
      <PageHeader titulo="Calculadora de contagem" onVoltar={onCancelar} />
      <div className="space-y-3 p-3 sm:p-4">
        <p className="break-words rounded-xl bg-teal-50 px-3 py-2 text-sm font-bold text-teal-950">{descricao}</p>
        <form className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3"
          onSubmit={evento => { evento.preventDefault(); salvarContagem(); }}>
          <div role="group" aria-label="Tipo de contagem" className="grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={modo === 'unidades'} className={modo === 'unidades' ? primario : neutro}
              onClick={() => setModo('unidades')}>Contagem avulsa{modo !== 'unidades' && temUnidades ? ' •' : ''}</button>
            <button type="button" aria-pressed={modo === 'conversao'} className={modo === 'conversao' ? primario : neutro}
              onClick={() => setModo('conversao')}>Fator de conversão{modo !== 'conversao' && temVolumes ? ' •' : ''}</button>
          </div>
          {modo === 'unidades' ? (
            <div className="space-y-2">
              {unidades.map((valor, indice) => (
                <label key={indice} className="block text-sm font-semibold">
                  Quantidade {indice + 1} ({unidade})
                  <input ref={indice === 0 ? primeiroCampo : undefined} className={campo} inputMode="decimal" value={valor}
                    autoFocus={indice > 0 && indice === unidades.length - 1}
                    onChange={evento => {
                      const novoValor = evento.target.value;
                      setUnidades(atuais => atuais.map((atual, posicao) => posicao === indice ? novoValor : atual));
                    }} />
                </label>
              ))}
              <button type="button" className={`${neutro} inline-flex items-center gap-2`} disabled={!unidades.at(-1)?.trim()}
                onClick={() => setUnidades(atuais => [...atuais, ''])}>
                <Plus size={16} aria-hidden="true" /> Outra quantidade
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="min-w-0 text-sm font-semibold">Qtde. de volumes
                <input ref={primeiroCampo} className={campo} inputMode="decimal" value={volumes}
                  onChange={evento => setVolumes(evento.target.value)} />
              </label>
              <label className="min-w-0 text-sm font-semibold">Qtde. por embalagem
                <input className={campo} inputMode="decimal" value={embalagem} onChange={evento => setEmbalagem(evento.target.value)} />
              </label>
            </div>
          )}
          {parcelaValida && <p className="text-sm text-slate-700">Subtotal <strong>{numeroColeta.format(subtotal)} {unidade}</strong></p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={neutro} onClick={limparCampos}>Limpar campos</button>
            <button type="submit" className={`${primario} flex-1`}
              disabled={!parcelaValida || !quantidadeValida(arredondar(acumulado + subtotal))}>Salvar contagem</button>
          </div>
        </form>
        {parcelas.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white px-3 py-2" aria-label="Contagens salvas na calculadora">
            <ul className="divide-y divide-slate-200">
              {parcelas.map((parcela, indice) => (
                <li key={parcela.id} className="flex items-center justify-between gap-2 py-1">
                  <p className="min-w-0 break-words text-sm">{parcela.calculo} <strong>= {numeroColeta.format(parcela.total)} {unidade}</strong></p>
                  <button type="button" aria-label={`Remover contagem ${indice + 1}`} className="flex size-12 shrink-0 items-center justify-center rounded-xl text-red-700 hover:bg-red-50 active:scale-95"
                    onClick={() => setParcelas(anteriores => anteriores.filter(item => item.id !== parcela.id))}>
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <footer className="sticky bottom-0 space-y-2 border-t border-slate-200 bg-white px-3 pt-2 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-4">
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-3 text-teal-950">
          <span className="text-sm font-semibold">Total a confirmar</span>
          <strong className="break-all text-xl">{numeroColeta.format(total)} {unidade}</strong>
        </div>
        {temPendencia && <p className="text-xs font-semibold text-amber-900">Complete ou limpe os campos com valores inválidos ou incompletos.</p>}
        {!temPendencia && total >= limite && <p className="text-xs font-semibold text-amber-900">O total excede o limite da contagem.</p>}
        <div className="flex gap-2">
          <button type="button" className={neutro} onClick={onCancelar}>Cancelar</button>
          <button type="button" className={`${primario} flex-1`} disabled={temPendencia || !quantidadeValida(total)}
            onClick={() => onConfirmar(total)}>Confirmar soma</button>
        </div>
      </footer>
    </dialog>
  );
}
