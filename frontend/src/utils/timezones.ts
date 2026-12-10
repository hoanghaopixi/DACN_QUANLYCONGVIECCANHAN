export interface TimezoneOption {
  iana: string;
  offset: string;
  labelVi: string;
  labelEn: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  { iana: 'Pacific/Midway', offset: 'GMT-11:00', labelVi: '(GMT-11:00) Midway, Samoa', labelEn: '(GMT-11:00) Midway, Samoa' },
  { iana: 'Pacific/Honolulu', offset: 'GMT-10:00', labelVi: '(GMT-10:00) Hawaii (Honolulu)', labelEn: '(GMT-10:00) Hawaii (Honolulu)' },
  { iana: 'America/Anchorage', offset: 'GMT-09:00', labelVi: '(GMT-09:00) Alaska (Anchorage)', labelEn: '(GMT-09:00) Alaska (Anchorage)' },
  { iana: 'America/Los_Angeles', offset: 'GMT-08:00', labelVi: '(GMT-08:00) Thái Bình Dương · Los Angeles', labelEn: '(GMT-08:00) Pacific Time · Los Angeles' },
  { iana: 'America/Denver', offset: 'GMT-07:00', labelVi: '(GMT-07:00) Miền Núi · Denver', labelEn: '(GMT-07:00) Mountain Time · Denver' },
  { iana: 'America/Chicago', offset: 'GMT-06:00', labelVi: '(GMT-06:00) Miền Trung · Chicago, Mexico City', labelEn: '(GMT-06:00) Central Time · Chicago, Mexico City' },
  { iana: 'America/New_York', offset: 'GMT-05:00', labelVi: '(GMT-05:00) Miền Đông · New York, Toronto', labelEn: '(GMT-05:00) Eastern Time · New York, Toronto' },
  { iana: 'America/Halifax', offset: 'GMT-04:00', labelVi: '(GMT-04:00) Đại Tây Dương · Halifax, Santiago', labelEn: '(GMT-04:00) Atlantic Time · Halifax, Santiago' },
  { iana: 'America/Sao_Paulo', offset: 'GMT-03:00', labelVi: '(GMT-03:00) São Paulo, Buenos Aires', labelEn: '(GMT-03:00) São Paulo, Buenos Aires' },
  { iana: 'Atlantic/South_Georgia', offset: 'GMT-02:00', labelVi: '(GMT-02:00) Nam Georgia', labelEn: '(GMT-02:00) South Georgia' },
  { iana: 'Atlantic/Azores', offset: 'GMT-01:00', labelVi: '(GMT-01:00) Azores, Cape Verde', labelEn: '(GMT-01:00) Azores, Cape Verde' },
  { iana: 'UTC', offset: 'GMT+00:00', labelVi: '(GMT+00:00) UTC · Giờ phối hợp quốc tế', labelEn: '(GMT+00:00) UTC · Coordinated Universal Time' },
  { iana: 'Europe/London', offset: 'GMT+00:00', labelVi: '(GMT+00:00) London, Dublin, Lisbon', labelEn: '(GMT+00:00) London, Dublin, Lisbon' },
  { iana: 'Europe/Paris', offset: 'GMT+01:00', labelVi: '(GMT+01:00) Paris, Berlin, Madrid, Rome', labelEn: '(GMT+01:00) Paris, Berlin, Madrid, Rome' },
  { iana: 'Europe/Athens', offset: 'GMT+02:00', labelVi: '(GMT+02:00) Athens, Helsinki, Cairo', labelEn: '(GMT+02:00) Athens, Helsinki, Cairo' },
  { iana: 'Europe/Moscow', offset: 'GMT+03:00', labelVi: '(GMT+03:00) Moscow, Istanbul, Riyadh', labelEn: '(GMT+03:00) Moscow, Istanbul, Riyadh' },
  { iana: 'Asia/Dubai', offset: 'GMT+04:00', labelVi: '(GMT+04:00) Dubai, Abu Dhabi, Baku', labelEn: '(GMT+04:00) Dubai, Abu Dhabi, Baku' },
  { iana: 'Asia/Karachi', offset: 'GMT+05:00', labelVi: '(GMT+05:00) Karachi, Tashkent', labelEn: '(GMT+05:00) Karachi, Tashkent' },
  { iana: 'Asia/Kolkata', offset: 'GMT+05:30', labelVi: '(GMT+05:30) Mumbai, New Delhi, Kolkata', labelEn: '(GMT+05:30) Mumbai, New Delhi, Kolkata' },
  { iana: 'Asia/Kathmandu', offset: 'GMT+05:45', labelVi: '(GMT+05:45) Kathmandu', labelEn: '(GMT+05:45) Kathmandu' },
  { iana: 'Asia/Dhaka', offset: 'GMT+06:00', labelVi: '(GMT+06:00) Dhaka, Almaty', labelEn: '(GMT+06:00) Dhaka, Almaty' },
  { iana: 'Asia/Yangon', offset: 'GMT+06:30', labelVi: '(GMT+06:30) Yangon (Rangoon)', labelEn: '(GMT+06:30) Yangon (Rangoon)' },
  { iana: 'Asia/Ho_Chi_Minh', offset: 'GMT+07:00', labelVi: '(GMT+07:00) Hồ Chí Minh, Hà Nội (Việt Nam)', labelEn: '(GMT+07:00) Ho Chi Minh City, Hanoi (Vietnam)' },
  { iana: 'Asia/Bangkok', offset: 'GMT+07:00', labelVi: '(GMT+07:00) Bangkok, Phnom Penh', labelEn: '(GMT+07:00) Bangkok, Phnom Penh' },
  { iana: 'Asia/Jakarta', offset: 'GMT+07:00', labelVi: '(GMT+07:00) Jakarta (Tây Indonesia)', labelEn: '(GMT+07:00) Jakarta (Western Indonesia)' },
  { iana: 'Asia/Singapore', offset: 'GMT+08:00', labelVi: '(GMT+08:00) Singapore, Kuala Lumpur', labelEn: '(GMT+08:00) Singapore, Kuala Lumpur' },
  { iana: 'Asia/Shanghai', offset: 'GMT+08:00', labelVi: '(GMT+08:00) Bắc Kinh, Thượng Hải, Hồng Kông', labelEn: '(GMT+08:00) Beijing, Shanghai, Hong Kong' },
  { iana: 'Asia/Taipei', offset: 'GMT+08:00', labelVi: '(GMT+08:00) Đài Bắc, Manila, Perth', labelEn: '(GMT+08:00) Taipei, Manila, Perth' },
  { iana: 'Asia/Tokyo', offset: 'GMT+09:00', labelVi: '(GMT+09:00) Tokyo, Osaka (Nhật Bản)', labelEn: '(GMT+09:00) Tokyo, Osaka (Japan)' },
  { iana: 'Asia/Seoul', offset: 'GMT+09:00', labelVi: '(GMT+09:00) Seoul (Hàn Quốc)', labelEn: '(GMT+09:00) Seoul (South Korea)' },
  { iana: 'Australia/Adelaide', offset: 'GMT+09:30', labelVi: '(GMT+09:30) Adelaide, Darwin', labelEn: '(GMT+09:30) Adelaide, Darwin' },
  { iana: 'Australia/Sydney', offset: 'GMT+10:00', labelVi: '(GMT+10:00) Sydney, Melbourne, Brisbane', labelEn: '(GMT+10:00) Sydney, Melbourne, Brisbane' },
  { iana: 'Pacific/Noumea', offset: 'GMT+11:00', labelVi: '(GMT+11:00) Noumea, Quần đảo Solomon', labelEn: '(GMT+11:00) Noumea, Solomon Islands' },
  { iana: 'Pacific/Auckland', offset: 'GMT+12:00', labelVi: '(GMT+12:00) Auckland, Wellington, Fiji', labelEn: '(GMT+12:00) Auckland, Wellington, Fiji' },
  { iana: 'Pacific/Tongatapu', offset: 'GMT+13:00', labelVi: '(GMT+13:00) Nukuʻalofa (Tonga)', labelEn: '(GMT+13:00) Nukuʻalofa (Tonga)' },
  { iana: 'Pacific/Kiritimati', offset: 'GMT+14:00', labelVi: '(GMT+14:00) Kiritimati (Line Islands)', labelEn: '(GMT+14:00) Kiritimati (Line Islands)' },
];

const TIMEZONE_STORAGE_KEY = 'smarttask_timezone';

export function normalizeTimezoneIana(value?: string | null): string {
  if (!value) return 'Asia/Ho_Chi_Minh';
  const trimmed = value.trim();
  const exact = TIMEZONE_OPTIONS.find(
    (opt) => opt.iana === trimmed || opt.labelVi === trimmed || opt.labelEn === trimmed
  );
  if (exact) return exact.iana;
  // Legacy partial matches
  const lower = trimmed.toLowerCase();
  if (lower.includes('hồ chí minh') || lower.includes('ho chi minh')) return 'Asia/Ho_Chi_Minh';
  if (lower.includes('bangkok')) return 'Asia/Bangkok';
  if (lower.includes('singapore')) return 'Asia/Singapore';
  if (lower.includes('tokyo')) return 'Asia/Tokyo';
  if (lower.includes('seoul')) return 'Asia/Seoul';
  if (lower.includes('london')) return 'Europe/London';
  if (lower.includes('paris')) return 'Europe/Paris';
  if (lower.includes('new york')) return 'America/New_York';
  if (lower.includes('los angeles')) return 'America/Los_Angeles';
  if (lower.includes('sydney')) return 'Australia/Sydney';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return trimmed;
  } catch {
    return 'Asia/Ho_Chi_Minh';
  }
}

export function getTimezoneOption(iana?: string | null): TimezoneOption {
  const norm = normalizeTimezoneIana(iana);
  return (
    TIMEZONE_OPTIONS.find((opt) => opt.iana === norm) ||
    TIMEZONE_OPTIONS.find((opt) => opt.iana === 'Asia/Ho_Chi_Minh')!
  );
}

export function getStoredTimezone(): string {
  try {
    return normalizeTimezoneIana(localStorage.getItem(TIMEZONE_STORAGE_KEY));
  } catch {
    return 'Asia/Ho_Chi_Minh';
  }
}

export function setStoredTimezone(iana: string): void {
  const norm = normalizeTimezoneIana(iana);
  try {
    localStorage.setItem(TIMEZONE_STORAGE_KEY, norm);
    window.dispatchEvent(new CustomEvent('smarttask:timezone-changed', { detail: norm }));
  } catch {
    // ignore
  }
}
