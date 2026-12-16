import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '../../components/ui/PageHeader';
import { SegmentedTabs } from '../../components/ui/SegmentedTabs';
import { useSessao } from '../../lib/sessao/useSessao';
import EnderecosOsa from './operacao/EnderecosOsa';
import IndicadoresOsa from './operacao/IndicadoresOsa';
import OcorrenciasOsa from './operacao/OcorrenciasOsa';
import PosicaoOsa from './operacao/PosicaoOsa';
import RondasOsa from './operacao/RondasOsa';
import { osaService } from './operacao/service';
import type { Endereco } from './operacao/tipos';
import { botao, campo, instante, mensagem, painel } from './operacao/visual';
import { rupturaService } from './services/rupturaService';
import type { RupturaAuditoria } from './types/ruptura.types';

type Aba = 'rondas' | 'ocorrencias' | 'enderecos' | 'estoque' | 'indicadores';
const abas: { id: Aba; label: string }[] = [
  { id:'rondas',label:'Rondas' }, { id:'ocorrencias',label:'Ocorrências' },
  { id:'enderecos',label:'Endereços e mix' }, { id:'estoque',label:'Posição de estoque' },
  { id:'indicadores',label:'Indicadores e relatórios' }
];

function HistoricoAnterior() {
  const [itens,setItens] = useState<RupturaAuditoria[]>();
  const [erro,setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    rupturaService.listarAuditorias().then(lista => { if (ativo) setItens(lista); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, []);
  if (erro) return <p role="alert" className="mt-2 text-red-800">{erro}</p>;
  if (!itens) return <p role="status" className="mt-2 text-sm">Carregando auditorias anteriores…</p>;
  return <ul className="mt-2 divide-y divide-slate-200">
    {itens.map(item => <li className="py-2 text-sm" key={item.id}>
      <strong>{item.codigo_customizado} · {item.departamento || item.setor_nome}</strong>
      <p>{instante(item.created_at)} · {item.status} · {item.total_itens_auditados} auditados · {item.total_rupturas} rupturas</p>
    </li>)}
    {!itens.length && <li className="text-sm">Nenhuma auditoria anterior.</li>}
  </ul>;
}

export default function RupturaGondola({ onVoltarParaHome }: { usuarioLogadoId: string; onVoltarParaHome: () => void }) {
  const { empresaAtiva } = useSessao();
  const [aba,setAba] = useState<Aba>('rondas');
  const [enderecos,setEnderecos] = useState<Endereco[]>();
  const [loja,setLoja] = useState('');
  const [erro,setErro] = useState('');
  const [legado,setLegado] = useState(false);
  const empresa = empresaAtiva?.nome_fantasia ?? '';
  const carregar = useCallback(async () => {
    try {
      const locais = await osaService.enderecos();
      setEnderecos(locais);
      setLoja(anterior => locais.some(item => item.loja === anterior) ? anterior : locais[0]?.loja ?? empresa.toUpperCase());
      setErro('');
      return locais;
    } catch (falha) {
      setErro(mensagem(falha));
      return [];
    }
  }, [empresa]);
  useEffect(() => { if (empresaAtiva?.id) void carregar(); }, [empresaAtiva?.id,carregar]);
  const lojas = [...new Set(enderecos?.map(item => item.loja) ?? [])];
  const filial = lojas.includes(loja) ? loja : lojas[0] ?? empresa.toUpperCase();
  return (
    <main className="min-h-dvh bg-slate-100 text-slate-900">
      <PageHeader titulo="Ruptura de Gôndola" subtitulo={empresa} onVoltar={onVoltarParaHome} />
      <div className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6">
        {erro && <div className="rounded-xl bg-red-50 p-3 text-red-800" role="alert">
          <p>{erro}</p><button type="button" className={`${botao} mt-2`} onClick={() => void carregar()}>Tentar novamente</button>
        </div>}
        {!enderecos && !erro && <p role="status">Carregando endereços…</p>}
        {enderecos && <>
          {lojas.length > 0 && <label className="block max-w-sm text-sm font-bold">Loja
            <select className={campo} value={filial} onChange={e => setLoja(e.target.value)}>
              {lojas.map(item => <option key={item}>{item}</option>)}
            </select>
          </label>}
          <SegmentedTabs<Aba> opcoes={abas} valor={aba} onChange={setAba} />
          {!lojas.length && aba !== 'enderecos' && <div className={painel}>
            <p>Cadastre o primeiro endereço da loja para começar.</p>
            {aba === 'rondas' && <button type="button" className={`${botao} mt-2`} onClick={() => setAba('enderecos')}>Abrir Endereços e mix</button>}
          </div>}
          {aba === 'enderecos' && <EnderecosOsa key={filial} empresa={empresa} loja={filial}
            enderecos={enderecos.filter(item => item.loja === filial)} onSalvar={async id => {
              const lista = await carregar();
              const novo = lista.find(item => item.id === id);
              if (novo) setLoja(novo.loja);
            }} />}
          {lojas.length > 0 && (
            <>
              {aba === 'rondas' && <RondasOsa loja={filial} enderecos={enderecos} onMudarLoja={setLoja} />}
              {aba === 'ocorrencias' && <OcorrenciasOsa key={filial} loja={filial} enderecos={enderecos} />}
              {aba === 'estoque' && <PosicaoOsa key={filial} loja={filial} />}
              {aba === 'indicadores' && <IndicadoresOsa key={filial} empresa={empresa} loja={filial} enderecos={enderecos} />}
            </>
          )}
        </>}
        <details className={painel} onToggle={e => setLegado(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-bold">Histórico de auditorias do módulo anterior</summary>
          {legado && <HistoricoAnterior />}
        </details>
      </div>
    </main>
  );
}
