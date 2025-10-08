import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class LocalDocumentController {
  constructor(
    private databaseManager: DatabaseManager,
    private startTime?: Date,
    private authMiddleware?: AuthMiddleware
  ) {}

  apply(app: Application): void {
    // Local document endpoints - use JSON parser
    app.get('/:db/_local/:docid', this.getLocalDocument.bind(this));
    app.put('/:db/_local/:docid', express.json(), this.createOrUpdateLocalDocument.bind(this));
    app.delete('/:db/_local/:docid', this.deleteLocalDocument.bind(this));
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
      result = database.updateDocument(docId, doc, rev);
    } else {
      // Create new document
      result = database.createDocument(doc, docId);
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

}
