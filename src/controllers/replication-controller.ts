import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { ReplicationEngine } from '../replication-engine.js';
import { AbortControllerManager } from '../abort-controller-manager.js';

export class ReplicationController {
  private replicationEngine: ReplicationEngine;
  private abortControllerManager: AbortControllerManager;
  private serverPort?: number;

  constructor(
    private databaseManager: DatabaseManager,
    private serverUuid: string,
    serverPort?: number
  ) {
    this.serverPort = serverPort;
    // Own and manage the abort controller manager and replication engine
    this.abortControllerManager = new AbortControllerManager();
    this.replicationEngine = new ReplicationEngine(this.abortControllerManager);
  }

  apply(app: Application): void {
    // Replication endpoint - use JSON parser
    app.post('/_replicate', express.json(), this.handleReplication.bind(this));
    
    // Active tasks endpoint
    app.get('/_active_tasks', this.getActiveTasks.bind(this));
    
    // Stop replication endpoint - use JSON parser
    app.post('/_replicate/:taskId/stop', express.json(), this.stopReplication.bind(this));
    
    // Replicator database endpoints - use JSON parser
    app.get('/_replicator', this.getReplicatorDocs.bind(this));
    app.post('/_replicator', express.json(), this.createReplicatorDoc.bind(this));
    app.get('/_replicator/:docid', this.getReplicatorDoc.bind(this));
    app.put('/_replicator/:docid', express.json(), this.updateReplicatorDoc.bind(this));
    app.delete('/_replicator/:docid', this.deleteReplicatorDoc.bind(this));
    
    // Scheduler endpoints
    app.get('/_scheduler/jobs', this.getSchedulerJobs.bind(this));
    app.get('/_scheduler/docs', this.getSchedulerDocs.bind(this));
  }

  async handleReplication(req: Request, res: Response): Promise<void> {
    try {
      const { source, target, continuous, filter, query_params, doc_ids, since, create_target, checkpoint_interval, batch_size } = req.body;

      if (!source || !target) {
        res.status(400).json({
          error: 'bad_request',
          reason: 'source and target are required'
        });
        return;
      }

            // Set up database access for replication engine
            const baseUrl = this.serverPort ? `http://localhost:${this.serverPort}` : undefined;
            this.replicationEngine.setDatabaseAccess(
              (host: string, port: number, database: string) => this.databaseManager.getDatabase(database) || null,
              (host: string, port: number, database: string) => this.databaseManager.createOrGetDatabase(database),
              this.serverUuid,
              baseUrl
            );

      // Start replication
      const result = await this.replicationEngine.startReplication(source, target, {
        continuous,
        filter,
        query_params,
        doc_ids,
        since,
        create_target,
        checkpoint_interval,
        batch_size
      });

      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: 'internal_server_error',
        reason: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  getActiveTasks(req: Request, res: Response): void {
    try {
      const tasks = this.replicationEngine.getTasks();
      const activeTasks = tasks
        .filter(task => task.status === 'running')
        .map(task => ({
          type: 'replication',
          task_id: task.id,
          source: task.source,
          target: task.target,
          continuous: task.continuous,
          start_time: task.startTime.toISOString(),
          last_checkpoint: task.lastCheckpoint?.toISOString(),
          status: task.status,
          error: task.error
        }));

      res.json(activeTasks);
    } catch (error) {
      res.status(500).json({
        error: 'internal_server_error',
        reason: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  stopReplication(req: Request, res: Response): void {
    try {
      const taskId = req.params.taskId;
      
      if (!taskId) {
        res.status(400).json({
          error: 'bad_request',
          reason: 'taskId is required'
        });
        return;
      }

      this.replicationEngine.stopReplication(taskId);
      
      res.json({
        ok: true,
        task_id: taskId,
        status: 'stopped'
      });
    } catch (error) {
      res.status(500).json({
        error: 'internal_server_error',
        reason: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  initializeReplicatorDatabase(): void {
        // Create the _replicator database if it doesn't exist
        if (!this.databaseManager.hasDatabase('_replicator')) {
            this.databaseManager.createDatabase('_replicator');
        }
  }

  getReplicatorDocs(req: Request, res: Response): void {
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const docs = replicatorDb.getAllDocuments();
    res.json({
      total_rows: docs.length,
      offset: 0,
      rows: docs.map(doc => ({
        id: doc._id,
        key: doc._id,
        value: { rev: doc._rev }
      }))
    });
  }

  createReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const doc = req.body;
    
    // Validate required fields
    if (!doc.source || !doc.target) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'source and target are required'
      });
      return;
    }

    // Generate ID if not provided
    if (!doc._id) {
      doc._id = `repl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    const result = replicatorDb.createDocument(doc, doc._id);
    
    if (result.ok) {
      // Start replication based on the document
      this.startReplicationFromDoc(doc);
      res.status(201).json(result);
    } else {
      res.status(400).json(result);
    }
  }

  getReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const docId = req.params.docid;
    const doc = replicatorDb.getDocument(docId);
    
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(doc);
  }

  updateReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const docId = req.params.docid;
    const doc = req.body;
    const rev = req.query.rev as string;

    // Check if this is a cancellation
    if (doc.cancel === true) {
      // Stop any running replication for this document
      this.stopReplicationByDocId(docId);
      
      // Update the document to mark it as cancelled
      const result = replicatorDb.updateDocument(docId, { ...doc, _id: docId }, rev);
      if (result.ok) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
      return;
    }

    // Validate required fields
    if (!doc.source || !doc.target) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'source and target are required'
      });
      return;
    }

    const result = replicatorDb.updateDocument(docId, { ...doc, _id: docId }, rev);
    
    if (result.ok) {
      // Restart replication with updated configuration
      this.stopReplicationByDocId(docId);
      this.startReplicationFromDoc(doc);
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  deleteReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const docId = req.params.docid;
    const rev = req.query.rev as string;

    // Stop any running replication for this document
    this.stopReplicationByDocId(docId);

    const result = replicatorDb.deleteDocument(docId, rev);
    
    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  private startReplicationFromDoc(doc: any): void {
            // Set up database access for replication engine
            const baseUrl = this.serverPort ? `http://localhost:${this.serverPort}` : undefined;
            this.replicationEngine.setDatabaseAccess(
              (host: string, port: number, database: string) => this.databaseManager.getDatabase(database) || null,
              (host: string, port: number, database: string) => this.databaseManager.createOrGetDatabase(database),
              this.serverUuid,
              baseUrl
            );

    // Start replication using the existing replication engine
    this.replicationEngine.startReplication(
      doc.source,
      doc.target,
      {
        continuous: doc.continuous || false,
        filter: doc.filter,
        query_params: doc.query_params,
        doc_ids: doc.doc_ids,
        since: doc.since,
        create_target: doc.create_target,
        checkpoint_interval: doc.checkpoint_interval,
        batch_size: doc.batch_size
      }
    ).catch(error => {
      console.error(`Failed to start replication from document ${doc._id}:`, error);
    });
  }

  private stopReplicationByDocId(docId: string): void {
    // Find and stop replication tasks that match this document ID
    const tasks = this.replicationEngine.getTasks();
    for (const task of tasks) {
      if (task.id === docId || task.id.includes(docId)) {
        this.replicationEngine.stopReplication(task.id);
      }
    }
  }

  getSchedulerJobs(req: Request, res: Response): void {
    // Return information about scheduled replication jobs
    const tasks = this.replicationEngine.getTasks();
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    
    const jobs = tasks.map(task => {
      // Try to find the corresponding replicator document
      let docId = task.id;
      if (replicatorDb) {
        const docs = replicatorDb.getAllDocuments();
        const matchingDoc = docs.find(doc => 
          doc.source === task.source && doc.target === task.target
        );
        if (matchingDoc && matchingDoc._id) {
          docId = matchingDoc._id;
        }
      }
      
      return {
        database: '_replicator',
        doc_id: docId,
        id: task.id,
        node: 'couchjs@localhost',
        pid: process.pid,
        source: task.source,
        target: task.target,
        continuous: task.continuous,
        status: task.status,
        start_time: task.startTime.toISOString(),
        last_updated: task.lastCheckpoint?.toISOString() || task.startTime.toISOString(),
        info: {
          docs_read: task.docs_read || 0,
          docs_written: task.docs_written || 0,
          doc_write_failures: task.doc_write_failures || 0,
          missing_checked: task.missing_checked || 0,
          missing_found: task.missing_found || 0,
          checkpoint_interval: task.checkpoint_interval,
          batch_size: task.batch_size
        }
      };
    });

    res.json({
      total_rows: jobs.length,
      jobs: jobs
    });
  }

  getSchedulerDocs(req: Request, res: Response): void {
    // Return information about replication documents and their states
    const replicatorDb = this.databaseManager.getDatabase('_replicator');
    if (!replicatorDb) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database _replicator does not exist'
      });
      return;
    }

    const tasks = this.replicationEngine.getTasks();
    const docs = replicatorDb.getAllDocuments();
    
    const schedulerDocs = docs.map(doc => {
      const task = tasks.find(t => t.id === doc._id || (doc._id && t.id.includes(doc._id)));
      
      return {
        database: '_replicator',
        doc_id: doc._id,
        id: doc._id,
        node: 'couchjs@localhost',
        pid: process.pid,
        source: doc.source,
        target: doc.target,
        continuous: doc.continuous || false,
        status: task ? task.status : 'not_running',
        start_time: task ? task.startTime.toISOString() : null,
        last_updated: task ? (task.lastCheckpoint?.toISOString() || task.startTime.toISOString()) : null,
        info: task ? {
          docs_read: task.docs_read || 0,
          docs_written: task.docs_written || 0,
          doc_write_failures: task.doc_write_failures || 0,
          missing_checked: task.missing_checked || 0,
          missing_found: task.missing_found || 0,
          checkpoint_interval: task.checkpoint_interval,
          batch_size: task.batch_size
        } : null,
        error: task?.error || null
      };
    });

    res.json({
      total_rows: schedulerDocs.length,
      docs: schedulerDocs
    });
  }

  /**
   * Async disposal method that cleans up the abort controller manager and replication engine
   * This implements Symbol.asyncDispose for automatic cleanup
   */
  async [Symbol.asyncDispose](): Promise<void> {
    await this.abortControllerManager[Symbol.asyncDispose]();
    this.replicationEngine[Symbol.dispose]();
  }
}
