import { MicOff, PhoneCall } from 'lucide-react';
import { Conversation, ReminderItem, ScreenId, UserLocationContext, UserProfile } from '../types';
import { RaniAvatar } from './RaniAvatar';

interface HomeDashboardProps {
  user: UserProfile;
  conversations: Conversation[];
  reminders: ReminderItem[];
  userLocation?: UserLocationContext | null;
  onRefreshLocation?: () => Promise<UserLocationContext | null>;
  onUpdatePrefs?: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
  onStartLiveCall?: () => void;
  onStartNewChat: () => void;
  onQuickSearch: (query: string, forceSearch?: boolean) => void;
  onOpenConversation: (conv: Conversation) => void;
}

export function HomeDashboard({ onNavigate, onStartLiveCall }: HomeDashboardProps) {
  const handlePressCall = () => {
    if (onStartLiveCall) {
      onStartLiveCall();
    } else {
      onNavigate('live_voice');
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex w-full max-w-sm flex-col items-center space-y-8">
        <div className="flex flex-col items-center space-y-4">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-white font-devanagari">
            रानी
          </h1>
          <RaniAvatar state="idle" size="xl" />
        </div>

        <button
          type="button"
          onClick={handlePressCall}
          className="group relative flex h-44 w-44 flex-col items-center justify-center gap-3 rounded-full bg-emerald-600 text-white shadow-2xl shadow-emerald-600/35 transition hover:scale-[1.03] hover:bg-emerald-500 active:scale-[0.98]"
          aria-label="Start Live Call"
        >
          <PhoneCall className="h-12 w-12" />
          <span className="text-lg font-bold tracking-wide">Live Call</span>
        </button>

        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <MicOff className="h-4 w-4 shrink-0" />
          <span>Mic is off until you press Live Call</span>
        </div>

        <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-500">
          RANI AI v2.0.6
        </p>
      </div>
    </div>
  );
}
