import { InMemoryDatabase } from '../database.js';
describe('InMemoryDatabase - Core Operations', () => {
    let db;
    beforeEach(() => {
        db = new InMemoryDatabase('testdb');
    });
    describe('Document Operations', () => {
        test('should create a document', () => {
            const doc = { name: 'Test Document', value: 42 };
            const result = db.createDocument(doc);
            expect(result.ok).toBe(true);
            expect(result.id).toBeDefined();
            expect(result.rev).toBeDefined();
        });
        test('should create a document with specific ID', () => {
            const doc = { name: 'Test Document' };
            const result = db.createDocument(doc, 'test-id');
            expect(result.ok).toBe(true);
            expect(result.id).toBe('test-id');
        });
        test('should get a document', () => {
            const doc = { name: 'Test Document', value: 42 };
            const createResult = db.createDocument(doc, 'test-id');
            const retrievedDoc = db.getDocument('test-id');
            expect(retrievedDoc).toBeDefined();
            expect(retrievedDoc._id).toBe('test-id');
            expect(retrievedDoc.name).toBe('Test Document');
            expect(retrievedDoc.value).toBe(42);
        });
        test('should return null for non-existent document', () => {
            const doc = db.getDocument('non-existent');
            expect(doc).toBeNull();
        });
        test('should update a document', () => {
            const doc = { name: 'Original', value: 10 };
            const createResult = db.createDocument(doc, 'test-id');
            const updatedDoc = { name: 'Updated', value: 20 };
            const updateResult = db.updateDocument('test-id', updatedDoc, createResult.rev);
            expect(updateResult.ok).toBe(true);
            const retrievedDoc = db.getDocument('test-id');
            expect(retrievedDoc.name).toBe('Updated');
            expect(retrievedDoc.value).toBe(20);
        });
        test('should fail to update with wrong revision', () => {
            const doc = { name: 'Original' };
            db.createDocument(doc, 'test-id');
            const updatedDoc = { name: 'Updated' };
            const updateResult = db.updateDocument('test-id', updatedDoc, 'wrong-rev');
            expect(updateResult.ok).toBe(false);
            expect(updateResult.error).toBe('conflict');
        });
        test('should delete a document', () => {
            const doc = { name: 'To Delete' };
            const createResult = db.createDocument(doc, 'test-id');
            const deleteResult = db.deleteDocument('test-id', createResult.rev);
            expect(deleteResult.ok).toBe(true);
            const retrievedDoc = db.getDocument('test-id');
            expect(retrievedDoc).toBeNull();
        });
    });
    describe('Bulk Operations', () => {
        test('should handle bulk document creation', () => {
            const docs = [
                { _id: 'doc1', name: 'Document 1' },
                { _id: 'doc2', name: 'Document 2' },
                { _id: 'doc3', name: 'Document 3' }
            ];
            const result = db.bulkDocs(docs);
            expect(result.results).toHaveLength(3);
            expect(result.results.every((r) => r.rev)).toBe(true);
        });
        test('should handle bulk document updates', () => {
            // Create initial documents
            const initialDocs = [
                { _id: 'doc1', name: 'Original 1' },
                { _id: 'doc2', name: 'Original 2' }
            ];
            db.bulkDocs(initialDocs);
            // Update documents
            const updatedDocs = [
                { _id: 'doc1', name: 'Updated 1', _rev: db.getDocument('doc1')._rev },
                { _id: 'doc2', name: 'Updated 2', _rev: db.getDocument('doc2')._rev }
            ];
            const result = db.bulkDocs(updatedDocs);
            expect(result.results).toHaveLength(2);
            expect(result.results.every((r) => r.rev)).toBe(true);
        });
    });
    describe('Query Operations', () => {
        beforeEach(() => {
            // Create test documents
            db.createDocument({ name: 'Document 1' }, 'doc1');
            db.createDocument({ name: 'Document 2' }, 'doc2');
            db.createDocument({ name: 'Document 3' }, 'doc3');
        });
        test('should get all documents', () => {
            const result = db.allDocs();
            expect(result.total_rows).toBe(3);
            expect(result.rows).toHaveLength(3);
            expect(result.rows[0].id).toBe('doc1');
        });
        test('should get all documents with docs included', () => {
            const result = db.allDocs({ include_docs: true });
            expect(result.total_rows).toBe(3);
            expect(result.rows[0].doc).toBeDefined();
            expect(result.rows[0].doc?.name).toBe('Document 1');
        });
        test('should limit results', () => {
            const result = db.allDocs({ limit: 2 });
            expect(result.rows).toHaveLength(2);
        });
        test('should skip results', () => {
            const result = db.allDocs({ skip: 1 });
            expect(result.rows).toHaveLength(2);
            expect(result.rows[0].id).toBe('doc2');
        });
        test('should filter by key', () => {
            const result = db.allDocs({ key: 'doc2' });
            expect(result.rows).toHaveLength(1);
            expect(result.rows[0].id).toBe('doc2');
        });
        test('should filter by multiple keys', () => {
            const result = db.allDocs({ keys: ['doc1', 'doc3'] });
            expect(result.rows).toHaveLength(2);
            expect(result.rows.map((r) => r.id)).toContain('doc1');
            expect(result.rows.map((r) => r.id)).toContain('doc3');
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
            const info = db.getInfo();
            expect(info.doc_count).toBe(1);
            expect(info.update_seq).toBe(1);
        });
    });
});
//# sourceMappingURL=database-core.test.js.map