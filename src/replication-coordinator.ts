import { ReplicationTarget } from './replication-target.js';
import { AbortControllerManager } from './abort-controller-manager.js';
import { ChangesResponse } from './types.js';

export interface ReplicationStats {
  docsRead: number;
  docsWritten: number;
  docWriteFailures: number;
  missingChecked: number;
  missingFound: number;
  lastSeq?: string;
}

export interface ReplicationCheckpoint {
  _id: string; // Format: "replication-checkpoint-{sourceHash}-{targetHash}"
  _rev?: string;
  source_last_seq: string;
  target_last_seq: string;
  session_id: string;
  start_time: string;
  end_time?: string;
  doc_write_failures: number;
  docs_read: number;
  docs_written: number;
  missing_checked: number;
  missing_found: number;
  record_seq: number;
}

export class ReplicationCoordinator {
  private abortControllerManager?: AbortControllerManager;

  constructor(abortControllerManager?: AbortControllerManager) {
    this.abortControllerManager = abortControllerManager;
  }
  private generateCheckpointId(source: string, target: string): string {
    // Create a hash of source and target URLs for the checkpoint ID
    const sourceHash = Buffer.from(source).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 8);
    const targetHash = Buffer.from(target).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 8);
    return `replication-checkpoint-${sourceHash}-${targetHash}`;
  }

  async saveCheckpoint(
    target: ReplicationTarget,
    source: string,
    targetUrl: string,
    sessionId: string,
    stats: ReplicationStats,
    startTime: Date,
    endTime?: Date,
    abortController?: AbortController
  ): Promise<void> {
    try {
      const checkpointId = this.generateCheckpointId(source, targetUrl);
      const checkpoint: ReplicationCheckpoint = {
        _id: checkpointId,
        source_last_seq: stats.lastSeq || '0',
        target_last_seq: stats.lastSeq || '0',
        session_id: sessionId,
        start_time: startTime.toISOString(),
        end_time: endTime?.toISOString(),
        doc_write_failures: stats.docWriteFailures,
        docs_read: stats.docsRead,
        docs_written: stats.docsWritten,
        missing_checked: stats.missingChecked,
        missing_found: stats.missingFound,
        record_seq: Date.now()
      };

      // Try to get existing checkpoint to update it
      try {
        const existingCheckpoint = await target.getDocument(checkpointId, abortController);
        if (existingCheckpoint) {
          checkpoint._rev = existingCheckpoint._rev;
        }
      } catch (error) {
        // Checkpoint doesn't exist, will create new one
      }

      // Save checkpoint as _local document
      await target.putDocument(checkpointId, checkpoint, abortController);
    } catch (error) {
      console.error('Failed to save replication checkpoint:', error);
      // Don't throw - checkpoint failure shouldn't stop replication
    }
  }

  async getCheckpoint(target: ReplicationTarget, source: string, targetUrl: string, abortController?: AbortController): Promise<ReplicationCheckpoint | null> {
    try {
      const checkpointId = this.generateCheckpointId(source, targetUrl);
      const checkpoint = await target.getDocument(checkpointId, abortController);
      return checkpoint as ReplicationCheckpoint;
    } catch (error) {
      // Checkpoint doesn't exist
      return null;
    }
  }
  async replicate(
    source: ReplicationTarget,
    target: ReplicationTarget,
    options: {
      since?: string;
      batchSize?: number;
      createTarget?: boolean;
      sessionId?: string;
      sourceUrl?: string;
      targetUrl?: string;
      abortController?: AbortController;
    } = {}
  ): Promise<ReplicationStats> {
    const batchSize = options.batchSize || 100;
    const createTarget = options.createTarget || false;
    const sessionId = options.sessionId || `session_${Date.now()}`;
    const sourceUrl = options.sourceUrl || source.getInfo().url;
    const targetUrl = options.targetUrl || target.getInfo().url;

    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;
    let missingChecked = 0;
    let missingFound = 0;

    const startTime = new Date();

    try {
      // Check if operation is aborted
      if (options.abortController?.signal.aborted) {
        throw new Error('Replication aborted');
      }
      
      // Ensure target database exists if requested
      if (createTarget) {
        if (this.abortControllerManager) {
          await this.abortControllerManager.track(`createDatabase_${sessionId}`, async (controller) => {
            return await target.createDatabase(controller);
          });
        } else {
          await target.createDatabase(options.abortController);
        }
      }

      // Try to load existing checkpoint
      let since = options.since || '0';
      if (this.abortControllerManager) {
        const checkpoint = await this.abortControllerManager.track(`getCheckpoint_${sessionId}`, async (controller) => {
          return await this.getCheckpoint(target, sourceUrl, targetUrl, controller);
        });
        if (checkpoint && !options.since) {
          since = checkpoint.source_last_seq;
          console.log(`Resuming replication from checkpoint: ${since}`);
        }
      } else {
        const checkpoint = await this.getCheckpoint(target, sourceUrl, targetUrl, options.abortController);
        if (checkpoint && !options.since) {
          since = checkpoint.source_last_seq;
          console.log(`Resuming replication from checkpoint: ${since}`);
        }
      }

      // Check if operation is aborted before getting changes
      if (options.abortController?.signal.aborted) {
        throw new Error('Replication aborted');
      }
      
      // Get changes from source with individual abort controller
      let changes: ChangesResponse;
      if (this.abortControllerManager) {
        changes = await this.abortControllerManager.track(`getChanges_${sessionId}`, async (controller) => {
          return await source.getChanges({
            since,
            limit: batchSize,
            include_docs: true
          }, controller);
        });
      } else {
        changes = await source.getChanges({
          since,
          limit: batchSize,
          include_docs: true
        }, options.abortController);
      }

        // Process each change
        for (const change of changes.results) {
          docsRead++;
          
          try {
            if (change.deleted) {
              // Handle document deletion with individual abort controller
              let success: boolean;
              if (this.abortControllerManager) {
                success = await this.abortControllerManager.track(`delete_${change.id}`, async (controller) => {
                  return await target.deleteDocument(change.id, change.changes[0].rev, controller);
                });
              } else {
                success = await target.deleteDocument(change.id, change.changes[0].rev, options.abortController);
              }
              
              if (success) {
                docsWritten++;
              } else {
                docWriteFailures++;
              }
            } else if (change.doc) {
              // Handle document creation/update with individual abort controller
              let success: boolean;
              if (this.abortControllerManager) {
                success = await this.abortControllerManager.track(`put_${change.id}`, async (controller) => {
                  return await target.putDocument(change.id, change.doc!, controller);
                });
              } else {
                success = await target.putDocument(change.id, change.doc!, options.abortController);
              }
              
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

      const stats: ReplicationStats = {
        docsRead,
        docsWritten,
        docWriteFailures,
        missingChecked,
        missingFound,
        lastSeq: changes.last_seq
      };

      // Ensure all changes are committed (for protocol compliance)
      if (this.abortControllerManager) {
        await this.abortControllerManager.track(`ensureFullCommit_${sessionId}`, async (controller) => {
          try {
            return await target.ensureFullCommit(controller);
          } catch (error) {
            // Log but don't fail replication if ensureFullCommit fails
            console.warn('ensureFullCommit failed (non-fatal):', error);
            return true; // Return success even if it fails
          }
        });
      } else {
        try {
          await target.ensureFullCommit(options.abortController);
        } catch (error) {
          // Log but don't fail replication if ensureFullCommit fails
          console.warn('ensureFullCommit failed (non-fatal):', error);
        }
      }

      // Save checkpoint with individual abort controller
      if (this.abortControllerManager) {
        await this.abortControllerManager.track(`saveCheckpoint_${sessionId}`, async (controller) => {
          return await this.saveCheckpoint(target, sourceUrl, targetUrl, sessionId, stats, startTime, new Date(), controller);
        });
      } else {
        await this.saveCheckpoint(target, sourceUrl, targetUrl, sessionId, stats, startTime, new Date(), options.abortController);
      }

      return stats;
    } catch (error) {
      // Check if this is an expected abort (when server is stopping)
      if (error instanceof Error && error.message.includes('aborted')) {
        console.log(`Replication aborted (expected): ${error.message}`);
        // Return empty stats for aborted replication
        return {
          docsRead: 0,
          docsWritten: 0,
          docWriteFailures: 0,
          missingChecked: 0,
          missingFound: 0,
          lastSeq: options.since || '0'
        };
      }
      
      throw new Error(`Replication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async replicateBatch(
    source: ReplicationTarget,
    target: ReplicationTarget,
    changes: ChangesResponse,
    options: {
      createTarget?: boolean;
      abortController?: AbortController;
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
        await target.createDatabase(options.abortController);
      }

      // Process each change
      for (const change of changes.results) {
        docsRead++;
        
        try {
          if (change.deleted) {
            // Handle document deletion
            const success = await target.deleteDocument(change.id, change.changes[0].rev, options.abortController);
            if (success) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          } else if (change.doc) {
            // Handle document creation/update
            const success = await target.putDocument(change.id, change.doc, options.abortController);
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
