import { env } from '../../config/env.js';
import type { LlmProvider } from '../types.js';
import { GroqLlmProvider } from './groq.provider.js';

export function createConfiguredLlmProvider(): LlmProvider {
  if (env.AI_PROVIDER === 'groq') {
    return new GroqLlmProvider(env.GROQ_API_KEY, env.GROQ_MODEL);
  }
  throw new Error(`Unsupported AI_PROVIDER: ${env.AI_PROVIDER}`);
}
