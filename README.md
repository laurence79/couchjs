# CouchJS - In-Memory CouchDB Implementation

A TypeScript implementation of the CouchDB protocol for testing purposes. This library provides an in-memory CouchDB server that implements the core REST API endpoints, making it perfect for unit tests, integration tests, and development environments.

## Scope & Limitations

This package is designed for **testing and development scenarios only**. It explicitly excludes:

- **Clustering**: No multi-node support or cluster management
- **Enterprise Features**: No advanced security, user management, or administrative APIs  
- **Production Features**: No persistence, compaction, or production-grade optimizations
- **File Storage**: No attachment support (documents only)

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
const server = new CouchDBServer(5984);
await server.start();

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

// Stop the server
await server.stop();
```

### Resource Management

```typescript
import { CouchDBServer, CouchDBClient } from 'couchjs';

const server = new CouchDBServer(5984);
await server.start();

try {
  const client = new CouchDBClient('http://localhost:5984');
  await client.createDatabase('testdb');
  await client.createDocument('testdb', { name: 'Test Document' });
  
  // Your application logic here
} finally {
  // Proper async cleanup
  await server.stop();
  
  // Or for async using statements (when available)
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
const server = new CouchDBServer(port: number = 5984);
await server.start();
await server.stop();

// Resource management
await server.stop(); // Manual cleanup
await server[Symbol.asyncDispose](); // For async using statements

// Utility methods
server.getDatabase(name: string);
server.clearAllDatabases();
server.getDatabaseNames();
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
```

### InMemoryDatabase

Direct access to database instances for advanced usage.

```typescript
const server = new CouchDBServer(5984);
await server.start();

const db = server.getDatabase('mydb');
if (db) {
  // Direct database operations
  db.createDocument({ name: 'Test' });
  db.getAllDocuments();
  db.clear();
}
```

## CouchDB API Implementation Status

### ✅ **Implemented APIs**

#### Server APIs
- `GET /` - Server information ✅
- `GET /_all_dbs` - List all databases ✅

#### Database APIs
- `PUT /{db}` - Create database ✅
- `GET /{db}` - Database information ✅
- `DELETE /{db}` - Delete database ✅
- `POST /{db}` - Create document ✅

#### Document APIs
- `GET /{db}/{docid}` - Get document ✅
- `PUT /{db}/{docid}` - Create/update document ✅
- `DELETE /{db}/{docid}` - Delete document ✅

#### Query APIs
- `GET /{db}/_all_docs` - Get all documents ✅
- `POST /{db}/_bulk_docs` - Bulk document operations ✅

#### Changes Feed APIs
- `GET /{db}/_changes` - Retrieve document changes ✅
  - **Feed Types**: `normal`, `longpoll`, `continuous`, `eventsource` ✅
  - **Options**: `include_docs`, `since`, `limit`, `descending`, `timeout`, `heartbeat` ✅
  - **Filtering**: `doc_ids`, `filter`, `conflicts`, `style` ✅

#### Design Document & View APIs
- `GET /{db}/_design/{ddoc}` - Get design document ✅
- `PUT /{db}/_design/{ddoc}` - Create/update design document ✅
- `DELETE /{db}/_design/{ddoc}` - Delete design document ✅
- `GET /{db}/_design/{ddoc}/_view/{view}` - Query view with full CouchDB API support ✅
  - **Query Options**: `key`, `keys`, `startkey`, `endkey`, `startkey_docid`, `endkey_docid` ✅
  - **Pagination**: `limit`, `skip`, `descending` ✅
  - **Aggregation**: `group`, `group_level`, `reduce` ✅
  - **Performance**: `stale`, `update_seq` ✅
  - **Documents**: `include_docs` ✅

#### Utility APIs (Non-CouchDB)
- `POST /_reset` - Reset server (clear all databases) ✅

### 🚫 **Out of Scope (Clustering & Enterprise Features)**

These APIs are explicitly **not implemented** and are out of scope for this testing-focused package:

#### Clustering & Membership
- `GET /_membership` - Retrieve cluster membership
- `GET /_scheduler/jobs` - Retrieve replication jobs  
- `GET /_scheduler/docs` - Retrieve replication documents

#### Configuration & Administration
- `GET /_node/{node-name}/_config` - Get configuration
- `PUT /_node/{node-name}/_config/{section}/{key}` - Update configuration
- `DELETE /_node/{node-name}/_config/{section}/{key}` - Delete configuration

#### Advanced Design Document Features
- Show functions, list functions, filter functions, update handlers
- Validate document update functions
- Rewrite rules and URL routing

#### Server Administration
- `GET /_active_tasks` - List active tasks
- `GET /_log` - Retrieve server logs
- `GET /_stats` - Retrieve server statistics

#### Partitioned Databases
- `GET /{db}/_partition/{partition_id}` - Get partition information
- `GET /{db}/_partition/{partition_id}/_all_docs` - Get all docs in partition
- `GET /{db}/_partition/{partition_id}/_design/{ddoc}/_view/{view}` - Get partitioned view

### 🔮 **Future Implementation Candidates**

These APIs might be implemented in future versions:

#### Core Database Features
- `POST /{db}/_compact` - Compact database
- `POST /{db}/_ensure_full_commit` - Ensure full commit
- `HEAD /{db}/{docid}` - Check if document exists
- `COPY /{db}/{docid}` - Copy document

#### Replication
- `POST /_replicate` - Trigger replication


#### Local Documents
- `GET /{db}/_local/{docid}` - Get local document
- `PUT /{db}/_local/{docid}` - Create/update local document
- `DELETE /{db}/_local/{docid}` - Delete local document

#### Attachments
- `GET /{db}/{docid}/{attname}` - Get attachment
- `PUT /{db}/{docid}/{attname}` - Upload attachment
- `DELETE /{db}/{docid}/{attname}` - Delete attachment

#### Security & Authentication
- `GET /{db}/_security` - Get security settings
- `PUT /{db}/_security` - Update security settings
- `GET /_users/{userdoc}` - Get user document
- `PUT /_users/{userdoc}` - Create/update user document
- `DELETE /_users/{userdoc}` - Delete user document
- `GET /_session` - Get session information
- `POST /_session` - Create session
- `DELETE /_session` - Delete session

#### Server Health
- `GET /_up` - Check if server is up

### 📊 **Implementation Summary**
- **Total CouchDB APIs**: ~50+ endpoints
- **Implemented**: 17 endpoints (34%) - 16 CouchDB + 1 utility
- **Out of Scope**: 15+ endpoints (30%) - Clustering, Enterprise features, Administration, Advanced design document features
- **Future Candidates**: 18+ endpoints (36%) - Replication, Attachments, Security, etc.
- **Core Functionality**: ✅ Document CRUD, Database management, Basic queries, Changes feed, Design documents, Advanced views, Server reset
- **Focus**: Testing and development scenarios, including replication support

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

# Watch mode for development
npm run dev

# Run tests
npm test

# Start the server
npm start
```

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
