'use client';

import type { ReactNode } from 'react';
import type { LanguageCode, TransportMode } from '@/lib/providers/types';
import type { RouteBuilderSite } from './RouteBuilderClient';

const TRANSPORT_OPTIONS = [
  { value: 'walking', labelTr: 'Yürüyerek', labelEn: 'Walking' },
  { value: 'car', labelTr: 'Araçla', labelEn: 'Car' },
  { value: 'bike', labelTr: 'Bisikletle', labelEn: 'Bike' },
] as const satisfies readonly {
  value: TransportMode;
  labelTr: string;
  labelEn: string;
}[];

interface RouteBuilderSelectionSheetProps {
  readonly lang: LanguageCode;
  readonly sites: readonly RouteBuilderSite[];
  readonly selected: ReadonlySet<string>;
  readonly transport: TransportMode;
  readonly locating: boolean;
  readonly approximate: boolean;
  readonly canNavigate: boolean;
  readonly validStopsCount: number;
  readonly minStops: number;
  readonly maxStops: number;
  readonly onToggle: (slug: string) => void;
  readonly onTransportChange: (mode: TransportMode) => void;
  readonly onNavigate: () => void;
  readonly onClear: () => void;
  readonly onClose: () => void;
  readonly ariaModal?: boolean;
  /**
   * Geçici rota kaydetme paneli (opsiyonel — yalnız host onSaveRoute
   * sağladığında). State host'a aittir; burada yalnız kontrollü UI var.
   */
  readonly savePanel?: RouteBuilderSavePanelProps;
}

export interface RouteBuilderSavePanelProps {
  readonly name: string;
  readonly onNameChange: (value: string) => void;
  readonly maxLength: number;
  readonly canSave: boolean;
  readonly onSave: () => void;
}

export function RouteBuilderSelectionSheet({
  lang,
  sites,
  selected,
  transport,
  locating,
  approximate,
  canNavigate,
  validStopsCount,
  minStops,
  maxStops,
  onToggle,
  onTransportChange,
  onNavigate,
  onClear,
  onClose,
  ariaModal,
  savePanel,
}: RouteBuilderSelectionSheetProps): ReactNode {
  const labels =
    lang === 'en'
      ? {
          title: 'Create your route',
          empty: 'No published sites to select in this city yet.',
          sitesLegend: 'Select stops',
          selected: (n: number) => `${n} stops selected`,
          minSelection: 'Select at least 2 stops to start navigation.',
          transport: 'Transport',
          gpsHint:
            'When you create the route, your location is requested once; if permission is denied, the route starts from the first stop.',
          locating: 'Getting your location\u2026',
          privacyNote:
            'Stop coordinates and \u2014 if you grant permission \u2014 your start location are sent to Mapbox for route calculation; your location is never stored.',
          approximateNote:
            'Route is calculated locally as an approximate (as-the-crow-flies) line; coordinates are not sent to any third party.',
          navigate: 'Create route',
          clear: 'Clear',
          saveName: 'Route name',
          saveRoute: 'Save route',
          saveHint:
            'Saved routes are kept only for this page session in memory and cleared when you refresh the page.',
        }
      : {
          title: 'Kendi rotan\u0131 olu\u015ftur',
          empty: 'Bu \u015fehirde hen\u00fcz se\u00e7ilebilir yay\u0131nlanm\u0131\u015f eser yok.',
          sitesLegend: 'Duraklar\u0131 se\u00e7',
          selected: (n: number) => `${n} durak se\u00e7ildi`,
          minSelection: 'Navigasyonu ba\u015flatmak i\u00e7in en az 2 durak se\u00e7in.',
          transport: 'Ula\u015f\u0131m',
          gpsHint:
            'Rotay\u0131 olu\u015fturdu\u011funuzda konumunuz bir kez istenir; izin vermezseniz rota ilk duraktan ba\u015flar.',
          locating: 'Konum al\u0131n\u0131yor\u2026',
          privacyNote:
            'Rotay\u0131 olu\u015fturdu\u011funuzda durak koordinatlar\u0131 ve izin verirseniz ba\u015flang\u0131\u00e7 konumunuz Mapbox\u2019a iletilir; konumunuz saklanmaz.',
          approximateNote:
            'Rota yerelde yakla\u015f\u0131k (ku\u015f u\u00e7u\u015fu) olarak hesaplan\u0131r; koordinatlar \u00fc\u00e7\u00fcnc\u00fc tarafa iletilmez.',
          navigate: 'Rotay\u0131 Olu\u015ftur',
          clear: 'Temizle',
          saveName: 'Rota adı',
          saveRoute: 'Rotayı Kaydet',
          saveHint:
            'Kaydedilen rotalar yalnız bu sayfa oturumunda bellekte tutulur; sayfayı yenilediğinizde silinir.',
        };

  return (
    <div
      className="route-builder-sheet"
      role={ariaModal ? 'dialog' : undefined}
      aria-modal={ariaModal ? 'true' : undefined}
      aria-label={labels.title}
    >
      <div className="route-builder-sheet__header">
        <h2 className="route-builder-sheet__title">{labels.title}</h2>
        <button
          type="button"
          className="route-builder-sheet__close"
          aria-label={lang === 'en' ? 'Close route builder' : 'Rota olu\u015fturucuyu kapat'}
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="route-builder-sheet__body">
        <div className="route-builder route-builder--sheet">
          {sites.length === 0 ? (
            <p>{labels.empty}</p>
          ) : (
            <>
              <fieldset>
                <legend>{labels.transport}</legend>
                {TRANSPORT_OPTIONS.map((option) => (
                  <label key={option.value}>
                    <input
                      type="radio"
                      name="transport"
                      value={option.value}
                      checked={transport === option.value}
                      onChange={() => onTransportChange(option.value)}
                    />
                    {lang === 'en' ? option.labelEn : option.labelTr}
                  </label>
                ))}
              </fieldset>

              <p className="route-builder__privacy">
                {approximate ? labels.approximateNote : labels.privacyNote}
              </p>
              <p className="route-builder__start">{labels.gpsHint}</p>

              <fieldset>
                <legend>{labels.sitesLegend}</legend>
                <ul>
                  {sites.map((site) => (
                    <li key={site.slug}>
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.has(site.slug)}
                          disabled={!selected.has(site.slug) && selected.size >= maxStops}
                          onChange={() => onToggle(site.slug)}
                        />
                        <span className="route-builder__site-label">
                          <span className="route-builder__site-name">{site.name}</span>
                          {site.ratingAverage != null ? (
                            <span className="rating-badge">
                              <span className="rating-badge__stars">
                                {'★'.repeat(Math.round(site.ratingAverage))}
                                {'☆'.repeat(5 - Math.round(site.ratingAverage))}
                              </span>
                              <span className="rating-badge__count">({site.ratingCount ?? 0})</span>
                            </span>
                          ) : (
                            <span className="rating-badge">
                              <span className="rating-badge__stars">☆☆☆☆☆</span>
                              <span className="rating-badge__count">(0)</span>
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>

              <p aria-live="polite">
                {locating ? labels.locating : labels.selected(selected.size)}
              </p>
              {validStopsCount < minStops ? (
                <p className="route-builder__hint">{labels.minSelection}</p>
              ) : null}

              <div className="route-builder__actions">
                <button type="button" disabled={!canNavigate} onClick={onNavigate}>
                  {labels.navigate}
                </button>
                <button type="button" onClick={onClear}>
                  {labels.clear}
                </button>
              </div>

              {savePanel ? (
                <div className="route-builder__save">
                  <label>
                    <span>{labels.saveName}</span>
                    {/* maxLength yalnız UX sınırı; doğrulama otoritesi
                        normalizeUserRouteName (handler'da, fail-closed). */}
                    <input
                      type="text"
                      value={savePanel.name}
                      maxLength={savePanel.maxLength}
                      onChange={(event) =>
                        savePanel.onNameChange(event.target.value)
                      }
                      aria-label={labels.saveName}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!savePanel.canSave}
                    onClick={savePanel.onSave}
                  >
                    {labels.saveRoute}
                  </button>
                  <p className="route-builder__hint">{labels.saveHint}</p>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}