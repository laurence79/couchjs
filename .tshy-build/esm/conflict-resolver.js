export class ConflictResolver {
    constructor() {
        this.conflicts = new Map();
    }
    /**
     * Record a conflict between revisions
     */
    recordConflict(docId, winningRev, losingRev, conflictingDoc) {
        const existing = this.conflicts.get(docId);
        if (existing) {
            // Add to existing conflict
            if (!existing.losingRevs.includes(losingRev)) {
                existing.losingRevs.push(losingRev);
                if (conflictingDoc) {
                    existing.conflictingDocs.set(losingRev, conflictingDoc);
                }
            }
            existing.conflictRevs = [...existing.losingRevs];
        }
        else {
            // Create new conflict
            const conflictingDocs = new Map();
            if (conflictingDoc) {
                conflictingDocs.set(losingRev, conflictingDoc);
            }
            this.conflicts.set(docId, {
                docId,
                winningRev,
                losingRevs: [losingRev],
                conflictRevs: [losingRev],
                conflictingDocs
            });
        }
    }
    /**
     * Resolve a conflict by choosing a winning revision
     */
    resolveConflict(docId, winningRev, resolvedDoc, deleted = false) {
        const conflict = this.conflicts.get(docId);
        if (!conflict) {
            throw new Error(`No conflict found for document ${docId}`);
        }
        // Remove from conflicts map
        this.conflicts.delete(docId);
        return {
            docId,
            winningRev,
            resolvedDoc,
            deleted
        };
    }
    /**
     * Get all conflicts for a document
     */
    getConflicts(docId) {
        return this.conflicts.get(docId) || null;
    }
    /**
     * Get all documents with conflicts
     */
    getAllConflicts() {
        return Array.from(this.conflicts.values());
    }
    /**
     * Check if a document has conflicts
     */
    hasConflicts(docId) {
        return this.conflicts.has(docId);
    }
    /**
     * Get conflict revisions for a document (for changes feed)
     */
    getConflictRevs(docId) {
        const conflict = this.conflicts.get(docId);
        return conflict ? conflict.conflictRevs : [];
    }
    /**
     * Get a conflicting document by revision
     */
    getConflictingDoc(docId, rev) {
        const conflict = this.conflicts.get(docId);
        return conflict ? conflict.conflictingDocs.get(rev) || null : null;
    }
    /**
     * Get all conflicting documents for a document
     */
    getAllConflictingDocs(docId) {
        const conflict = this.conflicts.get(docId);
        if (!conflict)
            return [];
        return Array.from(conflict.conflictingDocs.values());
    }
    /**
     * Determine the winning revision using CouchDB's algorithm
     * CouchDB uses a deterministic algorithm based on revision comparison
     */
    determineWinningRevision(rev1, rev2) {
        // CouchDB's algorithm: compare revisions as strings
        // The "higher" revision (lexicographically) wins
        return rev1 > rev2 ? rev1 : rev2;
    }
    /**
     * Clear all conflicts
     */
    clear() {
        this.conflicts.clear();
    }
    /**
     * Dispose of all resources
     */
    dispose() {
        this.clear();
    }
}
//# sourceMappingURL=conflict-resolver.js.map