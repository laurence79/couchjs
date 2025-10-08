import { CouchDocument } from './types.js';

export interface SecurityObject {
  admins: {
    names: string[];
    roles: string[];
  };
  members: {
    names: string[];
    roles: string[];
  };
}

export interface UserContext {
  name: string | null;
  roles: string[];
}

export interface UserDocument extends CouchDocument {
  name: string;
  password?: string;
  password_sha?: string;
  salt?: string;
  password_scheme?: 'simple' | 'pbkdf2';
  iterations?: number;
  derived_key?: string;
  roles: string[];
  type: 'user';
}

export interface SessionInfo {
  ok: boolean;
  userCtx: UserContext;
  info?: {
    authentication_handlers: string[];
    authentication_db: string;
    authenticated?: string;
  };
}

export interface AuthConfig {
  /**
   * Enable authentication. Default: false (for testing)
   * When false, all requests are treated as server admin
   */
  require_valid_user?: boolean;
  
  /**
   * Authentication methods to enable
   * Default: ['cookie', 'default'] (matches CouchDB)
   */
  authentication_handlers?: ('cookie' | 'basic' | 'proxy' | 'default')[];
  
  /**
   * Cookie authentication settings
   */
  cookie?: {
    /**
     * Secret for signing cookies
     */
    secret?: string;
    
    /**
     * Session timeout in seconds
     * Default: 600 (10 minutes, matches CouchDB)
     */
    timeout?: number;
  };
  
  /**
   * Proxy authentication settings
   */
  proxy?: {
    /**
     * Header containing username
     * Default: 'X-Auth-CouchDB-UserName'
     */
    username_header?: string;
    
    /**
     * Header containing roles (comma-separated)
     * Default: 'X-Auth-CouchDB-Roles'
     */
    roles_header?: string;
  };
  
  /**
   * Admin party mode - all users are admins
   * Default: true (for testing compatibility)
   * Set to false to enforce authentication
   */
  admin_party?: boolean;
  
  /**
   * Server admin credentials
   * In CouchDB, these are defined in config
   * For testing, we allow them to be passed in
   */
  admins?: {
    [username: string]: string; // username: password
  };
}

export const DEFAULT_AUTH_CONFIG: AuthConfig = {
  require_valid_user: false,
  authentication_handlers: ['cookie', 'basic', 'default'],
  cookie: {
    timeout: 600, // 10 minutes
  },
  proxy: {
    username_header: 'X-Auth-CouchDB-UserName',
    roles_header: 'X-Auth-CouchDB-Roles',
  },
  admin_party: true,
  admins: {},
};

export const DEFAULT_SECURITY_OBJECT: SecurityObject = {
  admins: {
    names: [],
    roles: [],
  },
  members: {
    names: [],
    roles: [],
  },
};

