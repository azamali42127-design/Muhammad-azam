import { useState } from 'react';
import { Crown, Sparkles } from 'lucide-react';
import { AvatarState, PersonalityMode, RANI_AVATAR_PATH } from '../types';

interface RaniAvatarProps {
  state: AvatarState;
  personality?: PersonalityMode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  showCaption?: boolean;
  showRoyalTitle?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<RaniAvatarProps['size']>, string> = {
  sm: 'w-11 h-11',
  md: 'w-20 h-20',
  lg: 'w-32 h-32',
  xl: 'w-44 h-44 sm:w-52 sm:h-52',
  '2xl': 'w-52 h-52 sm:w-64 sm:h-64',
};

export function RaniAvatar({
  state,
  personality = 'Warm',
  size = 'lg',
  showCaption = false,
  showRoyalTitle = false,
}: RaniAvatarProps) {
  const [imgError, setImgError] = useState(false);

  const isActiveVoice = state === 'speaking' || state === 'listening';

  const stateLabel =
    state === 'listening'
      ? 'सुन रही हूँ · Listening'
      : state === 'speaking'
        ? 'बोल रही हूँ · Speaking'
        : state === 'thinking'
          ? 'सोच रही हूँ · Thinking'
          : `${personality} Mode`;

  return (
    <div className="flex flex-col items-center">
      {showRoyalTitle && (
        <div className="mb-3 flex flex-col items-center">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="font-devanagari text-4xl sm:text-5xl font-extrabold tracking-tight bg-gradient-to-r from-amber-200 via-yellow-300 to-cyan-200 bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(251,191,36,0.35)]">
              रानी
            </h2>
          </div>
        </div>
      )}

      <div className={`relative flex items-center justify-center ${SIZE_CLASSES[size]}`}>
        {size !== 'sm' && (
          <div
            aria-hidden="true"
            className={`absolute -inset-6 rounded-full blur-2xl transition-opacity duration-500 pointer-events-none ${
              state === 'speaking'
                ? 'bg-gradient-to-tr from-indigo-500/45 via-fuchsia-500/35 to-amber-400/45 opacity-100'
                : state === 'listening'
                  ? 'bg-gradient-to-tr from-emerald-500/40 via-cyan-400/35 to-amber-300/35 opacity-95'
                  : 'bg-gradient-to-tr from-indigo-500/25 via-violet-500/20 to-amber-400/20 opacity-75'
            }`}
          />
        )}

        {isActiveVoice && (
          <>
            <span
              aria-hidden="true"
              className={`absolute -inset-2.5 rounded-full border-2 animate-rani-speak pointer-events-none ${
                state === 'listening'
                  ? 'border-cyan-400/75'
                  : 'border-amber-400/80'
              }`}
            />
            {size !== 'sm' && (
              <span
                aria-hidden="true"
                className={`absolute -inset-5 rounded-full border animate-rani-aura-outer pointer-events-none ${
                  state === 'listening'
                    ? 'border-emerald-400/45'
                    : 'border-violet-400/45'
                }`}
              />
            )}
          </>
        )}

        <div
          className={`relative w-full h-full rounded-full overflow-hidden border-2 transition-all duration-300 ${
            state === 'listening'
              ? 'border-cyan-400 shadow-[0_0_38px_-6px_rgba(34,211,238,0.65)] scale-[1.03]'
              : state === 'speaking'
                ? 'border-amber-400 shadow-[0_0_44px_-6px_rgba(251,191,36,0.7)] scale-[1.04]'
                : state === 'thinking'
                  ? 'border-violet-400 shadow-[0_0_30px_-6px_rgba(167,139,250,0.55)]'
                  : 'border-amber-300/45 dark:border-amber-300/45 shadow-[0_0_30px_-8px_rgba(99,102,241,0.45)] animate-rani-breathe'
          } bg-[#08122b]`}
        >
          {!imgError ? (
            <img
              src={RANI_AVATAR_PATH}
              alt="रानी — RANI AI Robot Queen"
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
            className="absolute -bottom-2 flex items-end gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/95 border border-amber-400/50 shadow-lg"
          >
            {[0, 1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                style={{ animationDelay: `${bar * 100}ms` }}
                className={`w-1 h-3.5 rounded-full origin-bottom animate-rani-wave ${
                  state === 'listening' ? 'bg-cyan-400' : 'bg-amber-400'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {showCaption && (
        <p className="mt-3.5 text-xs font-medium text-amber-100/80 dark:text-slate-300 tracking-wide">
          {stateLabel}
        </p>
      )}
    </div>
  );
}
