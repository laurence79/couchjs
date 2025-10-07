import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
import { InMemoryDatabase } from './database.js';

export interface ReplicationTargetInfo {
  url: string;
  host: string;
  port: number;
  database: string;
}

export abstract class ReplicationTarget {
  protected info: ReplicationTargetInfo;

  constructor(info: ReplicationTargetInfo) {
    this.info = info;
  }

  abstract getChanges(options: ChangesOptions): Promise<ChangesResponse>;
  abstract getDocument(docId: string): Promise<CouchDocument | null>;
  abstract putDocument(docId: string, doc: CouchDocument): Promise<boolean>;
  abstract deleteDocument(docId: string, rev: string): Promise<boolean>;
  abstract createDatabase(): Promise<boolean>;
  abstract ensureFullCommit(): Promise<boolean>;

  getInfo(): ReplicationTargetInfo {
    return this.info;
  }

  isLocal(): boolean {
    return this instanceof LocalReplicationTarget;
  }

  isRemote(): boolean {
    return this instanceof RemoteReplicationTarget;
  }
}

export class LocalReplicationTarget extends ReplicationTarget {
  private database: InMemoryDatabase;

  constructor(info: ReplicationTargetInfo, database: InMemoryDatabase) {
    super(info);
    this.database = database;
  }

  async getChanges(options: ChangesOptions): Promise<ChangesResponse> {
    return this.database.changes(options);
  }

  async getDocument(docId: string): Promise<CouchDocument | null> {
    return this.database.getDocument(docId);
  }

  async putDocument(docId: string, doc: CouchDocument): Promise<boolean> {
    const result = this.database.replicateDocument(doc);
    return result.ok;
  }

  async deleteDocument(docId: string, rev: string): Promise<boolean> {
    const result = this.database.deleteDocument(docId, rev);
    return result.ok;
  }

  async createDatabase(): Promise<boolean> {
    // Local database already exists
    return true;
  }

  async ensureFullCommit(): Promise<boolean> {
    // For local databases, all changes are already "committed" in memory
    return true;
  }
}

export class RemoteReplicationTarget extends ReplicationTarget {
  async getChanges(options: ChangesOptions): Promise<ChangesResponse> {
    const params = new URLSearchParams();
    
    if (options.since !== undefined) params.append('since', options.since);
    if (options.limit !== undefined) params.append('limit', options.limit.toString());
    if (options.include_docs !== undefined) params.append('include_docs', options.include_docs.toString());
    if (options.descending !== undefined) params.append('descending', options.descending.toString());
    if (options.conflicts !== undefined) params.append('conflicts', options.conflicts.toString());
    if (options.doc_ids !== undefined) params.append('doc_ids', JSON.stringify(options.doc_ids));

    const url = `${this.info.url}/_changes?${params.toString()}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch changes from ${this.info.url}: ${response.status}`);
    }
    
    return response.json();
  }

  async getDocument(docId: string): Promise<CouchDocument | null> {
    const url = `${this.info.url}/${docId}`;
    const response = await fetch(url);
    
    if (response.status === 404) {
      return null;
    }
    
    if (!response.ok) {
      throw new Error(`Failed to fetch document ${docId} from ${this.info.url}: ${response.status}`);
    }
    
    return response.json();
  }

  async putDocument(docId: string, doc: CouchDocument): Promise<boolean> {
    const url = `${this.info.url}/${docId}`;
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc)
    });
    
    return response.ok;
  }

  async deleteDocument(docId: string, rev: string): Promise<boolean> {
    const url = `${this.info.url}/${docId}?rev=${rev}`;
    const response = await fetch(url, { method: 'DELETE' });
    
    return response.ok;
  }

  async createDatabase(): Promise<boolean> {
    const url = this.info.url;
    const response = await fetch(url, { method: 'PUT' });
    
    return response.ok;
  }

  async ensureFullCommit(): Promise<boolean> {
    const url = `${this.info.url}/_ensure_full_commit`;
    const response = await fetch(url, { method: 'POST' });
    
    return response.ok;
  }
}

export class ReplicationTargetFactory {
  static async create(
    url: string, 
    getDatabaseFn?: (host: string, port: number, database: string) => InMemoryDatabase | null,
    currentServerUuid?: string
  ): Promise<ReplicationTarget> {
    const info = this.parseUrl(url);
    
    // If we have a current server UUID, check if the target URL points to the same server
    if (currentServerUuid) {
      try {
        const targetServerUuid = await this.getServerUuid(info);
        if (targetServerUuid === currentServerUuid) {
          // This is the same server instance, create a local target
          if (getDatabaseFn) {
            const database = getDatabaseFn(info.host, info.port, info.database);
            if (database) {
              return new LocalReplicationTarget(info, database);
            }
          }
        }
      } catch (error) {
        // If we can't get the server UUID (network error, etc.), fall back to remote
        console.warn(`Could not determine if ${url} is local (${error}), treating as remote`);
      }
    }
    
    // Default to remote target
    return new RemoteReplicationTarget(info);
  }

  private static async getServerUuid(info: { host: string; port: number }): Promise<string> {
    const serverUrl = `http://${info.host}:${info.port}/`;
    const response = await fetch(serverUrl);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch server info: ${response.status} ${response.statusText}`);
    }
    
    const serverInfo = await response.json();
    return serverInfo.uuid;
  }

  private static parseUrl(url: string): ReplicationTargetInfo {
    try {
      const urlObj = new URL(url);
      return {
        url,
        host: urlObj.hostname,
        port: parseInt(urlObj.port) || 5984,
        database: urlObj.pathname.substring(1) // Remove leading slash
      };
    } catch (error) {
      throw new Error(`Invalid database URL: ${url}`);
    }
  }
}
