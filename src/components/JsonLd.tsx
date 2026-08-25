import { safeJsonLdScriptContent } from '@/lib/seo/json-ld';

/**
 * JSON-LD script bloğu — spec §13.6.
 *
 * `dangerouslySetInnerHTML` PROJEDE YALNIZCA burada ve yalnızca escape'li
 * JSON-LD için kullanılır: içerik safeJsonLdScriptContent ile serileştirilir
 * (`<`, `>`, `&`, U+2028/2029 escape) → `</script>` dizisi ham halde ASLA
 * geçmez. Ham admin/user HTML'i ASLA birleştirilmez (spec §9.1).
 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLdScriptContent(data) }}
    />
  );
}
