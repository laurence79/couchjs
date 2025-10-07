import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { ReplicationEngine } from '../replication-engine.js';

export class ReplicationController {
  constructor(
    private databaseManager: DatabaseManager,
    private replicationEngine: ReplicationEngine,
    private serverUuid: string
  ) {}

  apply(app: Application): void {
    // Replication endpoint
    app.post('/_replicate', this.handleReplication.bind(this));
    
    // Active tasks endpoint
    app.get('/_active_tasks', this.getActiveTasks.bind(this));
    
    // Stop replication endpoint
    app.post('/_replicate/:taskId/stop', this.stopReplication.bind(this));
    
    // Replicator database endpoints
    app.get('/_replicator', this.getReplicatorDocs.bind(this));
    app.post('/_replicator', this.createReplicatorDoc.bind(this));
    app.get('/_replicator/:docid', this.getReplicatorDoc.bind(this));
    app.put('/_replicator/:docid', this.updateReplicatorDoc.bind(this));
    app.delete('/_replicator/:docid', this.deleteReplicatorDoc.bind(this));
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
            this.replicationEngine.setDatabaseAccess(
              (host: string, port: number, database: string) => this.databaseManager.getDatabase(database) || null,
              (host: string, port: number, database: string) => this.databaseManager.createOrGetDatabase(database),
              this.serverUuid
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
            this.replicationEngine.setDatabaseAccess(
              (host: string, port: number, database: string) => this.databaseManager.getDatabase(database) || null,
              (host: string, port: number, database: string) => this.databaseManager.createOrGetDatabase(database),
              this.serverUuid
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
}
