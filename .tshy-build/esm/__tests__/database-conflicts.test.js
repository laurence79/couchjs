import { InMemoryDatabase } from '../database.js';
describe('InMemoryDatabase - Conflict Resolution', () => {
    let db;
    beforeEach(() => {
        db = new InMemoryDatabase('testdb');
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
            expect(docWithoutConflicts._conflicts).toBeUndefined();
            // Get document with conflicts
            const docWithConflicts = db.getDocument('test-id', true);
            expect(docWithConflicts._conflicts).toBeDefined();
            expect(docWithConflicts._conflicts).toContain('wrong-rev');
        });
        test('should resolve conflicts by choosing winning revision', () => {
            // Create a document
            const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
            expect(result.ok).toBe(true);
            // Create a conflict via replication
            db.replicateDocument({ _id: 'test-id', _rev: 'wrong-rev', name: 'Replicated Doc' });
            // Resolve the conflict
            const resolveResult = db.resolveConflict('test-id', result.rev, { name: 'Resolved Doc' });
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
            expect(changesWithoutConflicts.results[0].doc._conflicts).toBeUndefined();
            // Get changes with conflicts
            const changesWithConflicts = db.changes({ include_docs: true, conflicts: true });
            expect(changesWithConflicts.results[0].doc._conflicts).toBeDefined();
            expect(changesWithConflicts.results[0].doc._conflicts).toContain('wrong-rev');
        });
        test('should handle conflicts in replication by storing conflicting documents', () => {
            // Create a document
            const result = db.createDocument({ name: 'Test Doc' }, 'test-id');
            expect(result.ok).toBe(true);
            const originalRev = result.rev;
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
            expect(conflictingDoc.name).toBe('Replicated Doc');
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
});
//# sourceMappingURL=database-conflicts.test.js.map