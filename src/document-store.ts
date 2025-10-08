import { v4 as uuidv4 } from 'uuid';
import { createHash } from 'crypto';
import { CouchDocument, CouchResponse } from './types.js';
import { ChangesFeed } from './changes-feed.js';
import { ConflictResolver } from './conflict-resolver.js';

/**
 * DocumentStore manages the storage and retrieval of documents.
 * It maintains the changes feed intrinsically and notifies subscribers of all document changes.
 */
export class DocumentStore {
  private documents: Map<string, CouchDocument> = new Map();
  private updateSeq: number = 0;
  private purgeSeq: number = 0;
  private changesFeed: ChangesFeed = new ChangesFeed();
  private conflictResolver: ConflictResolver = new ConflictResolver();

  /**
   * Get the current update sequence number
   */
  public getUpdateSeq(): number {
    return this.updateSeq;
  }

  /**
   * Get the changes feed for subscribing to document changes
   */
  public getChangesFeed(): ChangesFeed {
    return this.changesFeed;
  }

  /**
   * Get the conflict resolver
   */
  public getConflictResolver(): ConflictResolver {
    return this.conflictResolver;
  }

  /**
   * Get a document by ID
   */
  public getDocument(id: string): CouchDocument | undefined {
    const doc = this.documents.get(id);
    if (doc && doc._deleted) {
      return undefined;
    }
    return doc ? { ...doc } : undefined;
  }

  /**
   * Get a document including deleted documents
   */
  public getDocumentIncludingDeleted(id: string): CouchDocument | undefined {
    const doc = this.documents.get(id);
    return doc ? { ...doc } : undefined;
  }

  /**
   * Get all documents (excluding deleted ones by default)
   */
  public getAllDocuments(includeDeleted: boolean = false): CouchDocument[] {
    const docs: CouchDocument[] = [];
    for (const doc of this.documents.values()) {
      if (!doc._deleted || includeDeleted) {
        docs.push({ ...doc });
      }
    }
    return docs;
  }

  /**
   * Get document count (excluding deleted documents)
   */
  public getDocumentCount(): number {
    let count = 0;
    for (const doc of this.documents.values()) {
      // CouchDB's doc_count excludes local documents and deleted documents
      // Design documents ARE included in doc_count
      if (!doc._deleted && !doc._id?.startsWith('_local/')) {
        count++;
      }
    }
    return count;
  }

  /**
   * Get deleted document count
   */
  public getDeletedDocumentCount(): number {
    let count = 0;
    for (const doc of this.documents.values()) {
      if (doc._deleted) {
        count++;
      }
    }
    return count;
  }

  /**
   * Create a new document
   */
  public createDocument(doc: CouchDocument, docId?: string): CouchResponse {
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
        _rev: this.generateRev({ ...doc, _id: id })
      };

      // Process inline attachments if present
      this.processInlineAttachments(newDoc);

      this.documents.set(id, newDoc);
      this.updateSeq++;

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

  /**
   * Update an existing document
   */
  public updateDocument(id: string, doc: CouchDocument, rev?: string): CouchResponse {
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

      const updatedDoc: CouchDocument = {
        ...doc,
        _id: id,
        _rev: this.generateRev({ ...doc, _id: id }, existingDoc._rev)
      };

      // Process inline attachments if present
      this.processInlineAttachments(updatedDoc);

      this.documents.set(id, updatedDoc);
      this.updateSeq++;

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

  /**
   * Delete a document
   */
  public deleteDocument(id: string, rev?: string): CouchResponse {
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
        _rev: this.generateRev({ ...existingDoc, _deleted: true }, existingDoc._rev)
      };

      this.documents.set(id, deletedDoc);
      this.updateSeq++;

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

  /**
   * Replicate a document (used by replication, handles conflicts differently)
   * Defaults to new_edits=false for replication behavior
   */
  public replicateDocument(doc: CouchDocument, options: { new_edits?: boolean } = { new_edits: false }): CouchResponse {
    try {
      const id = doc._id!;
      const existingDoc = this.documents.get(id);

      // When new_edits=false (default for replication), we're replicating with existing revisions
      if (options.new_edits !== true) {
        if (existingDoc) {
          // Check if this revision already exists
          if (existingDoc._rev === doc._rev) {
            return { ok: true, id, rev: doc._rev };
          }

          // Determine the winning revision
          const winner = this.conflictResolver.determineWinner(existingDoc, doc);
          
          if (winner === existingDoc._rev) {
            // Existing doc wins, add new doc as conflict
            this.conflictResolver.recordConflict(id, existingDoc._rev!, doc._rev!, doc);
            const updatedDoc = { ...existingDoc };
            if (!updatedDoc._conflicts) {
              updatedDoc._conflicts = [];
            }
            if (!updatedDoc._conflicts.includes(doc._rev!)) {
              updatedDoc._conflicts.push(doc._rev!);
            }
            this.documents.set(id, updatedDoc);
          } else {
            // New doc wins, add existing doc as conflict
            this.conflictResolver.recordConflict(id, doc._rev!, existingDoc._rev!, existingDoc);
            const updatedDoc = { ...doc };
            if (!updatedDoc._conflicts) {
              updatedDoc._conflicts = [];
            }
            if (!updatedDoc._conflicts.includes(existingDoc._rev!)) {
              updatedDoc._conflicts.push(existingDoc._rev!);
            }
            this.documents.set(id, updatedDoc);
          }
        } else {
          // No existing doc, just insert
          this.documents.set(id, { ...doc });
        }

        this.updateSeq++;
        this.changesFeed.recordChange(id, doc._rev!, doc._deleted || false, doc, this.updateSeq);

        return { ok: true, id, rev: doc._rev };
      }

      // Normal document creation/update
      if (!existingDoc) {
        return this.createDocument(doc, id);
      } else {
        return this.updateDocument(id, doc, existingDoc._rev);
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
   * Add an attachment to a document
   */
  public addAttachment(docId: string, attachmentName: string, data: Buffer, contentType: string, rev?: string): CouchResponse {
    const existingDoc = this.getDocumentIncludingDeleted(docId);
    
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

    const updatedDoc: CouchDocument = { ...existingDoc };
    
    if (!updatedDoc._attachments) {
      updatedDoc._attachments = {};
    }

    updatedDoc._attachments[attachmentName] = {
      content_type: contentType,
      data: data.toString('base64'),
      length: data.length,
      digest: `md5-${Buffer.from(data).toString('base64').substring(0, 27)}`
    };

    updatedDoc._rev = this.generateRev(updatedDoc, existingDoc._rev);
    this.documents.set(docId, updatedDoc);
    this.updateSeq++;

    this.changesFeed.recordChange(docId, updatedDoc._rev, false, updatedDoc, this.updateSeq);

    return {
      ok: true,
      id: docId,
      rev: updatedDoc._rev
    };
  }

  /**
   * Get an attachment from a document
   */
  public getAttachment(docId: string, attachmentName: string): { data: Buffer; contentType: string; length: number } | null {
    const doc = this.getDocumentIncludingDeleted(docId);
    
    if (!doc || !doc._attachments || !doc._attachments[attachmentName]) {
      return null;
    }

    const attachment = doc._attachments[attachmentName];
    const data = Buffer.from(attachment.data, 'base64');

    return {
      data,
      contentType: attachment.content_type,
      length: attachment.length || data.length
    };
  }

  /**
   * Delete an attachment from a document
   */
  public deleteAttachment(docId: string, attachmentName: string, rev?: string): CouchResponse {
    const existingDoc = this.getDocumentIncludingDeleted(docId);
    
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

    if (!existingDoc._attachments || !existingDoc._attachments[attachmentName]) {
      return {
        ok: false,
        error: 'not_found',
        reason: 'Attachment not found'
      };
    }

    const updatedDoc: CouchDocument = { ...existingDoc };
    delete updatedDoc._attachments![attachmentName];

    if (Object.keys(updatedDoc._attachments!).length === 0) {
      delete updatedDoc._attachments;
    }

    updatedDoc._rev = this.generateRev(updatedDoc, existingDoc._rev);
    this.documents.set(docId, updatedDoc);
    this.updateSeq++;

    this.changesFeed.recordChange(docId, updatedDoc._rev, false, updatedDoc, this.updateSeq);

    return {
      ok: true,
      id: docId,
      rev: updatedDoc._rev
    };
  }

  /**
   * Get attachment info (metadata only)
   */
  public getAttachmentInfo(docId: string, attachmentName: string): { contentType: string; length: number } | null {
    const doc = this.getDocumentIncludingDeleted(docId);
    
    if (!doc || !doc._attachments || !doc._attachments[attachmentName]) {
      return null;
    }

    const attachment = doc._attachments[attachmentName];
    const length = attachment.length || Buffer.from(attachment.data, 'base64').length;

    return {
      contentType: attachment.content_type,
      length
    };
  }

  /**
   * Process inline attachments in a document
   */
  private processInlineAttachments(doc: CouchDocument): void {
    if (!doc._attachments) {
      return;
    }

    for (const [name, attachment] of Object.entries(doc._attachments)) {
      if (attachment.data && !attachment.stub) {
        // Attachment data is already base64 encoded
        const buffer = Buffer.from(attachment.data, 'base64');
        attachment.length = buffer.length;
        attachment.digest = `md5-${attachment.data.substring(0, 27)}`;
      }
    }
  }

  /**
   * Generate a new revision ID deterministically
   * CouchDB format: {sequence_number}-{MD5_hash}
   * The hash is computed from the document body to ensure determinism
   */
  private generateRev(doc: CouchDocument, previousRev?: string): string {
    // Get the sequence number from the previous revision, or start at 1
    let revNum = 1;
    if (previousRev) {
      const parts = previousRev.split('-');
      if (parts.length >= 1) {
        const prevNum = parseInt(parts[0]);
        if (!isNaN(prevNum)) {
          revNum = prevNum + 1;
        }
      }
    }
    
    // Create a canonical representation of the document for hashing
    // Exclude _rev and _conflicts as they are metadata, not part of the document body
    const { _rev, _conflicts, ...docBody } = doc;
    
    // Sort keys for deterministic JSON stringification
    const sortedKeys = Object.keys(docBody).sort();
    const canonical: any = {};
    for (const key of sortedKeys) {
      canonical[key] = docBody[key];
    }
    
    // Compute MD5 hash of the canonical representation
    const hash = createHash('md5')
      .update(JSON.stringify(canonical))
      .digest('hex');
    
    return `${revNum}-${hash}`;
  }

  /**
   * Purge documents permanently from the database
   * This removes documents entirely, including from the changes feed
   * Purged documents do NOT replicate
   */
  public purgeDocuments(docRevs: Record<string, string[]>, viewEngine?: any): { purge_seq: number | null; purged: Record<string, string[]> } {
    const purged: Record<string, string[]> = {};

    for (const [docId, revs] of Object.entries(docRevs)) {
      const doc = this.documents.get(docId);
      
      if (!doc) {
        // Document doesn't exist, can't purge
        continue;
      }

      // Check if any of the requested revisions match the current document
      const purgedRevs: string[] = [];
      for (const rev of revs) {
        if (doc._rev === rev) {
          // Permanently remove the document
          this.documents.delete(docId);
          
          // Remove all conflict revisions for this document
          this.conflictResolver.removeAllConflicts(docId);
          
          // Remove from changes feed (purge doesn't create a change event)
          this.changesFeed.purgeDocument(docId);
          
          // Remove from view indexes
          if (viewEngine) {
            viewEngine.removeDocument(docId);
          }
          
          purgedRevs.push(rev);
          break; // Can only purge once per document
        }
      }

      if (purgedRevs.length > 0) {
        purged[docId] = purgedRevs;
        this.purgeSeq++;
      }
    }

    return {
      purge_seq: this.purgeSeq > 0 ? this.purgeSeq : null,
      purged
    };
  }

  /**
   * Dispose of the document store and clean up resources
   */
  public [Symbol.dispose](): void {
    this.changesFeed[Symbol.dispose]();
    this.conflictResolver[Symbol.dispose]();
    this.documents.clear();
  }
}

