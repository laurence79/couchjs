import { InMemoryDatabase } from './database.js';
export declare class CouchDBServer {
    private app;
    private databaseManager;
    private server;
    private port;
    private startTime?;
    private serverUuid;
    private serverController;
    private databaseController;
    private documentController;
    private changesFeedController;
    private designDocumentController;
    private replicationController;
    private localDocumentController;
    /**
     * Create and start a new CouchDB server instance
     */
    static start(port?: number): Promise<CouchDBServer>;
    private constructor();
    private initializeControllers;
    private setupMiddleware;
    private setupRoutes;
    private initializeReplicatorDatabase;
    private errorHandler;
    getDatabase(name: string): InMemoryDatabase | undefined;
    clearAllDatabases(): void;
    private start;
    getPort(): number;
    [Symbol.asyncDispose](): Promise<void>;
}
//# sourceMappingURL=server.d.ts.map