import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { SecurityObject } from '../security.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class SecurityController {
  constructor(
    private databaseManager: DatabaseManager,
    private authMiddleware?: AuthMiddleware
  ) {}

  apply(app: Application): void {
    // Database security
    app.get('/:db/_security', this.getSecurity.bind(this));
    app.put('/:db/_security', express.json(), this.putSecurity.bind(this));
  }

  getSecurity(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({ 
        error: 'not_found', 
        reason: 'Database does not exist.' 
      });
      return;
    }

    const security = database.getSecurity();
    res.json(security);
  }

  putSecurity(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({ 
        error: 'not_found', 
        reason: 'Database does not exist.' 
      });
      return;
    }

    const security: SecurityObject = req.body;

    // Validate security object structure
    if (!security || typeof security !== 'object') {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Invalid security object'
      });
      return;
    }

    // Ensure required structure
    const validatedSecurity: SecurityObject = {
      admins: {
        names: Array.isArray(security.admins?.names) ? security.admins.names : [],
        roles: Array.isArray(security.admins?.roles) ? security.admins.roles : [],
      },
      members: {
        names: Array.isArray(security.members?.names) ? security.members.names : [],
        roles: Array.isArray(security.members?.roles) ? security.members.roles : [],
      }
    };

    database.setSecurity(validatedSecurity);
    
    res.json({ ok: true });
  }
}

