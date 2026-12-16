// src/pages/RupturaGondola/components/BarcodeScannerModal.tsx
import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

interface BarcodeScannerModalProps {
  onScanSuccess: (codigoLido: string) => void;
  onFechar: () => void;
  somenteQr?: boolean;
  leituraRestrita?: boolean;
}

type Luz = 'escura' | 'clara' | 'normal';

function medirLuz(contexto: CanvasRenderingContext2D, recorte: HTMLCanvasElement): Luz {
  const { width, height } = contexto.canvas;
  contexto.drawImage(recorte, 0, 0, width, height);
  const { data } = contexto.getImageData(0, 0, width, height);
  let escuros = 0;
  let claros = 0;
  for (let i = 0; i < data.length; i += 4) {
    const brilho = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
    if (brilho < 32) escuros++;
    if (brilho > 247) claros++;
  }
  if (escuros / (width * height) >= 0.75) return 'escura';
  if (claros / (width * height) >= 0.88) return 'clara';
  return 'normal';
}

export function BarcodeScannerModal({ onScanSuccess, onFechar, somenteQr = false, leituraRestrita = false }: BarcodeScannerModalProps) {
  const scannerId = `reader-camera-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [erro, setErro] = useState('');
  const [focando, setFocando] = useState(leituraRestrita);
  const [luz, setLuz] = useState<Luz>('normal');
  const callbacks = useRef({ onScanSuccess, onFechar });
  useEffect(() => { callbacks.current = { onScanSuccess, onFechar }; }, [onScanSuccess, onFechar]);

  useEffect(() => {
    const visor = document.getElementById(scannerId);
    if (!visor) return;
    const formatos = somenteQr ? [Html5QrcodeSupportedFormats.QR_CODE] : leituraRestrita ? [
      Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A, Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.CODE_128, Html5QrcodeSupportedFormats.CODE_39,
      Html5QrcodeSupportedFormats.CODE_93, Html5QrcodeSupportedFormats.ITF,
      Html5QrcodeSupportedFormats.CODABAR, Html5QrcodeSupportedFormats.RSS_14,
      Html5QrcodeSupportedFormats.RSS_EXPANDED
    ] : undefined;
    const leitor = new Html5Qrcode(scannerId, { formatsToSupport: formatos, verbose: false });
    let encerrado = false;
    let capturado = false;
    let pronto = !leituraRestrita;
    let iniciou = false;
    let foco: number | undefined;
    let medicao: number | undefined;
    const cicloCamera = new AbortController();
    let candidato: { codigo: string; desde: number; ultima: number } | undefined;
    const parar = async () => {
      if (!iniciou) return;
      iniciou = false;
      if (!leitor.isScanning) {
        // A permissão pode chegar após fechar o modal, antes de a biblioteca criar o canvas.
        const video = visor.querySelector('video');
        const stream = video?.srcObject as MediaStream | null | undefined;
        stream?.getTracks().forEach(trilha => trilha.stop());
        return;
      }
      try { await leitor.stop(); }
      catch (falha) { console.warn('Erro ao finalizar câmera:', falha); }
    };

    const iniciar = async () => {
      // Aguarda a montagem do leitor antes de pedir acesso à câmera.
      await Promise.resolve();
      if (encerrado) return;
      await leitor.start(
        { facingMode: 'environment' },
        {
          fps: leituraRestrita ? 12 : 20,
          disableFlip: leituraRestrita,
          qrbox: somenteQr ? (largura, altura) => {
            const tamanho = Math.floor(Math.min(largura, altura) * 0.75);
            return { width: tamanho, height: tamanho };
          } : leituraRestrita ? (largura, altura) => ({
            width: Math.floor(largura * 0.86), height: Math.floor(altura * 0.36)
          }) : { width: 280, height: 160 }
        },
        texto => {
          const codigo = texto.trim();
          if (encerrado || capturado || !pronto || !codigo) return;
          if (leituraRestrita) {
            const agora = performance.now();
            if (candidato?.codigo !== codigo || agora - candidato.ultima > 400) {
              candidato = { codigo, desde: agora, ultima: agora };
              return;
            }
            candidato.ultima = agora;
            if (agora - candidato.desde < 150) return;
          }
          capturado = true;
          navigator.vibrate?.(100);
          callbacks.current.onScanSuccess(codigo);
          callbacks.current.onFechar();
        },
        () => {}
      );
      iniciou = true;
      if (encerrado) { void parar(); return; }
      if (!leituraRestrita) return;
      const video = visor.querySelector('video');
      const iniciarFoco = () => {
        const trilha = (video?.srcObject as MediaStream | null)?.getVideoTracks()[0];
        const capacidades = trilha?.getCapabilities?.() as (MediaTrackCapabilities & { focusMode?: string[] }) | undefined;
        if (capacidades?.focusMode?.includes('continuous')) {
          const ajuste = { focusMode: 'continuous' } as MediaTrackConstraintSet;
          void trilha?.applyConstraints({ advanced: [ajuste] }).catch(() => {});
        }
        foco = window.setTimeout(() => {
          if (encerrado) return;
          pronto = true;
          setFocando(false);
        }, 750);
      };
      // start() resolve assim que o vídeo é configurado. O recorte só existe após o evento playing.
      if (leitor.isScanning) iniciarFoco();
      else video?.addEventListener('playing', iniciarFoco, { once: true, signal: cicloCamera.signal });

      // O canvas do html5-qrcode contém exatamente os pixels enviados ao decodificador.
      const amostra = document.createElement('canvas');
      amostra.width = 48;
      amostra.height = 16;
      const contexto = amostra.getContext('2d', { willReadFrequently: true });
      let anterior: Luz = 'normal';
      let consecutivas = 0;
      medicao = window.setInterval(() => {
        const recorte = visor.querySelector('canvas');
        if (!pronto || !contexto || !recorte) return;
        const atual = medirLuz(contexto, recorte);
        consecutivas = atual === anterior ? consecutivas + 1 : 1;
        anterior = atual;
        if (consecutivas >= 3) setLuz(atual);
      }, 220);
    };

    void iniciar().catch(falha => {
      void parar();
      if (!encerrado) {
        console.error('Falha ao abrir câmera:', falha);
        setErro('Não foi possível abrir a câmera. Confira a permissão do navegador.');
      }
    });

    return () => {
      encerrado = true;
      cicloCamera.abort();
      window.clearTimeout(foco);
      window.clearInterval(medicao);
      void parar();
    };
  }, [leituraRestrita, scannerId, somenteQr]);

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-3 animate-fadeIn"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm bg-slate-900 rounded-3xl p-4 shadow-2xl flex flex-col items-center gap-3 border border-slate-700 animate-slideUp ${leituraRestrita ? 'max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain' : ''}`}
      >
        <div className="w-full flex items-center justify-between pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
            <span className="text-xs font-black uppercase text-white tracking-wide">
              {somenteQr ? 'Ler QR do endereço' : 'Leitor de Código de Barras'}
            </span>
          </div>
          <button
            type="button"
            aria-label="Fechar câmera"
            onClick={onFechar}
            className="w-7 h-7 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center text-xs hover:bg-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Div de renderização do vídeo da câmara */}
        <div className={`relative w-full overflow-hidden rounded-2xl border border-slate-700 bg-black ${leituraRestrita ? 'shrink-0' : 'aspect-4/3 flex items-center justify-center'}`}>
          <div id={scannerId} className={leituraRestrita ? 'relative min-h-24 w-full' : 'w-full h-full'}></div>
          
          {/* Mira visual guia */}
          {!leituraRestrita && <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-64 h-24 border-2 border-dashed border-teal-400/80 rounded-xl animate-pulse"></div>
          </div>}
        </div>

        {erro && <p role="alert" className="text-sm text-red-200">{erro}</p>}
        <p role="status" className="text-center text-sm font-medium text-slate-200">
          {somenteQr ? 'Aponte a câmera para o QR da prateleira.' : leituraRestrita
            ? 'Enquadre o código inteiro no retângulo e mantenha o celular firme.' : 'Aponte a câmera para o código de barras do produto.'}
        </p>
        {leituraRestrita && !erro && (
          <p aria-live="polite" className="min-h-5 text-center text-sm font-semibold text-amber-200">
            {focando ? 'Aguardando a câmera focar…' : luz === 'escura' ? 'Está muito escuro. Aproxime uma fonte de luz.'
              : luz === 'clara' ? 'Está muito claro. Incline o produto ou afaste a luz para reduzir o reflexo.' : ''}
          </p>
        )}

        <button
          type="button"
          onClick={onFechar}
          className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-black uppercase cursor-pointer"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
