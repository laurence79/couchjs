import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Server - Database Info Batch', () => {
  let server: CouchDBServer;
  let client: CouchDBClient;
  let port: number;

  beforeEach(async () => {
    server = await CouchDBServer.start(0);
    port = server.getPort();
    client = new CouchDBClient(`http://localhost:${port}`);
  });

  afterEach(async () => {
    await server[Symbol.asyncDispose]();
  });

  test('should return info for multiple databases', async () => {
    // Create test databases with some documents
    await client.createDatabase('db1');
    await client.createDatabase('db2');
    await client.createDatabase('db3');

    await client.createDocument('db1', { _id: 'doc1', value: 1 });
    await client.createDocument('db1', { _id: 'doc2', value: 2 });
    await client.createDocument('db2', { _id: 'doc3', value: 3 });

    const result = await client.getDbsInfo(['db1', 'db2', 'db3']);

    expect(result).toHaveLength(3);
    
    // Check db1
    expect(result[0].key).toBe('db1');
    expect(result[0].info?.db_name).toBe('db1');
    expect(result[0].info?.doc_count).toBe(2);

    // Check db2
    expect(result[1].key).toBe('db2');
    expect(result[1].info?.db_name).toBe('db2');
    expect(result[1].info?.doc_count).toBe(1);

    // Check db3
    expect(result[2].key).toBe('db3');
    expect(result[2].info?.db_name).toBe('db3');
    expect(result[2].info?.doc_count).toBe(0);
  });

  test('should handle non-existent databases', async () => {
    await client.createDatabase('existing');
    await client.createDocument('existing', { _id: 'doc1', value: 1 });

    const result = await client.getDbsInfo(['existing', 'nonexistent', 'another_missing']);

    expect(result).toHaveLength(3);
    
    // Existing database should have info
    expect(result[0].key).toBe('existing');
    expect(result[0].info?.db_name).toBe('existing');
    expect(result[0].info?.doc_count).toBe(1);

    // Non-existent databases should have error
    expect(result[1].key).toBe('nonexistent');
    expect(result[1].error).toBe('not_found');
    expect(result[1].info).toBeUndefined();

    expect(result[2].key).toBe('another_missing');
    expect(result[2].error).toBe('not_found');
    expect(result[2].info).toBeUndefined();
  });

  test('should handle empty keys array', async () => {
    const result = await client.getDbsInfo([]);
    expect(result).toEqual([]);
  });

  test('should reject invalid request without keys', async () => {
    const response = await fetch(`http://localhost:${port}/_dbs_info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(400);
    const error = await response.json();
    expect(error.error).toBe('bad_request');
    expect(error.reason).toBe('keys must be an array of database names');
  });

  test('should return info with all expected fields', async () => {
    await client.createDatabase('testdb');
    await client.createDocument('testdb', { _id: 'doc1', value: 1 });
    await client.createDocument('testdb', { _id: 'doc2', value: 2 });
    
    // Delete one document
    const doc1 = await client.getDocument('testdb', 'doc1');
    await client.deleteDocument('testdb', 'doc1', doc1._rev);

    const result = await client.getDbsInfo(['testdb']);

    expect(result).toHaveLength(1);
    const info = result[0].info;
    
    expect(info).toHaveProperty('db_name', 'testdb');
    expect(info).toHaveProperty('doc_count', 1); // One live doc
    expect(info).toHaveProperty('doc_del_count', 1); // One deleted doc
    expect(info).toHaveProperty('update_seq');
    expect(info).toHaveProperty('purge_seq', 0);
    expect(info).toHaveProperty('compact_running', false);
    expect(info).toHaveProperty('disk_size', 0);
    expect(info).toHaveProperty('data_size', 0);
    expect(info).toHaveProperty('instance_start_time');
    expect(info).toHaveProperty('disk_format_version', 8);
    expect(info).toHaveProperty('committed_update_seq');
  });
});

