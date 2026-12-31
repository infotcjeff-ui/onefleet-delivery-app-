'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, FileImage, Receipt, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const CATEGORIES = ['全部', '抄牌', '買材料', '入油', '其他'] as const;
type FilterCategory = (typeof CATEGORIES)[number];

type DeclarationItem = {
  id: string;
  driverAccount: string;
  driverName: string;
  date: string;
  category: '抄牌' | '買材料' | '入油' | '其他';
  customCategory?: string;
  amount: number | null;
  notes: string;
  images: string[];
  createdAt: string;
};

export default function AdminDeclarationsPage() {
  const [items, setItems] = useState<DeclarationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState<FilterCategory>('全部');
  const [dateFilter, setDateFilter] = useState('');
  const [query, setQuery] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/declarations', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '載入申報紀錄失敗。');
        return;
      }
      setItems(Array.isArray(data.declarations) ? data.declarations : []);
    } catch {
      setError('網絡錯誤，無法載入申報紀錄。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleDelete(id: string) {
    if (!window.confirm('確定要刪除此申報紀錄？')) return;
    try {
      const res = await fetch(`/api/declarations/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // ignore
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== '全部' && item.category !== category) return false;
      if (dateFilter && item.date !== dateFilter) return false;
      if (q) {
        const hay = `${item.driverAccount} ${item.driverName} ${item.notes} ${item.category} ${item.customCategory ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, category, dateFilter, query]);

  const totalAmount = useMemo(
    () => filtered.reduce((sum, item) => sum + (item.amount ?? 0), 0),
    [filtered],
  );

  return (
    <div className="tw:grid tw:gap-4">
      {/* Header & Summary */}
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
        <div className="tw:flex tw:items-center tw:gap-2">
          <Receipt aria-hidden size={20} className="tw:text-primary" />
          <h2 className="tw:m-0 tw:text-lg tw:font-semibold tw:text-foreground">司機申報紀錄</h2>
          <Badge>{filtered.length} 筆</Badge>
        </div>
        <div className="tw:flex tw:items-center tw:gap-3">
          <span className="tw:text-sm tw:font-medium tw:tabular-nums tw:text-muted-foreground">
            篩選總金額：<strong className="tw:text-foreground">HK$ {totalAmount.toLocaleString('en-HK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</strong>
          </span>
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="tw:gap-1.5">
            <RefreshCw aria-hidden size={14} className={loading ? 'tw:animate-spin' : undefined} />
            重新載入
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="tw:grid tw:gap-3 tw:p-4">
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={cn(
                'tw:rounded-lg tw:border tw:border-solid tw:px-3 tw:py-1.5 tw:text-xs tw:font-medium tw:transition-colors',
                category === item
                  ? 'tw:border-primary tw:bg-primary tw:text-primary-foreground'
                  : 'tw:border-border tw:bg-background tw:text-foreground tw:hover:bg-muted',
              )}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="tw:grid tw:grid-cols-1 tw:gap-3 tw:sm:grid-cols-2">
          <div className="tw:relative">
            <Search aria-hidden size={15} className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-3 tw:-translate-y-1/2 tw:text-muted-foreground" />
            <input
              type="search"
              placeholder="搜尋司機帳號、姓名或備註…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="tw:h-10 tw:w-full tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-background tw:pr-3 tw:pl-9 tw:text-sm tw:text-foreground tw:focus:border-primary tw:focus:outline-none"
            />
          </div>
          <div className="tw:flex tw:items-center tw:gap-2">
            <CalendarDays aria-hidden size={16} className="tw:shrink-0 tw:text-muted-foreground" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="tw:h-10 tw:flex-1 tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-background tw:px-3 tw:text-sm tw:text-foreground tw:focus:border-primary tw:focus:outline-none"
            />
            {dateFilter && (
              <Button variant="outline" size="sm" onClick={() => setDateFilter('')}>
                清除日期
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Content */}
      {error && (
        <p role="alert" className="tw:m-0 tw:rounded-xl tw:border tw:border-solid tw:border-destructive/30 tw:bg-destructive/10 tw:px-4 tw:py-3 tw:text-sm tw:text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <Card className="tw:p-6 tw:text-center tw:text-sm tw:text-muted-foreground">載入中…</Card>
      ) : filtered.length === 0 ? (
        <Card className="tw:flex tw:flex-col tw:items-center tw:gap-2 tw:p-10 tw:text-muted-foreground">
          <FileImage aria-hidden size={28} />
          <span className="tw:text-sm">暫無符合條件的申報紀錄</span>
        </Card>
      ) : (
        <div className="tw:grid tw:gap-3">
          {filtered.map((item) => (
            <Card key={item.id} className="tw:grid tw:gap-3 tw:p-4">
              <div className="tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-2">
                <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
                  <Badge>
                    {item.category === '其他' && item.customCategory
                      ? `其他 · ${item.customCategory}`
                      : item.category}
                  </Badge>
                  <time className="tw:text-sm tw:font-semibold tw:tabular-nums tw:text-foreground">{item.date}</time>
                  <span className="tw:text-sm tw:text-muted-foreground">
                    司機：<strong className="tw:text-foreground">{item.driverName || item.driverAccount}</strong>
                    {item.driverName && item.driverName !== item.driverAccount && ` (${item.driverAccount})`}
                  </span>
                  {item.amount !== null && (
                    <span className="tw:rounded-md tw:bg-muted tw:px-2 tw:py-0.5 tw:text-xs tw:font-semibold tw:tabular-nums tw:text-foreground">
                      HK$ {item.amount}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  aria-label="刪除申報"
                  className="tw:grid tw:size-8 tw:place-items-center tw:rounded-lg tw:text-muted-foreground tw:hover:bg-destructive/10 tw:hover:text-destructive"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              {item.notes && <p className="tw:m-0 tw:text-sm tw:text-foreground/90">{item.notes}</p>}
              {item.images.length > 0 && (
                <div className="tw:flex tw:flex-wrap tw:gap-2">
                  {item.images.map((url, idx) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setPreviewUrl(url)}
                      className="tw:size-20 tw:overflow-hidden tw:rounded-xl tw:border tw:border-solid tw:border-border tw:bg-muted tw:transition-transform tw:hover:scale-[1.03]"
                    >
                      <img src={url} alt={`申報圖片 ${idx + 1}`} className="tw:size-full tw:object-cover" />
                    </button>
                  ))}
                </div>
              )}
              <div className="tw:text-xs tw:tabular-nums tw:text-muted-foreground">
                提交時間：{new Date(item.createdAt).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', hour12: false })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="tw:fixed tw:inset-0 tw:z-50 tw:flex tw:items-center tw:justify-center tw:bg-black/80 tw:p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            aria-label="關閉預覽"
            onClick={() => setPreviewUrl(null)}
            className="tw:absolute tw:top-4 tw:right-4 tw:grid tw:size-10 tw:place-items-center tw:rounded-full tw:bg-white/15 tw:text-white"
          >
            <X size={20} />
          </button>
          <img
            src={previewUrl}
            alt="申報圖片預覽"
            className="tw:max-h-[85vh] tw:max-w-[92vw] tw:rounded-lg tw:object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
