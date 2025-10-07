import { ViewIndex } from './view-index.js';
export class ViewEngine {
    constructor() {
        this.indexes = new Map();
    }
    /**
     * Create or update a view index from a design document
     */
    updateDesignDocument(designDoc, updateSeq, allDocuments) {
        for (const [viewName, viewDef] of Object.entries(designDoc.views)) {
            const indexKey = `${designDoc._id}/${viewName}`;
            // Create new index
            const index = new ViewIndex(viewName, viewDef.map, viewDef.reduce);
            this.indexes.set(indexKey, index);
            // If we have existing documents, populate the index
            if (allDocuments) {
                for (const doc of allDocuments) {
                    if (!doc._deleted) {
                        index.updateDocument(doc, updateSeq);
                    }
                }
            }
        }
    }
    /**
     * Remove a design document and all its view indexes
     */
    removeDesignDocument(designDocId) {
        const keysToDelete = [];
        for (const key of this.indexes.keys()) {
            if (key.startsWith(`${designDocId}/`)) {
                keysToDelete.push(key);
            }
        }
        for (const key of keysToDelete) {
            this.indexes.delete(key);
        }
    }
    /**
     * Update a document in all relevant view indexes
     */
    updateDocument(doc, updateSeq) {
        for (const index of this.indexes.values()) {
            index.updateDocument(doc, updateSeq);
        }
    }
    /**
     * Remove a document from all view indexes
     */
    removeDocument(docId) {
        for (const index of this.indexes.values()) {
            index.removeDocument(docId);
        }
    }
    /**
     * Query a view
     */
    queryView(designDocId, viewName, options = {}) {
        const indexKey = `${designDocId}/${viewName}`;
        const index = this.indexes.get(indexKey);
        if (!index) {
            // Check if it's a design document issue or view issue
            const hasDesignDoc = Array.from(this.indexes.keys()).some(key => key.startsWith(`${designDocId}/`));
            if (!hasDesignDoc) {
                throw new Error('Design document not found');
            }
            else {
                throw new Error('View not found');
            }
        }
        // Get entries based on query options
        let entries;
        if (options.key !== undefined) {
            entries = index.getEntryByKey(options.key);
        }
        else if (options.keys && options.keys.length > 0) {
            entries = index.getEntriesByKeys(options.keys);
        }
        else {
            entries = index.getEntriesInRange(options.startkey, options.endkey, options.startkey_docid, options.endkey_docid);
        }
        // Apply reduce if specified and not disabled
        if (options.reduce !== false) {
            entries = index.reduceEntries(entries, options.group, options.group_level);
        }
        // Apply sorting
        if (options.descending) {
            entries.sort((a, b) => index['compareKeys'](b.key, a.key));
        }
        else {
            entries.sort((a, b) => index['compareKeys'](a.key, b.key));
        }
        // Apply pagination
        const offset = options.skip || 0;
        const limit = options.limit || entries.length;
        const paginatedEntries = entries.slice(offset, offset + limit);
        // Include documents if requested
        if (options.include_docs && options.reduce !== false) {
            // Note: We can't include docs when reduce is enabled
            // This matches CouchDB behavior
        }
        else if (options.include_docs) {
            // Documents are already included in the entries
        }
        const response = {
            total_rows: entries.length,
            offset,
            rows: paginatedEntries.map(entry => ({
                id: entry.id,
                key: entry.key,
                value: entry.value,
                doc: options.include_docs ? entry.doc : undefined
            }))
        };
        // Add update sequence if requested
        if (options.update_seq) {
            response.update_seq = index.getUpdateSeq();
        }
        return response;
    }
    /**
     * Clear all view indexes
     */
    clear() {
        for (const index of this.indexes.values()) {
            index.clear();
        }
        this.indexes.clear();
    }
    /**
     * Get all view index keys (for debugging)
     */
    getViewKeys() {
        return Array.from(this.indexes.keys());
    }
}
//# sourceMappingURL=view-engine.js.map