import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, CouchDatabaseInfo, QueryOptions, ChangeEvent, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions, CouchAttachment } from './types.js';
import { DocumentStore } from './document-store.js';
import { ViewEngine } from './view-engine.js';
import { ChangesFeed } from './changes-feed.js';
import { SecurityObject, DEFAULT_SECURITY_OBJECT } from './security.js';

/**
 * Database class acts as a facade to manage the lifecycle of DocumentStore and ViewEngine.
 * It provides the high-level database operations interface while delegating
 * storage and indexing to specialized components.
 */
export class Database {
  private name: string;
  private documentStore: DocumentStore;
  private viewEngine: ViewEngine;
  private securityObject: SecurityObject;

  constructor(name: string) {
    this.name = name;
    this.documentStore = new DocumentStore();
    this.viewEngine = new ViewEngine(this.documentStore);
    this.securityObject = JSON.parse(JSON.stringify(DEFAULT_SECURITY_OBJECT));
  }

  /**
   * Get the document store (for internal use)
   */
  public getDocumentStore(): DocumentStore {
    return this.documentStore;
  }

  public getName(): string {
    return this.name;
  }

  public getInfo(): CouchDatabaseInfo {
    const docCount = this.documentStore.getDocumentCount();
    const docDelCount = this.documentStore.getDeletedDocumentCount();
    const updateSeq = this.documentStore.getUpdateSeq();
    
    return {
      db_name: this.name,
      doc_count: docCount,
      doc_del_count: docDelCount,
      update_seq: updateSeq,
      purge_seq: 0,
      compact_running: false,
      disk_size: 0,
      data_size: 0,
      instance_start_time: new Date().toISOString(),
      disk_format_version: 8,
      committed_update_seq: updateSeq
    };
  }

  // ========== Document Operations ==========

  public createDocument(doc: CouchDocument, docId?: string): CouchResponse {
    return this.documentStore.createDocument(doc, docId);
  }

  public getDocument(id: string, includeConflicts: boolean = false): CouchDocument | null {
    const doc = this.documentStore.getDocument(id);
    if (!doc) {
      return null;
    }
    
    const result = { ...doc };
    
    // Include conflict revisions if requested
    if (includeConflicts) {
      const conflictRevs = this.documentStore.getConflictResolver().getConflictRevs(id);
      if (conflictRevs.length > 0) {
        result._conflicts = conflictRevs;
      }
    } else {
      // Remove _conflicts field if not requested
      delete result._conflicts;
    }
    
    return result;
  }

  public updateDocument(id: string, doc: CouchDocument, rev?: string): CouchResponse {
    return this.documentStore.updateDocument(id, doc, rev);
  }

  public deleteDocument(id: string, rev?: string): CouchResponse {
    return this.documentStore.deleteDocument(id, rev);
  }

  public getAllDocuments(): CouchDocument[] {
    return this.documentStore.getAllDocuments();
  }

  // ========== Bulk Operations ==========

  public bulkDocs(docs: CouchDocument[], options: { new_edits?: boolean } = { new_edits: true }): CouchBulkResponse {
    const results: Array<{
      id: string;
      rev?: string;
      error?: string;
      reason?: string;
    }> = [];

    for (const doc of docs) {
      let result: CouchResponse;
      
      if (options.new_edits !== false) {
        // Normal bulk operation - create or update documents
        const existing = this.documentStore.getDocument(doc._id!);
        if (existing) {
          result = this.documentStore.updateDocument(doc._id!, doc, doc._rev);
        } else {
          result = this.documentStore.createDocument(doc, doc._id);
        }
      } else {
        // Replication mode - handle conflicts
        result = this.documentStore.replicateDocument(doc, options);
      }
      
      // Map CouchResponse to the expected format
      results.push({
        id: result.id || '',
        rev: result.rev,
        error: result.error,
        reason: result.reason
      });
    }

    return { results };
  }

  // ========== Querying ==========

  public allDocs(options: QueryOptions = {}): CouchViewResponse {
    return this.queryDocuments(options);
  }

  public queryDocuments(options: QueryOptions = {}): CouchViewResponse {
    const allDocs = this.documentStore.getAllDocuments();
    
    // Apply filtering
    let filtered = allDocs;

    if (options.key) {
      filtered = filtered.filter(doc => doc._id === options.key);
    }

    if (options.keys) {
      filtered = filtered.filter(doc => options.keys!.includes(doc._id!));
    }

    if (options.startkey) {
      filtered = filtered.filter(doc => doc._id! >= options.startkey!);
    }

    if (options.endkey) {
      filtered = filtered.filter(doc => doc._id! <= options.endkey!);
    }

    // Sort by ID
    const sorted = filtered.sort((a, b) => {
      if (options.descending) {
        return b._id!.localeCompare(a._id!);
      }
      return a._id!.localeCompare(b._id!);
    });

    // Apply skip and limit
    const skip = options.skip || 0;
    const limit = options.limit;
    const paginated = limit ? sorted.slice(skip, skip + limit) : sorted.slice(skip);

    // Format results
    const rows = paginated.map(doc => ({
      id: doc._id!,
      key: doc._id!,
      value: { rev: doc._rev! },
      ...(options.include_docs && { doc })
    }));

    return {
      total_rows: allDocs.length, // Total docs in DB, not filtered count
      offset: skip,
      rows
    };
  }

  // ========== Design Documents & Views ==========

  public getDesignDocument(designDocId: string): DesignDocument | null {
    const doc = this.documentStore.getDocument(designDocId);
    if (!doc || !designDocId.startsWith('_design/')) {
      return null;
    }
    return doc as DesignDocument;
  }

  public queryView(designDocId: string, viewName: string, options: ViewOptions = {}): ViewResponse {
    return this.viewEngine.queryView(designDocId, viewName, options);
  }

  // ========== Purge ==========

  public purgeDocuments(docRevs: Record<string, string[]>): { purge_seq: number | null; purged: Record<string, string[]> } {
    return this.documentStore.purgeDocuments(docRevs, this.viewEngine);
  }

  // ========== Changes Feed ==========

  /**
   * Get the changes feed for pub/sub functionality
   */
  public getChangesFeed(): ChangesFeed {
    return this.documentStore.getChangesFeed();
  }

  /**
   * Get changes since a sequence number (alias for getChanges)
   */
  public changes(options: ChangesOptions = {}): ChangesResponse {
    return this.getChanges(options);
  }

  /**
   * Get changes since a sequence number
   */
  public getChanges(options: ChangesOptions = {}): ChangesResponse {
    const changes = this.documentStore.getChangesFeed().getChanges(options);
    
    // Add conflicts to documents if requested
    if (options.conflicts && options.include_docs) {
      for (const change of changes.results) {
        if (change.doc && change.doc._id) {
          const conflictRevs = this.documentStore.getConflictResolver().getConflictRevs(change.doc._id);
          if (conflictRevs.length > 0) {
            change.doc._conflicts = conflictRevs;
          }
        }
      }
    }
    
    return changes;
  }

  // ========== Attachments ==========

  public addAttachment(docId: string, attachmentName: string, data: Buffer, contentType: string, rev?: string): CouchResponse {
    return this.documentStore.addAttachment(docId, attachmentName, data, contentType, rev);
  }

  public getAttachment(docId: string, attachmentName: string): { data: Buffer; contentType: string; length: number } | null {
    return this.documentStore.getAttachment(docId, attachmentName);
  }

  public deleteAttachment(docId: string, attachmentName: string, rev?: string): CouchResponse {
    return this.documentStore.deleteAttachment(docId, attachmentName, rev);
  }

  public getAttachmentInfo(docId: string, attachmentName: string): { contentType: string; length: number } | null {
    return this.documentStore.getAttachmentInfo(docId, attachmentName);
  }

  // ========== Replication Support ==========

  /**
   * Check which revisions are missing (used by replication protocol)
   * Request format: { "docId": ["rev1", "rev2"], ... }
   * Response format: { "docId": { "missing": ["rev2"] }, ... }
   */
  public revsDiff(revsByDoc: Record<string, string[]>): Record<string, { missing: string[] }> {
    const result: Record<string, { missing: string[] }> = {};
    
    for (const [docId, revs] of Object.entries(revsByDoc)) {
      const doc = this.documentStore.getDocumentIncludingDeleted(docId);
      const missing: string[] = [];
      
      if (!doc) {
        // Document doesn't exist, all revisions are missing
        missing.push(...revs);
      } else {
        // Check each revision
        for (const rev of revs) {
          // A revision is missing if it's not the current revision
          // and not in the conflicts list
          if (doc._rev !== rev) {
            const conflicts = doc._conflicts || [];
            if (!conflicts.includes(rev)) {
              missing.push(rev);
            }
          }
        }
      }
      
      // Only include in result if there are missing revisions
      if (missing.length > 0) {
        result[docId] = { missing };
      }
    }
    
    return result;
  }

  /**
   * Replicate a document (used by replication system)
   */
  public replicateDocument(doc: CouchDocument, options: { new_edits?: boolean } = {}): CouchResponse {
    return this.documentStore.replicateDocument(doc, options);
  }

  /**
   * Get a document including deleted ones (used by replication)
   */
  public getDocumentIncludingDeleted(id: string): CouchDocument | null {
    const doc = this.documentStore.getDocumentIncludingDeleted(id);
    return doc || null;
  }

  // ========== Conflict Management ==========

  /**
   * Get the conflict resolver (for testing/debugging)
   */
  public getConflictResolver(): any {
    return this.documentStore.getConflictResolver();
  }

  /**
   * Resolve a conflict for a document
   */
  public resolveConflict(docId: string, winningRev: string, resolvedDoc?: CouchDocument, deleted: boolean = false): any {
    const resolution = this.documentStore.getConflictResolver().resolveConflict(docId, winningRev, resolvedDoc, deleted);
    // Return a CouchResponse-like object
    return {
      ok: true,
      id: resolution.docId,
      rev: resolution.winningRev
    };
  }

  /**
   * Get a conflicting document by revision
   */
  public getConflictingDoc(docId: string, rev: string): CouchDocument | null {
    return this.documentStore.getConflictResolver().getConflictingDoc(docId, rev);
  }

  /**
   * Get all conflicting documents for a document ID
   */
  public getAllConflictingDocs(docId: string): CouchDocument[] {
    return this.documentStore.getConflictResolver().getAllConflictingDocs(docId);
  }

  // ========== Security ==========

  /**
   * Get the security object for this database
   */
  public getSecurity(): SecurityObject {
    return JSON.parse(JSON.stringify(this.securityObject));
  }

  /**
   * Set the security object for this database
   */
  public setSecurity(security: SecurityObject): void {
    this.securityObject = JSON.parse(JSON.stringify(security));
  }

  // ========== Lifecycle Management ==========

  public [Symbol.dispose](): void {
    this.viewEngine[Symbol.dispose]();
    this.documentStore[Symbol.dispose]();
  }
}
