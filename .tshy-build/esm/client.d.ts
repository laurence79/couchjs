import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, QueryOptions, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions } from './types.js';
export declare class CouchDBClient {
    private baseUrl;
    constructor(baseUrl?: string);
    private request;
    getServerInfo(): Promise<any>;
    getAllDatabases(): Promise<string[]>;
    createDatabase(name: string): Promise<CouchResponse>;
    getDatabaseInfo(name: string): Promise<any>;
    deleteDatabase(name: string): Promise<CouchResponse>;
    createDocument(dbName: string, doc: CouchDocument): Promise<CouchResponse>;
    getDocument(dbName: string, docId: string): Promise<CouchDocument>;
    updateDocument(dbName: string, docId: string, doc: CouchDocument, rev?: string): Promise<CouchResponse>;
    deleteDocument(dbName: string, docId: string, rev?: string): Promise<CouchResponse>;
    headDocument(dbName: string, docId: string, rev?: string): Promise<Response>;
    copyDocument(dbName: string, sourceDocId: string, targetDocId: string, targetRev?: string): Promise<CouchResponse>;
    bulkDocs(dbName: string, docs: CouchDocument[]): Promise<CouchBulkResponse>;
    getAllDocs(dbName: string, options?: QueryOptions): Promise<CouchViewResponse>;
    getChanges(dbName: string, options?: ChangesOptions): Promise<ChangesResponse>;
    getDesignDocument(dbName: string, designDocName: string): Promise<DesignDocument>;
    createDesignDocument(dbName: string, designDoc: DesignDocument): Promise<CouchResponse>;
    updateDesignDocument(dbName: string, designDocName: string, designDoc: DesignDocument, rev?: string): Promise<CouchResponse>;
    deleteDesignDocument(dbName: string, designDocName: string, rev: string): Promise<CouchResponse>;
    queryView(dbName: string, designDocName: string, viewName: string, options?: ViewOptions): Promise<ViewResponse>;
    /**
     * Start replication
     */
    replicate(options: {
        source: string;
        target: string;
        continuous?: boolean;
        filter?: string;
        query_params?: Record<string, any>;
        doc_ids?: string[];
        since?: string;
        create_target?: boolean;
        checkpoint_interval?: number;
        batch_size?: number;
    }): Promise<any>;
    /**
     * Get active tasks
     */
    getActiveTasks(): Promise<any[]>;
    /**
     * Get all replicator documents
     */
    getReplicatorDocs(): Promise<any>;
    /**
     * Create a replicator document
     */
    createReplicatorDoc(doc: any): Promise<any>;
    /**
     * Get a specific replicator document
     */
    getReplicatorDoc(docId: string): Promise<any>;
    /**
     * Update a replicator document
     */
    updateReplicatorDoc(docId: string, doc: any, rev?: string): Promise<any>;
    /**
     * Delete a replicator document
     */
    deleteReplicatorDoc(docId: string, rev: string): Promise<any>;
    /**
     * Cancel a replication by updating the document with cancel: true
     */
    cancelReplication(docId: string, rev: string): Promise<any>;
    /**
     * Get scheduler jobs
     */
    getSchedulerJobs(): Promise<any>;
    /**
     * Get scheduler docs
     */
    getSchedulerDocs(): Promise<any>;
    /**
     * Get a local document
     */
    getLocalDocument(dbName: string, docId: string): Promise<any>;
    /**
     * Create or update a local document
     */
    createOrUpdateLocalDocument(dbName: string, docId: string, doc: any, rev?: string): Promise<any>;
    /**
     * Delete a local document
     */
    deleteLocalDocument(dbName: string, docId: string, rev: string): Promise<any>;
}
//# sourceMappingURL=client.d.ts.map