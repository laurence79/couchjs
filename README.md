# CouchJS - In-Memory CouchDB Implementation

A TypeScript implementation of the CouchDB protocol for testing purposes. This library provides an in-memory CouchDB server that implements the core REST API endpoints, making it perfect for unit tests, integration tests, and development environments.

## Scope & Limitations

This package is designed for **testing and development scenarios only**. It explicitly excludes:

- **Clustering**: No multi-node support or cluster management
- **Production Features**: No persistence, compaction, or production-grade optimizations


**Perfect for**: Unit tests, integration tests, development environments, CI/CD pipelines
**Not suitable for**: Production workloads, multi-user applications, data persistence

## Installation

```bash
npm install @laurence79/couchdbjs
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
async using server = await CouchDBServer.start(5984) {
  await fetch('http://localhost:5984/_up');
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
// Create and start server with port number
const server = await CouchDBServer.start(5984);

// Or with configuration object
const server = await CouchDBServer.start({
  port: 5984,
  auth: {
    admin_party: false,  // Default: true (all users are admins, for testing)
    require_valid_user: false,  // Default: false
    admins: {
      'admin': 'password'  // Server admin credentials
    },
    authentication_handlers: ['cookie', 'basic', 'default'],
    cookie: {
      secret: 'your-secret',
      timeout: 600  // Session timeout in seconds (default: 600)
    }
  }
});

// Resource management - use Symbol.asyncDispose for cleanup
await server[Symbol.asyncDispose]();

// Utility methods
server.getDatabase(name: string);
server.clearAllDatabases();
server.getDatabaseNames();
server.getPort();
```

### Authentication & Security

The server supports multiple authentication methods compatible with CouchDB:

- **Admin Party Mode** (default): All users have admin privileges - ideal for testing
- **Cookie Authentication**: Session-based authentication via `/_session` endpoint
- **Basic Authentication**: HTTP Basic Auth with username/password
- **Proxy Authentication**: Trust headers from reverse proxy

**Security Features:**
- Per-database security objects (`/_security` endpoint)
- `_users` database for user management
- Role-based access control (admins and members)
- Server admin configuration
- Session management with configurable timeout

See [CouchDB Security Documentation](https://docs.couchdb.org/en/stable/intro/security.html) for details.


## CouchDB API Implementation Status

Based on the [official CouchDB API Reference](https://docs.couchdb.org/en/stable/api/index.html):

| Endpoint | Description | Status |
|----------|-------------|--------|
| **Server** ([docs](https://docs.couchdb.org/en/stable/api/server/index.html)) |
| `/` | Server information | ✅ |
| `/_active_tasks` | Active tasks (replication only) | ✅ Partial |
| `/_all_dbs` | List databases | ✅ |
| `/_dbs_info` | Database info batch | ❌ |
| `/_cluster_setup` | Cluster setup (single-node mode only) | ✅ |
| `/_db_updates` | Database change events | 🚫 |
| `/_global_changes` | Global changes database | 🚫 |
| `/_membership` | Cluster membership (single-node mode only) | ✅ |
| `/_replicate` | Trigger replication | ✅ |
| `/_scheduler/jobs` | Replication jobs | ✅ |
| `/_scheduler/docs` | Replication documents | ✅ |
| `/_node/*` | Node-specific operations | 🚫 |
| `/_uuids` | Generate UUIDs | ✅ |
| `/_up` | Health check | ✅ |
| `/_utils` | Fauxton web UI (see [Using Fauxton](#using-fauxton-web-ui)) | 🚫 |
| `/_session` | Authentication (GET/POST/DELETE) | ✅ |
| **Databases** ([docs](https://docs.couchdb.org/en/stable/api/database/index.html)) |
| `/{db}` | Database CRUD (GET/PUT/DELETE/POST) | ✅ |
| `/{db}/_all_docs` | All documents | ✅ |
| `/{db}/_design_docs` | All design documents | ❌ |
| `/{db}/_local_docs` | All local documents | ❌ |
| `/{db}/_bulk_get` | Bulk get documents | ❌ |
| `/{db}/_bulk_docs` | Bulk operations | ✅ |
| `/{db}/_find` | Mango queries | ❌ |
| `/{db}/_index` | Manage Mango indexes | ❌ |
| `/{db}/_explain` | Explain Mango query plan | ❌ |
| `/{db}/_changes` | Changes feed (all feed types) | ✅ |
| `/{db}/_compact` | Compact database | ❌ |
| `/{db}/_ensure_full_commit` | Ensure commit | ✅ |
| `/{db}/_view_cleanup` | Cleanup views | ❌ |
| `/{db}/_security` | Security settings (GET/PUT) | ✅ |
| `/{db}/_purge` | Purge documents | ❌ |
| `/{db}/_missing_revs` | Find missing revisions | ❌ |
| `/{db}/_revs_diff` | Revision differences (replication protocol) | ✅ |
| `/{db}/_revs_limit` | Revision limit | ❌ |
| `/{db}/_shards` | Shard information | 🚫 |
| **Documents** ([docs](https://docs.couchdb.org/en/stable/api/document/index.html)) |
| `/{db}/{docid}` | Document CRUD (GET/PUT/DELETE/HEAD/COPY) | ✅ |
| `/{db}/{docid}/{attname}` | Attachment operations (GET/PUT/DELETE/HEAD) | ✅ |
| **Design Documents** ([docs](https://docs.couchdb.org/en/stable/api/ddoc/index.html)) |
| `/{db}/_design/{ddoc}` | Design doc CRUD | ✅ |
| `/{db}/_design/{ddoc}/_info` | Design doc info | ❌ |
| `/{db}/_design/{ddoc}/_view/{view}` | Query view | ✅ |
| `/{db}/_design/{ddoc}/_show/{func}` | Show functions | 🚫 |
| `/{db}/_design/{ddoc}/_list/{func}/{view}` | List functions | 🚫 |
| `/{db}/_design/{ddoc}/_update/{func}` | Update handlers | 🚫 |
| `/{db}/_design/{ddoc}/_rewrite/{path}` | URL rewrites | 🚫 |
| `/{db}/_design/{ddoc}/_search/*` | Search (Lucene) | 🚫 |
| `/{db}/_design/{ddoc}/_nouveau/*` | Search (Java-based) | 🚫 |
| **Local Documents** ([docs](https://docs.couchdb.org/en/stable/api/local/index.html)) |
| `/{db}/_local/{docid}` | Local doc CRUD (GET/PUT/DELETE) | ✅ |
| `/{db}/_local_docs` | List all local docs | ❌ |
| **Partitioned Databases** ([docs](https://docs.couchdb.org/en/stable/api/partitioned-dbs/index.html)) |
| `/{db}/_partition/*` | Partitioned database operations | 🚫 |
| **Non-CouchDB Utilities** |
| `/_reset` | Reset server (testing utility) | ✅ |

### Legend
- ✅ **Implemented** - Fully functional
- ✅ **Partial** - Core functionality implemented, some options may be missing
- ❌ **Not Implemented** - Future implementation candidate  
- 🚫 **Out of Scope** - Not planned (clustering, search, enterprise features, etc.)

### 📊 **Implementation Summary**
- **Implemented**: 31 endpoints (includes 1 non-CouchDB utility)
- **Partial**: 1 endpoint (`/_active_tasks` - replication tasks only)
- **Future Candidates**: 11 endpoints (Mango queries, other revision APIs, compaction, utilities)
- **Out of Scope**: 13+ endpoints (Clustering, search, admin, partitions, rewrite/show/list functions)
- **Core Functionality**: ✅ Document CRUD, Database management, Views & map/reduce, Changes feed (all types), **Optimized replication with `_revs_diff`**, Attachments, Local documents, Conflict resolution, **Authentication & Security**
- **Focus**: Testing and development scenarios with comprehensive CouchDB protocol coverage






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

# Launch Fauxton UI (auto-opens browser)
npm run fauxton
```

### Development vs Production

- **`npm run dev`**: Starts the server with file watching - automatically restarts when source files change (uses `tsx watch`)
- **`npm start`**: Starts the server without file watching - suitable for production use (uses `tsx`)
- **`npm run build`**: Compiles TypeScript to JavaScript in the `dist/` directory

### CLI Entry Point

The package includes a CLI entry point that starts a CouchDB server:

```bash
# After installing the package
npx couchjs

# Or with custom port
PORT=3000 npx couchjs
```

The CLI provides:
- Graceful shutdown on SIGINT/SIGTERM
- Configurable port via `PORT` environment variable (default: 5984)
- Proper error handling and logging

## Using Fauxton Web UI

While CouchJS doesn't bundle the Fauxton web UI (to keep the package lightweight), you can easily use the standalone Fauxton interface to manage your database visually.

### Quick Start with Fauxton

1. **Start your CouchJS server:**
   ```bash
   npx couchjs
   # or
   npm start
   ```

2. **In a separate terminal, run Fauxton:**
   ```bash
   npx fauxton
   # or use the npm script (auto-opens browser)
   npm run fauxton
   ```

3. **Access Fauxton in your browser:**
   - Open http://localhost:8000
   - Fauxton will automatically connect to http://localhost:5984

### Custom Configuration

If your server runs on a different port:

```bash
# Start your server on a custom port
PORT=3000 npx couchjs

# Point Fauxton to it
npx fauxton --couchdb http://localhost:3000
```

### What You Can Do with Fauxton

- Browse and manage databases
- Create, read, update, and delete documents
- Query views and design documents
- Monitor replication tasks
- Manage database security settings
- Execute Mango queries (if implemented)

**Note:** Some advanced Fauxton features may require CouchDB APIs not yet implemented in CouchJS. See the [API Implementation Status](#couchdb-api-implementation-status) section for details.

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
