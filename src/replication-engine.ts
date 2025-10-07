import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
import { InMemoryDatabase } from './database.js';

export interface ReplicationTask {
  id: string;
  source: string;
  target: string;
  continuous: boolean;
  filter?: string;
  query_params?: Record<string, any>;
  doc_ids?: string[];
  since?: string;
  create_target?: boolean;
  checkpoint_interval?: number;
  batch_size?: number;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startTime: Date;
  lastCheckpoint?: Date;
  error?: string;
}

export interface ReplicationResult {
  ok: boolean;
  session_id: string;
  source_last_seq: string;
  history: Array<{
    session_id: string;
    start_time: string;
    end_time: string;
    start_last_seq: string;
    end_last_seq: string;
    recorded_seq: string;
    missing_checked: number;
    missing_found: number;
    docs_read: number;
    docs_written: number;
    doc_write_failures: number;
  }>;
  docs_read?: number;
  docs_written?: number;
  doc_write_failures?: number;
  missing_checked?: number;
  missing_found?: number;
  error?: string;
}

export class ReplicationEngine {
  private tasks: Map<string, ReplicationTask> = new Map();
  private activeTasks: Map<string, NodeJS.Timeout> = new Map();
  private taskCounter: number = 0;
  private getDatabaseFn?: (host: string, port: number, database: string) => InMemoryDatabase | null;
  private createDatabaseFn?: (host: string, port: number, database: string) => void;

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
      source,
      target,
      continuous: options.continuous || false,
      filter: options.filter,
      query_params: options.query_params,
      doc_ids: options.doc_ids,
      since: options.since,
      create_target: options.create_target || false,
      checkpoint_interval: options.checkpoint_interval || 5000,
      batch_size: options.batch_size || 100,
      status: 'running',
      startTime: new Date()
    };

    this.tasks.set(taskId, task);

    // Start the replication process
    if (task.continuous) {
      // For continuous replication, run asynchronously
      this.performReplication(task, sessionId);
    } else {
      // For one-time replication, run synchronously and wait for completion
      await this.performReplication(task, sessionId);
    }

    return {
      ok: true,
      session_id: sessionId,
      source_last_seq: '0', // Will be updated during replication
      history: []
    };
  }

  /**
   * Stop a replication task
   */
  stopReplication(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) {
      return false;
    }

    task.status = 'stopped';
    
    // Clear any active timers
    const timer = this.activeTasks.get(taskId);
    if (timer) {
      clearTimeout(timer);
      this.activeTasks.delete(taskId);
    }

    return true;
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
   * Set database access functions
   */
  setDatabaseAccess(
    getDatabaseFn: (host: string, port: number, database: string) => InMemoryDatabase | null,
    createDatabaseFn: (host: string, port: number, database: string) => void
  ): void {
    this.getDatabaseFn = getDatabaseFn;
    this.createDatabaseFn = createDatabaseFn;
  }

  /**
   * Clear all replication tasks
   */
  clear(): void {
    // Stop all active tasks
    for (const taskId of this.tasks.keys()) {
      this.stopReplication(taskId);
    }
    this.tasks.clear();
  }

  /**
   * Dispose of all resources
   */
  dispose(): void {
    this.clear();
  }

  private async performReplication(task: ReplicationTask, sessionId: string): Promise<void> {
    try {
      console.log(`Starting replication: ${task.source} -> ${task.target}`);
      
      // Parse source and target URLs
      const sourceInfo = this.parseDatabaseUrl(task.source);
      const targetInfo = this.parseDatabaseUrl(task.target);

      // Get source and target databases (may be null for remote databases)
      const sourceDb = this.getDatabase(sourceInfo.host, sourceInfo.port, sourceInfo.database);
      const targetDb = this.getDatabase(targetInfo.host, targetInfo.port, targetInfo.database);

      // Handle target database creation for local databases only
      let finalTargetDb = targetDb;
      if (!targetDb && (targetInfo.host === 'localhost' || targetInfo.host === '127.0.0.1')) {
        // Check if this is a different server instance (different port)
        const isDifferentServer = sourceInfo.port !== targetInfo.port;
        
        if (isDifferentServer) {
          // This is cross-instance replication, targetDb should be null
          finalTargetDb = null;
        } else if (task.create_target) {
          // Create target database if it doesn't exist (same server instance)
          this.createDatabase(targetInfo.host, targetInfo.port, targetInfo.database);
          finalTargetDb = this.getDatabase(targetInfo.host, targetInfo.port, targetInfo.database);
          if (!finalTargetDb) {
            throw new Error(`Failed to create target database: ${task.target}`);
          }
        } else {
          throw new Error(`Target database not found: ${task.target}`);
        }
      }
      // For remote databases, finalTargetDb will be null, which is expected for cross-instance replication

      // Perform the actual replication
      const result = await this.replicateDatabases(sourceDb, finalTargetDb, task, sessionId);
      console.log(`Replication completed: ${result.docsRead} read, ${result.docsWritten} written, ${result.docWriteFailures} failures`);

      // Update task status
      task.status = 'completed';
      task.lastCheckpoint = new Date();

      // If continuous, schedule the next replication
      if (task.continuous && task.status === 'completed') {
        const timer = setTimeout(() => {
          this.performReplication(task, sessionId);
        }, task.checkpoint_interval);
        
        this.activeTasks.set(task.id, timer);
        task.status = 'running';
      }
    } catch (error) {
      console.error(`Replication failed: ${error}`);
      task.status = 'failed';
      task.error = error instanceof Error ? error.message : 'Unknown error';
      throw error; // Re-throw the error so it can be caught by the caller
    }
  }

  private async replicateDatabases(
    sourceDb: InMemoryDatabase | null, 
    targetDb: InMemoryDatabase | null, 
    task: ReplicationTask, 
    sessionId: string
  ): Promise<{ docsRead: number; docsWritten: number; docWriteFailures: number }> {
    const sourceInfo = this.parseDatabaseUrl(task.source);
    const targetInfo = this.parseDatabaseUrl(task.target);

    // Determine replication type based on whether databases are local or remote
    if (sourceDb && targetDb) {
      // Both databases are local - use direct replication
      return this.replicateLocalDatabases(sourceDb, targetDb, task, sessionId);
    } else if (sourceDb && !targetDb) {
      // Source is local, target is remote
      return this.replicateToRemoteDatabase(sourceDb, task.target, task);
    } else if (!sourceDb && targetDb) {
      // Source is remote, target is local
      return this.replicateFromRemoteDatabase(task.source, targetDb, task);
    } else {
      // Both are remote - not supported in this implementation
      throw new Error('Replication between two remote databases is not supported');
    }
  }

  private async replicateLocalDatabases(
    sourceDb: InMemoryDatabase, 
    targetDb: InMemoryDatabase, 
    task: ReplicationTask, 
    sessionId: string
  ): Promise<{ docsRead: number; docsWritten: number; docWriteFailures: number }> {
    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;

    // Get changes from source since the last checkpoint
    const sinceSeq = task.since || '0';
    const changes = sourceDb.changes({ 
      since: sinceSeq, 
      limit: task.batch_size || 100,
      include_docs: true 
    });

    // Process each change
    for (const change of changes.results) {
      docsRead++;
      
      try {
        if (change.deleted) {
          // Handle document deletion
          const deleteResult = targetDb.deleteDocument(change.id, change.changes[0].rev);
          if (deleteResult.ok) {
            docsWritten++;
          } else {
            docWriteFailures++;
          }
        } else if (change.doc) {
          // Handle document creation/update using replication method
          const replicateResult = targetDb.replicateDocument(change.doc);
          if (replicateResult.ok) {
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

    return { docsRead, docsWritten, docWriteFailures };
  }

  private parseDatabaseUrl(url: string): { host: string; port: number; database: string } {
    try {
      const urlObj = new URL(url);
      return {
        host: urlObj.hostname,
        port: parseInt(urlObj.port) || 5984,
        database: urlObj.pathname.substring(1) // Remove leading slash
      };
    } catch (error) {
      throw new Error(`Invalid database URL: ${url}`);
    }
  }

  private getDatabase(host: string, port: number, database: string): InMemoryDatabase | null {
    if (this.getDatabaseFn) {
      return this.getDatabaseFn(host, port, database);
    }
    return null;
  }

  private createDatabase(host: string, port: number, database: string): void {
    if (this.createDatabaseFn) {
      this.createDatabaseFn(host, port, database);
    }
  }

  private async fetchRemoteChanges(url: string, since: string, limit: number): Promise<any> {
    const changesUrl = `${url}/_changes?since=${since}&limit=${limit}&include_docs=true`;
    const response = await fetch(changesUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch changes from ${url}: ${response.status}`);
    }
    return response.json();
  }

  private async fetchRemoteDocument(url: string, docId: string): Promise<any> {
    const docUrl = `${url}/${docId}`;
    const response = await fetch(docUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch document ${docId} from ${url}: ${response.status}`);
    }
    return response.json();
  }

  private async replicateToRemoteDatabase(sourceDb: InMemoryDatabase, targetUrl: string, task: ReplicationTask): Promise<{ docsRead: number; docsWritten: number; docWriteFailures: number }> {
    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;

    // Get changes from source since the last checkpoint
    const sinceSeq = task.since || '0';
    const changes = sourceDb.changes({ 
      since: sinceSeq, 
      limit: task.batch_size || 100,
      include_docs: true 
    });

    // Process each change
    for (const change of changes.results) {
      docsRead++;
      
      try {
        if (change.deleted) {
          // Handle document deletion
          const deleteUrl = `${targetUrl}/${change.id}?rev=${change.changes[0].rev}`;
          const deleteResponse = await fetch(deleteUrl, { method: 'DELETE' });
          if (deleteResponse.ok) {
            docsWritten++;
          } else {
            docWriteFailures++;
          }
        } else if (change.doc) {
          // Handle document creation/update
          const docUrl = `${targetUrl}/${change.id}`;
          const putResponse = await fetch(docUrl, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(change.doc)
          });
          if (putResponse.ok) {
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

    return { docsRead, docsWritten, docWriteFailures };
  }

  private async replicateFromRemoteDatabase(sourceUrl: string, targetDb: InMemoryDatabase, task: ReplicationTask): Promise<{ docsRead: number; docsWritten: number; docWriteFailures: number }> {
    let docsRead = 0;
    let docsWritten = 0;
    let docWriteFailures = 0;

    try {
      // Get changes from remote source
      const sinceSeq = task.since || '0';
      const changes = await this.fetchRemoteChanges(sourceUrl, sinceSeq, task.batch_size || 100);

      // Process each change
      for (const change of changes.results) {
        docsRead++;
        
        try {
          if (change.deleted) {
            // Handle document deletion
            const deleteResult = targetDb.deleteDocument(change.id, change.changes[0].rev);
            if (deleteResult.ok) {
              docsWritten++;
            } else {
              docWriteFailures++;
            }
          } else if (change.doc) {
            // Handle document creation/update using replication method
            const replicateResult = targetDb.replicateDocument(change.doc);
            if (replicateResult.ok) {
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
    } catch (error) {
      throw new Error(`Failed to replicate from remote database: ${error}`);
    }

    return { docsRead, docsWritten, docWriteFailures };
  }

  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
