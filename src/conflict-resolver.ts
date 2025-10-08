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
   * Determine the winning revision between two documents
   * Uses CouchDB's deterministic conflict resolution algorithm
   */
  determineWinner(doc1: CouchDocument, doc2: CouchDocument): string {
    // CouchDB uses a deterministic algorithm: higher revision number wins,
    // if equal, lexicographically larger revision ID wins
    const rev1 = doc1._rev!;
    const rev2 = doc2._rev!;
    
    const parts1 = rev1.split('-', 2);
    const parts2 = rev2.split('-', 2);
    
    // If either revision doesn't have a dash, treat it as invalid
    // and prefer the valid one
    const hasValidFormat1 = parts1.length === 2 && !isNaN(parseInt(parts1[0]));
    const hasValidFormat2 = parts2.length === 2 && !isNaN(parseInt(parts2[0]));
    
    if (hasValidFormat1 && !hasValidFormat2) {
      return rev1;
    } else if (!hasValidFormat1 && hasValidFormat2) {
      return rev2;
    } else if (!hasValidFormat1 && !hasValidFormat2) {
      // Neither has valid format, compare lexicographically
      return rev1 > rev2 ? rev1 : rev2;
    }
    
    const revNum1 = parseInt(parts1[0]);
    const revNum2 = parseInt(parts2[0]);
    const hash1 = parts1[1];
    const hash2 = parts2[1];
    
    if (revNum1 > revNum2) {
      return rev1;
    } else if (revNum2 > revNum1) {
      return rev2;
    } else {
      // Same revision number, compare hashes lexicographically
      return hash1 > hash2 ? rev1 : rev2;
    }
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
  removeAllConflicts(docId: string): void {
    this.conflicts.delete(docId);
  }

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
