import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class DesignDocumentController {
    private databaseManager;
    constructor(databaseManager: DatabaseManager);
    apply(app: Application): void;
    getDesignDocument(req: Request, res: Response): void;
    createOrUpdateDesignDocument(req: Request, res: Response): void;
    deleteDesignDocument(req: Request, res: Response): void;
    queryView(req: Request, res: Response): void;
}
//# sourceMappingURL=design-document-controller.d.ts.map