import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { InMemoryDatabase } from './database.js';
import { CouchDocument, CouchResponse, CouchServerInfo, DatabaseOptions, ChangesOptions, DesignDocument, ViewOptions } from './types.js';
import { ReplicationEngine } from './replication-engine.js';
import { AbortControllerManager } from './abort-controller-manager.js';
import { ServerController } from './controllers/server-controller.js';
import { DatabaseController } from './controllers/database-controller.js';
import { DocumentController } from './controllers/document-controller.js';
import { ChangesFeedController } from './controllers/changes-feed-controller.js';
import { DesignDocumentController } from './controllers/design-document-controller.js';
import { ReplicationController } from './controllers/replication-controller.js';
import { SchedulerController } from './controllers/scheduler-controller.js';
import { LocalDocumentController } from './controllers/local-document-controller.js';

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

  // Controllers
  private serverController!: ServerController;
  private databaseController!: DatabaseController;
  private documentController!: DocumentController;
  private changesFeedController!: ChangesFeedController;
  private designDocumentController!: DesignDocumentController;
  private replicationController!: ReplicationController;
  private schedulerController!: SchedulerController;
  private localDocumentController!: LocalDocumentController;

  constructor(port: number = 5984) {
    this.port = port;
    this.serverUuid = uuidv4();
    this.app = express();
    
    // Initialize controllers
    this.initializeControllers();
    
    this.setupMiddleware();
    this.setupRoutes();
    this.initializeReplicatorDatabase();
    
    // Set up abort controller manager for replication engine
    this.replicationEngine.setAbortControllerManager(this.abortControllerManager);
  }

  private initializeControllers(): void {
    this.serverController = new ServerController(
      this.databases,
      this.serverUuid,
      () => this.clearAllDatabases()
    );

    this.databaseController = new DatabaseController(this.databases);

    this.documentController = new DocumentController(
      this.databases,
      this.activeConnections,
      (connection) => this.cleanupConnection(connection)
    );

    this.changesFeedController = new ChangesFeedController(
      this.databases,
      this.activeConnections,
      (connection) => this.cleanupConnection(connection)
    );

    this.designDocumentController = new DesignDocumentController(this.databases);

    this.replicationController = new ReplicationController(
      this.databases,
      this.replicationEngine,
      this.serverUuid,
      (name) => this.getDatabase(name),
      (name) => this.createDatabaseInternal(name)
    );

    this.schedulerController = new SchedulerController(
      this.databases,
      this.replicationEngine
    );

    this.localDocumentController = new LocalDocumentController(
      (name) => this.getDatabase(name),
      this.startTime
    );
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
    // Apply all controllers to the Express app
    // Order matters: more specific routes should be registered first
    this.serverController.apply(this.app);
    this.replicationController.apply(this.app);
    this.schedulerController.apply(this.app);
    this.localDocumentController.apply(this.app);
    this.databaseController.apply(this.app);
    this.changesFeedController.apply(this.app);
    this.documentController.apply(this.app);
    this.designDocumentController.apply(this.app);
    
    // Error handling middleware
    this.app.use(this.errorHandler.bind(this));
  }

  private initializeReplicatorDatabase(): void {
    this.replicationController.initializeReplicatorDatabase();
  }

  private errorHandler(err: any, req: Request, res: Response, next: NextFunction): void {
    console.error('Server error:', err);
    
    if (res.headersSent) {
      return next(err);
    }
    
    res.status(500).json({
      error: 'internal_server_error',
      reason: err.message || 'Unknown error'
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

  public clearAllDatabases(): void {
    // Dispose of all databases
    for (const database of this.databases.values()) {
      if (typeof (database as any)[Symbol.asyncDispose] === 'function') {
        (database as any)[Symbol.asyncDispose]();
      }
    }
    this.databases.clear();
  }

  public async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.startTime = new Date();
      
      this.server = this.app.listen(this.port, () => {
        console.log(`CouchDB server running on port ${this.port}`);
        resolve();
      });
      
      this.server.on('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          reject(new Error(`Port ${this.port} is already in use`));
        } else {
          reject(err);
        }
      });
    });
  }

  public getPort(): number {
    if (this.server && this.server.address()) {
      return this.server.address().port;
    }
    return this.port;
  }

  public async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }

      console.log('Stopping CouchDB server...');
      
      // Abort all active operations
      this.abortControllerManager.abortAll();
      
      // Wait for operations to complete
      this.abortControllerManager.waitForCompletion().then(() => {
        // Clear all active connections
        for (const connection of this.activeConnections) {
          this.cleanupConnection(connection);
        }
        
        // Clear replication engine
        this.replicationEngine.clear();
        
        // Dispose of all databases
        this.clearAllDatabases();
        
        this.server.close(() => {
          console.log('CouchDB server stopped');
          resolve();
        });
      });
    });
  }

  public async [Symbol.asyncDispose](): Promise<void> {
    await this.stop();
  }
}
