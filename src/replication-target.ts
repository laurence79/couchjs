import { CouchDocument, ChangesResponse, ChangesOptions } from './types.js';
import { Database } from './database.js';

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

  abstract getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse>;
  abstract getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null>;
  abstract putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean>;
  abstract deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean>;
  abstract createDatabase(abortController?: AbortController): Promise<boolean>;
  abstract ensureFullCommit(abortController?: AbortController): Promise<boolean>;
  abstract revsDiff(revsByDoc: Record<string, string[]>, abortController?: AbortController): Promise<Record<string, { missing: string[] }>>;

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
  private database: Database;

  constructor(info: ReplicationTargetInfo, database: Database) {
    super(info);
    this.database = database;
  }

  async getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    return this.database.changes(options);
  }

  async getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    return this.database.getDocument(docId);
  }

  async putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    const result = this.database.replicateDocument(doc);
    return result.ok;
  }

  async deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    const result = this.database.deleteDocument(docId, rev);
    return result.ok;
  }

  async createDatabase(abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    // Local database already exists
    return true;
  }

  async ensureFullCommit(abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    // For local databases, all changes are already "committed" in memory
    return true;
  }

  async revsDiff(revsByDoc: Record<string, string[]>, abortController?: AbortController): Promise<Record<string, { missing: string[] }>> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    return this.database.revsDiff(revsByDoc);
  }
}

export class RemoteReplicationTarget extends ReplicationTarget {
  async getChanges(options: ChangesOptions, abortController?: AbortController): Promise<ChangesResponse> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const params = new URLSearchParams();
    
    if (options.since !== undefined) params.append('since', options.since);
    if (options.limit !== undefined) params.append('limit', options.limit.toString());
    if (options.include_docs !== undefined) params.append('include_docs', options.include_docs.toString());
    if (options.descending !== undefined) params.append('descending', options.descending.toString());
    if (options.conflicts !== undefined) params.append('conflicts', options.conflicts.toString());
    if (options.doc_ids !== undefined) params.append('doc_ids', JSON.stringify(options.doc_ids));

    const url = `${this.info.url}/_changes?${params.toString()}`;
    const response = await fetch(url, { signal: abortController?.signal });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch changes from ${this.info.url}: ${response.status}`);
    }
    
    return response.json();
  }

  async getDocument(docId: string, abortController?: AbortController): Promise<CouchDocument | null> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const url = `${this.info.url}/${docId}`;
    const response = await fetch(url, { signal: abortController?.signal });
    
    if (response.status === 404) {
      return null;
    }
    
    if (!response.ok) {
      throw new Error(`Failed to fetch document ${docId} from ${this.info.url}: ${response.status}`);
    }
    
    return response.json();
  }

  async putDocument(docId: string, doc: CouchDocument, abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    // Use _bulk_docs with new_edits=false for proper conflict handling during replication
    const url = `${this.info.url}/_bulk_docs?new_edits=false`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docs: [doc] }),
      signal: abortController?.signal
    });

    if (!response.ok) {
      throw new Error(`Failed to put document ${docId} to ${this.info.url}: ${response.status}`);
    }

    const result = await response.json();
    // Check if the bulk operation succeeded
    return result.results && result.results.length > 0 && !result.results[0].error;
  }

  async deleteDocument(docId: string, rev: string, abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const url = `${this.info.url}/${docId}?rev=${rev}`;
    const response = await fetch(url, { 
      method: 'DELETE',
      signal: abortController?.signal
    });
    
    return response.ok;
  }

  async createDatabase(abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const url = this.info.url;
    const response = await fetch(url, { 
      method: 'PUT',
      signal: abortController?.signal
    });
    
    return response.ok;
  }

  async ensureFullCommit(abortController?: AbortController): Promise<boolean> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const url = `${this.info.url}/_ensure_full_commit`;
    const response = await fetch(url, { 
      method: 'POST',
      signal: abortController?.signal
    });
    
    return response.ok;
  }

  async revsDiff(revsByDoc: Record<string, string[]>, abortController?: AbortController): Promise<Record<string, { missing: string[] }>> {
    if (abortController?.signal.aborted) {
      throw new Error('Operation aborted');
    }
    
    const url = `${this.info.url}/_revs_diff`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(revsByDoc),
      signal: abortController?.signal
    });
    
    if (!response.ok) {
      throw new Error(`Failed to check revs_diff: ${response.statusText}`);
    }
    
    return await response.json();
  }
}

export class ReplicationTargetFactory {
  static async create(
    url: string, 
    getDatabaseFn?: (host: string, port: number, database: string) => Database | null,
    currentServerUuid?: string,
    abortController?: AbortController,
    currentServerBaseUrl?: string
  ): Promise<ReplicationTarget> {
    // Check if this is a simple database name (not a URL)
    const isSimpleDatabaseName = !url.includes('://');
    
    // If it's a simple database name, it's always a local database
    if (isSimpleDatabaseName) {
      if (!getDatabaseFn) {
        throw new Error(`Cannot replicate local database '${url}' without database access function`);
      }
      
      const localDb = getDatabaseFn('localhost', 5984, url);
      if (!localDb) {
        throw new Error(`Database '${url}' not found`);
      }
      
      const info: ReplicationTargetInfo = {
        url: currentServerBaseUrl ? `${currentServerBaseUrl}/${url}` : `http://localhost:5984/${url}`,
        host: 'localhost',
        port: 5984,
        database: url
      };
      return new LocalReplicationTarget(info, localDb);
    }
    
    // It's a full URL - parse it and check if it's the same server
    const info = this.parseUrl(url, currentServerBaseUrl);
    
    // If we have a current server UUID, check if the target URL points to the same server
    if (currentServerUuid && getDatabaseFn) {
      try {
        const targetServerUuid = await this.getServerUuid(info, abortController);
        if (targetServerUuid === currentServerUuid) {
          // This is the same server instance, create a local target
          const database = getDatabaseFn(info.host, info.port, info.database);
          if (database) {
            return new LocalReplicationTarget(info, database);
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

  private static async getServerUuid(info: { host: string; port: number }, abortController?: AbortController): Promise<string> {
    const serverUrl = `http://${info.host}:${info.port}/`;
    const response = await fetch(serverUrl, { signal: abortController?.signal });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch server info: ${response.status} ${response.statusText}`);
    }
    
    const serverInfo = await response.json();
    return serverInfo.uuid;
  }

  private static parseUrl(url: string, currentServerBaseUrl?: string): ReplicationTargetInfo {
    try {
      const urlObj = new URL(url);
      return {
        url,
        host: urlObj.hostname,
        port: parseInt(urlObj.port) || 5984,
        database: urlObj.pathname.substring(1) // Remove leading slash
      };
    } catch (error) {
      // If URL parsing fails, assume it's a local database name (like CouchDB does)
      // CouchDB accepts both full URLs and simple database names for local databases
      // Use the current server's base URL if available, otherwise default to localhost:5984
      const baseUrl = currentServerBaseUrl || 'http://localhost:5984';
      const fullUrl = `${baseUrl}/${url}`;
      const parsedBase = new URL(baseUrl);
      
      return {
        url: fullUrl,
        host: parsedBase.hostname,
        port: parseInt(parsedBase.port) || 5984,
        database: url
      };
    }
  }
}
