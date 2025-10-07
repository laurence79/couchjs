import { v4 as uuidv4 } from 'uuid';
import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, CouchDatabaseInfo, QueryOptions, ChangeEvent, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions, CouchAttachment } from './types.js';
import { ViewEngine } from './view-engine.js';
import { ChangesFeed } from './changes-feed.js';
import { ConflictResolver } from './conflict-resolver.js';

export class InMemoryDatabase {
  private documents: Map<string, CouchDocument> = new Map();
  private updateSeq: number = 0;
  private name: string;
  private viewEngine: ViewEngine = new ViewEngine();
  private changesFeed: ChangesFeed = new ChangesFeed();
  private conflictResolver: ConflictResolver = new ConflictResolver();

  constructor(name: string) {
    this.name = name;
  }

  getInfo(): CouchDatabaseInfo {
    const docCount = this.documents.size;
    const docDelCount = Array.from(this.documents.values()).filter(doc => doc._deleted).length;
    
    return {
      db_name: this.name,
      doc_count: docCount,
      doc_del_count: docDelCount,
      update_seq: this.updateSeq,
      purge_seq: 0,
      compact_running: false,
      disk_size: 0,
      data_size: 0,
      instance_start_time: new Date().toISOString(),
      disk_format_version: 8,
      committed_update_seq: this.updateSeq
    };
  }

  createDocument(doc: CouchDocument, docId?: string): CouchResponse {
    try {
      const id = docId || doc._id || uuidv4();
      
      if (this.documents.has(id)) {
        return {
          ok: false,
          error: 'conflict',
          reason: 'Document update conflict'
        };
      }

      const newDoc: CouchDocument = {
        ...doc,
        _id: id,
        _rev: this.generateRev()
      };

      // Process inline attachments
      this.processInlineAttachments(newDoc);

      this.documents.set(id, newDoc);
      this.updateSeq++;

      // Update view indexes
      this.viewEngine.updateDocument(newDoc, this.updateSeq);

      // Record the change
      this.changesFeed.recordChange(id, newDoc._rev!, false, newDoc, this.updateSeq);

      return {
        ok: true,
        id: newDoc._id,
        rev: newDoc._rev
      };
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  getDocument(id: string, includeConflicts: boolean = false): CouchDocument | null {
    const doc = this.documents.get(id);
    if (!doc || doc._deleted) {
      return null;
    }
    
    const result = { ...doc };
    
    // Include conflict revisions if requested
    if (includeConflicts) {
      const conflictRevs = this.conflictResolver.getConflictRevs(id);
      if (conflictRevs.length > 0) {
        result._conflicts = conflictRevs;
      }
    } else {
      // Remove conflicts field if not requested
      delete result._conflicts;
    }
    
    return result;
  }

  updateDocument(id: string, doc: CouchDocument, rev?: string): CouchResponse {
    try {
      const existingDoc = this.documents.get(id);
      
      if (!existingDoc) {
        return {
          ok: false,
          error: 'not_found',
          reason: 'Document not found'
        };
      }

      if (rev && existingDoc._rev !== rev) {
        // Regular updates reject conflicts - no complex handling needed
        return {
          ok: false,
          error: 'conflict',
          reason: 'Document update conflict'
        };
      }

      const updatedDoc: CouchDocument = {
        ...doc,
        _id: id,
        _rev: this.generateRev()
      };

      // Process inline attachments
      this.processInlineAttachments(updatedDoc);

      this.documents.set(id, updatedDoc);
      this.updateSeq++;

      // Update view indexes
      this.viewEngine.updateDocument(updatedDoc, this.updateSeq);

      // Record the change
      this.changesFeed.recordChange(id, updatedDoc._rev!, false, updatedDoc, this.updateSeq);

      return {
        ok: true,
        id: updatedDoc._id,
        rev: updatedDoc._rev
      };
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  deleteDocument(id: string, rev?: string): CouchResponse {
    try {
      const existingDoc = this.documents.get(id);
      
      if (!existingDoc) {
        return {
          ok: false,
          error: 'not_found',
          reason: 'Document not found'
        };
      }

      if (rev && existingDoc._rev !== rev) {
        return {
          ok: false,
          error: 'conflict',
          reason: 'Document update conflict'
        };
      }

      // Mark as deleted instead of actually removing
      const deletedDoc: CouchDocument = {
        ...existingDoc,
        _deleted: true,
        _rev: this.generateRev()
      };

      this.documents.set(id, deletedDoc);
      this.updateSeq++;

      // Remove from view indexes
      this.viewEngine.removeDocument(id);

      // Record the change
      this.changesFeed.recordChange(id, deletedDoc._rev!, true, undefined, this.updateSeq);

      return {
        ok: true,
        id: deletedDoc._id,
        rev: deletedDoc._rev
      };
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  bulkDocs(docs: CouchDocument[], newEdits: boolean = true): CouchBulkResponse {
    const results = docs.map(doc => {
      if (doc._id) {
        const existingDoc = this.documents.get(doc._id);
        if (existingDoc && !doc._rev && newEdits) {
          return {
            id: doc._id,
            error: 'conflict',
            reason: 'Document update conflict'
          };
        }
      }

      // Use replicateDocument for replication (new_edits=false) to handle conflicts properly
      const result = newEdits 
        ? (doc._id && this.documents.has(doc._id) 
            ? this.updateDocument(doc._id, doc, doc._rev)
            : this.createDocument(doc, doc._id))
        : this.replicateDocument(doc);

      if (result.ok) {
        return {
          id: result.id!,
          rev: result.rev
        };
      } else {
        return {
          id: doc._id || 'unknown',
          error: result.error,
          reason: result.reason
        };
      }
    });

    return { results };
  }

  allDocs(options: QueryOptions = {}): CouchViewResponse {
    const allDocs = Array.from(this.documents.entries())
      .filter(([_, doc]) => !doc._deleted)
      .map(([id, doc]) => ({
        id,
        key: id,
        value: { rev: doc._rev },
        doc: options.include_docs ? doc : undefined
      }));

    let filteredDocs = allDocs;

    // Apply key filtering
    if (options.key !== undefined) {
      filteredDocs = filteredDocs.filter(row => row.key === options.key);
    } else if (options.keys && options.keys.length > 0) {
      filteredDocs = filteredDocs.filter(row => options.keys!.includes(row.key));
    }

    // Apply range filtering
    if (options.startkey !== undefined) {
      filteredDocs = filteredDocs.filter(row => row.key >= options.startkey);
    }
    if (options.endkey !== undefined) {
      filteredDocs = filteredDocs.filter(row => row.key <= options.endkey);
    }

    // Apply sorting
    if (options.descending) {
      filteredDocs.sort((a, b) => b.key > a.key ? 1 : -1);
    } else {
      filteredDocs.sort((a, b) => a.key > b.key ? 1 : -1);
    }

    // Apply pagination
    const offset = options.skip || 0;
    const limit = options.limit || filteredDocs.length;
    const paginatedDocs = filteredDocs.slice(offset, offset + limit);

    return {
      total_rows: filteredDocs.length,
      offset,
      rows: paginatedDocs
    };
  }

  private generateRev(): string {
    return `${this.updateSeq + 1}-${uuidv4().replace(/-/g, '')}`;
  }

  changes(options: ChangesOptions = {}): ChangesResponse {
    const response = this.changesFeed.getChanges(options);
    
    // Include docs if requested and not already included
    if (options.include_docs) {
      response.results = response.results.map(change => {
        if (!change.deleted && !change.doc) {
          const doc = this.getDocument(change.id, options.conflicts);
          if (doc) {
            return { ...change, doc };
          }
        } else if (!change.deleted && change.doc && options.conflicts) {
          // If doc is already included but we need conflicts, add them
          const docWithConflicts = this.getDocument(change.id, true);
          if (docWithConflicts && docWithConflicts._conflicts) {
            return { ...change, doc: docWithConflicts };
          }
        }
        return change;
      });
    }
    
    return response;
  }

  // Utility methods for testing
  clear(): void {
    this.documents.clear();
    this.updateSeq = 0;
    this.viewEngine.clear();
    this.changesFeed.clear();
    this.conflictResolver.clear();
  }

  getDocumentCount(): number {
    return this.documents.size;
  }

  getAllDocuments(): CouchDocument[] {
    return Array.from(this.documents.values()).filter(doc => !doc._deleted);
  }

  // Design document and view methods
  getDesignDocument(designDocId: string): DesignDocument | null {
    const doc = this.documents.get(designDocId);
    if (!doc || doc._deleted || !designDocId.startsWith('_design/')) {
      return null;
    }
    return doc as DesignDocument;
  }

  createDesignDocument(designDoc: DesignDocument): CouchResponse {
    if (!designDoc._id.startsWith('_design/')) {
      return {
        ok: false,
        error: 'bad_request',
        reason: 'Design document ID must start with _design/'
      };
    }

    const result = this.createDocument(designDoc, designDoc._id);
    
    // Update view engine with the new design document
    if (result.ok) {
      this.viewEngine.updateDesignDocument(designDoc, this.updateSeq, this.getAllDocuments());
    }
    
    return result;
  }

  updateDesignDocument(designDocId: string, designDoc: DesignDocument, rev?: string): CouchResponse {
    if (!designDocId.startsWith('_design/')) {
      return {
        ok: false,
        error: 'bad_request',
        reason: 'Design document ID must start with _design/'
      };
    }

    const result = this.updateDocument(designDocId, designDoc, rev);
    
    // Update view engine with the updated design document
    if (result.ok) {
      this.viewEngine.updateDesignDocument(designDoc, this.updateSeq, this.getAllDocuments());
    }
    
    return result;
  }

  deleteDesignDocument(designDocId: string, rev?: string): CouchResponse {
    if (!designDocId.startsWith('_design/')) {
      return {
        ok: false,
        error: 'bad_request',
        reason: 'Design document ID must start with _design/'
      };
    }

    const result = this.deleteDocument(designDocId, rev);
    
    // Remove from view engine
    if (result.ok) {
      this.viewEngine.removeDesignDocument(designDocId);
    }
    
    return result;
  }

  queryView(designDocId: string, viewName: string, options: ViewOptions = {}): ViewResponse {
    return this.viewEngine.queryView(designDocId, viewName, options);
  }

  /**
   * Get the changes feed for pub/sub functionality
   */
  getChangesFeed(): ChangesFeed {
    return this.changesFeed;
  }

  /**
   * Get the conflict resolver
   */
  getConflictResolver(): ConflictResolver {
    return this.conflictResolver;
  }

  /**
   * Get a conflicting document by revision
   */
  getConflictingDoc(docId: string, rev: string): CouchDocument | null {
    return this.conflictResolver.getConflictingDoc(docId, rev);
  }

  /**
   * Get all conflicting documents for a document
   */
  getAllConflictingDocs(docId: string): CouchDocument[] {
    return this.conflictResolver.getAllConflictingDocs(docId);
  }

  /**
   * Replicate a document (handles conflicts like CouchDB replication)
   * This method stores conflicting revisions instead of rejecting them
   */
  replicateDocument(doc: CouchDocument): CouchResponse {
    try {
      const id = doc._id!;
      const rev = doc._rev!;
      const existingDoc = this.documents.get(id);
      
      
      if (!existingDoc) {
        // Document doesn't exist, create it
        return this.createDocument(doc, id);
      }
      
      if (existingDoc._rev === rev) {
        // Same revision, no conflict
        return {
          ok: true,
          id: existingDoc._id,
          rev: existingDoc._rev
        };
      }
      
      // This is a conflict - store both revisions
      const conflictingDoc: CouchDocument = {
        ...doc,
        _id: id,
        _rev: rev
      };
      
      // Record the conflict
      this.conflictResolver.recordConflict(id, existingDoc._rev!, rev, conflictingDoc);
      
      // Determine the winning revision using CouchDB's algorithm
      const winningRev = this.conflictResolver.determineWinningRevision(existingDoc._rev!, rev);
      
      if (winningRev === rev) {
        // The new revision wins - update the document
        const updatedDoc: CouchDocument = {
          ...doc,
          _id: id,
          _rev: this.generateRev(),
          _conflicts: this.conflictResolver.getConflictRevs(id)
        };
        
        this.documents.set(id, updatedDoc);
        this.updateSeq++;
        
        // Update view indexes
        this.viewEngine.updateDocument(updatedDoc, this.updateSeq);
        
        // Record the change
        this.changesFeed.recordChange(id, updatedDoc._rev!, false, updatedDoc, this.updateSeq);
        
        return {
          ok: true,
          id: updatedDoc._id,
          rev: updatedDoc._rev
        };
      } else {
        // The existing revision wins - just record the conflict
        return {
          ok: true,
          id: existingDoc._id,
          rev: existingDoc._rev
        };
      }
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  /**
   * Resolve a conflict by choosing a winning revision
   */
  resolveConflict(docId: string, winningRev: string, resolvedDoc?: CouchDocument, deleted: boolean = false): CouchResponse {
    try {
      const resolution = this.conflictResolver.resolveConflict(docId, winningRev, resolvedDoc, deleted);
      
      if (deleted) {
        // Delete the document
        return this.deleteDocument(docId, winningRev);
      } else if (resolvedDoc) {
        // Update with resolved document - bypass normal conflict checking
        const updatedDoc: CouchDocument = {
          ...resolvedDoc,
          _id: docId,
          _rev: this.generateRev()
        };
        
        this.documents.set(docId, updatedDoc);
        this.updateSeq++;
        
        // Update view indexes
        this.viewEngine.updateDocument(updatedDoc, this.updateSeq);
        
        // Record the change
        this.changesFeed.recordChange(docId, updatedDoc._rev!, false, updatedDoc, this.updateSeq);
        
        return {
          ok: true,
          id: updatedDoc._id,
          rev: updatedDoc._rev
        };
      } else {
        // Just mark the conflict as resolved
        return {
          ok: true,
          id: docId,
          rev: winningRev
        };
      }
    } catch (error) {
      return {
        ok: false,
        error: 'not_found',
        reason: 'Conflict not found'
      };
    }
  }

  /**
   * Dispose of all resources
   */
  dispose(): void {
    this.viewEngine.clear();
    this.changesFeed.dispose();
    this.conflictResolver.dispose();
    this.documents.clear();
  }

  /**
   * Async disposal method that cleans up resources
   * This implements Symbol.asyncDispose for automatic cleanup
   */
  async [Symbol.asyncDispose](): Promise<void> {
    this.viewEngine.clear();
    this.changesFeed.dispose();
    this.conflictResolver.dispose();
    this.documents.clear();
  }

  // Attachment methods

  /**
   * Process inline attachments from the _attachments field
   */
  private processInlineAttachments(doc: CouchDocument): void {
    if (!doc._attachments) {
      return;
    }

    // Process each attachment in the _attachments field
    for (const [attachmentName, attachment] of Object.entries(doc._attachments)) {
      if (attachment.data && !attachment.stub) {
        // Calculate length if not provided
        if (!attachment.length) {
          try {
            const data = Buffer.from(attachment.data, 'base64');
            attachment.length = data.length;
          } catch (error) {
            // Invalid base64 data, skip this attachment
            console.warn(`Invalid base64 data for attachment ${attachmentName}`);
            continue;
          }
        }
      }
    }
  }

  /**
   * Add or update an attachment to a document
   */
  addAttachment(docId: string, attachmentName: string, data: Buffer, contentType: string, rev?: string): CouchResponse {
    try {
      const existingDoc = this.documents.get(docId);
      if (!existingDoc) {
        return {
          ok: false,
          error: 'not_found',
          reason: 'missing'
        };
      }

      // Check revision if provided
      if (rev && existingDoc._rev !== rev) {
        return {
          ok: false,
          error: 'conflict',
          reason: 'Document update conflict'
        };
      }

      // Create base64 encoded data
      const base64Data = data.toString('base64');
      
      // Initialize _attachments if it doesn't exist
      if (!existingDoc._attachments) {
        existingDoc._attachments = {};
      }

      // Add the attachment
      existingDoc._attachments[attachmentName] = {
        content_type: contentType,
        data: base64Data,
        length: data.length
      };

      // Update the document revision
      const updatedDoc: CouchDocument = {
        ...existingDoc,
        _rev: this.generateRev()
      };

      this.documents.set(docId, updatedDoc);
      this.updateSeq++;

      // Update view indexes
      this.viewEngine.updateDocument(updatedDoc, this.updateSeq);

      // Record the change
      this.changesFeed.recordChange(docId, updatedDoc._rev!, false, updatedDoc, this.updateSeq);

      return {
        ok: true,
        id: updatedDoc._id,
        rev: updatedDoc._rev
      };
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  /**
   * Get an attachment from a document
   */
  getAttachment(docId: string, attachmentName: string): { data: Buffer; contentType: string; length: number } | null {
    const doc = this.documents.get(docId);
    if (!doc || !doc._attachments || !doc._attachments[attachmentName]) {
      return null;
    }

    const attachment = doc._attachments[attachmentName];
    return {
      data: Buffer.from(attachment.data, 'base64'),
      contentType: attachment.content_type,
      length: attachment.length || Buffer.from(attachment.data, 'base64').length
    };
  }

  /**
   * Delete an attachment from a document
   */
  deleteAttachment(docId: string, attachmentName: string, rev?: string): CouchResponse {
    try {
      const existingDoc = this.documents.get(docId);
      if (!existingDoc) {
        return {
          ok: false,
          error: 'not_found',
          reason: 'missing'
        };
      }

      // Check revision if provided
      if (rev && existingDoc._rev !== rev) {
        return {
          ok: false,
          error: 'conflict',
          reason: 'Document update conflict'
        };
      }

      // Check if attachment exists
      if (!existingDoc._attachments || !existingDoc._attachments[attachmentName]) {
        return {
          ok: false,
          error: 'not_found',
          reason: 'Attachment not found'
        };
      }

      // Remove the attachment
      delete existingDoc._attachments[attachmentName];

      // If no attachments left, remove the _attachments field
      if (Object.keys(existingDoc._attachments).length === 0) {
        delete existingDoc._attachments;
      }

      // Update the document revision
      const updatedDoc: CouchDocument = {
        ...existingDoc,
        _rev: this.generateRev()
      };

      this.documents.set(docId, updatedDoc);
      this.updateSeq++;

      // Update view indexes
      this.viewEngine.updateDocument(updatedDoc, this.updateSeq);

      // Record the change
      this.changesFeed.recordChange(docId, updatedDoc._rev!, false, updatedDoc, this.updateSeq);

      return {
        ok: true,
        id: updatedDoc._id,
        rev: updatedDoc._rev
      };
    } catch (error) {
      return {
        ok: false,
        error: 'internal_server_error',
        reason: 'Database error'
      };
    }
  }

  /**
   * Get attachment metadata from a document
   */
  getAttachmentInfo(docId: string, attachmentName: string): { contentType: string; length: number } | null {
    const doc = this.documents.get(docId);
    if (!doc || !doc._attachments || !doc._attachments[attachmentName]) {
      return null;
    }

    const attachment = doc._attachments[attachmentName];
    return {
      contentType: attachment.content_type,
      length: attachment.length || Buffer.from(attachment.data, 'base64').length
    };
  }

}
