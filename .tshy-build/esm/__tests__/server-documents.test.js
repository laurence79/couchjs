import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('CouchDB Server - Document Operations', () => {
    let server;
    let client;
    let port;
    beforeAll(async () => {
        server = new CouchDBServer(0); // Use port 0 to get a free port
        await server.start();
        port = server.getPort();
        client = new CouchDBClient(`http://localhost:${port}`);
    });
    afterAll(async () => {
        await server.stop();
    });
    beforeEach(() => {
        server.clearAllDatabases();
    });
    describe('Document Operations', () => {
        beforeEach(async () => {
            await client.createDatabase('testdb');
        });
        test('should get all documents', async () => {
            const docs = [
                { _id: 'doc1', name: 'Document 1' },
                { _id: 'doc2', name: 'Document 2' }
            ];
            await client.bulkDocs('testdb', docs);
            const allDocs = await client.getAllDocs('testdb', { include_docs: true });
            expect(allDocs.total_rows).toBe(2);
            expect(allDocs.rows).toHaveLength(2);
            expect(allDocs.rows.every((row) => row.doc)).toBe(true);
        });
        test('should handle bulk operations', async () => {
            const docs = [
                { _id: 'bulk1', name: 'Bulk 1' },
                { _id: 'bulk2', name: 'Bulk 2' },
                { _id: 'bulk3', name: 'Bulk 3' }
            ];
            const result = await client.bulkDocs('testdb', docs);
            expect(result.results).toHaveLength(3);
            expect(result.results.every((r) => r.rev)).toBe(true);
        });
        test('should get changes feed', async () => {
            // Create some documents
            await client.createDocument('testdb', { name: 'Doc 1' });
            await client.createDocument('testdb', { name: 'Doc 2' });
            const changes = await client.getChanges('testdb');
            expect(changes.results).toHaveLength(2);
            expect(changes.results[0].id).toBeDefined();
            expect(changes.results[0].changes).toHaveLength(1);
            expect(changes.results[0].changes[0].rev).toBeDefined();
            expect(changes.last_seq).toBeDefined();
        });
        test('should get changes with include_docs', async () => {
            await client.createDocument('testdb', { name: 'Test Doc', value: 42 });
            const changes = await client.getChanges('testdb', { include_docs: true });
            expect(changes.results).toHaveLength(1);
            expect(changes.results[0].doc).toBeDefined();
            expect(changes.results[0].doc?.name).toBe('Test Doc');
            expect(changes.results[0].doc?.value).toBe(42);
        });
        test('should get changes with since parameter', async () => {
            await client.createDocument('testdb', { name: 'Doc 1' });
            const changes1 = await client.getChanges('testdb');
            await client.createDocument('testdb', { name: 'Doc 2' });
            const changes2 = await client.getChanges('testdb', { since: changes1.last_seq });
            expect(changes2.results).toHaveLength(1);
            expect(changes2.results[0].doc?.name).toBe('Doc 2');
        });
        test('should get changes with limit', async () => {
            await client.createDocument('testdb', { name: 'Doc 1' });
            await client.createDocument('testdb', { name: 'Doc 2' });
            await client.createDocument('testdb', { name: 'Doc 3' });
            const changes = await client.getChanges('testdb', { limit: 2 });
            expect(changes.results).toHaveLength(2);
        });
        test('should handle longpoll feed type', async () => {
            // Create a document first
            await client.createDocument('testdb', { name: 'Initial Doc' });
            // Get changes with longpoll feed
            const changes = await client.getChanges('testdb', {
                feed: 'longpoll',
                timeout: 1000 // 1 second timeout
            });
            expect(changes.results).toBeDefined();
            expect(changes.last_seq).toBeDefined();
        });
        test('should handle continuous feed type', async () => {
            // Test that continuous feed starts properly and can be closed
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 1000); // 1 second timeout
            try {
                const response = await fetch(`http://localhost:${port}/testdb/_changes?feed=continuous&timeout=1000`, {
                    signal: controller.signal
                });
                expect(response.status).toBe(200);
                expect(response.headers.get('content-type')).toContain('application/json');
            }
            catch (error) {
                // AbortError is expected due to timeout
                expect(error.name).toBe('AbortError');
            }
            finally {
                clearTimeout(timeoutId);
            }
        }, 2000);
        test('should handle eventsource feed type', async () => {
            // Test that eventsource feed starts properly and can be closed
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 1000); // 1 second timeout
            try {
                const response = await fetch(`http://localhost:${port}/testdb/_changes?feed=eventsource&timeout=1000`, {
                    signal: controller.signal
                });
                expect(response.status).toBe(200);
                expect(response.headers.get('content-type')).toContain('text/event-stream');
            }
            catch (error) {
                // AbortError is expected due to timeout
                expect(error.name).toBe('AbortError');
            }
            finally {
                clearTimeout(timeoutId);
            }
        }, 2000);
        test('should support HEAD request for document', async () => {
            const doc = { name: 'Test Document', value: 42 };
            const createResult = await client.createDocument('testdb', doc);
            const response = await client.headDocument('testdb', createResult.id);
            expect(response.status).toBe(200);
            expect(response.headers.get('content-type')).toContain('application/json');
            // Check for ETag header
            const etag = response.headers.get('etag');
            expect(etag).toBeDefined();
            expect(etag).toContain(createResult.rev);
        });
        test('should return 404 for HEAD request on non-existent document', async () => {
            try {
                await client.headDocument('testdb', 'non-existent-doc');
                fail('Should have thrown an error');
            }
            catch (error) {
                expect(error.message).toContain('404');
            }
        });
        test('should copy document to new ID', async () => {
            const doc = { name: 'Original Document', value: 100 };
            const createResult = await client.createDocument('testdb', doc);
            const copyResult = await client.copyDocument('testdb', createResult.id, 'copied-doc');
            expect(copyResult.ok).toBe(true);
            expect(copyResult.id).toBe('copied-doc');
            expect(copyResult.rev).toBeDefined();
            // Verify the copied document exists and has the same content
            const copiedDoc = await client.getDocument('testdb', 'copied-doc');
            expect(copiedDoc.name).toBe('Original Document');
            expect(copiedDoc.value).toBe(100);
            expect(copiedDoc._id).toBe('copied-doc');
        });
        test('should copy document with target revision (update)', async () => {
            // Create original document
            const doc = { name: 'Original Document', value: 100 };
            const createResult = await client.createDocument('testdb', doc);
            // Create target document with specific ID
            const targetDoc = { _id: 'target-doc', name: 'Target Document', value: 200 };
            const targetResult = await client.createDocument('testdb', targetDoc);
            // Copy original to target with revision (should update target)
            const copyResult = await client.copyDocument('testdb', createResult.id, 'target-doc', targetResult.rev);
            expect(copyResult.ok).toBe(true);
            expect(copyResult.id).toBe('target-doc');
            expect(copyResult.rev).toBeDefined();
            expect(copyResult.rev).not.toBe(targetResult.rev); // Should be a new revision
            // Verify the target document was updated with original content
            const updatedDoc = await client.getDocument('testdb', 'target-doc');
            expect(updatedDoc.name).toBe('Original Document');
            expect(updatedDoc.value).toBe(100);
        });
        test('should return 404 when copying non-existent document', async () => {
            await expect(client.copyDocument('testdb', 'non-existent-doc', 'target-doc'))
                .rejects.toThrow('404');
        });
        test('should return 409 when copying to existing document without revision', async () => {
            // Create source document
            const sourceDoc = { name: 'Source Document' };
            const sourceResult = await client.createDocument('testdb', sourceDoc);
            // Create target document with specific ID
            const targetDoc = { _id: 'target-doc', name: 'Target Document' };
            await client.createDocument('testdb', targetDoc);
            // Try to copy to existing document without revision
            await expect(client.copyDocument('testdb', sourceResult.id, 'target-doc'))
                .rejects.toThrow('409');
        });
        test('should create and query design document', async () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            const result = await client.createDesignDocument('testdb', designDoc);
            expect(result.ok).toBe(true);
            const retrieved = await client.getDesignDocument('testdb', 'test');
            expect(retrieved._id).toBe('_design/test');
            expect(retrieved.views.by_name).toBeDefined();
        });
        test('should query view through HTTP', async () => {
            // Create test documents
            await client.createDocument('testdb', { name: 'Alice', age: 30 });
            await client.createDocument('testdb', { name: 'Bob', age: 25 });
            // Create design document
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            await client.createDesignDocument('testdb', designDoc);
            // Query the view
            const result = await client.queryView('testdb', 'test', 'by_name');
            expect(result.total_rows).toBe(2);
            expect(result.rows).toHaveLength(2);
            expect(result.rows[0].key).toBe('Alice');
            expect(result.rows[0].value).toBe(30);
        });
        test('should query view with options', async () => {
            // Create test documents
            await client.createDocument('testdb', { name: 'Alice', age: 30 });
            await client.createDocument('testdb', { name: 'Bob', age: 25 });
            await client.createDocument('testdb', { name: 'Charlie', age: 35 });
            // Create design document
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            await client.createDesignDocument('testdb', designDoc);
            // Query with key filtering
            const result = await client.queryView('testdb', 'test', 'by_name', { key: 'Bob' });
            expect(result.total_rows).toBe(1);
            expect(result.rows[0].key).toBe('Bob');
            expect(result.rows[0].value).toBe(25);
        });
        test('should update design document', async () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            const createResult = await client.createDesignDocument('testdb', designDoc);
            const updatedDoc = {
                _id: '_design/test',
                _rev: createResult.rev,
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    },
                    by_age: {
                        map: 'function(doc) { if (doc.age) emit(doc.age, doc.name); }'
                    }
                }
            };
            const updateResult = await client.updateDesignDocument('testdb', 'test', updatedDoc, createResult.rev);
            expect(updateResult.ok).toBe(true);
            expect(updateResult.rev).not.toBe(createResult.rev);
        });
        test('should delete design document', async () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {}
            };
            const createResult = await client.createDesignDocument('testdb', designDoc);
            const deleteResult = await client.deleteDesignDocument('testdb', 'test', createResult.rev);
            expect(deleteResult.ok).toBe(true);
        });
    });
});
//# sourceMappingURL=server-documents.test.js.map