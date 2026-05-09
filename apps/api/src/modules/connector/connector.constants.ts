export const CONNECTOR_SYNC_QUEUE = 'connector-sync';

export interface SyncJobData {
  sourceId: string;
  workspaceId: string;
  userId: string;
  trigger?: 'manual' | 'scheduled' | 'agent';
}
