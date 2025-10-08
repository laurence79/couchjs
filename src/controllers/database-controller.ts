import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class DatabaseController {
  constructor(
    private databaseManager: DatabaseManager,
    private startTime?: Date,
    private authMiddleware?: AuthMiddleware
  ) {}

  apply(app: Application): void {
    // Database operations - use JSON parser
    app.get('/_all_dbs', this.getAllDatabases.bind(this));
    app.put('/:db', express.json(), this.createDatabase.bind(this));
    app.get('/:db', this.getDatabaseInfo.bind(this));
    app.delete('/:db', this.deleteDatabase.bind(this));
    
    // Replication support endpoints
    app.post('/:db/_revs_diff', express.json(), this.revsDiff.bind(this));
    
    // Database maintenance endpoints
    app.post('/:db/_ensure_full_commit', express.json(), this.ensureFullCommit.bind(this));
    app.post('/:db/_purge', express.json(), this.purgeDocuments.bind(this));
  }

  getAllDatabases(req: Request, res: Response): void {
    const dbNames = this.databaseManager.getAllDatabaseNames();
    res.json(dbNames);
  }

  createDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;

    if (this.databaseManager.hasDatabase(dbName)) {
      res.status(412).json({
        error: 'file_exists',
        reason: 'The database could not be created, the file already exists.'
      });
      return;
    }

    this.databaseManager.createDatabase(dbName);
    res.status(201).json({ ok: true });
  }

  getDatabaseInfo(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Check read access
    if (this.authMiddleware && req.userCtx) {
      const hasAccess = this.authMiddleware.checkDatabaseAccess(dbName, req.userCtx, false);
      if (!hasAccess) {
        res.status(403).json({
          error: 'forbidden',
          reason: 'You are not authorized to access this database.'
        });
        return;
      }
    }

    res.json(database.getInfo());
  }

  deleteDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;

    if (!this.databaseManager.hasDatabase(dbName)) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    this.databaseManager.deleteDatabase(dbName);
    res.json({ ok: true });
  }

  revsDiff(req: Request, res: Response): void {
    const dbName = req.params.db;
    const revsByDoc: Record<string, string[]> = req.body;
    
    const database = this.databaseManager.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    // Check read access (revs_diff is used by replication, needs read access)
    if (this.authMiddleware && req.userCtx) {
      const hasAccess = this.authMiddleware.checkDatabaseAccess(dbName, req.userCtx, false);
      if (!hasAccess) {
        res.status(403).json({
          error: 'forbidden',
          reason: 'You are not authorized to access this database.'
        });
        return;
      }
    }

    const result = database.revsDiff(revsByDoc);
    res.json(result);
  }

  ensureFullCommit(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    const database = this.databaseManager.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    // For in-memory storage, all changes are already "committed"
    // This is a no-op but we return the expected response format
    res.json({
      instance_start_time: this.startTime?.toISOString() || new Date().toISOString(),
      ok: true
    });
  }

  purgeDocuments(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Check write access
    if (this.authMiddleware && req.userCtx) {
      const hasAccess = this.authMiddleware.checkDatabaseAccess(dbName, req.userCtx, true);
      if (!hasAccess) {
        res.status(403).json({
          error: 'forbidden',
          reason: 'You are not authorized to access this database.'
        });
        return;
      }
    }

    const docRevs = req.body;

    if (!docRevs || typeof docRevs !== 'object' || Array.isArray(docRevs)) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Request body must be an object mapping document IDs to revision arrays'
      });
      return;
    }

    const result = database.purgeDocuments(docRevs);
    res.json(result);
  }
}
