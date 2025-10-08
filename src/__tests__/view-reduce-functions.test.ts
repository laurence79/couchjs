import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('View Reduce Functions - Built-in Functions', () => {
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

  describe('Built-in reduce functions', () => {
    test('_sum should calculate sum correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          sum_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_sum'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add documents with numeric values
      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 10 });
      await client.createDocument('testdb', { _id: 'doc2', key: 'group1', value: 20 });
      await client.createDocument('testdb', { _id: 'doc3', key: 'group1', value: 30 });

      const result = await client.queryView('testdb', 'test', 'sum_view', { group: true });
      expect(result.rows[0].value).toBe(60);
    });

    test('_sum should handle rereduce correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          sum_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_sum'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add many documents to trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 50; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      const result = await client.queryView('testdb', 'test', 'sum_view', { group: true });
      expect(result.rows[0].value).toBe(1275); // Sum of 1 to 50
    });

    test('_count should count values correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          count_view: {
            map: 'function(doc) { emit(doc.key, doc.value); }',
            reduce: '_count'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add documents
      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 'a' });
      await client.createDocument('testdb', { _id: 'doc2', key: 'group1', value: 'b' });
      await client.createDocument('testdb', { _id: 'doc3', key: 'group1', value: null });

      const result = await client.queryView('testdb', 'test', 'count_view', { group: true });
      
      // Find the group1 row (design doc will create a null key row)
      const group1Row = result.rows.find(r => r.key === 'group1');
      expect(group1Row?.value).toBe(3);
    });

    test('_count should handle rereduce correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          count_view: {
            map: 'function(doc) { emit(doc.key, doc.value); }',
            reduce: '_count'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add many documents to trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 50; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      const result = await client.queryView('testdb', 'test', 'count_view', { group: true });
      
      // Find the group1 row (design doc will create a null key row)
      const group1Row = result.rows.find(r => r.key === 'group1');
      expect(group1Row?.value).toBe(50);
    });
  });

  describe('_stats built-in function', () => {
    test('_stats should calculate statistics correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          stats_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_stats'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add documents with numeric values
      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 10 });
      await client.createDocument('testdb', { _id: 'doc2', key: 'group1', value: 20 });
      await client.createDocument('testdb', { _id: 'doc3', key: 'group1', value: 30 });

      // Query view
      const result = await client.queryView('testdb', 'test', 'stats_view', { group: true });
      
      const stats = result.rows[0].value;
      
      expect(stats.sum).toBe(60);
      expect(stats.count).toBe(3);
      expect(stats.min).toBe(10);
      expect(stats.max).toBe(30);
      expect(stats.sumsqr).toBe(1400);
    });

    test('_stats should handle rereduce correctly', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          stats_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_stats'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add many documents to trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 20; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      // Query view
      const result = await client.queryView('testdb', 'test', 'stats_view', { group: true });
      
      const stats = result.rows[0].value;
      
      const expectedSum = 210; // Sum of 1 to 20
      const expectedCount = 20;
      const expectedMin = 1;
      const expectedMax = 20;
      const expectedSumsqr = 2870; // Sum of squares 1² to 20²
      
      expect(stats.sum).toBe(expectedSum);
      expect(stats.count).toBe(expectedCount);
      expect(stats.min).toBe(expectedMin);
      expect(stats.max).toBe(expectedMax);
      expect(stats.sumsqr).toBe(expectedSumsqr);
    });
  });

  describe('Helper functions', () => {
    test('reduce functions can use sum() helper', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          custom_sum: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: 'function(keys, values, rereduce) { return sum(values); }'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 10 });
      await client.createDocument('testdb', { _id: 'doc2', key: 'group1', value: 20 });
      await client.createDocument('testdb', { _id: 'doc3', key: 'group1', value: 30 });

      const result = await client.queryView('testdb', 'test', 'custom_sum', { group: true });
      expect(result.rows[0].value).toBe(60);
    });

    test('map functions can use log() helper', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          with_log: {
            map: 'function(doc) { log("Processing doc: " + doc._id); if (doc.value) emit(doc.key, doc.value); }'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 10 });

      // Query the view - log() should not cause errors
      const result = await client.queryView('testdb', 'test', 'with_log');
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].value).toBe(10);
    });

    test('reduce functions can use log() helper', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          with_log: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: 'function(keys, values, rereduce) { log("Reducing " + values.length + " values"); return sum(values); }'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      await client.createDocument('testdb', { _id: 'doc1', key: 'group1', value: 10 });
      await client.createDocument('testdb', { _id: 'doc2', key: 'group1', value: 20 });

      // Query the view - log() should not cause errors
      const result = await client.queryView('testdb', 'test', 'with_log', { group: true });
      expect(result.rows[0].value).toBe(30);
    });
  });

  describe('Rereduce behavior verification', () => {
    test('should handle rereduce correctly for _sum with large dataset', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          sum_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_sum'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add enough documents to definitely trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 200; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      const result = await client.queryView('testdb', 'test', 'sum_view', { group: true });
      
      const expectedSum = 20100; // Sum of 1 to 200
      expect(result.rows[0].value).toBe(expectedSum);
    });

    test('should handle rereduce correctly for _count with large dataset', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          count_view: {
            map: 'function(doc) { emit(doc.key, doc.value); }',
            reduce: '_count'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add enough documents to definitely trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 200; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      const result = await client.queryView('testdb', 'test', 'count_view', { group: true });
      
      // Find the group1 row (design doc will create a null key row)
      const group1Row = result.rows.find(r => r.key === 'group1');
      expect(group1Row?.value).toBe(200);
    });

    test('should handle rereduce correctly for _stats with large dataset', async () => {
      await client.createDatabase('testdb');

      const ddoc = {
        _id: '_design/test',
        views: {
          stats_view: {
            map: 'function(doc) { if (doc.value) emit(doc.key, doc.value); }',
            reduce: '_stats'
          }
        }
      };
      await client.createDocument('testdb', ddoc);

      // Add enough documents to definitely trigger rereduce
      const docs: any[] = [];
      for (let i = 1; i <= 100; i++) {
        docs.push({ _id: `doc${i}`, key: 'group1', value: i });
      }
      await client.bulkDocs('testdb', docs);

      const result = await client.queryView('testdb', 'test', 'stats_view', { group: true });
      
      const stats = result.rows[0].value;
      expect(stats.sum).toBe(5050); // Sum of 1 to 100
      expect(stats.count).toBe(100);
      expect(stats.min).toBe(1);
      expect(stats.max).toBe(100);
      expect(stats.sumsqr).toBe(338350); // Sum of squares 1² to 100²
    });
  });
});
