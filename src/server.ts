import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { InMemoryDatabase } from './database.js';
import { DatabaseManager } from './database-manager.js';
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
  private databaseManager: DatabaseManager = new DatabaseManager();
  private server: any;
  private port: number;
  private activeConnections: Set<{ req: Request; res: Response; timers: NodeJS.Timeout[] }> = new Set();
  private replicationEngine!: ReplicationEngine;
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

  /**
   * Create and start a new CouchDB server instance
   */
  static async start(port: number = 5984): Promise<CouchDBServer> {
    const server = new CouchDBServer(port);
    await server.start();
    return server;
  }

  private constructor(port: number = 5984) {
    this.port = port;
    this.serverUuid = uuidv4();
    this.app = express();
    
    // Initialize replication engine with abort controller manager
    this.replicationEngine = new ReplicationEngine(this.abortControllerManager);
    
    // Initialize controllers
    this.initializeControllers();
    
    this.setupMiddleware();
    this.setupRoutes();
    this.initializeReplicatorDatabase();
  }

  private initializeControllers(): void {
    this.serverController = new ServerController(
      this.databaseManager,
      this.serverUuid,
    );

    this.databaseController = new DatabaseController(this.databaseManager, this.startTime);

    this.documentController = new DocumentController(
      this.databaseManager
    );

    this.changesFeedController = new ChangesFeedController(
      this.databaseManager,
      this.activeConnections,
      (connection) => this.cleanupConnection(connection)
    );

    this.designDocumentController = new DesignDocumentController(this.databaseManager);

    this.replicationController = new ReplicationController(
      this.databaseManager,
      this.replicationEngine,
      this.serverUuid,
    );

    this.schedulerController = new SchedulerController(
      this.databaseManager,
      this.replicationEngine
    );

    this.localDocumentController = new LocalDocumentController(
      this.databaseManager,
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
    return this.databaseManager.getDatabase(name);
  }

  public clearAllDatabases(): void {
    this.databaseManager.clearAllDatabases();
  }

  private async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.startTime = new Date();
      
      this.server = this.app.listen(this.port, () => {
        this.port = this.server.address().port; // Update port if 0 was used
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

  public async [Symbol.asyncDispose](): Promise<void> {
    if (!this.server) {
      return;
    }

    console.log('Stopping CouchDB server...');
    
    // Use AbortControllerManager's async disposal to abort all operations and wait for completion
    await this.abortControllerManager[Symbol.asyncDispose]();
    
    // Clear all active connections
    for (const connection of this.activeConnections) {
      this.cleanupConnection(connection);
    }
    
    // Dispose of replication engine and database manager
    await Promise.all([
      this.replicationEngine[Symbol.asyncDispose](),
      this.databaseManager[Symbol.asyncDispose]()
    ]);
    
    // Close the server
    return new Promise<void>((resolve) => {
      this.server.close(() => {
        console.log('CouchDB server stopped');
        resolve();
      });
    });
  }
}
