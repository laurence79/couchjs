import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
import { DesignDocument } from '../types.js';

describe('CouchDB Server - Design Documents and Views', () => {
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

  describe('Design Documents', () => {
    test('should create design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      const result = await client.createDocument('testdb', designDoc);
      
      expect(result.ok).toBe(true);
      expect(result.id).toBe('_design/test');
      expect(result.rev).toBeDefined();
    });

    test('should create design document with valid structure', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test', // This will be overridden by the URL path
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      // Use the design document endpoint directly
      const response = await fetch(`http://localhost:${port}/testdb/_design/test`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(designDoc)
      });
      const result = await response.json();
      
      expect(response.ok).toBe(true);
      expect(result.ok).toBe(true);
      expect(result.id).toBe('_design/test');
    });

    test('should get design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const retrieved = await client.getDesignDocument('testdb', 'test');
      
      expect(retrieved).toBeDefined();
      expect(retrieved?._id).toBe('_design/test');
      expect(retrieved?.views.by_name).toBeDefined();
    });

    test('should update design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          }
        }
      };

      const createResult = await client.createDocument('testdb', designDoc);
      
      const updatedDoc: DesignDocument = {
        _id: '_design/test',
        _rev: createResult.rev,
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
          },
          by_age: {
            map: 'function(doc) { if (doc.age) emit(doc.age, doc); }'
          }
        }
      };

      const updateResult = await client.updateDocument('testdb', '_design/test', updatedDoc, createResult.rev);
      
      expect(updateResult.ok).toBe(true);
      expect(updateResult.rev).not.toBe(createResult.rev);
    });

    test('should delete design document', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {}
      };

      const createResult = await client.createDocument('testdb', designDoc);
      
      // Use the design document endpoint directly for deletion
      const deleteResponse = await fetch(`http://localhost:${port}/testdb/_design/test?rev=${createResult.rev}`, {
        method: 'DELETE'
      });
      const deleteResult = await deleteResponse.json();
      
      expect(deleteResponse.ok).toBe(true);
      expect(deleteResult.ok).toBe(true);
      
      // Verify the document is deleted by expecting a 404
      await expect(client.getDesignDocument('testdb', 'test'))
        .rejects.toThrow('404');
    });
  });

  describe('Views', () => {
    beforeEach(async () => {
      // Create test documents
      await client.createDocument('testdb', { _id: 'alice', name: 'Alice', age: 30, city: 'New York' });
      await client.createDocument('testdb', { _id: 'bob', name: 'Bob', age: 25, city: 'Boston' });
      await client.createDocument('testdb', { _id: 'charlie', name: 'Charlie', age: 35, city: 'New York' });
      await client.createDocument('testdb', { _id: 'diana', name: 'Diana', age: 28, city: 'Chicago' });
    });

    test('should query view with simple map function', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name');
      
      expect(result.total_rows).toBe(4);
      expect(result.rows).toHaveLength(4);
      
      // Check that results are sorted by key (name)
      const names = result.rows.map((row: any) => row.key);
      expect(names).toEqual(['Alice', 'Bob', 'Charlie', 'Diana']);
    });

    test('should query view with key filtering', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name', { key: 'Bob' });
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].key).toBe('Bob');
      expect(result.rows[0].value).toBe(25);
    });

    test('should query view with range filtering', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name', { 
        startkey: 'Bob', 
        endkey: 'Charlie' 
      });
      
      expect(result.total_rows).toBe(2);
      expect(result.rows.map((row: any) => row.key)).toEqual(['Bob', 'Charlie']);
    });

    test('should query view with descending order', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name', { descending: true });
      
      expect(result.total_rows).toBe(4);
      const names = result.rows.map((row: any) => row.key);
      expect(names).toEqual(['Diana', 'Charlie', 'Bob', 'Alice']);
    });

    test('should query view with limit and skip', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name', { 
        limit: 2, 
        skip: 1 
      });
      
      expect(result.total_rows).toBe(4);
      expect(result.rows).toHaveLength(2);
      expect(result.offset).toBe(1);
      expect(result.rows.map((row: any) => row.key)).toEqual(['Bob', 'Charlie']);
    });

    test('should query view with include_docs', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_name', { 
        include_docs: true,
        key: 'Alice'
      });
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].doc).toBeDefined();
      expect(result.rows[0].doc?.name).toBe('Alice');
      expect(result.rows[0].doc?.age).toBe(30);
    });

    test('should query view with reduce function', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_city: {
            map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
            reduce: 'function(keys, values, rereduce) { return sum(values); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_city');
      
      expect(result.total_rows).toBe(1);
      expect(result.rows[0].value).toBe(4); // Total count
    });

    test('should handle view with complex map function', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_city_and_age: {
            map: 'function(doc) { if (doc.city && doc.age) emit([doc.city, doc.age], doc.name); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      const result = await client.queryView('testdb', 'test', 'by_city_and_age');
      
      expect(result.total_rows).toBe(4);
      
      // Check that we have compound keys
      const firstRow = result.rows[0];
      expect(Array.isArray(firstRow.key)).toBe(true);
      expect(firstRow.key).toHaveLength(2);
    });

    test('should throw error for non-existent design document', async () => {
      await expect(client.queryView('testdb', 'nonexistent', 'by_name'))
        .rejects.toThrow('Design document not found');
    });

    test('should throw error for non-existent view', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { emit(doc.name, doc); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);
      
      await expect(client.queryView('testdb', 'test', 'nonexistent'))
        .rejects.toThrow('View not found');
    });

    test('should apply sorting before filtering for correct range queries', async () => {
      // Clear existing data and create fresh documents with specific order
      await client.deleteDatabase('testdb');
      await client.createDatabase('testdb');
      
      // Create documents with names that will test sorting order
      await client.createDocument('testdb', { _id: 'charlie', name: 'Charlie', age: 35 });
      await client.createDocument('testdb', { _id: 'alice', name: 'Alice', age: 30 });
      await client.createDocument('testdb', { _id: 'bob', name: 'Bob', age: 25 });
      await client.createDocument('testdb', { _id: 'diana', name: 'Diana', age: 28 });

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test range query - should get Bob and Charlie (sorted order)
      const result = await client.queryView('testdb', 'test', 'by_name', {
        startkey: 'Bob',
        endkey: 'Charlie'
      });

      expect(result.total_rows).toBe(2);
      // Should be in sorted order: Bob, Charlie
      expect(result.rows[0].key).toBe('Bob');
      expect(result.rows[1].key).toBe('Charlie');
    });

    test('should support group reduction', async () => {
      // Clear existing data and create fresh documents with city data
      // Clear database by creating a fresh one
      await client.deleteDatabase('testdb');
      await client.createDatabase('testdb');
      await client.createDocument('testdb', { _id: 'alice', name: 'Alice', city: 'New York', age: 30 });
      await client.createDocument('testdb', { _id: 'bob', name: 'Bob', city: 'Boston', age: 25 });
      await client.createDocument('testdb', { _id: 'charlie', name: 'Charlie', city: 'New York', age: 35 });
      await client.createDocument('testdb', { _id: 'diana', name: 'Diana', city: 'Boston', age: 28 });

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          count_by_city: {
            map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
            reduce: 'function(keys, values, rereduce) { return sum(values); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test group reduction
      const result = await client.queryView('testdb', 'test', 'count_by_city', {
        group: true
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows).toHaveLength(2);
      
      // Should have one result per city
      const cityCounts = result.rows.reduce((acc: any, row: any) => {
        acc[row.key] = row.value;
        return acc;
      }, {});
      
      expect(cityCounts['New York']).toBe(2);
      expect(cityCounts['Boston']).toBe(2);
    });

    test('should support group_level reduction', async () => {
      // Clear existing data and create fresh documents with hierarchical data
      // Clear database by creating a fresh one
      await client.deleteDatabase('testdb');
      await client.createDatabase('testdb');
      await client.createDocument('testdb', { _id: 'alice', name: 'Alice', city: 'New York', state: 'NY', age: 30 });
      await client.createDocument('testdb', { _id: 'bob', name: 'Bob', city: 'Boston', state: 'MA', age: 25 });
      await client.createDocument('testdb', { _id: 'charlie', name: 'Charlie', city: 'New York', state: 'NY', age: 35 });
      await client.createDocument('testdb', { _id: 'diana', name: 'Diana', city: 'Boston', state: 'MA', age: 28 });

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          count_by_location: {
            map: 'function(doc) { if (doc.state && doc.city) emit([doc.state, doc.city], 1); }',
            reduce: 'function(keys, values, rereduce) { return sum(values); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test group_level 1 (group by state only)
      const result = await client.queryView('testdb', 'test', 'count_by_location', {
        group_level: 1
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows).toHaveLength(2);
      
      // Should have one result per state
      const stateCounts = result.rows.reduce((acc: any, row: any) => {
        acc[row.key[0]] = row.value;
        return acc;
      }, {});
      
      expect(stateCounts['NY']).toBe(2);
      expect(stateCounts['MA']).toBe(2);
    });

    test('should support document ID range filtering', async () => {
      // Clear existing data and create fresh documents with specific IDs
      // Clear database by creating a fresh one
      await client.deleteDatabase('testdb');
      await client.createDatabase('testdb');
      await client.createDocument('testdb', { _id: 'alice', name: 'Alice', age: 30 });
      await client.createDocument('testdb', { _id: 'bob', name: 'Bob', age: 25 });
      await client.createDocument('testdb', { _id: 'charlie', name: 'Charlie', age: 35 });
      await client.createDocument('testdb', { _id: 'diana', name: 'Diana', age: 28 });

      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test document ID range filtering
      const result = await client.queryView('testdb', 'test', 'by_name', {
        startkey_docid: 'bob',
        endkey_docid: 'charlie'
      });

      expect(result.total_rows).toBe(2);
      expect(result.rows[0].id).toBe('bob');
      expect(result.rows[1].id).toBe('charlie');
    });

    test('should include update_seq when requested', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test without update_seq
      const result1 = await client.queryView('testdb', 'test', 'by_name');
      expect(result1.update_seq).toBeUndefined();

      // Test with update_seq
      const result2 = await client.queryView('testdb', 'test', 'by_name', {
        update_seq: true
      });
      expect(result2.update_seq).toBeDefined();
      expect(typeof result2.update_seq).toBe('number');
    });

    test('should handle stale parameter', async () => {
      const designDoc: DesignDocument = {
        _id: '_design/test',
        language: 'javascript',
        views: {
          by_name: {
            map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
          }
        }
      };

      await client.createDocument('testdb', designDoc);

      // Test stale=ok
      const result1 = await client.queryView('testdb', 'test', 'by_name', {
        stale: 'ok'
      });
      expect(result1.total_rows).toBe(4);

      // Test stale=update_after
      const result2 = await client.queryView('testdb', 'test', 'by_name', {
        stale: 'update_after'
      });
      expect(result2.total_rows).toBe(4);
    });
  });
});
