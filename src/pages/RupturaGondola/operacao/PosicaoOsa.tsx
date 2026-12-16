import { useEffect, useState } from 'react';
import type { Sheet } from 'read-excel-file/browser';
import { lerPosicao, sugerirColunas } from '../utils/importarPosicao';
import type { ColunasEstoque } from '../utils/importarPosicao';
import { osaService } from './service';
import type { PosicaoEstoque, SaldoImportacao } from './tipos';
import { campo, horarioLoja, instante, mensagem, painel, primario, quantidade } from './visual';

interface Previa {
  valores: SaldoImportacao[];
  reconhecidos: SaldoImportacao[];
  problemas: string[];
  desconhecidos: string[];
}
const vazio: ColunasEstoque = { cabecalho: 0, codigo: -1, saldo: -1, local: -1 };

export default function PosicaoOsa({ loja }: { loja: string }) {
  const [historico, setHistorico] = useState<PosicaoEstoque[]>([]);
  const [planilhas, setPlanilhas] = useState<Sheet[]>([]);
  const [indice, setIndice] = useState(0);
  const [colunas, setColunas] = useState<ColunasEstoque>(vazio);
  const [arquivo, setArquivo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [ignorarDesconhecidos, setIgnorarDesconhecidos] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [versao, setVersao] = useState(0);
  const folha = planilhas[indice];

  useEffect(() => {
    let ativo = true;
    osaService.posicoes(loja).then(itens => { if (ativo) setHistorico(itens); }).catch(falha => { if (ativo) setErro(mensagem(falha)); });
    return () => { ativo = false; };
  }, [loja, versao]);

  function limparPrevia() {
    setPrevia(null);
    setIgnorarDesconhecidos(false);
    setErro('');
    setAviso('');
  }

  async function carregar(file: File) {
    limparPrevia();
    setPlanilhas([]);
    setArquivo('');
    setIndice(0);
    setOcupado(true);
    try {
      if (!/\.xlsx$/i.test(file.name) || file.size > 25 * 1024 * 1024) throw new Error('Escolha um arquivo XLSX de até 25 MB.');
      const { default: ler } = await import('read-excel-file/browser');
      const folhas = (await ler(file)).filter(item => item.data.length > 0);
      if (!folhas[0]?.data.length) throw new Error('A planilha não contém linhas.');
      setPlanilhas(folhas);
      setArquivo(file.name);
      setColunas(sugerirColunas(folhas[0].data));
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  async function visualizar() {
    if (!folha) return;
    limparPrevia();
    setOcupado(true);
    try {
      const { valores, problemas } = lerPosicao(folha.data, colunas);
      const codigos = [...new Set(valores.map(linha => linha.codigo))];
      const encontrados = await osaService.codigosCadastrados(codigos);
      setPrevia({ valores, problemas, reconhecidos: valores.filter(linha => encontrados.has(linha.codigo)),
        desconhecidos: codigos.filter(codigo => !encontrados.has(codigo)) });
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); }
  }

  async function publicar() {
    if (!previa?.reconhecidos.length || previa.problemas.length || !referencia || (previa.desconhecidos.length && !ignorarDesconhecidos)) return;
    setOcupado(true);
    setProgresso(0);
    setErro('');
    try {
      await osaService.importar(loja, horarioLoja(referencia), arquivo, previa.reconhecidos, setProgresso);
      limparPrevia();
      setPlanilhas([]);
      setArquivo('');
      setVersao(v => v + 1);
      setAviso('Posição publicada. A referência mais recente da loja fica disponível nas rondas.');
    } catch (falha) { setErro(mensagem(falha)); }
    finally { setOcupado(false); setProgresso(null); }
  }

  return (
    <section className="space-y-3" aria-label="Posição de estoque">
      <div className={`${painel} space-y-3`}>
        <h2 className="font-black">Importar posição da loja {loja}</h2>
        <p className="text-sm text-slate-700">Exporte a posição do ERP em XLSX. Mantenha códigos com zeros à esquerda como texto e use saldos na unidade do cadastro dos produtos. Use a coluna de local apenas quando o relatório detalhar estoques separados.</p>
        <fieldset disabled={ocupado} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Arquivo XLSX
            <input type="file" accept=".xlsx" className={campo} key={versao} onChange={e => {
              const file = e.target.files?.[0];
              if (file) void carregar(file);
            }} />
          </label>
          <label className="text-sm font-semibold">Data e hora de referência (hora da loja)
            <input className={campo} type="datetime-local" value={referencia} onChange={e => setReferencia(e.target.value)} />
          </label>
          {folha && (
            <>
              <label className="text-sm font-semibold">Aba da planilha
                <select className={campo} value={indice} onChange={e => {
                  const nova = Number(e.target.value);
                  setIndice(nova);
                  setColunas(sugerirColunas(planilhas[nova].data));
                  limparPrevia();
                }}>{planilhas.map((item, i) => <option key={item.sheet} value={i}>{item.sheet}</option>)}</select>
              </label>
              <label className="text-sm font-semibold">Linha dos cabeçalhos
                <input type="number" className={campo} min={1} max={folha.data.length} value={colunas.cabecalho + 1} onChange={e => {
                  setColunas({ ...vazio, cabecalho: Math.max(0, Math.min(folha.data.length - 1, Number(e.target.value) - 1)) });
                  limparPrevia();
                }} />
              </label>
              {(['codigo','saldo','local'] as const).map((chave, i) => (
                <label key={chave} className="text-sm font-semibold">{['Código do ERP','Saldo','Local (opcional)'][i]}
                  <select className={campo} value={colunas[chave]} onChange={e => {
                    setColunas({ ...colunas, [chave]: Number(e.target.value) });
                    limparPrevia();
                  }}>
                    <option value={-1}>{chave === 'local' ? 'Saldo total da loja' : 'Selecione a coluna'}</option>
                    {folha.data[colunas.cabecalho]?.map((valor, celula) => <option key={celula} value={celula}>{String(valor ?? `Coluna ${celula + 1}`)}</option>)}
                  </select>
                </label>
              ))}
              <button type="button" className={primario} onClick={() => void visualizar()}>Validar e ver prévia</button>
            </>
          )}
        </fieldset>
        {erro && <p role="alert" className="text-sm text-red-800">{erro}</p>}
        {aviso && <p role="status" className="text-teal-900">{aviso}</p>}
        {ocupado && <p role="status">{progresso === null ? 'Lendo ou validando a planilha…' : `Gravando ${progresso} de ${previa?.reconhecidos.length ?? 0} linhas…`}</p>}
        {previa && (
          <section className="space-y-3" aria-label="Prévia da posição">
            <p className="text-sm font-bold">{previa.reconhecidos.length} linhas reconhecidas · {previa.desconhecidos.length} códigos desconhecidos · {previa.problemas.length} linhas com erro</p>
            {previa.problemas.length > 0 && <ul className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{previa.problemas.slice(0, 10).map(p => <li key={p}>{p}</li>)}</ul>}
            {previa.desconhecidos.length > 0 && (
              <div className="rounded-xl bg-amber-50 p-3 text-sm">
                <p className="break-words">Códigos desconhecidos: {previa.desconhecidos.slice(0, 20).join(', ')}{previa.desconhecidos.length > 20 ? '…' : ''}</p>
                <label className="mt-2 flex items-center gap-2 font-semibold"><input type="checkbox" checked={ignorarDesconhecidos}
                  disabled={ocupado} onChange={e => setIgnorarDesconhecidos(e.target.checked)} /> Publicar somente códigos reconhecidos</label>
              </div>
            )}
            <div className="overflow-x-auto whitespace-nowrap rounded-xl border">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100"><tr>{['Código','Local','Saldo'].map(nome => <th className="p-2" key={nome}>{nome}</th>)}</tr></thead>
                <tbody>{previa.valores.slice(0, 15).map(item => <tr key={JSON.stringify([item.codigo,item.local])}>
                  <td className="p-2">{item.codigo}</td><td className="p-2">{item.local || 'Loja'}</td><td className="p-2">{quantidade.format(item.saldo)}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <button type="button" className={primario} disabled={ocupado || !referencia || !previa.reconhecidos.length
              || !!previa.problemas.length || (!!previa.desconhecidos.length && !ignorarDesconhecidos)} onClick={() => void publicar()}>Publicar posição</button>
          </section>
        )}
      </div>
      <div className={painel}>
        <h2 className="font-black">Posições publicadas</h2>
        {!historico.length && <p className="text-sm">Nenhuma posição publicada para esta loja.</p>}
        <ul className="divide-y">
          {historico.map((posicao, i) => <li className="break-words py-2 text-sm" key={posicao.id}>
            <strong>{instante(posicao.referencia)}{i === 0 ? ' · Referência em uso' : ''}</strong><br />
            {posicao.arquivo} · {posicao.total_esperado} linhas
          </li>)}
        </ul>
      </div>
    </section>
  );
}
