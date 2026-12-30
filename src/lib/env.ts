const get = (k: string) => process.env[k]?.trim() || undefined;

export type AppEnv = 'production' | 'staging' | 'development' | 'test';

export const env = {
  get app(): AppEnv {
    const v = get('APP_ENV') ?? 'development';
    if (!['production', 'staging', 'development', 'test'].includes(v)) throw new Error('APP_ENV inválido');
    return v as AppEnv;
  },
  get isProduction() { return this.app === 'production'; },
  /** Origem pública canônica, sem barra final. */
  get siteUrl() {
    const v = get('SITE_URL');
    if (!v && this.isProduction) throw new Error('SITE_URL é obrigatório em produção');
    return new URL(v ?? 'http://localhost:4321').origin;
  },
  get allowedOrigins() {
    return [this.siteUrl, ...(get('ALLOWED_ORIGINS')?.split(',').map((s) => new URL(s.trim()).origin) ?? [])];
  },
  get secret() {
    const v = get('APP_SECRET');
    if (v && v.length >= 32) return v;
    if (this.isProduction || this.app === 'staging') throw new Error('APP_SECRET com 32 ou mais caracteres é obrigatório');
    return 'segredo-local-apenas-para-desenvolvimento-gatosena';
  },
  get databaseUrl() {
    const v = get('DATABASE_URL');
    if (!v && this.isProduction) throw new Error('DATABASE_URL é obrigatório em produção');
    return v;
  },
  get databaseCa() { return get('DATABASE_CA')?.replaceAll('\\n', '\n'); },
  get cronSecret() { return get('CRON_SECRET'); },
  get sourceMode(): 'caixa' | 'manual' | 'demo' {
    const v = get('SOURCE_MODE') ?? 'caixa';
    if (v === 'demo' && this.isProduction) throw new Error('SOURCE_MODE=demo não é permitido em produção');
    if (v !== 'caixa' && v !== 'manual' && v !== 'demo') throw new Error('SOURCE_MODE inválido');
    return v;
  },
  get sourceUrl() { return get('SOURCE_URL') ?? 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena'; },
  get engineUrl() { return get('ENGINE_URL'); },
  get engineToken() { return get('ENGINE_TOKEN'); },
  get engineCommand() { return get('ENGINE_COMMAND'); },
  /** Credencial do processo que calcula e registra as previsões. */
  get motorToken() { return get('MOTOR_TOKEN'); },
  /** Double de teste: números fictícios, sempre identificados na tela. Nunca em produção. */
  get testDouble() { return get('ENGINE_TEST_DOUBLE') === 'true' && !this.isProduction; },
  get googleVerification() { return get('GOOGLE_SITE_VERIFICATION'); },
  get bingVerification() { return get('BING_SITE_VERIFICATION'); },
  /** Contêiner do Google Tag Manager com o Google Analytics. Fora de produção, só com GTM_ID, para não misturar testes com visitas. */
  get gtmId() { return get('GTM_ID') ?? (this.isProduction ? 'GTM-NDC3T4Z9' : undefined); },
  operator: {
    get name() { return get('OPERATOR_NAME'); },
    get document() { return get('OPERATOR_DOCUMENT'); },
    get email() { return get('CONTACT_EMAIL'); },
    get dpo() { return get('PRIVACY_EMAIL') ?? get('CONTACT_EMAIL'); },
  },
};
