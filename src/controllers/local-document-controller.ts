import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';

export class LocalDocumentController {
  constructor(
    private databaseManager: DatabaseManager,
    private startTime?: Date
  ) {}

  apply(app: Application): void {
    // Local document endpoints
    app.get('/:db/_local/:docid', this.getLocalDocument.bind(this));
    app.put('/:db/_local/:docid', this.createOrUpdateLocalDocument.bind(this));
    app.delete('/:db/_local/:docid', this.deleteLocalDocument.bind(this));
    
    // Database maintenance endpoints
    app.post('/:db/_ensure_full_commit', this.ensureFullCommit.bind(this));
  }

  getLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    
    const database = this.databaseManager.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    const doc = database.getDocument(docId);
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(doc);
  }

  createOrUpdateLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    const doc = req.body;
    const rev = req.query.rev as string;

    const database = this.databaseManager.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    // Check if document exists
    const existingDoc = database.getDocument(docId);
    
    let result;
    if (existingDoc) {
      // Update existing document
      result = database.updateDocument(docId, { ...doc, _id: docId }, rev);
    } else {
      // Create new document
      result = database.createDocument({ ...doc, _id: docId }, docId);
    }

    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  deleteLocalDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = `_local/${req.params.docid}`;
    const rev = req.query.rev as string;

    const database = this.databaseManager.getDatabase(dbName);
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'Database not found'
      });
      return;
    }

    const result = database.deleteDocument(docId, rev);
    
    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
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
}
