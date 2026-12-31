import { Badge } from '@/components/ui/badge';

type CalendarProps = {
  today: string;
  selectedDate: string;
  minDate?: string;
  selectDate: (date: string) => void;
  displayMonth?: string;
  getDay: (date: string) => { description: string; disabled?: boolean } & ({ count: number } | { dots: { id: string; color: string }[] });
  dotsClassName?: string;
  weekStartsOnMonday?: boolean;
  hideMonthLabel?: boolean;
};

export function DispatchCalendar({ today, selectedDate, minDate, selectDate, getDay, dotsClassName, displayMonth = selectedDate, weekStartsOnMonday = false, hideMonthLabel = false }: CalendarProps) {
  const [year, monthNumber] = displayMonth.split('-').map(Number);
  const month = new Date(year, monthNumber - 1, 1);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat('zh-HK', { year: 'numeric', month: 'long' }).format(month);
  const weekdays = weekStartsOnMonday ? ['一','二','三','四','五','六','日'] : ['日','一','二','三','四','五','六'];
  const leadingBlanks = weekStartsOnMonday ? (month.getDay() + 6) % 7 : month.getDay();
  return <div>
    {!hideMonthLabel && <div className="calendar-month-label">{monthLabel}</div>}
    <div className="calendar-grid" role="group" aria-label={monthLabel}>
      <div className="calendar-weekdays">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
      <div className="calendar-days">
        {Array.from({ length: leadingBlanks }, (_, index) => <span className="calendar-blank" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const date = `${displayMonth.slice(0, 7)}-${String(day).padStart(2, '0')}`;
          const past = !!minDate && date < minDate;
          const info = getDay(date);
          const disabled = past || !!info.disabled;
          const description = past ? '已過去' : info.description;
          const dots = !disabled && 'dots' in info ? info.dots : [];
          // Scale dense strips to fit the day cell.
          const dotWidth = Math.max(26, dots.length * 9 - 3);
          const stripWidth = Math.min(44, dots.length > 3 ? dotWidth * 5 / 6 : 26);
          return <button type="button" key={date} disabled={disabled}
            className={`calendar-day ${selectedDate === date ? 'day-selected' : ''} ${date === today ? 'day-today' : ''} tw:disabled:opacity-40 tw:disabled:cursor-not-allowed`}
            onClick={() => selectDate(date)} aria-label={`${date}，${description}`} title={description} aria-pressed={selectedDate === date}
            style={'count' in info ? { height: '3.5rem' } : undefined}>
            <span>{day}</span>
            {'count' in info ? <small aria-hidden="true" className="tw:mt-0.5 tw:flex tw:h-4 tw:shrink-0 tw:justify-center">
              {!disabled && info.count > 0 && <Badge tone="info" className="tw:px-1.5 tw:py-0 tw:text-stage tw:leading-4">{info.count} 單</Badge>}
            </small> : <svg className={dotsClassName} aria-hidden="true" width={stripWidth} height="6"
              viewBox={`${-dotWidth / 2} -3 ${dotWidth} 6`} preserveAspectRatio="xMidYMid meet">
              {dots.map(({ id, color }, i) => <circle key={id} cx={(i - (dots.length - 1) / 2) * 9} cy="0" r="3" fill={color} />)}
            </svg>}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
