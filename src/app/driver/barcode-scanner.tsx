'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, ScanBarcode, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Job } from '@/lib/driver-flow';

type BarcodeDetectorResult = { rawValue?: string };
type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
};
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

type ScanItem = Job['items'][number] & { barcode?: string };

export function BarcodeScannerButton({ jobs }: { jobs: Job[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [scanResult, setScanResult] = useState('');
  const [matchedJob, setMatchedJob] = useState<Job | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  function handleCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setScanResult(code);
    const lower = code.toLowerCase();
    const found = jobs.find((job) => {
      if (job.id.toLowerCase() === lower) return true;
      if (job.templateId?.toLowerCase() === lower) return true;
      return job.items.some((item) => {
        const entry = item as ScanItem;
        return (
          entry.sku?.toLowerCase() === lower ||
          entry.barcode?.toLowerCase() === lower
        );
      });
    });
    if (found) {
      setMatchedJob(found);
      setCameraError('');
    } else {
      setMatchedJob(null);
      setCameraError(`找不到與「${code}」相符的配送單或貨品。`);
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    let cancelled = false;
    let timer: number | undefined;

    async function start() {
      setCameraError('');
      setScanResult('');
      setMatchedJob(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('此瀏覽器不支援相機存取，請改用下方輸入框或藍牙條碼槍。');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
        if (!Detector) {
          setCameraError('此瀏覽器暫不支援即時鏡頭解碼（例如部分 iOS 版本），請使用下方輸入框或藍牙條碼槍。');
          return;
        }
        const detector = new Detector({
          formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e'],
        });

        const scanLoop = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const results = await detector.detect(videoRef.current);
              const rawValue = results[0]?.rawValue?.trim();
              if (rawValue) {
                handleCode(rawValue);
                return;
              }
            }
          } catch {
            // Keep scanning on transient frame errors.
          }
          timer = window.setTimeout(() => { void scanLoop(); }, 300);
        };
        timer = window.setTimeout(() => { void scanLoop(); }, 300);
      } catch {
        if (!cancelled) {
          setCameraError('無法開啟相機，請確認已允許相機權限，或改用下方輸入框。');
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      stopCamera();
    };
  }, [open]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    handleCode(manualCode);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="tw:min-h-10 tw:gap-1.5"
        onClick={() => setOpen(true)}
      >
        <ScanBarcode size={16} aria-hidden />
        掃碼取貨
      </Button>

      <Dialog open={open} onOpenChange={(next) => { if (!next) stopCamera(); setOpen(next); }}>
        <DialogContent className="tw:max-w-md tw:gap-4">
          <DialogHeader>
            <DialogTitle className="tw:flex tw:items-center tw:gap-2">
              <Camera size={18} aria-hidden />
              掃描條碼 / QR Code
            </DialogTitle>
            <DialogDescription>
              對準送貨單單號（QR / 條碼）或貨品 EAN-13 條碼，即可快速開啟對應配送單。
            </DialogDescription>
          </DialogHeader>

          <div className="tw:relative tw:aspect-video tw:w-full tw:overflow-hidden tw:rounded-lg tw:bg-slate-900">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="tw:h-full tw:w-full tw:object-cover"
            />
            <div className="tw:pointer-events-none tw:absolute tw:inset-6 tw:rounded-lg tw:border-2 tw:border-dashed tw:border-white/70" />
          </div>

          <form onSubmit={onSubmit} className="tw:flex tw:gap-2">
            <label className="tw:relative tw:flex-1">
              <Search size={14} className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-2.5 tw:-translate-y-1/2 tw:text-muted-foreground" aria-hidden />
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="或手動輸入／掃入單號、SKU、EAN-13"
                className="tw:h-9 tw:w-full tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-background tw:pr-3 tw:pl-8 tw:text-base tw:sm:text-sm"
              />
            </label>
            <Button type="submit" size="sm">查詢</Button>
          </form>

          {cameraError && (
            <p className="tw:m-0 tw:text-xs tw:text-warning" role="status">{cameraError}</p>
          )}

          {matchedJob && (
            <div className="tw:grid tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-muted/40 tw:p-3 tw:text-sm">
              <div className="tw:text-xs tw:text-muted-foreground">已配對條碼：<span className="tw:font-mono">{scanResult}</span></div>
              <div className="tw:font-semibold">{matchedJob.id} · {matchedJob.recipient}</div>
              <div className="tw:text-xs tw:text-muted-foreground">{matchedJob.address}</div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  stopCamera();
                  setOpen(false);
                  router.push(`/driver/${encodeURIComponent(matchedJob.id)}`);
                }}
              >
                開啟配送單並取貨
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ItemBarcodeScannerDialog({
  open,
  onOpenChange,
  item,
  onMatched,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: {
    name: string;
    sku?: string;
    barcode?: string;
    quantity?: number;
    unit?: string;
    image?: string;
    imageUrl?: string;
  } | null;
  onMatched: (code: string) => void;
}) {
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [matchError, setMatchError] = useState('');
  const [matchedCode, setMatchedCode] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  function verifyCode(raw: string) {
    const code = raw.trim();
    if (!code || !item) return;
    const lower = code.toLowerCase();
    const expectedSku = item.sku?.toLowerCase();
    const expectedBarcode = item.barcode?.toLowerCase();
    const hasExpected = Boolean(expectedSku || expectedBarcode);
    if (!hasExpected || lower === expectedSku || lower === expectedBarcode) {
      setMatchError('');
      setMatchedCode(code);
      stopCamera();
    } else {
      const target = [item.sku, item.barcode].filter(Boolean).join(' / ');
      setMatchError(`條碼「${code}」與此貨品不符（預期：${target}）。`);
    }
  }

  useEffect(() => {
    if (!open || !item) {
      stopCamera();
      return;
    }
    let cancelled = false;
    let timer: number | undefined;

    async function start() {
      setCameraError('');
      setMatchError('');
      setMatchedCode('');
      setManualCode('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('此瀏覽器不支援相機存取，請改用下方輸入框或藍牙條碼槍。');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
        if (!Detector) {
          setCameraError('此瀏覽器暫不支援即時鏡頭解碼，請使用下方輸入框或藍牙條碼槍。');
          return;
        }
        const detector = new Detector({
          formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e'],
        });

        const scanLoop = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const results = await detector.detect(videoRef.current);
              const rawValue = results[0]?.rawValue?.trim();
              if (rawValue) {
                verifyCode(rawValue);
                return;
              }
            }
          } catch {
            // Keep scanning on transient frame errors.
          }
          timer = window.setTimeout(() => { void scanLoop(); }, 300);
        };
        timer = window.setTimeout(() => { void scanLoop(); }, 300);
      } catch {
        if (!cancelled) {
          setCameraError('無法開啟相機，請確認已允許相機權限，或改用下方輸入框。');
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      stopCamera();
    };
  }, [open, item?.sku, item?.barcode]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    verifyCode(manualCode);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) stopCamera(); onOpenChange(next); }}>
      <DialogContent className="tw:max-w-md tw:gap-4">
        <DialogHeader>
          <DialogTitle className="tw:flex tw:items-center tw:gap-2">
            <ScanBarcode size={18} aria-hidden />
            掃碼確認取貨
          </DialogTitle>
          <DialogDescription>
            {item ? `請掃描「${item.name}」的 SKU / 條碼${item.sku ? `（${item.sku}）` : ''}。` : '請掃描貨品條碼。'}
          </DialogDescription>
        </DialogHeader>

        <div className="tw:relative tw:aspect-video tw:w-full tw:overflow-hidden tw:rounded-lg tw:bg-slate-900">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="tw:h-full tw:w-full tw:object-cover"
          />
          <div className="tw:pointer-events-none tw:absolute tw:inset-6 tw:rounded-lg tw:border-2 tw:border-dashed tw:border-white/70" />
        </div>

        <form onSubmit={onSubmit} className="tw:flex tw:gap-2">
          <label className="tw:relative tw:flex-1">
            <Search size={14} className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-2.5 tw:-translate-y-1/2 tw:text-muted-foreground" aria-hidden />
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="或手動輸入／掃入 SKU、條碼"
              className="tw:h-9 tw:w-full tw:rounded-md tw:border tw:border-solid tw:border-border tw:bg-background tw:pr-3 tw:pl-8 tw:text-base tw:sm:text-sm"
            />
          </label>
          <Button type="submit" size="sm">查詢</Button>
        </form>

        {matchError && (
          <p className="tw:m-0 tw:text-xs tw:text-destructive" role="alert">{matchError}</p>
        )}
        {cameraError && !matchedCode && (
          <p className="tw:m-0 tw:text-xs tw:text-warning" role="status">{cameraError}</p>
        )}

        {matchedCode && item && (
          <div className="tw:grid tw:gap-3 tw:rounded-lg tw:border tw:border-solid tw:border-success/40 tw:bg-success-soft/40 tw:p-3 tw:text-sm">
            <div className="tw:text-xs tw:font-medium tw:text-success">
              已配對條碼：<span className="tw:font-mono">{matchedCode}</span>
            </div>
            <div className="tw:flex tw:items-center tw:gap-3">
              {(item.imageUrl || item.image) && (
                <img
                  src={item.imageUrl || item.image}
                  alt={item.name}
                  className="tw:size-14 tw:shrink-0 tw:rounded-md tw:bg-card tw:object-contain"
                />
              )}
              <div className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
                <div className="tw:font-semibold">{item.name}</div>
                {item.sku && <div className="tw:text-xs tw:text-muted-foreground">SKU：<span className="tw:font-mono">{item.sku}</span></div>}
                {item.barcode && <div className="tw:text-xs tw:text-muted-foreground">條碼：<span className="tw:font-mono">{item.barcode}</span></div>}
                {typeof item.quantity === 'number' && (
                  <div className="tw:text-xs tw:text-muted-foreground">數量：{item.quantity}{item.unit ?? ''}</div>
                )}
              </div>
            </div>
            <div className="tw:grid tw:grid-cols-2 tw:gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setMatchedCode('');
                  setManualCode('');
                }}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onMatched(matchedCode);
                  setMatchedCode('');
                  onOpenChange(false);
                }}
              >
                確定
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
