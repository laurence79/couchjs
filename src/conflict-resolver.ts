import { CouchDocument } from './types.js';

export interface ConflictInfo {
  docId: string;
  winningRev: string;
  losingRevs: string[];
  conflictRevs: string[];
  conflictingDocs: Map<string, CouchDocument>; // Store the actual conflicting documents
}

export interface ConflictResolution {
  docId: string;
  winningRev: string;
  resolvedDoc?: CouchDocument;
  deleted?: boolean;
}

export class ConflictResolver {
  private conflicts: Map<string, ConflictInfo> = new Map();

  /**
   * Record a conflict between revisions
   */
  recordConflict(docId: string, winningRev: string, losingRev: string, conflictingDoc?: CouchDocument): void {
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
    } else {
      // Create new conflict
      const conflictingDocs = new Map<string, CouchDocument>();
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
  resolveConflict(docId: string, winningRev: string, resolvedDoc?: CouchDocument, deleted: boolean = false): ConflictResolution {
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
  getConflicts(docId: string): ConflictInfo | null {
    return this.conflicts.get(docId) || null;
  }

  /**
   * Get all documents with conflicts
   */
  getAllConflicts(): ConflictInfo[] {
    return Array.from(this.conflicts.values());
  }

  /**
   * Check if a document has conflicts
   */
  hasConflicts(docId: string): boolean {
    return this.conflicts.has(docId);
  }

  /**
   * Get conflict revisions for a document (for changes feed)
   */
  getConflictRevs(docId: string): string[] {
    const conflict = this.conflicts.get(docId);
    return conflict ? conflict.conflictRevs : [];
  }

  /**
   * Get a conflicting document by revision
   */
  getConflictingDoc(docId: string, rev: string): CouchDocument | null {
    const conflict = this.conflicts.get(docId);
    return conflict ? conflict.conflictingDocs.get(rev) || null : null;
  }

  /**
   * Get all conflicting documents for a document
   */
  getAllConflictingDocs(docId: string): CouchDocument[] {
    const conflict = this.conflicts.get(docId);
    if (!conflict) return [];
    
    return Array.from(conflict.conflictingDocs.values());
  }

  /**
   * Determine the winning revision using CouchDB's algorithm
   * CouchDB uses a deterministic algorithm based on revision comparison
   */
  determineWinningRevision(rev1: string, rev2: string): string {
    // CouchDB's algorithm: compare revisions as strings
    // The "higher" revision (lexicographically) wins
    return rev1 > rev2 ? rev1 : rev2;
  }

  /**
   * Clear all conflicts
   */
  clear(): void {
    this.conflicts.clear();
  }

  /**
   * Dispose of all resources
   */
  [Symbol.dispose](): void {
    this.clear();
  }
}
