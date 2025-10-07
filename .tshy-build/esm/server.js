import express from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from './database-manager.js';
import { ServerController } from './controllers/server-controller.js';
import { DatabaseController } from './controllers/database-controller.js';
import { DocumentController } from './controllers/document-controller.js';
import { ChangesFeedController } from './controllers/changes-feed-controller.js';
import { DesignDocumentController } from './controllers/design-document-controller.js';
import { ReplicationController } from './controllers/replication-controller.js';
import { LocalDocumentController } from './controllers/local-document-controller.js';
export class CouchDBServer {
    /**
     * Create and start a new CouchDB server instance
     */
    static async start(port = 5984) {
        const server = new CouchDBServer(port);
        await server.start();
        return server;
    }
    constructor(port = 5984) {
        this.databaseManager = new DatabaseManager();
        this.port = port;
        this.serverUuid = uuidv4();
        this.app = express();
        // Initialize controllers
        this.initializeControllers();
        this.setupMiddleware();
        this.setupRoutes();
        this.initializeReplicatorDatabase();
    }
    initializeControllers() {
        this.serverController = new ServerController(this.databaseManager, this.serverUuid);
        this.databaseController = new DatabaseController(this.databaseManager, this.startTime);
        this.documentController = new DocumentController(this.databaseManager);
        this.changesFeedController = new ChangesFeedController(this.databaseManager);
        this.designDocumentController = new DesignDocumentController(this.databaseManager);
        this.replicationController = new ReplicationController(this.databaseManager, this.serverUuid);
        this.localDocumentController = new LocalDocumentController(this.databaseManager, this.startTime);
    }
    setupMiddleware() {
        this.app.use(cors());
        // Add middleware for raw binary data on attachment endpoints
        this.app.use('/:db/:docid/:attname', express.raw({ type: '*/*' }));
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
        // Disable Express's automatic ETag generation
        this.app.set('etag', false);
        // Add CouchDB-like headers
        this.app.use((req, res, next) => {
            res.setHeader('Server', 'CouchDB/3.2.2 (Erlang OTP/25)');
            res.setHeader('Date', new Date().toUTCString());
            next();
        });
    }
    setupRoutes() {
        // Apply all controllers to the Express app
        // Order matters: more specific routes should be registered first
        this.serverController.apply(this.app);
        this.replicationController.apply(this.app);
        this.localDocumentController.apply(this.app);
        this.databaseController.apply(this.app);
        this.changesFeedController.apply(this.app);
        this.documentController.apply(this.app);
        this.designDocumentController.apply(this.app);
        // Error handling middleware
        this.app.use(this.errorHandler.bind(this));
    }
    initializeReplicatorDatabase() {
        this.replicationController.initializeReplicatorDatabase();
    }
    errorHandler(err, req, res, next) {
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
    getDatabase(name) {
        return this.databaseManager.getDatabase(name);
    }
    clearAllDatabases() {
        this.databaseManager.clearAllDatabases();
    }
    async start() {
        return new Promise((resolve, reject) => {
            this.startTime = new Date();
            this.server = this.app.listen(this.port, () => {
                this.port = this.server.address().port; // Update port if 0 was used
                console.log(`CouchDB server running on port ${this.port}`);
                resolve();
            });
            this.server.on('error', (err) => {
                if (err.code === 'EADDRINUSE') {
                    reject(new Error(`Port ${this.port} is already in use`));
                }
                else {
                    reject(err);
                }
            });
        });
    }
    getPort() {
        if (this.server && this.server.address()) {
            return this.server.address().port;
        }
        return this.port;
    }
    async [Symbol.asyncDispose]() {
        if (!this.server) {
            return;
        }
        console.log('Stopping CouchDB server...');
        // Dispose of all controllers and managers
        await Promise.all([
            this.replicationController[Symbol.asyncDispose](),
            this.databaseManager[Symbol.asyncDispose](),
            this.changesFeedController[Symbol.asyncDispose]()
        ]);
        // Close the server
        return new Promise((resolve) => {
            this.server.close(() => {
                console.log('CouchDB server stopped');
                resolve();
            });
        });
    }
}
//# sourceMappingURL=server.js.map