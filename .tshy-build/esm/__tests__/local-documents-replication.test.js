import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('Local Documents Replication', () => {
    let sourceServer;
    let targetServer;
    let sourcePort;
    let targetPort;
    let sourceClient;
    let targetClient;
    beforeAll(async () => {
        sourceServer = await CouchDBServer.start(0);
        targetServer = await CouchDBServer.start(0);
        sourcePort = sourceServer.getPort();
        targetPort = targetServer.getPort();
        sourceClient = new CouchDBClient(`http://localhost:${sourcePort}`);
        targetClient = new CouchDBClient(`http://localhost:${targetPort}`);
        // Create test databases
        await sourceClient.createDatabase('testdb');
        await targetClient.createDatabase('testdb');
    });
    afterAll(async () => {
        await sourceServer[Symbol.asyncDispose]();
        await targetServer[Symbol.asyncDispose]();
    });
    beforeEach(async () => {
        // Clear databases before each test
        sourceServer.clearAllDatabases();
        targetServer.clearAllDatabases();
        await sourceClient.createDatabase('testdb');
        await targetClient.createDatabase('testdb');
    });
    test('should not replicate _local documents', async () => {
        // Create a regular document on source
        const regularDoc = await sourceClient.createDocument('testdb', {
            name: 'Regular Document',
            type: 'regular'
        });
        expect(regularDoc.ok).toBe(true);
        // Create a _local document on source
        const localDoc = {
            type: 'checkpoint',
            last_seq: '1',
            source: 'test-source'
        };
        const localDocResult = await sourceClient.createOrUpdateLocalDocument('testdb', 'checkpoint', localDoc);
        expect(localDocResult.ok).toBe(true);
        // Start replication from source to target
        const replicationResult = await sourceClient.replicate({
            source: `http://localhost:${sourcePort}/testdb`,
            target: `http://localhost:${targetPort}/testdb`,
            create_target: true
        });
        expect(replicationResult.ok).toBe(true);
        // Wait for replication to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        // Verify regular document was replicated
        const replicatedRegularDoc = await targetClient.getDocument('testdb', regularDoc.id);
        expect(replicatedRegularDoc).toBeDefined();
        expect(replicatedRegularDoc.name).toBe('Regular Document');
        expect(replicatedRegularDoc.type).toBe('regular');
        // Verify _local document was NOT replicated
        try {
            await targetClient.getLocalDocument('testdb', 'checkpoint');
            fail('_local document should not have been replicated');
        }
        catch (error) {
            expect(error.message).toContain('404');
        }
        // Verify _local document still exists on source
        const sourceLocalDoc = await sourceClient.getLocalDocument('testdb', 'checkpoint');
        expect(sourceLocalDoc).toBeDefined();
        expect(sourceLocalDoc.type).toBe('checkpoint');
    });
    test('should not include _local documents in changes feed', async () => {
        // Create a regular document
        const regularDoc = await sourceClient.createDocument('testdb', {
            name: 'Regular Document',
            type: 'regular'
        });
        expect(regularDoc.ok).toBe(true);
        // Create a _local document
        const localDoc = {
            type: 'checkpoint',
            last_seq: '1'
        };
        const localDocResult = await sourceClient.createOrUpdateLocalDocument('testdb', 'checkpoint', localDoc);
        expect(localDocResult.ok).toBe(true);
        // Get changes feed
        const changes = await sourceClient.getChanges('testdb');
        // Should only include the regular document, not the _local document
        expect(changes.results).toHaveLength(1);
        expect(changes.results[0].id).toBe(regularDoc.id);
        expect(changes.results[0].id).not.toBe('_local/checkpoint');
    });
    test('should not include _local documents in changes feed with include_docs', async () => {
        // Create a regular document
        const regularDoc = await sourceClient.createDocument('testdb', {
            name: 'Regular Document',
            type: 'regular'
        });
        expect(regularDoc.ok).toBe(true);
        // Create a _local document
        const localDoc = {
            type: 'checkpoint',
            last_seq: '1'
        };
        const localDocResult = await sourceClient.createOrUpdateLocalDocument('testdb', 'checkpoint', localDoc);
        expect(localDocResult.ok).toBe(true);
        // Get changes feed with include_docs
        const changes = await sourceClient.getChanges('testdb', { include_docs: true });
        // Should only include the regular document, not the _local document
        expect(changes.results).toHaveLength(1);
        expect(changes.results[0].id).toBe(regularDoc.id);
        expect(changes.results[0].doc).toBeDefined();
        expect(changes.results[0].doc?.name).toBe('Regular Document');
        // Verify no _local documents in results
        const localDocChanges = changes.results.filter(change => change.id.startsWith('_local/'));
        expect(localDocChanges).toHaveLength(0);
    });
    test('should handle replication checkpoints as _local documents', async () => {
        // Create a regular document on source
        const regularDoc = await sourceClient.createDocument('testdb', {
            name: 'Regular Document',
            type: 'regular'
        });
        expect(regularDoc.ok).toBe(true);
        // Start replication - this should create a checkpoint as a _local document on target
        const replicationResult = await sourceClient.replicate({
            source: `http://localhost:${sourcePort}/testdb`,
            target: `http://localhost:${targetPort}/testdb`,
            create_target: true
        });
        expect(replicationResult.ok).toBe(true);
        // Wait for replication to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        // The replication should have created a checkpoint _local document on the target
        // But this should not be replicated back to the source
        const targetChanges = await targetClient.getChanges('testdb');
        // Should only include the replicated regular document, not any _local checkpoint documents
        expect(targetChanges.results).toHaveLength(1);
        expect(targetChanges.results[0].id).toBe(regularDoc.id);
        // Verify no _local documents in target changes
        const localDocChanges = targetChanges.results.filter(change => change.id.startsWith('_local/'));
        expect(localDocChanges).toHaveLength(0);
    });
    test('should allow _local documents to be created and managed independently', async () => {
        // Create _local documents on both servers
        const sourceLocalDoc = {
            type: 'source-checkpoint',
            last_seq: '1'
        };
        const sourceResult = await sourceClient.createOrUpdateLocalDocument('testdb', 'source-checkpoint', sourceLocalDoc);
        expect(sourceResult.ok).toBe(true);
        const targetLocalDoc = {
            type: 'target-checkpoint',
            last_seq: '2'
        };
        const targetResult = await targetClient.createOrUpdateLocalDocument('testdb', 'target-checkpoint', targetLocalDoc);
        expect(targetResult.ok).toBe(true);
        // Start replication
        const replicationResult = await sourceClient.replicate({
            source: `http://localhost:${sourcePort}/testdb`,
            target: `http://localhost:${targetPort}/testdb`,
            create_target: true
        });
        expect(replicationResult.ok).toBe(true);
        // Wait for replication to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        // Verify both _local documents still exist independently
        const sourceLocalDocAfter = await sourceClient.getLocalDocument('testdb', 'source-checkpoint');
        expect(sourceLocalDocAfter).toBeDefined();
        expect(sourceLocalDocAfter.type).toBe('source-checkpoint');
        const targetLocalDocAfter = await targetClient.getLocalDocument('testdb', 'target-checkpoint');
        expect(targetLocalDocAfter).toBeDefined();
        expect(targetLocalDocAfter.type).toBe('target-checkpoint');
        // Verify they were not cross-replicated
        try {
            await sourceClient.getLocalDocument('testdb', 'target-checkpoint');
            fail('Target _local document should not be on source');
        }
        catch (error) {
            expect(error.message).toContain('404');
        }
        try {
            await targetClient.getLocalDocument('testdb', 'source-checkpoint');
            fail('Source _local document should not be on target');
        }
        catch (error) {
            expect(error.message).toContain('404');
        }
    });
});
//# sourceMappingURL=local-documents-replication.test.js.map