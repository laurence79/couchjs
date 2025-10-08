import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
import { DesignDocument } from '../types.js';

describe('Document Controller - Design Document Handling', () => {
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

  test('should handle design document creation via POST', async () => {
    const designDoc: DesignDocument = {
      _id: '_design/test',
      language: 'javascript',
      views: {
        by_name: {
          map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
        }
      }
    };

    const result = await client.createDocument('testdb', designDoc);
    expect(result.ok).toBe(true);
    expect(result.id).toBe('_design/test');

    // Verify we can query the view
    await client.createDocument('testdb', { name: 'Alice', age: 30 });
    const viewResult = await client.queryView('testdb', 'test', 'by_name');
    expect(viewResult.total_rows).toBe(1);
  });

  test('should handle design document creation via PUT', async () => {
    const designDoc: DesignDocument = {
      _id: '_design/test',
      language: 'javascript',
      views: {
        by_name: {
          map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
        }
      }
    };

    const result = await client.createOrUpdateDocument('testdb', '_design/test', designDoc);
    expect(result.ok).toBe(true);
    expect(result.id).toBe('_design/test');

    // Verify we can query the view
    await client.createDocument('testdb', { name: 'Bob', age: 25 });
    const viewResult = await client.queryView('testdb', 'test', 'by_name');
    expect(viewResult.total_rows).toBe(1);
  });

  test('should handle design document updates via PUT', async () => {
    // Create initial design document
    const designDoc: DesignDocument = {
      _id: '_design/test',
      language: 'javascript',
      views: {
        by_name: {
          map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
        }
      }
    };

    const createResult = await client.createDocument('testdb', designDoc);
    expect(createResult.ok).toBe(true);

    // Update the design document
    const updatedDesignDoc: DesignDocument = {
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

    const updateResult = await client.createOrUpdateDocument('testdb', '_design/test', updatedDesignDoc);
    expect(updateResult.ok).toBe(true);

    // Verify both views work
    await client.createDocument('testdb', { name: 'Charlie', age: 35 });
    
    const nameViewResult = await client.queryView('testdb', 'test', 'by_name');
    const ageViewResult = await client.queryView('testdb', 'test', 'by_age');
    
    expect(nameViewResult.total_rows).toBe(1);
    expect(ageViewResult.total_rows).toBe(1);
  });
});
