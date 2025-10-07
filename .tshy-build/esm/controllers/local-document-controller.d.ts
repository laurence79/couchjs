import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class LocalDocumentController {
    private databaseManager;
    private startTime?;
    constructor(databaseManager: DatabaseManager, startTime?: Date | undefined);
    apply(app: Application): void;
    getLocalDocument(req: Request, res: Response): void;
    createOrUpdateLocalDocument(req: Request, res: Response): void;
    deleteLocalDocument(req: Request, res: Response): void;
}
//# sourceMappingURL=local-document-controller.d.ts.map