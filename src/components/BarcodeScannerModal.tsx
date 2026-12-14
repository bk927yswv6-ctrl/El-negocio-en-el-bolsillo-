import React, { useEffect, useRef, useState } from 'react';
import { Camera, ScanBarcode, X } from 'lucide-react';

interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

interface BarcodeScannerModalProps {
  open: boolean;
  title?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  title = 'Escanear código de barras',
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'active' | 'unsupported' | 'denied'
  >('starting');
  const [statusMessage, setStatusMessage] = useState<string>(
    'Iniciando cámara trasera...'
  );

  useEffect(() => {
    if (!open) return;

    setManualCode('');
    let cancelled = false;
    let stream: MediaStream | null = null;
    let frameTimer: number | null = null;

    const Detector = (
      window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
    ).BarcodeDetector;

    const stopResources = () => {
      if (frameTimer !== null) {
        window.clearTimeout(frameTimer);
        frameTimer = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
    };

    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unsupported');
      setStatusMessage(
        'Este navegador no soporta lectura directa por cámara. Podés usar un lector USB/Bluetooth o escribir el código manualmente abajo.'
      );
      return stopResources;
    }

    setCameraStatus('starting');
    setStatusMessage('Solicitando acceso a cámara...');

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      .then((mediaStream) => {
        if (cancelled) {
          for (const t of mediaStream.getTracks()) t.stop();
          return;
        }
        stream = mediaStream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = mediaStream;
        void video.play();
        setCameraStatus('active');
        setStatusMessage('Apuntá al código de barras o QR del producto.');

        const detector = new Detector({
          formats: [
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
            'code_128',
            'code_39',
            'qr_code',
          ],
        });

        const scanLoop = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const hits = await detector.detect(videoRef.current);
              const firstValue = hits[0]?.rawValue?.trim();
              if (firstValue) {
                stopResources();
                onDetected(firstValue);
                onClose();
                return;
              }
            }
          } catch {
            // keep scanning frame by frame
          }
          if (!cancelled) {
            frameTimer = window.setTimeout(() => void scanLoop(), 250);
          }
        };

        frameTimer = window.setTimeout(() => void scanLoop(), 300);
      })
      .catch(() => {
        if (cancelled) return;
        setCameraStatus('denied');
        setStatusMessage(
          'No pudimos acceder a la cámara (o fue denegada). Ingresá el código con lector USB o teclado.'
        );
      });

    return () => {
      cancelled = true;
      stopResources();
    };
  }, [open, onDetected, onClose]);

  if (!open) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected(cleaned);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-scanner-title"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-[#2563eb]" />
            <h2 id="barcode-scanner-title" className="text-base font-bold text-slate-900">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar escáner"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-xl bg-slate-950 overflow-hidden relative aspect-video flex items-center justify-center">
          <video
            ref={videoRef}
            muted
            playsInline
            className={`w-full h-full object-cover ${
              cameraStatus === 'active' ? 'block' : 'hidden'
            }`}
          />
          {cameraStatus === 'active' && (
            <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
          )}
          {cameraStatus !== 'active' && (
            <div className="p-5 text-center text-xs text-slate-300 space-y-2">
              <Camera className="h-8 w-8 mx-auto text-slate-400" />
              <p>{statusMessage}</p>
            </div>
          )}
        </div>

        {cameraStatus === 'active' && (
          <p className="text-xs text-slate-500 text-center">{statusMessage}</p>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-2.5 pt-2 border-t border-slate-100">
          <label htmlFor="manual-barcode-input" className="block text-xs font-semibold text-slate-700">
            Lector USB / Bluetooth o carga manual
          </label>
          <div className="flex gap-2">
            <input
              id="manual-barcode-input"
              type="text"
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Ej: 7790040123456"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono min-h-[44px]"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 min-h-[44px] cursor-pointer"
            >
              Aplicar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
