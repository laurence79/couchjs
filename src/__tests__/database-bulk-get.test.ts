import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Database - Bulk Get', () => {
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

  test('should fetch multiple documents by ID', async () => {
    // Create test documents
    await client.createDocument('testdb', { _id: 'doc1', value: 'one' });
    await client.createDocument('testdb', { _id: 'doc2', value: 'two' });
    await client.createDocument('testdb', { _id: 'doc3', value: 'three' });

    const result = await client.bulkGet('testdb', [
      { id: 'doc1' },
      { id: 'doc2' },
      { id: 'doc3' }
    ]);

    expect(result.results).toHaveLength(3);
    
    // Check each result has ok
    expect(result.results[0].id).toBe('doc1');
    expect(result.results[0].docs[0].ok).toBeDefined();
    expect(result.results[0].docs[0].ok._id).toBe('doc1');
    expect(result.results[0].docs[0].ok.value).toBe('one');

    expect(result.results[1].id).toBe('doc2');
    expect(result.results[1].docs[0].ok.value).toBe('two');

    expect(result.results[2].id).toBe('doc3');
    expect(result.results[2].docs[0].ok.value).toBe('three');
  });

  test('should return error for non-existent documents', async () => {
    await client.createDocument('testdb', { _id: 'existing', value: 'data' });

    const result = await client.bulkGet('testdb', [
      { id: 'existing' },
      { id: 'missing' },
      { id: 'also_missing' }
    ]);

    expect(result.results).toHaveLength(3);
    
    // First doc exists
    expect(result.results[0].docs[0].ok).toBeDefined();
    expect(result.results[0].docs[0].ok._id).toBe('existing');

    // Second doc is missing
    expect(result.results[1].docs[0].error).toBeDefined();
    expect(result.results[1].docs[0].error.id).toBe('missing');
    expect(result.results[1].docs[0].error.error).toBe('not_found');
    expect(result.results[1].docs[0].error.reason).toBe('missing');

    // Third doc is missing
    expect(result.results[2].docs[0].error).toBeDefined();
    expect(result.results[2].docs[0].error.id).toBe('also_missing');
  });

  test('should fetch specific revisions', async () => {
    const doc1 = await client.createDocument('testdb', { _id: 'doc1', value: 'v1' });
    const doc2 = await client.updateDocument('testdb', 'doc1', {
      _id: 'doc1',
      _rev: doc1.rev,
      value: 'v2'
    });

    // Request the current revision (should succeed)
    const result1 = await client.bulkGet('testdb', [
      { id: 'doc1', rev: doc2.rev }
    ]);

    expect(result1.results[0].docs[0].ok).toBeDefined();
    expect(result1.results[0].docs[0].ok._rev).toBe(doc2.rev);
    expect(result1.results[0].docs[0].ok.value).toBe('v2');

    // Request an old revision (should fail - we don't store old revisions)
    const result2 = await client.bulkGet('testdb', [
      { id: 'doc1', rev: doc1.rev }
    ]);

    expect(result2.results[0].docs[0].error).toBeDefined();
    expect(result2.results[0].docs[0].error.error).toBe('not_found');
  });

  test('should handle empty docs array', async () => {
    const result = await client.bulkGet('testdb', []);
    expect(result.results).toEqual([]);
  });

  test('should handle mixed success and errors', async () => {
    await client.createDocument('testdb', { _id: 'exists1', value: 'a' });
    await client.createDocument('testdb', { _id: 'exists2', value: 'b' });

    const result = await client.bulkGet('testdb', [
      { id: 'exists1' },
      { id: 'missing1' },
      { id: 'exists2' },
      { id: 'missing2' }
    ]);

    expect(result.results).toHaveLength(4);
    expect(result.results[0].docs[0].ok).toBeDefined();
    expect(result.results[1].docs[0].error).toBeDefined();
    expect(result.results[2].docs[0].ok).toBeDefined();
    expect(result.results[3].docs[0].error).toBeDefined();
  });

  test('should reject invalid request without docs array', async () => {
    const response = await fetch(`http://localhost:${port}/testdb/_bulk_get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(400);
    const error = await response.json();
    expect(error.error).toBe('bad_request');
    expect(error.reason).toBe('docs must be an array');
  });

  test('should work with design documents', async () => {
    await client.createDocument('testdb', {
      _id: '_design/test',
      views: { myview: { map: 'function(doc) { emit(doc._id, 1); }' } }
    });

    const result = await client.bulkGet('testdb', [
      { id: '_design/test' }
    ]);

    expect(result.results[0].docs[0].ok).toBeDefined();
    expect(result.results[0].docs[0].ok._id).toBe('_design/test');
    expect(result.results[0].docs[0].ok.views).toBeDefined();
  });

  test('should work with local documents', async () => {
    await client.createLocalDocument('testdb', 'local1', { value: 'local' });

    const result = await client.bulkGet('testdb', [
      { id: '_local/local1' }
    ]);

    expect(result.results[0].docs[0].ok).toBeDefined();
    expect(result.results[0].docs[0].ok._id).toBe('_local/local1');
    expect(result.results[0].docs[0].ok.value).toBe('local');
  });
});

