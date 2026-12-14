import { useEffect, useState } from 'react';
import type { PointerEvent } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { docaService } from '../services/docaService';
import type { AgendamentoPosicionado, EventoDoca, MovimentoDoca } from '../types';
import { ACOES_DOCA, chegadaDoca, dataDoca, formatarCnpj, mensagemDoca, numeroDoca, registroDoca, STATUS_DOCA } from '../utils/doca';

interface Props {
  item: AgendamentoPosicionado;
  anterior?: AgendamentoPosicionado;
  seguinte?: AgendamentoPosicionado;
  ocupado: boolean;
  destacado: boolean;
  onAcao: (movimento: MovimentoDoca) => void;
  onArrastar: (evento: PointerEvent<HTMLButtonElement>, item: AgendamentoPosicionado) => void;
  onArrastarSobre: (evento: PointerEvent<HTMLButtonElement>) => void;
  onSoltar: (evento: PointerEvent<HTMLButtonElement>) => void;
  onCancelarArrasto: () => void;
}

const botao = 'inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-bold transition-all active:scale-95 disabled:opacity-45';
const primario = `${botao} border-transparent bg-[#09797a] text-white hover:bg-[#075f60]`;

function HistoricoDoca({ id }: { id: string }) {
  const [eventos, setEventos] = useState<EventoDoca[]>();
  const [erro, setErro] = useState('');

  useEffect(() => {
    const controle = new AbortController();
    docaService.historico(id, controle.signal).then(setEventos).catch(falha => {
      if (!controle.signal.aborted) setErro(mensagemDoca(falha));
    });
    return () => controle.abort();
  }, [id]);

  if (erro) return <p role="alert" className="mt-2 text-sm text-red-800">{erro}</p>;
  if (!eventos) return <p role="status" className="mt-2 text-sm">Carregando histórico…</p>;
  return (
    <ul className="mt-2 space-y-2 text-sm">
      {eventos.map(evento => (
        <li key={evento.id} className="rounded-xl bg-slate-100 p-2">
          <p className="font-bold">{ACOES_DOCA[evento.acao]}{evento.posicao_nova !== null && ` · ${evento.posicao_anterior}ª → ${evento.posicao_nova}ª`}</p>
          <p>{registroDoca(evento.criado_em)} · {evento.responsavel}</p>
          {evento.motivo && <p className="break-words">{evento.motivo}</p>}
        </li>
      ))}
    </ul>
  );
}

export default function CartaoDoca({
  item, anterior, seguinte, ocupado, destacado, onAcao, onArrastar, onArrastarSobre, onSoltar, onCancelarArrasto
}: Props) {
  const [historico, setHistorico] = useState(false);
  const fila = item.status === 'fila';
  const emOperacao = item.status === 'andamento' || item.status === 'pausado';
  const codigo = numeroDoca(item.numero);

  return (
    <article data-agendamento-doca={item.id} className={`min-w-0 rounded-2xl border bg-white p-4 shadow-sm
      ${destacado ? 'border-[#09797a] ring-2 ring-teal-300' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-black text-[#09797a]">{codigo} {fila && `· ${item.posicao}º na fila`}</p>
        <span className="rounded-lg bg-teal-50 px-2 py-1 text-xs font-bold text-teal-950">{STATUS_DOCA[item.status]}</span>
      </div>
      <h3 className="mt-2 break-words text-lg font-black">{item.razao_social}</h3>
      <p className="break-words text-sm text-slate-700">CNPJ {formatarCnpj(item.cnpj)} · NF {item.numero_nota} · Emissão {dataDoca(item.emissao_nota)}</p>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="font-bold">Chegada prevista</dt><dd>{chegadaDoca(item.chegada_prevista)}</dd></div>
        <div><dt className="font-bold">Agendado por</dt><dd className="break-words">{item.responsavel} · {registroDoca(item.criado_em)}</dd></div>
        {item.placa && <div><dt className="font-bold">Placa</dt><dd>{item.placa}</dd></div>}
        {item.motorista && <div><dt className="font-bold">Motorista</dt><dd className="break-words">{item.motorista}</dd></div>}
        {item.iniciado_em && <div><dt className="font-bold">Início</dt><dd>{registroDoca(item.iniciado_em)}</dd></div>}
        {item.encerrado_em && <div><dt className="font-bold">Encerramento</dt><dd>{registroDoca(item.encerrado_em)}</dd></div>}
      </dl>
      {item.motivo_status && <p className="mt-2 break-words rounded-xl bg-amber-50 p-2 text-sm text-amber-950"><strong>Justificativa</strong> {item.motivo_status}</p>}
      {(fila || emOperacao) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {fila && (
            <>
              <button type="button" className={`${botao} touch-none cursor-grab`} disabled={ocupado || (!anterior && !seguinte)}
                aria-label={`Arrastar ${codigo} na fila`} title="Arraste o cartão para a posição desejada"
                onPointerDown={evento => onArrastar(evento, item)} onPointerMove={onArrastarSobre}
                onPointerUp={onSoltar} onPointerCancel={onCancelarArrasto}>
                <GripVertical size={20} aria-hidden="true" />
              </button>
              <button type="button" className={botao} disabled={ocupado || !anterior}
                aria-label={`Subir ${codigo}`} onClick={() => onAcao({ item, acao: 'mover', destino: anterior })}><ArrowUp size={17} aria-hidden="true" /></button>
              <button type="button" className={botao} disabled={ocupado || !seguinte}
                aria-label={`Descer ${codigo}`} onClick={() => onAcao({ item, acao: 'mover', destino: seguinte })}><ArrowDown size={17} aria-hidden="true" /></button>
              <button type="button" className={primario} disabled={ocupado || item.posicao !== 1}
                onClick={() => onAcao({ item, acao: 'iniciar' })}>Iniciar recebimento</button>
            </>
          )}
          {emOperacao && (
            <>
              <button type="button" className={primario} disabled={ocupado} onClick={() => onAcao({ item, acao: 'finalizar' })}>Finalizar</button>
              <button type="button" className={botao} disabled={ocupado}
                onClick={() => onAcao({ item, acao: item.status === 'pausado' ? 'retomar' : 'pausar' })}>
                {item.status === 'pausado' ? 'Retomar' : 'Pausar'}
              </button>
            </>
          )}
          <button type="button" className={`${botao} text-red-700`} disabled={ocupado}
            onClick={() => onAcao({ item, acao: 'cancelar' })}>Cancelar</button>
        </div>
      )}
      <details className="mt-3" onToggle={evento => setHistorico(evento.currentTarget.open)}>
        <summary className="cursor-pointer py-2 text-sm font-bold text-slate-700">Histórico de ações</summary>
        {historico && <HistoricoDoca key={item.revisao} id={item.id} />}
      </details>
    </article>
  );
}
