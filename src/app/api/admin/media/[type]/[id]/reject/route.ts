import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { handleMediaModeration } from '../moderation';

/**
 * POST /api/admin/media/{type}/{id}/reject (spec §10.4, §5.4).
 *
 * Moderasyon reddi: PENDING → REJECTED. Ret edilen kayıt publish-gate'e
 * ASLA ulaşamaz. Detaylar moderation.ts.
 */
export const POST = withApiHandler<{ type: string; id: string }>(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, params, requestContext }) =>
    handleMediaModeration(request, params, requestContext, 'reject'),
);
