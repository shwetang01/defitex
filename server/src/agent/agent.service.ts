import { env } from '../config/env.js';
import type { AuthUser } from '../types/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { validateAndBuildCitations } from './citations.js';
import { buildSystemPrompt } from './prompts/systemPrompt.js';
import { createConfiguredLlmProvider } from './providers/index.js';
import { getLlmToolDefinitions, TOOL_REGISTRY } from './tools/toolRegistry.js';
import type {
  CitationSource,
  LlmMessage,
  LlmProvider,
  PendingActionSummary,
} from './types.js';

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentChatResult {
  reply: string;
  citations: CitationSource[];
  pendingActions: PendingActionSummary[];
  toolsUsed: string[];
  model: string;
  latencyMs: number;
}

const MAX_TOOL_CALLS_TOTAL = 12;

export async function runAgentChat({
  user,
  message,
  history = [],
  provider,
}: {
  user: AuthUser;
  message: string;
  history?: ChatHistoryTurn[];
  provider?: LlmProvider;
}): Promise<AgentChatResult> {
  const startedAt = Date.now();
  const llm = provider ?? createConfiguredLlmProvider();
  const tools = getLlmToolDefinitions();

  const recentHistory = history.slice(-8).map((turn) => ({
    role: turn.role,
    content: turn.content.slice(0, 1500),
  }));

  const messages: LlmMessage[] = [
    { role: 'system', content: buildSystemPrompt(user) },
    ...recentHistory,
    { role: 'user', content: message.trim() },
  ];

  const retrievedSources = new Map<string, CitationSource>();
  const pendingActions: PendingActionSummary[] = [];
  const toolsUsed: string[] = [];
  let totalToolCalls = 0;
  let finalReply = '';
  let modelUsed = llm.modelName;

  for (let step = 0; step < env.AI_MAX_STEPS; step++) {
    const completion = await llm.createChatCompletion({
      messages,
      tools,
      timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
    });

    modelUsed = completion.model;

    if (completion.toolCalls.length === 0) {
      finalReply = completion.content ?? '';
      break;
    }

    messages.push({
      role: 'assistant',
      content: completion.content,
      tool_calls: completion.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: {
          name: tc.name,
          arguments: tc.argumentsJson,
        },
      })),
    });

    for (const call of completion.toolCalls) {
      totalToolCalls += 1;
      if (totalToolCalls > MAX_TOOL_CALLS_TOTAL) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify({
            error: 'Tool call limit reached for this turn. Summarize available evidence.',
          }),
        });
        continue;
      }

      const registered = TOOL_REGISTRY[call.name];
      if (!registered) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify({
            error: `Tool "${call.name}" is not in the allowlist.`,
          }),
        });
        continue;
      }

      let rawArgs: unknown;
      try {
        rawArgs = call.argumentsJson ? JSON.parse(call.argumentsJson) : {};
      } catch {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify({
            error: 'Malformed JSON tool arguments.',
          }),
        });
        continue;
      }

      const parsedArgs = registered.validator.safeParse(rawArgs);
      if (!parsedArgs.success) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify({
            error: 'Invalid tool arguments',
            details: parsedArgs.error.flatten().fieldErrors,
          }),
        });
        continue;
      }

      toolsUsed.push(call.name);
      const outcome = await registered.execute(parsedArgs.data as never, user);

      for (const src of outcome.sources) {
        retrievedSources.set(src.sourceId, src);
      }
      if (outcome.pendingAction) {
        pendingActions.push(outcome.pendingAction);
      }

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: JSON.stringify(outcome.dataForLlm),
      });
    }
  }

  if (!finalReply) {
    finalReply =
      "I couldn't find this information in the recruitment records or uploaded policies.";
  }

  const { cleanedReply, citations } = validateAndBuildCitations(finalReply, retrievedSources);
  const latencyMs = Date.now() - startedAt;

  await recordAuditLog({
    actor: user,
    action: 'AI_CHAT_QUERY',
    targetEntity: 'Assistant',
    newValue: {
      toolsUsed,
      citationCount: citations.length,
      pendingActionCount: pendingActions.length,
      latencyMs,
    },
    outcome: 'SUCCESS',
  });

  return {
    reply: cleanedReply || "I couldn't find this information in the recruitment records or uploaded policies.",
    citations,
    pendingActions,
    toolsUsed,
    model: modelUsed,
    latencyMs,
  };
}
