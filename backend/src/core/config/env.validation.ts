export type NodeEnv = 'development' | 'production' | 'test';
export type TranslateProvider = 'free' | 'google_cloud' | 'disabled';

export type AppEnv = {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_DAYS: number;
  CORS_ORIGINS: string[];
  COOKIE_SECURE: boolean;
  SWAGGER_ENABLED: boolean;
  /** Jumlah reverse proxy tepercaya di depan API (0 = akses langsung, X-Forwarded-For diabaikan). */
  TRUST_PROXY: number;
  TRANSLATE_PROVIDER: TranslateProvider;
  GOOGLE_TRANSLATE_API_KEY?: string;
};

const NODE_ENVS: readonly NodeEnv[] = ['development', 'production', 'test'];
const TRANSLATE_PROVIDERS: readonly TranslateProvider[] = ['free', 'google_cloud', 'disabled'];
const MIN_JWT_SECRET_LENGTH = 32;

function str(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

function int(raw: Record<string, unknown>, key: string, fallback: number, min: number, max: number, errors: string[]): number {
  const text = str(raw, key);
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${key} harus bilangan bulat ${min}..${max}`);
    return fallback;
  }
  return value;
}

function bool(raw: Record<string, unknown>, key: string, fallback: boolean, errors: string[]): boolean {
  const text = str(raw, key)?.toLowerCase();
  if (text === undefined) return fallback;
  if (text === 'true') return true;
  if (text === 'false') return false;
  errors.push(`${key} harus "true" atau "false"`);
  return fallback;
}

/**
 * Memvalidasi env saat aplikasi start. Pesan error hanya menyebut nama variabel,
 * tidak pernah nilainya.
 */
export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const errors: string[] = [];

  const nodeEnvText = str(raw, 'NODE_ENV') ?? 'development';
  const nodeEnv = NODE_ENVS.find((env) => env === nodeEnvText);
  if (!nodeEnv) errors.push(`NODE_ENV harus salah satu dari ${NODE_ENVS.join(', ')}`);
  const isProduction = nodeEnv === 'production';

  const databaseUrl = str(raw, 'DATABASE_URL');
  if (!databaseUrl) errors.push('DATABASE_URL wajib diisi');

  const jwtSecret = str(raw, 'JWT_ACCESS_SECRET');
  if (!jwtSecret || jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    errors.push(`JWT_ACCESS_SECRET wajib diisi, minimal ${MIN_JWT_SECRET_LENGTH} karakter`);
  }

  const corsOrigins = (str(raw, 'CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
  if (isProduction && corsOrigins.length === 0) errors.push('CORS_ORIGINS wajib diisi di production');

  const cookieSecure = bool(raw, 'COOKIE_SECURE', true, errors);
  if (isProduction && !cookieSecure) errors.push('COOKIE_SECURE tidak boleh false di production');

  const translateProviderText = str(raw, 'TRANSLATE_PROVIDER') ?? 'free';
  const translateProvider = TRANSLATE_PROVIDERS.find((p) => p === translateProviderText);
  if (!translateProvider) {
    errors.push(`TRANSLATE_PROVIDER harus salah satu dari ${TRANSLATE_PROVIDERS.join(', ')}`);
  }
  const googleTranslateApiKey = str(raw, 'GOOGLE_TRANSLATE_API_KEY');
  if (translateProvider === 'google_cloud' && !googleTranslateApiKey) {
    errors.push('GOOGLE_TRANSLATE_API_KEY wajib diisi ketika TRANSLATE_PROVIDER=google_cloud');
  }

  const env: AppEnv = {
    NODE_ENV: nodeEnv ?? 'development',
    PORT: int(raw, 'PORT', 3000, 1, 65535, errors),
    DATABASE_URL: databaseUrl ?? '',
    JWT_ACCESS_SECRET: jwtSecret ?? '',
    JWT_ACCESS_TTL_SECONDS: int(raw, 'JWT_ACCESS_TTL_SECONDS', 900, 60, 86_400, errors),
    REFRESH_TOKEN_TTL_DAYS: int(raw, 'REFRESH_TOKEN_TTL_DAYS', 7, 1, 90, errors),
    CORS_ORIGINS: corsOrigins,
    COOKIE_SECURE: cookieSecure,
    SWAGGER_ENABLED: bool(raw, 'SWAGGER_ENABLED', !isProduction, errors),
    TRUST_PROXY: int(raw, 'TRUST_PROXY', 0, 0, 5, errors),
    TRANSLATE_PROVIDER: translateProvider ?? 'free',
    GOOGLE_TRANSLATE_API_KEY: googleTranslateApiKey,
  };

  if (errors.length > 0) {
    throw new Error(`Konfigurasi env tidak valid: ${errors.join('; ')}`);
  }
  return env;
}
