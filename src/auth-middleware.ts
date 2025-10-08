import { Request, Response, NextFunction } from 'express';
import { createHash, randomBytes, pbkdf2Sync } from 'crypto';
import { AuthConfig, UserContext, UserDocument } from './security.js';
import { DatabaseManager } from './database-manager.js';

declare global {
  namespace Express {
    interface Request {
      userCtx?: UserContext;
    }
  }
}

export class SessionManager {
  private sessions: Map<string, { userCtx: UserContext; expires: Date }> = new Map();
  private timeout: number; // in seconds

  constructor(timeout: number = 600) {
    this.timeout = timeout;
    
    // Clean up expired sessions every minute
    setInterval(() => this.cleanExpiredSessions(), 60000).unref();
  }

  createSession(userCtx: UserContext): string {
    const sessionId = randomBytes(16).toString('hex');
    const expires = new Date(Date.now() + this.timeout * 1000);
    
    this.sessions.set(sessionId, { userCtx, expires });
    return sessionId;
  }

  getSession(sessionId: string): UserContext | null {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return null;
    }

    if (session.expires < new Date()) {
      this.sessions.delete(sessionId);
      return null;
    }

    // Extend session on use
    session.expires = new Date(Date.now() + this.timeout * 1000);
    return session.userCtx;
  }

  deleteSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  private cleanExpiredSessions(): void {
    const now = new Date();
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.expires < now) {
        this.sessions.delete(sessionId);
      }
    }
  }

  [Symbol.dispose](): void {
    this.sessions.clear();
  }
}

export class AuthMiddleware {
  private sessionManager: SessionManager;
  private databaseManager: DatabaseManager;
  private authConfig: AuthConfig;
  private serverAdmins: Map<string, string>; // username -> password

  constructor(
    databaseManager: DatabaseManager,
    authConfig: AuthConfig,
    sessionManager: SessionManager
  ) {
    this.databaseManager = databaseManager;
    this.authConfig = authConfig;
    this.sessionManager = sessionManager;
    this.serverAdmins = new Map(Object.entries(authConfig.admins || {}));
  }

  /**
   * Main authentication middleware - determines user context for the request
   */
  authenticate = (req: Request, res: Response, next: NextFunction): void => {
    const handlers = this.authConfig.authentication_handlers || ['cookie', 'default'];

    // Admin party mode - everyone is admin
    if (this.authConfig.admin_party) {
      req.userCtx = {
        name: null,
        roles: ['_admin']
      };
      return next();
    }

    // Try each authentication handler in order
    for (const handler of handlers) {
      let userCtx: UserContext | null = null;

      switch (handler) {
        case 'cookie':
          userCtx = this.authenticateCookie(req);
          break;
        case 'basic':
          userCtx = this.authenticateBasic(req);
          break;
        case 'proxy':
          userCtx = this.authenticateProxy(req);
          break;
        case 'default':
          // Default means no authentication
          break;
      }

      if (userCtx) {
        req.userCtx = userCtx;
        return next();
      }
    }

    // No authentication succeeded
    if (this.authConfig.require_valid_user) {
      res.status(401).json({
        error: 'unauthorized',
        reason: 'Authentication required'
      });
      return;
    }

    // Allow unauthenticated access
    req.userCtx = {
      name: null,
      roles: []
    };
    next();
  };

  private authenticateCookie(req: Request): UserContext | null {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) {
      return null;
    }

    // Parse AuthSession cookie
    const match = cookieHeader.match(/AuthSession=([^;]+)/);
    if (!match) {
      return null;
    }

    const sessionId = match[1];
    return this.sessionManager.getSession(sessionId);
  }

  private authenticateBasic(req: Request): UserContext | null {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Basic ')) {
      return null;
    }

    const base64Credentials = authHeader.slice(6);
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const [username, password] = credentials.split(':');

    if (!username || !password) {
      return null;
    }

    // Check server admins first
    const serverAdminPassword = this.serverAdmins.get(username);
    if (serverAdminPassword && serverAdminPassword === password) {
      return {
        name: username,
        roles: ['_admin']
      };
    }

    // Check _users database
    const userDoc = this.getUserFromDatabase(username);
    if (userDoc && this.verifyPassword(password, userDoc)) {
      return {
        name: username,
        roles: userDoc.roles || []
      };
    }

    return null;
  }

  private authenticateProxy(req: Request): UserContext | null {
    const config = this.authConfig.proxy || {};
    const usernameHeader = config.username_header || 'X-Auth-CouchDB-UserName';
    const rolesHeader = config.roles_header || 'X-Auth-CouchDB-Roles';

    const username = req.headers[usernameHeader.toLowerCase()];
    if (!username || typeof username !== 'string') {
      return null;
    }

    const rolesString = req.headers[rolesHeader.toLowerCase()];
    const roles = typeof rolesString === 'string' 
      ? rolesString.split(',').map(r => r.trim())
      : [];

    return {
      name: username,
      roles
    };
  }

  private getUserFromDatabase(username: string): UserDocument | null {
    const usersDb = this.databaseManager.getDatabase('_users');
    if (!usersDb) {
      return null;
    }

    const docId = `org.couchdb.user:${username}`;
    const doc = usersDb.getDocument(docId);
    
    if (!doc || doc.type !== 'user') {
      return null;
    }

    return doc as UserDocument;
  }

  private verifyPassword(password: string, userDoc: UserDocument): boolean {
    const scheme = userDoc.password_scheme || 'simple';

    if (scheme === 'simple') {
      // Plain text password (only for testing!)
      return userDoc.password === password;
    } else if (scheme === 'pbkdf2') {
      // PBKDF2 hashing
      if (!userDoc.salt || !userDoc.derived_key || !userDoc.iterations) {
        return false;
      }

      const iterations = userDoc.iterations;
      const derivedKey = pbkdf2Sync(
        password,
        userDoc.salt,
        iterations,
        20,
        'sha1'
      ).toString('hex');

      return derivedKey === userDoc.derived_key;
    }

    return false;
  }

  /**
   * Verify that the user has database-level access
   */
  checkDatabaseAccess(dbName: string, userCtx: UserContext, requireWrite: boolean = false): boolean {
    // Server admins have access to everything
    if (userCtx.roles.includes('_admin')) {
      return true;
    }

    const db = this.databaseManager.getDatabase(dbName);
    if (!db) {
      return false;
    }

    const security = db.getSecurity();

    // Check if write access is required
    if (requireWrite) {
      // User must be in admins to write if admins are specified
      if (security.admins.names.length > 0 || security.admins.roles.length > 0) {
        return this.isInGroup(userCtx, security.admins);
      }
      // If no admins specified, check members
      if (security.members.names.length > 0 || security.members.roles.length > 0) {
        return this.isInGroup(userCtx, security.members);
      }
      // No restrictions
      return true;
    }

    // Read access
    // Admins always have read access
    if (this.isInGroup(userCtx, security.admins)) {
      return true;
    }
    
    // Check members
    if (security.members.names.length > 0 || security.members.roles.length > 0) {
      return this.isInGroup(userCtx, security.members);
    }

    // No restrictions
    return true;
  }

  private isInGroup(userCtx: UserContext, group: { names: string[]; roles: string[] }): boolean {
    if (userCtx.name && group.names.includes(userCtx.name)) {
      return true;
    }

    for (const role of userCtx.roles) {
      if (group.roles.includes(role)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Check if user is a server admin
   */
  isServerAdmin(userCtx: UserContext): boolean {
    return userCtx.roles.includes('_admin');
  }

  /**
   * Authenticate user and create session
   */
  login(username: string, password: string): UserContext | null {
    // Check server admins
    const serverAdminPassword = this.serverAdmins.get(username);
    if (serverAdminPassword && serverAdminPassword === password) {
      return {
        name: username,
        roles: ['_admin']
      };
    }

    // Check _users database
    const userDoc = this.getUserFromDatabase(username);
    if (userDoc && this.verifyPassword(password, userDoc)) {
      return {
        name: username,
        roles: userDoc.roles || []
      };
    }

    return null;
  }

  getSessionManager(): SessionManager {
    return this.sessionManager;
  }
}

