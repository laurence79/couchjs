export class CouchDBClient {
    constructor(baseUrl = 'http://localhost:5984') {
        this.baseUrl = baseUrl.replace(/\/$/, ''); // Remove trailing slash
    }
    async request(method, path, body, queryParams) {
        const url = new URL(path, this.baseUrl);
        if (queryParams) {
            Object.entries(queryParams).forEach(([key, value]) => {
                url.searchParams.set(key, value);
            });
        }
        const options = {
            method,
            headers: {
                'Content-Type': 'application/json',
            },
        };
        if (body) {
            options.body = JSON.stringify(body);
        }
        const response = await fetch(url.toString(), options);
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
        }
        return response.json();
    }
    async getServerInfo() {
        return this.request('GET', '/');
    }
    async getAllDatabases() {
        return this.request('GET', '/_all_dbs');
    }
    async createDatabase(name) {
        return this.request('PUT', `/${name}`);
    }
    async getDatabaseInfo(name) {
        return this.request('GET', `/${name}`);
    }
    async deleteDatabase(name) {
        return this.request('DELETE', `/${name}`);
    }
    async createDocument(dbName, doc) {
        return this.request('POST', `/${dbName}`, doc);
    }
    async getDocument(dbName, docId) {
        return this.request('GET', `/${dbName}/${docId}`);
    }
    async updateDocument(dbName, docId, doc, rev) {
        const queryParams = rev ? { rev } : undefined;
        return this.request('PUT', `/${dbName}/${docId}`, doc, queryParams);
    }
    async deleteDocument(dbName, docId, rev) {
        const queryParams = rev ? { rev } : undefined;
        return this.request('DELETE', `/${dbName}/${docId}`, undefined, queryParams);
    }
    async headDocument(dbName, docId, rev) {
        const url = new URL(`/${dbName}/${docId}`, this.baseUrl);
        if (rev) {
            url.searchParams.set('rev', rev);
        }
        const response = await fetch(url.toString(), { method: 'HEAD' });
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
        }
        return response;
    }
    async copyDocument(dbName, sourceDocId, targetDocId, targetRev) {
        const url = new URL(`/${dbName}/${sourceDocId}`, this.baseUrl);
        const headers = {
            'Content-Type': 'application/json',
        };
        // Set the destination header
        const destination = targetRev ? `${targetDocId}?rev=${targetRev}` : targetDocId;
        headers['Destination'] = destination;
        const response = await fetch(url.toString(), {
            method: 'COPY',
            headers,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
        }
        return response.json();
    }
    async bulkDocs(dbName, docs) {
        return this.request('POST', `/${dbName}/_bulk_docs`, { docs });
    }
    async getAllDocs(dbName, options = {}) {
        const queryParams = {};
        if (options.include_docs)
            queryParams.include_docs = 'true';
        if (options.descending)
            queryParams.descending = 'true';
        if (options.startkey !== undefined)
            queryParams.startkey = JSON.stringify(options.startkey);
        if (options.endkey !== undefined)
            queryParams.endkey = JSON.stringify(options.endkey);
        if (options.limit !== undefined)
            queryParams.limit = options.limit.toString();
        if (options.skip !== undefined)
            queryParams.skip = options.skip.toString();
        if (options.key !== undefined)
            queryParams.key = JSON.stringify(options.key);
        if (options.keys)
            queryParams.keys = JSON.stringify(options.keys);
        return this.request('GET', `/${dbName}/_all_docs`, undefined, queryParams);
    }
    async getChanges(dbName, options = {}) {
        const queryParams = {};
        if (options.include_docs)
            queryParams.include_docs = 'true';
        if (options.descending)
            queryParams.descending = 'true';
        if (options.since)
            queryParams.since = options.since;
        if (options.limit !== undefined)
            queryParams.limit = options.limit.toString();
        if (options.feed)
            queryParams.feed = options.feed;
        if (options.timeout !== undefined)
            queryParams.timeout = options.timeout.toString();
        if (options.heartbeat !== undefined)
            queryParams.heartbeat = options.heartbeat.toString();
        if (options.filter)
            queryParams.filter = options.filter;
        if (options.doc_ids)
            queryParams.doc_ids = JSON.stringify(options.doc_ids);
        if (options.conflicts)
            queryParams.conflicts = 'true';
        if (options.style)
            queryParams.style = options.style;
        return this.request('GET', `/${dbName}/_changes`, undefined, queryParams);
    }
    // Design document methods
    async getDesignDocument(dbName, designDocName) {
        return this.request('GET', `/${dbName}/_design/${designDocName}`);
    }
    async createDesignDocument(dbName, designDoc) {
        return this.request('PUT', `/${dbName}/_design/${designDoc._id.replace('_design/', '')}`, designDoc);
    }
    async updateDesignDocument(dbName, designDocName, designDoc, rev) {
        const queryParams = {};
        if (rev)
            queryParams.rev = rev;
        return this.request('PUT', `/${dbName}/_design/${designDocName}`, designDoc, queryParams);
    }
    async deleteDesignDocument(dbName, designDocName, rev) {
        return this.request('DELETE', `/${dbName}/_design/${designDocName}`, undefined, { rev });
    }
    // View methods
    async queryView(dbName, designDocName, viewName, options = {}) {
        const queryParams = {};
        if (options.key !== undefined)
            queryParams.key = JSON.stringify(options.key);
        if (options.keys)
            queryParams.keys = JSON.stringify(options.keys);
        if (options.startkey !== undefined)
            queryParams.startkey = JSON.stringify(options.startkey);
        if (options.endkey !== undefined)
            queryParams.endkey = JSON.stringify(options.endkey);
        if (options.startkey_docid)
            queryParams.startkey_docid = options.startkey_docid;
        if (options.endkey_docid)
            queryParams.endkey_docid = options.endkey_docid;
        if (options.limit !== undefined)
            queryParams.limit = options.limit.toString();
        if (options.skip !== undefined)
            queryParams.skip = options.skip.toString();
        if (options.descending)
            queryParams.descending = 'true';
        if (options.include_docs)
            queryParams.include_docs = 'true';
        if (options.reduce !== undefined)
            queryParams.reduce = options.reduce.toString();
        if (options.group)
            queryParams.group = 'true';
        if (options.group_level !== undefined)
            queryParams.group_level = options.group_level.toString();
        if (options.stale)
            queryParams.stale = options.stale;
        if (options.update_seq)
            queryParams.update_seq = 'true';
        return this.request('GET', `/${dbName}/_design/${designDocName}/_view/${viewName}`, undefined, queryParams);
    }
    /**
     * Start replication
     */
    async replicate(options) {
        return this.request('POST', '/_replicate', options);
    }
    /**
     * Get active tasks
     */
    async getActiveTasks() {
        return this.request('GET', '/_active_tasks');
    }
    /**
     * Get all replicator documents
     */
    async getReplicatorDocs() {
        return this.request('GET', '/_replicator');
    }
    /**
     * Create a replicator document
     */
    async createReplicatorDoc(doc) {
        return this.request('POST', '/_replicator', doc);
    }
    /**
     * Get a specific replicator document
     */
    async getReplicatorDoc(docId) {
        return this.request('GET', `/_replicator/${docId}`);
    }
    /**
     * Update a replicator document
     */
    async updateReplicatorDoc(docId, doc, rev) {
        const params = rev ? `?rev=${rev}` : '';
        return this.request('PUT', `/_replicator/${docId}${params}`, doc);
    }
    /**
     * Delete a replicator document
     */
    async deleteReplicatorDoc(docId, rev) {
        return this.request('DELETE', `/_replicator/${docId}?rev=${rev}`);
    }
    /**
     * Cancel a replication by updating the document with cancel: true
     */
    async cancelReplication(docId, rev) {
        return this.updateReplicatorDoc(docId, { cancel: true }, rev);
    }
    /**
     * Get scheduler jobs
     */
    async getSchedulerJobs() {
        return this.request('GET', '/_scheduler/jobs');
    }
    /**
     * Get scheduler docs
     */
    async getSchedulerDocs() {
        return this.request('GET', '/_scheduler/docs');
    }
    /**
     * Get a local document
     */
    async getLocalDocument(dbName, docId) {
        return this.request('GET', `/${dbName}/_local/${docId}`);
    }
    /**
     * Create or update a local document
     */
    async createOrUpdateLocalDocument(dbName, docId, doc, rev) {
        const params = rev ? `?rev=${rev}` : '';
        return this.request('PUT', `/${dbName}/_local/${docId}${params}`, doc);
    }
    /**
     * Delete a local document
     */
    async deleteLocalDocument(dbName, docId, rev) {
        return this.request('DELETE', `/${dbName}/_local/${docId}?rev=${rev}`);
    }
}
//# sourceMappingURL=client.js.map