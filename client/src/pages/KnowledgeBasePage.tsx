import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Upload, Trash2, Search, Eye, Sparkles, FileText } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';

interface PolicyDocItem {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  chunkCount: number;
  isDemo: boolean;
  uploadedBy: string;
  createdAt: string;
}

interface PolicyDocDetail extends PolicyDocItem {
  chunks: Array<{
    id: string;
    chunkIndex: number;
    heading: string | null;
    pageNumber: number | null;
    content: string;
  }>;
}

interface SearchHit {
  chunkId: string;
  documentId: string;
  documentName: string;
  heading: string | null;
  pageNumber: number | null;
  content: string;
  score: number;
}

export function KnowledgeBasePage() {
  const { canWrite } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [titleInput, setTitleInput] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [submittedSearch, setSubmittedSearch] = React.useState('');
  const [viewingDocId, setViewingDocId] = React.useState<string | null>(null);
  const [deletingDoc, setDeletingDoc] = React.useState<PolicyDocItem | null>(null);

  const docsQuery = useQuery({
    queryKey: ['documents'],
    queryFn: () => apiRequest<PolicyDocItem[]>('/api/documents'),
  });

  const detailQuery = useQuery({
    queryKey: ['document', viewingDocId],
    enabled: viewingDocId !== null,
    queryFn: () => apiRequest<PolicyDocDetail>(`/api/documents/${viewingDocId}`),
  });

  const searchResultsQuery = useQuery({
    queryKey: ['documents', 'search', submittedSearch],
    enabled: submittedSearch.trim().length > 0,
    queryFn: () =>
      apiRequest<SearchHit[]>(
        `/api/documents/search?q=${encodeURIComponent(submittedSearch.trim())}`,
      ),
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      if (titleInput.trim()) formData.append('title', titleInput.trim());
      return apiRequest<PolicyDocItem>('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });
    },
    onSuccess: (doc) => {
      setTitleInput('');
      toast({
        variant: 'success',
        title: `Indexed "${doc.title}"`,
        description: `${doc.chunkCount} searchable chunk(s) created.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Document upload failed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const loadDemoMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ title: string; alreadyLoaded?: boolean }>('/api/documents/load-demo', {
        method: 'POST',
      }),
    onSuccess: (res) => {
      toast({
        variant: 'success',
        title: res.alreadyLoaded ? 'Demo policy already loaded' : `Loaded "${res.title}"`,
      });
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to load demo policy',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deletedId: string }>(`/api/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ variant: 'success', title: 'Document deleted' });
      setDeletingDoc(null);
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      });
      setDeletingDoc(null);
    },
  });

  const docs = docsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Knowledge Base</h1>
          <p className="text-sm text-muted-foreground">
            Upload recruitment policy documents (PDF, DOCX, TXT) for grounded AI search and
            citations.
          </p>
        </div>
        {canWrite && (
          <Button
            type="button"
            variant="outline"
            disabled={loadDemoMutation.isPending}
            onClick={() => loadDemoMutation.mutate()}
          >
            <Sparkles className="h-4 w-4" />
            {loadDemoMutation.isPending ? 'Loading...' : 'Load Demo Policy'}
          </Button>
        )}
      </div>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle>Upload Policy Document</CardTitle>
            <CardDescription>
              Supported formats: PDF (with extractable text), DOCX, and TXT (max 5 MB). Documents
              are treated as untrusted data and never override application permissions.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="Optional document title (defaults to filename)"
              className="sm:w-72"
            />
            <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-md border border-dashed bg-muted/30 px-4 py-2.5 text-sm hover:bg-muted/50">
              <Upload className="h-4 w-4 text-muted-foreground" />
              <span>
                {uploadMutation.isPending
                  ? 'Extracting and indexing...'
                  : 'Select .pdf, .docx, or .txt file'}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                className="hidden"
                disabled={uploadMutation.isPending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadMutation.mutate(f);
                  e.target.value = '';
                }}
              />
            </label>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Test Policy Retrieval</CardTitle>
          <CardDescription>
            Preview how MongoDB text search and keyword ranking retrieve supporting excerpts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedSearch(searchQuery);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g., notice period eligibility or required offer documents"
                className="pl-9"
              />
            </div>
            <Button type="submit" disabled={!searchQuery.trim()}>
              Search
            </Button>
          </form>

          {searchResultsQuery.isFetching && (
            <p className="text-xs text-muted-foreground">Searching indexed chunks...</p>
          )}

          {searchResultsQuery.data && (
            <div className="space-y-2">
              {searchResultsQuery.data.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No relevant policy excerpts matched your query.
                </p>
              ) : (
                searchResultsQuery.data.map((hit) => (
                  <div key={hit.chunkId} className="rounded-md border bg-muted/20 p-3 text-xs">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{hit.documentName}</span>
                      {hit.heading && <Badge variant="outline">{hit.heading}</Badge>}
                      {hit.pageNumber !== null && (
                        <Badge variant="secondary">Page {hit.pageNumber}</Badge>
                      )}
                      <span className="ml-auto text-muted-foreground">Score: {hit.score}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-muted-foreground">{hit.content}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {docsQuery.isLoading ? (
        <div className="h-40 animate-pulse rounded-lg border bg-card" />
      ) : docs.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <BookOpen className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">No policy documents uploaded yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload a PDF, DOCX, or TXT policy or load the fictional Demo Recruitment Policy.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {docs.map((doc) => (
            <Card key={doc.id}>
              <CardContent className="flex items-start justify-between gap-3 p-5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <p className="truncate text-sm font-semibold">{doc.title}</p>
                    {doc.isDemo && <Badge variant="info">Demo Policy</Badge>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {doc.originalName} • {(doc.sizeBytes / 1024).toFixed(1)} KB • {doc.chunkCount}{' '}
                    chunk(s)
                    {doc.pageCount !== null ? ` • ${doc.pageCount} page(s)` : ''}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Uploaded by {doc.uploadedBy}</p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setViewingDocId(doc.id)}
                    aria-label={`Inspect ${doc.title}`}
                  >
                    <Eye className="h-4 w-4" />
                  </Button>
                  {canWrite && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeletingDoc(doc)}
                      aria-label={`Delete ${doc.title}`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={viewingDocId !== null}
        onClose={() => setViewingDocId(null)}
        title={detailQuery.data?.title ?? 'Policy Document Chunks'}
        maxWidthClass="max-w-2xl"
      >
        {detailQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading document chunks...</p>
        ) : detailQuery.data ? (
          <div className="space-y-3">
            {detailQuery.data.chunks.map((chunk) => (
              <div key={chunk.id} className="rounded-md border bg-muted/20 p-3 text-xs">
                <div className="mb-1 flex items-center gap-2">
                  <span className="font-mono text-muted-foreground">#{chunk.chunkIndex + 1}</span>
                  {chunk.heading && <Badge variant="outline">{chunk.heading}</Badge>}
                  {chunk.pageNumber !== null && (
                    <Badge variant="secondary">Page {chunk.pageNumber}</Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-foreground">{chunk.content}</p>
              </div>
            ))}
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deletingDoc !== null}
        onClose={() => setDeletingDoc(null)}
        onConfirm={() => deletingDoc && deleteMutation.mutate(deletingDoc.id)}
        title="Delete Policy Document"
        message={
          deletingDoc
            ? `Delete "${deletingDoc.title}" and all ${deletingDoc.chunkCount} indexed chunks?`
            : ''
        }
        confirmLabel="Delete Document"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
