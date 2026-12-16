import React, { useState, useEffect, useRef } from 'react';
import { Camera, X, Check } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { useToast } from './ui/useToast';
import { BarcodeScannerModal } from '../pages/RupturaGondola/components/BarcodeScannerModal';

export interface ProdutoBusca {
  id: string;
  codprod: string;
  descricao: string;
  codbarra?: string | null;
  unidade?: string | null;
  custoreal?: number | null;
  pvenda?: number | null;
  departamento?: string | null;
  secao?: string | null;
  categoria?: string | null;
}

interface Props {
  produtoSelecionadoId?: string;
  onSelecionarProduto: (produto: ProdutoBusca) => void;
  tituloCard?: string;
  placeholder?: string;
  onTermoChange?: (termo: string) => void;
  /** Enter no campo executa a leitura exata (EAN/código), como um coletor faz. */
  selecionarAoEnter?: boolean;
  /** Foca o campo ao montar, para bipar sem toque extra. */
  autoFocus?: boolean;
  exibirDescricaoCompleta?: boolean;
  onCadastroRapido?: (codigoInicial: string) => void;
  onAbrirCamera?: () => void;
  selecaoMultipla?: {
    ids: ReadonlySet<string>;
    onAlterar: (produto: ProdutoBusca, marcado: boolean) => void;
  };
}

// O PostgREST usa vírgulas e parênteses como separadores dentro de .or().
const valorFiltro = (valor: string) => '"' + valor.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
const textoParcial = (valor: string) => valorFiltro(`%${valor.replace(/[\\%_*]/g, '\\$&')}%`);

export const SeletorProdutoScanner: React.FC<Props> = ({
  produtoSelecionadoId,
  onSelecionarProduto,
  tituloCard = 'LOCALIZAR PRODUTO (BIPAGEM / BUSCA)',
  placeholder = 'Digite código de barras, codprod ou descrição...',
  onTermoChange,
  selecionarAoEnter = false,
  autoFocus = false,
  exibirDescricaoCompleta = false,
  onCadastroRapido,
  onAbrirCamera,
  selecaoMultipla
}) => {
  const [termoBusca, setTermoBusca] = useState('');
  const [sugestoes, setSugestoes] = useState<ProdutoBusca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [erroBuscaTexto, setErroBuscaTexto] = useState('');
  const [dropdownAberto, setDropdownAberto] = useState(false);
  const [produtoAtual, setProdutoAtual] = useState<ProdutoBusca | null>(null);
  const [codigoConsultado, setCodigoConsultado] = useState('');
  const [codigoLido, setCodigoLido] = useState('');
  const [termoSemResultado, setTermoSemResultado] = useState('');
  const [scannerAberto, setScannerAberto] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const leituraAtual = useRef<AbortController | null>(null);
  useEffect(() => () => leituraAtual.current?.abort(), []);
  const { mostrarAviso } = useToast();

  // Carregar dados se já vier um ID selecionado previamente
  useEffect(() => {
    if (produtoSelecionadoId && (!produtoAtual || produtoAtual.id !== produtoSelecionadoId)) {
      supabase
        .from('produtos')
        .select('*')
        .eq('id', produtoSelecionadoId)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            setProdutoAtual(data);
            setTermoBusca(`${data.codprod} - ${data.descricao}`);
          }
        });
    } else if (!produtoSelecionadoId) {
      setProdutoAtual(null);
      setTermoBusca('');
    }
  }, [produtoSelecionadoId]);

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    const handleClickFora = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownAberto(false);
      }
    };
    document.addEventListener('mousedown', handleClickFora);
    return () => document.removeEventListener('mousedown', handleClickFora);
  }, []);

  // Busca instantânea por descrição parcial, código interno ou código de barras
  useEffect(() => {
    const termo = termoBusca.trim();
    if (termo && termo === codigoConsultado) {
      setBuscando(false);
      return;
    }
    if (!termo || (produtoAtual && termo === `${produtoAtual.codprod} - ${produtoAtual.descricao}`)) {
      setSugestoes([]);
      setBuscando(false);
      return;
    }

    const controle = new AbortController();
    const timer = setTimeout(async () => {
      setBuscando(true);
      setErroBuscaTexto('');
      try {
        const parcial = textoParcial(termo);
        const { data, error } = await supabase
          .from('produtos')
          .select('*')
          .or(`descricao.ilike.${parcial},codprod.ilike.${parcial},codbarra.ilike.${parcial}`)
          .limit(10)
          .abortSignal(controle.signal);

        if (controle.signal.aborted) return;
        if (error) throw error;

        setSugestoes(data || []);
        setTermoSemResultado(data?.length ? '' : termo);
        setDropdownAberto(true);
      } catch (err) {
        if (!controle.signal.aborted) {
          setSugestoes([]);
          setErroBuscaTexto('Não foi possível buscar produtos. Tente digitar novamente.');
          setDropdownAberto(true);
          console.error('Erro ao buscar produtos:', err);
        }
      } finally {
        if (!controle.signal.aborted) setBuscando(false);
      }
    }, 250);

    return () => {
      controle.abort();
      clearTimeout(timer);
    };
  }, [codigoConsultado, termoBusca, produtoAtual]);

  const handleEscolher = (p: ProdutoBusca) => {
    leituraAtual.current?.abort();
    setCodigoConsultado('');
    setProdutoAtual(selecaoMultipla ? null : p);
    setTermoBusca(selecaoMultipla ? '' : `${p.codprod} - ${p.descricao}`);
    setDropdownAberto(false);
    onSelecionarProduto(p);
  };

  const handleLimpar = () => {
    leituraAtual.current?.abort();
    setCodigoLido('');
    setTermoSemResultado('');
    setCodigoConsultado('');
    setProdutoAtual(null);
    setTermoBusca('');
    onTermoChange?.('');
    setSugestoes([]);
    setDropdownAberto(false);
  };

  // Quando a câmera bipar um código de barras com sucesso
  const handleBarcodeDetectado = async (barcode: string, veioDaCamera = true) => {
    setScannerAberto(false);
    const code = barcode.trim();
    if (!code) return;
    leituraAtual.current?.abort();
    const leitura = new AbortController();
    leituraAtual.current = leitura;
    setTermoSemResultado('');
    setErroBuscaTexto('');
    setDropdownAberto(false);

    try {
      // 1. Tenta correspondência exata com codbarra ou codprod
      const { data: exatos, error } = await supabase
        .from('produtos')
        .select('*')
        .or(`codbarra.eq.${valorFiltro(code)},codprod.eq.${valorFiltro(code)}`)
        .limit(10)
        .abortSignal(leitura.signal);
      if (leitura.signal.aborted) return;
      if (error) throw error;

      if (exatos?.length === 1) {
        handleEscolher(exatos[0]);
        return;
      }

      // 2. Se não encontrar exato, pesquisa parcial e abre lista
      let correspondencias = exatos ?? [];
      if (!correspondencias.length) {
        const parcial = textoParcial(code);
        const campos = veioDaCamera ? ['codbarra', 'codprod'] : ['codbarra', 'codprod', 'descricao'];
        const { data, error: erroBusca } = await supabase
          .from('produtos')
          .select('*')
          .or(campos.map(campo => `${campo}.ilike.${parcial}`).join(','))
          .limit(10)
          .abortSignal(leitura.signal);
        if (leitura.signal.aborted) return;
        if (erroBusca) throw erroBusca;
        correspondencias = data ?? [];
      }
      setErroBuscaTexto('');
      setCodigoConsultado(code);
      setCodigoLido(veioDaCamera ? code : '');
      setTermoBusca(code);
      onTermoChange?.(code);
      setSugestoes(correspondencias);
      setTermoSemResultado(correspondencias.length ? '' : code);
      setDropdownAberto(true);
      if (correspondencias.length === 0 && !onCadastroRapido) {
        mostrarAviso(`Produto com código de barras "${code}" não foi localizado no cadastro.`, 'aviso');
      }
    } catch (err) {
      if (leitura.signal.aborted) return;
      console.error('Erro na leitura de código de barras:', err);
      mostrarAviso('Não foi possível consultar esse código. Tente novamente.', 'aviso');
    }
  };

  return (
    <div className="w-full bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-xs" ref={containerRef}>
      <span className="block text-[10px] font-black uppercase tracking-wider text-slate-700 mb-2">
        {tituloCard} <span className="text-[10px] font-bold text-teal-700 lowercase">leitura rápida</span>
      </span>

      <div className="flex items-center gap-2 relative">
        <div className="relative flex-1">
          <input
            type="text"
            value={termoBusca}
            onChange={(e) => {
              leituraAtual.current?.abort();
              setCodigoLido('');
              setTermoSemResultado('');
              setCodigoConsultado('');
              setSugestoes([]);
              setDropdownAberto(false);
              setTermoBusca(e.target.value);
              onTermoChange?.(e.target.value);
            }}
            onFocus={() => {
              if (sugestoes.length > 0 || termoSemResultado) setDropdownAberto(true);
            }}
            aria-label="Buscar produto"
            placeholder={placeholder}
            autoFocus={autoFocus}
            onKeyDown={(e) => {
              if (selecionarAoEnter && e.key === 'Enter') {
                e.preventDefault();
                void handleBarcodeDetectado(termoBusca, false);
              }
            }}
            className={`w-full pl-3 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#09797a]/30 focus:border-[#09797a] transition-all ${exibirDescricaoCompleta ? 'min-h-12 text-base' : 'text-xs sm:text-sm'}`}
          />

          {termoBusca && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={handleLimpar}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Botão de Câmera / Bipagem */}
        <button
          type="button"
          onClick={onAbrirCamera ?? (() => setScannerAberto(true))}
          className="w-11 h-11 bg-[#09797a] hover:bg-[#075f60] text-white rounded-xl flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 flex-shrink-0"
          title="Abrir Câmera para Leitura de Código de Barras"
        >
          <Camera className="w-5 h-5" />
        </button>

        {/* Dropdown de Resultados da Pesquisa */}
        {dropdownAberto && sugestoes.length > 0 && (
          <div className={`absolute left-0 top-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 max-h-72 overflow-y-auto divide-y divide-slate-100 ${exibirDescricaoCompleta ? 'right-0' : 'right-13'}`}>
            {sugestoes.map(p => {
              const linha = 'w-full text-left px-3.5 py-2.5 hover:bg-teal-50/50 transition-colors flex items-center justify-between gap-2 cursor-pointer';
              const descricao = (
                <div className={exibirDescricaoCompleta ? 'min-w-0' : 'truncate'}>
                  <div className={`font-bold text-slate-800 ${exibirDescricaoCompleta ? 'text-sm break-words whitespace-normal' : 'text-xs truncate'}`}>
                    {p.descricao}
                  </div>
                  <div className="text-xs text-slate-600 font-mono flex flex-wrap items-center gap-x-2">
                    <span>Cód: <strong>{p.codprod}</strong></span>
                    {p.codbarra && <span>EAN: {p.codbarra}</span>}
                  </div>
                </div>
              );
              return selecaoMultipla ? (
                <label key={p.id} className={`${linha} min-h-12`}>
                  {descricao}
                  <input type="checkbox" checked={selecaoMultipla.ids.has(p.id)}
                    aria-label={`${p.descricao} · ${p.codprod}`}
                    onChange={e => selecaoMultipla.onAlterar(p, e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[#09797a]" />
                </label>
              ) : (
                <button key={p.id} type="button" onClick={() => handleEscolher(p)} className={linha}>
                  {descricao}
                  <Check className="w-4 h-4 text-emerald-600 flex-shrink-0 opacity-0 group-hover:opacity-100" />
                </button>
              );
            })}
          </div>
        )}

        {exibirDescricaoCompleta && dropdownAberto && !buscando && sugestoes.length === 0 && termoBusca.trim() && (
          <div role="status" className="absolute inset-x-0 top-full mt-1.5 z-50 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-700 shadow-lg">
            <p>{erroBuscaTexto || 'Nenhum produto encontrado.'}</p>
            {!erroBuscaTexto && termoSemResultado === termoBusca.trim() && onCadastroRapido && (
              <button type="button" onClick={() => {
                const termo = termoBusca.trim();
                const eanDigitado = /^(?:\d{8}|\d{12,14})$/.test(termo) ? termo : '';
                setDropdownAberto(false);
                onCadastroRapido(codigoLido || eanDigitado);
              }} className="mt-2 min-h-12 w-full rounded-xl bg-[#09797a] px-3 font-bold text-white hover:bg-[#075f60] active:scale-95 transition-all">
                Cadastro rápido
              </button>
            )}
          </div>
        )}

        {dropdownAberto && buscando && (
          <div className="absolute left-0 right-13 top-full mt-1.5 bg-white border border-slate-200 rounded-xl p-3 text-center text-xs text-slate-400 shadow-lg z-50">
            Buscando produto...
          </div>
        )}
      </div>

      {/* Modal BarcodeScanner com os nomes de props corretos */}
      {scannerAberto && (
        <BarcodeScannerModal
          onScanSuccess={handleBarcodeDetectado}
          onFechar={() => setScannerAberto(false)}
        />
      )}
    </div>
  );
};
