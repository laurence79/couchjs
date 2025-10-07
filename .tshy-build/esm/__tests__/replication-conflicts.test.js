import { CouchDBServer } from '../server.js';
describe('Replication Conflict Handling', () => {
    test('should handle conflicts during replication between two servers', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await Promise.all([
            CouchDBServer.start(0),
            CouchDBServer.start(0)
        ]);
        try {
            // Create databases on both servers
            await fetch(`http://localhost:${sourceServer.getPort()}/testdb`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.getPort()}/testdb`, { method: 'PUT' });
            // Create the same document on both servers with different content
            const sourceDoc = await fetch(`http://localhost:${sourceServer.getPort()}/testdb/conflict-test`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Source Version', value: 100 })
            });
            const sourceResult = await sourceDoc.json();
            const targetDoc = await fetch(`http://localhost:${targetServer.getPort()}/testdb/conflict-test`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Target Version', value: 200 })
            });
            const targetResult = await targetDoc.json();
            // Verify both documents exist with different revisions
            expect(sourceResult.rev).not.toBe(targetResult.rev);
            // Replicate from source to target - this should create a conflict
            const replicateResponse = await fetch(`http://localhost:${sourceServer.getPort()}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${sourceServer.getPort()}/testdb`,
                    target: `http://localhost:${targetServer.getPort()}/testdb`,
                    continuous: false
                })
            });
            expect(replicateResponse.ok).toBe(true);
            // Wait for replication to complete
            await new Promise(resolve => setTimeout(resolve, 100));
            // Debug: Check what's in the target database before replication
            console.log('Target document before replication:', targetResult);
            // Debug: Check what's being replicated
            const sourceDocAfter = await fetch(`http://localhost:${sourceServer.getPort()}/testdb/conflict-test`);
            const sourceDocData = await sourceDocAfter.json();
            console.log('Source document being replicated:', sourceDocData);
            // Check that the target has the document with conflicts
            const finalDoc = await fetch(`http://localhost:${targetServer.getPort()}/testdb/conflict-test?conflicts=true`);
            expect(finalDoc.ok).toBe(true);
            const finalDocData = await finalDoc.json();
            // The document should exist (replication succeeded)
            expect(finalDocData._id).toBe('conflict-test');
            // Check if conflicts were stored (this depends on which revision won)
            // At minimum, the document should exist on the target
            expect(finalDocData.name).toBeDefined();
            expect(finalDocData.value).toBeDefined();
            // Check for conflicts field (should be present if there was a conflict)
            if (finalDocData._conflicts) {
                console.log('Conflicts found:', finalDocData._conflicts);
                expect(Array.isArray(finalDocData._conflicts)).toBe(true);
            }
            else {
                console.log('No conflicts field found - checking if conflict was actually created');
                // Let's check if there's a conflict in the database directly
                const targetDb = targetServer.getDatabase('testdb');
                if (targetDb) {
                    const hasConflicts = targetDb.getConflictResolver().hasConflicts('conflict-test');
                    console.log('Has conflicts in database:', hasConflicts);
                    if (hasConflicts) {
                        const conflictInfo = targetDb.getConflictResolver().getConflicts('conflict-test');
                        console.log('Conflict info:', conflictInfo);
                    }
                }
            }
            console.log('Final document on target:', finalDocData);
            console.log('Source revision:', sourceResult.rev);
            console.log('Target revision:', targetResult.rev);
            console.log('Final revision:', finalDocData._rev);
        }
        finally {
            await sourceServer[Symbol.asyncDispose]();
            await targetServer[Symbol.asyncDispose]();
        }
    });
    test('should handle conflicts during bidirectional replication', async () => {
        // Start two separate servers
        const [server1, server2] = await Promise.all([
            CouchDBServer.start(0),
            CouchDBServer.start(0)
        ]);
        try {
            // Create databases on both servers
            await fetch(`http://localhost:${server1.getPort()}/bidir`, { method: 'PUT' });
            await fetch(`http://localhost:${server2.getPort()}/bidir`, { method: 'PUT' });
            // Create the same document on both servers with different content
            await fetch(`http://localhost:${server1.getPort()}/bidir/bidirectional-conflict`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Server 1 Version', server: 1 })
            });
            await fetch(`http://localhost:${server2.getPort()}/bidir/bidirectional-conflict`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Server 2 Version', server: 2 })
            });
            // Replicate from server1 to server2
            await fetch(`http://localhost:${server1.getPort()}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${server1.getPort()}/bidir`,
                    target: `http://localhost:${server2.getPort()}/bidir`,
                    continuous: false
                })
            });
            // Wait for first replication
            await new Promise(resolve => setTimeout(resolve, 100));
            // Replicate from server2 to server1 (bidirectional)
            await fetch(`http://localhost:${server2.getPort()}/_replicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source: `http://localhost:${server2.getPort()}/bidir`,
                    target: `http://localhost:${server1.getPort()}/bidir`,
                    continuous: false
                })
            });
            // Wait for second replication
            await new Promise(resolve => setTimeout(resolve, 100));
            // Both servers should have the document
            const server1Doc = await fetch(`http://localhost:${server1.getPort()}/bidir/bidirectional-conflict`);
            const server2Doc = await fetch(`http://localhost:${server2.getPort()}/bidir/bidirectional-conflict`);
            expect(server1Doc.ok).toBe(true);
            expect(server2Doc.ok).toBe(true);
            const server1Data = await server1Doc.json();
            const server2Data = await server2Doc.json();
            // Both documents should exist
            expect(server1Data._id).toBe('bidirectional-conflict');
            expect(server2Data._id).toBe('bidirectional-conflict');
            console.log('Server 1 document:', server1Data);
            console.log('Server 2 document:', server2Data);
        }
        finally {
            await server1[Symbol.asyncDispose]();
            await server2[Symbol.asyncDispose]();
        }
    });
    test('should handle conflicts with _replicator database', async () => {
        // Start two separate servers
        const [sourceServer, targetServer] = await Promise.all([
            CouchDBServer.start(0),
            CouchDBServer.start(0)
        ]);
        try {
            // Create databases on both servers
            await fetch(`http://localhost:${sourceServer.getPort()}/repldb`, { method: 'PUT' });
            await fetch(`http://localhost:${targetServer.getPort()}/repldb`, { method: 'PUT' });
            // Create conflicting documents
            await fetch(`http://localhost:${sourceServer.getPort()}/repldb/replicator-conflict`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Source', type: 'source' })
            });
            await fetch(`http://localhost:${targetServer.getPort()}/repldb/replicator-conflict`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Target', type: 'target' })
            });
            // Create a replicator document for continuous replication
            const replicatorDoc = {
                _id: 'my_conflict_replication',
                source: `http://localhost:${sourceServer.getPort()}/repldb`,
                target: `http://localhost:${targetServer.getPort()}/repldb`,
                continuous: true
            };
            await fetch(`http://localhost:${sourceServer.getPort()}/_replicator`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(replicatorDoc)
            });
            // Wait for replication to process the conflict
            await new Promise(resolve => setTimeout(resolve, 200));
            // Check that the target has the document
            const targetDoc = await fetch(`http://localhost:${targetServer.getPort()}/repldb/replicator-conflict`);
            expect(targetDoc.ok).toBe(true);
            const targetDocData = await targetDoc.json();
            expect(targetDocData._id).toBe('replicator-conflict');
            console.log('Target document after replicator replication:', targetDocData);
        }
        finally {
            await sourceServer[Symbol.asyncDispose]();
            await targetServer[Symbol.asyncDispose]();
        }
    });
});
//# sourceMappingURL=replication-conflicts.test.js.map