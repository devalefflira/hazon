import { useEffect, useState } from 'react';
import { osaService } from './service';
import type { Checagem, Endereco, MixItem, Ocorrencia, Ronda } from './tipos';
import { indicadoresOsa } from '../utils/indicadoresOsa';
import { campo, hojeLoja, instante, mensagem, painel, primario, rotulosEstado, rotulosResultado } from './visual';

interface Dados { rondas: Ronda[]; checagens: Checagem[]; ocorrencias: Ocorrencia[]; mix: MixItem[] }

export default function IndicadoresOsa({ empresa, loja, enderecos }: { empresa: string; loja: string; enderecos: Endereco[] }) {
  const [dados,setDados] = useState<Dados>();
  const [inicio,setInicio] = useState(hojeLoja);
  const [fim,setFim] = useState(hojeLoja);
  const [area,setArea] = useState('');
  const [busca,setBusca] = useState('');
  const [erro,setErro] = useState('');
  const [exportando,setExportando] = useState(false);
  useEffect(() => {
    if (!inicio || !fim || inicio > fim) return;
    let ativo = true;
    void (async () => {
      try {
        const periodo = { inicio, fim };
        const [rondas, ocorrencias, mix] = await Promise.all([
          osaService.rondas(loja, periodo), osaService.ocorrencias(loja, periodo), osaService.mix()
        ]);
        const checagens = await osaService.checagensEmLote(rondas.map(item => item.id));
        if (ativo) setDados({ rondas, checagens, ocorrencias, mix });
      } catch (falha) { if (ativo) setErro(mensagem(falha)); }
    })();
    return () => { ativo = false; };
  }, [loja,inicio,fim]);
  const filtrados = enderecos.filter(item => item.loja === loja && (!area || item.area === area));
  const locais = new Map(filtrados.map(item => [item.id,item]));
  const porRonda = new Map(dados?.rondas.filter(item => !area || item.endereco_area === area).map(item => [item.id,item]));
  const corresponde = (valor: string) => valor.toLowerCase().includes(busca.trim().toLowerCase());
  const observacoes = (dados?.checagens ?? []).filter(item => porRonda.has(item.ronda_id) && corresponde(`${item.codigo} ${item.descricao}`));
  const ocorrencias = (dados?.ocorrencias ?? []).filter(item => (!area || locais.has(item.endereco_id))
    && corresponde(`${item.produtos?.codprod ?? ''} ${item.produtos?.descricao ?? ''}`));
  const metr = indicadoresOsa(observacoes,ocorrencias,dados?.mix ?? [],filtrados,hojeLoja());
  const ultimas = new Map<string,Checagem>();
  for (const item of observacoes) {
    const ronda = porRonda.get(item.ronda_id);
    if (!ronda || !item.esperado || !item.verificado_em) continue;
    const chave = `${ronda.endereco_id}:${item.produto_id}`;
    const anterior = ultimas.get(chave);
    if (!anterior?.verificado_em || anterior.verificado_em < item.verificado_em) ultimas.set(chave,item);
  }
  const porProduto = new Map<string,{ disponiveis: number; faltas: number; pendentes: number }>();
  for (const item of metr.mixAtivo.filter(linha => corresponde(`${linha.produtos?.codprod ?? ''} ${linha.produtos?.descricao ?? ''}`))) {
    const total = porProduto.get(item.produto_id) ?? { disponiveis: 0, faltas: 0, pendentes: 0 };
    const checado = ultimas.get(`${item.endereco_id}:${item.produto_id}`);
    if (!checado) total.pendentes++;
    else if (checado.resultado === 'disponivel' || checado.resultado === 'baixo') total.disponiveis++;
    else total.faltas++;
    porProduto.set(item.produto_id,total);
  }
  const produtos = [...porProduto.values()];
  const disponiveis = produtos.filter(item => item.disponiveis > 0).length;
  const indisponiveis = produtos.filter(item => !item.disponiveis && !item.pendentes).length;
  const percentual = (valor: number, total: number) => total ? (valor / total).toLocaleString('pt-BR', { style:'percent',maximumFractionDigits:1 }) : '—';
  const metricas = [
    ['Cobertura das rondas', percentual(metr.conferidas,metr.esperadas)],
    ['Ruptura por endereço', percentual(metr.faltas,metr.conferidas)],
    ['Disponíveis em algum ponto conferido', String(disponiveis)], ['Sem produto nos pontos ativos conferidos', String(indisponiveis)],
    ['Produtos com disponibilidade em apuração', String(produtos.length-disponiveis-indisponiveis)],
    ['Ocorrências vencidas',String(metr.vencidas)], ['Reincidências no mesmo ponto',String(metr.reincidencias)],
    ['Tempo médio de resolução', metr.tempoMedio === null ? '—' : `${Math.round(metr.tempoMedio)} min`]
  ];

  async function pdf() {
    setExportando(true);
    try {
      const [{default: jsPDF},{default:autoTable}] = await Promise.all([import('jspdf'),import('jspdf-autotable')]);
      const doc = new jsPDF({ orientation:'landscape' });
      doc.setFontSize(16).text('Auditoria de Ruptura de Gôndola', 12, 13);
      doc.setFontSize(10).text(doc.splitTextToSize(`${empresa} · ${loja} · ${inicio} a ${fim}${area ? ` · ${area}` : ''}`, 273),12,20);
      autoTable(doc,{startY:30,head:[['Indicador','Resultado']],body:metricas,headStyles:{fillColor:'#09797a'}});
      autoTable(doc,{head:[['Endereço','Produto','Resultado','Verificado em']],body:observacoes.map(item => [
        porRonda.get(item.ronda_id)?.endereco_codigo ?? '—',item.descricao,item.resultado ? rotulosResultado[item.resultado] : 'Pendente',
        item.verificado_em ? instante(item.verificado_em) : '—'
      ]),headStyles:{fillColor:'#09797a'}});
      autoTable(doc,{head:[['Ocorrência','Endereço','Situação','Responsável','Prazo']],body:ocorrencias.map(item => [
        item.produtos?.descricao ?? item.produto_id,locais.get(item.endereco_id)?.codigo ?? '—',rotulosEstado[item.estado],
        item.responsavel ?? '—',item.prazo ? instante(item.prazo) : '—'
      ]),headStyles:{fillColor:'#09797a'}});
      doc.save('Ruptura_de_Gondola.pdf');
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setExportando(false); }
  }
  return <section className="space-y-3" aria-label="Indicadores e relatórios">
    <div className={`${painel} grid gap-2 sm:grid-cols-2 lg:grid-cols-4`}>
      <label className="text-sm font-bold">Data inicial<input type="date" className={campo} value={inicio} onChange={e => { setDados(undefined); setErro(''); setInicio(e.target.value); }} /></label>
      <label className="text-sm font-bold">Data final<input type="date" className={campo} min={inicio} value={fim} onChange={e => { setDados(undefined); setErro(''); setFim(e.target.value); }} /></label>
      <label className="text-sm font-bold">Área<select className={campo} value={area} onChange={e => setArea(e.target.value)}><option value="">Todas</option>
        {[...new Set(enderecos.filter(item => item.loja === loja).map(item => item.area))].sort().map(item => <option key={item}>{item}</option>)}</select></label>
      <label className="text-sm font-bold">Produto<input className={campo} type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Descrição ou código" /></label>
    </div>
    {erro && <p role="alert" className="text-red-800">{erro}</p>}
    {(!inicio || !fim || inicio > fim) ? <p role="alert">Informe um período válido.</p> : !dados ? (
      !erro && <p role="status">Carregando indicadores…</p>
    ) : <>
      <p className="text-sm text-slate-700">{area ? 'Disponibilidade nos pontos da área filtrada.' : 'Disponibilidade na loja.'} Considera o mix ativo e a última conferência de cada ponto no período.</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{metricas.map(([nome,valor]) => <div key={nome} className={painel}>
        <p className="text-sm">{nome}</p><strong className="text-xl text-[#09797a]">{valor}</strong></div>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black">Prévia das conferências</h2>
        <button type="button" className={primario} disabled={exportando} onClick={() => void pdf()}>Baixar PDF</button></div>
      <div className="overflow-x-auto whitespace-nowrap rounded-xl border">
        <table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>
          {['Endereço','Produto','Resultado','Verificado em'].map(item => <th key={item} className="p-2">{item}</th>)}
        </tr></thead><tbody>{observacoes.slice(0,50).map(item => <tr key={`${item.ronda_id}:${item.produto_id}`}>
          <td className="p-2">{porRonda.get(item.ronda_id)?.endereco_codigo}</td><td className="p-2">{item.descricao}</td>
          <td className="p-2">{item.resultado ? rotulosResultado[item.resultado] : 'Pendente'}</td>
          <td className="p-2">{item.verificado_em ? instante(item.verificado_em) : '—'}</td>
        </tr>)}</tbody></table>
      </div>
      {observacoes.length > 50 && <p className="text-sm">Primeiras 50 conferências na prévia. O PDF inclui todas.</p>}
    </>}
  </section>;
}
