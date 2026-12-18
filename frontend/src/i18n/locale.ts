export type AppLang = 'vi' | 'en';

const STORAGE_KEY = 'smarttask_language';

export function languageLabelToCode(label?: string | null): AppLang {
  const normalized = typeof label === 'string' ? label.trim().toLowerCase() : '';
  return normalized === 'english' || /^en(?:$|[-_])/.test(normalized) ? 'en' : 'vi';
}

export function codeToLanguageLabel(lang: AppLang): string {
  return lang === 'en' ? 'English' : 'Tiếng Việt';
}

function readLanguage(): AppLang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return languageLabelToCode(stored);
    const settings = localStorage.getItem('smarttask_settings_full');
    if (settings) return languageLabelToCode(JSON.parse(settings)?.language);
  } catch {
    // Storage may be unavailable or contain invalid JSON.
  }
  return 'vi';
}

let activeLanguage: AppLang | undefined;

export function getActiveLanguage(): AppLang {
  return activeLanguage ?? readLanguage();
}

export function isEnglishActive(): boolean {
  return getActiveLanguage() === 'en';
}

export function persistActiveLanguage(lang: AppLang): void {
  activeLanguage = lang;
  try {
    localStorage.setItem(STORAGE_KEY, codeToLanguageLabel(lang));
  } catch {
    // Keep the in-memory preference for this session.
  }
}

const DEFAULT_CATEGORIES_EN: Record<string, string> = {
  'Học tập': 'Study',
  'Công việc': 'Work',
  'Sức khỏe': 'Health',
  'Giải trí': 'Entertainment',
  'Lịch trình': 'Schedule',
  'Chung': 'General',
  'Khác': 'Other',
};

const DEFAULT_WORKSPACES_EN: Record<string, string> = {
  'Không gian cá nhân': 'Personal Workspace',
  'Cá nhân': 'Personal',
};

const ROLE_LABELS_EN: Record<string, string> = {
  'Quản trị viên': 'Administrator',
  'Người dùng': 'User',
};

export function localizeBuiltInCategory(name: string, isEnglish: boolean): string {
  return isEnglish ? DEFAULT_CATEGORIES_EN[name] ?? name : name;
}

export function localizeBuiltInWorkspace(name: string, isEnglish: boolean): string {
  return isEnglish ? DEFAULT_WORKSPACES_EN[name] ?? name : name;
}

export function localizeRoleLabel(role: string | undefined, isEnglish: boolean, fallbackVi: string, fallbackEn: string): string {
  if (!role) return isEnglish ? fallbackEn : fallbackVi;
  return isEnglish ? ROLE_LABELS_EN[role] ?? role : role;
}

