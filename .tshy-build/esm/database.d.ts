import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, CouchDatabaseInfo, QueryOptions, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions } from './types.js';
import { ChangesFeed } from './changes-feed.js';
import { ConflictResolver } from './conflict-resolver.js';
export declare class InMemoryDatabase {
    private documents;
    private updateSeq;
    private name;
    private viewEngine;
    private changesFeed;
    private conflictResolver;
    constructor(name: string);
    getInfo(): CouchDatabaseInfo;
    createDocument(doc: CouchDocument, docId?: string): CouchResponse;
    getDocument(id: string, includeConflicts?: boolean): CouchDocument | null;
    updateDocument(id: string, doc: CouchDocument, rev?: string): CouchResponse;
    deleteDocument(id: string, rev?: string): CouchResponse;
    bulkDocs(docs: CouchDocument[]): CouchBulkResponse;
    allDocs(options?: QueryOptions): CouchViewResponse;
    private generateRev;
    changes(options?: ChangesOptions): ChangesResponse;
    clear(): void;
    getDocumentCount(): number;
    getAllDocuments(): CouchDocument[];
    getDesignDocument(designDocId: string): DesignDocument | null;
    createDesignDocument(designDoc: DesignDocument): CouchResponse;
    updateDesignDocument(designDocId: string, designDoc: DesignDocument, rev?: string): CouchResponse;
    deleteDesignDocument(designDocId: string, rev?: string): CouchResponse;
    queryView(designDocId: string, viewName: string, options?: ViewOptions): ViewResponse;
    /**
     * Get the changes feed for pub/sub functionality
     */
    getChangesFeed(): ChangesFeed;
    /**
     * Get the conflict resolver
     */
    getConflictResolver(): ConflictResolver;
    /**
     * Get a conflicting document by revision
     */
    getConflictingDoc(docId: string, rev: string): CouchDocument | null;
    /**
     * Get all conflicting documents for a document
     */
    getAllConflictingDocs(docId: string): CouchDocument[];
    /**
     * Replicate a document (handles conflicts like CouchDB replication)
     * This method stores conflicting revisions instead of rejecting them
     */
    replicateDocument(doc: CouchDocument): CouchResponse;
    /**
     * Resolve a conflict by choosing a winning revision
     */
    resolveConflict(docId: string, winningRev: string, resolvedDoc?: CouchDocument, deleted?: boolean): CouchResponse;
    /**
     * Dispose of all resources
     */
    dispose(): void;
}
//# sourceMappingURL=database.d.ts.map