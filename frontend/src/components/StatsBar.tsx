import { ListChecks, Clock, CalendarClock } from 'lucide-react';
import { UserStats } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface StatsBarProps {
  stats: UserStats;
}

const formatHours = (value: number, isEnglish: boolean) => {
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) return `${rounded}`;
  return isEnglish ? rounded.toFixed(1) : rounded.toFixed(1).replace('.', ',');
};

export default function StatsBar({ stats }: StatsBarProps) {
  const { t, isEnglish } = useLanguage();
  const total = stats.totalTasksThisWeek || 0;
  const completed = stats.completedTasks || 0;
  const remaining = Math.max(total - completed, 0);
  const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const formattedFocusHours = formatHours(stats.focusHours || 0, isEnglish);
  const hasFreeHours = typeof stats.freeHours === 'number' && Number.isFinite(stats.freeHours);
  const formattedFreeHours = hasFreeHours ? formatHours(stats.freeHours!, isEnglish) : null;

  const taskUnit = (count: number) => isEnglish && count === 1 ? 'task' : t('stats.tasksUnit');
  const hourUnit = (hours: string) => isEnglish && hours === '1' ? 'hr' : t('stats.hoursUnit');
  const slotUnit = isEnglish && stats.freeSlots === 1 ? 'slot' : t('stats.slotsUnit');

  return (
    <div className="stats-bar-slim" role="region" aria-label={t('stats.regionLabel')}>
      {/* Thẻ 1: Tiến độ tuần này */}
      <div className="stat-card-slim" title={t('stats.weeklyProgress')}>
        <div className="stat-icon-slim stat-icon-purple">
          <ListChecks size={15} />
        </div>
        <div className="stat-content-slim">
          <span className="stat-label-slim">{t('stats.weeklyProgress')}</span>
          <div className="stat-val-row-slim">
            <span className="stat-value-slim">
              {total > 0 ? `${completed} / ${total} ${taskUnit(total)}` : `0 ${t('stats.tasksUnit')}`}
            </span>
            {total > 0 && (
              <span className="stat-sub-slim">
                {remaining === 0
                  ? t('stats.completedAll')
                  : `${completionPct}% · ${t('stats.remainingPrefix')} ${remaining} ${taskUnit(remaining)}`}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Thẻ 2: Thời lượng đã xếp */}
      <div className="stat-card-slim" title={t('stats.scheduledTime')}>
        <div className="stat-icon-slim stat-icon-blue">
          <Clock size={15} />
        </div>
        <div className="stat-content-slim">
          <span className="stat-label-slim">{t('stats.scheduledTime')}</span>
          <div className="stat-val-row-slim">
            <span className="stat-value-slim">{formattedFocusHours} {hourUnit(formattedFocusHours)}</span>
          </div>
        </div>
      </div>

      {/* Thẻ 3: Thời gian còn trống */}
      <div className="stat-card-slim" title={t('stats.freeTime')}>
        <div className="stat-icon-slim stat-icon-green">
          <CalendarClock size={15} />
        </div>
        <div className="stat-content-slim">
          <span className="stat-label-slim">{t('stats.freeTime')}</span>
          <div className="stat-val-row-slim">
            <span className="stat-value-slim">
              {formattedFreeHours !== null
                ? `${formattedFreeHours} ${hourUnit(formattedFreeHours)}`
                : `${stats.freeSlots} ${slotUnit}`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
