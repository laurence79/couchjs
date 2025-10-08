import { CouchDocument, DesignDocument, ViewResponse, ViewOptions, ChangeEvent } from './types.js';
import { ViewIndex, ViewIndexEntry } from './view-index.js';
import { DocumentStore } from './document-store.js';

export class ViewEngine {
  private indexes: Map<string, ViewIndex> = new Map();
  private documentStore: DocumentStore;
  private changeSubscriptionId?: string;

  constructor(documentStore: DocumentStore) {
    this.documentStore = documentStore;
    
    // Subscribe to changes feed to keep views up to date
    this.setupChangesFeedSubscription();
  }

  /**
   * Create or update a view index from a design document
   */
  updateDesignDocument(designDoc: DesignDocument, updateSeq: number, allDocuments?: CouchDocument[]): void {
    // Handle case where views might be undefined
    if (!designDoc.views || typeof designDoc.views !== 'object') {
      return;
    }
    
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
  removeDesignDocument(designDocId: string): void {
    const keysToDelete: string[] = [];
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
  updateDocument(doc: CouchDocument, updateSeq: number): void {
    for (const index of this.indexes.values()) {
      index.updateDocument(doc, updateSeq);
    }
  }

  /**
   * Remove a document from all view indexes
   */
  removeDocument(docId: string): void {
    for (const index of this.indexes.values()) {
      index.removeDocument(docId);
    }
  }

  /**
   * Query a view
   */
  queryView(designDocId: string, viewName: string, options: ViewOptions = {}): ViewResponse {
    const indexKey = `${designDocId}/${viewName}`;
    const index = this.indexes.get(indexKey);
    
    if (!index) {
      // Check if it's a design document issue or view issue
      const hasDesignDoc = Array.from(this.indexes.keys()).some(key => key.startsWith(`${designDocId}/`));
      if (!hasDesignDoc) {
        throw new Error('Design document not found');
      } else {
        throw new Error('View not found');
      }
    }

    // Get entries based on query options
    let entries: ViewIndexEntry[];
    
    if (options.key !== undefined) {
      entries = index.getEntryByKey(options.key);
    } else if (options.keys && options.keys.length > 0) {
      entries = index.getEntriesByKeys(options.keys);
    } else {
      entries = index.getEntriesInRange(
        options.startkey,
        options.endkey,
        options.startkey_docid,
        options.endkey_docid
      );
    }

    // Apply reduce if specified and not disabled
    if (options.reduce !== false) {
      entries = index.reduceEntries(entries, options.group, options.group_level);
    }

    // Apply sorting
    if (options.descending) {
      entries.sort((a, b) => index['compareKeys'](b.key, a.key));
    } else {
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
    } else if (options.include_docs) {
      // Documents are already included in the entries
    }

    const response: ViewResponse = {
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
   * Setup subscription to document changes
   */
  private setupChangesFeedSubscription(): void {
    const changesFeed = this.documentStore.getChangesFeed();
    
    const subscription = changesFeed.subscribe({
      since: '0',
      filter: undefined,
      include_docs: true
    });
    
    subscription.emitter.on('change', (change: ChangeEvent) => {
      if (change.deleted) {
        this.removeDocument(change.id);
      } else if (change.doc) {
        // Check if it's a design document
        if (change.id.startsWith('_design/')) {
          const designDoc = change.doc as DesignDocument;
          this.updateDesignDocument(designDoc, this.documentStore.getUpdateSeq(), this.documentStore.getAllDocuments());
        } else {
          this.updateDocument(change.doc, this.documentStore.getUpdateSeq());
        }
      }
    });
    
    this.changeSubscriptionId = subscription.id;
  }

  /**
   * Dispose of the view engine and clean up resources
   */
  [Symbol.dispose](): void {
    // Unsubscribe from changes feed
    if (this.changeSubscriptionId) {
      this.documentStore.getChangesFeed().unsubscribe(this.changeSubscriptionId);
      this.changeSubscriptionId = undefined;
    }
    
    for (const index of this.indexes.values()) {
      index.clear();
    }
    this.indexes.clear();
  }

  /**
   * Get all view index keys (for debugging)
   */
  getViewKeys(): string[] {
    return Array.from(this.indexes.keys());
  }
}
