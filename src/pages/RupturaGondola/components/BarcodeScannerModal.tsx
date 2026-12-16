// src/pages/RupturaGondola/components/BarcodeScannerModal.tsx
import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

interface BarcodeScannerModalProps {
  onScanSuccess: (codigoLido: string) => void;
  onFechar: () => void;
  somenteQr?: boolean;
}

export function BarcodeScannerModal({ onScanSuccess, onFechar, somenteQr = false }: BarcodeScannerModalProps) {
  const scannerId = `reader-camera-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [erro, setErro] = useState('');
  const callbacks = useRef({ onScanSuccess, onFechar });
  useEffect(() => { callbacks.current = { onScanSuccess, onFechar }; }, [onScanSuccess, onFechar]);

  useEffect(() => {
    const leitor = somenteQr
      ? new Html5Qrcode(scannerId, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false })
      : new Html5Qrcode(scannerId);
    let encerrado = false;
    let capturado = false;
    const parar = async () => {
      if (!leitor.isScanning) return;
      try { await leitor.stop(); leitor.clear(); }
      catch (falha) { console.warn('Erro ao finalizar câmera:', falha); }
    };

    void leitor.start(
      { facingMode: 'environment' },
      {
        fps: 20,
        qrbox: somenteQr ? (largura, altura) => {
          const tamanho = Math.floor(Math.min(largura, altura) * 0.75);
          return { width: tamanho, height: tamanho };
        } : { width: 280, height: 160 }
      },
      texto => {
        if (encerrado || capturado) return;
        capturado = true;
        navigator.vibrate?.(100);
        callbacks.current.onScanSuccess(texto.trim());
        callbacks.current.onFechar();
      },
      () => {}
    ).then(() => { if (encerrado) void parar(); }).catch(falha => {
      if (!encerrado) {
        console.error('Falha ao abrir câmera:', falha);
        setErro('Não foi possível abrir a câmera. Confira a permissão do navegador.');
      }
    });

    return () => { encerrado = true; void parar(); };
  }, [scannerId, somenteQr]);

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-3 animate-fadeIn"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-slate-900 rounded-3xl p-4 shadow-2xl flex flex-col items-center gap-3 border border-slate-700 animate-slideUp"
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
            onClick={onFechar}
            className="w-7 h-7 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center text-xs hover:bg-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Div de renderização do vídeo da câmara */}
        <div className="w-full relative overflow-hidden rounded-2xl bg-black border border-slate-700 aspect-4/3 flex items-center justify-center">
          <div id={scannerId} className="w-full h-full"></div>
          
          {/* Mira visual guia */}
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-64 h-24 border-2 border-dashed border-teal-400/80 rounded-xl animate-pulse"></div>
          </div>
        </div>

        {erro && <p role="alert" className="text-sm text-red-200">{erro}</p>}
        <p className="text-[11px] text-slate-400 font-medium text-center">
          {somenteQr ? 'Aponte a câmera para o QR da prateleira.' : 'Aponte a câmera para o código de barras do produto.'}
        </p>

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