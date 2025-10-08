import express, { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { Database } from '../database.js';
import { CouchDocument, DesignDocument, CouchResponse } from '../types.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class DocumentController {
  constructor(
    private databaseManager: DatabaseManager,
    private authMiddleware?: AuthMiddleware
  ) {}

  /**
   * Helper method to get database and handle 404 response
   */
  private getDatabaseOr404(dbName: string, res: Response): Database | null {
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return null;
    }
    
    return database;
  }

  /**
   * Check database access and return false if denied (also sends error response)
   */
  private checkDatabaseAccess(dbName: string, req: express.Request, res: Response, requireWrite: boolean): boolean {
    if (this.authMiddleware && req.userCtx) {
      const hasAccess = this.authMiddleware.checkDatabaseAccess(dbName, req.userCtx, requireWrite);
      if (!hasAccess) {
        res.status(403).json({
          error: 'forbidden',
          reason: 'You are not authorized to access this database.'
        });
        return false;
      }
    }
    return true;
  }

  /**
   * Helper method to handle document operation result and send response
   */
  private handleDocumentResult(result: CouchResponse, res: Response, location?: string): void {
    if (result.ok) {
      if (location) {
        res.set('Location', location);
      }
      res.status(201).json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  apply(app: Application): void {
    // Document operations - use JSON parser for most routes
    app.get('/:db/_all_docs', express.json(), this.getAllDocs.bind(this));
    app.get('/:db/_design_docs', express.json(), this.getDesignDocs.bind(this));
    app.get('/:db/_local_docs', express.json(), this.getLocalDocs.bind(this));
    app.post('/:db/_bulk_get', express.json(), this.bulkGet.bind(this));
    app.post('/:db/_bulk_docs', express.json(), this.bulkDocs.bind(this));
    app.head('/:db/:docid', this.headDocument.bind(this));
    app.get('/:db/:docid', this.getDocument.bind(this));
    app.put('/:db/:docid', express.json(), this.createOrUpdateDocument.bind(this));
    app.delete('/:db/:docid', this.deleteDocument.bind(this));
    app.copy('/:db/:docid', this.copyDocument.bind(this));
    app.post('/:db', express.json(), this.createDocument.bind(this));

    // Attachment operations - use raw parser for binary data
    app.put('/:db/:docid/:attname', express.raw({ type: '*/*' }), this.putAttachment.bind(this));
    app.get('/:db/:docid/:attname', this.getAttachment.bind(this));
    app.delete('/:db/:docid/:attname', this.deleteAttachment.bind(this));
    app.head('/:db/:docid/:attname', this.headAttachment.bind(this));
  }

  getAllDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      startkey: req.query.startkey,
      endkey: req.query.endkey,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      key: req.query.key,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined
    };

    res.json(database.allDocs(options));
  }

  getDesignDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Same query options as _all_docs but with design doc filtering
    const options = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      startkey: req.query.startkey || '_design/',
      endkey: req.query.endkey || '_design/\ufff0',
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      key: req.query.key,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined
    };

    res.json(database.allDocs(options));
  }

  getLocalDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Same query options as _all_docs but with local doc filtering
    const options = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      startkey: req.query.startkey || '_local/',
      endkey: req.query.endkey || '_local/\ufff0',
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      skip: req.query.skip ? parseInt(req.query.skip as string) : undefined,
      key: req.query.key,
      keys: req.query.keys ? JSON.parse(req.query.keys as string) : undefined
    };

    res.json(database.allDocs(options));
  }

  bulkGet(req: Request, res: Response): void {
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
    if (!this.checkDatabaseAccess(dbName, req, res, false)) return;

    const { docs } = req.body;

    if (!Array.isArray(docs)) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'docs must be an array'
      });
      return;
    }

    // Fetch each requested document
    const results = docs.map(docRequest => {
      const { id, rev } = docRequest;
      const doc = database.getDocument(id);

      if (!doc) {
        return {
          id,
          docs: [{
            error: {
              id,
              rev: rev || 'undefined',
              error: 'not_found',
              reason: 'missing'
            }
          }]
        };
      }

      // If a specific revision is requested, check if it matches
      if (rev && doc._rev !== rev) {
        return {
          id,
          docs: [{
            error: {
              id,
              rev,
              error: 'not_found',
              reason: 'missing'
            }
          }]
        };
      }

      return {
        id,
        docs: [{
          ok: doc
        }]
      };
    });

    res.json({ results });
  }

  bulkDocs(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const { docs } = req.body;
    if (!Array.isArray(docs)) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Request body must be a JSON object with a "docs" property containing an array of documents'
      });
      return;
    }

    // Check for new_edits parameter (defaults to true for backward compatibility)
    const newEdits = req.query.new_edits !== 'false';

    const result = database.bulkDocs(docs, { new_edits: newEdits });
    res.json(result);
  }

  getDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const includeConflicts = req.query.conflicts === 'true';
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Check read access
    if (!this.checkDatabaseAccess(dbName, req, res, false)) return;

    const doc = database.getDocument(docId, includeConflicts);
    if (!doc) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    res.json(doc);
  }

  headDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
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

    // Set the same headers as GET but don't send the body
    res.set('Content-Type', 'application/json');
    res.set('ETag', `"${doc._rev}"`);
    res.status(200).end();
  }

  createOrUpdateDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.getDatabaseOr404(dbName, res);
    
    if (!database) return;

    // Check write access
    if (!this.checkDatabaseAccess(dbName, req, res, true)) return;

    const doc: CouchDocument = req.body;
    const rev = req.query.rev as string;

    // Check if document exists
    const existingDoc = database.getDocument(docId);
    let result: CouchResponse;

    if (existingDoc) {
      // Document exists, update it
      result = database.updateDocument(docId, doc, rev);
    } else {
      // Document doesn't exist, create it
      result = database.createDocument(doc, docId);
    }
    
    this.handleDocumentResult(result, res);
  }

  deleteDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Check write access
    if (!this.checkDatabaseAccess(dbName, req, res, true)) return;

    const rev = req.query.rev as string;
    const result = database.deleteDocument(docId, rev);
    
    if (result.ok) {
      res.json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  copyDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const sourceDocId = req.params.docid;
    const database = this.getDatabaseOr404(dbName, res);
    
    if (!database) return;

    // Get the destination document ID from the Destination header
    const destination = req.headers.destination as string;
    if (!destination) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Destination header is required'
      });
      return;
    }

    // Parse the destination to extract the target document ID
    // Format can be: "target_doc_id" or "target_doc_id?rev=revision"
    const [targetDocId, queryString] = destination.split('?');
    const targetRev = queryString ? new URLSearchParams(queryString).get('rev') : undefined;

    try {
      // Get the source document
      const sourceDoc = database.getDocument(sourceDocId);
      if (!sourceDoc) {
        res.status(404).json({
          error: 'not_found',
          reason: 'missing'
        });
        return;
      }

      // Create a copy of the document with the new ID
      const copiedDoc = { ...sourceDoc };
      delete copiedDoc._id;
      delete copiedDoc._rev;

      // If target revision is specified, it's an update operation
      if (targetRev) {
        const result = database.updateDocument(targetDocId, copiedDoc, targetRev);
        this.handleDocumentResult(result, res, `/${dbName}/${targetDocId}`);
      } else {
        // Create new document
        const result = database.createDocument(copiedDoc, targetDocId);
        this.handleDocumentResult(result, res, `/${dbName}/${targetDocId}`);
      }
    } catch (error: any) {
      res.status(400).json({
        error: 'bad_request',
        reason: error.message
      });
    }
  }

  createDocument(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.getDatabaseOr404(dbName, res);
    
    if (!database) return;

    // Check write access
    if (!this.checkDatabaseAccess(dbName, req, res, true)) return;

    const doc: CouchDocument = req.body;
    const result = database.createDocument(doc);
    
    this.handleDocumentResult(result, res);
  }

  // Attachment handlers

  /**
   * PUT /{db}/{docid}/{attname} - Add or update an attachment
   */
  putAttachment(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const attachmentName = req.params.attname;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Get the revision from query params or If-Match header
    const rev = req.query.rev as string || req.get('If-Match');
    
    // Get content type from header
    const contentType = req.get('Content-Type') || 'application/octet-stream';
    
    // Get the raw body as Buffer
    const data = Buffer.from(req.body);

    const result = database.addAttachment(docId, attachmentName, data, contentType, rev);
    
    if (result.ok) {
      res.status(201).json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  /**
   * GET /{db}/{docid}/{attname} - Get an attachment
   */
  getAttachment(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const attachmentName = req.params.attname;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const attachment = database.getAttachment(docId, attachmentName);
    
    if (!attachment) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    // Handle Range requests
    const rangeHeader = req.get('Range');
    if (rangeHeader) {
      const range = this.parseRangeHeader(rangeHeader, attachment.length);
      if (range) {
        const partialData = attachment.data.slice(range.start, range.end + 1);
        res.status(206)
           .set({
             'Content-Range': `bytes ${range.start}-${range.end}/${attachment.length}`,
             'Accept-Ranges': 'bytes',
             'Content-Length': (range.end - range.start + 1).toString(),
             'Content-Type': attachment.contentType
           })
           .send(partialData);
        return;
      }
    }

    // Send full attachment
    res.set({
      'Content-Type': attachment.contentType,
      'Content-Length': attachment.length.toString(),
      'Accept-Ranges': 'bytes'
    }).send(attachment.data);
  }

  /**
   * DELETE /{db}/{docid}/{attname} - Delete an attachment
   */
  deleteAttachment(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const attachmentName = req.params.attname;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    // Get the revision from query params or If-Match header
    const rev = req.query.rev as string || req.get('If-Match');

    const result = database.deleteAttachment(docId, attachmentName, rev);
    
    if (result.ok) {
      res.status(200).json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }

  /**
   * HEAD /{db}/{docid}/{attname} - Get attachment metadata
   */
  headAttachment(req: Request, res: Response): void {
    const dbName = req.params.db;
    const docId = req.params.docid;
    const attachmentName = req.params.attname;
    const database = this.databaseManager.getDatabase(dbName);

    if (!database) {
      res.status(404).end();
      return;
    }

    const attachmentInfo = database.getAttachmentInfo(docId, attachmentName);
    
    if (!attachmentInfo) {
      res.status(404).end();
      return;
    }

    res.set({
      'Content-Type': attachmentInfo.contentType,
      'Content-Length': attachmentInfo.length.toString(),
      'Accept-Ranges': 'bytes'
    }).end();
  }

  /**
   * Parse HTTP Range header
   */
  private parseRangeHeader(rangeHeader: string, contentLength: number): { start: number; end: number } | null {
    // Parse "bytes=start-end" format
    const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      return null;
    }

    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : contentLength - 1;

    // Validate range
    if (start < 0 || end >= contentLength || start > end) {
      return null;
    }

    return { start, end };
  }
}
