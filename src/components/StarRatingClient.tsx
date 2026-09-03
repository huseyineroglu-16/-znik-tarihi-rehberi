'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { LanguageCode } from '@/lib/providers/types';
import { StarRating } from './StarRating';

export interface StarRatingClientProps {
  citySlug: string;
  siteSlug: string;
  initialAverage: number | null;
  initialCount: number;
  lang: LanguageCode;
}

interface RatingResponse {
  average: number | null;
  count: number;
  userScore: number | null;
}

/**
 * Client wrapper for StarRating that fetches the user's own rating and
 * handles rating submission for the site detail page.
 *
 * Privacy: anonymousId is generated once per mount via crypto.randomUUID()
 * and held only in React state — never persisted to localStorage (spec §16.2).
 */
export function StarRatingClient({
  citySlug,
  siteSlug,
  initialAverage,
  initialCount,
  lang,
}: StarRatingClientProps): ReactNode {
  const [anonymousId] = useState(() => crypto.randomUUID());
  const [userScore, setUserScore] = useState<number | null>(null);
  const [average, setAverage] = useState<number | null>(initialAverage);
  const [count, setCount] = useState(initialCount);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchUserScore(): Promise<void> {
      try {
        const response = await fetch(
          `/api/cities/${encodeURIComponent(citySlug)}/sites/${encodeURIComponent(siteSlug)}/ratings?anonymousId=${encodeURIComponent(anonymousId)}`,
        );
        if (!response.ok) {
          // Server error — just show initial data, no user score
          return;
        }
        const data: RatingResponse = await response.json();
        if (!cancelled) {
          setUserScore(data.userScore);
          // Update average/count in case they changed since SSR
          setAverage(data.average);
          setCount(data.count);
        }
      } catch {
        // Network error — show initial server data
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchUserScore();
    return () => { cancelled = true; };
  }, [citySlug, siteSlug, anonymousId]);

  const handleRate = useCallback(
    async (score: number): Promise<void> => {
      setSubmitting(true);
      setError(null);
      try {
        const response = await fetch(
          `/api/cities/${encodeURIComponent(citySlug)}/sites/${encodeURIComponent(siteSlug)}/ratings`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ anonymousId, score }),
          },
        );
        if (!response.ok) {
          const text = await response.text().catch(() => 'Unknown error');
          setError(text);
          return;
        }
        const data: RatingResponse = await response.json();
        setUserScore(data.userScore);
        setAverage(data.average);
        setCount(data.count);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Rating submission failed');
      } finally {
        setSubmitting(false);
      }
    },
    [citySlug, siteSlug, anonymousId],
  );

  const loadingLabel = lang === 'en' ? 'Loading...' : 'Yükleniyor...';

  if (loading) {
    return <p className="star-rating__loading">{loadingLabel}</p>;
  }

  return (
    <div className="star-rating-wrapper">
      <StarRating
        average={average}
        count={count}
        userScore={userScore}
        readonly={submitting}
        onRate={handleRate}
        size="md"
        showCount
        lang={lang}
      />
      {submitting ? (
        <p className="star-rating__submitting">
          {lang === 'en' ? 'Submitting...' : 'Gönderiliyor...'}
        </p>
      ) : null}
      {error ? (
        <p className="star-rating__error" role="alert">
          {lang === 'en' ? 'Rating failed. Try again.' : 'Puanlama başarısız. Tekrar deneyin.'}
        </p>
      ) : null}
    </div>
  );
}