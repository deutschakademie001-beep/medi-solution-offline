import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import type { IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  ImagePlus,
  Keyboard,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  X,
} from 'lucide-react';
import { normalizeBarcodeValue } from '../../utils/posLogic';
import {
  playBarcodeScanBeep,
  playMedicineBarcodeRing,
  primeAudioContext,
} from '../../utils/soundEffects';

function createPharmacyDecodeHints(): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.ITF,
    BarcodeFormat.CODABAR,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.QR_CODE,
  ]);
  return hints;
}

const NATIVE_BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'codabar',
  'data_matrix',
  'qr_code',
];

export const playScanBeep = playBarcodeScanBeep;

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  allowContinuous?: boolean;
  soundMode?: 'beep' | 'ring';
  lastScanLabel?: string | null;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  title = 'Scan Medicine Barcode',
  subtitle = 'Point camera at the medicine box barcode or scan with a USB/Bluetooth barcode scanner.',
  allowContinuous = false,
  soundMode = 'beep',
  lastScanLabel = null,
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const lastCodeRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });
  const mountedRef = useRef(true);

  const [continuous, setContinuous] = useState(allowContinuous);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [preferFrontCamera, setPreferFrontCamera] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [scanFlash, setScanFlash] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');

  const continuousRef = useRef(continuous);
  continuousRef.current = continuous;
  const soundModeRef = useRef(soundMode);
  soundModeRef.current = soundMode;
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setContinuous(allowContinuous);
  }, [allowContinuous, open]);

  const stopCameraResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleCodeDetected = useCallback((rawCode: string) => {
    const clean = normalizeBarcodeValue(rawCode);
    if (!clean) return;
    const now = Date.now();
    if (
      lastCodeRef.current.code.toLowerCase() === clean.toLowerCase() &&
      now - lastCodeRef.current.ts < 1200
    ) {
      return;
    }
    lastCodeRef.current = { code: clean, ts: now };
    if (soundModeRef.current === 'ring') {
      playMedicineBarcodeRing();
    } else {
      playBarcodeScanBeep();
    }
    setScanFlash(clean);
    onDetectedRef.current(clean);
    if (!continuousRef.current) {
      onCloseRef.current();
    } else {
      window.setTimeout(() => {
        if (mountedRef.current) {
          setScanFlash((curr) => (curr === clean ? null : curr));
        }
      }, 1400);
    }
  }, []);

  const startScanner = useCallback(
    async (deviceIdOverride?: string, frontFallback?: boolean) => {
      stopCameraResources();
      setCameraStatus('starting');
      setCameraError('');

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraStatus('error');
        setCameraError(
          'Live camera is unavailable in this browser view. Tap "Take Photo (Mobile Camera)" below or enter the barcode manually.'
        );
        return;
      }

      try {
        const useFront = frontFallback ?? false;
        const primaryConstraints: MediaTrackConstraints = deviceIdOverride
          ? { deviceId: { exact: deviceIdOverride }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : {
              facingMode: { ideal: useFront ? 'user' : 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: primaryConstraints,
            audio: false,
          });
        } catch (constraintErr) {
          if (
            constraintErr instanceof Error &&
            (constraintErr.name === 'OverconstrainedError' ||
              constraintErr.name === 'ConstraintNotSatisfiedError')
          ) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: deviceIdOverride
                ? { deviceId: { exact: deviceIdOverride } }
                : { facingMode: { ideal: useFront ? 'user' : 'environment' } },
              audio: false,
            });
          } else {
            throw constraintErr;
          }
        }

        if (!mountedRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }

        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps.torch));
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            void videoTrack
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
              })
              .catch(() => {});
          }
        }

        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const cams = allDevices.filter((d) => d.kind === 'videoinput');
          if (mountedRef.current) {
            setDevices(cams);
            if (!deviceIdOverride && videoTrack?.getSettings) {
              const activeId = videoTrack.getSettings().deviceId;
              if (activeId) setSelectedDeviceId(activeId);
            }
          }
        } catch {
          // Ignore device enumeration errors
        }

        const videoEl = videoRef.current;
        if (!videoEl) return;
        videoEl.srcObject = stream;
        videoEl.setAttribute('playsinline', 'true');
        await videoEl.play().catch(() => {});

        if (!mountedRef.current) return;
        setCameraStatus('active');

        const NativeDetector = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (NativeDetector) {
          try {
            const detector = new NativeDetector({ formats: NATIVE_BARCODE_FORMATS });

            let busyFrame = false;
            let lastCheck = 0;
            const tick = () => {
              if (!mountedRef.current || !streamRef.current) return;
              const now = performance.now();
              if (!busyFrame && videoEl.readyState >= 2 && now - lastCheck >= 100) {
                lastCheck = now;
                busyFrame = true;
                void detector
                  .detect(videoEl)
                  .then((codes) => {
                    const hit = codes.find((c) => c.rawValue && c.rawValue.trim());
                    if (hit?.rawValue && mountedRef.current) {
                      handleCodeDetected(hit.rawValue);
                    }
                  })
                  .catch(() => {})
                  .finally(() => {
                    busyFrame = false;
                  });
              }
              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
            return;
          } catch {
            // Fall back to ZXing below if BarcodeDetector instantiation rejects
          }
        }

        const reader = new BrowserMultiFormatReader(createPharmacyDecodeHints(), {
          delayBetweenScanAttempts: 120,
          delayBetweenScanSuccess: 900,
        });
        const controls = await reader.decodeFromStream(stream, videoEl, (result) => {
          if (result && mountedRef.current) {
            handleCodeDetected(result.getText());
          }
        });
        if (!mountedRef.current) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
      } catch (err) {
        if (!mountedRef.current) return;
        setCameraStatus('error');
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow camera access or tap "Take Photo (Mobile Camera)" below.'
            : err instanceof Error && err.name === 'NotFoundError'
            ? 'No live camera stream found. On mobile you can tap "Take Photo (Mobile Camera)" or use USB/manual entry.'
            : 'Could not start live camera preview. Tap "Take Photo (Mobile Camera)" below or enter the barcode manually.';
        setCameraError(msg);
      }
    },
    [handleCodeDetected, stopCameraResources]
  );

  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError('');
    setDecodingPhoto(true);
    const objectUrl = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not load photo'));
        image.src = objectUrl;
      });

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const drawW = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      const drawH = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = drawW;
      canvas.height = drawH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, drawW, drawH);
      }

      const NativeDetector = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;

      const tryDetectCanvas = async (targetCanvas: HTMLCanvasElement): Promise<string | null> => {
        if (NativeDetector) {
          try {
            const detector = new NativeDetector({ formats: NATIVE_BARCODE_FORMATS });
            const hits = await detector.detect(targetCanvas);
            const raw = hits.find((h) => h.rawValue && h.rawValue.trim())?.rawValue;
            if (raw) return normalizeBarcodeValue(raw);
          } catch {
            // fall through to ZXing
          }
        }
        try {
          const reader = new BrowserMultiFormatReader(createPharmacyDecodeHints());
          const result = reader.decodeFromCanvas(targetCanvas);
          const raw = result?.getText();
          if (raw) return normalizeBarcodeValue(raw);
        } catch {
          // not found in this orientation
        }
        return null;
      };

      let found = await tryDetectCanvas(canvas);
      if (!found) {
        const rotated = document.createElement('canvas');
        rotated.width = drawH;
        rotated.height = drawW;
        const rCtx = rotated.getContext('2d');
        if (rCtx) {
          rCtx.translate(drawH / 2, drawW / 2);
          rCtx.rotate(Math.PI / 2);
          rCtx.drawImage(canvas, -drawW / 2, -drawH / 2);
          found = await tryDetectCanvas(rotated);
        }
      }

      if (found) {
        handleCodeDetected(found);
      } else {
        setPhotoError('No clear barcode found in photo — hold camera closer in bright light and retry.');
      }
    } catch {
      setPhotoError('Could not read barcode from photo. Please try another photo or type the code.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      if (mountedRef.current) {
        setDecodingPhoto(false);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    if (!open) {
      stopCameraResources();
      return;
    }
    lastCodeRef.current = { code: '', ts: 0 };
    setScanFlash(null);
    setManualCode('');
    setPhotoError('');
    setPreferFrontCamera(false);
    void startScanner();

    return () => {
      mountedRef.current = false;
      stopCameraResources();
    };
  }, [open, startScanner, stopCameraResources]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const nextState = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextState } as MediaTrackConstraintSet],
      });
      setTorchOn(nextState);
    } catch {
      // Ignore if device refuses torch constraint
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[94vh] flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ScanBarcode className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{title}</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode scanner"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto text-xs">
          {/* Camera Preview */}
          <div
            className={`relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border transition-all ${
              scanFlash
                ? 'ring-4 ring-emerald-400/90 border-emerald-400'
                : 'border-slate-800'
            }`}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-full h-full object-cover"
            />

            {cameraStatus === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[74%] h-[42%] rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)] relative">
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/80" />
                </div>
              </div>
            )}

            {cameraStatus === 'starting' && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center gap-2 text-slate-200">
                <Camera className="w-7 h-7 animate-pulse text-emerald-400" />
                <span className="font-bold text-xs">Starting camera...</span>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div className="absolute inset-0 bg-slate-900/95 p-5 flex flex-col items-center justify-center text-center gap-2.5 text-slate-200">
                <Camera className="w-8 h-8 text-amber-400" />
                <p className="text-xs font-semibold text-slate-200 leading-relaxed max-w-xs">
                  {cameraError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      primeAudioContext();
                      void startScanner(selectedDeviceId || undefined, preferFrontCamera);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Camera</span>
                  </button>
                  <button
                    type="button"
                    disabled={decodingPhoto}
                    onClick={() => {
                      primeAudioContext();
                      photoInputRef.current?.click();
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>{decodingPhoto ? 'Reading Photo...' : 'Take Photo (Mobile)'}</span>
                  </button>
                </div>
              </div>
            )}

            {scanFlash && (
              <div className="absolute bottom-3 inset-x-3 rounded-xl bg-emerald-700/95 text-white px-3 py-2 flex items-center justify-center gap-2 font-mono font-extrabold text-xs shadow-lg">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">Scanned: {scanFlash}</span>
              </div>
            )}
          </div>

          {/* Hidden native mobile camera capture input */}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Capture barcode photo with mobile camera"
            onChange={(e) => void handlePhotoCapture(e)}
            className="hidden"
          />

          {/* Camera Controls & Mobile Camera Photo Capture */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={decodingPhoto}
                onClick={() => {
                  primeAudioContext();
                  photoInputRef.current?.click();
                }}
                className="min-h-[36px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{decodingPhoto ? 'Reading Photo...' : 'Mobile Camera Photo'}</span>
              </button>

              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    torchOn
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  <span>{torchOn ? 'Flash On' : 'Flash'}</span>
                </button>
              )}

              {devices.length > 1 ? (
                <select
                  aria-label="Select camera"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    void startScanner(nextId);
                  }}
                  className="min-h-[36px] max-w-[165px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  {devices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    primeAudioContext();
                    const nextFront = !preferFrontCamera;
                    setPreferFrontCamera(nextFront);
                    setSelectedDeviceId('');
                    void startScanner(undefined, nextFront);
                  }}
                  title="Switch front / back camera"
                  className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                  <span>Flip Cam</span>
                </button>
              )}
            </div>

            {allowContinuous && (
              <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={continuous}
                  onChange={(e) => setContinuous(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-700"
                />
                <span>Multi-Scan Mode</span>
              </label>
            )}
          </div>

          {photoError && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-2 text-amber-900 dark:text-amber-200 font-semibold text-xs">
              {photoError}
            </div>
          )}

          {lastScanLabel && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-emerald-900 dark:text-emerald-200 font-bold text-xs">
              {lastScanLabel}
            </div>
          )}

          {/* USB / Manual Barcode Entry Fallback */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              primeAudioContext();
              const clean = normalizeBarcodeValue(manualCode);
              if (!clean) return;
              handleCodeDetected(clean);
              setManualCode('');
            }}
            className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 space-y-2"
          >
            <div className="flex items-center gap-1.5 font-extrabold text-slate-700 dark:text-slate-200">
              <Keyboard className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>USB Scanner / Manual Barcode Entry</span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={manualInputRef}
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Scan with gun or type barcode..."
                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs cursor-pointer shrink-0"
              >
                Use Code
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
