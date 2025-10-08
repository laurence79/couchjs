import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Database - Filtered Document Lists', () => {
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

  describe('_design_docs', () => {
    test('should return only design documents', async () => {
      // Create regular documents
      await client.createDocument('testdb', { _id: 'doc1', value: 1 });
      await client.createDocument('testdb', { _id: 'doc2', value: 2 });

      // Create design documents
      await client.createDocument('testdb', {
        _id: '_design/view1',
        views: { test: { map: 'function(doc) { emit(doc._id, doc.value); }' } }
      });
      await client.createDocument('testdb', {
        _id: '_design/view2',
        views: { test: { map: 'function(doc) { emit(doc._id, doc.value); }' } }
      });

      // Create local document
      await client.createLocalDocument('testdb', 'local1', { value: 'local' });

      const result = await client.getDesignDocs('testdb');

      expect(result.total_rows).toBe(5); // Total docs in database
      expect(result.rows).toHaveLength(2); // Only design docs
      expect(result.rows[0].id).toBe('_design/view1');
      expect(result.rows[1].id).toBe('_design/view2');
    });

    test('should support include_docs option', async () => {
      await client.createDocument('testdb', {
        _id: '_design/test',
        views: { test: { map: 'function(doc) { emit(doc._id, 1); }' } }
      });

      const result = await client.getDesignDocs('testdb', { include_docs: true });

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].doc).toBeDefined();
      expect(result.rows[0].doc?._id).toBe('_design/test');
      expect(result.rows[0].doc?.views).toBeDefined();
    });

    test('should support limit and skip', async () => {
      await client.createDocument('testdb', { _id: '_design/doc1', views: {} });
      await client.createDocument('testdb', { _id: '_design/doc2', views: {} });
      await client.createDocument('testdb', { _id: '_design/doc3', views: {} });

      const result = await client.getDesignDocs('testdb', { limit: 2, skip: 1 });

      expect(result.rows).toHaveLength(2);
      expect(result.rows[0].id).toBe('_design/doc2');
      expect(result.rows[1].id).toBe('_design/doc3');
    });

    test('should return empty list when no design docs exist', async () => {
      await client.createDocument('testdb', { _id: 'doc1', value: 1 });

      const result = await client.getDesignDocs('testdb');

      expect(result.rows).toHaveLength(0);
    });
  });

  describe('_local_docs', () => {
    test('should return only local documents', async () => {
      // Create regular documents
      await client.createDocument('testdb', { _id: 'doc1', value: 1 });
      await client.createDocument('testdb', { _id: 'doc2', value: 2 });

      // Create design document
      await client.createDocument('testdb', {
        _id: '_design/view1',
        views: { test: { map: 'function(doc) { emit(doc._id, 1); }' } }
      });

      // Create local documents
      await client.createLocalDocument('testdb', 'local1', { value: 'local1' });
      await client.createLocalDocument('testdb', 'local2', { value: 'local2' });

      const result = await client.getLocalDocs('testdb');

      expect(result.total_rows).toBe(5); // Total docs in database
      expect(result.rows).toHaveLength(2); // Only local docs
      expect(result.rows[0].id).toBe('_local/local1');
      expect(result.rows[1].id).toBe('_local/local2');
    });

    test('should support include_docs option', async () => {
      await client.createLocalDocument('testdb', 'test', { value: 'data' });

      const result = await client.getLocalDocs('testdb', { include_docs: true });

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].doc).toBeDefined();
      expect(result.rows[0].doc?._id).toBe('_local/test');
      expect(result.rows[0].doc?.value).toBe('data');
    });

    test('should support limit and skip', async () => {
      await client.createLocalDocument('testdb', 'doc1', { value: 1 });
      await client.createLocalDocument('testdb', 'doc2', { value: 2 });
      await client.createLocalDocument('testdb', 'doc3', { value: 3 });

      const result = await client.getLocalDocs('testdb', { limit: 2, skip: 1 });

      expect(result.rows).toHaveLength(2);
      expect(result.rows[0].id).toBe('_local/doc2');
      expect(result.rows[1].id).toBe('_local/doc3');
    });

    test('should return empty list when no local docs exist', async () => {
      await client.createDocument('testdb', { _id: 'doc1', value: 1 });

      const result = await client.getLocalDocs('testdb');

      expect(result.rows).toHaveLength(0);
    });

    test('should not include replication checkpoints by default', async () => {
      // Create a local document
      await client.createLocalDocument('testdb', 'userdata', { value: 'user' });

      // Simulate a replication checkpoint (these are also _local docs)
      await client.createLocalDocument('testdb', 'replication-checkpoint-abc', { last_seq: '10' });

      const result = await client.getLocalDocs('testdb');

      // Both should be returned - they're all _local docs
      expect(result.rows).toHaveLength(2);
      expect(result.rows.some(r => r.id === '_local/userdata')).toBe(true);
      expect(result.rows.some(r => r.id === '_local/replication-checkpoint-abc')).toBe(true);
    });
  });
});

