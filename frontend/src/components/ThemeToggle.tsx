import { Sun, Moon } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface ThemeToggleProps {
  theme: 'light' | 'dark';
  onToggle: () => void;
}

export default function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const isDark = theme === 'dark';

  const { isEnglish } = useLanguage();
  const label = isDark
    ? (isEnglish ? 'Switch to light theme' : 'Chuyển sang Giao diện Sáng')
    : (isEnglish ? 'Switch to dark theme' : 'Chuyển sang Giao diện Tối');
  return (
    <button
      onClick={onToggle}
      className={`theme-toggle-btn ${isDark ? 'dark' : 'light'}`}
      title={label}
      aria-label={label}
    >
      <div className="toggle-track">
        <div className="track-icon track-sun">
          <Sun size={11} strokeWidth={2.5} />
        </div>
        <div className="track-icon track-moon">
          <Moon size={11} strokeWidth={2.5} />
        </div>
        <div className="toggle-thumb">
          {isDark ? (
            <Moon size={10} strokeWidth={2.5} className="thumb-icon" />
          ) : (
            <Sun size={10} strokeWidth={2.5} className="thumb-icon" />
          )}
        </div>
      </div>
    </button>
  );
}
