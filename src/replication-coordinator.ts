import { ReplicationTarget } from './replication-target.js';
import { ChangesResponse } from './types.js';

export interface ReplicationStats {
  docsRead: number;
  docsWritten: number;
  docWriteFailures: number;
  missingChecked: number;
  missingFound: number;
  lastSeq?: string;
}

export class ReplicationCoordinator {
  async replicate(
    source: ReplicationTarget,
    target: ReplicationTarget,
    options: {
      since?: string;
      batchSize?: number;
      createTarget?: boolean;
    } = {}
  ): Promise<ReplicationStats> {
    const since = options.since || '0';
    const batchSize = options.batchSize || 100;
    const createTarget = options.createTarget || false;

    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;
    let missingChecked = 0;
    let missingFound = 0;

    try {
      // Ensure target database exists if requested
      if (createTarget) {
        await target.createDatabase();
      }

      // Get changes from source
      const changes = await source.getChanges({
        since,
        limit: batchSize,
        include_docs: true
      });

      // Process each change
      for (const change of changes.results) {
        docsRead++;
        
        try {
          if (change.deleted) {
            // Handle document deletion
            const success = await target.deleteDocument(change.id, change.changes[0].rev);
            if (success) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          } else if (change.doc) {
            // Handle document creation/update
            const success = await target.putDocument(change.id, change.doc);
            if (success) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          }
        } catch (error) {
          docWriteFailures++;
          console.error(`Failed to replicate document ${change.id}:`, error);
        }
      }

      return {
        docsRead,
        docsWritten,
        docWriteFailures,
        missingChecked,
        missingFound,
        lastSeq: changes.last_seq
      };
    } catch (error) {
      throw new Error(`Replication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async replicateBatch(
    source: ReplicationTarget,
    target: ReplicationTarget,
    changes: ChangesResponse,
    options: {
      createTarget?: boolean;
    } = {}
  ): Promise<ReplicationStats> {
    const createTarget = options.createTarget || false;

    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;
    let missingChecked = 0;
    let missingFound = 0;

    try {
      // Ensure target database exists if requested
      if (createTarget) {
        await target.createDatabase();
      }

      // Process each change
      for (const change of changes.results) {
        docsRead++;
        
        try {
          if (change.deleted) {
            // Handle document deletion
            const success = await target.deleteDocument(change.id, change.changes[0].rev);
            if (success) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          } else if (change.doc) {
            // Handle document creation/update
            const success = await target.putDocument(change.id, change.doc);
            if (success) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          }
        } catch (error) {
          docWriteFailures++;
          console.error(`Failed to replicate document ${change.id}:`, error);
        }
      }

      return {
        docsRead,
        docsWritten,
        docWriteFailures,
        missingChecked,
        missingFound,
        lastSeq: changes.last_seq
      };
    } catch (error) {
      throw new Error(`Batch replication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }
}
