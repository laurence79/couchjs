import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class DatabaseController {
    private databaseManager;
    private startTime?;
    constructor(databaseManager: DatabaseManager, startTime?: Date | undefined);
    apply(app: Application): void;
    getAllDatabases(req: Request, res: Response): void;
    createDatabase(req: Request, res: Response): void;
    getDatabaseInfo(req: Request, res: Response): void;
    deleteDatabase(req: Request, res: Response): void;
    ensureFullCommit(req: Request, res: Response): void;
}
//# sourceMappingURL=database-controller.d.ts.map