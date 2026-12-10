import Groq from 'groq-sdk';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/appError.js';
import type { LlmCompletionResult, LlmMessage, LlmProvider, LlmToolDefinition } from '../types.js';

export class GroqLlmProvider implements LlmProvider {
  public readonly modelName: string;
  private readonly client: Groq;

  constructor(apiKey = env.GROQ_API_KEY, modelName = env.GROQ_MODEL) {
    if (!apiKey || apiKey === 'your-groq-api-key-here') {
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'GROQ_API_KEY is not configured on the server. Add a valid Groq API key in .env to enable live AI chat.',
      );
    }
    this.modelName = modelName;
    this.client = new Groq({ apiKey });
  }

  async createChatCompletion(input: {
    messages: LlmMessage[];
    tools: LlmToolDefinition[];
    timeoutMs: number;
  }): Promise<LlmCompletionResult> {
    try {
      const completion = await this.client.chat.completions.create(
        {
          model: this.modelName,
          messages: input.messages as never,
          tools: input.tools as never,
          tool_choice: 'auto',
          temperature: 0.1,
          max_tokens: 1024,
        },
        {
          timeout: input.timeoutMs,
        },
      );

      const message = completion.choices[0]?.message;
      const toolCalls = (message?.tool_calls ?? []).map((tc) => ({
        id: tc.id,
        name: tc.function.name,
        argumentsJson: tc.function.arguments ?? '{}',
      }));

      return {
        content: message?.content ?? null,
        toolCalls,
        model: completion.model ?? this.modelName,
        usage: completion.usage
          ? {
              promptTokens: completion.usage.prompt_tokens,
              completionTokens: completion.usage.completion_tokens,
              totalTokens: completion.usage.total_tokens,
            }
          : undefined,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;

      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? (err as { status?: number }).status
          : undefined;
      const msg = err instanceof Error ? err.message : 'LLM request failed';

      if (status === 429) {
        throw new AppError(
          429,
          'AI_RATE_LIMITED',
          'The AI provider rate limit was reached. Please wait a few seconds and try again.',
        );
      }

      if (status === 404 || /model/i.test(msg)) {
        throw new AppError(
          503,
          'AI_MODEL_UNAVAILABLE',
          `Configured AI model "${this.modelName}" is unavailable or unsupported.`,
        );
      }

      if (/timeout|timed out|abort/i.test(msg)) {
        throw new AppError(504, 'AI_TIMEOUT', 'The AI request timed out. Please try again.');
      }

      throw new AppError(502, 'AI_PROVIDER_ERROR', 'Unable to complete AI request right now.');
    }
  }
}
