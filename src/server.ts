import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { InMemoryDatabase } from './database.js';
import { CouchDocument, CouchResponse, CouchServerInfo, DatabaseOptions, ChangesOptions, DesignDocument, ViewOptions } from './types.js';
import { ReplicationEngine } from './replication-engine.js';

export class CouchDBServer {
  private app: express.Application;
  private databases: Map<string, InMemoryDatabase> = new Map();
  private server: any;
  private port: number;
  private activeConnections: Set<{ req: Request; res: Response; timers: NodeJS.Timeout[] }> = new Set();
  private replicationEngine: ReplicationEngine = new ReplicationEngine();

  constructor(port: number = 5984) {
    this.port = port;
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    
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
    
    // Database operations
    this.app.get('/_all_dbs', this.getAllDatabases.bind(this));
    this.app.put('/:db', this.createDatabase.bind(this));
    this.app.get('/:db', this.getDatabaseInfo.bind(this));
    this.app.delete('/:db', this.deleteDatabase.bind(this));
    
    // Document operations
    this.app.get('/:db/_all_docs', this.getAllDocs.bind(this));
    this.app.get('/:db/_changes', this.getChanges.bind(this));
    this.app.post('/:db/_bulk_docs', this.bulkDocs.bind(this));
    this.app.get('/:db/:docid', this.getDocument.bind(this));
    this.app.put('/:db/:docid', this.createOrUpdateDocument.bind(this));
    this.app.delete('/:db/:docid', this.deleteDocument.bind(this));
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
      uuid: uuidv4(),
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
        (host: string, port: number, database: string) => this.createDatabaseInternal(database)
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

  private errorHandler(err: any, req: Request, res: Response, next: NextFunction): void {
    console.error('Error:', err);
    res.status(500).json({
      error: 'internal_server_error',
      reason: 'Internal server error'
    });
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.server = this.app.listen(this.port, () => {
        console.log(`CouchDB server running on port ${this.port}`);
        resolve();
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      // Clean up all active streaming connections
      this.activeConnections.forEach(connection => {
        this.cleanupConnection(connection);
        // End the response to close the connection
        if (!connection.res.headersSent) {
          connection.res.end();
        }
      });
      this.activeConnections.clear();

      // Dispose of all databases
      this.clearAllDatabases();

      if (this.server) {
        this.server.close(() => {
          console.log('CouchDB server stopped');
          resolve();
        });
      } else {
        resolve();
      }
    });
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

  // Symbol.asyncDispose implementation for async using statement support
  async [Symbol.asyncDispose](): Promise<void> {
    await this.stop();
  }
}
