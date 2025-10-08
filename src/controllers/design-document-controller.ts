import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { DesignDocument, ViewOptions } from '../types.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class DesignDocumentController {
  constructor(
    private databaseManager: DatabaseManager,
    private authMiddleware?: AuthMiddleware
  ) {}

  apply(app: Application): void {
    // Design document operations - use JSON parser
    app.get('/:db/_design/:ddoc', this.getDesignDocument.bind(this));
    app.put('/:db/_design/:ddoc', express.json(), this.createOrUpdateDesignDocument.bind(this));
    app.delete('/:db/_design/:ddoc', this.deleteDesignDocument.bind(this));
    
    // View operations
    app.get('/:db/_design/:ddoc/_view/:view', this.queryView.bind(this));
  }

  getDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const designDoc = database.getDesignDocument(ddocId);
    if (!designDoc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(designDoc);
  }

  createOrUpdateDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const requestDoc: DesignDocument = req.body;
    
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const designDoc: DesignDocument = {
      ...requestDoc,
      _id: ddocId,
      language: requestDoc.language || 'javascript'
    };

    // Check if design document exists
    const existing = database.getDesignDocument(ddocId);
    let result: any;

    if (existing) {
      // Update existing
      result = database.updateDocument(ddocId, designDoc, req.query.rev as string);
    } else {
      // Create new
      result = database.createDocument(designDoc, ddocId);
    }

    if (result.ok) {
      res.status(201).json(result);
    } else {
      res.status(400).json(result);
    }
  }

  deleteDesignDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const result = database.deleteDocument(ddocId, req.query.rev as string);
    
    if (result.ok) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  }

  queryView(req: Request, res: Response): void {
    const dbName = req.params.db;
    const ddocId = `_design/${req.params.ddoc}`;
    const viewName = req.params.view;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options: ViewOptions = {
      key: req.query.key ? JSON.parse(req.query.key as string) : undefined,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined,
      startkey: req.query.startkey ? JSON.parse(req.query.startkey as string) : undefined,
      endkey: req.query.endkey ? JSON.parse(req.query.endkey as string) : undefined,
      startkey_docid: req.query.startkey_docid as string,
      endkey_docid: req.query.endkey_docid as string,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      descending: req.query.descending === 'true',
      include_docs: req.query.include_docs === 'true',
      reduce: req.query.reduce !== 'false',
      group: req.query.group === 'true',
      group_level: req.query.group_level ? parseInt(req.query.group_level as string) : undefined,
      stale: req.query.stale as any,
      update_seq: req.query.update_seq === 'true'
    };

    try {
      const result = database.queryView(ddocId, viewName, options);
      res.json(result);
    } catch (error: any) {
      res.status(404).json({
        error: 'not_found',
        reason: error.message
      });
    }
  }
}
