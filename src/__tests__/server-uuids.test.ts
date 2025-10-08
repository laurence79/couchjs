import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';

describe('Server - UUID Generation', () => {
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

  describe('GET /_uuids', () => {
    test('should generate a single UUID by default', async () => {
      const result = await client.getUuids();
      
      expect(result.uuids).toBeDefined();
      expect(Array.isArray(result.uuids)).toBe(true);
      expect(result.uuids.length).toBe(1);
      expect(result.uuids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    });

    test('should generate multiple UUIDs when count is specified', async () => {
      const result = await client.getUuids(5);
      
      expect(result.uuids.length).toBe(5);
      
      // All should be valid UUIDs
      result.uuids.forEach(uuid => {
        expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      });
      
      // All should be unique
      const uniqueUuids = new Set(result.uuids);
      expect(uniqueUuids.size).toBe(5);
    });

    test('should respect maximum count limit', async () => {
      const result = await client.getUuids(1000);
      expect(result.uuids.length).toBe(1000);
    });

    test('should cap at maximum when requesting more than limit', async () => {
      const result = await client.getUuids(2000);
      expect(result.uuids.length).toBe(1000); // Should be capped at 1000
    });

    test('should handle count via query parameter', async () => {
      const response = await fetch(`http://localhost:${port}/_uuids?count=3`);
      const result = await response.json();
      
      expect(result.uuids.length).toBe(3);
    });

    test('should reject invalid count values', async () => {
      const response = await fetch(`http://localhost:${port}/_uuids?count=-1`);
      
      expect(response.status).toBe(400);
      const result = await response.json();
      expect(result.error).toBe('bad_request');
    });

    test('should handle zero count as invalid', async () => {
      const response = await fetch(`http://localhost:${port}/_uuids?count=0`);
      
      expect(response.status).toBe(400);
      const result = await response.json();
      expect(result.error).toBe('bad_request');
    });

    test('should handle non-numeric count gracefully', async () => {
      const response = await fetch(`http://localhost:${port}/_uuids?count=abc`);
      const result = await response.json();
      
      // NaN should default to 1
      expect(result.uuids.length).toBe(1);
    });

    test('should be publicly accessible without authentication', async () => {
      // Create a server with auth required
      const authServer = await CouchDBServer.start({
        port: 0,
        auth: {
          admin_party: false,
          require_valid_user: true,
          admins: { 'admin': 'password' }
        }
      });
      const authPort = authServer.getPort();

      try {
        // Should be able to access _uuids without credentials
        const response = await fetch(`http://localhost:${authPort}/_uuids?count=2`);
        expect(response.ok).toBe(true);
        
        const result = await response.json();
        expect(result.uuids.length).toBe(2);
      } finally {
        await authServer[Symbol.asyncDispose]();
      }
    });
  });
});

