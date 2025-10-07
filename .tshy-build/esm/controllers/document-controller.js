export class DocumentController {
    constructor(databaseManager) {
        this.databaseManager = databaseManager;
    }
    apply(app) {
        // Document operations
        app.get('/:db/_all_docs', this.getAllDocs.bind(this));
        app.post('/:db/_bulk_docs', this.bulkDocs.bind(this));
        app.head('/:db/:docid', this.headDocument.bind(this));
        app.get('/:db/:docid', this.getDocument.bind(this));
        app.put('/:db/:docid', this.createOrUpdateDocument.bind(this));
        app.delete('/:db/:docid', this.deleteDocument.bind(this));
        app.copy('/:db/:docid', this.copyDocument.bind(this));
        app.post('/:db', this.createDocument.bind(this));
        // Attachment operations
        app.put('/:db/:docid/:attname', this.putAttachment.bind(this));
        app.get('/:db/:docid/:attname', this.getAttachment.bind(this));
        app.delete('/:db/:docid/:attname', this.deleteAttachment.bind(this));
        app.head('/:db/:docid/:attname', this.headAttachment.bind(this));
    }
    getAllDocs(req, res) {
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
            limit: req.query.limit ? parseInt(req.query.limit) : undefined,
            skip: req.query.skip ? parseInt(req.query.skip) : undefined,
            key: req.query.key,
            keys: req.query.keys ? JSON.parse(req.query.keys) : undefined
        };
        res.json(database.allDocs(options));
    }
    bulkDocs(req, res) {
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
    getDocument(req, res) {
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
    headDocument(req, res) {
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
    createOrUpdateDocument(req, res) {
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
        const doc = req.body;
        const rev = req.query.rev;
        // Check if document exists
        const existingDoc = database.getDocument(docId);
        let result;
        if (existingDoc) {
            // Document exists, update it
            result = database.updateDocument(docId, doc, rev);
        }
        else {
            // Document doesn't exist, create it
            result = database.createDocument(doc, docId);
        }
        if (result.ok) {
            res.status(201).json(result);
        }
        else {
            const status = result.error === 'not_found' ? 404 :
                result.error === 'conflict' ? 409 : 500;
            res.status(status).json(result);
        }
    }
    deleteDocument(req, res) {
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
        const rev = req.query.rev;
        const result = database.deleteDocument(docId, rev);
        if (result.ok) {
            res.json(result);
        }
        else {
            const status = result.error === 'not_found' ? 404 :
                result.error === 'conflict' ? 409 : 500;
            res.status(status).json(result);
        }
    }
    copyDocument(req, res) {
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
        const destination = req.headers.destination;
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
                }
                else {
                    const status = result.error === 'not_found' ? 404 :
                        result.error === 'conflict' ? 409 : 500;
                    res.status(status).json(result);
                }
            }
            else {
                // Create new document
                const result = database.createDocument(copiedDoc, targetDocId);
                if (result.ok) {
                    res.set('Location', `/${dbName}/${targetDocId}`);
                    res.status(201).json(result);
                }
                else {
                    const status = result.error === 'conflict' ? 409 : 500;
                    res.status(status).json(result);
                }
            }
        }
        catch (error) {
            res.status(400).json({
                error: 'bad_request',
                reason: error.message
            });
        }
    }
    createDocument(req, res) {
        const dbName = req.params.db;
        const database = this.databaseManager.getDatabase(dbName);
        if (!database) {
            res.status(404).json({
                error: 'not_found',
                reason: 'no_db_file'
            });
            return;
        }
        const doc = req.body;
        const result = database.createDocument(doc);
        if (result.ok) {
            res.status(201).json(result);
        }
        else {
            const status = result.error === 'conflict' ? 409 : 500;
            res.status(status).json(result);
        }
    }
    // Attachment handlers
    /**
     * PUT /{db}/{docid}/{attname} - Add or update an attachment
     */
    putAttachment(req, res) {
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
        const rev = req.query.rev || req.get('If-Match');
        // Get content type from header
        const contentType = req.get('Content-Type') || 'application/octet-stream';
        // Get the raw body as Buffer
        const data = Buffer.from(req.body);
        const result = database.addAttachment(docId, attachmentName, data, contentType, rev);
        if (result.ok) {
            res.status(201).json(result);
        }
        else {
            const status = result.error === 'not_found' ? 404 :
                result.error === 'conflict' ? 409 : 500;
            res.status(status).json(result);
        }
    }
    /**
     * GET /{db}/{docid}/{attname} - Get an attachment
     */
    getAttachment(req, res) {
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
    deleteAttachment(req, res) {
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
        const rev = req.query.rev || req.get('If-Match');
        const result = database.deleteAttachment(docId, attachmentName, rev);
        if (result.ok) {
            res.status(200).json(result);
        }
        else {
            const status = result.error === 'not_found' ? 404 :
                result.error === 'conflict' ? 409 : 500;
            res.status(status).json(result);
        }
    }
    /**
     * HEAD /{db}/{docid}/{attname} - Get attachment metadata
     */
    headAttachment(req, res) {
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
    parseRangeHeader(rangeHeader, contentLength) {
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
//# sourceMappingURL=document-controller.js.map