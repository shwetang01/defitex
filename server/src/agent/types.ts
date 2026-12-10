import type { PendingActionDocument } from '../models/pendingAction.model.js';

export interface LlmToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

export interface LlmCompletionResult {
  content: string | null;
  toolCalls: LlmToolCall[];
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface LlmProvider {
  readonly modelName: string;
  createChatCompletion(input: {
    messages: LlmMessage[];
    tools: LlmToolDefinition[];
    timeoutMs: number;
  }): Promise<LlmCompletionResult>;
}

export type CitationSourceType = 'candidate' | 'job' | 'stats' | 'policy';

export interface CitationSource {
  sourceId: string;
  type: CitationSourceType;
  title: string;
  subtitle?: string;
  excerpt: string;
  metadata: {
    candidateId?: string;
    jobId?: string;
    documentId?: string;
    documentName?: string;
    heading?: string | null;
    pageNumber?: number | null;
    stage?: string;
    noticePeriodDays?: number | null;
  };
}

export interface PendingActionSummary {
  actionId: string;
  actionType: string;
  targetCandidateId: string;
  candidateName: string;
  previousValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  candidateVersion: number;
  reason: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export function serializePendingAction(doc: PendingActionDocument): PendingActionSummary {
  return {
    actionId: doc.actionId,
    actionType: doc.actionType,
    targetCandidateId: doc.targetCandidateId.toString(),
    candidateName: doc.candidateName,
    previousValue: doc.previousValue,
    proposedValue: doc.proposedValue,
    candidateVersion: doc.candidateVersion,
    reason: doc.reason,
    status: doc.status,
    expiresAt: doc.expiresAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  };
}
