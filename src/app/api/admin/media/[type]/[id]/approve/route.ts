import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { handleMediaModeration } from '../moderation';

/**
 * POST /api/admin/media/{type}/{id}/approve (spec §10.4, §5.4).
 *
 * Moderasyon onayı: PENDING → APPROVED. Yayın DEĞİLDİR — publish-gate
 * (APPROVED + malwareScan CLEAN) ayrı kapıdır. Detaylar moderation.ts.
 */
export const POST = withApiHandler<{ type: string; id: string }>(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, params, requestContext }) =>
    handleMediaModeration(request, params, requestContext, 'approve'),
);
