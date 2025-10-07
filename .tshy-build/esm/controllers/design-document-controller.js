export class DesignDocumentController {
    constructor(databaseManager) {
        this.databaseManager = databaseManager;
    }
    apply(app) {
        // Design document operations
        app.get('/:db/_design/:ddoc', this.getDesignDocument.bind(this));
        app.put('/:db/_design/:ddoc', this.createOrUpdateDesignDocument.bind(this));
        app.delete('/:db/_design/:ddoc', this.deleteDesignDocument.bind(this));
        // View operations
        app.get('/:db/_design/:ddoc/_view/:view', this.queryView.bind(this));
    }
    getDesignDocument(req, res) {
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
    createOrUpdateDesignDocument(req, res) {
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
        const designDoc = {
            ...req.body,
            _id: ddocId,
            language: req.body.language || 'javascript'
        };
        // Check if design document exists
        const existing = database.getDesignDocument(ddocId);
        let result;
        if (existing) {
            // Update existing
            result = database.updateDesignDocument(ddocId, designDoc, req.query.rev);
        }
        else {
            // Create new
            result = database.createDesignDocument(designDoc);
        }
        if (result.ok) {
            res.status(201).json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    deleteDesignDocument(req, res) {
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
        const result = database.deleteDesignDocument(ddocId, req.query.rev);
        if (result.ok) {
            res.json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    queryView(req, res) {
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
        const options = {
            key: req.query.key ? JSON.parse(req.query.key) : undefined,
            keys: req.query.keys ? JSON.parse(req.query.keys) : undefined,
            startkey: req.query.startkey ? JSON.parse(req.query.startkey) : undefined,
            endkey: req.query.endkey ? JSON.parse(req.query.endkey) : undefined,
            startkey_docid: req.query.startkey_docid,
            endkey_docid: req.query.endkey_docid,
            limit: req.query.limit ? parseInt(req.query.limit) : undefined,
            skip: req.query.skip ? parseInt(req.query.skip) : undefined,
            descending: req.query.descending === 'true',
            include_docs: req.query.include_docs === 'true',
            reduce: req.query.reduce !== 'false',
            group: req.query.group === 'true',
            group_level: req.query.group_level ? parseInt(req.query.group_level) : undefined,
            stale: req.query.stale,
            update_seq: req.query.update_seq === 'true'
        };
        try {
            const result = database.queryView(ddocId, viewName, options);
            res.json(result);
        }
        catch (error) {
            res.status(404).json({
                error: 'not_found',
                reason: error.message
            });
        }
    }
}
//# sourceMappingURL=design-document-controller.js.map