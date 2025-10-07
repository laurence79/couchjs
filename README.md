# CouchJS - In-Memory CouchDB Implementation

A TypeScript implementation of the CouchDB protocol for testing purposes. This library provides an in-memory CouchDB server that implements the core REST API endpoints, making it perfect for unit tests, integration tests, and development environments.

## Scope & Limitations

This package is designed for **testing and development scenarios only**. It explicitly excludes:

- **Clustering**: No multi-node support or cluster management
- **Enterprise Features**: No advanced security, user management, or administrative APIs  
- **Production Features**: No persistence, compaction, or production-grade optimizations
- **File Storage**: Full attachment support (binary files, inline and standalone)

**Perfect for**: Unit tests, integration tests, development environments, CI/CD pipelines
**Not suitable for**: Production workloads, multi-user applications, data persistence

## Features

- **Full CouchDB REST API**: Implements all major CouchDB endpoints
- **In-Memory Storage**: Fast, ephemeral storage perfect for testing
- **TypeScript Support**: Fully typed with comprehensive type definitions
- **Document CRUD Operations**: Create, read, update, and delete documents
- **Bulk Operations**: Efficient bulk document operations
- **Database Management**: Create, delete, and list databases
- **Query Support**: Basic querying with filtering and pagination
- **Real-time Changes Feed**: Streaming updates with proper connection cleanup
- **Design Documents & Views**: Full map/reduce with advanced query options (group, group_level, stale, update_seq, docid filtering)
- **Replication**: Full replication support including local-to-local, local-to-remote, remote-to-local, and remote-to-remote scenarios
- **Continuous Replication**: Configurable continuous replication with proper sequence tracking
- **Attachments**: Full attachment support including binary files, inline and standalone attachments, HTTP Range requests
- **Resource Management**: Proper cleanup with `Symbol.asyncDispose`
- **Testing Utilities**: Helper classes and utilities for test setup
- **HTTP Client**: Built-in client for easy interaction

## Installation

```bash
npm install
npm run build
```

## Module Support

This package supports both ESM and CommonJS modules:

### ESM (ES Modules)
```typescript
import { CouchDBServer, CouchDBClient } from 'couchjs';
```

### CommonJS
```javascript
const { CouchDBServer, CouchDBClient } = require('couchjs');
```

The package automatically provides the correct module format based on your environment.

## Quick Start

### Basic Server Usage

```typescript
import { CouchDBServer, CouchDBClient } from 'couchjs';

// Start the server
const server = await CouchDBServer.start(5984);

// Create a client
const client = new CouchDBClient('http://localhost:5984');

// Create a database
await client.createDatabase('mydb');

// Create a document
const doc = { name: 'John Doe', email: 'john@example.com' };
const result = await client.createDocument('mydb', doc);

// Get the document
const retrieved = await client.getDocument('mydb', result.id!);
console.log(retrieved);

// Check if document exists (HEAD request)
const headResponse = await client.headDocument('mydb', result.id!);
console.log('Document exists:', headResponse.status === 200);
console.log('ETag:', headResponse.headers.get('etag'));

// Copy document to new ID
const copyResult = await client.copyDocument('mydb', result.id!, 'new-doc-id');
console.log('Copied document:', copyResult);

// Get changes feed
const changes = await client.getChanges('mydb', { include_docs: true });
console.log('Recent changes:', changes.results);

// Get changes since a specific sequence
const newChanges = await client.getChanges('mydb', { since: changes.last_seq });
console.log('New changes:', newChanges.results);

// Create a design document with views
const designDoc = {
  _id: '_design/users',
  language: 'javascript',
  views: {
    by_name: {
      map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
    },
    by_age: {
      map: 'function(doc) { if (doc.age) emit(doc.age, doc.name); }'
    },
    count_by_city: {
      map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
      reduce: 'function(keys, values) { return sum(values); }'
    }
  }
};

await client.createDesignDocument('mydb', designDoc);

// Query views
const usersByName = await client.queryView('mydb', 'users', 'by_name');
console.log('Users by name:', usersByName.rows);

const cityCounts = await client.queryView('mydb', 'users', 'count_by_city');
console.log('City counts:', cityCounts.rows);

// Advanced view queries
const groupedCounts = await client.queryView('mydb', 'users', 'count_by_city', {
  group: true  // Group by key for aggregation
});

const stateCounts = await client.queryView('mydb', 'users', 'by_location', {
  group_level: 1  // Group by first element of array key
});

const recentChanges = await client.queryView('mydb', 'users', 'by_name', {
  update_seq: true,  // Include update sequence
  stale: 'ok'        // Use cached results if available
});

// Replication example
const replicationResult = await client.replicate({
  source: 'http://localhost:5984/mydb',
  target: 'http://localhost:5984/backup',
  continuous: true,
  checkpoint_interval: 5000
});
console.log('Replication started:', replicationResult.session_id);

// Monitor active replication tasks
const activeTasks = await client.getActiveTasks();
console.log('Active replications:', activeTasks);

// Stop the server
await server[Symbol.asyncDispose]();
```

### Resource Management

```typescript
import { CouchDBServer, CouchDBClient } from 'couchjs';

const server = await CouchDBServer.start(5984);

try {
  const client = new CouchDBClient('http://localhost:5984');
  await client.createDatabase('testdb');
  await client.createDocument('testdb', { name: 'Test Document' });
  
  // Your application logic here
} finally {
  // Proper async cleanup using Symbol.asyncDispose
  await server[Symbol.asyncDispose]();
}
```

### Quick Reset for Testing

```typescript
// Reset all databases without recreating the server
const response = await fetch('http://localhost:5984/_reset', { method: 'POST' });
const result = await response.json();
console.log(result.message); // "Server reset successfully"
```

## API Reference

### CouchDBServer

Main server class that implements the CouchDB HTTP API.

```typescript
// Create and start server in one call
const server = await CouchDBServer.start(port: number = 5984);

// Resource management - use Symbol.asyncDispose for cleanup
await server[Symbol.asyncDispose]();

// Utility methods
server.getDatabase(name: string);
server.clearAllDatabases();
server.getDatabaseNames();
server.getPort();
```

### CouchDBClient

HTTP client for interacting with the CouchDB server.

```typescript
const client = new CouchDBClient(baseUrl: string = 'http://localhost:5984');

// Database operations
await client.createDatabase(name: string);
await client.getDatabaseInfo(name: string);
await client.deleteDatabase(name: string);
await client.getAllDatabases();

// Document operations
await client.createDocument(dbName: string, doc: CouchDocument);
await client.getDocument(dbName: string, docId: string);
await client.updateDocument(dbName: string, docId: string, doc: CouchDocument, rev?: string);
await client.deleteDocument(dbName: string, docId: string, rev?: string);

// Bulk operations
await client.bulkDocs(dbName: string, docs: CouchDocument[]);

// Query operations
await client.getAllDocs(dbName: string, options?: QueryOptions);

// Replication operations
await client.replicate(options: ReplicationOptions);
await client.getActiveTasks();
await client.getReplicatorDocs();
await client.createReplicatorDoc(doc: any);
await client.getReplicatorDoc(docId: string);
await client.updateReplicatorDoc(docId: string, doc: any, rev?: string);
await client.deleteReplicatorDoc(docId: string, rev: string);
await client.cancelReplication(docId: string, rev: string);
await client.getSchedulerJobs();
await client.getSchedulerDocs();

// Local document operations
await client.getLocalDocument(dbName: string, docId: string);
await client.createOrUpdateLocalDocument(dbName: string, docId: string, doc: any, rev?: string);
await client.deleteLocalDocument(dbName: string, docId: string, rev: string);
```

### InMemoryDatabase

Direct access to database instances for advanced usage.

```typescript
const server = await CouchDBServer.start(5984);

const db = server.getDatabase('mydb');
if (db) {
  // Direct database operations
  db.createDocument({ name: 'Test' });
  db.getAllDocuments();
  db.clear();
}

// Cleanup
await server[Symbol.asyncDispose]();
```

## CouchDB API Implementation Status

| Endpoint | Method | Description | Status |
|----------|--------|-------------|--------|
| **Server APIs** |
| `/` | GET | Server information | ✅ |
| `/_all_dbs` | GET | List all databases | ✅ |
| **Database APIs** |
| `/{db}` | PUT | Create database | ✅ |
| `/{db}` | GET | Database information | ✅ |
| `/{db}` | DELETE | Delete database | ✅ |
| `/{db}` | POST | Create document | ✅ |
| **Document APIs** |
| `/{db}/{docid}` | GET | Get document | ✅ |
| `/{db}/{docid}` | PUT | Create/update document | ✅ |
| `/{db}/{docid}` | DELETE | Delete document | ✅ |
| `/{db}/{docid}` | HEAD | Check if document exists | ✅ |
| `/{db}/{docid}` | COPY | Copy document | ✅ |
| **Query APIs** |
| `/{db}/_all_docs` | GET | Get all documents | ✅ |
| `/{db}/_bulk_docs` | POST | Bulk document operations | ✅ |
| **Changes Feed APIs** |
| `/{db}/_changes` | GET | Retrieve document changes | ✅ |
| **Design Document & View APIs** |
| `/{db}/_design/{ddoc}` | GET | Get design document | ✅ |
| `/{db}/_design/{ddoc}` | PUT | Create/update design document | ✅ |
| `/{db}/_design/{ddoc}` | DELETE | Delete design document | ✅ |
| `/{db}/_design/{ddoc}/_view/{view}` | GET | Query view | ✅ |
| **Replication APIs** |
| `/_replicate` | POST | Trigger replication | ✅ |
| `/_active_tasks` | GET | List active replication tasks | ✅ |
| `/_replicate/{taskId}/stop` | POST | Stop replication task | ✅ |
| `/_replicator` | GET | List replicator documents | ✅ |
| `/_replicator` | POST | Create replicator document | ✅ |
| `/_replicator/{docid}` | GET | Get replicator document | ✅ |
| `/_replicator/{docid}` | PUT | Update replicator document | ✅ |
| `/_replicator/{docid}` | DELETE | Delete replicator document | ✅ |
| `/_scheduler/jobs` | GET | Retrieve replication jobs | ✅ |
| `/_scheduler/docs` | GET | Retrieve replication documents | ✅ |
| **Local Documents** |
| `/{db}/_local/{docid}` | GET | Get local document | ✅ |
| `/{db}/_local/{docid}` | PUT | Create/update local document | ✅ |
| `/{db}/_local/{docid}` | DELETE | Delete local document | ✅ |
| **Attachments** |
| `/{db}/{docid}/{attname}` | GET | Get attachment | ✅ |
| `/{db}/{docid}/{attname}` | PUT | Upload attachment | ✅ |
| `/{db}/{docid}/{attname}` | DELETE | Delete attachment | ✅ |
| `/{db}/{docid}/{attname}` | HEAD | Get attachment metadata | ✅ |
| **Database Maintenance** |
| `/{db}/_compact` | POST | Compact database | ❌ |
| `/{db}/_ensure_full_commit` | POST | Ensure full commit | ✅ |
| **Security & Authentication** |
| `/{db}/_security` | GET | Get security settings | 🚫 |
| `/{db}/_security` | PUT | Update security settings | 🚫 |
| `/_users/{userdoc}` | GET | Get user document | 🚫 |
| `/_users/{userdoc}` | PUT | Create/update user document | 🚫 |
| `/_users/{userdoc}` | DELETE | Delete user document | 🚫 |
| `/_session` | GET | Get session information | 🚫 |
| `/_session` | POST | Create session | 🚫 |
| `/_session` | DELETE | Delete session | 🚫 |
| **Clustering & Administration** |
| `/_membership` | GET | Retrieve cluster membership | 🚫 |
| `/_node/{node-name}/_config` | GET | Get configuration | 🚫 |
| `/_node/{node-name}/_config/{section}/{key}` | PUT | Update configuration | 🚫 |
| `/_node/{node-name}/_config/{section}/{key}` | DELETE | Delete configuration | 🚫 |
| `/_log` | GET | Retrieve server logs | 🚫 |
| `/_stats` | GET | Retrieve server statistics | 🚫 |
| `/_up` | GET | Check if server is up | ❌ |
| **Partitioned Databases** |
| `/{db}/_partition/{partition_id}` | GET | Get partition information | 🚫 |
| `/{db}/_partition/{partition_id}/_all_docs` | GET | Get all docs in partition | 🚫 |
| `/{db}/_partition/{partition_id}/_design/{ddoc}/_view/{view}` | GET | Get partitioned view | 🚫 |
| **Utility APIs (Non-CouchDB)** |
| `/_reset` | POST | Reset server (clear all databases) | ✅ |

### Legend
- ✅ **Implemented** - Fully functional
- ❌ **Not Implemented** - Future candidate
- 🚫 **Out of Scope** - Not planned (clustering, enterprise features, etc.)

### 📊 **Implementation Summary**
- **Total CouchDB APIs**: ~50+ endpoints
- **Implemented**: 38 endpoints (76%) - 37 CouchDB + 1 utility
- **Not Implemented**: 2 endpoints (4%) - Future candidates
- **Out of Scope**: 10+ endpoints (20%) - Clustering, Enterprise features, Administration, Security
- **Core Functionality**: ✅ Document CRUD, Database management, Basic queries, Changes feed, Design documents, Advanced views, **Full Replication System**, **Local Documents**, **Attachments**, **Protocol Compliance**, **Document HEAD/COPY**, Server reset
- **Focus**: Testing and development scenarios with comprehensive replication and attachment support

### 🔄 **Replication Features**

Our replication implementation supports all major CouchDB replication scenarios:

#### **Replication Types**
- **Local-to-Local**: Same server, different databases
- **Local-to-Remote**: Push replication to external servers
- **Remote-to-Local**: Pull replication from external servers  
- **Remote-to-Remote**: Cross-server replication (unique to our implementation)

#### **Replication Modes**
- **One-time**: Single replication operation
- **Continuous**: Ongoing replication with configurable checkpoint intervals
- **Configurable**: Batch size, checkpoint intervals, create target options

#### **Replication Management**
- **Active Monitoring**: `GET /_active_tasks` shows running replications
- **Task Control**: `POST /_replicate/:taskId/stop` to stop continuous replications
- **Sequence Tracking**: Proper last_seq tracking for efficient resumption
- **Conflict Handling**: Automatic conflict detection and resolution

#### **Complete Replication Features**
- **`_replicator` Database**: ✅ Full CRUD operations for persistent replication documents
- **Replication Checkpoints**: ✅ Stored in `_local` documents for resumable replication
- **`_scheduler` Endpoints**: ✅ `/_scheduler/jobs` and `/_scheduler/docs` for monitoring
- **Persistent Replication**: ✅ Replications survive server restarts via `_replicator` database
- **Replication Cancellation**: ✅ Cancel replications by updating documents with `cancel: true`
- **Protocol Compliance**: ✅ `POST /{db}/_ensure_full_commit` for full CouchDB replication protocol compatibility

#### **Replication API Examples**

**Persistent Replication via `_replicator` Database:**
```typescript
// Create a persistent replication document
const replicatorDoc = {
  source: 'http://localhost:5984/source_db',
  target: 'http://localhost:5984/target_db',
  continuous: true,
  checkpoint_interval: 5000
};

const result = await client.createReplicatorDoc(replicatorDoc);
console.log('Replication started:', result.id);

// Monitor replication jobs
const jobs = await client.getSchedulerJobs();
console.log('Active jobs:', jobs.jobs);

// Monitor replication documents
const docs = await client.getSchedulerDocs();
console.log('Replication documents:', docs.docs);

// Cancel a replication
await client.cancelReplication(result.id, result.rev);
```

**Replication Checkpoints:**
```typescript
// Checkpoints are automatically stored as _local documents
// They allow replication to resume from the last successful point
// Format: replication-checkpoint-{sourceHash}-{targetHash}
```

**Scheduler Monitoring:**
```typescript
// Get detailed job information
const jobs = await client.getSchedulerJobs();
jobs.jobs.forEach(job => {
  console.log(`Job ${job.id}: ${job.status}`);
  console.log(`  Source: ${job.source}`);
  console.log(`  Target: ${job.target}`);
  console.log(`  Docs read: ${job.info.docs_read}`);
  console.log(`  Docs written: ${job.info.docs_written}`);
});

// Get document-based replication status
const docs = await client.getSchedulerDocs();
docs.docs.forEach(doc => {
  console.log(`Document ${doc.doc_id}: ${doc.status}`);
  if (doc.error) {
    console.log(`  Error: ${doc.error}`);
  }
});
```

### 📄 **Local Documents**

Local documents are special documents that are not replicated and are stored locally on each database instance. They're commonly used for configuration, checkpoints, and other local-only data.

```typescript
// Create a local document
const config = {
  type: 'database_config',
  settings: {
    auto_compact: true,
    checkpoint_interval: 5000
  }
};

const result = await client.createOrUpdateLocalDocument('mydb', 'config', config);
console.log('Local document created:', result.id);

// Get a local document
const retrieved = await client.getLocalDocument('mydb', 'config');
console.log('Config:', retrieved.settings);

// Update a local document
const updated = await client.createOrUpdateLocalDocument('mydb', 'config', {
  ...retrieved,
  settings: { ...retrieved.settings, auto_compact: false }
}, retrieved._rev);

// Delete a local document
await client.deleteLocalDocument('mydb', 'config', updated.rev);
```

**Local Document Features:**
- **Not Replicated**: Local documents are never replicated between databases
- **Local Storage**: Perfect for configuration, checkpoints, and temporary data
- **Standard CRUD**: Full create, read, update, delete operations
- **Revision Control**: Standard CouchDB revision system applies

## Testing

```bash
npm test
```

The test suite includes:
- Database operations tests
- Document CRUD tests
- Bulk operations tests
- Server integration tests
- Test utility tests

## Testing

The test suite demonstrates all functionality and serves as comprehensive usage examples:
- Basic server operations
- Document CRUD operations
- Bulk operations
- Query examples
- Reset functionality

## Development

```bash
# Build the project
npm run build

# Start server in development mode (with file watching)
npm run dev

# Start server in production mode
npm start

# Run tests
npm test
```

### Development vs Production

- **`npm run dev`**: Starts the server with file watching - automatically restarts when source files change (uses `tsx watch`)
- **`npm start`**: Starts the server without file watching - suitable for production use (uses `tsx`)
- **`npm run build`**: Compiles TypeScript to JavaScript in the `dist/` directory

### CLI Entry Point

The package includes a CLI entry point (`src/cli.ts`) that starts a CouchDB server:

```bash
# Direct execution
npx tsx src/cli.ts

# Or with custom port
PORT=3000 npx tsx src/cli.ts
```

The CLI provides:
- Graceful shutdown on SIGINT/SIGTERM
- Configurable port via `PORT` environment variable
- Proper error handling and logging

## Type Definitions

The library includes comprehensive TypeScript definitions for:
- `CouchDocument` - Document structure
- `CouchResponse` - API response format
- `CouchBulkResponse` - Bulk operation response
- `CouchViewResponse` - Query response format
- `QueryOptions` - Query parameters
- And more...

## License

MIT
