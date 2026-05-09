export const KNOWLEDGE_INGEST_QUEUE = 'knowledge-ingest';

export interface IngestJobData {
  documentId: string;
  userId: string;
  workspaceId: string;
  chunks: string[];
}
