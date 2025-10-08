import { CouchDBServer } from '../server.js';
import { CouchDBClient } from '../client.js';
import { SecurityObject, UserDocument } from '../security.js';

describe('Security', () => {
  describe('Admin Party Mode (default)', () => {
    let server: CouchDBServer;
    let client: CouchDBClient;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start(0); // Default: admin party mode
      port = server.getPort();
      client = new CouchDBClient(`http://localhost:${port}`);
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should allow unauthenticated access to create database', async () => {
      await client.createDatabase('testdb');
      const dbs = await client.listDatabases();
      expect(dbs).toContain('testdb');
    });

    test('should report user as admin in session', async () => {
      const session = await client.getSession();
      expect(session.userCtx.roles).toContain('_admin');
    });

    test('should allow access to _security endpoint', async () => {
      await client.createDatabase('testdb');
      const security = await client.getSecurity('testdb');
      expect(security).toEqual({
        admins: { names: [], roles: [] },
        members: { names: [], roles: [] }
      });
    });
  });

  describe('Database Security Object', () => {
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

    test('should get default security object', async () => {
      const security = await client.getSecurity('testdb');
      expect(security).toEqual({
        admins: { names: [], roles: [] },
        members: { names: [], roles: [] }
      });
    });

    test('should update security object', async () => {
      const newSecurity: SecurityObject = {
        admins: {
          names: ['admin1'],
          roles: ['admin-role']
        },
        members: {
          names: ['user1'],
          roles: ['user-role']
        }
      };

      await client.setSecurity('testdb', newSecurity);
      const security = await client.getSecurity('testdb');
      expect(security).toEqual(newSecurity);
    });

    test('should validate security object structure', async () => {
      const invalidSecurity: any = {
        admins: { names: 'not-an-array' }
      };

      const result = await client.setSecurity('testdb', invalidSecurity);
      expect(result.ok).toBe(true); // Should normalize the input
      
      const security = await client.getSecurity('testdb');
      expect(security.admins.names).toEqual([]);
    });

    test('should return 404 for non-existent database', async () => {
      try {
        await client.getSecurity('nonexistent');
        fail('Should have thrown');
      } catch (error: any) {
        expect(error.message).toContain('404');
      }
    });
  });

  describe('Session Authentication', () => {
    let server: CouchDBServer;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start({
        port: 0,
        auth: {
          admin_party: false,
          require_valid_user: false,
          admins: {
            'admin': 'adminpass'
          }
        }
      });
      port = server.getPort();
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should login with server admin credentials', async () => {
      const response = await fetch(`http://localhost:${port}/_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'admin', password: 'adminpass' })
      });

      expect(response.ok).toBe(true);
      const data = await response.json();
      expect(data.ok).toBe(true);
      expect(data.userCtx.name).toBe('admin');
      expect(data.userCtx.roles).toContain('_admin');

      const cookies = response.headers.get('set-cookie');
      expect(cookies).toContain('AuthSession=');
    });

    test('should reject invalid credentials', async () => {
      const response = await fetch(`http://localhost:${port}/_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'admin', password: 'wrongpass' })
      });

      expect(response.status).toBe(401);
      const data = await response.json();
      expect(data.error).toBe('unauthorized');
    });

    test('should get session info', async () => {
      const response = await fetch(`http://localhost:${port}/_session`);
      const data = await response.json();
      
      expect(data.ok).toBe(true);
      expect(data.userCtx).toBeDefined();
      expect(data.info.authentication_handlers).toContain('cookie');
    });

    test('should logout', async () => {
      // Login first
      const loginResponse = await fetch(`http://localhost:${port}/_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'admin', password: 'adminpass' })
      });

      const cookies = loginResponse.headers.get('set-cookie');
      
      // Logout
      const logoutResponse = await fetch(`http://localhost:${port}/_session`, {
        method: 'DELETE',
        headers: { 'Cookie': cookies || '' }
      });

      expect(logoutResponse.ok).toBe(true);
      const data = await logoutResponse.json();
      expect(data.ok).toBe(true);

      const logoutCookies = logoutResponse.headers.get('set-cookie');
      expect(logoutCookies).toContain('Max-Age=0');
    });
  });

  describe('Basic Authentication', () => {
    let server: CouchDBServer;
    let client: CouchDBClient;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start({
        port: 0,
        auth: {
          admin_party: false,
          authentication_handlers: ['basic', 'default'],
          admins: {
            'admin': 'adminpass'
          }
        }
      });
      port = server.getPort();
      client = new CouchDBClient(`http://localhost:${port}`);
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should authenticate with Basic Auth', async () => {
      const credentials = Buffer.from('admin:adminpass').toString('base64');
      const response = await fetch(`http://localhost:${port}/_session`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });

      const data = await response.json();
      expect(data.userCtx.name).toBe('admin');
      expect(data.userCtx.roles).toContain('_admin');
    });

    test('should reject invalid Basic Auth', async () => {
      const credentials = Buffer.from('admin:wrongpass').toString('base64');
      const response = await fetch(`http://localhost:${port}/_session`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });

      const data = await response.json();
      expect(data.userCtx.name).toBeNull();
      expect(data.userCtx.roles).toEqual([]);
    });
  });

  describe('User Database Authentication', () => {
    let server: CouchDBServer;
    let client: CouchDBClient;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start({
        port: 0,
        auth: {
          admin_party: false,
          authentication_handlers: ['basic', 'cookie', 'default'],
          admins: {
            'admin': 'adminpass'
          }
        }
      });
      port = server.getPort();
      client = new CouchDBClient(`http://localhost:${port}`);

      // Create a user in _users database using admin credentials
      const userDoc: UserDocument = {
        _id: 'org.couchdb.user:testuser',
        name: 'testuser',
        password: 'testpass',
        password_scheme: 'simple',
        roles: ['user'],
        type: 'user'
      };

      const credentials = Buffer.from('admin:adminpass').toString('base64');
      await fetch(`http://localhost:${port}/_users/org.couchdb.user:testuser`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${credentials}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(userDoc)
      });
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should authenticate user from _users database', async () => {
      const response = await fetch(`http://localhost:${port}/_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'testuser', password: 'testpass' })
      });

      expect(response.ok).toBe(true);
      const data = await response.json();
      expect(data.userCtx.name).toBe('testuser');
      expect(data.userCtx.roles).toContain('user');
      expect(data.userCtx.roles).not.toContain('_admin');
    });

    test('should authenticate user with Basic Auth', async () => {
      const credentials = Buffer.from('testuser:testpass').toString('base64');
      const response = await fetch(`http://localhost:${port}/_session`, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });

      const data = await response.json();
      expect(data.userCtx.name).toBe('testuser');
      expect(data.userCtx.roles).toContain('user');
    });
  });

  describe('_users Database', () => {
    let server: CouchDBServer;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start(0);
      port = server.getPort();
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should automatically create _users database', async () => {
      const client = new CouchDBClient(`http://localhost:${port}`);
      const dbs = await client.listDatabases();
      expect(dbs).toContain('_users');
    });

    test('should be able to store user documents', async () => {
      const client = new CouchDBClient(`http://localhost:${port}`);
      
      const userDoc: UserDocument = {
        _id: 'org.couchdb.user:newuser',
        name: 'newuser',
        password: 'newpass',
        password_scheme: 'simple',
        roles: [],
        type: 'user'
      };

      const result = await client.createDocument('_users', userDoc, 'org.couchdb.user:newuser');
      expect(result.ok).toBe(true);

      const retrieved = await client.getDocument('_users', 'org.couchdb.user:newuser');
      expect(retrieved.name).toBe('newuser');
      expect(retrieved.type).toBe('user');
    });
  });

  describe('RBAC - Role-Based Access Control', () => {
    let server: CouchDBServer;
    let port: number;

    beforeEach(async () => {
      server = await CouchDBServer.start({
        port: 0,
        auth: {
          admin_party: false,
          require_valid_user: false,
          admins: {
            'serveradmin': 'adminpass'
          }
        }
      });
      port = server.getPort();

      // Create users with different roles
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create a regular user
      const user1: UserDocument = {
        _id: 'org.couchdb.user:user1',
        name: 'user1',
        password: 'pass1',
        password_scheme: 'simple',
        roles: [],
        type: 'user'
      };
      
      // Create a user with a specific role
      const user2: UserDocument = {
        _id: 'org.couchdb.user:user2',
        name: 'user2',
        password: 'pass2',
        password_scheme: 'simple',
        roles: ['editor'],
        type: 'user'
      };

      await fetch(`http://localhost:${port}/_users/org.couchdb.user:user1`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(user1)
      });

      await fetch(`http://localhost:${port}/_users/org.couchdb.user:user2`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(user2)
      });
    });

    afterEach(async () => {
      await server[Symbol.asyncDispose]();
    });

    test('should allow server admin to create database', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      const response = await fetch(`http://localhost:${port}/securedb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      expect(response.ok).toBe(true);
    });

    test('should deny read access to database with members restriction', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/restricteddb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - only user2 can access
      const security: SecurityObject = {
        admins: { names: [], roles: [] },
        members: { names: ['user2'], roles: [] }
      };

      await fetch(`http://localhost:${port}/restricteddb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Try to access as user1 (should be denied)
      const user1Creds = Buffer.from('user1:pass1').toString('base64');
      const response = await fetch(`http://localhost:${port}/restricteddb`, {
        headers: { 'Authorization': `Basic ${user1Creds}` }
      });

      expect(response.status).toBe(403);
      const data = await response.json();
      expect(data.error).toBe('forbidden');
    });

    test('should allow read access to database member by name', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/memberdb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - only user2 can access
      const security: SecurityObject = {
        admins: { names: [], roles: [] },
        members: { names: ['user2'], roles: [] }
      };

      await fetch(`http://localhost:${port}/memberdb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Access as user2 (should succeed)
      const user2Creds = Buffer.from('user2:pass2').toString('base64');
      const response = await fetch(`http://localhost:${port}/memberdb`, {
        headers: { 'Authorization': `Basic ${user2Creds}` }
      });

      expect(response.ok).toBe(true);
    });

    test('should allow read access to database member by role', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/roledb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - only 'editor' role can access
      const security: SecurityObject = {
        admins: { names: [], roles: [] },
        members: { names: [], roles: ['editor'] }
      };

      await fetch(`http://localhost:${port}/roledb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Access as user2 who has 'editor' role (should succeed)
      const user2Creds = Buffer.from('user2:pass2').toString('base64');
      const response = await fetch(`http://localhost:${port}/roledb`, {
        headers: { 'Authorization': `Basic ${user2Creds}` }
      });

      expect(response.ok).toBe(true);

      // Access as user1 who doesn't have 'editor' role (should fail)
      const user1Creds = Buffer.from('user1:pass1').toString('base64');
      const response2 = await fetch(`http://localhost:${port}/roledb`, {
        headers: { 'Authorization': `Basic ${user1Creds}` }
      });

      expect(response2.status).toBe(403);
    });

    test('should deny write access when user is member but not admin', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/writedb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - user2 is member, admin is required for writes
      const security: SecurityObject = {
        admins: { names: ['serveradmin'], roles: [] },
        members: { names: ['user2'], roles: [] }
      };

      await fetch(`http://localhost:${port}/writedb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Try to write as user2 (should be denied)
      const user2Creds = Buffer.from('user2:pass2').toString('base64');
      const response = await fetch(`http://localhost:${port}/writedb/testdoc`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${user2Creds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ test: 'data' })
      });

      expect(response.status).toBe(403);
      const data = await response.json();
      expect(data.error).toBe('forbidden');
    });

    test('should allow write access to database admin', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/admindb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - user2 is admin
      const security: SecurityObject = {
        admins: { names: ['user2'], roles: [] },
        members: { names: [], roles: [] }
      };

      await fetch(`http://localhost:${port}/admindb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Write as user2 (should succeed)
      const user2Creds = Buffer.from('user2:pass2').toString('base64');
      const response = await fetch(`http://localhost:${port}/admindb/testdoc`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${user2Creds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ test: 'data' })
      });

      expect(response.ok).toBe(true);
    });

    test('should allow server admin full access regardless of database security', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/restrictedadmindb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - only user1 can access
      const security: SecurityObject = {
        admins: { names: ['user1'], roles: [] },
        members: { names: ['user1'], roles: [] }
      };

      await fetch(`http://localhost:${port}/restrictedadmindb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Server admin should still have full access
      const readResponse = await fetch(`http://localhost:${port}/restrictedadmindb`, {
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });
      expect(readResponse.ok).toBe(true);

      const writeResponse = await fetch(`http://localhost:${port}/restrictedadmindb/doc1`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ data: 'test' })
      });
      expect(writeResponse.ok).toBe(true);
    });

    test('should deny unauthenticated access when require_valid_user is disabled but members are set', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/membersonly`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security with members
      const security: SecurityObject = {
        admins: { names: [], roles: [] },
        members: { names: ['user1'], roles: [] }
      };

      await fetch(`http://localhost:${port}/membersonly/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Try to access without authentication
      const response = await fetch(`http://localhost:${port}/membersonly`);

      expect(response.status).toBe(403);
      const data = await response.json();
      expect(data.error).toBe('forbidden');
    });

    test('should allow members to write when no admins are specified', async () => {
      const adminCreds = Buffer.from('serveradmin:adminpass').toString('base64');
      
      // Create database
      await fetch(`http://localhost:${port}/memberwritedb`, {
        method: 'PUT',
        headers: { 'Authorization': `Basic ${adminCreds}` }
      });

      // Set security - only members, no specific admins
      const security: SecurityObject = {
        admins: { names: [], roles: [] },
        members: { names: ['user2'], roles: [] }
      };

      await fetch(`http://localhost:${port}/memberwritedb/_security`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${adminCreds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(security)
      });

      // Member should be able to write
      const user2Creds = Buffer.from('user2:pass2').toString('base64');
      const response = await fetch(`http://localhost:${port}/memberwritedb/doc1`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${user2Creds}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ data: 'test' })
      });

      expect(response.ok).toBe(true);
    });
  });
});

