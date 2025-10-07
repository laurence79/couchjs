export class LocalDocumentController {
    constructor(databaseManager, startTime) {
        this.databaseManager = databaseManager;
        this.startTime = startTime;
    }
    apply(app) {
        // Local document endpoints
        app.get('/:db/_local/:docid', this.getLocalDocument.bind(this));
        app.put('/:db/_local/:docid', this.createOrUpdateLocalDocument.bind(this));
        app.delete('/:db/_local/:docid', this.deleteLocalDocument.bind(this));
    }
    getLocalDocument(req, res) {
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
    createOrUpdateLocalDocument(req, res) {
        const dbName = req.params.db;
        const docId = `_local/${req.params.docid}`;
        const doc = req.body;
        const rev = req.query.rev;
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
        }
        else {
            // Create new document
            result = database.createDocument({ ...doc, _id: docId }, docId);
        }
        if (result.ok) {
            res.json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    deleteLocalDocument(req, res) {
        const dbName = req.params.db;
        const docId = `_local/${req.params.docid}`;
        const rev = req.query.rev;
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
        }
        else {
            res.status(400).json(result);
        }
    }
}
//# sourceMappingURL=local-document-controller.js.map