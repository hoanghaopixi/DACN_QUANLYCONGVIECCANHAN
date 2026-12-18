import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { Calendar } from 'lucide-react';
import { formatDateDDMMYYYY, parseDateDDMMYYYY } from '../utils/dateTimeFormat';
import './DateInput.css';

interface DateInputProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  maxDate?: string;
  ariaLabel?: string;
}

export default function DateInput({
  value,
  onChange,
  id,
  className = '',
  required = false,
  disabled = false,
  maxDate,
  ariaLabel,
}: DateInputProps) {
  const { isEnglish } = useLanguage();
  const tr = (vi: string, en: string) => isEnglish ? en : vi;
  const pickerRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => formatDateDDMMYYYY(value));

  useEffect(() => {
    setText(formatDateDDMMYYYY(value));
  }, [value]);

  const handleTextChange = (nextText: string) => {
    const isoDate = parseDateDDMMYYYY(nextText);
    if (isoDate && maxDate && isoDate > maxDate) {
      setText(formatDateDDMMYYYY(maxDate));
      onChange(maxDate);
      return;
    }
    setText(nextText);
    if (isoDate) onChange(isoDate);
  };

  const handleBlur = () => {
    const isoDate = parseDateDDMMYYYY(text);
    if (isoDate) {
      const validDate = maxDate && isoDate > maxDate ? maxDate : isoDate;
      setText(formatDateDDMMYYYY(validDate));
      onChange(validDate);
    } else {
      setText(formatDateDDMMYYYY(value));
    }
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker || disabled) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus();
      picker.click();
    }
  };

  return (
    <div className={`date-input-control ${className}`}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel ?? tr('Ngày (DD/MM/YYYY)', 'Date (DD/MM/YYYY)')}
        aria-describedby={`${id || 'date'}-format-hint`}
        pattern="\d{2}/\d{2}/\d{4}"
        title={tr('Nhập ngày theo định dạng DD/MM/YYYY', 'Enter a date in DD/MM/YYYY format')}
        placeholder="DD/MM/YYYY"
        value={text}
        onChange={(event) => handleTextChange(event.target.value)}
        onBlur={handleBlur}
        required={required}
        disabled={disabled}
        className="date-input-text"
      />
      <button
        type="button"
        className="date-input-calendar-button"
        onClick={openPicker}
        title={tr('Chọn ngày', 'Choose date')}
        aria-label={tr('Mở lịch chọn ngày', 'Open date picker')}
        disabled={disabled}
      >
        <Calendar size={16} />
      </button>
      <input
        ref={pickerRef}
        type="date"
        value={value}
        max={maxDate}
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
        tabIndex={-1}
        aria-hidden="true"
        className="date-input-native-picker"
      />
      <span id={`${id || 'date'}-format-hint`} className="date-input-sr-only">{tr('Định dạng ngày: ngày/tháng/năm', 'Date format: day/month/year')}</span>
    </div>
  );
}
