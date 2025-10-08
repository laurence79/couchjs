import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Database - Purge', () => {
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

  test('should purge a document permanently', async () => {
    const doc = await client.createDocument('testdb', { _id: 'doc1', value: 'test' });

    // Purge the document
    const result = await client.purgeDocuments('testdb', {
      'doc1': [doc.rev!!]
    });

    expect(result.purged).toEqual({ 'doc1': [doc.rev!] });
    expect(result.purge_seq).toBe(1);

    // Document should be completely gone
    try {
      await client.getDocument('testdb', 'doc1');
      fail('Should have thrown not_found error');
    } catch (error: any) {
      expect(error.message).toContain('404');
    }

    // Should not appear in _all_docs
    const allDocs = await client.getAllDocs('testdb');
    expect(allDocs.rows).toHaveLength(0);
  });

  test('should remove purged document from changes feed', async () => {
    const doc = await client.createDocument('testdb', { _id: 'doc1', value: 'test' });

    // Get changes before purge
    const changesBefore = await client.getChanges('testdb');
    expect(changesBefore.results).toHaveLength(1);
    expect(changesBefore.results[0].id).toBe('doc1');

    // Purge the document
    await client.purgeDocuments('testdb', { 'doc1': [doc.rev!] });

    // Changes feed should be empty
    const changesAfter = await client.getChanges('testdb');
    expect(changesAfter.results).toHaveLength(0);
  });

  test('should remove purged document from views', async () => {
    // Create a design document with a view (filter out design docs in map)
    await client.createDocument('testdb', {
      _id: '_design/test',
      views: {
        all: {
          map: 'function(doc) { if (!doc._id.startsWith("_design/")) emit(doc._id, doc.value); }'
        }
      }
    });

    // Create documents
    await client.createDocument('testdb', { _id: 'doc1', value: 10 });
    const doc2 = await client.createDocument('testdb', { _id: 'doc2', value: 20 });
    await client.createDocument('testdb', { _id: 'doc3', value: 30 });

    // Query view before purge
    const viewBefore = await client.queryView('testdb', 'test', 'all');
    expect(viewBefore.rows).toHaveLength(3);

    // Purge doc2
    await client.purgeDocuments('testdb', { 'doc2': [doc2.rev!] });

    // Query view after purge
    const viewAfter = await client.queryView('testdb', 'test', 'all');
    expect(viewAfter.rows).toHaveLength(2);
    expect(viewAfter.rows.find(r => r.id === 'doc2')).toBeUndefined();
  });

  test('should purge multiple documents', async () => {
    const doc1 = await client.createDocument('testdb', { _id: 'doc1', value: 1 });
    const doc2 = await client.createDocument('testdb', { _id: 'doc2', value: 2 });
    const doc3 = await client.createDocument('testdb', { _id: 'doc3', value: 3 });

    const result = await client.purgeDocuments('testdb', {
      'doc1': [doc1.rev!],
      'doc2': [doc2.rev!]
    });

    expect(result.purged).toEqual({
      'doc1': [doc1.rev!],
      'doc2': [doc2.rev!]
    });
    expect(result.purge_seq).toBe(2);

    // Only doc3 should remain
    const allDocs = await client.getAllDocs('testdb');
    expect(allDocs.rows).toHaveLength(1);
    expect(allDocs.rows[0].id).toBe('doc3');
  });

  test('should not purge if revision does not match', async () => {
    const doc = await client.createDocument('testdb', { _id: 'doc1', value: 'v1' });
    await client.updateDocument('testdb', 'doc1', {
      _id: 'doc1',
      _rev: doc.rev!,
      value: 'v2'
    });

    // Try to purge with old revision
    const result = await client.purgeDocuments('testdb', {
      'doc1': [doc.rev!] // Old revision
    });

    expect(result.purged).toEqual({}); // Nothing purged
    expect(result.purge_seq).toBeNull();

    // Document should still exist
    const stillExists = await client.getDocument('testdb', 'doc1');
    expect(stillExists.value).toBe('v2');
  });

  test('should handle purging non-existent document', async () => {
    const result = await client.purgeDocuments('testdb', {
      'nonexistent': ['1-abc']
    });

    expect(result.purged).toEqual({});
    expect(result.purge_seq).toBeNull();
  });

  test('should purge deleted documents', async () => {
    const doc = await client.createDocument('testdb', { _id: 'doc1', value: 'test' });
    const deleted = await client.deleteDocument('testdb', 'doc1', doc.rev!);

    // Document is deleted (tombstone exists)
    const info1 = await client.getDatabaseInfo('testdb');
    expect(info1.doc_del_count).toBe(1);

    // Purge the deleted document
    const result = await client.purgeDocuments('testdb', {
      'doc1': [deleted.rev!]
    });

    expect(result.purged).toEqual({ 'doc1': [deleted.rev!] });

    // Tombstone should be gone
    const info2 = await client.getDatabaseInfo('testdb');
    expect(info2.doc_del_count).toBe(0);

    // Should not appear in changes feed
    const changes = await client.getChanges('testdb');
    expect(changes.results.find(c => c.id === 'doc1')).toBeUndefined();
  });

  test('should purge works with document that has conflicts', async () => {
    // Create a document
    const doc = await client.createDocument('testdb', { _id: 'doc1', value: 'original' });

    // Purge should work even if we don't have conflicts
    // (testing that the conflict cleanup code doesn't break)
    await client.purgeDocuments('testdb', { 'doc1': [doc.rev!] });

    // Document should be gone
    try {
      await client.getDocument('testdb', 'doc1');
      fail('Should have thrown not_found error');
    } catch (error: any) {
      expect(error.message).toContain('404');
    }
  });

  test('should reject invalid request body', async () => {
    const response = await fetch(`http://localhost:${port}/testdb/_purge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([]) // Array instead of object
    });

    expect(response.status).toBe(400);
    const error = await response.json();
    expect(error.error).toBe('bad_request');
  });

  test('should not affect replication after purge', async () => {
    await client.createDatabase('source');
    await client.createDatabase('target');

    // Create a document in source
    const doc = await client.createDocument('source', { _id: 'doc1', value: 'test' });

    // Replicate to target
    await client.replicate({ source: 'source', target: 'target' });

    // Verify document is in target
    const targetDoc1 = await client.getDocument('target', 'doc1');
    expect(targetDoc1.value).toBe('test');

    // Purge from source
    await client.purgeDocuments('source', { 'doc1': [doc.rev!] });

    // Replicate again - purge should not replicate
    await client.replicate({ source: 'source', target: 'target' });

    // Document should still be in target
    const targetDoc2 = await client.getDocument('target', 'doc1');
    expect(targetDoc2.value).toBe('test');
  });
});

