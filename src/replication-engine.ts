import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
import { Database } from './database.js';
import { ReplicationTarget, ReplicationTargetFactory } from './replication-target.js';
import { ReplicationCoordinator, ReplicationStats } from './replication-coordinator.js';
import { AbortControllerManager } from './abort-controller-manager.js';

export interface ReplicationTask {
  id: string;
  sessionId: string;
  source: string;
  target: string;
  continuous: boolean;
  filter?: string;
  query_params?: Record<string, any>;
  doc_ids?: string[];
  since: string;
  create_target?: boolean;
  checkpoint_interval: number;
  batch_size: number;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startTime: Date;
  lastCheckpoint?: Date;
  docs_read?: number;
  docs_written?: number;
  doc_write_failures?: number;
  missing_checked?: number;
  missing_found?: number;
  error?: string;
}

export interface ReplicationResult {
  ok: boolean;
  session_id: string;
  source_last_seq: string;
  replication_id_version?: number;
  history?: {
    session_id: string;
    start_time: string;
    end_time: string;
    docs_read: number;
    docs_written: number;
    doc_write_failures: number;
    status: string;
  }[];
}

export class ReplicationEngine {
  private tasks: Map<string, ReplicationTask> = new Map();
  private activeTasks: Map<string, NodeJS.Timeout> = new Map();
  private taskCounter: number = 0;
  private getDatabaseFn?: (host: string, port: number, database: string) => Database | null;
  private createDatabaseFn?: (host: string, port: number, database: string) => void;
  private currentServerUuid?: string;
  private currentServerBaseUrl?: string;
  private coordinator: ReplicationCoordinator;
  private abortControllerManager: AbortControllerManager;

  constructor(abortControllerManager: AbortControllerManager) {
    this.abortControllerManager = abortControllerManager;
    this.coordinator = new ReplicationCoordinator(abortControllerManager);
  }

  /**
   * Start a replication task
   */
  async startReplication(
    source: string,
    target: string,
    options: {
      continuous?: boolean;
      filter?: string;
      query_params?: Record<string, any>;
      doc_ids?: string[];
      since?: string;
      create_target?: boolean;
      checkpoint_interval?: number;
      batch_size?: number;
    } = {}
  ): Promise<ReplicationResult> {
    const taskId = `repl_${++this.taskCounter}`;
    const sessionId = this.generateSessionId();

    const task: ReplicationTask = {
      id: taskId,
      sessionId: sessionId,
      source,
      target,
      continuous: options.continuous || false,
      filter: options.filter,
      query_params: options.query_params,
      doc_ids: options.doc_ids,
      since: options.since || '0',
      create_target: options.create_target || false,
      checkpoint_interval: options.checkpoint_interval || 5000, // Default 5 seconds
      batch_size: options.batch_size || 100, // Default 100 documents
      status: 'running',
      startTime: new Date(),
      docs_read: 0,
      docs_written: 0,
      doc_write_failures: 0,
      missing_checked: 0,
      missing_found: 0,
    };

    this.tasks.set(taskId, task);

    if (task.continuous) {
      // For continuous replication, start the process but don't wait
      this.performReplication(task, sessionId);
      
      return {
        ok: true,
        session_id: sessionId,
        source_last_seq: task.since,
      };
    } else {
      // For one-time replication, wait for completion
      await this.performReplication(task, sessionId);
      
      // Include statistics in the response for one-time replications
      return {
        ok: true,
        session_id: sessionId,
        source_last_seq: task.since,
        history: [{
          session_id: sessionId,
          start_time: task.startTime.toISOString(),
          end_time: new Date().toISOString(),
          docs_read: task.docs_read || 0,
          docs_written: task.docs_written || 0,
          doc_write_failures: task.doc_write_failures || 0,
          status: task.status
        }]
      };
    }
  }

  /**
   * Stop a replication task
   */
  stopReplication(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.status = 'cancelled';
      const timer = this.activeTasks.get(taskId);
      if (timer) {
        clearTimeout(timer);
        this.activeTasks.delete(taskId);
      }
    }
  }

  /**
   * Get all replication tasks
   */
  getTasks(): ReplicationTask[] {
    return Array.from(this.tasks.values());
  }

  /**
   * Get a specific replication task
   */
  getTask(taskId: string): ReplicationTask | null {
    return this.tasks.get(taskId) || null;
  }

  /**
   * Set database access functions for local database operations
   */
  setDatabaseAccess(
    getDatabaseFn: (host: string, port: number, database: string) => Database | null,
    createDatabaseFn: (host: string, port: number, database: string) => void,
    currentServerUuid?: string,
    currentServerBaseUrl?: string
  ): void {
    this.getDatabaseFn = getDatabaseFn;
    this.createDatabaseFn = createDatabaseFn;
    this.currentServerUuid = currentServerUuid;
    this.currentServerBaseUrl = currentServerBaseUrl;
  }




  private async performReplication(task: ReplicationTask, sessionId: string): Promise<void> {
    await this.abortControllerManager.track(`replication_${task.id}`, async (controller: AbortController) => {
      return await this.performReplicationInternal(task, sessionId, controller);
    });
  }

  private async performReplicationInternal(task: ReplicationTask, sessionId: string, abortController: AbortController): Promise<void> {
    try {
      console.log(`Starting replication: ${task.source} -> ${task.target}`);
      
      // If create_target is true and target is a simple database name, create it now
      if (task.create_target && !task.target.includes('://') && this.createDatabaseFn) {
        this.createDatabaseFn('localhost', 5984, task.target);
      }
      
      // Create replication targets using the factory (without abort controller for target creation)
      const sourceTarget = await ReplicationTargetFactory.create(task.source, this.getDatabaseFn, this.currentServerUuid, undefined, this.currentServerBaseUrl);
      const targetTarget = await ReplicationTargetFactory.create(task.target, this.getDatabaseFn, this.currentServerUuid, undefined, this.currentServerBaseUrl);

      // Perform the actual replication using the coordinator
             const result = await this.coordinator.replicate(sourceTarget, targetTarget, {
               since: task.since,
               batchSize: task.batch_size,
               createTarget: task.create_target,
               sessionId: task.sessionId,
               sourceUrl: task.source,
               targetUrl: task.target,
               abortController: abortController
             });

      console.log(`Replication completed: ${result.docsRead} read, ${result.docsWritten} written, ${result.docWriteFailures} failures`);

      // Update task statistics
      task.docs_read = (task.docs_read || 0) + result.docsRead;
      task.docs_written = (task.docs_written || 0) + result.docsWritten;
      task.doc_write_failures = (task.doc_write_failures || 0) + result.docWriteFailures;
      task.lastCheckpoint = new Date();

      // Update the since parameter to the latest sequence from the changes feed
      // For continuous replication, we need to track the last processed sequence
      if (result.lastSeq) {
        task.since = result.lastSeq;
      }

      if (task.continuous) {
        // For continuous replication, schedule the next replication
        const timer = setTimeout(() => {
          // Check if the task is still active before starting a new replication cycle
          if (this.tasks.has(task.id) && task.status === 'running') {
            this.performReplication(task, sessionId);
          }
        }, task.checkpoint_interval);
        
        // Don't keep the process alive if this is the only timer
        timer.unref();
        
        this.activeTasks.set(task.id, timer);
        task.status = 'running';
      } else {
        // For one-time replication, mark as completed
        task.status = 'completed';
      }
    } catch (error) {
      // Check if this is an expected abort (when server is stopping)
      if (error instanceof Error && error.message.includes('aborted')) {
        console.log(`Replication aborted (expected): ${error.message}`);
        task.status = 'cancelled';
        task.error = 'Replication cancelled';
        
        // Clear any pending timer for continuous replication
        const timer = this.activeTasks.get(task.id);
        if (timer) {
          clearTimeout(timer);
          this.activeTasks.delete(task.id);
        }
        
        // Don't throw for aborts - they're expected when server stops
        return;
      }
      
      console.error(`Replication failed: ${error}`);
      task.status = 'failed';
      task.error = error instanceof Error ? error.message : 'Unknown error';
      throw error; // Re-throw the error so it can be caught by the caller
    }
  }

  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Dispose of the replication engine and clean up resources
   */
  [Symbol.dispose](): void {
    // Stop all replication tasks
    for (const taskId of this.tasks.keys()) {
      this.stopReplication(taskId);
    }
    
    // Clear all active tasks (timers)
    for (const timer of this.activeTasks.values()) {
      clearTimeout(timer);
    }
    this.activeTasks.clear();
    
    // Clear all tasks
    this.tasks.clear();
  }
}