import { InMemoryDatabase } from '../database.js';
import { CouchDocument, DesignDocument } from '../types.js';

describe('InMemoryDatabase', () => {
  let db: InMemoryDatabase;

  beforeEach(() => {
    db = new InMemoryDatabase('testdb');
  });

  describe('Document Operations', () => {
    test('should create a document', () => {
      const doc: CouchDocument = { name: 'Test Document', value: 42 };
      const result = db.createDocument(doc);
      
      expect(result.ok).toBe(true);
      expect(result.id).toBeDefined();
      expect(result.rev).toBeDefined();
    });

    test('should create a document with specific ID', () => {
      const doc: CouchDocument = { name: 'Test Document' };
      const result = db.createDocument(doc, 'test-id');
      
      expect(result.ok).toBe(true);
      expect(result.id).toBe('test-id');
    });

    test('should get a document', () => {
      const doc: CouchDocument = { name: 'Test Document', value: 42 };
      const createResult = db.createDocument(doc, 'test-id');
      
      const retrievedDoc = db.getDocument('test-id');
      
      expect(retrievedDoc).toBeDefined();
      expect(retrievedDoc!._id).toBe('test-id');
      expect(retrievedDoc!.name).toBe('Test Document');
      expect(retrievedDoc!.value).toBe(42);
    });

    test('should return null for non-existent document', () => {
      const doc = db.getDocument('non-existent');
      expect(doc).toBeNull();
    });

    test('should update a document', () => {
      const doc: CouchDocument = { name: 'Original', value: 10 };
      const createResult = db.createDocument(doc, 'test-id');
      
      const updatedDoc: CouchDocument = { name: 'Updated', value: 20 };
      const updateResult = db.updateDocument('test-id', updatedDoc, createResult.rev);
      
      expect(updateResult.ok).toBe(true);
      
      const retrievedDoc = db.getDocument('test-id');
      expect(retrievedDoc!.name).toBe('Updated');
      expect(retrievedDoc!.value).toBe(20);
    });

    test('should fail to update with wrong revision', () => {
      const doc: CouchDocument = { name: 'Original' };
      db.createDocument(doc, 'test-id');
      
      const updatedDoc: CouchDocument = { name: 'Updated' };
      const updateResult = db.updateDocument('test-id', updatedDoc, 'wrong-rev');
      
      expect(updateResult.ok).toBe(false);
      expect(updateResult.error).toBe('conflict');
    });

    test('should delete a document', () => {
      const doc: CouchDocument = { name: 'To Delete' };
      const createResult = db.createDocument(doc, 'test-id');
      
      const deleteResult = db.deleteDocument('test-id', createResult.rev);
      
      expect(deleteResult.ok).toBe(true);
      
      const retrievedDoc = db.getDocument('test-id');
      expect(retrievedDoc).toBeNull();
    });
  });

  describe('Bulk Operations', () => {
    test('should handle bulk document creation', () => {
      const docs: CouchDocument[] = [
        { _id: 'doc1', name: 'Document 1' },
        { _id: 'doc2', name: 'Document 2' },
        { _id: 'doc3', name: 'Document 3' }
      ];
      
      const result = db.bulkDocs(docs);
      
      expect(result.results).toHaveLength(3);
      expect(result.results.every((r: any) => r.rev)).toBe(true);
    });

    test('should handle bulk document updates', () => {
      // Create initial documents
      const initialDocs: CouchDocument[] = [
        { _id: 'doc1', name: 'Original 1' },
        { _id: 'doc2', name: 'Original 2' }
      ];
      db.bulkDocs(initialDocs);
      
      // Update documents
      const updatedDocs: CouchDocument[] = [
        { _id: 'doc1', name: 'Updated 1', _rev: db.getDocument('doc1')!._rev },
        { _id: 'doc2', name: 'Updated 2', _rev: db.getDocument('doc2')!._rev }
      ];
      
      const result = db.bulkDocs(updatedDocs);
      
      expect(result.results).toHaveLength(2);
      expect(result.results.every((r: any) => r.rev)).toBe(true);
    });
  });

  describe('Query Operations', () => {
    beforeEach(() => {
      const docs: CouchDocument[] = [
        { _id: 'doc1', name: 'Alice', age: 30 },
        { _id: 'doc2', name: 'Bob', age: 25 },
        { _id: 'doc3', name: 'Charlie', age: 35 }
      ];
      db.bulkDocs(docs);
    });

    test('should get all documents', () => {
      const result = db.allDocs();
      
      expect(result.total_rows).toBe(3);
      expect(result.rows).toHaveLength(3);
    });

    test('should get all documents with docs included', () => {
      const result = db.allDocs({ include_docs: true });
      
      expect(result.total_rows).toBe(3);
      expect(result.rows.every((row: any) => row.doc)).toBe(true);
    });

    test('should limit results', () => {
      const result = db.allDocs({ limit: 2 });
      
      expect(result.rows).toHaveLength(2);
    });

    test('should skip results', () => {
      const result = db.allDocs({ skip: 1 });
      
      expect(result.rows).toHaveLength(2);
      expect(result.offset).toBe(1);
    });

    test('should filter by key', () => {
      const result = db.allDocs({ key: 'doc2' });
      
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].id).toBe('doc2');
    });

    test('should filter by multiple keys', () => {
      const result = db.allDocs({ keys: ['doc1', 'doc3'] });
      
      expect(result.rows).toHaveLength(2);
      expect(result.rows.map((r: any) => r.id)).toContain('doc1');
      expect(result.rows.map((r: any) => r.id)).toContain('doc3');
    });
  });

  describe('Changes Feed', () => {
    test('should track document creation', () => {
      const doc = { name: 'Test Document', value: 42 };
      const result = db.createDocument(doc, 'test-id');
      
      const changes = db.changes();
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].id).toBe('test-id');
      expect(changes.results[0].changes[0].rev).toBe(result.rev);
      expect(changes.results[0].deleted).toBeUndefined();
      expect(changes.last_seq).toBe('1');
    });

    test('should track document updates', () => {
      const doc = { name: 'Original' };
      const createResult = db.createDocument(doc, 'test-id');
      
      const updatedDoc = { name: 'Updated' };
      const updateResult = db.updateDocument('test-id', updatedDoc, createResult.rev);
      
      const changes = db.changes();
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[1].id).toBe('test-id');
      expect(changes.results[1].changes[0].rev).toBe(updateResult.rev);
      expect(changes.last_seq).toBe('2');
    });

    test('should track document deletion', () => {
      const doc = { name: 'To Delete' };
      const createResult = db.createDocument(doc, 'test-id');
      
      const deleteResult = db.deleteDocument('test-id', createResult.rev);
      
      const changes = db.changes();
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[1].id).toBe('test-id');
      expect(changes.results[1].deleted).toBe(true);
      expect(changes.results[1].changes[0].rev).toBe(deleteResult.rev);
    });

    test('should filter changes by since parameter', () => {
      db.createDocument({ name: 'Doc 1' }, 'doc1');
      db.createDocument({ name: 'Doc 2' }, 'doc2');
      db.createDocument({ name: 'Doc 3' }, 'doc3');
      
      const changes = db.changes({ since: '1' });
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[0].id).toBe('doc2');
      expect(changes.results[1].id).toBe('doc3');
    });

    test('should limit changes', () => {
      db.createDocument({ name: 'Doc 1' }, 'doc1');
      db.createDocument({ name: 'Doc 2' }, 'doc2');
      db.createDocument({ name: 'Doc 3' }, 'doc3');
      
      const changes = db.changes({ limit: 2 });
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[0].id).toBe('doc1');
      expect(changes.results[1].id).toBe('doc2');
    });

    test('should include documents when requested', () => {
      const doc = { name: 'Test Document', value: 42 };
      db.createDocument(doc, 'test-id');
      
      const changes = db.changes({ include_docs: true });
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].doc).toBeDefined();
      expect(changes.results[0].doc?.name).toBe('Test Document');
      expect(changes.results[0].doc?.value).toBe(42);
    });

    test('should filter by doc_ids', () => {
      db.createDocument({ name: 'Doc 1' }, 'doc1');
      db.createDocument({ name: 'Doc 2' }, 'doc2');
      db.createDocument({ name: 'Doc 3' }, 'doc3');
      
      const changes = db.changes({ doc_ids: ['doc1', 'doc3'] });
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[0].id).toBe('doc1');
      expect(changes.results[1].id).toBe('doc3');
    });

    test('should apply descending order', () => {
      db.createDocument({ name: 'Doc 1' }, 'doc1');
      db.createDocument({ name: 'Doc 2' }, 'doc2');
      db.createDocument({ name: 'Doc 3' }, 'doc3');
      
      const changes = db.changes({ descending: true });
      
      expect(changes.results).toHaveLength(3);
      expect(changes.results[0].id).toBe('doc3');
      expect(changes.results[1].id).toBe('doc2');
      expect(changes.results[2].id).toBe('doc1');
    });

    test('should apply descending order before limiting', () => {
      db.createDocument({ name: 'Doc 1' }, 'doc1');
      db.createDocument({ name: 'Doc 2' }, 'doc2');
      db.createDocument({ name: 'Doc 3' }, 'doc3');
      db.createDocument({ name: 'Doc 4' }, 'doc4');
      
      const changes = db.changes({ descending: true, limit: 2 });
      
      expect(changes.results).toHaveLength(2);
      // Should get the 2 most recent changes (doc4 and doc3)
      expect(changes.results[0].id).toBe('doc4');
      expect(changes.results[1].id).toBe('doc3');
    });

    test('should handle conflicts parameter', () => {
      db.createDocument({ name: 'Test Doc' }, 'test-id');
      
      const changes = db.changes({ conflicts: true });
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].id).toBe('test-id');
    });

    test('should handle style parameter', () => {
      db.createDocument({ name: 'Test Doc' }, 'test-id');
      
      const changes = db.changes({ style: 'all_docs' });
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].id).toBe('test-id');
    });

    test('should handle filter parameter', () => {
      db.createDocument({ name: 'Test Doc' }, 'test-id');
      
      const changes = db.changes({ filter: '_doc_ids' });
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].id).toBe('test-id');
    });
  });

  describe('Database Info', () => {
    test('should return correct database info', () => {
      const info = db.getInfo();
      
      expect(info.db_name).toBe('testdb');
      expect(info.doc_count).toBe(0);
      expect(info.update_seq).toBe(0);
    });

    test('should update document count', () => {
      db.createDocument({ name: 'Test' }, 'doc1');
      db.createDocument({ name: 'Test' }, 'doc2');
      
      const info = db.getInfo();
      expect(info.doc_count).toBe(2);
      expect(info.update_seq).toBe(2);
    });
  });

  describe('Design Documents', () => {
    test('should create design document', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      const result = db.createDesignDocument(designDoc);
      
      expect(result.ok).toBe(true);
      expect(result.id).toBe('_design/test');
      expect(result.rev).toBeDefined();
    });

    test('should reject design document with invalid ID', () => {
      const designDoc: DesignDocument = {
        _id: 'invalid',
        language: 'javascript',
        views: {}
      };

      const result = db.createDesignDocument(designDoc);
      
      expect(result.ok).toBe(false);
      expect(result.error).toBe('bad_request');
    });

    test('should get design document', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const retrieved = db.getDesignDocument('_design/test');
      
      expect(retrieved).toBeDefined();
      expect(retrieved?._id).toBe('_design/test');
      expect(retrieved?.views.by_name).toBeDefined();
    });

    test('should update design document', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      const createResult = db.createDesignDocument(designDoc);
      
      const updatedDoc: DesignDocument = {
        _id: '_design/test',
        _rev: createResult.rev,
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          },
          by_age: {
            map: 'function(doc) { if (doc.age) emit(doc.age, doc); }'
          }
        }
      };

      const updateResult = db.updateDesignDocument('_design/test', updatedDoc, createResult.rev);
      
      expect(updateResult.ok).toBe(true);
      expect(updateResult.rev).not.toBe(createResult.rev);
    });

    test('should delete design document', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {}
      };

      const createResult = db.createDesignDocument(designDoc);
      const deleteResult = db.deleteDesignDocument('_design/test', createResult.rev);
      
      expect(deleteResult.ok).toBe(true);
      
      const retrieved = db.getDesignDocument('_design/test');
      expect(retrieved).toBeNull();
    });
  });

  describe('Conflict Resolution', () => {
    test('should reject conflicts in regular updates', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);

      // Try to update with wrong revision - should be rejected
      const conflictResult = db.updateDocument('test-id', { name: 'Updated Doc' }, 'wrong-rev');
      expect(conflictResult.ok).toBe(false);
      expect(conflictResult.error).toBe('conflict');

      // Regular updates don't store conflicts
      const conflictResolver = db.getConflictResolver();
      expect(conflictResolver.hasConflicts('test-id')).toBe(false);
    });

    test('should include conflict revisions in document when requested', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);

      // Create a conflict via replication
      db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev', name: 'Replicated Doc' });

      // Get document without conflicts
      const docWithoutConflicts = db.getDocument('test-id');
      expect(docWithoutConflicts!._conflicts).toBeUndefined();

      // Get document with conflicts
      const docWithConflicts = db.getDocument('test-id', true);
      expect(docWithConflicts!._conflicts).toBeDefined();
      expect(docWithConflicts!._conflicts).toContain('wrong-rev');
    });

    test('should resolve conflicts by choosing winning revision', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);

      // Create a conflict via replication
      db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev', name: 'Replicated Doc' });

      // Resolve the conflict
      const resolveResult = db.resolveConflict('test-id', result.rev!, { name: 'Resolved Doc' });
      expect(resolveResult.ok).toBe(true);

      // Check that conflict is resolved
      const conflictResolver = db.getConflictResolver();
      expect(conflictResolver.hasConflicts('test-id')).toBe(false);
    });

    test('should include conflicts in changes feed when requested', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);

      // Create a conflict via replication
      db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev', name: 'Replicated Doc' });

      // Get changes without conflicts
      const changesWithoutConflicts = db.changes({ include_docs: true });
      expect(changesWithoutConflicts.results[0].doc!._conflicts).toBeUndefined();

      // Get changes with conflicts
      const changesWithConflicts = db.changes({ include_docs: true, conflicts: true });
      expect(changesWithConflicts.results[0].doc!._conflicts).toBeDefined();
      expect(changesWithConflicts.results[0].doc!._conflicts).toContain('wrong-rev');
    });

    test('should handle conflicts in replication by storing conflicting documents', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);
      const originalRev = result.rev!;

      // Replicate a document with conflicting revision
      const replicateResult = db.replicateDocument({
        _id: 'test-id',
        _rev: 'wrong-rev',
        name: 'Replicated Doc'
      });

      // Replication should succeed and store the conflict
      expect(replicateResult.ok).toBe(true);

      // Check that conflict was recorded
      const conflictResolver = db.getConflictResolver();
      expect(conflictResolver.hasConflicts('test-id')).toBe(true);

      // Check that we can get the conflicting document
      const conflictingDoc = db.getConflictingDoc('test-id', 'wrong-rev');
      expect(conflictingDoc).toBeDefined();
      expect(conflictingDoc!.name).toBe('Replicated Doc');
    });

    test('should get all conflicting documents', () => {
      // Create a document
      const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
      expect(result.ok).toBe(true);

      // Create multiple conflicts via replication
      db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev-1', name: 'Replicated Doc 1' });
      db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev-2', name: 'Replicated Doc 2' });

      // Get all conflicting documents
      const conflictingDocs = db.getAllConflictingDocs('test-id');
      expect(conflictingDocs).toHaveLength(2);
      
      const names = conflictingDocs.map(doc => doc.name);
      expect(names).toContain('Replicated Doc 1');
      expect(names).toContain('Replicated Doc 2');
    });
  });

  describe('Views', () => {
    beforeEach(() => {
      // Create test documents
      db.createDocument({ name: 'Alice', age: 30, city: 'New York' }, 'alice');
      db.createDocument({ name: 'Bob', age: 25, city: 'Boston' }, 'bob');
      db.createDocument({ name: 'Charlie', age: 35, city: 'New York' }, 'charlie');
      db.createDocument({ name: 'Diana', age: 28, city: 'Chicago' }, 'diana');
    });

    test('should query view with simple map function', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name');
      
      expect(result.total_rows).toBe(4);
      expect(result.rows).toHaveLength(4);
      
      // Check that results are sorted by key (name)
      const names = result.rows.map((row: any) => row.key);
      expect(names).toEqual(['Alice', 'Bob', 'Charlie', 'Diana']);
    });

    test('should query view with key filtering', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name', { key: 'Bob' });
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].key).toBe('Bob');
      expect(result.rows[0].value).toBe(25);
    });

    test('should query view with range filtering', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name', { 
        startkey: 'Bob', 
        endkey: 'Charlie' 
      });
      
      expect(result.total_rows).toBe(2);
      expect(result.rows.map((row: any) => row.key)).toEqual(['Bob', 'Charlie']);
    });

    test('should query view with descending order', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name', { descending: true });
      
      expect(result.total_rows).toBe(4);
      const names = result.rows.map((row: any) => row.key);
      expect(names).toEqual(['Diana', 'Charlie', 'Bob', 'Alice']);
    });

    test('should query view with limit and skip', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name', { 
        limit: 2, 
        skip: 1 
      });
      
      expect(result.total_rows).toBe(4);
      expect(result.rows).toHaveLength(2);
      expect(result.offset).toBe(1);
      expect(result.rows.map((row: any) => row.key)).toEqual(['Bob', 'Charlie']);
    });

    test('should query view with include_docs', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_name', { 
        include_docs: true,
        key: 'Alice'
      });
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].doc).toBeDefined();
      expect(result.rows[0].doc?.name).toBe('Alice');
      expect(result.rows[0].doc?.age).toBe(30);
    });

    test('should query view with reduce function', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_city: {
            map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
            reduce: 'function(keys, values) { return sum(values); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_city');
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].value).toBe(4); // Total count
    });

    test('should handle view with complex map function', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_city_and_age: {
            map: 'function(doc) { if (doc.city && doc.age) emit([doc.city, doc.age], doc.name); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      const result = db.queryView('_design/test', 'by_city_and_age');
      
      expect(result.total_rows).toBe(4);
      
      // Check that we have compound keys
      const firstRow = result.rows[0];
      expect(Array.isArray(firstRow.key)).toBe(true);
      expect(firstRow.key).toHaveLength(2);
    });

    test('should throw error for non-existent design document', () => {
      expect(() => {
        db.queryView('_design/nonexistent', 'by_name');
      }).toThrow('Design document not found');
    });

    test('should throw error for non-existent view', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { emit(doc.name, doc); }'
          }
        }
      };

      db.createDesignDocument(designDoc);
      
      expect(() => {
        db.queryView('_design/test', 'nonexistent');
      }).toThrow('View not found');
    });

    test('should apply sorting before filtering for correct range queries', () => {
      // Create documents with names that will test sorting order
      db.createDocument({ name: 'Charlie', age: 35 }, 'charlie');
      db.createDocument({ name: 'Alice', age: 30 }, 'alice');
      db.createDocument({ name: 'Bob', age: 25 }, 'bob');
      db.createDocument({ name: 'Diana', age: 28 }, 'diana');

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test range query - should get Bob and Charlie (sorted order)
      const result = db.queryView('_design/test', 'by_name', {
        startkey: 'Bob',
        endkey: 'Charlie'
      });

      expect(result.total_rows).toBe(2);
      // Should be in sorted order: Bob, Charlie
      expect(result.rows[0].key).toBe('Bob');
      expect(result.rows[1].key).toBe('Charlie');
    });

    test('should support group reduction', () => {
      // Clear existing data and create fresh documents with city data
      db.clear();
      db.createDocument({ name: 'Alice', city: 'New York', age: 30 }, 'alice');
      db.createDocument({ name: 'Bob', city: 'Boston', age: 25 }, 'bob');
      db.createDocument({ name: 'Charlie', city: 'New York', age: 35 }, 'charlie');
      db.createDocument({ name: 'Diana', city: 'Boston', age: 28 }, 'diana');

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          count_by_city: {
            map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
            reduce: 'function(keys, values) { return sum(values); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test group reduction
      const result = db.queryView('_design/test', 'count_by_city', {
        group: true
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows).toHaveLength(2);
      
      // Should have one result per city
      const cityCounts = result.rows.reduce((acc: any, row: any) => {
        acc[row.key] = row.value;
        return acc;
      }, {});
      
      expect(cityCounts['New York']).toBe(2);
      expect(cityCounts['Boston']).toBe(2);
    });

    test('should support group_level reduction', () => {
      // Clear existing data and create fresh documents with hierarchical data
      db.clear();
      db.createDocument({ name: 'Alice', city: 'New York', state: 'NY', age: 30 }, 'alice');
      db.createDocument({ name: 'Bob', city: 'Boston', state: 'MA', age: 25 }, 'bob');
      db.createDocument({ name: 'Charlie', city: 'New York', state: 'NY', age: 35 }, 'charlie');
      db.createDocument({ name: 'Diana', city: 'Boston', state: 'MA', age: 28 }, 'diana');

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          count_by_location: {
            map: 'function(doc) { if (doc.state && doc.city) emit([doc.state, doc.city], 1); }',
            reduce: 'function(keys, values) { return sum(values); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test group_level 1 (group by state only)
      const result = db.queryView('_design/test', 'count_by_location', {
        group_level: 1
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows).toHaveLength(2);
      
      // Should have one result per state
      const stateCounts = result.rows.reduce((acc: any, row: any) => {
        acc[row.key[0]] = row.value;
        return acc;
      }, {});
      
      expect(stateCounts['NY']).toBe(2);
      expect(stateCounts['MA']).toBe(2);
    });

    test('should support document ID range filtering', () => {
      // Clear existing data and create fresh documents with specific IDs
      db.clear();
      db.createDocument({ name: 'Alice', age: 30 }, 'alice');
      db.createDocument({ name: 'Bob', age: 25 }, 'bob');
      db.createDocument({ name: 'Charlie', age: 35 }, 'charlie');
      db.createDocument({ name: 'Diana', age: 28 }, 'diana');

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test document ID range filtering
      const result = db.queryView('_design/test', 'by_name', {
        startkey_docid: 'bob',
        endkey_docid: 'charlie'
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows[0].id).toBe('bob');
      expect(result.rows[1].id).toBe('charlie');
    });

    test('should include update_seq when requested', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test without update_seq
      const result1 = db.queryView('_design/test', 'by_name');
      expect(result1.update_seq).toBeUndefined();

      // Test with update_seq
      const result2 = db.queryView('_design/test', 'by_name', {
        update_seq: true
      });
      expect(result2.update_seq).toBeDefined();
      expect(typeof result2.update_seq).toBe('number');
    });

    test('should handle stale parameter', () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      db.createDesignDocument(designDoc);

      // Test stale=ok
      const result1 = db.queryView('_design/test', 'by_name', {
        stale: 'ok'
      });
      expect(result1.total_rows).toBe(4);

      // Test stale=update_after
      const result2 = db.queryView('_design/test', 'by_name', {
        stale: 'update_after'
      });
      expect(result2.total_rows).toBe(4);
    });
  });
});
