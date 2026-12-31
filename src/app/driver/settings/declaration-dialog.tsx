'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Camera,
  CheckCircle2,
  FileImage,
  ImagePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { hkDate } from '@/lib/driver-flow';
import { cn } from '@/lib/utils';

export const DECLARATION_CATEGORIES = ['入油', '抄牌', '買材料', '其他'] as const;
export type DeclarationCategory = (typeof DECLARATION_CATEGORIES)[number];

export type DeclarationItem = {
  id: string;
  driverAccount: string;
  driverName: string;
  date: string;
  category: DeclarationCategory;
  customCategory?: string;
  amount: number | null;
  notes: string;
  images: string[];
  createdAt: string;
};

const CATEGORY_TONES: Record<DeclarationCategory, Tone> = {
  入油: 'info',
  抄牌: 'danger',
  買材料: 'warning',
  其他: 'neutral',
};

const MAX_IMAGES = 6;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const COMPRESS_THRESHOLD = 1.2 * 1024 * 1024;
const MAX_EDGE = 1600;

function yesterdayHk(): string {
  const d = new Date(Date.now() - 86_400_000);
  return hkDate(d);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.readAsDataURL(file);
  });
}

async function prepareImageDataUrl(file: File): Promise<string> {
  const supported = ['image/png', 'image/jpeg', 'image/webp'];
  const raw = await readAsDataUrl(file);
  if (supported.includes(file.type) && file.size <= COMPRESS_THRESHOLD) {
    return raw;
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const longest = Math.max(img.naturalWidth, img.naturalHeight);
      const scale = longest > MAX_EDGE ? MAX_EDGE / longest : 1;
      const width = Math.max(1, Math.round(img.naturalWidth * scale));
      const height = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        if (supported.includes(file.type) && file.size <= MAX_UPLOAD_BYTES) resolve(raw);
        else reject(new Error('無法處理此圖片'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const compressed = canvas.toDataURL('image/jpeg', 0.82);
      resolve(compressed);
    };
    img.onerror = () => {
      if (supported.includes(file.type) && file.size <= MAX_UPLOAD_BYTES) resolve(raw);
      else reject(new Error('圖片格式不支援'));
    };
    img.src = raw;
  });
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverName: string;
  items: DeclarationItem[];
  loadingList: boolean;
  onCreated: (item: DeclarationItem) => void;
  onDeleted: (id: string) => void;
};

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;

export function DeclarationDialog({
  open,
  onOpenChange,
  driverName,
  items,
  loadingList,
  onCreated,
  onDeleted,
}: Props) {
  const reduced = useReducedMotion();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'form' | 'history'>('form');
  const [date, setDate] = useState(() => hkDate(new Date()));
  const [category, setCategory] = useState<DeclarationCategory>('入油');
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [processingImages, setProcessingImages] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const todayStr = hkDate(new Date());
  const yesterdayStr = yesterdayHk();

  useEffect(() => {
    if (!open) {
      setError('');
      setSuccess('');
      setConfirmDeleteId(null);
      setPreviewUrl(null);
    }
  }, [open]);

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    setError('');
    setSuccess('');
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    if (images.length + files.length > MAX_IMAGES) {
      setError(`每次申報最多可上載 ${MAX_IMAGES} 張圖片。`);
      return;
    }
    setProcessingImages(true);
    try {
      const next: string[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          setError(`「${file.name}」不是圖片檔案。`);
          continue;
        }
        try {
          const dataUrl = await prepareImageDataUrl(file);
          next.push(dataUrl);
        } catch {
          setError(`讀取「${file.name}」失敗。`);
        }
      }
      if (next.length) setImages((prev) => [...prev, ...next]);
    } finally {
      setProcessingImages(false);
    }
  }

  function removeImage(index: number) {
    setImages((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!date) {
      setError('請選擇申報日期。');
      return;
    }
    if (images.length === 0) {
      setError('請至少拍照或上載一張圖片。');
      return;
    }
    if (category === '其他' && !customCategory.trim()) {
      setError('請輸入其他類別內容。');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/declarations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverName,
          date,
          category,
          customCategory: category === '其他' ? customCategory.trim() : undefined,
          amount: amount.trim() === '' ? null : Number(amount),
          notes,
          images,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '提交失敗，請稍後再試。');
        return;
      }
      setCustomCategory('');
      setAmount('');
      setNotes('');
      setImages([]);
      if (data.declaration) {
        onCreated(data.declaration);
      }
      setSuccess('已提交申報');
      setTab('history');
    } catch {
      setError('網絡錯誤，請稍後再試。');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/declarations/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onDeleted(id);
      }
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  }

  const inputClass =
    'tw:box-border tw:h-11 tw:w-full tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-card tw:px-3.5 tw:text-sm tw:text-foreground tw:placeholder:text-muted-foreground/70 tw:focus:border-primary tw:focus:outline-none tw:focus:ring-2 tw:focus:ring-ring/20';

  return (
    <>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <AnimatePresence>
          {open && (
            <DialogPrimitive.Portal forceMount>
              <DialogPrimitive.Overlay asChild forceMount>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduced ? 0 : 0.24, ease: SHEET_EASE }}
                  className="tw:fixed tw:inset-0 tw:z-[60] tw:bg-scrim/45 tw:backdrop-blur-[2px]"
                />
              </DialogPrimitive.Overlay>
              <div className="tw:pointer-events-none tw:fixed tw:inset-0 tw:z-[60] tw:flex tw:items-end tw:justify-center tw:sm:items-center tw:sm:p-4">
                <DialogPrimitive.Content asChild forceMount aria-describedby={undefined}>
                  <motion.div
                    initial={reduced ? { opacity: 0 } : { opacity: 0, y: 56 }}
                    animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, y: 56 }}
                    transition={{ duration: reduced ? 0 : 0.28, ease: SHEET_EASE }}
                    className={cn(
                      'tw:pointer-events-auto tw:flex tw:w-full tw:flex-col tw:overflow-hidden tw:bg-card tw:text-card-foreground tw:shadow-lg tw:outline-none',
                      'tw:max-h-[90dvh] tw:rounded-t-2xl tw:border-0 tw:border-t tw:border-solid tw:border-border',
                      'tw:sm:max-w-lg tw:sm:max-h-[85dvh] tw:sm:rounded-2xl tw:sm:border',
                    )}
                  >
            {/* Mobile grab bar */}
            <div aria-hidden className="tw:flex tw:justify-center tw:pt-2.5 tw:pb-1 tw:sm:hidden">
              <span className="tw:h-1 tw:w-10 tw:rounded-full tw:bg-border" />
            </div>

            {/* Header */}
            <div className="tw:flex tw:items-center tw:justify-between tw:px-4 tw:pt-2 tw:pb-3 tw:sm:pt-4 tw:sm:px-5">
              <DialogPrimitive.Title className="tw:m-0 tw:text-lg tw:font-semibold tw:text-foreground">
                每日申報
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="關閉"
                className="tw:focus-ring tw:grid tw:size-10 tw:cursor-pointer tw:place-items-center tw:rounded-full tw:border-0 tw:bg-muted tw:text-muted-foreground tw:hover:text-foreground"
              >
                <X aria-hidden size={18} />
              </DialogPrimitive.Close>
            </div>

            {/* Segmented tabs */}
            <div className="tw:px-4 tw:pb-3 tw:sm:px-5">
              <div role="tablist" aria-label="申報分頁" className="tw:grid tw:grid-cols-2 tw:gap-1 tw:rounded-xl tw:bg-muted tw:p-1">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'form'}
                  onClick={() => { setTab('form'); setError(''); }}
                  className={cn(
                    'tw:focus-ring tw:flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-1.5 tw:rounded-lg tw:border-0 tw:text-sm tw:font-semibold tw:transition-colors',
                    tab === 'form' ? 'tw:bg-card tw:text-foreground tw:shadow-sm' : 'tw:bg-transparent tw:text-muted-foreground tw:hover:text-foreground',
                  )}
                >
                  <Plus aria-hidden size={16} />
                  新增申報
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'history'}
                  onClick={() => { setTab('history'); setError(''); }}
                  className={cn(
                    'tw:focus-ring tw:flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-1.5 tw:rounded-lg tw:border-0 tw:text-sm tw:font-semibold tw:transition-colors',
                    tab === 'history' ? 'tw:bg-card tw:text-foreground tw:shadow-sm' : 'tw:bg-transparent tw:text-muted-foreground tw:hover:text-foreground',
                  )}
                >
                  我的申報紀錄
                  <span className={cn(
                    'tw:inline-flex tw:min-w-5 tw:items-center tw:justify-center tw:rounded-full tw:px-1.5 tw:py-0.5 tw:text-[11px] tw:font-semibold tw:tabular-nums',
                    tab === 'history' ? 'tw:bg-muted tw:text-foreground' : 'tw:bg-card/80 tw:text-muted-foreground',
                  )}>
                    {items.length}
                  </span>
                </button>
              </div>
            </div>

            <div className="tw:h-px tw:shrink-0 tw:bg-border" />

            {tab === 'form' ? (
              <form onSubmit={handleSubmit} className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
                <div className="tw:grid tw:min-h-0 tw:flex-1 tw:gap-4 tw:overflow-y-auto tw:overscroll-contain tw:px-4 tw:py-4 tw:sm:px-5">
                  {/* Images first — fastest for drivers taking receipt/ticket photos */}
                  <div className="tw:grid tw:gap-2">
                    <div className="tw:flex tw:items-center tw:justify-between">
                      <span className="tw:text-sm tw:font-medium tw:text-foreground">
                        收據／相片 <span className="tw:text-destructive">*</span>
                      </span>
                      <span className="tw:text-xs tw:tabular-nums tw:text-muted-foreground">
                        {images.length}/{MAX_IMAGES}
                      </span>
                    </div>

                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="tw:hidden"
                      onChange={handleFiles}
                    />
                    <input
                      ref={galleryInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      className="tw:hidden"
                      onChange={handleFiles}
                    />

                    <div className="tw:grid tw:grid-cols-2 tw:gap-2.5">
                      <button
                        type="button"
                        disabled={processingImages || images.length >= MAX_IMAGES}
                        onClick={() => cameraInputRef.current?.click()}
                        className="tw:focus-ring tw:flex tw:min-h-12 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-primary/25 tw:bg-accent tw:px-3 tw:text-sm tw:font-semibold tw:text-primary tw:hover:bg-accent/80 tw:disabled:cursor-not-allowed tw:disabled:opacity-50"
                      >
                        <Camera aria-hidden size={18} />
                        立即拍照
                      </button>
                      <button
                        type="button"
                        disabled={processingImages || images.length >= MAX_IMAGES}
                        onClick={() => galleryInputRef.current?.click()}
                        className="tw:focus-ring tw:flex tw:min-h-12 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-card tw:px-3 tw:text-sm tw:font-medium tw:text-foreground tw:hover:bg-muted tw:disabled:cursor-not-allowed tw:disabled:opacity-50"
                      >
                        <ImagePlus aria-hidden size={18} />
                        從相簿選擇
                      </button>
                    </div>

                    {processingImages && (
                      <p className="tw:m-0 tw:text-xs tw:text-muted-foreground">正在處理圖片…</p>
                    )}

                    {images.length > 0 && (
                      <div className="tw:grid tw:grid-cols-3 tw:gap-2 tw:pt-1">
                        {images.map((src, idx) => (
                          <div key={idx} className="tw:relative tw:aspect-square tw:overflow-hidden tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-muted">
                            <button
                              type="button"
                              onClick={() => setPreviewUrl(src)}
                              aria-label={`放大預覽圖片 ${idx + 1}`}
                              className="tw:block tw:size-full tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0"
                            >
                              <img src={src} alt={`申報圖片 ${idx + 1}`} className="tw:size-full tw:object-cover" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeImage(idx)}
                              aria-label="移除圖片"
                              className="tw:absolute tw:top-1.5 tw:right-1.5 tw:grid tw:size-7 tw:cursor-pointer tw:place-items-center tw:rounded-full tw:border-0 tw:bg-scrim/70 tw:text-primary-foreground"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Category */}
                  <div className="tw:grid tw:gap-2">
                    <span className="tw:text-sm tw:font-medium tw:text-foreground">類別</span>
                    <div className="tw:grid tw:grid-cols-4 tw:gap-2">
                      {DECLARATION_CATEGORIES.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setCategory(item)}
                          aria-pressed={category === item}
                          className={cn(
                            'tw:focus-ring tw:min-h-11 tw:cursor-pointer tw:rounded-xl tw:border tw:border-solid tw:px-1 tw:text-sm tw:font-medium tw:transition-colors',
                            category === item
                              ? 'tw:border-primary tw:bg-primary tw:text-primary-foreground'
                              : 'tw:border-border tw:bg-card tw:text-foreground tw:hover:bg-muted',
                          )}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                    {category === '其他' && (
                      <div className="tw:grid tw:gap-1.5 tw:pt-0.5">
                        <label htmlFor="decl-custom-category" className="tw:text-xs tw:font-medium tw:text-muted-foreground">
                          請說明類別 <span className="tw:text-destructive">*</span>
                        </label>
                        <input
                          id="decl-custom-category"
                          type="text"
                          maxLength={50}
                          placeholder="例如：洗車、隧道費、泊車費"
                          value={customCategory}
                          onChange={(e) => setCustomCategory(e.target.value)}
                          autoFocus
                          className={inputClass}
                        />
                      </div>
                    )}
                  </div>

                  {/* Date with quick Today / Yesterday buttons */}
                  <div className="tw:grid tw:gap-2">
                    <div className="tw:flex tw:items-center tw:justify-between tw:gap-2">
                      <label htmlFor="decl-date" className="tw:text-sm tw:font-medium tw:text-foreground">日期</label>
                      <div className="tw:flex tw:gap-1.5">
                        {[
                          { label: '今天', value: todayStr },
                          { label: '昨天', value: yesterdayStr },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setDate(preset.value)}
                            className={cn(
                              'tw:cursor-pointer tw:rounded-full tw:border tw:border-solid tw:px-2.5 tw:py-1 tw:text-xs tw:font-medium',
                              date === preset.value
                                ? 'tw:border-primary tw:bg-primary/10 tw:text-primary'
                                : 'tw:border-border tw:bg-card tw:text-muted-foreground tw:hover:text-foreground',
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id="decl-date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                      className={cn(inputClass, 'tw:tabular-nums')}
                    />
                  </div>

                  {/* Amount */}
                  <div className="tw:grid tw:gap-1.5">
                    <label htmlFor="decl-amount" className="tw:text-sm tw:font-medium tw:text-foreground">
                      金額 <span className="tw:text-xs tw:font-normal tw:text-muted-foreground">選填</span>
                    </label>
                    <div className="tw:relative">
                      <span aria-hidden className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-3.5 tw:-translate-y-1/2 tw:text-sm tw:font-medium tw:text-muted-foreground">
                        HK$
                      </span>
                      <input
                        id="decl-amount"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="0"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className={cn(inputClass, 'tw:pl-12 tw:tabular-nums')}
                      />
                    </div>
                  </div>

                  {/* Notes */}
                  <div className="tw:grid tw:gap-1.5">
                    <label htmlFor="decl-notes" className="tw:text-sm tw:font-medium tw:text-foreground">
                      備註 <span className="tw:text-xs tw:font-normal tw:text-muted-foreground">選填</span>
                    </label>
                    <textarea
                      id="decl-notes"
                      rows={2}
                      maxLength={500}
                      placeholder="地點、單號或簡單說明"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="tw:box-border tw:w-full tw:resize-none tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-card tw:p-3 tw:text-sm tw:text-foreground tw:placeholder:text-muted-foreground/70 tw:focus:border-primary tw:focus:outline-none tw:focus:ring-2 tw:focus:ring-ring/20"
                    />
                  </div>

                  {error && (
                    <p role="alert" className="tw:m-0 tw:rounded-xl tw:border tw:border-solid tw:border-destructive/25 tw:bg-destructive-soft tw:px-3 tw:py-2.5 tw:text-xs tw:font-medium tw:text-destructive">
                      {error}
                    </p>
                  )}
                </div>

                {/* Pinned submit bar */}
                <div className="tw:shrink-0 tw:border-0 tw:border-t tw:border-solid tw:border-border tw:bg-card tw:px-4 tw:pt-3 tw:pb-[calc(0.875rem+env(safe-area-inset-bottom))] tw:sm:px-5 tw:sm:pb-4">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={submitting || processingImages}
                    className="tw:w-full tw:rounded-xl"
                  >
                    {submitting ? '提交中…' : '提交申報'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="tw:grid tw:min-h-0 tw:flex-1 tw:content-start tw:gap-3 tw:overflow-y-auto tw:overscroll-contain tw:bg-background tw:px-4 tw:pt-3 tw:pb-[calc(1rem+env(safe-area-inset-bottom))] tw:sm:px-5">
                {success && (
                  <p role="status" className="tw:m-0 tw:flex tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-success/25 tw:bg-success-soft tw:px-3 tw:py-2.5 tw:text-sm tw:font-medium tw:text-success">
                    <CheckCircle2 aria-hidden size={16} />
                    {success}
                  </p>
                )}

                {loadingList ? (
                  <p className="tw:m-0 tw:py-8 tw:text-center tw:text-sm tw:text-muted-foreground">載入中…</p>
                ) : items.length === 0 ? (
                  <div className="tw:flex tw:flex-col tw:items-center tw:gap-3 tw:py-10 tw:text-center">
                    <span className="tw:grid tw:size-12 tw:place-items-center tw:rounded-full tw:bg-muted tw:text-muted-foreground">
                      <FileImage aria-hidden size={22} />
                    </span>
                    <div className="tw:grid tw:gap-1">
                      <p className="tw:m-0 tw:text-sm tw:font-semibold tw:text-foreground">暫無申報紀錄</p>
                      <p className="tw:m-0 tw:text-xs tw:text-muted-foreground">提交後會自動保存在這裡</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setTab('form')} className="tw:rounded-lg">
                      <Plus aria-hidden size={14} />
                      立即新增
                    </Button>
                  </div>
                ) : (
                  items.map((item) => (
                    <article
                      key={item.id}
                      className="tw:grid tw:gap-2.5 tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-card tw:p-3.5"
                    >
                      <div className="tw:flex tw:items-center tw:justify-between tw:gap-2">
                        <div className="tw:flex tw:min-w-0 tw:flex-wrap tw:items-center tw:gap-2">
                          <Badge tone={CATEGORY_TONES[item.category] ?? 'neutral'}>
                            {item.category === '其他' && item.customCategory
                              ? `其他 · ${item.customCategory}`
                              : item.category}
                          </Badge>
                          <time className="tw:text-xs tw:font-medium tw:tabular-nums tw:text-muted-foreground">
                            {item.date}
                          </time>
                        </div>
                        <div className="tw:flex tw:shrink-0 tw:items-center tw:gap-2">
                          {item.amount !== null && (
                            <span className="tw:text-sm tw:font-semibold tw:tabular-nums tw:text-foreground">
                              HK$ {item.amount}
                            </span>
                          )}
                          {confirmDeleteId === item.id ? (
                            <div className="tw:flex tw:items-center tw:gap-1">
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => handleDelete(item.id)}
                                className="tw:cursor-pointer tw:rounded-md tw:border-0 tw:bg-destructive tw:px-2 tw:py-1 tw:text-xs tw:font-semibold tw:text-destructive-foreground tw:disabled:opacity-50"
                              >
                                {deletingId === item.id ? '刪除中' : '刪除'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="tw:cursor-pointer tw:rounded-md tw:border-0 tw:bg-muted tw:px-2 tw:py-1 tw:text-xs tw:font-medium tw:text-foreground"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label="刪除申報"
                              className="tw:grid tw:size-8 tw:cursor-pointer tw:place-items-center tw:rounded-lg tw:border-0 tw:bg-transparent tw:text-muted-foreground tw:hover:bg-destructive-soft tw:hover:text-destructive"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.notes && (
                        <p className="tw:m-0 tw:text-sm tw:leading-snug tw:text-foreground/90">{item.notes}</p>
                      )}

                      {item.images.length > 0 && (
                        <div className="tw:flex tw:flex-wrap tw:gap-2">
                          {item.images.map((url, idx) => (
                            <button
                              key={url}
                              type="button"
                              onClick={() => setPreviewUrl(url)}
                              className="tw:size-16 tw:cursor-pointer tw:overflow-hidden tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-muted tw:p-0"
                            >
                              <img src={url} alt={`申報圖片 ${idx + 1}`} className="tw:size-full tw:object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  ))
                )}
              </div>
            )}
                  </motion.div>
                </DialogPrimitive.Content>
              </div>
            </DialogPrimitive.Portal>
          )}
        </AnimatePresence>
      </DialogPrimitive.Root>

      {/* Fullscreen image preview */}
      {previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="圖片預覽"
          className="tw:fixed tw:inset-0 tw:z-[70] tw:flex tw:items-center tw:justify-center tw:bg-scrim/85 tw:p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            aria-label="關閉預覽"
            onClick={() => setPreviewUrl(null)}
            className="tw:absolute tw:top-4 tw:right-4 tw:grid tw:size-11 tw:cursor-pointer tw:place-items-center tw:rounded-full tw:border-0 tw:bg-card/20 tw:text-primary-foreground"
          >
            <X size={20} />
          </button>
          <img
            src={previewUrl}
            alt="申報圖片預覽"
            className="tw:max-h-[85vh] tw:max-w-[92vw] tw:rounded-xl tw:object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
