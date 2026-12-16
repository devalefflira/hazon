import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { SeletorProdutoScanner } from '../../../components/SeletorProdutoScanner';
import type { ProdutoBusca } from '../../../components/SeletorProdutoScanner';
import { ModalTelaCheia } from '../../../components/ui/ModalTelaCheia';
import { osaService } from './service';
import type { Endereco, MixItem } from './tipos';
import { botao, campo, mensagem, painel, primario, qrEndereco } from './visual';

const tipos = ['Gôndola','Rack','Ponta','Palete','Ilha','Expositor','Refrigerador','Outro'];
const camposEndereco = [
  ['codigo','Código do endereço',true], ['area','Área',true], ['corredor','Corredor',false], ['lado','Lado',false],
  ['estrutura','Identificação da estrutura',true], ['posicao','Prateleira ou posição',false], ['referencia','Referência física',false]
] as const;

function FormEndereco({ loja, endereco, onFechar, onSalvar }: {
  loja: string; endereco?: Endereco; onFechar: () => void; onSalvar: (id: string) => Promise<void>
}) {
  const [dados, setDados] = useState<Omit<Endereco,'id'>>(() => {
    if (endereco) {
      const { id: _id, ...campos } = endereco;
      return campos;
    }
    return {
    loja, codigo: '', area: '', corredor: '', lado: '', estrutura: '', posicao: '', referencia: '', tipo: 'Gôndola', ambiente: 'venda', ativo: true
    };
  });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro('');
    try {
      const dadosLimpos = { ...dados, loja: dados.loja.trim().toUpperCase(), codigo: dados.codigo.trim().toUpperCase(),
        area: dados.area.trim(), estrutura: dados.estrutura.trim() };
      if (!dadosLimpos.loja || !dadosLimpos.area || !dadosLimpos.estrutura || !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(dadosLimpos.codigo)) {
        throw new Error('Informe loja, área, estrutura e um código de até 40 caracteres com letras, números ou hífen.');
      }
      const id = await osaService.salvarEndereco(dadosLimpos, endereco?.id);
      await onSalvar(id);
      onFechar();
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }
  return (
    <ModalTelaCheia titulo={endereco ? 'Editar endereço' : 'Novo endereço'} onVoltar={() => { if (!ocupado) onFechar(); }}>
      <form onSubmit={salvar} className="mx-auto max-w-3xl p-3 sm:p-6">
        <fieldset disabled={ocupado} className={`${painel} grid gap-3 sm:grid-cols-2`}>
          <label className="text-sm font-semibold">Loja
            <input value={dados.loja} readOnly={!!endereco} required maxLength={80} className={campo}
              onChange={e => setDados({ ...dados, loja: e.target.value })} />
          </label>
          <label className="text-sm font-semibold">Ambiente
            <select value={dados.ambiente} className={campo} onChange={e => setDados({ ...dados, ambiente: e.target.value as Endereco['ambiente'] })}>
              <option value="venda">Salão de vendas</option><option value="deposito">Depósito</option>
            </select>
          </label>
          <label className="text-sm font-semibold">Tipo de estrutura
            <select value={dados.tipo} className={campo} onChange={e => setDados({ ...dados, tipo: e.target.value })}>
              {tipos.map(tipo => <option key={tipo}>{tipo}</option>)}
            </select>
          </label>
          {camposEndereco.map(([chave, rotulo, obrigatorio]) => (
            <label key={chave} className="text-sm font-semibold">{rotulo}
              <input value={dados[chave] ?? ''} required={obrigatorio} maxLength={chave === 'codigo' ? 40 : 120}
                placeholder={chave === 'codigo' ? 'MER-C03-A-G02-P03' : undefined} className={campo}
                onChange={e => setDados({ ...dados, [chave]: e.target.value })} />
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={dados.ativo} onChange={e => setDados({ ...dados, ativo: e.target.checked })} /> Endereço ativo
          </label>
          {erro && <p role="alert" className="text-red-700 sm:col-span-2">{erro}</p>}
          <button className={`${primario} sm:col-span-2`} type="submit">{ocupado ? 'Salvando…' : 'Salvar endereço'}</button>
        </fieldset>
      </form>
    </ModalTelaCheia>
  );
}

function EditorMix({ endereco }: { endereco: Endereco }) {
  const [itens, setItens] = useState<MixItem[]>([]);
  const [produto, setProduto] = useState<ProdutoBusca | null>(null);
  const [dados, setDados] = useState({ ordem: '1', minimo: '', exposicao: 'principal' as MixItem['exposicao'], inicio: '', fim: '', ativo: true });
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let ativo = true;
    osaService.mix(endereco.id).then(lista => { if (ativo) setItens(lista); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, [endereco.id, versao]);

  function selecionar(novo: ProdutoBusca) {
    const existente = itens.find(item => item.produto_id === novo.id);
    setProduto(novo);
    setDados(existente ? {
      ordem: String(existente.ordem), minimo: existente.minimo?.toString() ?? '', exposicao: existente.exposicao,
      inicio: existente.inicio ?? '', fim: existente.fim ?? '', ativo: existente.ativo
    } : { ordem: String(Math.max(0, ...itens.map(item => item.ordem)) + 1), minimo: '', exposicao: 'principal', inicio: '', fim: '', ativo: true });
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!produto || ocupado) return;
    setOcupado(true);
    setErro('');
    try {
      await osaService.salvarMix({
        endereco_id: endereco.id, produto_id: produto.id, ordem: Number(dados.ordem),
        minimo: dados.minimo ? Number(dados.minimo) : null, exposicao: dados.exposicao,
        inicio: dados.inicio || null, fim: dados.fim || null, ativo: dados.ativo
      });
      setProduto(null);
      setVersao(v => v + 1);
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  return (
    <section className={`${painel} space-y-3`}>
      <h2 className="font-black">Mix esperado · {endereco.codigo}</h2>
      {!produto && <SeletorProdutoScanner key={versao} tituloCard="Vincular produto ao endereço" onSelecionarProduto={selecionar} selecionarAoEnter exibirDescricaoCompleta />}
      {produto && (
        <form onSubmit={salvar} className="space-y-3 rounded-xl bg-teal-50 p-3">
          <p className="break-words font-bold">{produto.descricao} · {produto.codprod}</p>
          <fieldset disabled={ocupado} className="grid gap-2 sm:grid-cols-3">
            <label className="text-sm font-semibold">Ordem
              <input className={campo} type="number" min={1} step={1} required value={dados.ordem} onChange={e => setDados({ ...dados, ordem: e.target.value })} />
            </label>
            <label className="text-sm font-semibold">Mínimo para reposição
              <input className={campo} type="number" min={0} step="any" value={dados.minimo} onChange={e => setDados({ ...dados, minimo: e.target.value })} />
            </label>
            <label className="text-sm font-semibold">Exposição
              <select className={campo} value={dados.exposicao} onChange={e => setDados({ ...dados, exposicao: e.target.value as MixItem['exposicao'] })}>
                <option value="principal">Principal</option><option value="extra">Extra</option>
              </select>
            </label>
            <label className="text-sm font-semibold">Início da vigência
              <input className={campo} type="date" value={dados.inicio} onChange={e => setDados({ ...dados, inicio: e.target.value })} />
            </label>
            <label className="text-sm font-semibold">Fim da vigência
              <input className={campo} type="date" min={dados.inicio || undefined} value={dados.fim} onChange={e => setDados({ ...dados, fim: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={dados.ativo} onChange={e => setDados({ ...dados, ativo: e.target.checked })} /> Vínculo ativo
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primario} disabled={ocupado}>Salvar vínculo</button>
            <button type="button" className={botao} onClick={() => setProduto(null)} disabled={ocupado}>Voltar</button>
          </div>
        </form>
      )}
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      <ul className="divide-y divide-slate-200">
        {itens.map(item => (
          <li key={item.produto_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span><strong>{item.ordem}. {item.produtos?.descricao ?? 'Produto indisponível'}</strong><br />
              {item.exposicao} · mínimo {item.minimo ?? '—'} · {item.ativo ? 'Ativo' : 'Inativo'}</span>
            {item.produtos && <button type="button" className={botao} disabled={ocupado} onClick={() => item.produtos && selecionar(item.produtos)}>Editar</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function EnderecosOsa({ empresa, loja, enderecos, onSalvar }: {
  empresa: string; loja: string; enderecos: Endereco[]; onSalvar: (id: string) => Promise<void>
}) {
  const [selecionado, setSelecionado] = useState('');
  const [edicao, setEdicao] = useState<Endereco | null>();
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [imprimindo, setImprimindo] = useState(false);
  const aberto = enderecos.find(item => item.id === selecionado);
  const filtrados = enderecos.filter(item => `${item.codigo} ${item.area} ${item.estrutura}`.toLowerCase().includes(busca.trim().toLowerCase()));

  async function imprimir(itens: Endereco[]) {
    setImprimindo(true);
    setErro('');
    try {
      const [{ default: QRCode }, { default: jsPDF }] = await Promise.all([import('qrcode'), import('jspdf')]);
      const doc = new jsPDF();
      for (const [i, endereco] of itens.entries()) {
        if (i > 0 && i % 12 === 0) doc.addPage();
        const x = 10 + i % 2 * 97;
        const y = 10 + Math.floor(i % 12 / 2) * 45;
        const qr = await QRCode.toDataURL(qrEndereco(endereco.id), { width: 360, margin: 3 });
        doc.setDrawColor('#9eafb6').roundedRect(x, y, 92, 42, 2, 2);
        doc.addImage(qr, 'PNG', x + 2, y + 5, 31, 31);
        doc.setFont('helvetica', 'bold').setFontSize(8);
        doc.text(doc.splitTextToSize(endereco.codigo, 54).slice(0, 2), x + 35, y + 9);
        doc.setFont('helvetica', 'normal').setFontSize(7);
        doc.text(doc.splitTextToSize(`${endereco.area} · ${endereco.estrutura} ${endereco.posicao ?? ''}\n${endereco.loja} · ${empresa}`, 54).slice(0, 6), x + 35, y + 20);
      }
      doc.save('Etiquetas_Enderecos_Hazon.pdf');
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setImprimindo(false); }
  }

  return (
    <section className="space-y-3" aria-label="Endereços e mix">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primario} onClick={() => setEdicao(null)}>Novo endereço</button>
        <button type="button" className={botao} disabled={imprimindo || !filtrados.some(item => item.ativo)}
          onClick={() => void imprimir(filtrados.filter(item => item.ativo))}>Etiquetas dos endereços ativos</button>
      </div>
      <label className="block text-sm font-bold">Buscar endereço<input type="search" className={campo} value={busca} onChange={e => setBusca(e.target.value)} /></label>
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      {!filtrados.length && <p className={painel}>Nenhum endereço encontrado.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {filtrados.map(item => (
          <article key={item.id} className={`${painel} space-y-2`}>
            <p className="break-words font-black">{item.codigo} · {item.area}</p>
            <p className="text-sm">{[item.corredor, item.lado, item.estrutura, item.posicao].filter(Boolean).join(' · ')} · {item.ativo ? 'Ativo' : 'Inativo'}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botao} onClick={() => setEdicao(item)}>Editar endereço</button>
              {item.ambiente === 'venda' && <button type="button" className={botao} aria-expanded={aberto?.id === item.id}
                onClick={() => setSelecionado(aberto?.id === item.id ? '' : item.id)}>Mix</button>}
              <button type="button" className={botao} disabled={imprimindo} onClick={() => void imprimir([item])}>Etiqueta QR</button>
            </div>
            {aberto?.id === item.id && <EditorMix key={item.id} endereco={item} />}
          </article>
        ))}
      </div>
      {edicao !== undefined && <FormEndereco loja={loja} endereco={edicao ?? undefined} onFechar={() => setEdicao(undefined)} onSalvar={async id => {
        setSelecionado(id);
        await onSalvar(id);
      }} />}
    </section>
  );
}
