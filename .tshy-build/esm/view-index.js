export class ViewIndex {
    constructor(viewName, mapFunction, reduceFunction) {
        this.viewName = viewName;
        this.mapFunction = mapFunction;
        this.reduceFunction = reduceFunction;
        this.index = new Map();
        this.updateSeq = 0;
    }
    /**
     * Add or update entries for a document
     */
    updateDocument(doc, updateSeq) {
        // Remove existing entries for this document
        this.removeDocument(doc._id);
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
    removeDocument(docId) {
        for (const [key, entries] of this.index.entries()) {
            const filtered = entries.filter(entry => entry.id !== docId);
            if (filtered.length === 0) {
                this.index.delete(key);
            }
            else {
                this.index.set(key, filtered);
            }
        }
    }
    /**
     * Get all entries sorted by key
     */
    getAllEntries() {
        const allEntries = [];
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
    getEntriesInRange(startKey, endKey, startKeyDocId, endKeyDocId) {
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
    getEntriesByKeys(keys) {
        const allEntries = this.getAllEntries();
        return allEntries.filter(entry => keys.some(key => JSON.stringify(entry.key) === JSON.stringify(key)));
    }
    /**
     * Get entry for a specific key
     */
    getEntryByKey(key) {
        const allEntries = this.getAllEntries();
        return allEntries.filter(entry => JSON.stringify(entry.key) === JSON.stringify(key));
    }
    /**
     * Execute reduce function on entries
     */
    reduceEntries(entries, group = false, groupLevel) {
        if (!this.reduceFunction) {
            return entries;
        }
        if (group || groupLevel !== undefined) {
            return this.performGroupedReduction(entries, groupLevel);
        }
        else {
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
    getUpdateSeq() {
        return this.updateSeq;
    }
    /**
     * Clear all entries
     */
    clear() {
        this.index.clear();
        this.updateSeq = 0;
    }
    addEntry(entry) {
        const keyStr = JSON.stringify(entry.key);
        if (!this.index.has(keyStr)) {
            this.index.set(keyStr, []);
        }
        this.index.get(keyStr).push(entry);
    }
    executeMapFunction(doc) {
        try {
            const mapFunction = this.createMapFunction(this.mapFunction);
            const emittedResults = [];
            // Create emit function that collects results
            const emit = (key, value) => {
                emittedResults.push({ key, value });
            };
            // Execute the map function with emit available
            mapFunction(doc, emit);
            // Convert to ViewIndexEntry format
            return emittedResults.map(item => ({
                id: doc._id,
                key: item.key,
                value: item.value,
                doc: doc
            }));
        }
        catch (error) {
            console.warn(`Map function error for document ${doc._id}:`, error);
            return [];
        }
    }
    executeReduceFunction(keys, values, rereduce) {
        try {
            const reduceFunction = this.createReduceFunction(this.reduceFunction);
            return reduceFunction(keys, values, rereduce);
        }
        catch (error) {
            console.warn('Reduce function error:', error);
            return values;
        }
    }
    performGroupedReduction(entries, groupLevel) {
        // Group entries by key (or partial key for group_level)
        const groups = new Map();
        for (const entry of entries) {
            let groupKey;
            if (groupLevel !== undefined) {
                // Group by partial key (array elements up to group_level)
                if (Array.isArray(entry.key)) {
                    groupKey = entry.key.slice(0, groupLevel);
                }
                else {
                    // For non-array keys, group_level 0 means group by null, 1 means group by the key itself
                    groupKey = groupLevel === 0 ? null : entry.key;
                }
            }
            else {
                // Group by full key
                groupKey = entry.key;
            }
            const groupKeyStr = JSON.stringify(groupKey);
            if (!groups.has(groupKeyStr)) {
                groups.set(groupKeyStr, []);
            }
            groups.get(groupKeyStr).push(entry);
        }
        // Reduce each group
        const reducedResults = [];
        for (const [groupKeyStr, groupEntries] of groups) {
            const groupKey = JSON.parse(groupKeyStr);
            const keys = groupEntries.map(e => e.key);
            const values = groupEntries.map(e => e.value);
            try {
                const reducedValue = this.executeReduceFunction(keys, values, false);
                reducedResults.push({
                    id: '',
                    key: groupKey,
                    value: reducedValue
                });
            }
            catch (error) {
                console.warn('Group reduction error:', error);
                // If reduction fails, include all results from this group
                reducedResults.push(...groupEntries);
            }
        }
        return reducedResults;
    }
    createMapFunction(mapSource) {
        // Extract the function body from the function declaration
        const functionBody = mapSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');
        // Create a function that accepts both doc and emit
        return new Function('doc', 'emit', functionBody);
    }
    createReduceFunction(reduceSource) {
        const functionBody = reduceSource.replace(/^function\s*\([^)]*\)\s*\{/, '').replace(/\}$/, '');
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
        return new Function('keys', 'values', 'rereduce', helperFunctions + functionBody);
    }
    compareKeys(a, b) {
        if (a === b)
            return 0;
        if (a === null || a === undefined)
            return -1;
        if (b === null || b === undefined)
            return 1;
        if (typeof a !== typeof b)
            return String(a).localeCompare(String(b));
        if (typeof a === 'string')
            return a.localeCompare(b);
        if (typeof a === 'number')
            return a - b;
        if (Array.isArray(a) && Array.isArray(b)) {
            const minLength = Math.min(a.length, b.length);
            for (let i = 0; i < minLength; i++) {
                const result = this.compareKeys(a[i], b[i]);
                if (result !== 0)
                    return result;
            }
            return a.length - b.length;
        }
        return String(a).localeCompare(String(b));
    }
}
//# sourceMappingURL=view-index.js.map