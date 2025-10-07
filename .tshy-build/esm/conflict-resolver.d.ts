import { CouchDocument } from './types.js';
export interface ConflictInfo {
    docId: string;
    winningRev: string;
    losingRevs: string[];
    conflictRevs: string[];
    conflictingDocs: Map<string, CouchDocument>;
}
export interface ConflictResolution {
    docId: string;
    winningRev: string;
    resolvedDoc?: CouchDocument;
    deleted?: boolean;
}
export declare class ConflictResolver {
    private conflicts;
    /**
     * Record a conflict between revisions
     */
    recordConflict(docId: string, winningRev: string, losingRev: string, conflictingDoc?: CouchDocument): void;
    /**
     * Resolve a conflict by choosing a winning revision
     */
    resolveConflict(docId: string, winningRev: string, resolvedDoc?: CouchDocument, deleted?: boolean): ConflictResolution;
    /**
     * Get all conflicts for a document
     */
    getConflicts(docId: string): ConflictInfo | null;
    /**
     * Get all documents with conflicts
     */
    getAllConflicts(): ConflictInfo[];
    /**
     * Check if a document has conflicts
     */
    hasConflicts(docId: string): boolean;
    /**
     * Get conflict revisions for a document (for changes feed)
     */
    getConflictRevs(docId: string): string[];
    /**
     * Get a conflicting document by revision
     */
    getConflictingDoc(docId: string, rev: string): CouchDocument | null;
    /**
     * Get all conflicting documents for a document
     */
    getAllConflictingDocs(docId: string): CouchDocument[];
    /**
     * Determine the winning revision using CouchDB's algorithm
     * CouchDB uses a deterministic algorithm based on revision comparison
     */
    determineWinningRevision(rev1: string, rev2: string): string;
    /**
     * Clear all conflicts
     */
    clear(): void;
    /**
     * Dispose of all resources
     */
    dispose(): void;
}
//# sourceMappingURL=conflict-resolver.d.ts.map