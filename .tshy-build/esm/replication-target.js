export class ReplicationTarget {
    constructor(info) {
        this.info = info;
    }
    getInfo() {
        return this.info;
    }
    isLocal() {
        return this instanceof LocalReplicationTarget;
    }
    isRemote() {
        return this instanceof RemoteReplicationTarget;
    }
}
export class LocalReplicationTarget extends ReplicationTarget {
    constructor(info, database) {
        super(info);
        this.database = database;
    }
    async getChanges(options) {
        return this.database.changes(options);
    }
    async getDocument(docId) {
        return this.database.getDocument(docId);
    }
    async putDocument(docId, doc) {
        const result = this.database.replicateDocument(doc);
        return result.ok;
    }
    async deleteDocument(docId, rev) {
        const result = this.database.deleteDocument(docId, rev);
        return result.ok;
    }
    async createDatabase() {
        // Local database already exists
        return true;
    }
    async ensureFullCommit() {
        // For local databases, all changes are already "committed" in memory
        return true;
    }
}
export class RemoteReplicationTarget extends ReplicationTarget {
    async getChanges(options) {
        const params = new URLSearchParams();
        if (options.since !== undefined)
            params.append('since', options.since);
        if (options.limit !== undefined)
            params.append('limit', options.limit.toString());
        if (options.include_docs !== undefined)
            params.append('include_docs', options.include_docs.toString());
        if (options.descending !== undefined)
            params.append('descending', options.descending.toString());
        if (options.conflicts !== undefined)
            params.append('conflicts', options.conflicts.toString());
        if (options.doc_ids !== undefined)
            params.append('doc_ids', JSON.stringify(options.doc_ids));
        const url = `${this.info.url}/_changes?${params.toString()}`;
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to fetch changes from ${this.info.url}: ${response.status}`);
        }
        return response.json();
    }
    async getDocument(docId) {
        const url = `${this.info.url}/${docId}`;
        const response = await fetch(url);
        if (response.status === 404) {
            return null;
        }
        if (!response.ok) {
            throw new Error(`Failed to fetch document ${docId} from ${this.info.url}: ${response.status}`);
        }
        return response.json();
    }
    async putDocument(docId, doc) {
        const url = `${this.info.url}/${docId}`;
        const response = await fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(doc)
        });
        return response.ok;
    }
    async deleteDocument(docId, rev) {
        const url = `${this.info.url}/${docId}?rev=${rev}`;
        const response = await fetch(url, { method: 'DELETE' });
        return response.ok;
    }
    async createDatabase() {
        const url = this.info.url;
        const response = await fetch(url, { method: 'PUT' });
        return response.ok;
    }
    async ensureFullCommit() {
        const url = `${this.info.url}/_ensure_full_commit`;
        const response = await fetch(url, { method: 'POST' });
        return response.ok;
    }
}
export class ReplicationTargetFactory {
    static async create(url, getDatabaseFn, currentServerUuid) {
        const info = this.parseUrl(url);
        // If we have a current server UUID, check if the target URL points to the same server
        if (currentServerUuid) {
            try {
                const targetServerUuid = await this.getServerUuid(info);
                if (targetServerUuid === currentServerUuid) {
                    // This is the same server instance, create a local target
                    if (getDatabaseFn) {
                        const database = getDatabaseFn(info.host, info.port, info.database);
                        if (database) {
                            return new LocalReplicationTarget(info, database);
                        }
                    }
                }
            }
            catch (error) {
                // If we can't get the server UUID (network error, etc.), fall back to remote
                console.warn(`Could not determine if ${url} is local (${error}), treating as remote`);
            }
        }
        // Default to remote target
        return new RemoteReplicationTarget(info);
    }
    static async getServerUuid(info) {
        const serverUrl = `http://${info.host}:${info.port}/`;
        const response = await fetch(serverUrl);
        if (!response.ok) {
            throw new Error(`Failed to fetch server info: ${response.status} ${response.statusText}`);
        }
        const serverInfo = await response.json();
        return serverInfo.uuid;
    }
    static parseUrl(url) {
        try {
            const urlObj = new URL(url);
            return {
                url,
                host: urlObj.hostname,
                port: parseInt(urlObj.port) || 5984,
                database: urlObj.pathname.substring(1) // Remove leading slash
            };
        }
        catch (error) {
            throw new Error(`Invalid database URL: ${url}`);
        }
    }
}
//# sourceMappingURL=replication-target.js.map