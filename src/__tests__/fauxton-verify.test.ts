import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Fauxton Verify Install Simulation', () => {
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

  test('should replicate exactly like Fauxton verify test', async () => {
    const dbName = 'verifytestdb';
    const dbReplicateName = 'verifytestdb_replicate';

    // Setup: Clean up any existing databases
    try {
      await client.deleteDatabase(dbName);
    } catch (e) {
      // Database might not exist
    }
    try {
      await client.deleteDatabase(dbReplicateName);
    } catch (e) {
      // Database might not exist
    }

    // Create source database
    await client.createDatabase(dbName);

    // Test 1: saveDoc - create test_doc_1
    const testDoc1 = await client.createDocument(dbName, {
      _id: 'test_doc_1',
      a: 1
    });
    console.log('Created test_doc_1:', testDoc1);

    // Test 2: updateDoc - update test_doc_1
    const updatedDoc1 = await client.updateDocument(dbName, 'test_doc_1', {
      _id: 'test_doc_1',
      _rev: testDoc1.rev,
      a: 1,
      b: 'hello'
    });
    console.log('Updated test_doc_1:', updatedDoc1);

    // Test 3: destroyDoc - delete test_doc_1
    const deletedDoc1 = await client.deleteDocument(dbName, 'test_doc_1', updatedDoc1.rev);
    console.log('Deleted test_doc_1:', deletedDoc1);

    // Test 4: setupView - create 3 docs + 1 design doc
    const doc10 = await client.createDocument(dbName, { _id: 'test_doc_10', a: 1 });
    const doc20 = await client.createDocument(dbName, { _id: 'test_doc_20', a: 2 });
    const doc30 = await client.createDocument(dbName, { _id: 'test_doc_30', a: 3 });
    const viewDoc = await client.createDocument(dbName, {
      _id: '_design/view_check',
      views: {
        testview: {
          map: 'function(doc) { emit(doc._id, doc.a); }',
          reduce: '_sum'
        }
      }
    });

    console.log('Created view docs:', { doc10, doc20, doc30, viewDoc });

    // Check source database doc_count
    const sourceInfo = await client.getDatabaseInfo(dbName);
    console.log('Source database info:', sourceInfo);

    // Test 5: testView - verify view returns 6
    const viewResult = await client.queryView(dbName, 'view_check', 'testview');
    console.log('View result:', viewResult);
    expect(viewResult.rows[0].value).toBe(6);

    // Check what the changes feed looks like before replication
    const changesBeforeRepl = await client.getChanges(dbName, { include_docs: true });
    console.log('Changes before replication:', JSON.stringify(changesBeforeRepl, null, 2));

    // Test 6: setupReplicate - replicate to target
    // Fauxton passes database names, not full URLs
    const replicationResult = await client.replicate({
      source: dbName,
      target: dbReplicateName,
      create_target: true
    });
    console.log('Replication result:', replicationResult);

    // Test 7: testReplicate - verify target has 4 docs
    const targetInfo = await client.getDatabaseInfo(dbReplicateName);
    console.log('Target database info:', targetInfo);
    console.log('Target doc_count:', targetInfo.doc_count);
    console.log('Expected doc_count:', 4);

    // Check what documents are in the target
    const targetDocs = await client.getAllDocs(dbReplicateName, { include_docs: false });
    console.log('Target documents:', targetDocs);
    console.log('Target document IDs:', targetDocs.rows.map(r => r.id));

    // This is the assertion that Fauxton makes
    expect(targetInfo.doc_count).toBe(4);
  });
});

