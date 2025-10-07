import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
export declare class ServerController {
    private databaseManager;
    private serverUuid;
    constructor(databaseManager: DatabaseManager, serverUuid: string);
    apply(app: Application): void;
    getServerInfo(req: Request, res: Response): void;
    resetServer(req: Request, res: Response): void;
}
//# sourceMappingURL=server-controller.d.ts.map