export interface ModelConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
}

export const PROVIDER_ENV: Record<string, string> = {
  deepseek: "DEEPSEEK_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY"
};

/**
 * Reviewer-provided model credentials.
 *
 * Keys live in memory only, keyed by an HttpOnly session cookie. They are never
 * written to SQLite, logs, git, or returned to the browser (only a mask is).
 */
export class ModelConfigStore {
  private bySession = new Map<string, ModelConfig>();

  set(sessionId: string, config: ModelConfig): void {
    this.bySession.set(sessionId, config);
  }

  get(sessionId: string | undefined): ModelConfig | undefined {
    return sessionId ? this.bySession.get(sessionId) : undefined;
  }

  delete(sessionId: string | undefined): void {
    if (sessionId) this.bySession.delete(sessionId);
  }

  masked(sessionId: string | undefined): {
    configured: boolean;
    provider?: string;
    model?: string;
    baseUrl?: string;
    keyHint?: string;
  } {
    const config = this.get(sessionId);
    if (!config) return { configured: false };
    return {
      configured: true,
      provider: config.provider,
      model: config.model,
      baseUrl: config.baseUrl,
      keyHint: `${config.apiKey.slice(0, 4)}…${config.apiKey.slice(-4)}`
    };
  }
}

export function envForProvider(provider: string): string | undefined {
  return PROVIDER_ENV[provider];
}
