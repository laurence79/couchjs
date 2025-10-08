import { CouchDocument, ViewRow, ViewDefinition } from './types.js';

export interface ViewIndexEntry {
  id: string;
  key: any;
  value: any;
  doc?: CouchDocument;
}

export class ViewIndex {
  private index: Map<string, ViewIndexEntry[]> = new Map();
  private updateSeq: number = 0;

  constructor(private viewName: string, private mapFunction: string, private reduceFunction?: string) {}

  /**
   * Add or update entries for a document
   */
  updateDocument(doc: CouchDocument, updateSeq: number): void {
    // Remove existing entries for this document
    this.removeDocument(doc._id!);
    
    // Add new entries
    const entries = this.executeMapFunction(doc);
    for (const entry of entries) {
      this.addEntry(entry);
    }
    
    this.updateSeq = updateSeq;
  }

  /**
   * Remove all entries for a document
   */
  removeDocument(docId: string): void {
    for (const [key, entries] of this.index.entries()) {
      const filtered = entries.filter(entry => entry.id !== docId);
      if (filtered.length === 0) {
        this.index.delete(key);
      } else {
        this.index.set(key, filtered);
      }
    }
  }

  /**
   * Get all entries sorted by key
   */
  getAllEntries(): ViewIndexEntry[] {
    const allEntries: ViewIndexEntry[] = [];
    for (const entries of this.index.values()) {
      allEntries.push(...entries);
    }
    
    // Sort by key
    allEntries.sort((a, b) => this.compareKeys(a.key, b.key));
    return allEntries;
  }

  /**
   * Get entries within a key range
   */
  getEntriesInRange(startKey?: any, endKey?: any, startKeyDocId?: string, endKeyDocId?: string): ViewIndexEntry[] {
    const allEntries = this.getAllEntries();
    let filtered = allEntries;

    // Filter by key range
    if (startKey !== undefined) {
      filtered = filtered.filter(entry => this.compareKeys(entry.key, startKey) >= 0);
    }
    if (endKey !== undefined) {
      filtered = filtered.filter(entry => this.compareKeys(entry.key, endKey) <= 0);
    }

    // Filter by document ID range (only when keys match)
    if (startKeyDocId !== undefined) {
      filtered = filtered.filter(entry => {
        if (startKey !== undefined && this.compareKeys(entry.key, startKey) !== 0) {
          return true; // Key doesn't match startKey, so docid filtering doesn't apply
        }
        return entry.id >= startKeyDocId;
      });
    }
    if (endKeyDocId !== undefined) {
      filtered = filtered.filter(entry => {
        if (endKey !== undefined && this.compareKeys(entry.key, endKey) !== 0) {
          return true; // Key doesn't match endKey, so docid filtering doesn't apply
        }
        return entry.id <= endKeyDocId;
      });
    }

    return filtered;
  }

  /**
   * Get entries for specific keys
   */
  getEntriesByKeys(keys: any[]): ViewIndexEntry[] {
    const allEntries = this.getAllEntries();
    return allEntries.filter(entry => 
      keys.some(key => JSON.stringify(entry.key) === JSON.stringify(key))
    );
  }

  /**
   * Get entry for a specific key
   */
  getEntryByKey(key: any): ViewIndexEntry[] {
    const allEntries = this.getAllEntries();
    return allEntries.filter(entry => 
      JSON.stringify(entry.key) === JSON.stringify(key)
    );
  }

  /**
   * Execute reduce function on entries
   */
  reduceEntries(entries: ViewIndexEntry[], group: boolean = false, groupLevel?: number): ViewIndexEntry[] {
    if (!this.reduceFunction) {
      return entries;
    }

    if (group || groupLevel !== undefined) {
      return this.performGroupedReduction(entries, groupLevel);
    } else {
      // Single reduction
      const keys = entries.map(e => e.key);
      const values = entries.map(e => e.value);
      const reduced = this.executeReduceFunction(keys, values, false);
      return [{ id: '', key: null, value: reduced }];
    }
  }

  /**
   * Get the current update sequence
   */
  getUpdateSeq(): number {
    return this.updateSeq;
  }

  /**
   * Clear all entries
   */
  clear(): void {
    this.index.clear();
    this.updateSeq = 0;
  }

  private addEntry(entry: ViewIndexEntry): void {
    const keyStr = JSON.stringify(entry.key);
    if (!this.index.has(keyStr)) {
      this.index.set(keyStr, []);
    }
    this.index.get(keyStr)!.push(entry);
  }

  private executeMapFunction(doc: CouchDocument): ViewIndexEntry[] {
    try {
      const mapFunction = this.createMapFunction(this.mapFunction);
      const emittedResults: Array<{ key: any; value: any }> = [];
      
      // Create emit function that collects results
      const emit = (key: any, value: any) => {
        // CouchDB converts undefined to null since undefined cannot be represented in JSON
        const normalizedKey = key === undefined ? null : key;
        const normalizedValue = value === undefined ? null : value;
        emittedResults.push({ key: normalizedKey, value: normalizedValue });
      };
      
      // Execute the map function with emit available
      mapFunction(doc, emit);
      
      // Convert to ViewIndexEntry format
      return emittedResults.map(item => ({
        id: doc._id!,
        key: item.key,
        value: item.value,
        doc: doc
      }));
    } catch (error) {
      console.warn(`Map function error for document ${doc._id}:`, error);
      return [];
    }
  }

  private executeReduceFunction(keys: any[], values: any[], rereduce: boolean): any {
    try {
      const reduceFunction = this.createReduceFunction(this.reduceFunction!);
      return reduceFunction(keys, values, rereduce);
    } catch (error) {
      console.warn('Reduce function error:', error);
      return values;
    }
  }

  private performGroupedReduction(entries: ViewIndexEntry[], groupLevel?: number): ViewIndexEntry[] {
    // Group entries by key (or partial key for group_level)
    const groups = new Map<string, ViewIndexEntry[]>();
    
    for (const entry of entries) {
      let groupKey: any;
      
      if (groupLevel !== undefined) {
        // Group by partial key (array elements up to group_level)
        if (Array.isArray(entry.key)) {
          groupKey = entry.key.slice(0, groupLevel);
        } else {
          // For non-array keys, group_level 0 means group by null, 1 means group by the key itself
          groupKey = groupLevel === 0 ? null : entry.key;
        }
      } else {
        // Group by full key
        groupKey = entry.key;
      }
      
      const groupKeyStr = JSON.stringify(groupKey);
      // Handle case where JSON.stringify returns undefined
      const safeGroupKeyStr = groupKeyStr === undefined ? 'undefined' : groupKeyStr;
      if (!groups.has(safeGroupKeyStr)) {
        groups.set(safeGroupKeyStr, []);
      }
      groups.get(safeGroupKeyStr)!.push(entry);
    }
    
    // Reduce each group
    const reducedResults: ViewIndexEntry[] = [];
    
    for (const [groupKeyStr, groupEntries] of groups) {
      const groupKey = groupKeyStr === 'undefined' ? undefined : JSON.parse(groupKeyStr);
      const keys = groupEntries.map(e => e.key);
      const values = groupEntries.map(e => e.value);
      
      try {
        const reducedValue = this.executeReduceFunction(keys, values, false);
        reducedResults.push({
          id: '',
          key: groupKey,
          value: reducedValue
        });
      } catch (error) {
        console.warn('Group reduction error:', error);
        // If reduction fails, include all results from this group
        reducedResults.push(...groupEntries);
      }
    }
    
    return reducedResults;
  }

  private createMapFunction(mapSource: string): (doc: CouchDocument, emit: (key: any, value: any) => void) => any {
    // Extract the function body from the function declaration
    const functionBody = mapSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');
    
    // CouchDB provides helper functions (log) in the JavaScript query server for map functions
    const helperFunctions = `
      function log(message) {
        console.log(message);
      }
    `;
    
    // Create a function that accepts both doc and emit
    return new Function('doc', 'emit', helperFunctions + functionBody) as (doc: CouchDocument, emit: (key: any, value: any) => void) => any;
  }

  private createReduceFunction(reduceSource: string): (keys: any[], values: any[], rereduce: boolean) => any {
    // Handle built-in functions (only underscore-prefixed versions)
    if (reduceSource === '_sum') {
      return (keys: any[], values: any[], rereduce: boolean) => {
        if (rereduce) {
          return values.reduce((a: number, b: number) => a + b, 0);
        } else {
          return values.reduce((a: number, b: number) => a + b, 0);
        }
      };
    }
    
    if (reduceSource === '_count') {
      return (keys: any[], values: any[], rereduce: boolean) => {
        if (rereduce) {
          return values.reduce((a: number, b: number) => a + b, 0);
        } else {
          return values.length;
        }
      };
    }
    
    if (reduceSource === '_stats') {
      return (keys: any[], values: any[], rereduce: boolean) => {
        if (rereduce) {
          return values.reduce((acc: any, stats: any) => {
            return {
              sum: acc.sum + stats.sum,
              count: acc.count + stats.count,
              min: Math.min(acc.min, stats.min),
              max: Math.max(acc.max, stats.max),
              sumsqr: acc.sumsqr + stats.sumsqr
            };
          }, { sum: 0, count: 0, min: Infinity, max: -Infinity, sumsqr: 0 });
        } else {
          return {
            sum: values.reduce((a: number, b: number) => a + b, 0),
            count: values.length,
            min: Math.min(...values),
            max: Math.max(...values),
            sumsqr: values.reduce((a: number, b: number) => a + b * b, 0)
          };
        }
      };
    }

    // Handle custom reduce functions
    const functionBody = reduceSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');

    // CouchDB provides helper functions (sum, log) in the JavaScript query server for custom reduce functions
    // See: https://docs.couchdb.org/en/stable/ddocs/views/intro.html#reduce-rereduce
    const helperFunctions = `
      function sum(values) {
        return values.reduce(function(a, b) { return a + b; }, 0);
      }
      function log(message) {
        console.log(message);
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
