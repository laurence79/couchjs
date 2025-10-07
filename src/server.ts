import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { InMemoryDatabase } from './database.js';
import { CouchDocument, CouchResponse, CouchServerInfo, DatabaseOptions, ChangesOptions, DesignDocument, ViewOptions } from './types.js';
import { ReplicationEngine } from './replication-engine.js';
import { AbortControllerManager } from './abort-controller-manager.js';

export class CouchDBServer {
  private app: express.Application;
  private databases: Map<string, InMemoryDatabase> = new Map();
  private server: any;
  private port: number;
  private activeConnections: Set<{ req: Request; res: Response; timers: NodeJS.Timeout[] }> = new Set();
  private replicationEngine: ReplicationEngine = new ReplicationEngine();
  private abortControllerManager: AbortControllerManager = new AbortControllerManager();
  private startTime?: Date;
  private serverUuid: string;

  constructor(port: number = 5984) {
    this.port = port;
    this.serverUuid = uuidv4();
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
    this.initializeReplicatorDatabase();
    
    // Set up abort controller manager for replication engine
    this.replicationEngine.setAbortControllerManager(this.abortControllerManager);
  }

  private setupMiddleware(): void {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    
    // Disable Express's automatic ETag generation
    this.app.set('etag', false);
    
    // Add CouchDB-like headers
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Server', 'CouchDB/3.2.2 (Erlang OTP/25)');
      res.setHeader('Date', new Date().toUTCString());
      next();
    });

  }

  private setupRoutes(): void {
    // Server info
    this.app.get('/', this.getServerInfo.bind(this));
    
    // Non-CouchDB utility endpoints (must come before parameterized routes)
    this.app.post('/_reset', this.resetServer.bind(this));
    
    // Replication endpoint
    this.app.post('/_replicate', this.handleReplication.bind(this));
    
    // Active tasks endpoint
    this.app.get('/_active_tasks', this.getActiveTasks.bind(this));
    
    // Stop replication endpoint
    this.app.post('/_replicate/:taskId/stop', this.stopReplication.bind(this));
    
    // Replicator database endpoints
    this.app.get('/_replicator', this.getReplicatorDocs.bind(this));
    this.app.post('/_replicator', this.createReplicatorDoc.bind(this));
    this.app.get('/_replicator/:docid', this.getReplicatorDoc.bind(this));
    this.app.put('/_replicator/:docid', this.updateReplicatorDoc.bind(this));
    this.app.delete('/_replicator/:docid', this.deleteReplicatorDoc.bind(this));
    
    // Scheduler endpoints
    this.app.get('/_scheduler/jobs', this.getSchedulerJobs.bind(this));
    this.app.get('/_scheduler/docs', this.getSchedulerDocs.bind(this));
    
    // Local document endpoints
    this.app.get('/:db/_local/:docid', this.getLocalDocument.bind(this));
    this.app.put('/:db/_local/:docid', this.createOrUpdateLocalDocument.bind(this));
    this.app.delete('/:db/_local/:docid', this.deleteLocalDocument.bind(this));
    
    // Database maintenance endpoints
    this.app.post('/:db/_ensure_full_commit', this.ensureFullCommit.bind(this));
    
    // Database operations
    this.app.get('/_all_dbs', this.getAllDatabases.bind(this));
    this.app.put('/:db', this.createDatabase.bind(this));
    this.app.get('/:db', this.getDatabaseInfo.bind(this));
    this.app.delete('/:db', this.deleteDatabase.bind(this));
    
    // Document operations
    this.app.get('/:db/_all_docs', this.getAllDocs.bind(this));
    this.app.get('/:db/_changes', this.getChanges.bind(this));
    this.app.post('/:db/_bulk_docs', this.bulkDocs.bind(this));
    this.app.head('/:db/:docid', this.headDocument.bind(this));
    this.app.get('/:db/:docid', this.getDocument.bind(this));
    this.app.put('/:db/:docid', this.createOrUpdateDocument.bind(this));
    this.app.delete('/:db/:docid', this.deleteDocument.bind(this));
    this.app.copy('/:db/:docid', this.copyDocument.bind(this));
    this.app.post('/:db', this.createDocument.bind(this));
    
    // Design document operations
    this.app.get('/:db/_design/:ddoc', this.getDesignDocument.bind(this));
    this.app.put('/:db/_design/:ddoc', this.createOrUpdateDesignDocument.bind(this));
    this.app.delete('/:db/_design/:ddoc', this.deleteDesignDocument.bind(this));
    
    // View operations
    this.app.get('/:db/_design/:ddoc/_view/:view', this.queryView.bind(this));
    
    // Error handling
    this.app.use(this.errorHandler.bind(this));
  }

  private getServerInfo(req: Request, res: Response): void {
    const info: CouchServerInfo = {
      couchdb: 'Welcome',
      version: '3.2.2',
      git_sha: 'c298091a4',
      uuid: this.serverUuid,
      features: ['access-ready', 'partitioned', 'pluggable-storage-engines', 'reshard', 'scheduler'],
      vendor: {
        name: 'The Apache Software Foundation'
      }
    };
    res.json(info);
  }

  private getAllDatabases(req: Request, res: Response): void {
    const dbNames = Array.from(this.databases.keys());
    res.json(dbNames);
  }

  private createDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    if (this.databases.has(dbName)) {
      res.status(412).json({
        error: 'file_exists',
        reason: 'The database could not be created, the file already exists.'
      });
      return;
    }

    this.databases.set(dbName, new InMemoryDatabase(dbName));
    res.status(201).json({ ok: true });
  }

  private getDatabaseInfo(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    res.json(database.getInfo());
  }

  private deleteDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    if (!this.databases.has(dbName)) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    this.databases.delete(dbName);
    res.json({ ok: true });
  }

  private getAllDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      startkey: req.query.startkey,
      endkey: req.query.endkey,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      key: req.query.key,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined
    };

    res.json(database.allDocs(options));
  }

  private getChanges(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options: ChangesOptions = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      since: req.query.since as string,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      feed: (req.query.feed as any) || 'normal',
      timeout: req.query.timeout ? parseInt(req.query.timeout as string) : undefined,
      heartbeat: req.query.heartbeat ? parseInt(req.query.heartbeat as string) : undefined,
      filter: req.query.filter as string,
      doc_ids: req.query.doc_ids ? JSON.parse(req.query.doc_ids as string) : undefined,
      conflicts: req.query.conflicts === 'true',
      style: (req.query.style as any) || 'main_only'
    };

    // Handle different feed types
    if (options.feed === 'longpoll') {
      this.handleLongPollChanges(database, options, req, res);
    } else if (options.feed === 'continuous') {
      this.handleContinuousChanges(database, options, req, res);
    } else if (options.feed === 'eventsource') {
      this.handleEventSourceChanges(database, options, req, res);
    } else {
      // Normal feed - immediate response
      res.json(database.changes(options));
    }
  }

  private handleLongPollChanges(database: InMemoryDatabase, options: ChangesOptions, req: Request, res: Response): void {
    const timeout = options.timeout || 60000; // Default 60 seconds
    const startTime = Date.now();
    const timers: NodeJS.Timeout[] = [];
    
    const connection = { req, res, timers };
    this.activeConnections.add(connection);
    
    const checkForChanges = () => {
      const result = database.changes(options);
      
      // If we have changes or timeout reached, return immediately
      if (result.results.length > 0 || (Date.now() - startTime) >= timeout) {
        this.cleanupConnection(connection);
        res.json(result);
        return;
      }
      
      // No changes yet, check again in 100ms
      const timer = setTimeout(checkForChanges, 100);
      timer.unref(); // Don't keep process alive
      timers.push(timer);
    };
    
    // Clean up on connection close
    req.on('close', () => {
      this.cleanupConnection(connection);
    });
    
    // Start checking for changes
    checkForChanges();
  }

  private handleContinuousChanges(database: InMemoryDatabase, options: ChangesOptions, req: Request, res: Response): void {
    // Set headers for streaming
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    
    const changesFeed = database.getChangesFeed();
    const subscription = changesFeed.subscribe({
      ...options,
      heartbeat: options.heartbeat || 30000,
      timeout: options.timeout || 0 // No timeout for continuous
    });
    
    const connection = { req, res, timers: [] };
    this.activeConnections.add(connection);
    
    // Handle heartbeat events
    subscription.emitter.on('heartbeat', () => {
      res.write('\n');
    });
    
    // Handle change events
    subscription.emitter.on('change', (change: any) => {
      const result = {
        results: [change],
        last_seq: change.seq
      };
      res.write(JSON.stringify(result) + '\n');
    });
    
    // Handle timeout events
    subscription.emitter.on('timeout', () => {
      res.end();
    });
    
    // Clean up on connection close
    req.on('close', () => {
      changesFeed.unsubscribe(subscription.id);
      this.cleanupConnection(connection);
    });
  }

  private handleEventSourceChanges(database: InMemoryDatabase, options: ChangesOptions, req: Request, res: Response): void {
    // Set headers for Server-Sent Events
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Cache-Control');
    
    const changesFeed = database.getChangesFeed();
    const subscription = changesFeed.subscribe({
      ...options,
      heartbeat: options.heartbeat || 30000,
      timeout: options.timeout || 0 // No timeout for eventsource
    });
    
    const connection = { req, res, timers: [] };
    this.activeConnections.add(connection);
    
    // Handle heartbeat events
    subscription.emitter.on('heartbeat', () => {
      res.write('data: {"heartbeat": true}\n\n');
    });
    
    // Handle change events
    subscription.emitter.on('change', (change: any) => {
      const result = {
        results: [change],
        last_seq: change.seq
      };
      res.write(`data: ${JSON.stringify(result)}\n\n`);
    });
    
    // Handle timeout events
    subscription.emitter.on('timeout', () => {
      res.end();
    });
    
    // Clean up on connection close
    req.on('close', () => {
      changesFeed.unsubscribe(subscription.id);
      this.cleanupConnection(connection);
    });
  }

  private bulkDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const { docs } = req.body;
    if (!Array.isArray(docs)) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Request body must be a JSON object with a "docs" property containing an array of documents'
      });
      return;
    }

    const result = database.bulkDocs(docs);
    res.json(result);
  }

  private getDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc = database.getDocument(docId);
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(doc);
  }

  private headDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc = database.getDocument(docId);
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    // Set the same headers as GET but don't send the body
    res.set('Content-Type', 'application/json');
    res.set('ETag', `"${doc._rev}"`);
    res.status(200).end();
  }

  private createOrUpdateDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc: CouchDocument = req.body;
    const rev = req.query.rev as string;

    // Check if document exists
    const existingDoc = database.getDocument(docId);
    let result: CouchResponse;

    if (existingDoc) {
      // Document exists, update it
      result = database.updateDocument(docId, doc, rev);
    } else {
      // Document doesn't exist, create it
      result = database.createDocument(doc, docId);
    }
    
    if (result.ok) {
      res.status(201).json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  private deleteDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const rev = req.query.rev as string;
    const result = database.deleteDocument(docId, rev);
    
    if (result.ok) {
      res.json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  private copyDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const sourceDocId = req.params.docid;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Get the destination document ID from the Destination header
    const destination = req.headers.destination as string;
    if (!destination) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Destination header is required'
      });
      return;
    }

    // Parse the destination to extract the target document ID
    // Format can be: "target_doc_id" or "target_doc_id?rev=revision"
    const [targetDocId, queryString] = destination.split('?');
    const targetRev = queryString ? new URLSearchParams(queryString).get('rev') : undefined;

    try {
      // Get the source document
      const sourceDoc = database.getDocument(sourceDocId);
      if (!sourceDoc) {
        res.status(404).json({
          error: 'not_found',
          reason: 'missing'
        });
        return;
      }

      // Create a copy of the document with the new ID
      const copiedDoc = { ...sourceDoc };
      delete copiedDoc._id;
      delete copiedDoc._rev;

      // If target revision is specified, it's an update operation
      if (targetRev) {
        const result = database.updateDocument(targetDocId, copiedDoc, targetRev);
        if (result.ok) {
          res.set('Location', `/${dbName}/${targetDocId}`);
          res.status(201).json(result);
        } else {
          const status = result.error === 'not_found' ? 404 : 
                        result.error === 'conflict' ? 409 : 500;
          res.status(status).json(result);
        }
      } else {
        // Create new document
        const result = database.createDocument(copiedDoc, targetDocId);
        if (result.ok) {
          res.set('Location', `/${dbName}/${targetDocId}`);
          res.status(201).json(result);
        } else {
          const status = result.error === 'conflict' ? 409 : 500;
          res.status(status).json(result);
        }
      }
    } catch (error: any) {
      res.status(400).json({
        error: 'bad_request',
        reason: error.message
      });
    }
  }

  private createDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc: CouchDocument = req.body;
    const result = database.createDocument(doc);
    
    if (result.ok) {
      res.status(201).json(result);
    } else {
      const status = result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  private getDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const designDoc = database.getDesignDocument(ddocId);
    if (!designDoc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(designDoc);
  }

  private createOrUpdateDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const designDoc: DesignDocument = {
      ...req.body,
      _id: ddocId,
      language: req.body.language || 'javascript'
    };

    // Check if design document exists
    const existing = database.getDesignDocument(ddocId);
    let result: CouchResponse;

    if (existing) {
      // Update existing
      result = database.updateDesignDocument(ddocId, designDoc, req.query.rev as string);
    } else {
      // Create new
      result = database.createDesignDocument(designDoc);
    }

    if (result.ok) {
      res.status(201).json(result);
    } else {
      res.status(400).json(result);
    }
  }

  private deleteDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const result = database.deleteDesignDocument(ddocId, req.query.rev as string);
    
    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  private queryView(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const viewName = req.params.view;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options: ViewOptions = {
      key: req.query.key ? JSON.parse(req.query.key as string) : undefined,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined,
      startkey: req.query.startkey ? JSON.parse(req.query.startkey as string) : undefined,
      endkey: req.query.endkey ? JSON.parse(req.query.endkey as string) : undefined,
      startkey_docid: req.query.startkey_docid as string,
      endkey_docid: req.query.endkey_docid as string,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      descending: req.query.descending === 'true',
      include_docs: req.query.include_docs === 'true',
      reduce: req.query.reduce !== 'false',
      group: req.query.group === 'true',
      group_level: req.query.group_level ? parseInt(req.query.group_level as string) : undefined,
      stale: req.query.stale as any,
      update_seq: req.query.update_seq === 'true'
    };

    try {
      const result = database.queryView(ddocId, viewName, options);
      res.json(result);
    } catch (error: any) {
      res.status(404).json({
        error: 'not_found',
        reason: error.message
      });
    }
  }

  private resetServer(req: Request, res: Response): void {
    this.clearAllDatabases();
    res.json({ 
      ok: true, 
      message: 'Server reset successfully',
      timestamp: new Date().toISOString()
    });
  }

  private async handleReplication(req: Request, res: Response): Promise<void> {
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
        (host: string, port: number, database: string) => this.getDatabase(database) || null,
        (host: string, port: number, database: string) => this.createDatabaseInternal(database),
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

  private getActiveTasks(req: Request, res: Response): void {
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

  private stopReplication(req: Request, res: Response): void {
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

  private initializeReplicatorDatabase(): void {
    // Create the _replicator database if it doesn't exist
    if (!this.databases.has('_replicator')) {
      const replicatorDb = new InMemoryDatabase('_replicator');
      this.databases.set('_replicator', replicatorDb);
    }
  }

  private getReplicatorDocs(req: Request, res: Response): void {
    const replicatorDb = this.databases.get('_replicator');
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

  private createReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databases.get('_replicator');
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

  private getReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databases.get('_replicator');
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

  private updateReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databases.get('_replicator');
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

  private deleteReplicatorDoc(req: Request, res: Response): void {
    const replicatorDb = this.databases.get('_replicator');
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
      (host: string, port: number, database: string) => this.getDatabase(database) || null,
      (host: string, port: number, database: string) => this.createDatabaseInternal(database),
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

  private getSchedulerJobs(req: Request, res: Response): void {
    // Return information about scheduled replication jobs
    const tasks = this.replicationEngine.getTasks();
    const replicatorDb = this.databases.get('_replicator');
    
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

  private getLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    
    const database = this.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    const doc = database.getDocument(docId);
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(doc);
  }

  private createOrUpdateLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    const doc = req.body;
    const rev = req.query.rev as string;

    const database = this.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    // Check if document exists
    const existingDoc = database.getDocument(docId);
    
    let result;
    if (existingDoc) {
      // Update existing document
      result = database.updateDocument(docId, { ...doc, _id: docId }, rev);
    } else {
      // Create new document
      result = database.createDocument({ ...doc, _id: docId }, docId);
    }

    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  private ensureFullCommit(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    const database = this.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    // For in-memory storage, all changes are already "committed"
    // This is a no-op but we return the expected response format
    res.json({
      instance_start_time: this.startTime?.toISOString() || new Date().toISOString(),
      ok: true
    });
  }

  private deleteLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    const rev = req.query.rev as string;

    const database = this.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    const result = database.deleteDocument(docId, rev);
    
    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  private getSchedulerDocs(req: Request, res: Response): void {
    // Return information about replication documents and their states
    const replicatorDb = this.databases.get('_replicator');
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

  private errorHandler(err: any, req: Request, res: Response, next: NextFunction): void {
    console.error('Error:', err);
    res.status(500).json({
      error: 'internal_server_error',
      reason: 'Internal server error'
    });
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.startTime = new Date();
      this.server = this.app.listen(this.port, () => {
        // If port was 0, get the actual assigned port
        if (this.port === 0) {
          this.port = this.server.address()?.port || 0;
        }
        console.log(`CouchDB server running on port ${this.port}`);
        resolve();
      });
    });
  }

  public getPort(): number {
    return this.port;
  }

  public getAbortControllerManager(): AbortControllerManager {
    return this.abortControllerManager;
  }

  public async stop(): Promise<void> {
    console.log('Stopping CouchDB server...');
    
    // Abort all active operations
    this.abortControllerManager.abortAll();
    
    // Clean up all active streaming connections
    this.activeConnections.forEach(connection => {
      this.cleanupConnection(connection);
      // End the response to close the connection
      if (!connection.res.headersSent) {
        connection.res.end();
      }
    });
    this.activeConnections.clear();

    // Stop replication engine
    this.replicationEngine.dispose();

    // Dispose of all databases
    this.clearAllDatabases();

    // Wait for all operations to complete
    await this.abortControllerManager.waitForCompletion();

    // Close the HTTP server
    if (this.server) {
      return new Promise((resolve) => {
        this.server.close(() => {
          console.log('CouchDB server stopped');
          resolve();
        });
      });
    }
  }

  private cleanupConnection(connection: { req: Request; res: Response; timers: NodeJS.Timeout[] }): void {
    // Clear all timers for this connection
    connection.timers.forEach(timer => {
      clearTimeout(timer);
      clearInterval(timer);
    });
    connection.timers.length = 0;
    
    // Remove from active connections
    this.activeConnections.delete(connection);
  }

  // Utility methods for testing
  public getDatabase(name: string): InMemoryDatabase | undefined {
    return this.databases.get(name);
  }

  private createDatabaseInternal(name: string): InMemoryDatabase {
    const db = new InMemoryDatabase(name);
    this.databases.set(name, db);
    return db;
  }

  public createTestDatabase(name: string): InMemoryDatabase {
    const db = new InMemoryDatabase(name);
    this.databases.set(name, db);
    return db;
  }

  public clearAllDatabases(): void {
    // Dispose of all databases properly
    for (const database of this.databases.values()) {
      database.dispose();
    }
    this.databases.clear();
    
    // Dispose of replication engine
    this.replicationEngine.dispose();
  }

  public getDatabaseNames(): string[] {
    return Array.from(this.databases.keys());
  }

  public getServerUuid(): string {
    return this.serverUuid;
  }

  // Symbol.asyncDispose implementation for async using statement support
  async [Symbol.asyncDispose](): Promise<void> {
    await this.stop();
  }
}
