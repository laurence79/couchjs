import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
import { DesignDocument } from '../types.js';

describe('CouchDB Server', () => {
  let server: CouchDBServer;
  let client: CouchDBClient;
  const port = 5999;

  beforeAll(async () => {
    server = new CouchDBServer(port);
    await server.start();
    client = new CouchDBClient(`http://localhost:${port}`);
  });

  afterAll(async () => {
    await server.stop();
  });

  beforeEach(() => {
    server.clearAllDatabases();
  });

  describe('Server Info', () => {
    test('should return server info', async () => {
      const info = await client.getServerInfo();
      
      expect(info.couchdb).toBe('Welcome');
      expect(info.version).toBeDefined();
      expect(info.uuid).toBeDefined();
    });
  });

  describe('Database Management', () => {
    test('should list all databases', async () => {
      const dbs = await client.getAllDatabases();
      expect(Array.isArray(dbs)).toBe(true);
    });

    test('should create a database', async () => {
      const result = await client.createDatabase('testdb');
      expect(result.ok).toBe(true);
      
      const dbs = await client.getAllDatabases();
      expect(dbs).toContain('testdb');
    });

    test('should get database info', async () => {
      await client.createDatabase('testdb');
      const info = await client.getDatabaseInfo('testdb');
      
      expect(info.db_name).toBe('testdb');
      expect(info.doc_count).toBe(0);
    });

    test('should delete a database', async () => {
      await client.createDatabase('testdb');
      const result = await client.deleteDatabase('testdb');
      expect(result.ok).toBe(true);
      
      const dbs = await client.getAllDatabases();
      expect(dbs).not.toContain('testdb');
    });

    test('should return 404 for non-existent database', async () => {
      try {
        await client.getDatabaseInfo('nonexistent');
        fail('Should have thrown an error');
      } catch (error: any) {
        expect(error.message).toContain('404');
      }
    });
  });

  describe('Document Operations', () => {
    beforeEach(async () => {
      await client.createDatabase('testdb');
    });

    test('should create a document', async () => {
      const doc = { name: 'Test Document', value: 42 };
      const result = await client.createDocument('testdb', doc);
      
      expect(result.ok).toBe(true);
      expect(result.id).toBeDefined();
      expect(result.rev).toBeDefined();
    });

    test('should get a document', async () => {
      const doc = { name: 'Test Document', value: 42 };
      const createResult = await client.createDocument('testdb', doc);
      
      const retrievedDoc = await client.getDocument('testdb', createResult.id!);
      
      expect(retrievedDoc.name).toBe('Test Document');
      expect(retrievedDoc.value).toBe(42);
    });

    test('should update a document', async () => {
      const doc = { name: 'Original', value: 10 };
      const createResult = await client.createDocument('testdb', doc);
      
      const updatedDoc = { name: 'Updated', value: 20 };
      const updateResult = await client.updateDocument('testdb', createResult.id!, updatedDoc, createResult.rev);
      
      expect(updateResult.ok).toBe(true);
      
      const retrievedDoc = await client.getDocument('testdb', createResult.id!);
      expect(retrievedDoc.name).toBe('Updated');
      expect(retrievedDoc.value).toBe(20);
    });

    test('should delete a document', async () => {
      const doc = { name: 'To Delete' };
      const createResult = await client.createDocument('testdb', doc);
      
      const deleteResult = await client.deleteDocument('testdb', createResult.id!, createResult.rev);
      
      expect(deleteResult.ok).toBe(true);
      
      try {
        await client.getDocument('testdb', createResult.id!);
        fail('Should have thrown an error');
      } catch (error: any) {
        expect(error.message).toContain('404');
      }
    });

    test('should get all documents', async () => {
      const docs = [
        { _id: 'doc1', name: 'Document 1' },
        { _id: 'doc2', name: 'Document 2' }
      ];
      
      await client.bulkDocs('testdb', docs);
      
      const allDocs = await client.getAllDocs('testdb', { include_docs: true });
      
      expect(allDocs.total_rows).toBe(2);
      expect(allDocs.rows).toHaveLength(2);
      expect(allDocs.rows.every((row: any) => row.doc)).toBe(true);
    });

    test('should handle bulk operations', async () => {
      const docs = [
        { _id: 'bulk1', name: 'Bulk 1' },
        { _id: 'bulk2', name: 'Bulk 2' },
        { _id: 'bulk3', name: 'Bulk 3' }
      ];
      
      const result = await client.bulkDocs('testdb', docs);
      
      expect(result.results).toHaveLength(3);
      expect(result.results.every((r: any) => r.rev)).toBe(true);
    });

    test('should get changes feed', async () => {
      // Create some documents
      await client.createDocument('testdb', { name: 'Doc 1' });
      await client.createDocument('testdb', { name: 'Doc 2' });
      
      const changes = await client.getChanges('testdb');
      
      expect(changes.results).toHaveLength(2);
      expect(changes.results[0].id).toBeDefined();
      expect(changes.results[0].changes).toHaveLength(1);
      expect(changes.results[0].changes[0].rev).toBeDefined();
      expect(changes.last_seq).toBeDefined();
    });

    test('should get changes with include_docs', async () => {
      await client.createDocument('testdb', { name: 'Test Doc', value: 42 });
      
      const changes = await client.getChanges('testdb', { include_docs: true });
      
      expect(changes.results).toHaveLength(1);
      expect(changes.results[0].doc).toBeDefined();
      expect(changes.results[0].doc?.name).toBe('Test Doc');
      expect(changes.results[0].doc?.value).toBe(42);
    });

    test('should get changes with since parameter', async () => {
      await client.createDocument('testdb', { name: 'Doc 1' });
      const changes1 = await client.getChanges('testdb');
      
      await client.createDocument('testdb', { name: 'Doc 2' });
      const changes2 = await client.getChanges('testdb', { since: changes1.last_seq });
      
      expect(changes2.results).toHaveLength(1);
      expect(changes2.results[0].doc?.name).toBe('Doc 2');
    });

    test('should get changes with limit', async () => {
      await client.createDocument('testdb', { name: 'Doc 1' });
      await client.createDocument('testdb', { name: 'Doc 2' });
      await client.createDocument('testdb', { name: 'Doc 3' });
      
      const changes = await client.getChanges('testdb', { limit: 2 });
      
      expect(changes.results).toHaveLength(2);
    });

    test('should handle longpoll feed type', async () => {
      // Create a document first
      await client.createDocument('testdb', { name: 'Initial Doc' });
      
      // Get changes with longpoll feed
      const changes = await client.getChanges('testdb', { 
        feed: 'longpoll',
        timeout: 1000 // 1 second timeout
      });
      
      expect(changes.results).toBeDefined();
      expect(changes.last_seq).toBeDefined();
    });

    test('should handle continuous feed type', async () => {
      // Test that continuous feed starts properly and can be closed
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1000); // 1 second timeout
      
      try {
        const response = await fetch(`http://localhost:${port}/testdb/_changes?feed=continuous&timeout=1000`, {
          signal: controller.signal
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('application/json');
      } catch (error: any) {
        // AbortError is expected due to timeout
        expect(error.name).toBe('AbortError');
      } finally {
        clearTimeout(timeoutId);
      }
    }, 2000);

    test('should handle eventsource feed type', async () => {
      // Test that eventsource feed starts properly and can be closed
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1000); // 1 second timeout
      
      try {
        const response = await fetch(`http://localhost:${port}/testdb/_changes?feed=eventsource&timeout=1000`, {
          signal: controller.signal
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/event-stream');
      } catch (error: any) {
        // AbortError is expected due to timeout
        expect(error.name).toBe('AbortError');
      } finally {
        clearTimeout(timeoutId);
      }
    }, 2000);

    test('should create and query design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      const result = await client.createDesignDocument('testdb', designDoc);
      expect(result.ok).toBe(true);

      const retrieved = await client.getDesignDocument('testdb', 'test');
      expect(retrieved._id).toBe('_design/test');
      expect(retrieved.views.by_name).toBeDefined();
    });

    test('should query view through HTTP', async () => {
      // Create test documents
      await client.createDocument('testdb', { name: 'Alice', age: 30 });
      await client.createDocument('testdb', { name: 'Bob', age: 25 });

      // Create design document
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDesignDocument('testdb', designDoc);

      // Query the view
      const result = await client.queryView('testdb', 'test', 'by_name');
      
      expect(result.total_rows).toBe(2);
      expect(result.rows).toHaveLength(2);
      expect(result.rows[0].key).toBe('Alice');
      expect(result.rows[0].value).toBe(30);
    });

    test('should query view with options', async () => {
      // Create test documents
      await client.createDocument('testdb', { name: 'Alice', age: 30 });
      await client.createDocument('testdb', { name: 'Bob', age: 25 });
      await client.createDocument('testdb', { name: 'Charlie', age: 35 });

      // Create design document
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDesignDocument('testdb', designDoc);

      // Query with key filtering
      const result = await client.queryView('testdb', 'test', 'by_name', { key: 'Bob' });
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].key).toBe('Bob');
      expect(result.rows[0].value).toBe(25);
    });

    test('should update design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      const createResult = await client.createDesignDocument('testdb', designDoc);
      
      const updatedDoc: DesignDocument = {
        _id: '_design/test',
        _rev: createResult.rev,
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          },
          by_age: {
            map: 'function(doc) { if (doc.age) emit(doc.age, doc.name); }'
          }
        }
      };

      const updateResult = await client.updateDesignDocument('testdb', 'test', updatedDoc, createResult.rev);
      expect(updateResult.ok).toBe(true);
      expect(updateResult.rev).not.toBe(createResult.rev);
    });

    test('should delete design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {}
      };

      const createResult = await client.createDesignDocument('testdb', designDoc);
      const deleteResult = await client.deleteDesignDocument('testdb', 'test', createResult.rev!);
      
      expect(deleteResult.ok).toBe(true);
    });
  });
});

describe('Server Reset Endpoint', () => {
  let server: CouchDBServer;
  let client: CouchDBClient;
  const port = 5998;

  beforeAll(async () => {
    server = new CouchDBServer(port);
    await server.start();
    client = new CouchDBClient(`http://localhost:${port}`);
    // Small delay to ensure server is fully ready
    await new Promise(resolve => setTimeout(resolve, 100));
  });

  afterAll(async () => {
    await server.stop();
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
    const testServer = new CouchDBServer(5997);
    await testServer.start();
    
    // Verify server is running
    const testClient = new CouchDBClient('http://localhost:5997');
    await testClient.getServerInfo();
    
    // Test async disposal
    await testServer[Symbol.asyncDispose]();
    
    // Verify server is stopped (should throw error)
    try {
      await testClient.getServerInfo();
      fail('Server should be stopped');
    } catch (error: any) {
      expect(error.message).toContain('fetch failed');
    }
  });

  test('should properly clean up streaming connections when stopped', async () => {
    const testServer = new CouchDBServer(5996);
    await testServer.start();
    
    // Create a test database
    const testClient = new CouchDBClient('http://localhost:5996');
    await testClient.createDatabase('testdb');
    
    // Start a continuous feed connection
    const controller = new AbortController();
    const continuousPromise = fetch('http://localhost:5996/testdb/_changes?feed=continuous&timeout=10000', {
      signal: controller.signal
    });
    
    // Start an eventsource feed connection
    const eventSourcePromise = fetch('http://localhost:5996/testdb/_changes?feed=eventsource&timeout=10000', {
      signal: controller.signal
    });
    
    // Give connections time to establish
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Stop the server - this should clean up all connections
    await testServer.stop();
    
    // Abort the fetch requests
    controller.abort();
    
    // Both requests should be aborted
    try {
      await continuousPromise;
      fail('Continuous feed should be aborted');
    } catch (error: any) {
      expect(error.name).toBe('AbortError');
    }
    
    try {
      await eventSourcePromise;
      fail('EventSource feed should be aborted');
    } catch (error: any) {
      expect(error.name).toBe('AbortError');
    }
  });
});
