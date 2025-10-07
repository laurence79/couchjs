import { CouchDocument, DesignDocument, ViewResponse, ViewOptions } from './types.js';
export declare class ViewEngine {
    private indexes;
    /**
     * Create or update a view index from a design document
     */
    updateDesignDocument(designDoc: DesignDocument, updateSeq: number, allDocuments?: CouchDocument[]): void;
    /**
     * Remove a design document and all its view indexes
     */
    removeDesignDocument(designDocId: string): void;
    /**
     * Update a document in all relevant view indexes
     */
    updateDocument(doc: CouchDocument, updateSeq: number): void;
    /**
     * Remove a document from all view indexes
     */
    removeDocument(docId: string): void;
    /**
     * Query a view
     */
    queryView(designDocId: string, viewName: string, options?: ViewOptions): ViewResponse;
    /**
     * Clear all view indexes
     */
    clear(): void;
    /**
     * Get all view index keys (for debugging)
     */
    getViewKeys(): string[];
}
//# sourceMappingURL=view-engine.d.ts.map