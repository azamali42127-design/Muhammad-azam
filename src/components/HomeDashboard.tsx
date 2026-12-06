import {
  Bell,
  Bot,
  Camera,
  CloudSun,
  Cpu,
  FileText,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  Mail,
  MapPin,
  MessageSquare,
  Mic,
  Phone,
  Settings,
  Smartphone,
  Sparkles,
  User,
} from 'lucide-react';
import { Conversation, ReminderItem, ScreenId, UserProfile } from '../types';
import { RaniAvatar } from './RaniAvatar';

interface HomeDashboardProps {
  user: UserProfile;
  conversations: Conversation[];
  reminders: ReminderItem[];
  onNavigate: (screen: ScreenId) => void;
  onStartNewChat: () => void;
  onOpenConversation: (conv: Conversation) => void;
}

export function HomeDashboard({
  user,
  conversations,
  reminders,
  onNavigate,
  onStartNewChat,
  onOpenConversation,
}: HomeDashboardProps) {
  const isReturning = user.loginCount > 1;
  const upcomingReminders = reminders.filter((r) => !r.completed).slice(0, 3);

  const primaryActions: Array<{
    label: string;
    sub: string;
    icon: typeof MessageSquare;
    screen: ScreenId;
    accent?: boolean;
  }> = [
    { label: 'Main Chat', sub: 'Text & multilingual AI', icon: MessageSquare, screen: 'chat', accent: true },
    { label: 'Microphone', sub: 'Speak Urdu, Hindi, EN', icon: Mic, screen: 'chat' },
    { label: 'Live Voice', sub: 'Full-screen voice call', icon: Phone, screen: 'live_voice' },
    { label: 'Image Upload', sub: 'Gallery & OCR analysis', icon: ImageIcon, screen: 'gallery' },
    { label: 'Camera', sub: 'Capture & ask RANI', icon: Camera, screen: 'camera' },
    { label: 'PDF Assistant', sub: 'Read & summarize docs', icon: FileText, screen: 'pdf_assistant' },
    { label: 'Master Mind', sub: '14-module central brain', icon: Cpu, screen: 'master_mind' },
    { label: 'Mobile Connect', sub: 'Permissions & Android ZIP', icon: Smartphone, screen: 'mobile_connection' },
    { label: 'Gmail Connect', sub: 'OAuth & email drafts', icon: Mail, screen: 'gmail_connection' },
    { label: 'Integrations', sub: 'Calendar, Maps, WhatsApp', icon: Layers, screen: 'integrations' },
    { label: 'Reminders', sub: 'Schedules & alerts', icon: Bell, screen: 'reminders' },
    { label: 'Settings', sub: 'Language, voice & theme', icon: Settings, screen: 'settings' },
  ];

  const secondaryTools: Array<{ label: string; icon: typeof Bot; screen: ScreenId }> = [
    { label: 'RANI Avatar Studio', icon: User, screen: 'avatar' },
    { label: 'Image Understanding', icon: Sparkles, screen: 'image_understanding' },
    { label: 'Image Generation', icon: ImageIcon, screen: 'image_generation' },
    { label: 'Document Manager', icon: FolderOpen, screen: 'document_manager' },
    { label: 'Personal Memory', icon: Cpu, screen: 'memory' },
    { label: 'Chat History', icon: History, screen: 'chat_history' },
    { label: 'Agent Manager', icon: Bot, screen: 'agent_manager' },
    { label: 'Location Assistant', icon: MapPin, screen: 'location' },
    { label: 'Live Weather', icon: CloudSun, screen: 'weather' },
    { label: 'Task Manager', icon: Bell, screen: 'task_manager' },
    { label: 'Notifications', icon: Bell, screen: 'notifications' },
    { label: 'App Updates & APK', icon: Smartphone, screen: 'app_updates' },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Identity & Avatar Anchor */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 grid lg:grid-cols-[auto_1fr] gap-6 items-center">
        <div className="flex justify-center">
          <button
            onClick={() => onNavigate('avatar')}
            title="Open Avatar Studio"
            className="focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-full"
          >
            <RaniAvatar state="idle" personality={user.preferences.personality} size="lg" showCaption />
          </button>
        </div>

        <div className="space-y-4 text-center lg:text-left">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            RANI AI · MASTER MIND · {user.preferences.personality} Personality
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-balance">
            {isReturning
              ? `Welcome back, ${user.name}. How can I assist you today?`
              : `Hello ${user.name}, I am RANI — your personal AI assistant.`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Speak or write in Urdu, Roman Urdu, Hindi, or English. Every tool below connects directly to MASTER MIND and your real AI backend.
          </p>
          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
            <button
              onClick={onStartNewChat}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-2 transition-colors"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Start Conversation</span>
            </button>
            <button
              onClick={() => onNavigate('live_voice')}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2 transition-colors"
            >
              <Phone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Live Voice Call</span>
            </button>
          </div>
        </div>
      </section>

      {/* Primary Required Actions Grid */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Core Assistant Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {primaryActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                onClick={() => (item.label === 'Main Chat' ? onStartNewChat() : onNavigate(item.screen))}
                className={`min-h-[88px] p-4 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
                  item.accent
                    ? 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-500'
                }`}
              >
                <Icon className={`w-5 h-5 ${item.accent ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'}`} />
                <div className="mt-3">
                  <div className="text-sm font-semibold truncate">{item.label}</div>
                  <div
                    className={`text-xs truncate mt-0.5 ${
                      item.accent ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Conversations & Upcoming Reminders */}
      <section className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Recent Conversations</h2>
            <button
              onClick={() => onNavigate('chat_history')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400"
            >
              View All
            </button>
          </div>
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No conversations yet. Start your first chat with RANI.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {conversations.slice(0, 4).map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => onOpenConversation(conv)}
                  className="w-full py-3 flex items-center justify-between text-left hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <span className="text-sm font-medium truncate pr-3">{conv.title}</span>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {conv.messages.length} msgs
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Upcoming Reminders</h2>
            <button
              onClick={() => onNavigate('reminders')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400"
            >
              Manage
            </button>
          </div>
          {upcomingReminders.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No active reminders scheduled.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {upcomingReminders.map((rem) => (
                <div key={rem.id} className="py-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-medium truncate">{rem.title}</span>
                  <span className="text-xs text-slate-500 tabular-nums shrink-0">
                    {rem.dueDate} · {rem.dueTime}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* All Specialized Modules */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Specialized Tools &amp; Modules</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {secondaryTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.screen}
                onClick={() => onNavigate(tool.screen)}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 flex items-center gap-2.5 text-left text-xs font-medium transition-colors"
              >
                <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="truncate">{tool.label}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
