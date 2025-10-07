import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class ReplicationController {
    private databaseManager;
    private serverUuid;
    private replicationEngine;
    private abortControllerManager;
    constructor(databaseManager: DatabaseManager, serverUuid: string);
    apply(app: Application): void;
    handleReplication(req: Request, res: Response): Promise<void>;
    getActiveTasks(req: Request, res: Response): void;
    stopReplication(req: Request, res: Response): void;
    initializeReplicatorDatabase(): void;
    getReplicatorDocs(req: Request, res: Response): void;
    createReplicatorDoc(req: Request, res: Response): void;
    getReplicatorDoc(req: Request, res: Response): void;
    updateReplicatorDoc(req: Request, res: Response): void;
    deleteReplicatorDoc(req: Request, res: Response): void;
    private startReplicationFromDoc;
    private stopReplicationByDocId;
    getSchedulerJobs(req: Request, res: Response): void;
    getSchedulerDocs(req: Request, res: Response): void;
    /**
     * Async disposal method that cleans up the abort controller manager and replication engine
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    [Symbol.asyncDispose](): Promise<void>;
}
//# sourceMappingURL=replication-controller.d.ts.map