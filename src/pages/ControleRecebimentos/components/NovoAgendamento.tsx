import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useSessao } from '../../../lib/sessao/useSessao';
import { docaService } from '../services/docaService';
import type { DadosAgendamento } from '../types';
import { hojeNaDoca, mensagemDoca, normalizarCnpj } from '../utils/doca';

const campo = 'mt-1 block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base focus:outline-2 focus:outline-[#09797a]';
const painel = 'grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2';
const botao = 'min-h-12 rounded-xl px-4 font-bold transition-all active:scale-95 disabled:opacity-50';

export default function NovoAgendamento() {
  const navegar = useNavigate();
  const { empresaAtiva } = useSessao();
  const [dados, setDados] = useState<DadosAgendamento>({
    cnpj: '', razao_social: '', numero_nota: '', emissao_nota: '',
    placa: '', motorista: '', chegada_prevista: ''
  });
  const [diaChegada, setDiaChegada] = useState(hojeNaDoca);
  const [horaChegada, setHoraChegada] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const voltar = () => navegar('/controle-recebimentos');
  const alterar = (campo: keyof DadosAgendamento, valor: string) => setDados(atual => ({ ...atual, [campo]: valor }));

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvando) return;
    setErro('');
    if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(normalizarCnpj(dados.cnpj))) {
      setErro('Informe um CNPJ de 14 caracteres. Os dois últimos devem ser números.');
      return;
    }
    if (!dados.razao_social.trim() || !/^\d{1,9}$/.test(dados.numero_nota.trim())) {
      setErro('Informe a razão social e o número da nota fiscal com até 9 dígitos.');
      return;
    }
    if (dados.placa && !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(dados.placa.toUpperCase().replace(/[- ]/g, ''))) {
      setErro('Confira a placa do veículo.');
      return;
    }

    setSalvando(true);
    try {
      await docaService.agendar({ ...dados, chegada_prevista: `${diaChegada}T${horaChegada}` });
      navegar('/controle-recebimentos', { replace: true, state: { agendado: true } });
    } catch (falha) {
      setErro(mensagemDoca(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main className="min-h-dvh bg-slate-100 text-slate-900">
      <PageHeader titulo="Novo agendamento" subtitulo={empresaAtiva?.nome_fantasia} onVoltar={salvando ? undefined : voltar} />
      <form onSubmit={salvar} className="mx-auto max-w-3xl space-y-4 p-3 sm:p-6">
        <fieldset disabled={salvando} className="min-w-0 space-y-4">
          <section className={painel} aria-label="Fornecedor">
            <h2 className="font-black sm:col-span-2">Fornecedor</h2>
            <label className="min-w-0 text-sm font-semibold">CNPJ
              <input value={dados.cnpj} onChange={e => alterar('cnpj', e.target.value)} maxLength={22} autoComplete="off" required className={campo} />
            </label>
            <label className="min-w-0 text-sm font-semibold">Razão social
              <input value={dados.razao_social} onChange={e => alterar('razao_social', e.target.value)} maxLength={200} required className={campo} />
            </label>
          </section>
          <section className={painel} aria-label="Nota fiscal">
            <h2 className="font-black sm:col-span-2">Nota fiscal</h2>
            <label className="min-w-0 text-sm font-semibold">Número da nota
              <input inputMode="numeric" value={dados.numero_nota} onChange={e => alterar('numero_nota', e.target.value)} maxLength={9} required className={campo} />
            </label>
            <label className="min-w-0 text-sm font-semibold">Data de emissão
              <input type="date" value={dados.emissao_nota} onChange={e => alterar('emissao_nota', e.target.value)} required className={campo} />
            </label>
          </section>
          <section className={painel} aria-label="Caminhão">
            <h2 className="font-black sm:col-span-2">Caminhão</h2>
            <label className="min-w-0 text-sm font-semibold">Placa do veículo <span className="font-normal">(opcional)</span>
              <input value={dados.placa} onChange={e => alterar('placa', e.target.value.toUpperCase())} maxLength={8} className={campo} />
            </label>
            <label className="min-w-0 text-sm font-semibold">Nome do motorista <span className="font-normal">(opcional)</span>
              <input value={dados.motorista} onChange={e => alterar('motorista', e.target.value)} maxLength={120} className={campo} />
            </label>
          </section>
          <section className={painel} aria-label="Chegada">
            <h2 className="font-black sm:col-span-2">Chegada prevista</h2>
            <label className="min-w-0 text-sm font-semibold">Data prevista
              <input type="date" value={diaChegada} onChange={e => setDiaChegada(e.target.value)} required className={campo} />
            </label>
            <label className="min-w-0 text-sm font-semibold">Hora aproximada
              <input type="time" value={horaChegada} onChange={e => setHoraChegada(e.target.value)} required className={campo} />
            </label>
          </section>
          {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{erro}</p>}
          <div className="flex flex-wrap justify-end gap-2 pb-4">
            <button type="button" onClick={voltar} className={`${botao} border border-slate-300 bg-white text-slate-800`}>Cancelar agendamento</button>
            <button type="submit" className={`${botao} bg-[#09797a] text-white hover:bg-[#075f60]`}>{salvando ? 'Agendando…' : 'Agendar'}</button>
          </div>
        </fieldset>
      </form>
    </main>
  );
}
