export class ProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export class RateLimitError extends ProviderError {
  constructor(message: string) {
    super('RATE_LIMIT', message);
    this.name = 'RateLimitError';
  }
}

export class TokenExpiredError extends ProviderError {
  constructor(message: string) {
    super('TOKEN_EXPIRED', message);
    this.name = 'TokenExpiredError';
  }
}

export class MediaValidationError extends ProviderError {
  constructor(message: string) {
    super('MEDIA_VALIDATION', message);
    this.name = 'MediaValidationError';
  }
}

export interface LocalMedia {
  filePath: string;
  mimeType: string;
}

export interface PublishInput {
  body: string;
  media: LocalMedia[];
  idempotencyKey?: string;
}

export interface PublishResult {
  externalPostId: string;
  publishedAt: string;
}

export interface ProviderMetrics {
  externalPostId: string;
  impressions: number;
  likes: number;
  retweets: number;
  replies: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface SocialProvider {
  readonly providerId: string;
  connect(projectId: string, redirectUri: string): Promise<{ authUrl: string; state: string }>;
  handleCallback(
    projectId: string,
    code: string,
    state: string,
    redirectUri: string,
  ): Promise<{ connectionId: string }>;
  refreshTokenIfNeeded(connectionId: string): Promise<void>;
  publish(connectionId: string, input: PublishInput): Promise<PublishResult>;
  fetchMetrics(connectionId: string, externalPostIds: string[]): Promise<ProviderMetrics[]>;
  validateMedia(files: LocalMedia[]): ValidationResult;
}
