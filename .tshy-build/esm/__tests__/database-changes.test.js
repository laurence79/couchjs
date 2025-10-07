import { InMemoryDatabase } from '../database.js';
describe('InMemoryDatabase - Changes Feed', () => {
    let db;
    beforeEach(() => {
        db = new InMemoryDatabase('testdb');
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
});
//# sourceMappingURL=database-changes.test.js.map