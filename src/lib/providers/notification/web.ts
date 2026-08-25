import type {
  LocalNotificationRequest,
  NotificationPermissionState,
  NotificationProvider,
} from '@/lib/providers/types';

/**
 * Web NotificationProvider adapter'ı (spec §15.2, §15.4; §2.2).
 *
 * Sahiplik: map-3d-pwa. `Notification` API'si YALNIZCA bu dosyada.
 *
 * Kurallar:
 *  - v1'de PUSH YASAK (spec §2.2) — yalnızca YEREL bildirim; push aboneliği
 *    kodu/izni YOKTUR.
 *  - İzin just-in-time istenir (§15.4); reddedilirse güvenli no-op.
 *  - Bildirim gövdesi bizim içeriğimizden gelir; URL/aksiyon taşımaz.
 */

export function createWebNotificationProvider(): NotificationProvider {
  const notificationApi = (): typeof Notification | null =>
    typeof window !== 'undefined' && 'Notification' in window
      ? window.Notification
      : null;

  return {
    isSupported(): boolean {
      return notificationApi() !== null;
    },

    async getPermissionState(): Promise<NotificationPermissionState> {
      const api = notificationApi();
      if (!api) return 'denied'; // desteklenmiyor → güvenli fallback
      switch (api.permission) {
        case 'granted':
          return 'granted';
        case 'denied':
          return 'denied';
        default:
          return 'undetermined';
      }
    },

    async requestPermission(): Promise<NotificationPermissionState> {
      const api = notificationApi();
      if (!api) return 'denied';
      try {
        const result = await api.requestPermission();
        return result === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    },

    async showLocal(request: LocalNotificationRequest): Promise<void> {
      const api = notificationApi();
      if (!api || api.permission !== 'granted') return;
      try {
        new api(request.title, {
          body: request.body,
          tag: request.tag,
          // icon/silent vb. alan bilinçli olarak verilmez (minimum yüzey).
        });
      } catch {
        // Bildirim başarısızlığı uygulamayı etkilemez (best-effort).
      }
    },
  };
}
