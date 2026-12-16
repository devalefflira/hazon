import { useEffect, useMemo, useState } from 'react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { osaService } from './service';
import type { Checagem, Endereco, PosicaoEstoque, Resultado, Ronda, SaldoEstoque } from './tipos';
import { botao, campo, defasado, instante, mensagem, painel, primario, quantidade, qrEndereco, rotulosResultado } from './visual';

function Conferencia({ id, endereco, onVoltar }: { id: string; endereco: Endereco; onVoltar: () => void }) {
  const [itens,setItens] = useState<Checagem[]>();
  const [estoque,setEstoque] = useState<{ posicao: PosicaoEstoque; saldos: SaldoEstoque[] }>();
  const [quantidades,setQuantidades] = useState<Record<string,string>>({});
  const [busca,setBusca] = useState('');
  const [extras,setExtras] = useState(false);
  const [ocupado,setOcupado] = useState(false);
  const [erro,setErro] = useState('');
  const [erroSaldo,setErroSaldo] = useState('');
  useEffect(() => {
    let ativo = true;
    osaService.checagens(id).then(lista => { if (ativo) setItens(lista); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    void (async () => {
      try {
        const posicao = await osaService.ultimaPosicao(endereco.loja);
        if (posicao) {
          const saldos = await osaService.saldos(posicao.id);
          if (ativo) setEstoque({ posicao, saldos });
        }
      } catch (falha) { if (ativo) setErroSaldo(mensagem(falha)); }
    })();
    return () => { ativo = false; };
  }, [id,endereco.loja]);

  const saldosPorProduto = useMemo(() => {
    const mapa = new Map<string, SaldoEstoque[]>();
    for (const item of estoque?.saldos ?? []) {
      const linhas = mapa.get(item.produto_id) ?? [];
      linhas.push(item);
      mapa.set(item.produto_id, linhas);
    }
    return mapa;
  }, [estoque]);

  async function marcar(produto: string, resultado: Resultado) {
    if (ocupado) return;
    const texto = quantidades[produto]?.trim().replace(',','.');
    const qtd = texto ? Number(texto) : null;
    if (qtd !== null && (!Number.isFinite(qtd) || qtd < 0)) { setErro('Informe uma quantidade válida.'); return; }
    setOcupado(true); setErro('');
    try {
      await osaService.checar(id, produto, resultado, resultado === 'vazio' ? 0 : qtd);
      setItens(await osaService.checagens(id));
      if (resultado === 'fora_mix') setExtras(false);
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  async function concluir() {
    if (!itens || ocupado) return;
    if (itens.some(item => item.esperado && !item.resultado) && !window.confirm('Encerrar a ronda com itens não verificados?')) return;
    setOcupado(true);
    try { await osaService.fecharRonda(id); onVoltar(); }
    catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  const esperados = itens?.filter(item => item.esperado) ?? [];
  return <section className="space-y-3">
    <header className={painel}>
      <h2 className="text-lg font-black">{endereco.codigo} · {endereco.area}</h2>
      <p className="text-sm">{[endereco.corredor,endereco.lado,endereco.estrutura,endereco.posicao].filter(Boolean).join(' · ')}</p>
      <p className="mt-1 font-bold">{esperados.filter(item => item.resultado).length} de {esperados.length} produtos conferidos</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={botao} type="button" disabled={ocupado} onClick={onVoltar}>Pausar e voltar</button>
        <button className={primario} type="button" disabled={ocupado || !itens} onClick={() => void concluir()}>Concluir ronda</button>
      </div>
    </header>
    <label className="block text-sm font-bold">Filtrar itens da prateleira<input type="search" className={campo} value={busca} onChange={e => setBusca(e.target.value)} /></label>
    {erro && <p role="alert" className="text-red-800">{erro}</p>}
    {erroSaldo && <p role="status" className="text-amber-900">Saldo indisponível. {erroSaldo}</p>}
    {!itens && !erro && <p role="status">Carregando mix da ronda…</p>}
    <button className={botao} type="button" disabled={ocupado || !itens} onClick={() => setExtras(!extras)}>Registrar produto fora do mix</button>
    {extras && <fieldset disabled={ocupado}><SeletorProdutoScanner tituloCard="Produto encontrado" onSelecionarProduto={p => void marcar(p.id,'fora_mix')} selecionarAoEnter exibirDescricaoCompleta /></fieldset>}
    {itens?.filter(item => `${item.codigo} ${item.descricao}`.toLowerCase().includes(busca.trim().toLowerCase())).map(item => {
      const linhas = saldosPorProduto.get(item.produto_id);
      const saldo = linhas?.reduce((total,linha) => total + Number(linha.saldo),0);
      return <article key={item.produto_id} className={`${painel} space-y-2`}>
        <div className="flex flex-wrap justify-between gap-1"><strong className="break-words">{item.descricao}</strong>
          <span className="rounded-lg bg-teal-50 px-2 py-1 text-sm font-bold">{item.resultado ? rotulosResultado[item.resultado] : 'Pendente'}</span></div>
        <p className="text-sm">Cód. {item.codigo} · {item.unidade || 'UN'}{item.exposicao ? ` · ${item.exposicao}` : ''}{item.minimo !== null ? ` · Mínimo ${quantidade.format(item.minimo)}` : ''}</p>
        {item.esperado && <>
          <label className="block max-w-44 text-sm font-semibold">Quantidade observada
            <input className={campo} inputMode="decimal" placeholder="Opcional" value={quantidades[item.produto_id] ?? item.quantidade?.toString() ?? ''}
              onChange={e => setQuantidades({ ...quantidades, [item.produto_id]: e.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">{(['disponivel','baixo','vazio','fora_local'] as const).map(resultado =>
            <button type="button" key={resultado} className={item.resultado === resultado ? primario : botao} disabled={ocupado}
              aria-pressed={item.resultado === resultado} onClick={() => void marcar(item.produto_id,resultado)}>{rotulosResultado[resultado]}</button>
          )}</div>
        </>}
        {item.resultado && item.resultado !== 'disponivel' && <div className="rounded-xl bg-slate-100 p-2 text-sm">
          <strong>{saldo === undefined ? 'Sem saldo informado' : `ERP: ${quantidade.format(saldo)} ${item.unidade ?? 'UN'}`}</strong>
          {estoque && <span> · {instante(estoque.posicao.referencia)}{defasado(estoque.posicao.referencia) ? ' · desatualizado' : ''}</span>}
          {linhas?.some(linha => linha.local) && <ul>{linhas.map(linha => <li key={linha.local}>{linha.local || 'Loja'} · {quantidade.format(linha.saldo)}</li>)}</ul>}
          <p className="mt-1">Abra Ocorrências para registrar a conferência do estoque e a ação.</p>
        </div>}
      </article>;
    })}
  </section>;
}

export default function RondasOsa({ loja, enderecos, onMudarLoja }: { loja: string; enderecos: Endereco[]; onMudarLoja: (loja: string) => void }) {
  const [rondas,setRondas] = useState<Ronda[]>([]);
  const [ronda,setRonda] = useState<{ id: string; endereco: Endereco }>();
  const [codigo,setCodigo] = useState('');
  const [camera,setCamera] = useState(false);
  const [erro,setErro] = useState('');
  const [ocupado,setOcupado] = useState(false);
  const [versao,setVersao] = useState(0);
  const [mostrar,setMostrar] = useState('abertas');
  useEffect(() => {
    if (!loja) return;
    let ativo = true;
    osaService.rondas(loja).then(lista => { if (ativo) setRondas(lista); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, [loja,versao]);

  async function abrir(texto: string) {
    if (ocupado) return;
    const termo = texto.trim().toUpperCase();
    const local = enderecos.find(item => item.ativo && item.ambiente === 'venda' && (
      qrEndereco(item.id).toUpperCase() === termo || (item.loja === loja && item.codigo === termo)
    ));
    if (!local) { setErro('Endereço de venda ativo não encontrado. Confira o código e a loja.'); return; }
    setOcupado(true); setErro('');
    try {
      const id = await osaService.abrirRonda(local.id);
      onMudarLoja(local.loja);
      setRonda({ id, endereco: local });
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  if (ronda?.endereco.loja === loja) return <Conferencia id={ronda.id} endereco={ronda.endereco} onVoltar={() => {
    setRonda(undefined); setVersao(v => v + 1);
  }} />;

  return <section className="space-y-3">
    <div className={`${painel} space-y-3`}>
      <button type="button" className={primario} disabled={ocupado} onClick={() => setCamera(true)}>Escanear QR do endereço</button>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void abrir(codigo); }}>
        <label className="min-w-48 flex-1 text-sm font-bold">Código do endereço
          <input className={campo} value={codigo} onChange={e => setCodigo(e.target.value)} required placeholder="MER-C03-A-G02-P03" />
        </label>
        <button type="submit" className={botao} disabled={ocupado}>Abrir ronda</button>
      </form>
      <label className="block text-sm font-bold">Escolher endereço da loja
        <select className={campo} value="" onChange={e => { if (e.target.value) void abrir(e.target.value); }} disabled={ocupado}>
          <option value="">Selecione um endereço</option>
          {enderecos.filter(item => item.loja === loja && item.ativo && item.ambiente === 'venda').map(item =>
            <option key={item.id} value={item.codigo}>{item.codigo} · {item.area} · {item.estrutura}</option>)}
        </select>
      </label>
      {erro && <p role="alert" className="text-red-800">{erro}</p>}
    </div>
    <label className="block text-sm font-bold">Mostrar rondas<select className={campo} value={mostrar} onChange={e => setMostrar(e.target.value)}>
      <option value="abertas">Abertas</option><option value="concluidas">Concluídas</option>
    </select></label>
    {rondas.filter(item => Boolean(item.concluido_em) === (mostrar === 'concluidas')).map(item => <article className={`${painel} flex flex-wrap items-center justify-between gap-2`} key={item.id}>
      <div><strong>{item.endereco_codigo} · {item.endereco_area}</strong><p className="text-sm">{instante(item.criado_em)}</p></div>
      {!item.concluido_em && <button className={botao} type="button" disabled={ocupado} onClick={() => void abrir(qrEndereco(item.endereco_id))}>Continuar ronda</button>}
    </article>)}
    {camera && <BarcodeScannerModal somenteQr onScanSuccess={texto => void abrir(texto)} onFechar={() => setCamera(false)} />}
  </section>;
}
