import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
describe('CouchDB Server - Utilities', () => {
    let server;
    let client;
    let port;
    beforeAll(async () => {
        server = await CouchDBServer.start(0); // Use port 0 to get a free port
        port = server.getPort();
        client = new CouchDBClient(`http://localhost:${port}`);
        // Small delay to ensure server is fully ready
        await new Promise(resolve => setTimeout(resolve, 100));
    });
    afterAll(async () => {
        await server[Symbol.asyncDispose]();
    });
    test('should reset server and clear all databases', async () => {
        // Create some databases and documents
        await client.createDatabase('testdb1');
        await client.createDatabase('testdb2');
        await client.createDocument('testdb1', { name: 'Test Doc' });
        // Verify databases exist
        const dbs = await client.getAllDatabases();
        expect(dbs).toContain('testdb1');
        expect(dbs).toContain('testdb2');
        // Reset the server using the client (more reliable than direct fetch)
        const response = await fetch(`http://localhost:${port}/_reset`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        expect(response.ok).toBe(true);
        const result = await response.json();
        expect(result.ok).toBe(true);
        expect(result.message).toBe('Server reset successfully');
        // Verify databases are cleared
        const clearedDbs = await client.getAllDatabases();
        expect(clearedDbs).toHaveLength(0);
    });
    test('should support async disposal', async () => {
        const testServer = await CouchDBServer.start(0); // Use port 0 to get a free port
        const testPort = testServer.getPort();
        // Verify server is running
        const testClient = new CouchDBClient(`http://localhost:${testPort}`);
        await testClient.getServerInfo();
        // Test async disposal
        await testServer[Symbol.asyncDispose]();
        // Verify server is stopped (should throw error)
        try {
            await testClient.getServerInfo();
            fail('Server should be stopped');
        }
        catch (error) {
            expect(error.message).toContain('fetch failed');
        }
    });
    test('should properly clean up streaming connections when stopped', async () => {
        const testServer = await CouchDBServer.start(0); // Use port 0 to get a free port
        const testPort = testServer.getPort();
        // Create a test database
        const testClient = new CouchDBClient(`http://localhost:${testPort}`);
        await testClient.createDatabase('testdb');
        // Start a continuous feed connection (no abort controller - let server close gracefully)
        const continuousPromise = fetch(`http://localhost:${testPort}/testdb/_changes?feed=continuous&timeout=10000`)
            .then(response => {
            // If we get here, the connection was closed gracefully
            return { closed: true, status: response.status };
        })
            .catch(err => {
            // Connection should be closed cleanly, not aborted
            if (err.code === 'ECONNRESET' || err.code === 'EPIPE') {
                return { closed: true, error: err.code };
            }
            throw err;
        });
        // Start an eventsource feed connection (no abort controller - let server close gracefully)
        const eventSourcePromise = fetch(`http://localhost:${testPort}/testdb/_changes?feed=eventsource&timeout=10000`)
            .then(response => {
            // If we get here, the connection was closed gracefully
            return { closed: true, status: response.status };
        })
            .catch(err => {
            // Connection should be closed cleanly, not aborted
            if (err.code === 'ECONNRESET' || err.code === 'EPIPE') {
                return { closed: true, error: err.code };
            }
            throw err;
        });
        // Give connections time to establish
        await new Promise(resolve => setTimeout(resolve, 100));
        // Stop the server - this should clean up all connections gracefully
        await testServer[Symbol.asyncDispose]();
        // Both requests should be closed gracefully (not aborted)
        const results = await Promise.allSettled([continuousPromise, eventSourcePromise]);
        // Both promises should be resolved with closed: true
        results.forEach((result, index) => {
            expect(result.status).toBe('fulfilled');
            if (result.status === 'fulfilled') {
                expect(result.value).toHaveProperty('closed', true);
            }
        });
    });
});
//# sourceMappingURL=server-utilities.test.js.map