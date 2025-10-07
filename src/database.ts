import { v4 as uuidv4 } from 'uuid';
import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, CouchDatabaseInfo, QueryOptions, ChangeEvent, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions } from './types.js';

export class InMemoryDatabase {
  private documents: Map<string, CouchDocument> = new Map();
  private updateSeq: number = 0;
  private name: string;
  private changeEvents: ChangeEvent[] = [];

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

      this.documents.set(id, newDoc);
      this.updateSeq++;

      // Record the change
      this.recordChange(id, newDoc._rev!, false, newDoc);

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

  getDocument(id: string): CouchDocument | null {
    const doc = this.documents.get(id);
    if (!doc || doc._deleted) {
      return null;
    }
    return { ...doc };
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

      this.documents.set(id, updatedDoc);
      this.updateSeq++;

      // Record the change
      this.recordChange(id, updatedDoc._rev!, false, updatedDoc);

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

      // Record the change
      this.recordChange(id, deletedDoc._rev!, true);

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

  bulkDocs(docs: CouchDocument[]): CouchBulkResponse {
    const results = docs.map(doc => {
      if (doc._id) {
        const existingDoc = this.documents.get(doc._id);
        if (existingDoc && !doc._rev) {
          return {
            id: doc._id,
            error: 'conflict',
            reason: 'Document update conflict'
          };
        }
      }

      const result = doc._id && this.documents.has(doc._id) 
        ? this.updateDocument(doc._id, doc, doc._rev)
        : this.createDocument(doc, doc._id);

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

  private recordChange(id: string, rev: string, deleted: boolean = false, doc?: CouchDocument): void {
    const change: ChangeEvent = {
      seq: this.updateSeq.toString(),
      id,
      changes: [{ rev }]
    };

    if (deleted) {
      change.deleted = true;
    }

    if (doc && !deleted) {
      change.doc = doc;
    }

    this.changeEvents.push(change);
  }

  changes(options: ChangesOptions = {}): ChangesResponse {
    let filteredChanges = [...this.changeEvents];

    // Filter by since parameter
    if (options.since) {
      const sinceSeq = parseInt(options.since);
      filteredChanges = filteredChanges.filter(change => parseInt(change.seq) > sinceSeq);
    }

    // Filter by doc_ids
    if (options.doc_ids && options.doc_ids.length > 0) {
      filteredChanges = filteredChanges.filter(change => options.doc_ids!.includes(change.id));
    }

    // Apply custom filter function if provided
    if (options.filter && options.filter !== '_doc_ids') {
      // For now, we only support _doc_ids filter
      // Custom filter functions would require a more complex implementation
      console.warn('Custom filter functions not yet implemented, only _doc_ids supported');
    }

    // Apply conflicts parameter
    if (options.conflicts) {
      // In a real implementation, this would include conflict revisions
      // For now, we just pass through as-is
    }

    // Apply style parameter
    if (options.style === 'all_docs') {
      // In a real implementation, this would include all document revisions
      // For now, we just pass through as-is
    }

    // Apply descending order if requested (before limiting)
    if (options.descending) {
      filteredChanges.reverse();
    }

    // Apply limit (after sorting)
    if (options.limit && options.limit > 0) {
      filteredChanges = filteredChanges.slice(0, options.limit);
    }

    // Include docs if requested
    if (options.include_docs) {
      filteredChanges = filteredChanges.map(change => {
        if (!change.deleted && !change.doc) {
          const doc = this.documents.get(change.id);
          if (doc) {
            return { ...change, doc };
          }
        }
        return change;
      });
    }

    const lastSeq = this.changeEvents.length > 0 ? this.changeEvents[this.changeEvents.length - 1].seq : '0';

    return {
      results: filteredChanges,
      last_seq: lastSeq
    };
  }

  // Utility methods for testing
  clear(): void {
    this.documents.clear();
    this.updateSeq = 0;
    this.changeEvents = [];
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

    return this.createDocument(designDoc, designDoc._id);
  }

  updateDesignDocument(designDocId: string, designDoc: DesignDocument, rev?: string): CouchResponse {
    if (!designDocId.startsWith('_design/')) {
      return {
        ok: false,
        error: 'bad_request',
        reason: 'Design document ID must start with _design/'
      };
    }

    return this.updateDocument(designDocId, designDoc, rev);
  }

  deleteDesignDocument(designDocId: string, rev?: string): CouchResponse {
    if (!designDocId.startsWith('_design/')) {
      return {
        ok: false,
        error: 'bad_request',
        reason: 'Design document ID must start with _design/'
      };
    }

    return this.deleteDocument(designDocId, rev);
  }

  queryView(designDocId: string, viewName: string, options: ViewOptions = {}): ViewResponse {
    const designDoc = this.getDesignDocument(designDocId);
    if (!designDoc) {
      throw new Error('Design document not found');
    }

    const view = designDoc.views[viewName];
    if (!view) {
      throw new Error('View not found');
    }

    // Handle stale parameter
    if (options.stale === 'ok') {
      // For 'ok', we could return cached results, but since we're in-memory,
      // we'll just proceed with current data
    } else if (options.stale === 'update_after') {
      // For 'update_after', we return current results but could trigger
      // a background update in a real implementation
    }

    // Get all non-deleted documents
    const allDocs = this.getAllDocuments();
    
    // Execute map function
    const mapResults: Array<{ id: string; key: any; value: any }> = [];
    
    for (const doc of allDocs) {
      try {
        const mapFunction = this.createMapFunction(view.map);
        const emittedResults: Array<{ key: any; value: any }> = [];
        
        // Create emit function that collects results
        const emit = (key: any, value: any) => {
          emittedResults.push({ key, value });
        };
        
        // Execute the map function with emit available
        mapFunction(doc, emit);
        
        // Add all emitted results
        for (const item of emittedResults) {
          mapResults.push({
            id: doc._id!,
            key: item.key,
            value: item.value
          });
        }
      } catch (error) {
        // Skip documents that cause map function errors
        console.warn(`Map function error for document ${doc._id}:`, error);
      }
    }

    // Apply reduce if specified and not disabled
    let finalResults = mapResults;
    if (view.reduce && options.reduce !== false) {
      try {
        const reduceFunction = this.createReduceFunction(view.reduce);
        
        if (options.group || options.group_level !== undefined) {
          // Grouped reduction
          finalResults = this.performGroupedReduction(mapResults, reduceFunction, options);
        } else {
          // Single reduction
          const keys = mapResults.map(r => r.key);
          const values = mapResults.map(r => r.value);
          const reduced = reduceFunction(keys, values, false); // false = not a rereduce
          finalResults = [{ id: '', key: null, value: reduced }];
        }
      } catch (error) {
        console.warn('Reduce function error:', error);
        finalResults = mapResults;
      }
    }

    // Apply sorting first (views are always sorted by key)
    let sortedResults = [...finalResults];
    if (options.descending) {
      sortedResults.sort((a, b) => this.compareKeys(b.key, a.key));
    } else {
      sortedResults.sort((a, b) => this.compareKeys(a.key, b.key));
    }

    // Apply filtering on sorted data
    let filteredResults = [...sortedResults];

    // Apply key filtering
    if (options.key !== undefined) {
      filteredResults = filteredResults.filter(row => 
        JSON.stringify(row.key) === JSON.stringify(options.key)
      );
    } else if (options.keys && options.keys.length > 0) {
      filteredResults = filteredResults.filter(row => 
        options.keys!.some(key => JSON.stringify(row.key) === JSON.stringify(key))
      );
    }

    // Apply range filtering (more efficient on sorted data)
    if (options.startkey !== undefined) {
      filteredResults = filteredResults.filter(row => 
        this.compareKeys(row.key, options.startkey!) >= 0
      );
    }
    if (options.endkey !== undefined) {
      filteredResults = filteredResults.filter(row => 
        this.compareKeys(row.key, options.endkey!) <= 0
      );
    }

    // Apply document ID range filtering
    if (options.startkey_docid !== undefined) {
      filteredResults = filteredResults.filter(row => {
        // Only apply docid filtering when keys are equal to startkey/endkey
        if (options.startkey !== undefined && this.compareKeys(row.key, options.startkey!) !== 0) {
          return true; // Key is not equal to startkey, so docid filtering doesn't apply
        }
        return row.id >= options.startkey_docid!;
      });
    }
    if (options.endkey_docid !== undefined) {
      filteredResults = filteredResults.filter(row => {
        // Only apply docid filtering when keys are equal to startkey/endkey
        if (options.endkey !== undefined && this.compareKeys(row.key, options.endkey!) !== 0) {
          return true; // Key is not equal to endkey, so docid filtering doesn't apply
        }
        return row.id <= options.endkey_docid!;
      });
    }

    // Apply pagination
    const offset = options.skip || 0;
    const limit = options.limit || filteredResults.length;
    const paginatedResults = filteredResults.slice(offset, offset + limit);

    // Include documents if requested
    if (options.include_docs && !view.reduce) {
      paginatedResults.forEach(row => {
        if (row.id) {
          const doc = this.documents.get(row.id);
          if (doc && !doc._deleted) {
            (row as any).doc = doc;
          }
        }
      });
    }

    const response: ViewResponse = {
      total_rows: filteredResults.length,
      offset,
      rows: paginatedResults
    };

    // Add update sequence if requested
    if (options.update_seq) {
      response.update_seq = this.updateSeq;
    }

    return response;
  }

  private performGroupedReduction(
    mapResults: Array<{ id: string; key: any; value: any }>, 
    reduceFunction: (keys: any[], values: any[], rereduce: boolean) => any,
    options: ViewOptions
  ): Array<{ id: string; key: any; value: any }> {
    // Group results by key (or partial key for group_level)
    const groups = new Map<string, Array<{ id: string; key: any; value: any }>>();
    
    for (const result of mapResults) {
      let groupKey: any;
      
      if (options.group_level !== undefined) {
        // Group by partial key (array elements up to group_level)
        if (Array.isArray(result.key)) {
          groupKey = result.key.slice(0, options.group_level);
        } else {
          // For non-array keys, group_level 0 means group by null, 1 means group by the key itself
          groupKey = options.group_level === 0 ? null : result.key;
        }
      } else {
        // Group by full key
        groupKey = result.key;
      }
      
      const groupKeyStr = JSON.stringify(groupKey);
      if (!groups.has(groupKeyStr)) {
        groups.set(groupKeyStr, []);
      }
      groups.get(groupKeyStr)!.push(result);
    }
    
    // Reduce each group
    const reducedResults: Array<{ id: string; key: any; value: any }> = [];
    
    for (const [groupKeyStr, groupResults] of groups) {
      const groupKey = JSON.parse(groupKeyStr);
      const keys = groupResults.map(r => r.key);
      const values = groupResults.map(r => r.value);
      
      try {
        const reducedValue = reduceFunction(keys, values, false); // false = not a rereduce
        reducedResults.push({
          id: '',
          key: groupKey,
          value: reducedValue
        });
      } catch (error) {
        console.warn('Group reduction error:', error);
        // If reduction fails, include all results from this group
        reducedResults.push(...groupResults);
      }
    }
    
    return reducedResults;
  }

  private createMapFunction(mapSource: string): (doc: CouchDocument, emit: (key: any, value: any) => void) => any {
    // Extract the function body from the function declaration
    const functionBody = mapSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');
    
    // Create a function that accepts both doc and emit
    return new Function('doc', 'emit', functionBody) as (doc: CouchDocument, emit: (key: any, value: any) => void) => any;
  }

  private createReduceFunction(reduceSource: string): (keys: any[], values: any[], rereduce: boolean) => any {
    // Extract the function body from the function declaration
    const functionBody = reduceSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');
    
    // Add helper functions that CouchDB provides
    const helperFunctions = `
      function sum(values) {
        return values.reduce((a, b) => a + b, 0);
      }
      function count(values) {
        return values.length;
      }
      function stats(values) {
        return {
          sum: sum(values),
          count: count(values),
          min: Math.min(...values),
          max: Math.max(...values),
          sumsqr: values.reduce((a, b) => a + b * b, 0)
        };
      }
    `;
    
    return new Function('keys', 'values', 'rereduce', helperFunctions + functionBody) as (keys: any[], values: any[], rereduce: boolean) => any;
  }

  private compareKeys(a: any, b: any): number {
    if (a === b) return 0;
    if (a === null || a === undefined) return -1;
    if (b === null || b === undefined) return 1;
    if (typeof a !== typeof b) return String(a).localeCompare(String(b));
    if (typeof a === 'string') return a.localeCompare(b);
    if (typeof a === 'number') return a - b;
    if (Array.isArray(a) && Array.isArray(b)) {
      const minLength = Math.min(a.length, b.length);
      for (let i = 0; i < minLength; i++) {
        const result = this.compareKeys(a[i], b[i]);
        if (result !== 0) return result;
      }
      return a.length - b.length;
    }
    return String(a).localeCompare(String(b));
  }
}
