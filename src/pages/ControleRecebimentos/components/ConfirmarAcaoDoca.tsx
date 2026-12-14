import { useState } from 'react';
import type { FormEvent } from 'react';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { MOTIVOS_FILA } from '../types';
import type { MovimentoDoca } from '../types';
import { mensagemDoca, numeroDoca } from '../utils/doca';

interface Props {
  movimento: MovimentoDoca;
  onConfirmar: (motivo: string, detalhe: string) => Promise<void>;
  onFechar: () => void;
}

const titulos = {
  mover: 'Alterar ordem da fila', iniciar: 'Iniciar recebimento', pausar: 'Pausar recebimento',
  retomar: 'Retomar recebimento', finalizar: 'Finalizar recebimento', cancelar: 'Cancelar recebimento'
};
const campo = 'mt-1 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base focus:outline-2 focus:outline-[#09797a]';

export default function ConfirmarAcaoDoca({ movimento, onConfirmar, onFechar }: Props) {
  const { item, acao, destino } = movimento;
  const [motivo, setMotivo] = useState('');
  const [detalhe, setDetalhe] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const motivoLivre = acao === 'cancelar' || acao === 'pausar';
  const mover = acao === 'mover';

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado) return;
    if (((mover || motivoLivre) && !motivo.trim()) || (motivo === 'Outros' && !detalhe.trim())) {
      setErro('Preencha a justificativa para continuar.');
      return;
    }
    setErro('');
    setOcupado(true);
    try {
      await onConfirmar(motivo.trim(), detalhe.trim());
    } catch (falha) {
      setErro(mensagemDoca(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <ModalTelaCheia titulo={titulos[acao]} onVoltar={() => { if (!ocupado) onFechar(); }}>
      <form onSubmit={enviar} className="mx-auto max-w-xl p-3 sm:p-6">
        <fieldset disabled={ocupado} className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900">
          <div>
            <p className="font-black">{numeroDoca(item.numero)} · {item.razao_social}</p>
            {mover && <p className="mt-1 text-sm">Da {item.posicao}ª para a {destino?.posicao}ª posição do dia.</p>}
          </div>
          {mover && <label className="block text-sm font-bold">Justificativa
            <select required value={motivo} onChange={e => setMotivo(e.target.value)} className={campo}>
              <option value="">Selecione o motivo</option>
              {MOTIVOS_FILA.map(opcao => <option key={opcao}>{opcao}</option>)}
            </select>
          </label>}
          {mover && motivo === 'Outros' && <label className="block text-sm font-bold">Descreva o motivo
            <textarea required maxLength={400} rows={3} value={detalhe} onChange={e => setDetalhe(e.target.value)} className={campo} />
          </label>}
          {motivoLivre && <label className="block text-sm font-bold">Justificativa
            <textarea required maxLength={500} rows={3} value={motivo} onChange={e => setMotivo(e.target.value)} className={campo} />
          </label>}
          {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onFechar} className="min-h-12 rounded-xl border px-4 font-bold active:scale-95 transition-all">Voltar</button>
            <button type="submit" className="min-h-12 rounded-xl bg-[#09797a] px-4 font-bold text-white hover:bg-[#075f60] active:scale-95 transition-all">
              {ocupado ? 'Salvando…' : 'Confirmar'}
            </button>
          </div>
        </fieldset>
      </form>
    </ModalTelaCheia>
  );
}
