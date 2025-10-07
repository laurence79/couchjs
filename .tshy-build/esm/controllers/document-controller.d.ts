import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class DocumentController {
    private databaseManager;
    constructor(databaseManager: DatabaseManager);
    apply(app: Application): void;
    getAllDocs(req: Request, res: Response): void;
    bulkDocs(req: Request, res: Response): void;
    getDocument(req: Request, res: Response): void;
    headDocument(req: Request, res: Response): void;
    createOrUpdateDocument(req: Request, res: Response): void;
    deleteDocument(req: Request, res: Response): void;
    copyDocument(req: Request, res: Response): void;
    createDocument(req: Request, res: Response): void;
    /**
     * PUT /{db}/{docid}/{attname} - Add or update an attachment
     */
    putAttachment(req: Request, res: Response): void;
    /**
     * GET /{db}/{docid}/{attname} - Get an attachment
     */
    getAttachment(req: Request, res: Response): void;
    /**
     * DELETE /{db}/{docid}/{attname} - Delete an attachment
     */
    deleteAttachment(req: Request, res: Response): void;
    /**
     * HEAD /{db}/{docid}/{attname} - Get attachment metadata
     */
    headAttachment(req: Request, res: Response): void;
    /**
     * Parse HTTP Range header
     */
    private parseRangeHeader;
}
//# sourceMappingURL=document-controller.d.ts.map