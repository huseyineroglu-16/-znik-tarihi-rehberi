'use client';

import { useState, type ReactNode } from 'react';
import type { LanguageCode } from '@/lib/providers/types';

export interface StarRatingProps {
  average: number | null;
  count: number;
  userScore: number | null;
  readonly: boolean;
  onRate?: (score: number) => void;
  size?: 'sm' | 'md' | 'lg';
  showCount?: boolean;
  lang: LanguageCode;
}

const SIZE_MAP = { sm: 16, md: 24, lg: 32 } as const;

/** SVG star path: a clean five-pointed star shape. */
function StarSvg({ filled, sizePx }: { filled: boolean; sizePx: number }): ReactNode {
  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

/**
 * Renders 5 interactive SVG stars for site ratings.
 *
 * - `readonly=true`: display-only stars based on `average`.
 * - `readonly=false`: hover preview + click to rate; shows user score if present.
 * - When `average === null && count === 0`: shows "Be the first to rate!" text.
 * - Always shows count in parentheses.
 */
export function StarRating({
  average,
  count,
  userScore,
  readonly,
  onRate,
  size = 'md',
  showCount = true,
  lang,
}: StarRatingProps): ReactNode {
  const [hoverScore, setHoverScore] = useState<number | null>(null);

  const sizePx = SIZE_MAP[size];
  const isFirst = average === null && count === 0;

  // Determine which stars are filled
  // In readonly mode: use average (rounded to nearest 0.5)
  // In interactive mode: use hoverScore if hovering, otherwise userScore if set, otherwise average for display
  const activeScore = readonly ? average ?? 0 : (hoverScore ?? userScore ?? average ?? 0);
  const filledThreshold = readonly
    ? Math.round(activeScore) // round to nearest integer for readonly display
    : hoverScore !== null
      ? hoverScore // during hover, show full stars up to hover position
      : Math.round(activeScore);

  const label =
    lang === 'en'
      ? isFirst
        ? 'Be the first to rate!'
        : `Your vote: ${userScore ?? '-'}`
      : isFirst
        ? 'İlk puan veren ol!'
        : `Oyun: ${userScore ?? '-'}`;

  return (
    <div
      className={`star-rating star-rating--${size}`}
      role={readonly ? 'img' : 'radiogroup'}
      aria-label={
        lang === 'en'
          ? `Rating: ${average ?? 'no rating'} out of 5, ${count} votes`
          : `Puan: ${average ?? 'puan yok'} / 5, ${count} oy`
      }
    >
      <span className="star-rating__stars">
        {[1, 2, 3, 4, 5].map((score) => {
          const filled = score <= filledThreshold;
          return (
            <span
              key={score}
              className={`star-rating__star${!readonly ? ' star-rating__star--interactive' : ''}${filled ? ' star-rating__star--filled' : ''}`}
              role={readonly ? undefined : 'radio'}
              aria-checked={readonly ? undefined : score === (hoverScore ?? userScore)}
              aria-label={readonly ? undefined : `${score} star${score > 1 ? 's' : ''}`}
              tabIndex={readonly ? undefined : 0}
              onMouseEnter={readonly ? undefined : () => setHoverScore(score)}
              onMouseLeave={readonly ? undefined : () => setHoverScore(null)}
              onClick={readonly ? undefined : () => onRate?.(score)}
              onKeyDown={
                readonly
                  ? undefined
                  : (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRate?.(score);
                      }
                    }
              }
            >
              <StarSvg filled={filled} sizePx={sizePx} />
            </span>
          );
        })}
      </span>

      {showCount ? (
        <span className="star-rating__count">({count})</span>
      ) : null}

      {!readonly && !isFirst && userScore != null ? (
        <span className="star-rating__label">{label}</span>
      ) : null}

      {isFirst ? (
        <span className="star-rating__first">{label}</span>
      ) : null}
    </div>
  );
}