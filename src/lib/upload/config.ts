/**
 * Upload hattı tür limitleri — config-driven (spec §10.3 "Önerilen limitler
 * config-driven olmalıdır").
 *
 * Sahiplik: upload-media-security politikasının uygulaması (backend-api).
 * Tüm limitler env ile override edilebilir; override değerleri güvenle
 * parse edilir, geçersiz/sebepsiz değerlerde varsayılan kullanılır
 * (rate-limit.config.ts ile aynı sözleşme).
 *
 * Türler (spec §10.2):
 *  - Görsel: JPEG/PNG/WebP/AVIF — 10 MB (poster: ayrı limit, varsayılan 20 MB)
 *  - Ses: MP3/AAC/WAV/M4A — 50 MB
 *  - 3D Model: GLB/GLTF — 100 MB
 *  - SVG: YASAK (whitelist'te YOK — §10.2 "SVG varsayılan olarak yasak")
 */

export type UploadKind = 'image' | 'poster' | 'audio' | 'model' | 'marker_icon';

export interface UploadTypeConfig {
  /** İzin verilen dosya uzantıları (küçük harf, noktasız). */
  extensions: ReadonlySet<string>;
  /** İzin verilen (magic-bytes ile doğrulanan) MIME türleri. */
  mimes: ReadonlySet<string>;
  /** Uzantı → kanonik MIME eşlemesi (magic mismatch kontrolü için). */
  extensionMime: Readonly<Record<string, string>>;
  /** Maksimum dosya boyutu (byte). */
  maxBytes: number;
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
const IMAGE_EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};
const IMAGE_MIMES = new Set(Object.values(IMAGE_EXTENSION_MIME));

const AUDIO_EXTENSIONS = ['mp3', 'aac', 'wav', 'm4a'] as const;
const AUDIO_EXTENSION_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};
const AUDIO_MIMES = new Set(Object.values(AUDIO_EXTENSION_MIME));

const MODEL_EXTENSIONS = ['glb', 'gltf'] as const;
const MODEL_EXTENSION_MIME: Record<string, string> = {
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
};
const MODEL_MIMES = new Set(Object.values(MODEL_EXTENSION_MIME));

const MARKER_ICON_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
const MARKER_ICON_EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
const MARKER_ICON_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function parsePositiveIntEnv(name: string): number | null {
  const raw = process.env[name];
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parsePositiveFloatEnv(name: string): number | null {
  const raw = process.env[name];
  if (!raw) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const MB = 1024 * 1024;

/** Efektif limit seti — her çağrıda env override'ları yeniden okur. */
export function getUploadLimits() {
  return {
    image: {
      extensions: new Set<string>(IMAGE_EXTENSIONS),
      mimes: IMAGE_MIMES,
      extensionMime: IMAGE_EXTENSION_MIME,
      // §10.3: Görsel 10 MB
      maxBytes:
        (parsePositiveIntEnv('UPLOAD_MAX_IMAGE_MB') ?? 10) * MB,
    },
    poster: {
      extensions: new Set<string>(IMAGE_EXTENSIONS),
      mimes: IMAGE_MIMES,
      extensionMime: IMAGE_EXTENSION_MIME,
      // Poster ayrı limit — varsayılan 20 MB (yüksek kaliteli model posteri
      // için; §10.3 "daha düşük limit" ÖNERİ'sinden bilinçli sapma,
      // UPLOAD_MAX_POSTER_MB ile daraltılabilir)
      maxBytes:
        (parsePositiveIntEnv('UPLOAD_MAX_POSTER_MB') ?? 20) * MB,
    },
    audio: {
      extensions: new Set<string>(AUDIO_EXTENSIONS),
      mimes: AUDIO_MIMES,
      extensionMime: AUDIO_EXTENSION_MIME,
      // §10.3: Ses 50 MB
      maxBytes:
        (parsePositiveIntEnv('UPLOAD_MAX_AUDIO_MB') ?? 50) * MB,
    },
    model: {
      extensions: new Set<string>(MODEL_EXTENSIONS),
      mimes: MODEL_MIMES,
      extensionMime: MODEL_EXTENSION_MIME,
      // §10.3: GLB 100 MB
      maxBytes:
        (parsePositiveIntEnv('UPLOAD_MAX_MODEL_MB') ?? 100) * MB,
    },
    marker_icon: {
      extensions: new Set<string>(MARKER_ICON_EXTENSIONS),
      mimes: MARKER_ICON_MIMES,
      extensionMime: MARKER_ICON_EXTENSION_MIME,
      maxBytes: (parsePositiveIntEnv('UPLOAD_MAX_MARKER_ICON_KB') ?? 512) * 1024,
    },
  } satisfies Record<UploadKind, UploadTypeConfig>;
}

export interface DimensionLimits {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

/** Görsel boyut limitleri (§10.3 "Görsel boyut limitleri"). */
export function getImageDimensionLimits(): DimensionLimits {
  return {
    minWidth: 16,
    minHeight: 16,
    maxWidth: 8000,
    maxHeight: 8000,
  };
}

/** Audio süre üst sınırı — sn cinsinden (§10.3 "Audio süre limiti"). */
export function getMaxAudioDurationSec(): number {
  return parsePositiveIntEnv('UPLOAD_MAX_AUDIO_DURATION_SEC') ?? 1800;
}

export function getMarkerIconDimensionLimits(): DimensionLimits {
  return {
    minWidth: 16,
    minHeight: 16,
    maxWidth: 128,
    maxHeight: 128,
  };
}

export interface ModelStructuralLimits {
  /** GLB/GLTF JSON chunk üst sınırı (byte). */
  maxJsonBytes: number;
  /** Tahmini üçgen (index/3) üst sınırı. */
  maxTriangles: number;
  /** Texture sayısı üst sınırı. */
  maxTextures: number;
  /** İzin verilen glTF extensionsUsed kümesi (fail-closed allowlist). */
  allowedExtensions: ReadonlySet<string>;
}

const DEFAULT_GLTF_ALLOWED_EXTENSIONS = new Set<string>([
  // Malzeme/texture güvenli uzantıları (script/URI çalıştırma yüzeyi YOK;
  // model-viewer tarafından yerel olarak çözülür)
  'KHR_materials_unlit',
  'KHR_materials_pbrSpecularGlossiness',
  'KHR_materials_specular',
  'KHR_materials_ior',
  'KHR_materials_transmission',
  'KHR_materials_clearcoat',
  'KHR_materials_emissive_strength',
  'KHR_materials_sheen',
  'KHR_materials_anisotropy',
  'KHR_materials_volume',
  'KHR_materials_iridescence',
  'KHR_materials_dispersion',
  'KHR_texture_transform',
  'EXT_texture_webp',
]);

/**
 * 3D model yapısal limitleri (§10.3 "3D model polygon/texture limitleri",
 * §10.5). Spec sayı vermez — güvenli varsayılanlar + env override.
 */
export function getModelStructuralLimits(): ModelStructuralLimits {
  return {
    maxJsonBytes:
      (parsePositiveIntEnv('UPLOAD_MAX_GLTF_JSON_MB') ?? 8) * MB,
    maxTriangles:
      parsePositiveIntEnv('UPLOAD_MAX_MODEL_TRIANGLES') ?? 1_000_000,
    maxTextures: parsePositiveIntEnv('UPLOAD_MAX_MODEL_TEXTURES') ?? 32,
    allowedExtensions: DEFAULT_GLTF_ALLOWED_EXTENSIONS,
  };
}

/**
 * multipart upload istekleri için withApiHandler maxBodyBytes değeri:
 * model (100 MB) + poster (20 MB) + low-poly model (100 MB) + alanlar ve
 * multipart overhead. Tek üst sınır; tür bazlı dosya limitleri validate.ts'te.
 */
export function getMultipartMaxBodyBytes(): number {
  return (
    (parsePositiveIntEnv('UPLOAD_MAX_MULTIPART_BODY_MB') ?? 230) * MB
  );
}
