import { CouchDocument } from './types.js';
export interface ViewIndexEntry {
    id: string;
    key: any;
    value: any;
    doc?: CouchDocument;
}
export declare class ViewIndex {
    private viewName;
    private mapFunction;
    private reduceFunction?;
    private index;
    private updateSeq;
    constructor(viewName: string, mapFunction: string, reduceFunction?: string | undefined);
    /**
     * Add or update entries for a document
     */
    updateDocument(doc: CouchDocument, updateSeq: number): void;
    /**
     * Remove all entries for a document
     */
    removeDocument(docId: string): void;
    /**
     * Get all entries sorted by key
     */
    getAllEntries(): ViewIndexEntry[];
    /**
     * Get entries within a key range
     */
    getEntriesInRange(startKey?: any, endKey?: any, startKeyDocId?: string, endKeyDocId?: string): ViewIndexEntry[];
    /**
     * Get entries for specific keys
     */
    getEntriesByKeys(keys: any[]): ViewIndexEntry[];
    /**
     * Get entry for a specific key
     */
    getEntryByKey(key: any): ViewIndexEntry[];
    /**
     * Execute reduce function on entries
     */
    reduceEntries(entries: ViewIndexEntry[], group?: boolean, groupLevel?: number): ViewIndexEntry[];
    /**
     * Get the current update sequence
     */
    getUpdateSeq(): number;
    /**
     * Clear all entries
     */
    clear(): void;
    private addEntry;
    private executeMapFunction;
    private executeReduceFunction;
    private performGroupedReduction;
    private createMapFunction;
    private createReduceFunction;
    private compareKeys;
}
//# sourceMappingURL=view-index.d.ts.map