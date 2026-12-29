export const MESSAGES = {
  INVALID_REQUEST: 'Requisição inválida.',
  INVALID_INPUT: 'Formato inválido.',
  INVALID_NUMBER_COUNT: 'Escolha uma quantidade de 6 a 20 dezenas.',
  UNSUPPORTED_NUMBER_COUNT: 'Esta quantidade de dezenas ainda não está disponível.',
  UNSUPPORTED_MEDIA_TYPE: 'Envie os dados em JSON.',
  FORBIDDEN_ORIGIN: 'Origem não permitida.',
  INVALID_MANAGEMENT_TOKEN: 'Credencial de gestão ausente ou inválida.',
  NOT_FOUND: 'Não encontramos este registro.',
  EXPIRED_OR_REVOKED: 'Este registro expirou ou não está mais disponível.',
  DRAW_CLOSED: 'Este concurso já foi encerrado. Confirme a nova data.',
  DRAW_CHANGED: 'A data deste concurso mudou. Confirme a nova data.',
  IDEMPOTENCY_CONFLICT: 'Esta solicitação já foi usada com outros dados.',
  SIMULATION_NOT_READY: 'A combinação ainda não está pronta.',
  RATE_LIMITED: 'Aguarde um instante para simular novamente.',
  SOURCE_UNAVAILABLE: 'Não foi possível confirmar o próximo concurso. Tente novamente mais tarde.',
  ENGINE_UNAVAILABLE: 'Não conseguimos gerar agora. Tente novamente.',
  GENERATION_TIMEOUT: 'Não conseguimos gerar agora. Tente novamente.',
  SERVICE_UNAVAILABLE: 'Serviço indisponível no momento. Tente novamente mais tarde.',
} as const;
export type ErrorCode = keyof typeof MESSAGES;

const STATUS: Record<ErrorCode, number> = {
  INVALID_REQUEST: 400, INVALID_INPUT: 422, INVALID_NUMBER_COUNT: 422, UNSUPPORTED_NUMBER_COUNT: 422,
  UNSUPPORTED_MEDIA_TYPE: 415, FORBIDDEN_ORIGIN: 403, INVALID_MANAGEMENT_TOKEN: 401, NOT_FOUND: 404,
  EXPIRED_OR_REVOKED: 410, DRAW_CLOSED: 409, DRAW_CHANGED: 409, IDEMPOTENCY_CONFLICT: 409, SIMULATION_NOT_READY: 409,
  RATE_LIMITED: 429, SOURCE_UNAVAILABLE: 503, ENGINE_UNAVAILABLE: 503, GENERATION_TIMEOUT: 503, SERVICE_UNAVAILABLE: 503,
};

export class ApiError extends Error {
  status: number;
  constructor(public code: ErrorCode, public opts: { fields?: Record<string, string>; retryAfter?: number } = {}) {
    super(MESSAGES[code]);
    this.status = STATUS[code];
  }
}
