import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('CouchDB Server - Core Operations', () => {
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
    describe('Server Info', () => {
        test('should return server info', async () => {
            const info = await client.getServerInfo();
            expect(info.couchdb).toBe('Welcome');
            expect(info.version).toBeDefined();
            expect(info.uuid).toBeDefined();
        });
    });
    describe('Database Management', () => {
        test('should list all databases', async () => {
            const dbs = await client.getAllDatabases();
            expect(Array.isArray(dbs)).toBe(true);
        });
        test('should create a database', async () => {
            const result = await client.createDatabase('testdb');
            expect(result.ok).toBe(true);
            const dbs = await client.getAllDatabases();
            expect(dbs).toContain('testdb');
        });
        test('should get database info', async () => {
            await client.createDatabase('testdb');
            const info = await client.getDatabaseInfo('testdb');
            expect(info.db_name).toBe('testdb');
            expect(info.doc_count).toBe(0);
        });
        test('should delete a database', async () => {
            await client.createDatabase('testdb');
            const result = await client.deleteDatabase('testdb');
            expect(result.ok).toBe(true);
            const dbs = await client.getAllDatabases();
            expect(dbs).not.toContain('testdb');
        });
        test('should return 404 for non-existent database', async () => {
            try {
                await client.getDatabaseInfo('nonexistent');
                fail('Should have thrown an error');
            }
            catch (error) {
                expect(error.message).toContain('404');
            }
        });
    });
    describe('Basic Document Operations', () => {
        beforeEach(async () => {
            await client.createDatabase('testdb');
        });
        test('should create a document', async () => {
            const doc = { name: 'Test Document', value: 42 };
            const result = await client.createDocument('testdb', doc);
            expect(result.ok).toBe(true);
            expect(result.id).toBeDefined();
            expect(result.rev).toBeDefined();
        });
        test('should get a document', async () => {
            const doc = { name: 'Test Document', value: 42 };
            const createResult = await client.createDocument('testdb', doc);
            const retrieved = await client.getDocument('testdb', createResult.id);
            expect(retrieved.name).toBe('Test Document');
            expect(retrieved.value).toBe(42);
        });
        test('should update a document', async () => {
            const doc = { name: 'Original', value: 10 };
            const createResult = await client.createDocument('testdb', doc);
            const updatedDoc = { name: 'Updated', value: 20 };
            const updateResult = await client.updateDocument('testdb', createResult.id, updatedDoc, createResult.rev);
            expect(updateResult.ok).toBe(true);
            const retrieved = await client.getDocument('testdb', createResult.id);
            expect(retrieved.name).toBe('Updated');
            expect(retrieved.value).toBe(20);
        });
        test('should delete a document', async () => {
            const doc = { name: 'To Delete' };
            const createResult = await client.createDocument('testdb', doc);
            const deleteResult = await client.deleteDocument('testdb', createResult.id, createResult.rev);
            expect(deleteResult.ok).toBe(true);
            try {
                await client.getDocument('testdb', createResult.id);
                fail('Should have thrown an error');
            }
            catch (error) {
                expect(error.message).toContain('404');
            }
        });
    });
});
//# sourceMappingURL=server-core.test.js.map