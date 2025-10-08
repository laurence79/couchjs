import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { Database } from './database.js';
import { DatabaseManager } from './database-manager.js';
import { ServerController } from './controllers/server-controller.js';
import { DatabaseController } from './controllers/database-controller.js';
import { DocumentController } from './controllers/document-controller.js';
import { ChangesFeedController } from './controllers/changes-feed-controller.js';
import { DesignDocumentController } from './controllers/design-document-controller.js';
import { ReplicationController } from './controllers/replication-controller.js';
import { LocalDocumentController } from './controllers/local-document-controller.js';
import { SecurityController } from './controllers/security-controller.js';
import { SessionController } from './controllers/session-controller.js';
import { AuthConfig, DEFAULT_AUTH_CONFIG } from './security.js';
import { AuthMiddleware, SessionManager } from './auth-middleware.js';

export interface ServerConfig {
  port?: number;
  auth?: AuthConfig;
}

export class CouchDBServer {
  private app: express.Application;
  private databaseManager: DatabaseManager = new DatabaseManager();
  private server: any;
  private port: number;
  private startTime?: Date;
  private serverUuid: string;
  private authConfig: AuthConfig;
  private sessionManager: SessionManager;
  private authMiddleware: AuthMiddleware;

  // Controllers
  private serverController!: ServerController;
  private databaseController!: DatabaseController;
  private documentController!: DocumentController;
  private changesFeedController!: ChangesFeedController;
  private designDocumentController!: DesignDocumentController;
  private replicationController!: ReplicationController;
  private localDocumentController!: LocalDocumentController;
  private securityController!: SecurityController;
  private sessionController!: SessionController;

  /**
   * Create and start a new CouchDB server instance
   * @param config - Port number or configuration object
   */
  static async start(config: number | ServerConfig = 5984): Promise<CouchDBServer> {
    const server = new CouchDBServer(config);
    await server.start();
    return server;
  }

  private constructor(config: number | ServerConfig = 5984) {
    // Handle both number and object config
    if (typeof config === 'number') {
      this.port = config;
      this.authConfig = { ...DEFAULT_AUTH_CONFIG };
    } else {
      this.port = config.port ?? 5984;
      this.authConfig = { ...DEFAULT_AUTH_CONFIG, ...config.auth };
    }
    
    this.serverUuid = uuidv4();
    this.app = express();
    
    // Initialize authentication
    this.sessionManager = new SessionManager(this.authConfig.cookie?.timeout);
    this.authMiddleware = new AuthMiddleware(
      this.databaseManager,
      this.authConfig,
      this.sessionManager
    );
    
    // Initialize controllers
    this.initializeControllers();
    
    this.setupMiddleware();
    this.setupRoutes();
    this.initializeReplicatorDatabase();
    this.initializeUsersDatabase();
  }

  private initializeControllers(): void {
    this.serverController = new ServerController(
      this.databaseManager,
      this.serverUuid,
    );

    this.databaseController = new DatabaseController(
      this.databaseManager,
      this.startTime,
      this.authMiddleware
    );

    this.documentController = new DocumentController(
      this.databaseManager,
      this.authMiddleware
    );

    this.changesFeedController = new ChangesFeedController(
      this.databaseManager,
      this.authMiddleware
    );

    this.designDocumentController = new DesignDocumentController(
      this.databaseManager,
      this.authMiddleware
    );

    this.replicationController = new ReplicationController(
      this.databaseManager,
      this.serverUuid,
      this.port
    );

    this.localDocumentController = new LocalDocumentController(
      this.databaseManager,
      this.startTime,
      this.authMiddleware
    );

    this.securityController = new SecurityController(
      this.databaseManager,
      this.authMiddleware
    );
    this.sessionController = new SessionController(this.authMiddleware);
  }

  private setupMiddleware(): void {
    this.app.use(cors());
    
    // Disable Express's automatic ETag generation
    this.app.set('etag', false);
    
    // Add CouchDB-like headers
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Server', 'CouchDB/3.2.2 (Erlang OTP/25)');
      res.setHeader('Date', new Date().toUTCString());
      next();
    });

    // Authentication middleware - skip for truly public endpoints
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      // Endpoints that don't need authentication at all
      const publicEndpoints = [
        '/_up',
        '/_uuids',
        '/_membership',
        '/_cluster_setup'
      ];
      
      if (publicEndpoints.some(endpoint => req.path === endpoint)) {
        return next();
      }
      
      this.authMiddleware.authenticate(req, res, next);
    });
  }

  private setupRoutes(): void {
    // Apply all controllers to the Express app
    // Order matters: more specific routes should be registered first
    this.serverController.apply(this.app);
    this.sessionController.apply(this.app);
    this.replicationController.apply(this.app);
    this.localDocumentController.apply(this.app);
    this.securityController.apply(this.app);
    this.databaseController.apply(this.app);
    this.changesFeedController.apply(this.app);
    this.designDocumentController.apply(this.app);
    this.documentController.apply(this.app);
    
    // Error handling middleware
    this.app.use(this.errorHandler.bind(this));
  }

  private initializeReplicatorDatabase(): void {
    this.replicationController.initializeReplicatorDatabase();
  }

  private initializeUsersDatabase(): void {
    // Create _users database if it doesn't exist
    if (!this.databaseManager.getDatabase('_users')) {
      this.databaseManager.createDatabase('_users');
    }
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


  // Utility methods for testing
  public getDatabase(name: string): Database | undefined {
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
    
    
    // Dispose of all controllers and managers
    await Promise.all([
      this.replicationController[Symbol.asyncDispose](),
      this.changesFeedController[Symbol.asyncDispose]()
    ]);
    
    // Dispose of synchronous resources
    this.databaseManager[Symbol.dispose]();
    this.sessionManager[Symbol.dispose]();
    
    // Close the server
    return new Promise<void>((resolve) => {
      this.server.close(() => {
        console.log('CouchDB server stopped');
        resolve();
      });
    });
  }
}
