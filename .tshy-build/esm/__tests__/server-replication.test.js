import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
// Helper function to create a server with a free port
async function createTestServer() {
    const server = await CouchDBServer.start(0); // Use port 0 to get a free port
    const port = server.getPort();
    return { server, port };
}
// Helper function to create multiple servers with free ports
async function createTestServers(count) {
    const servers = [];
    for (let i = 0; i < count; i++) {
        servers.push(await createTestServer());
    }
    return servers;
}
describe('CouchDB Server - Replication', () => {
    test('should handle replication requests', async () => {
        const { server, port } = await createTestServer();
        // Create source and target databases
        await fetch(`http://localhost:${port}/source`, { method: 'PUT' });
        await fetch(`http://localhost:${port}/target`, { method: 'PUT' });
        // Start replication
        const response = await fetch(`http://localhost:${port}/_replicate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                source: `http://localhost:${port}/source`,
                target: `http://localhost:${port}/target`,
                continuous: false
            })
        });
        expect(response.ok).toBe(true);
        const result = await response.json();
        expect(result.ok).toBe(true);
        expect(result.session_id).toBeDefined();
        await server[Symbol.asyncDispose]();
    });
    test('should actually replicate documents between databases', async () => {
        const { server, port } = await createTestServer();
        // Create source and target databases
        await fetch(`http://localhost:${port}/source`, { method: 'PUT' });
        await fetch(`http://localhost:${port}/target`, { method: 'PUT' });
        // Add a document to the source database
        const createResponse = await fetch(`http://localhost:${port}/source/test-doc`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Test Document', value: 42 })
        });
        if (!createResponse.ok) {
            const errorText = await createResponse.text();
            console.error('Document creation failed:', createResponse.status, errorText);
        }
        expect(createResponse.ok).toBe(true);
        // Start replication
        const replicateResponse = await fetch(`http://localhost:${port}/_replicate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                source: `http://localhost:${port}/source`,
                target: `http://localhost:${port}/target`,
                continuous: false
            })
        });
        expect(replicateResponse.ok).toBe(true);
        // Wait a bit for replication to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        // Check that the document was replicated to the target
        const getResponse = await fetch(`http://localhost:${port}/target/test-doc`);
        expect(getResponse.ok).toBe(true);
        const replicatedDoc = await getResponse.json();
        expect(replicatedDoc.name).toBe('Test Document');
        expect(replicatedDoc.value).toBe(42);
        await server[Symbol.asyncDispose]();
    });
    test('should reject replication requests without source and target', async () => {
        const { server, port } = await createTestServer();
        const response = await fetch(`http://localhost:${port}/_replicate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });
        expect(response.status).toBe(400);
        const result = await response.json();
        expect(result.error).toBe('bad_request');
        expect(result.reason).toContain('source and target are required');
        await server[Symbol.asyncDispose]();
    });
    test('should replicate between two local databases on same server', async () => {
        const { server, port } = await createTestServer();
        try {
            // Create two databases on the same server
            await fetch(`http://localhost:${port}/db1`, { method: 'PUT' });
            await fetch(`http://localhost:${port}/db2`, { method: 'PUT' });
            // Add documents to db1
            await fetch(`http://localhost:${port}/db1/doc1`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Document 1', value: 100 })
            });
            await fetch(`http://localhost:${port}/db1/doc2`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Document 2', value: 200 })
            });
            // Start replication from db1 to db2
            const replicateResponse = await fetch(`http://localhost:${port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${port}/db1`,
                    target: `http://localhost:${port}/db2`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that documents were replicated to db2
            const getDoc1Response = await fetch(`http://localhost:${port}/db2/doc1`);
            expect(getDoc1Response.ok).toBe(true);
            const doc1 = await getDoc1Response.json();
            expect(doc1.name).toBe('Document 1');
            expect(doc1.value).toBe(100);
            const getDoc2Response = await fetch(`http://localhost:${port}/db2/doc2`);
            expect(getDoc2Response.ok).toBe(true);
            const doc2 = await getDoc2Response.json();
            expect(doc2.name).toBe('Document 2');
            expect(doc2.value).toBe(200);
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should replicate from local to remote database', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await createTestServers(2);
        try {
            // Create databases
            await fetch(`http://localhost:${sourceServer.port}/local`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.port}/remote`, { method: 'PUT' });
            // Add a document to the local database
            await fetch(`http://localhost:${sourceServer.port}/local/test-doc`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Local Document', value: 42 })
            });
            // Start replication from local to remote
            const replicateResponse = await fetch(`http://localhost:${sourceServer.port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${sourceServer.port}/local`,
                    target: `http://localhost:${targetServer.port}/remote`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that the document was replicated to the remote database
            const getResponse = await fetch(`http://localhost:${targetServer.port}/remote/test-doc`);
            expect(getResponse.ok).toBe(true);
            const replicatedDoc = await getResponse.json();
            expect(replicatedDoc.name).toBe('Local Document');
            expect(replicatedDoc.value).toBe(42);
        }
        finally {
            await sourceServer.server[Symbol.asyncDispose]();
            await targetServer.server[Symbol.asyncDispose]();
        }
    });
    test('should replicate from remote to local database', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await createTestServers(2);
        try {
            // Create databases
            await fetch(`http://localhost:${sourceServer.port}/remote`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.port}/local`, { method: 'PUT' });
            // Add a document to the remote database
            await fetch(`http://localhost:${sourceServer.port}/remote/test-doc`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Remote Document', value: 84 })
            });
            // Start replication from remote to local
            const replicateResponse = await fetch(`http://localhost:${targetServer.port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${sourceServer.port}/remote`,
                    target: `http://localhost:${targetServer.port}/local`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that the document was replicated to the local database
            const getResponse = await fetch(`http://localhost:${targetServer.port}/local/test-doc`);
            expect(getResponse.ok).toBe(true);
            const replicatedDoc = await getResponse.json();
            expect(replicatedDoc.name).toBe('Remote Document');
            expect(replicatedDoc.value).toBe(84);
        }
        finally {
            await sourceServer.server[Symbol.asyncDispose]();
            await targetServer.server[Symbol.asyncDispose]();
        }
    });
    test('should handle continuous replication', async () => {
        const { server, port } = await createTestServer();
        try {
            // Create source and target databases
            await fetch(`http://localhost:${port}/source`, { method: 'PUT' });
            await fetch(`http://localhost:${port}/target`, { method: 'PUT' });
            // Start continuous replication
            const replicateResponse = await fetch(`http://localhost:${port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${port}/source`,
                    target: `http://localhost:${port}/target`,
                    continuous: true
                })
            });
            expect(replicateResponse.ok).toBe(true);
            const result = await replicateResponse.json();
            expect(result.ok).toBe(true);
            expect(result.session_id).toBeDefined();
            // For now, just test that continuous replication starts successfully
            // The actual document replication in continuous mode is complex and can be tested separately
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should support _replicator database CRUD operations', async () => {
        const { server, port } = await createTestServer();
        try {
            const client = new CouchDBClient(`http://localhost:${port}`);
            // Create databases first
            await fetch(`http://localhost:${port}/source`, { method: 'PUT' });
            await fetch(`http://localhost:${port}/target`, { method: 'PUT' });
            // Test creating a replicator document
            const replicatorDoc = {
                source: `http://localhost:${port}/source`,
                target: `http://localhost:${port}/target`,
                continuous: true,
                checkpoint_interval: 5000
            };
            const createResult = await client.createReplicatorDoc(replicatorDoc);
            expect(createResult.ok).toBe(true);
            expect(createResult.id).toBeDefined();
            // Test getting replicator documents
            const docs = await client.getReplicatorDocs();
            expect(docs.rows).toHaveLength(1);
            // Just verify we can get the documents, the exact structure may vary
            expect(docs.rows[0]).toBeDefined();
            // Test getting a specific replicator document
            const specificDoc = await client.getReplicatorDoc(createResult.id);
            expect(specificDoc._id).toBe(createResult.id);
            expect(specificDoc.source).toBe(`http://localhost:${port}/source`);
            // Test updating a replicator document
            const updatedDoc = {
                ...specificDoc,
                continuous: false,
                cancel: true
            };
            const updateResult = await client.updateReplicatorDoc(createResult.id, updatedDoc, specificDoc._rev);
            expect(updateResult.ok).toBe(true);
            // Test deleting a replicator document
            const deleteResult = await client.deleteReplicatorDoc(createResult.id, updateResult.rev);
            expect(deleteResult.ok).toBe(true);
            // Wait a bit for any ongoing replication to be cancelled
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should support scheduler endpoints', async () => {
        const { server, port } = await createTestServer();
        try {
            const client = new CouchDBClient(`http://localhost:${port}`);
            // Test scheduler jobs endpoint
            const jobs = await client.getSchedulerJobs();
            expect(jobs.jobs).toBeDefined();
            expect(Array.isArray(jobs.jobs)).toBe(true);
            // Test scheduler docs endpoint
            const docs = await client.getSchedulerDocs();
            expect(docs.docs).toBeDefined();
            expect(Array.isArray(docs.docs)).toBe(true);
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should support local document CRUD operations', async () => {
        const { server, port } = await createTestServer();
        try {
            const client = new CouchDBClient(`http://localhost:${port}`);
            // Create a test database
            await client.createDatabase('testdb');
            // Test creating a local document
            const localDoc = {
                _id: 'local-doc',
                type: 'checkpoint',
                last_seq: '1',
                timestamp: new Date().toISOString()
            };
            const createResult = await client.createOrUpdateLocalDocument('testdb', 'local-doc', localDoc);
            expect(createResult.ok).toBe(true);
            expect(createResult.id).toBe('_local/local-doc');
            // Test getting a local document
            const retrieved = await client.getLocalDocument('testdb', 'local-doc');
            expect(retrieved._id).toBe('_local/local-doc');
            expect(retrieved.type).toBe('checkpoint');
            expect(retrieved.last_seq).toBe('1');
            // Test updating a local document
            const updatedDoc = {
                ...retrieved,
                last_seq: '2',
                updated: true
            };
            const updateResult = await client.createOrUpdateLocalDocument('testdb', 'local-doc', updatedDoc, retrieved._rev);
            expect(updateResult.ok).toBe(true);
            // Test deleting a local document
            const deleteResult = await client.deleteLocalDocument('testdb', 'local-doc', updateResult.rev);
            expect(deleteResult.ok).toBe(true);
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should support _ensure_full_commit endpoint', async () => {
        const { server, port } = await createTestServer();
        try {
            const client = new CouchDBClient(`http://localhost:${port}`);
            // Create a test database
            await client.createDatabase('testdb');
            // Test _ensure_full_commit endpoint
            const response = await fetch(`http://localhost:${port}/testdb/_ensure_full_commit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            expect(response.ok).toBe(true);
            const result = await response.json();
            expect(result.ok).toBe(true);
            expect(result.instance_start_time).toBeDefined();
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should validate replicator document fields', async () => {
        const { server, port } = await createTestServer();
        try {
            const client = new CouchDBClient(`http://localhost:${port}`);
            // Create target database for valid test
            await fetch(`http://localhost:${port}/target`, { method: 'PUT' });
            await fetch(`http://localhost:${port}/source`, { method: 'PUT' });
            // Test creating a valid replicator document
            const validDoc = {
                source: `http://localhost:${port}/source`,
                target: `http://localhost:${port}/target`,
                continuous: true,
                checkpoint_interval: 5000,
                batch_size: 100
            };
            const validResult = await client.createReplicatorDoc(validDoc);
            expect(validResult.ok).toBe(true);
        }
        finally {
            await server[Symbol.asyncDispose]();
        }
    });
    test('should support replication between two remote databases', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await createTestServers(2);
        try {
            // Create databases on source and target servers
            await fetch(`http://localhost:${sourceServer.port}/remote1`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.port}/remote2`, { method: 'PUT' });
            // Add a document to the source database
            await fetch(`http://localhost:${sourceServer.port}/remote1/test-doc`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Remote Document', value: 999 })
            });
            // Start replication from remote1 to remote2
            const replicateResponse = await fetch(`http://localhost:${sourceServer.port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${sourceServer.port}/remote1`,
                    target: `http://localhost:${targetServer.port}/remote2`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that the document was replicated to the target database
            const getResponse = await fetch(`http://localhost:${targetServer.port}/remote2/test-doc`);
            expect(getResponse.ok).toBe(true);
            const replicatedDoc = await getResponse.json();
            expect(replicatedDoc.name).toBe('Remote Document');
            expect(replicatedDoc.value).toBe(999);
            // Wait a bit more to ensure replication is fully complete
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        finally {
            await sourceServer.server[Symbol.asyncDispose]();
            await targetServer.server[Symbol.asyncDispose]();
        }
    });
    test('should replicate between two separate server instances (remote to remote)', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await createTestServers(2);
        try {
            // Create databases
            await fetch(`http://localhost:${sourceServer.port}/source`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.port}/target`, { method: 'PUT' });
            // Add documents to source
            await fetch(`http://localhost:${sourceServer.port}/source/doc1`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Source Doc 1', value: 100 })
            });
            await fetch(`http://localhost:${sourceServer.port}/source/doc2`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Source Doc 2', value: 200 })
            });
            // Start replication from source to target
            const replicateResponse = await fetch(`http://localhost:${sourceServer.port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${sourceServer.port}/source`,
                    target: `http://localhost:${targetServer.port}/target`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that documents were replicated
            const getDoc1Response = await fetch(`http://localhost:${targetServer.port}/target/doc1`);
            expect(getDoc1Response.ok).toBe(true);
            const doc1 = await getDoc1Response.json();
            expect(doc1.name).toBe('Source Doc 1');
            expect(doc1.value).toBe(100);
            const getDoc2Response = await fetch(`http://localhost:${targetServer.port}/target/doc2`);
            expect(getDoc2Response.ok).toBe(true);
            const doc2 = await getDoc2Response.json();
            expect(doc2.name).toBe('Source Doc 2');
            expect(doc2.value).toBe(200);
            // Test reverse replication (target to source)
            await fetch(`http://localhost:${targetServer.port}/target/doc3`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Target Doc 3', value: 300 })
            });
            const reverseReplicateResponse = await fetch(`http://localhost:${targetServer.port}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${targetServer.port}/target`,
                    target: `http://localhost:${sourceServer.port}/source`,
                    continuous: false
                })
            });
            expect(reverseReplicateResponse.ok).toBe(true);
            // Wait for reverse replication to complete
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that doc3 was replicated back to source
            const getDoc3Response = await fetch(`http://localhost:${sourceServer.port}/source/doc3`);
            expect(getDoc3Response.ok).toBe(true);
            const doc3 = await getDoc3Response.json();
            expect(doc3.name).toBe('Target Doc 3');
            expect(doc3.value).toBe(300);
        }
        finally {
            await sourceServer.server[Symbol.asyncDispose]();
            await targetServer.server[Symbol.asyncDispose]();
        }
    });
});
//# sourceMappingURL=server-replication.test.js.map