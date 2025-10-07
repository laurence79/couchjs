import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class ChangesFeedController {
    private databaseManager;
    private activeConnections;
    constructor(databaseManager: DatabaseManager);
    apply(app: Application): void;
    private cleanupConnection;
    /**
     * Async disposal method that cleans up all active connections
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    [Symbol.asyncDispose](): Promise<void>;
    getChanges(req: Request, res: Response): void;
    private handleLongPollChanges;
    private handleContinuousChanges;
    private handleEventSourceChanges;
}
//# sourceMappingURL=changes-feed-controller.d.ts.map