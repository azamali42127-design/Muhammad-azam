import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { AvatarState, PersonalityMode, RANI_AVATAR_PATH } from '../types';

interface RaniAvatarProps {
  state: AvatarState;
  personality?: PersonalityMode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showCaption?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<RaniAvatarProps['size']>, string> = {
  sm: 'w-11 h-11',
  md: 'w-20 h-20',
  lg: 'w-32 h-32',
  xl: 'w-44 h-44 sm:w-52 sm:h-52',
};

export function RaniAvatar({
  state,
  personality = 'Warm',
  size = 'lg',
  showCaption = false,
}: RaniAvatarProps) {
  const [imgError, setImgError] = useState(false);

  const stateLabel =
    state === 'listening'
      ? 'Listening...'
      : state === 'speaking'
        ? 'Speaking'
        : state === 'thinking'
          ? 'Thinking...'
          : `${personality} Mode`;

  return (
    <div className="flex flex-col items-center">
      <div className={`relative flex items-center justify-center ${SIZE_CLASSES[size]}`}>
        {state === 'speaking' && (
          <span
            aria-hidden="true"
            className="absolute -inset-2 rounded-full border-2 border-indigo-500/60 dark:border-indigo-400/60 animate-rani-speak"
          />
        )}
        {state === 'listening' && (
          <span
            aria-hidden="true"
            className="absolute -inset-2 rounded-full border-2 border-amber-500/70 dark:border-amber-400/70 animate-rani-speak"
          />
        )}

        <div
          className={`relative w-full h-full rounded-full overflow-hidden border-2 shadow-sm transition-transform duration-200 ${
            state === 'listening'
              ? 'border-amber-500 dark:border-amber-400 scale-[1.03]'
              : state === 'speaking'
                ? 'border-indigo-500 dark:border-indigo-400 scale-[1.02]'
                : 'border-slate-200 dark:border-slate-700 animate-rani-breathe'
          } bg-slate-900`}
        >
          {!imgError ? (
            <img
              src={RANI_AVATAR_PATH}
              alt="RANI AI Assistant Avatar"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover object-top"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-900 via-slate-900 to-slate-950 text-amber-300">
              <Sparkles className="w-1/3 h-1/3" />
            </div>
          )}
        </div>

        {(state === 'listening' || state === 'speaking') && size !== 'sm' && (
          <div
            aria-hidden="true"
            className="absolute -bottom-1.5 flex items-end gap-1 px-2.5 py-1 rounded-full bg-slate-900/90 dark:bg-slate-800/95 border border-slate-700"
          >
            {[0, 1, 2, 3].map((bar) => (
              <span
                key={bar}
                style={{ animationDelay: `${bar * 120}ms` }}
                className={`w-1 h-3 rounded-full origin-bottom animate-rani-wave ${
                  state === 'listening' ? 'bg-amber-400' : 'bg-indigo-400'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {showCaption && (
        <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400 tracking-wide">
          RANI · {stateLabel}
        </p>
      )}
    </div>
  );
}
