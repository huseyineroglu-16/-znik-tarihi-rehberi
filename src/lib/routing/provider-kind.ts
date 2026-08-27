/**
 * Config-driven rota sağlayıcı seçimi — TEK kanonik kaynak (AGENTS.md §4).
 *
 * Sahip: backend-api (/api/routes/optimize) sağlayıcıyı seçerken ve
 * public-web (/{city}/rota/olustur sayfa kabuğu) RouteNavigator'ın
 * `approximate` prop'unu türetirken BU yardımcıyı kullanır; paralel
 * kopya YASAKTIR.
 *
 * Yalnızca açık `local` yerel (yaklaşık, düz çizgi) sağlayıcıdır;
 * diğer/boş değerler belgelenmiş varsayılan `mapbox-directions` olur
 * (ADR-0010). Server-side env okur — client bundle'a girmemelidir
 * (ROUTING_PROVIDER secret değildir fakat yalnız server bileşenlerinde
 * kullanılır).
 */

export type RoutingProviderKind = 'mapbox-directions' | 'local';

export function resolveRoutingProviderKind(): RoutingProviderKind {
  const raw = process.env.ROUTING_PROVIDER?.trim().toLowerCase();
  // Yalnızca açık `local` yerel sağlayıcıdır; diğer/boş değerler
  // default `mapbox-directions` olur (belgelenmiş varsayılan).
  return raw === 'local' ? 'local' : 'mapbox-directions';
}
