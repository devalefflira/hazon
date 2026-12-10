// Arquivo: src/pages/Produtos/components/ImportarProdutosModal.tsx
import { useState, useRef } from 'react';
import { produtosService } from '../services/produtosService';
import type { ChangeEvent } from 'react';
import { interpretarProdutosCSV } from '../utils/importacaoCSV';

interface ImportarProdutosModalProps {
  onSucesso: () => void;
  onFechar: () => void;
}

export function ImportarProdutosModal({ onSucesso, onFechar }: ImportarProdutosModalProps) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [analise, setAnalise] = useState<ReturnType<typeof interpretarProdutosCSV> | null>(null);
  const [processando, setProcessando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [erro, setErro] = useState('');
  const [aceitarParcial, setAceitarParcial] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const leituraRef = useRef(0);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const leitura = ++leituraRef.current;
    setArquivo(file);
    setAnalise(null);
    setPreview('');
    setErro('');
    setProgresso(0);
    setAceitarParcial(false);
    try {
      const bytes = await file.arrayBuffer();
      if (leitura !== leituraRef.current) return;
      const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      setPreview(texto.slice(0, 3000));
      setAnalise(interpretarProdutosCSV(texto));
    } catch (falha) {
      if (leitura === leituraRef.current) setErro(falha instanceof TypeError
        ? 'O arquivo não está em UTF-8. Exporte novamente como CSV UTF-8.'
        : falha instanceof Error ? falha.message : 'Não foi possível ler o arquivo.');
    }
  };

  const baixarPendencias = () => {
    if (!analise) return;
    const escapar = (valor: string) => '"' + (/^[=+@-]/.test(valor) ? "'" : '') + valor.replaceAll('"', '""') + '"';
    const linhas = ['Linha;CODPROD;Motivo', ...analise.pendencias.map((item) =>
      [item.linha, escapar(item.codigo), escapar(item.motivo)].join(';'))];
    const url = URL.createObjectURL(new Blob(['\uFEFF', linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pendencias-importacao-produtos.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportar = async () => {
    if (!analise?.produtos.length || (analise.pendencias.length && !aceitarParcial)) return;
    setProcessando(true);
    setErro('');
    setProgresso(0);
    let gravados = 0;
    try {
      await produtosService.importarMassaProdutos(analise.produtos, (total) => {
        gravados = total;
        setProgresso(total);
      });
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : 'Erro desconhecido ao gravar no Supabase.';
      setErro(gravados
        ? `${gravados} produtos já foram gravados. A importação parou: ${mensagem} Você pode tentar novamente com o mesmo arquivo.`
        : `Não foi possível gravar os produtos: ${mensagem}`);
      return;
    } finally {
      setProcessando(false);
    }
    const pendentes = analise.pendencias.length;
    alert(`${gravados} produtos gravados no catálogo compartilhado.${pendentes ? ` ${pendentes} linhas precisam de correção e ficaram de fora.` : ''}`);
    onSucesso();
    onFechar();
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex justify-center items-center z-50 p-4 font-sans select-none">
      <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto bg-white rounded-3xl p-4 sm:p-6 shadow-2xl flex flex-col gap-4">
        
        {/* HEADER */}
        <div className="flex justify-between items-center border-b border-gray-100 pb-3">
          <div>
            <h3 className="text-[#09797a] font-black text-base uppercase">Importar Produtos via Arquivo CSV</h3>
            <p className="text-[10px] text-gray-400 font-bold">Selecione o arquivo `.csv` no computador</p>
          </div>
          <button type="button" onClick={onFechar} disabled={processando} className="text-gray-400 font-bold hover:text-black">✕</button>
        </div>

        {/* ESTRUTURA REQUISITADA */}
        <div className="bg-gray-50 border border-gray-200 p-3 rounded-2xl text-[10px] text-gray-600 font-mono">
          <p className="font-bold text-gray-700 uppercase mb-1">Colunas do Arquivo CSV (Separadas por vírgula ou ;):</p>
          <code className="text-[#09797a] font-black block">CODPROD, DESCRICAO, CODBARRA, UNIDADE, CUSTOREAL, PVENDA, DEPARTAMENTO, SECAO, CATEGORIA</code>
        </div>
        <p className="text-sm text-slate-700">
          Use o mesmo CODPROD do catálogo. Para códigos já cadastrados, somente o custo e o preço de venda são atualizados, e a margem é recalculada. Os produtos ausentes do arquivo permanecem no catálogo.
        </p>

        {/* INPUT DE ARQUIVO DISCRETO */}
        <input
          type="file"
          accept=".csv,.txt"
          disabled={processando}
          ref={fileInputRef}
          onChange={handleFileChange}
          className="hidden"
        />

        {/* ÁREA DE SELEÇÃO */}
        <button type="button" disabled={processando}
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed border-[#09797a]/40 hover:border-[#09797a] bg-gray-50/50 hover:bg-emerald-50/30 rounded-3xl p-6 flex flex-col items-center justify-center cursor-pointer transition-all"
        >
          <span className="text-3xl mb-2">📁</span>
          {arquivo ? (
            <div className="text-center">
              <p className="text-xs font-black text-[#09797a] uppercase">{arquivo.name}</p>
              <p className="text-[10px] text-gray-400 font-mono mt-0.5">{(arquivo.size / 1024).toFixed(1)} KB — Clique para trocar</p>
            </div>
          ) : (
            <div className="text-center">
              <p className="text-xs font-bold text-gray-700">Clique para buscar o arquivo <span className="text-[#09797a] font-black">.CSV</span> no computador</p>
              <p className="text-[10px] text-gray-400 mt-0.5">CSV UTF-8 separado por vírgula, ponto e vírgula ou tabulação</p>
            </div>
          )}
        </button>

        {/* PRÉ-VISUALIZAÇÃO COMPACTA */}
        {preview && (
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold text-gray-400 uppercase">Pré-visualização do Conteúdo:</span>
            <textarea
              rows={4}
              readOnly
              value={preview}
              className="w-full p-3 text-[10px] font-mono border border-gray-200 rounded-2xl bg-gray-50 text-gray-600 focus:outline-none resize-none"
            />
          </div>
        )}

        {analise && (
          <div className="space-y-2 text-xs">
            <p className="font-semibold text-slate-700">{analise.produtos.length} produtos prontos para gravar no catálogo das três empresas.</p>
            {analise.pendencias.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <p className="font-bold">{analise.pendencias.length} linhas precisam de revisão.</p>
                <ul className="mt-1 space-y-1">
                  {analise.pendencias.slice(0, 3).map((item) => <li key={item.linha}>Linha {item.linha} · {item.codigo || 'Sem código'} · {item.motivo}</li>)}
                </ul>
                <button type="button" className="mt-2 min-h-9 font-bold underline" onClick={baixarPendencias}>Baixar lista de pendências</button>
                <label className="mt-2 flex items-center gap-2 font-semibold">
                  <input type="checkbox" checked={aceitarParcial} disabled={processando || !analise.produtos.length}
                    onChange={(evento) => setAceitarParcial(evento.target.checked)} />
                  Importar somente as linhas válidas
                </label>
              </div>
            )}
            {processando && <p role="status">{progresso} de {analise.produtos.length} produtos gravados.</p>}
          </div>
        )}
        {erro && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{erro}</p>}

        {/* AÇÕES */}
        <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={onFechar} disabled={processando}
            className="px-5 py-3 rounded-2xl text-xs font-bold bg-gray-100 text-gray-500 active:scale-95 transition-all"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={processando || !analise?.produtos.length || (!!analise.pendencias.length && !aceitarParcial)}
            onClick={handleImportar}
            className="px-6 py-3 rounded-2xl text-xs font-black uppercase bg-[#09797a] hover:bg-[#075f60] text-white shadow-md active:scale-95 transition-all disabled:opacity-40"
          >
            {processando ? 'Enviando Lote...' : '🚀 Processar e Salvar no Banco'}
          </button>
        </div>

      </div>
    </div>
  );
}
