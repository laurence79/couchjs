import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { CouchDocument } from '../types.js';

export class DocumentController {
  constructor(
    private databaseManager: DatabaseManager
  ) {}

  apply(app: Application): void {
    // Document operations
    app.get('/:db/_all_docs', this.getAllDocs.bind(this));
    app.post('/:db/_bulk_docs', this.bulkDocs.bind(this));
    app.head('/:db/:docid', this.headDocument.bind(this));
    app.get('/:db/:docid', this.getDocument.bind(this));
    app.put('/:db/:docid', this.createOrUpdateDocument.bind(this));
    app.delete('/:db/:docid', this.deleteDocument.bind(this));
    app.copy('/:db/:docid', this.copyDocument.bind(this));
    app.post('/:db', this.createDocument.bind(this));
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

    const result = database.bulkDocs(docs, newEdits);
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
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc: CouchDocument = req.body;
    const rev = req.query.rev as string;

    // Check if document exists
    const existingDoc = database.getDocument(docId);
    let result: any;

    if (existingDoc) {
      // Document exists, update it
      result = database.updateDocument(docId, doc, rev);
    } else {
      // Document doesn't exist, create it
      result = database.createDocument(doc, docId);
    }
    
    if (result.ok) {
      res.status(201).json(result);
    } else {
      const status = result.error === 'not_found' ? 404 : 
                    result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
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
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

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
        if (result.ok) {
          res.set('Location', `/${dbName}/${targetDocId}`);
          res.status(201).json(result);
        } else {
          const status = result.error === 'not_found' ? 404 : 
                        result.error === 'conflict' ? 409 : 500;
          res.status(status).json(result);
        }
      } else {
        // Create new document
        const result = database.createDocument(copiedDoc, targetDocId);
        if (result.ok) {
          res.set('Location', `/${dbName}/${targetDocId}`);
          res.status(201).json(result);
        } else {
          const status = result.error === 'conflict' ? 409 : 500;
          res.status(status).json(result);
        }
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
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const doc: CouchDocument = req.body;
    const result = database.createDocument(doc);
    
    if (result.ok) {
      res.status(201).json(result);
    } else {
      const status = result.error === 'conflict' ? 409 : 500;
      res.status(status).json(result);
    }
  }
}
