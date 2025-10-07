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

    test('should support HEAD request for document', async () => {
      const doc = { name: 'Test Document', value: 42 };
      const createResult = await client.createDocument('testdb', doc);
      
      const response = await client.headDocument('testdb', createResult.id!);
      
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/json');
      
      // Check for ETag header
      const etag = response.headers.get('etag');
      expect(etag).toBeDefined();
      expect(etag).toContain(createResult.rev);
    });

    test('should return 404 for HEAD request on non-existent document', async () => {
      try {
        await client.headDocument('testdb', 'non-existent-doc');
        fail('Should have thrown an error');
      } catch (error: any) {
        expect(error.message).toContain('404');
      }
    });

    test('should copy document to new ID', async () => {
      const doc = { name: 'Original Document', value: 100 };
      const createResult = await client.createDocument('testdb', doc);
      
      const copyResult = await client.copyDocument('testdb', createResult.id!, 'copied-doc');
      
      expect(copyResult.ok).toBe(true);
      expect(copyResult.id).toBe('copied-doc');
      expect(copyResult.rev).toBeDefined();
      
      // Verify the copied document exists and has the same content
      const copiedDoc = await client.getDocument('testdb', 'copied-doc');
      expect(copiedDoc.name).toBe('Original Document');
      expect(copiedDoc.value).toBe(100);
      expect(copiedDoc._id).toBe('copied-doc');
    });

    test('should copy document with target revision (update)', async () => {
      // Create original document
      const doc = { name: 'Original Document', value: 100 };
      const createResult = await client.createDocument('testdb', doc);
      
      // Create target document with specific ID
      const targetDoc = { _id: 'target-doc', name: 'Target Document', value: 200 };
      const targetResult = await client.createDocument('testdb', targetDoc);
      
      // Copy original to target with revision (should update target)
      const copyResult = await client.copyDocument('testdb', createResult.id!, 'target-doc', targetResult.rev);
      
      expect(copyResult.ok).toBe(true);
      expect(copyResult.id).toBe('target-doc');
      expect(copyResult.rev).toBeDefined();
      expect(copyResult.rev).not.toBe(targetResult.rev); // Should be a new revision
      
      // Verify the target document was updated with original content
      const updatedDoc = await client.getDocument('testdb', 'target-doc');
      expect(updatedDoc.name).toBe('Original Document');
      expect(updatedDoc.value).toBe(100);
    });

    test('should return 404 when copying non-existent document', async () => {
      await expect(client.copyDocument('testdb', 'non-existent-doc', 'target-doc'))
        .rejects.toThrow('404');
    });

    test('should return 409 when copying to existing document without revision', async () => {
      // Create source document
      const sourceDoc = { name: 'Source Document' };
      const sourceResult = await client.createDocument('testdb', sourceDoc);
      
      // Create target document with specific ID
      const targetDoc = { _id: 'target-doc', name: 'Target Document' };
      await client.createDocument('testdb', targetDoc);
      
      // Try to copy to existing document without revision
      await expect(client.copyDocument('testdb', sourceResult.id!, 'target-doc'))
        .rejects.toThrow('409');
    });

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

  describe('Replication', () => {
    test('should handle replication requests', async () => {
      const server = new CouchDBServer(6001);
      await server.start();
      
      // Create source and target databases
      await fetch('http://localhost:6001/source', { method: 'PUT' });
      await fetch('http://localhost:6001/target', { method: 'PUT' });
      
      // Start replication
      const response = await fetch('http://localhost:6001/_replicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'http://localhost:6001/source',
          target: 'http://localhost:6001/target',
          continuous: false
        })
      });
      
      expect(response.ok).toBe(true);
      const result = await response.json();
      expect(result.ok).toBe(true);
      expect(result.session_id).toBeDefined();
      
      await server.stop();
    });

    test('should actually replicate documents between databases', async () => {
      const server = new CouchDBServer(6004);
      await server.start();
      
      // Create source and target databases
      await fetch('http://localhost:6004/source', { method: 'PUT' });
      await fetch('http://localhost:6004/target', { method: 'PUT' });
      
      // Add a document to the source database
      const createResponse = await fetch('http://localhost:6004/source/test-doc', {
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
      const replicateResponse = await fetch('http://localhost:6004/_replicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'http://localhost:6004/source',
          target: 'http://localhost:6004/target',
          continuous: false
        })
      });
      
      expect(replicateResponse.ok).toBe(true);
      
      // Wait a bit for replication to complete
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Check that the document was replicated to the target
      const getResponse = await fetch('http://localhost:6004/target/test-doc');
      expect(getResponse.ok).toBe(true);
      const replicatedDoc = await getResponse.json();
      expect(replicatedDoc.name).toBe('Test Document');
      expect(replicatedDoc.value).toBe(42);
      
      await server.stop();
    });

    test('should reject replication requests without source and target', async () => {
      const server = new CouchDBServer(6002);
      await server.start();
      
      const response = await fetch('http://localhost:6002/_replicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      
      expect(response.status).toBe(400);
      const result = await response.json();
      expect(result.error).toBe('bad_request');
      expect(result.reason).toContain('source and target are required');
      
      await server.stop();
    });

    test('should replicate between two local databases on same server', async () => {
      const server = new CouchDBServer(6007);
      await server.start();
      
      try {
        // Create two databases on the same server
        await fetch('http://localhost:6007/db1', { method: 'PUT' });
        await fetch('http://localhost:6007/db2', { method: 'PUT' });
        
        // Add documents to db1
        const doc1Response = await fetch('http://localhost:6007/db1/doc1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Local Doc 1', value: 100 })
        });
        expect(doc1Response.ok).toBe(true);
        
        const doc2Response = await fetch('http://localhost:6007/db1/doc2', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Local Doc 2', value: 200 })
        });
        expect(doc2Response.ok).toBe(true);
        
        // Start replication from db1 to db2
        const replicateResponse = await fetch('http://localhost:6007/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6007/db1',
            target: 'http://localhost:6007/db2',
            continuous: false
          })
        });
        
        expect(replicateResponse.ok).toBe(true);
        
        // Wait for replication to complete by polling active tasks
        let attempts = 0;
        const maxAttempts = 50;
        while (attempts < maxAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6007/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break;
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (attempts >= maxAttempts) {
          throw new Error('Local replication did not complete within timeout');
        }
        
        // Verify documents were replicated to db2
        const getDoc1Response = await fetch('http://localhost:6007/db2/doc1');
        expect(getDoc1Response.ok).toBe(true);
        const replicatedDoc1 = await getDoc1Response.json();
        expect(replicatedDoc1.name).toBe('Local Doc 1');
        expect(replicatedDoc1.value).toBe(100);
        
        const getDoc2Response = await fetch('http://localhost:6007/db2/doc2');
        expect(getDoc2Response.ok).toBe(true);
        const replicatedDoc2 = await getDoc2Response.json();
        expect(replicatedDoc2.name).toBe('Local Doc 2');
        expect(replicatedDoc2.value).toBe(200);
        
      } finally {
        await server.stop();
      }
    });

    test('should replicate from local to remote database', async () => {
      // Start two separate servers
      const server1 = new CouchDBServer(6008);
      const server2 = new CouchDBServer(6009);
      
      await server1.start();
      await server2.start();
      
      try {
        // Create databases on both servers
        await fetch('http://localhost:6008/local', { method: 'PUT' });
        await fetch('http://localhost:6009/remote', { method: 'PUT' });
        
        // Add documents to server1's local database
        const doc1Response = await fetch('http://localhost:6008/local/doc1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Local to Remote Doc', value: 500 })
        });
        expect(doc1Response.ok).toBe(true);
        
        // Start replication from server1 (local) to server2 (remote)
        const replicateResponse = await fetch('http://localhost:6008/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6008/local',
            target: 'http://localhost:6009/remote',
            continuous: false
          })
        });
        
        expect(replicateResponse.ok).toBe(true);
        
        // Wait for replication to complete by polling active tasks
        let attempts = 0;
        const maxAttempts = 50;
        while (attempts < maxAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6008/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break;
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (attempts >= maxAttempts) {
          throw new Error('Local to remote replication did not complete within timeout');
        }
        
        // Verify document was replicated to remote server
        const getDoc1Response = await fetch('http://localhost:6009/remote/doc1');
        expect(getDoc1Response.ok).toBe(true);
        const replicatedDoc1 = await getDoc1Response.json();
        expect(replicatedDoc1.name).toBe('Local to Remote Doc');
        expect(replicatedDoc1.value).toBe(500);
        
      } finally {
        await server1.stop();
        await server2.stop();
      }
    });

    test('should replicate from remote to local database', async () => {
      // Start two separate servers
      const server1 = new CouchDBServer(6010);
      const server2 = new CouchDBServer(6011);
      
      await server1.start();
      await server2.start();
      
      try {
        // Create databases on both servers
        await fetch('http://localhost:6010/remote', { method: 'PUT' });
        await fetch('http://localhost:6011/local', { method: 'PUT' });
        
        // Add documents to server1's remote database
        const doc1Response = await fetch('http://localhost:6010/remote/doc1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Remote to Local Doc', value: 600 })
        });
        expect(doc1Response.ok).toBe(true);
        
        // Start replication from server1 (remote) to server2 (local)
        const replicateResponse = await fetch('http://localhost:6011/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6010/remote',
            target: 'http://localhost:6011/local',
            continuous: false
          })
        });
        
        expect(replicateResponse.ok).toBe(true);
        
        // Wait for replication to complete by polling active tasks
        let attempts = 0;
        const maxAttempts = 50;
        while (attempts < maxAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6011/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break;
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (attempts >= maxAttempts) {
          throw new Error('Remote to local replication did not complete within timeout');
        }
        
        // Verify document was replicated to local server
        const getDoc1Response = await fetch('http://localhost:6011/local/doc1');
        expect(getDoc1Response.ok).toBe(true);
        const replicatedDoc1 = await getDoc1Response.json();
        expect(replicatedDoc1.name).toBe('Remote to Local Doc');
        expect(replicatedDoc1.value).toBe(600);
        
      } finally {
        await server1.stop();
        await server2.stop();
      }
    });

    test('should handle continuous replication', async () => {
      const server = new CouchDBServer(6015);
      await server.start();
      
      try {
        // Create databases
        await fetch('http://localhost:6015/source', { method: 'PUT' });
        await fetch('http://localhost:6015/target', { method: 'PUT' });
        
        // Start continuous replication
        const replicateResponse = await fetch('http://localhost:6015/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6015/source',
            target: 'http://localhost:6015/target',
            continuous: true,
            checkpoint_interval: 1000 // 1 second for testing
          })
        });
        
        expect(replicateResponse.ok).toBe(true);
        const result = await replicateResponse.json();
        expect(result.ok).toBe(true);
        expect(result.session_id).toBeDefined();
        
        // Check that there's an active replication task
        const activeTasksResponse = await fetch('http://localhost:6015/_active_tasks');
        const activeTasks = await activeTasksResponse.json();
        
        const runningReplications = activeTasks.filter((task: any) => 
          task.type === 'replication' && task.status === 'running'
        );
        expect(runningReplications.length).toBeGreaterThan(0);
        
        const taskId = runningReplications[0].task_id;
        
        // Add a document to the source
        const docResponse = await fetch('http://localhost:6015/source/test-doc', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Continuous Test Doc', value: 42 })
        });
        expect(docResponse.ok).toBe(true);
        
        // Wait for continuous replication to pick up the change
        await new Promise(resolve => setTimeout(resolve, 1500));
        
        // Verify the document was replicated
        const getResponse = await fetch('http://localhost:6015/target/test-doc');
        expect(getResponse.ok).toBe(true);
        const replicatedDoc = await getResponse.json();
        expect(replicatedDoc.name).toBe('Continuous Test Doc');
        expect(replicatedDoc.value).toBe(42);
        
        // Stop the continuous replication
        const stopResponse = await fetch(`http://localhost:6015/_replicate/${taskId}/stop`, {
          method: 'POST'
        });
        expect(stopResponse.ok).toBe(true);
        const stopResult = await stopResponse.json();
        expect(stopResult.ok).toBe(true);
        expect(stopResult.status).toBe('stopped');
        
        // Verify the replication task is no longer running
        const finalActiveTasksResponse = await fetch('http://localhost:6015/_active_tasks');
        const finalActiveTasks = await finalActiveTasksResponse.json();
        
        const stillRunningReplications = finalActiveTasks.filter((task: any) => 
          task.type === 'replication' && task.status === 'running'
        );
        expect(stillRunningReplications.length).toBe(0);
        
      } finally {
        await server.stop();
      }
    });

    test('should support _replicator database CRUD operations', async () => {
      const server = new CouchDBServer(6016);
      await server.start();
      
      try {
        // Test GET /_replicator (should return empty list initially)
        const getResponse = await fetch('http://localhost:6016/_replicator');
        expect(getResponse.ok).toBe(true);
        const replicatorDocs = await getResponse.json();
        expect(replicatorDocs.total_rows).toBe(0);
        expect(replicatorDocs.rows).toEqual([]);
        
        // Create databases for replication
        await fetch('http://localhost:6016/source', { method: 'PUT' });
        await fetch('http://localhost:6016/target', { method: 'PUT' });
        
        // Test POST /_replicator (create replicator document)
        const replicatorDoc = {
          source: 'http://localhost:6016/source',
          target: 'http://localhost:6016/target',
          continuous: true,
          checkpoint_interval: 5000
        };
        
        const createResponse = await fetch('http://localhost:6016/_replicator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(replicatorDoc)
        });
        
        expect(createResponse.ok).toBe(true);
        const createResult = await createResponse.json();
        expect(createResult.ok).toBe(true);
        expect(createResult.id).toBeDefined();
        
        const docId = createResult.id;
        
        // Test GET /_replicator/:docid (get specific document)
        const getDocResponse = await fetch(`http://localhost:6016/_replicator/${docId}`);
        expect(getDocResponse.ok).toBe(true);
        const retrievedDoc = await getDocResponse.json();
        expect(retrievedDoc.source).toBe(replicatorDoc.source);
        expect(retrievedDoc.target).toBe(replicatorDoc.target);
        expect(retrievedDoc.continuous).toBe(true);
        
        // Test PUT /_replicator/:docid (update document)
        const updatedDoc = {
          ...retrievedDoc,
          checkpoint_interval: 10000
        };
        
        const updateResponse = await fetch(`http://localhost:6016/_replicator/${docId}?rev=${retrievedDoc._rev}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedDoc)
        });
        
        expect(updateResponse.ok).toBe(true);
        const updateResult = await updateResponse.json();
        expect(updateResult.ok).toBe(true);
        
        // Test cancellation by setting cancel: true
        const cancelResponse = await fetch(`http://localhost:6016/_replicator/${docId}?rev=${updateResult.rev}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cancel: true })
        });
        
        expect(cancelResponse.ok).toBe(true);
        const cancelResult = await cancelResponse.json();
        
        // Test DELETE /_replicator/:docid (use the updated revision from cancel)
        const deleteResponse = await fetch(`http://localhost:6016/_replicator/${docId}?rev=${cancelResult.rev}`, {
          method: 'DELETE'
        });
        
        if (!deleteResponse.ok) {
          const errorText = await deleteResponse.text();
          console.log('Delete error:', deleteResponse.status, errorText);
        }
        
        expect(deleteResponse.ok).toBe(true);
        const deleteResult = await deleteResponse.json();
        expect(deleteResult.ok).toBe(true);
        
        // Verify document is deleted
        const getDeletedResponse = await fetch(`http://localhost:6016/_replicator/${docId}`);
        expect(getDeletedResponse.status).toBe(404);
        
      } finally {
        await server.stop();
      }
    });

    test('should support scheduler endpoints', async () => {
      const server = new CouchDBServer(6018);
      await server.start();
      
      try {
        // Test GET /_scheduler/jobs (should return empty initially)
        const jobsResponse = await fetch('http://localhost:6018/_scheduler/jobs');
        expect(jobsResponse.ok).toBe(true);
        const jobs = await jobsResponse.json();
        expect(jobs.total_rows).toBe(0);
        expect(jobs.jobs).toEqual([]);
        
        // Test GET /_scheduler/docs (should return empty initially)
        const docsResponse = await fetch('http://localhost:6018/_scheduler/docs');
        expect(docsResponse.ok).toBe(true);
        const docs = await docsResponse.json();
        expect(docs.total_rows).toBe(0);
        expect(docs.docs).toEqual([]);
        
        // Create databases for replication
        await fetch('http://localhost:6018/source', { method: 'PUT' });
        await fetch('http://localhost:6018/target', { method: 'PUT' });
        
        // Create a replicator document to test scheduler integration
        const replicatorDoc = {
          source: 'http://localhost:6018/source',
          target: 'http://localhost:6018/target',
          continuous: false
        };
        
        const createResponse = await fetch('http://localhost:6018/_replicator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(replicatorDoc)
        });
        
        expect(createResponse.ok).toBe(true);
        const createResult = await createResponse.json();
        const docId = createResult.id;
        
        // Wait a bit for replication to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Test GET /_scheduler/jobs (should now show the job)
        const jobsResponse2 = await fetch('http://localhost:6018/_scheduler/jobs');
        expect(jobsResponse2.ok).toBe(true);
        const jobs2 = await jobsResponse2.json();
        expect(jobs2.total_rows).toBeGreaterThan(0);
        expect(jobs2.jobs[0]).toMatchObject({
          database: '_replicator',
          doc_id: docId,
          source: replicatorDoc.source,
          target: replicatorDoc.target,
          continuous: false
        });
        expect(jobs2.jobs[0].id).toBeDefined();
        
        // Test GET /_scheduler/docs (should show the document)
        const docsResponse2 = await fetch('http://localhost:6018/_scheduler/docs');
        expect(docsResponse2.ok).toBe(true);
        const docs2 = await docsResponse2.json();
        expect(docs2.total_rows).toBeGreaterThan(0);
        expect(docs2.docs[0]).toMatchObject({
          database: '_replicator',
          doc_id: docId,
          source: replicatorDoc.source,
          target: replicatorDoc.target,
          continuous: false
        });
        expect(docs2.docs[0].id).toBeDefined();
        
      } finally {
        await server.stop();
      }
    });

    test('should support local document CRUD operations', async () => {
      const server = new CouchDBServer(6019);
      await server.start();
      
      try {
        // Create a database
        await fetch('http://localhost:6019/testdb', { method: 'PUT' });
        
        // Test GET /{db}/_local/{docid} (should return 404 initially)
        const getResponse = await fetch('http://localhost:6019/testdb/_local/mydoc');
        expect(getResponse.status).toBe(404);
        
        // Test PUT /{db}/_local/{docid} (create local document)
        const localDoc = {
          type: 'config',
          value: 'test-value',
          created: new Date().toISOString()
        };
        
        const createResponse = await fetch('http://localhost:6019/testdb/_local/mydoc', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(localDoc)
        });
        
        expect(createResponse.ok).toBe(true);
        const createResult = await createResponse.json();
        expect(createResult.ok).toBe(true);
        expect(createResult.id).toBe('_local/mydoc');
        
        // Test GET /{db}/_local/{docid} (should now return the document)
        const getResponse2 = await fetch('http://localhost:6019/testdb/_local/mydoc');
        expect(getResponse2.ok).toBe(true);
        const retrievedDoc = await getResponse2.json();
        expect(retrievedDoc._id).toBe('_local/mydoc');
        expect(retrievedDoc.type).toBe('config');
        expect(retrievedDoc.value).toBe('test-value');
        
        // Test PUT /{db}/_local/{docid} (update local document)
        const updatedDoc = {
          ...retrievedDoc,
          value: 'updated-value'
        };
        
        const updateResponse = await fetch(`http://localhost:6019/testdb/_local/mydoc?rev=${retrievedDoc._rev}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedDoc)
        });
        
        expect(updateResponse.ok).toBe(true);
        const updateResult = await updateResponse.json();
        expect(updateResult.ok).toBe(true);
        
        // Test DELETE /{db}/_local/{docid}
        const deleteResponse = await fetch(`http://localhost:6019/testdb/_local/mydoc?rev=${updateResult.rev}`, {
          method: 'DELETE'
        });
        
        expect(deleteResponse.ok).toBe(true);
        const deleteResult = await deleteResponse.json();
        expect(deleteResult.ok).toBe(true);
        
        // Verify document is deleted
        const getDeletedResponse = await fetch('http://localhost:6019/testdb/_local/mydoc');
        expect(getDeletedResponse.status).toBe(404);
        
      } finally {
        await server.stop();
      }
    });

    test('should support _ensure_full_commit endpoint', async () => {
      const server = new CouchDBServer(6020);
      await server.start();
      
      try {
        // Create a database
        await fetch('http://localhost:6020/testdb', { method: 'PUT' });
        
        // Test POST /{db}/_ensure_full_commit
        const response = await fetch('http://localhost:6020/testdb/_ensure_full_commit', {
          method: 'POST'
        });
        
        expect(response.ok).toBe(true);
        const result = await response.json();
        expect(result.ok).toBe(true);
        expect(result.instance_start_time).toBeDefined();
        
        // Test with non-existent database
        const errorResponse = await fetch('http://localhost:6020/nonexistent/_ensure_full_commit', {
          method: 'POST'
        });
        
        expect(errorResponse.status).toBe(404);
        const error = await errorResponse.json();
        expect(error.error).toBe('not_found');
        
      } finally {
        await server.stop();
      }
    });

    test('should validate replicator document fields', async () => {
      const server = new CouchDBServer(6017);
      await server.start();
      
      try {
        // Test missing source field
        const invalidDoc1 = {
          target: 'http://localhost:6017/target'
        };
        
        const response1 = await fetch('http://localhost:6017/_replicator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(invalidDoc1)
        });
        
        expect(response1.status).toBe(400);
        const error1 = await response1.json();
        expect(error1.error).toBe('bad_request');
        expect(error1.reason).toContain('source and target are required');
        
        // Test missing target field
        const invalidDoc2 = {
          source: 'http://localhost:6017/source'
        };
        
        const response2 = await fetch('http://localhost:6017/_replicator', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(invalidDoc2)
        });
        
        expect(response2.status).toBe(400);
        const error2 = await response2.json();
        expect(error2.error).toBe('bad_request');
        expect(error2.reason).toContain('source and target are required');
        
      } finally {
        await server.stop();
      }
    });

    test('should support replication between two remote databases', async () => {
      // Start three separate servers
      const server1 = new CouchDBServer(6012);
      const server2 = new CouchDBServer(6013);
      const server3 = new CouchDBServer(6014);
      
      await server1.start();
      await server2.start();
      await server3.start();
      
      try {
        // Create databases on server2 and server3
        await fetch('http://localhost:6013/remote1', { method: 'PUT' });
        await fetch('http://localhost:6014/remote2', { method: 'PUT' });
        
        // Add documents to server2's remote1 database
        const doc1Response = await fetch('http://localhost:6013/remote1/doc1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Remote to Remote Doc', value: 700 })
        });
        expect(doc1Response.ok).toBe(true);
        
        // Replicate from server2 to server3 using server1
        const replicateResponse = await fetch('http://localhost:6012/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6013/remote1',
            target: 'http://localhost:6014/remote2',
            continuous: false
          })
        });
        
        // This should now succeed with remote-to-remote replication
        expect(replicateResponse.ok).toBe(true);
        
        // Wait for replication to complete by polling active tasks
        let attempts = 0;
        const maxAttempts = 50;
        while (attempts < maxAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6012/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break;
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (attempts >= maxAttempts) {
          throw new Error('Remote to remote replication did not complete within timeout');
        }
        
        // Verify document was replicated to server3
        const getDoc1Response = await fetch('http://localhost:6014/remote2/doc1');
        expect(getDoc1Response.ok).toBe(true);
        const replicatedDoc1 = await getDoc1Response.json();
        expect(replicatedDoc1.name).toBe('Remote to Remote Doc');
        expect(replicatedDoc1.value).toBe(700);
        
      } finally {
        await server1.stop();
        await server2.stop();
        await server3.stop();
      }
    });

    test('should replicate between two separate server instances (remote to remote)', async () => {
      // Start two separate servers
      const server1 = new CouchDBServer(6005);
      const server2 = new CouchDBServer(6006);
      
      await server1.start();
      await server2.start();
      
      try {
        // Create databases on both servers
        await fetch('http://localhost:6005/source', { method: 'PUT' });
        await fetch('http://localhost:6006/target', { method: 'PUT' });
        
        // Add documents to server1's source database
        const doc1Response = await fetch('http://localhost:6005/source/doc1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Document 1', value: 100 })
        });
        expect(doc1Response.ok).toBe(true);
        
        const doc2Response = await fetch('http://localhost:6005/source/doc2', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Document 2', value: 200 })
        });
        expect(doc2Response.ok).toBe(true);
        
        // Start replication from server1 to server2
        const replicateResponse = await fetch('http://localhost:6005/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6005/source',
            target: 'http://localhost:6006/target',
            continuous: false
          })
        });
        
        expect(replicateResponse.ok).toBe(true);
        
        // Wait for replication to complete by polling active tasks
        let attempts = 0;
        const maxAttempts = 50; // 5 seconds max
        while (attempts < maxAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6005/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          // Check if there are any running replication tasks
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break; // No running replications, we're done
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (attempts >= maxAttempts) {
          throw new Error('Replication did not complete within timeout');
        }
        
        // Verify documents were replicated to server2
        const getDoc1Response = await fetch('http://localhost:6006/target/doc1');
        if (!getDoc1Response.ok) {
          const errorText = await getDoc1Response.text();
          console.error('Failed to get replicated doc1:', getDoc1Response.status, errorText);
        }
        expect(getDoc1Response.ok).toBe(true);
        const replicatedDoc1 = await getDoc1Response.json();
        expect(replicatedDoc1.name).toBe('Document 1');
        expect(replicatedDoc1.value).toBe(100);
        
        const getDoc2Response = await fetch('http://localhost:6006/target/doc2');
        expect(getDoc2Response.ok).toBe(true);
        const replicatedDoc2 = await getDoc2Response.json();
        expect(replicatedDoc2.name).toBe('Document 2');
        expect(replicatedDoc2.value).toBe(200);
        
        // Test bidirectional replication - add a document to server2 and replicate back
        const doc3Response = await fetch('http://localhost:6006/target/doc3', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Document 3', value: 300 })
        });
        expect(doc3Response.ok).toBe(true);
        
        // Replicate from server2 back to server1
        const reverseReplicateResponse = await fetch('http://localhost:6006/_replicate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'http://localhost:6006/target',
            target: 'http://localhost:6005/source',
            continuous: false
          })
        });
        
        expect(reverseReplicateResponse.ok).toBe(true);
        
        // Wait for reverse replication to complete by polling active tasks
        let reverseAttempts = 0;
        const maxReverseAttempts = 50; // 5 seconds max
        while (reverseAttempts < maxReverseAttempts) {
          const activeTasksResponse = await fetch('http://localhost:6006/_active_tasks');
          const activeTasks = await activeTasksResponse.json();
          
          // Check if there are any running replication tasks
          const runningReplications = activeTasks.filter((task: any) => 
            task.type === 'replication' && task.status === 'running'
          );
          
          if (runningReplications.length === 0) {
            break; // No running replications, we're done
          }
          
          await new Promise(resolve => setTimeout(resolve, 100));
          reverseAttempts++;
        }
        
        if (reverseAttempts >= maxReverseAttempts) {
          throw new Error('Reverse replication did not complete within timeout');
        }
        
        // Verify document was replicated back to server1
        const getDoc3Response = await fetch('http://localhost:6005/source/doc3');
        expect(getDoc3Response.ok).toBe(true);
        const replicatedDoc3 = await getDoc3Response.json();
        expect(replicatedDoc3.name).toBe('Document 3');
        expect(replicatedDoc3.value).toBe(300);
        
      } finally {
        // Clean up both servers
        await server1.stop();
        await server2.stop();
      }
    });
  });
});
