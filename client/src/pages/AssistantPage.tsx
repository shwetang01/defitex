import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bot,
  Send,
  FileText,
  User,
  Briefcase,
  BarChart3,
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { PendingActionRecord } from '@/types/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

interface CitationSource {
  sourceId: string;
  type: 'candidate' | 'job' | 'stats' | 'policy';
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

interface ChatResponse {
  reply: string;
  citations: CitationSource[];
  pendingActions: PendingActionRecord[];
  toolsUsed: string[];
  model: string;
  latencyMs: number;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationSource[];
  pendingActions?: PendingActionRecord[];
  toolsUsed?: string[];
  model?: string;
  latencyMs?: number;
}

const STARTER_PROMPTS = [
  'Who can join within 15 days?',
  'Which candidates know React and TypeScript?',
  'How many candidates are in the interview stage?',
  'Which candidates are assigned to the backend developer job?',
  'What is our notice-period policy?',
  'What documents are required before issuing an offer?',
  'Which candidates satisfy the documented notice-period requirement?',
  'Move Priya Verma to the interview stage.',
];

/**
 * Safe text renderer: converts plain text lines and **bold** spans into React elements
 * without dangerouslySetInnerHTML so AI output cannot inject HTML or scripts.
 */
function SafeFormattedText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, lineIdx) => {
        if (!line.trim()) return <div key={lineIdx} className="h-1" />;
        const parts = line.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={lineIdx}>
            {parts.map((part, pIdx) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong key={pIdx} className="font-semibold">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              return <React.Fragment key={pIdx}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export function AssistantPage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [input, setInput] = React.useState('');
  const [messages, setMessages] = React.useState<ChatMessageItem[]>([]);
  const [selectedCitation, setSelectedCitation] = React.useState<CitationSource | null>(null);

  const pendingActionsQuery = useQuery({
    queryKey: ['pending-actions'],
    queryFn: () => apiRequest<PendingActionRecord[]>('/api/actions?status=PENDING'),
  });

  const chatMutation = useMutation({
    mutationFn: (payload: {
      message: string;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
    }) =>
      apiRequest<ChatResponse>('/api/chat', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          citations: res.citations,
          pendingActions: res.pendingActions,
          toolsUsed: res.toolsUsed,
          model: res.model,
          latencyMs: res.latencyMs,
        },
      ]);
      void queryClient.invalidateQueries({ queryKey: ['pending-actions'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'AI Assistant error',
        description: err instanceof ApiClientError ? err.message : 'Unable to reach assistant.',
      });
    },
  });

  const actionDecisionMutation = useMutation({
    mutationFn: ({ actionId, decision }: { actionId: string; decision: 'approve' | 'reject' }) =>
      apiRequest<{ action: PendingActionRecord }>(`/api/actions/${actionId}/${decision}`, {
        method: 'POST',
      }),
    onSuccess: (data, vars) => {
      setMessages((prev) =>
        prev.map((msg) => ({
          ...msg,
          pendingActions: msg.pendingActions?.map((pa) =>
            pa.actionId === vars.actionId ? { ...pa, status: data.action.status } : pa,
          ),
        })),
      );
      toast({
        variant: 'success',
        title: vars.decision === 'approve' ? 'Action approved and applied' : 'Action rejected',
      });
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['audit'] });
      void queryClient.invalidateQueries({ queryKey: ['pending-actions'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Action failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to process action.',
      });
    },
  });

  const sendMessage = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || chatMutation.isPending) return;

    const history = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', content: trimmed },
    ]);
    setInput('');
    chatMutation.mutate({ message: trimmed, history });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">AI Assistant</h1>
        <p className="text-sm text-muted-foreground">
          Ask grounded questions across live MongoDB recruitment data and uploaded policy documents,
          or propose candidate updates requiring your explicit confirmation.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col gap-4">
          <Card className="flex min-h-[480px] flex-col">
            <CardContent className="flex flex-1 flex-col justify-between p-4 gap-4">
              <div className="flex-1 space-y-4 overflow-y-auto max-h-[540px] pr-1">
                {messages.length === 0 ? (
                  <div className="py-10 text-center space-y-4">
                    <Bot className="mx-auto h-9 w-9 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">RecruitFlow AI is ready</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Try a question below or ask your own.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <Button
                          key={prompt}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto py-1.5 text-xs text-left"
                          onClick={() => sendMessage(prompt)}
                        >
                          {prompt}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col gap-2 ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-lg px-4 py-3 ${
                          msg.role === 'user'
                            ? 'bg-primary text-primary-foreground'
                            : 'border bg-muted/30 text-foreground'
                        }`}
                      >
                        <SafeFormattedText text={msg.content} />

                        {msg.role === 'assistant' && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2 text-[11px] text-muted-foreground">
                            <span>Tools:</span>
                            {Array.from(new Set(msg.toolsUsed)).map((t) => (
                              <Badge key={t} variant="outline" className="font-mono text-[10px]">
                                {t}
                              </Badge>
                            ))}
                            {msg.latencyMs !== undefined && (
                              <span className="ml-auto">{msg.latencyMs}ms</span>
                            )}
                          </div>
                        )}
                      </div>

                      {msg.pendingActions && msg.pendingActions.length > 0 && (
                        <div className="w-full max-w-[90%] space-y-2">
                          {msg.pendingActions.map((pa) => (
                            <Card key={pa.actionId} className="border-amber-200 bg-amber-50/40">
                              <CardContent className="p-3.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Clock className="h-4 w-4 text-amber-700" />
                                    <span className="text-xs font-semibold">
                                      Proposed Action:{' '}
                                      {pa.actionType === 'STAGE_CHANGE'
                                        ? 'Candidate Stage Change'
                                        : 'Candidate Notes Update'}
                                    </span>
                                  </div>
                                  <Badge
                                    variant={
                                      pa.status === 'APPROVED'
                                        ? 'success'
                                        : pa.status === 'REJECTED' || pa.status === 'EXPIRED'
                                          ? 'danger'
                                          : 'warning'
                                    }
                                  >
                                    {pa.status}
                                  </Badge>
                                </div>

                                <div className="text-xs space-y-1">
                                  <p>
                                    <span className="font-medium">Candidate:</span>{' '}
                                    {pa.candidateName} (v{pa.candidateVersion})
                                  </p>
                                  {pa.actionType === 'STAGE_CHANGE' ? (
                                    <p>
                                      <span className="font-medium">Transition:</span>{' '}
                                      <span className="font-mono">
                                        {String(pa.previousValue.stage)}
                                      </span>{' '}
                                      →{' '}
                                      <span className="font-mono font-semibold">
                                        {String(pa.proposedValue.stage)}
                                      </span>
                                    </p>
                                  ) : (
                                    <p>
                                      <span className="font-medium">Proposed Notes:</span>{' '}
                                      {String(pa.proposedValue.notes)}
                                    </p>
                                  )}
                                  {pa.reason && (
                                    <p className="text-muted-foreground">Reason: {pa.reason}</p>
                                  )}
                                </div>

                                {pa.status === 'PENDING' && canWrite && (
                                  <div className="flex gap-2 pt-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={actionDecisionMutation.isPending}
                                      onClick={() =>
                                        actionDecisionMutation.mutate({
                                          actionId: pa.actionId,
                                          decision: 'approve',
                                        })
                                      }
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Approve & Apply
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={actionDecisionMutation.isPending}
                                      onClick={() =>
                                        actionDecisionMutation.mutate({
                                          actionId: pa.actionId,
                                          decision: 'reject',
                                        })
                                      }
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      Reject
                                    </Button>
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          ))}
                        </div>
                      )}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="w-full max-w-[90%] grid gap-2 sm:grid-cols-2">
                          {msg.citations.map((cit) => (
                            <button
                              key={cit.sourceId}
                              type="button"
                              onClick={() => setSelectedCitation(cit)}
                              className="flex items-start gap-2.5 rounded-md border bg-card p-2.5 text-left text-xs transition-colors hover:bg-accent/50"
                            >
                              {cit.type === 'policy' ? (
                                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                              ) : cit.type === 'job' ? (
                                <Briefcase className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : cit.type === 'stats' ? (
                                <BarChart3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                              ) : (
                                <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">{cit.title}</p>
                                {cit.subtitle && (
                                  <p className="truncate text-[11px] text-muted-foreground">
                                    {cit.subtitle}
                                  </p>
                                )}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {chatMutation.isPending && (
                  <div className="rounded-lg border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
                    Querying live records and policy documents...
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage(input);
                }}
                className="flex gap-2 border-t pt-3"
              >
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about candidates, notice periods, policies, or propose a stage change..."
                  disabled={chatMutation.isPending}
                />
                <Button type="submit" disabled={!input.trim() || chatMutation.isPending}>
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="h-fit">
            <CardContent className="p-5 space-y-3">
              <h2 className="text-sm font-semibold">Source Inspector</h2>
              {selectedCitation ? (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="uppercase">
                      {selectedCitation.type}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {selectedCitation.sourceId}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{selectedCitation.title}</p>
                    {selectedCitation.subtitle && (
                      <p className="text-muted-foreground">{selectedCitation.subtitle}</p>
                    )}
                  </div>
                  {selectedCitation.metadata.pageNumber !== undefined &&
                    selectedCitation.metadata.pageNumber !== null && (
                      <p>
                        <span className="font-medium">Page:</span>{' '}
                        {selectedCitation.metadata.pageNumber}
                      </p>
                    )}
                  <div className="rounded-md border bg-muted/30 p-3 whitespace-pre-wrap text-muted-foreground">
                    {selectedCitation.excerpt}
                  </div>
                  {selectedCitation.type === 'candidate' && (
                    <Link
                      to="/candidates"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Open Candidates <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                  {selectedCitation.type === 'job' && (
                    <Link
                      to="/jobs"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Open Jobs <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                  {selectedCitation.type === 'policy' && (
                    <Link
                      to="/knowledge-base"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Open Knowledge Base <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Click any citation card beneath an AI response to inspect the exact database
                  record or policy excerpt.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Pending Approvals</h2>
                <Badge variant="outline">{pendingActionsQuery.data?.length ?? 0}</Badge>
              </div>
              {pendingActionsQuery.data && pendingActionsQuery.data.length > 0 ? (
                <div className="space-y-2.5">
                  {pendingActionsQuery.data.map((pa) => (
                    <div
                      key={pa.actionId}
                      className="rounded-md border border-amber-200 bg-amber-50/40 p-3 text-xs space-y-2"
                    >
                      <div>
                        <p className="font-medium">{pa.candidateName}</p>
                        <p className="text-muted-foreground">
                          {pa.actionType === 'STAGE_CHANGE'
                            ? `${String(pa.previousValue.stage)} → ${String(pa.proposedValue.stage)}`
                            : 'Update candidate notes'}
                        </p>
                      </div>
                      {canWrite && (
                        <div className="flex gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            disabled={actionDecisionMutation.isPending}
                            onClick={() =>
                              actionDecisionMutation.mutate({
                                actionId: pa.actionId,
                                decision: 'approve',
                              })
                            }
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            disabled={actionDecisionMutation.isPending}
                            onClick={() =>
                              actionDecisionMutation.mutate({
                                actionId: pa.actionId,
                                decision: 'reject',
                              })
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No pending AI action proposals waiting for confirmation.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
