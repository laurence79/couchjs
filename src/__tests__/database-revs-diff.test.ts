import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Database - Revs Diff', () => {
  let server: CouchDBServer;
  let client: CouchDBClient;
  let port: number;

  beforeEach(async () => {
    server = await CouchDBServer.start(0);
    port = server.getPort();
    client = new CouchDBClient(`http://localhost:${port}`);
    await client.createDatabase('testdb');
  });

  afterEach(async () => {
    await server[Symbol.asyncDispose]();
  });

  describe('_revs_diff endpoint', () => {
    test('should return all revisions as missing for non-existent document', async () => {
      const result = await client.revsDiff('testdb', {
        'nonexistent': ['1-abc', '2-def']
      });

      expect(result).toEqual({
        'nonexistent': {
          missing: ['1-abc', '2-def']
        }
      });
    });

    test('should return empty result when all revisions exist', async () => {
      // Create a document
      const createResult = await client.createDocument('testdb', { _id: 'doc1', name: 'Test' });

      // Check the current revision
      const result = await client.revsDiff('testdb', {
        'doc1': [createResult.rev!]
      });

      // No missing revisions
      expect(result).toEqual({});
    });

    test('should return missing revisions for documents', async () => {
      // Create two documents
      const doc1 = await client.createDocument('testdb', { _id: 'doc1', name: 'Test 1' });
      const doc2 = await client.createDocument('testdb', { _id: 'doc2', name: 'Test 2' });

      // Check a mix of existing and non-existing revisions
      const result = await client.revsDiff('testdb', {
        'doc1': [doc1.rev!, '2-nonexistent'],
        'doc2': [doc2.rev!],
        'doc3': ['1-missing']
      });

      expect(result).toEqual({
        'doc1': {
          missing: ['2-nonexistent']
        },
        'doc3': {
          missing: ['1-missing']
        }
      });
    });

    test('should handle conflicts in revsDiff', async () => {
      // Create a document
      const createResult = await client.createDocument('testdb', { _id: 'doc1', name: 'Original' });

      // Get the database directly to create a conflict via replication
      const db = server.getDatabase('testdb');
      if (db) {
        db.replicateDocument({
          _id: 'doc1',
          _rev: '1-conflict',
          name: 'Conflicting Doc'
        });
      }

      // Check revs_diff - the conflict revision should NOT be reported as missing
      const result = await client.revsDiff('testdb', {
        'doc1': [createResult.rev!, '1-conflict', '2-nonexistent']
      });

      // createResult.rev and '1-conflict' both exist (one as winner, one as conflict)
      // Only '2-nonexistent' is missing
      expect(result).toEqual({
        'doc1': {
          missing: ['2-nonexistent']
        }
      });
    });

    test('should handle batch revision checks', async () => {
      // Create multiple documents
      await client.createDocument('testdb', { _id: 'doc1', name: 'Test 1' });
      await client.createDocument('testdb', { _id: 'doc2', name: 'Test 2' });
      await client.createDocument('testdb', { _id: 'doc3', name: 'Test 3' });

      // Check a large batch
      const result = await client.revsDiff('testdb', {
        'doc1': ['1-wrong', '2-wrong'],
        'doc2': ['1-wrong'],
        'doc3': ['1-wrong'],
        'doc4': ['1-missing'],
        'doc5': ['1-missing', '2-missing']
      });

      // All revisions should be missing since we used wrong revision IDs
      expect(Object.keys(result)).toHaveLength(5);
      expect(result['doc1'].missing).toHaveLength(2);
      expect(result['doc4'].missing).toEqual(['1-missing']);
      expect(result['doc5'].missing).toEqual(['1-missing', '2-missing']);
    });
  });

  describe('Replication efficiency with _revs_diff', () => {
    test('should skip documents that target already has', async () => {
      const server2 = await CouchDBServer.start(0);
      const port2 = server2.getPort();
      const client2 = new CouchDBClient(`http://localhost:${port2}`);

      try {

      // Create same documents on both servers
      await client.createDocument('testdb', { _id: 'shared1', name: 'Shared Doc 1', value: 100 });
      await client.createDocument('testdb', { _id: 'shared2', name: 'Shared Doc 2', value: 200 });
      await client.createDocument('testdb', { _id: 'unique1', name: 'Unique to Source', value: 300 });

      await client2.createDatabase('testdb');
      await client2.createDocument('testdb', { _id: 'shared1', name: 'Shared Doc 1', value: 100 });
      await client2.createDocument('testdb', { _id: 'shared2', name: 'Shared Doc 2', value: 200 });

      // Replicate from server1 to server2
      const result = await client.replicate({
        source: `http://localhost:${port}/testdb`,
        target: `http://localhost:${port2}/testdb`
      });

      // Should only transfer the unique document
      // The shared documents should be skipped because _revs_diff will show they exist
      expect(result.history[0].docs_written).toBe(1); // Only unique1 should be written
      
      // Verify the unique document is on server2
      const doc = await client2.getDocument('testdb', 'unique1');
      expect(doc.name).toBe('Unique to Source');
      expect(doc.value).toBe(300);
      } finally {
        await server2[Symbol.asyncDispose]();
      }
    });

    test('should handle partial updates efficiently', async () => {
      const server2 = await CouchDBServer.start(0);
      const port2 = server2.getPort();
      const client2 = new CouchDBClient(`http://localhost:${port2}`);

      try {

      // Create 10 documents on source
      for (let i = 1; i <= 10; i++) {
        await client.createDocument('testdb', { _id: `doc${i}`, value: i });
      }

      // First replication - should transfer all 10
      await client2.createDatabase('testdb');
      const result1 = await client.replicate({
        source: `http://localhost:${port}/testdb`,
        target: `http://localhost:${port2}/testdb`
      });
      expect(result1.history[0].docs_written).toBe(10);

      // Update only 2 documents on source
      const doc1 = await client.getDocument('testdb', 'doc1');
      const doc5 = await client.getDocument('testdb', 'doc5');
      await client.updateDocument('testdb', 'doc1', { ...doc1, value: 100 }, doc1._rev);
      await client.updateDocument('testdb', 'doc5', { ...doc5, value: 500 }, doc5._rev);

      // Second replication - should only transfer the updated documents
      const result2 = await client.replicate({
        source: `http://localhost:${port}/testdb`,
        target: `http://localhost:${port2}/testdb`
      });

      // With _revs_diff, we should transfer fewer documents than the total changes
      // (only those with revisions the target doesn't have)
      expect(result2.history[0].docs_written).toBeLessThan(10);
      expect(result2.history[0].docs_written).toBeGreaterThan(0);

      // Verify the updates are on server2
      const updatedDoc1 = await client2.getDocument('testdb', 'doc1');
      const updatedDoc5 = await client2.getDocument('testdb', 'doc5');
      expect(updatedDoc1.value).toBe(100);
      expect(updatedDoc5.value).toBe(500);
      } finally {
        await server2[Symbol.asyncDispose]();
      }
    });
  });
});

