import { CouchDocument, CouchResponse, CouchBulkResponse, CouchViewResponse, QueryOptions, ChangesResponse, ChangesOptions, DesignDocument, ViewResponse, ViewOptions } from './types.js';

export class CouchDBClient {
  private baseUrl: string;

  constructor(baseUrl: string = 'http://localhost:5984') {
    this.baseUrl = baseUrl.replace(/\/$/, ''); // Remove trailing slash
  }

  private async request<T>(
    method: string,
    path: string,
    body?: any,
    queryParams?: Record<string, string>
  ): Promise<T> {
    const url = new URL(path, this.baseUrl);
    
    if (queryParams) {
      Object.entries(queryParams).forEach(([key, value]) => {
        url.searchParams.set(key, value);
      });
    }

    const options: RequestInit = {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url.toString(), options);
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
    }

    return response.json();
  }

  async getServerInfo() {
    return this.request<any>('GET', '/');
  }

  async getAllDatabases(): Promise<string[]> {
    return this.request('GET', '/_all_dbs');
  }

  async listDatabases(): Promise<string[]> {
    return this.getAllDatabases();
  }

  async createDatabase(name: string): Promise<CouchResponse> {
    return this.request('PUT', `/${name}`);
  }

  async getDatabaseInfo(name: string) {
    return this.request<any>('GET', `/${name}`);
  }

  async deleteDatabase(name: string): Promise<CouchResponse> {
    return this.request('DELETE', `/${name}`);
  }

  async createDocument(dbName: string, doc: CouchDocument, docId?: string): Promise<CouchResponse> {
    if (docId) {
      return this.createOrUpdateDocument(dbName, docId, doc);
    }
    return this.request('POST', `/${dbName}`, doc);
  }

  async getDocument(dbName: string, docId: string): Promise<CouchDocument> {
    return this.request('GET', `/${dbName}/${docId}`);
  }

  async updateDocument(dbName: string, docId: string, doc: CouchDocument, rev?: string): Promise<CouchResponse> {
    const queryParams = rev ? { rev } : undefined;
    return this.request('PUT', `/${dbName}/${docId}`, doc, queryParams);
  }

  async createOrUpdateDocument(dbName: string, docId: string, doc: CouchDocument, rev?: string): Promise<CouchResponse> {
    const queryParams = rev ? { rev } : undefined;
    
    // Use design document endpoint if this is a design document
    if (docId.startsWith('_design/')) {
      const designDocName = docId.replace('_design/', '');
      return this.request('PUT', `/${dbName}/_design/${designDocName}`, doc, queryParams);
    }
    
    return this.request('PUT', `/${dbName}/${docId}`, doc, queryParams);
  }

  async deleteDocument(dbName: string, docId: string, rev?: string): Promise<CouchResponse> {
    const queryParams = rev ? { rev } : undefined;
    return this.request('DELETE', `/${dbName}/${docId}`, undefined, queryParams);
  }

  async headDocument(dbName: string, docId: string, rev?: string): Promise<Response> {
    const url = new URL(`/${dbName}/${docId}`, this.baseUrl);
    if (rev) {
      url.searchParams.set('rev', rev);
    }

    const response = await fetch(url.toString(), { method: 'HEAD' });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
    }

    return response;
  }

  async copyDocument(dbName: string, sourceDocId: string, targetDocId: string, targetRev?: string): Promise<CouchResponse> {
    const url = new URL(`/${dbName}/${sourceDocId}`, this.baseUrl);
    
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    
    // Set the destination header
    const destination = targetRev ? `${targetDocId}?rev=${targetRev}` : targetDocId;
    headers['Destination'] = destination;

    const response = await fetch(url.toString(), {
      method: 'COPY',
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`HTTP ${response.status}: ${error.reason || response.statusText}`);
    }

    return response.json();
  }

  async bulkDocs(dbName: string, docs: CouchDocument[]): Promise<CouchBulkResponse> {
    return this.request('POST', `/${dbName}/_bulk_docs`, { docs });
  }

  async getAllDocs(dbName: string, options: QueryOptions = {}): Promise<CouchViewResponse> {
    const queryParams: Record<string, string> = {};
    
    if (options.include_docs) queryParams.include_docs = 'true';
    if (options.descending) queryParams.descending = 'true';
    if (options.startkey !== undefined) queryParams.startkey = JSON.stringify(options.startkey);
    if (options.endkey !== undefined) queryParams.endkey = JSON.stringify(options.endkey);
    if (options.limit !== undefined) queryParams.limit = options.limit.toString();
    if (options.skip !== undefined) queryParams.skip = options.skip.toString();
    if (options.key !== undefined) queryParams.key = JSON.stringify(options.key);
    if (options.keys) queryParams.keys = JSON.stringify(options.keys);

    return this.request('GET', `/${dbName}/_all_docs`, undefined, queryParams);
  }

  async getChanges(dbName: string, options: ChangesOptions = {}): Promise<ChangesResponse> {
    const queryParams: Record<string, string> = {};
    
    if (options.include_docs) queryParams.include_docs = 'true';
    if (options.descending) queryParams.descending = 'true';
    if (options.since) queryParams.since = options.since;
    if (options.limit !== undefined) queryParams.limit = options.limit.toString();
    if (options.feed) queryParams.feed = options.feed;
    if (options.timeout !== undefined) queryParams.timeout = options.timeout.toString();
    if (options.heartbeat !== undefined) queryParams.heartbeat = options.heartbeat.toString();
    if (options.filter) queryParams.filter = options.filter;
    if (options.doc_ids) queryParams.doc_ids = JSON.stringify(options.doc_ids);
    if (options.conflicts) queryParams.conflicts = 'true';
    if (options.style) queryParams.style = options.style;

    return this.request('GET', `/${dbName}/_changes`, undefined, queryParams);
  }

  // Design document methods
  async getDesignDocument(dbName: string, designDocName: string): Promise<DesignDocument> {
    return this.request('GET', `/${dbName}/_design/${designDocName}`);
  }

  async createDesignDocument(dbName: string, designDoc: DesignDocument): Promise<CouchResponse> {
    return this.request('PUT', `/${dbName}/_design/${designDoc._id.replace('_design/', '')}`, designDoc);
  }

  async updateDesignDocument(dbName: string, designDocName: string, designDoc: DesignDocument, rev?: string): Promise<CouchResponse> {
    const queryParams: Record<string, string> = {};
    if (rev) queryParams.rev = rev;
    return this.request('PUT', `/${dbName}/_design/${designDocName}`, designDoc, queryParams);
  }

  async deleteDesignDocument(dbName: string, designDocName: string, rev: string): Promise<CouchResponse> {
    return this.request('DELETE', `/${dbName}/_design/${designDocName}`, undefined, { rev });
  }

  // View methods
  async queryView(dbName: string, designDocName: string, viewName: string, options: ViewOptions = {}): Promise<ViewResponse> {
    const queryParams: Record<string, string> = {};
    
    if (options.key !== undefined) queryParams.key = JSON.stringify(options.key);
    if (options.keys) queryParams.keys = JSON.stringify(options.keys);
    if (options.startkey !== undefined) queryParams.startkey = JSON.stringify(options.startkey);
    if (options.endkey !== undefined) queryParams.endkey = JSON.stringify(options.endkey);
    if (options.startkey_docid) queryParams.startkey_docid = options.startkey_docid;
    if (options.endkey_docid) queryParams.endkey_docid = options.endkey_docid;
    if (options.limit !== undefined) queryParams.limit = options.limit.toString();
    if (options.skip !== undefined) queryParams.skip = options.skip.toString();
    if (options.descending) queryParams.descending = 'true';
    if (options.include_docs) queryParams.include_docs = 'true';
    if (options.reduce !== undefined) queryParams.reduce = options.reduce.toString();
    if (options.group) queryParams.group = 'true';
    if (options.group_level !== undefined) queryParams.group_level = options.group_level.toString();
    if (options.stale) queryParams.stale = options.stale;
    if (options.update_seq) queryParams.update_seq = 'true';

    return this.request('GET', `/${dbName}/_design/${designDocName}/_view/${viewName}`, undefined, queryParams);
  }

  /**
   * Start replication
   */
  async replicate(options: {
    source: string;
    target: string;
    continuous?: boolean;
    filter?: string;
    query_params?: Record<string, any>;
    doc_ids?: string[];
    since?: string;
    create_target?: boolean;
    checkpoint_interval?: number;
    batch_size?: number;
  }): Promise<any> {
    return this.request('POST', '/_replicate', options);
  }

  /**
   * Get active tasks
   */
  async getActiveTasks(): Promise<any[]> {
    return this.request('GET', '/_active_tasks');
  }

  /**
   * Get all replicator documents
   */
  async getReplicatorDocs(): Promise<any> {
    return this.request('GET', '/_replicator');
  }

  /**
   * Create a replicator document
   */
  async createReplicatorDoc(doc: any): Promise<any> {
    return this.request('POST', '/_replicator', doc);
  }

  /**
   * Get a specific replicator document
   */
  async getReplicatorDoc(docId: string): Promise<any> {
    return this.request('GET', `/_replicator/${docId}`);
  }

  /**
   * Update a replicator document
   */
  async updateReplicatorDoc(docId: string, doc: any, rev?: string): Promise<any> {
    const params = rev ? `?rev=${rev}` : '';
    return this.request('PUT', `/_replicator/${docId}${params}`, doc);
  }

  /**
   * Delete a replicator document
   */
  async deleteReplicatorDoc(docId: string, rev: string): Promise<any> {
    return this.request('DELETE', `/_replicator/${docId}?rev=${rev}`);
  }

  /**
   * Cancel a replication by updating the document with cancel: true
   */
  async cancelReplication(docId: string, rev: string): Promise<any> {
    return this.updateReplicatorDoc(docId, { cancel: true }, rev);
  }

  /**
   * Get scheduler jobs
   */
  async getSchedulerJobs(): Promise<any> {
    return this.request('GET', '/_scheduler/jobs');
  }

  /**
   * Get scheduler docs
   */
  async getSchedulerDocs(): Promise<any> {
    return this.request('GET', '/_scheduler/docs');
  }

  /**
   * Get a local document
   */
  async getLocalDocument(dbName: string, docId: string): Promise<any> {
    return this.request('GET', `/${dbName}/_local/${docId}`);
  }

  /**
   * Create or update a local document
   */
  async createOrUpdateLocalDocument(dbName: string, docId: string, doc: any, rev?: string): Promise<any> {
    const params = rev ? `?rev=${rev}` : '';
    return this.request('PUT', `/${dbName}/_local/${docId}${params}`, doc);
  }

  /**
   * Create a local document (alias for createOrUpdateLocalDocument without rev)
   */
  async createLocalDocument(dbName: string, docId: string, doc: any): Promise<any> {
    return this.createOrUpdateLocalDocument(dbName, docId, doc);
  }

  /**
   * Delete a local document
   */
  async deleteLocalDocument(dbName: string, docId: string, rev: string): Promise<any> {
    return this.request('DELETE', `/${dbName}/_local/${docId}?rev=${rev}`);
  }

  /**
   * Check which document revisions are missing (replication protocol)
   * Request: { "docId": ["rev1", "rev2"], ... }
   * Response: { "docId": { "missing": ["rev2"] }, ... }
   */
  async revsDiff(dbName: string, revsByDoc: Record<string, string[]>): Promise<Record<string, { missing: string[] }>> {
    return this.request('POST', `/${dbName}/_revs_diff`, revsByDoc);
  }

  /**
   * Get the security object for a database
   */
  async getSecurity(dbName: string): Promise<any> {
    return this.request('GET', `/${dbName}/_security`);
  }

  /**
   * Set the security object for a database
   */
  async setSecurity(dbName: string, security: any): Promise<any> {
    return this.request('PUT', `/${dbName}/_security`, security);
  }

  /**
   * Get session information
   */
  async getSession(): Promise<any> {
    return this.request('GET', '/_session');
  }

  /**
   * Generate UUIDs
   * @param count Number of UUIDs to generate (default: 1, max: 1000)
   */
  async getUuids(count: number = 1): Promise<{ uuids: string[] }> {
    return this.request('GET', '/_uuids', undefined, { count: count.toString() });
  }

  /**
   * Get information for multiple databases in a single request
   * @param databaseNames Array of database names to get info for
   */
  async getDbsInfo(databaseNames: string[]): Promise<Array<{ key: string; info?: any; error?: string }>> {
    return this.request('POST', '/_dbs_info', { keys: databaseNames });
  }

  /**
   * Get all design documents in a database
   */
  async getDesignDocs(name: string, options: QueryOptions = {}): Promise<CouchViewResponse> {
    return this.request('GET', `/${name}/_design_docs`, undefined, options as any);
  }

  /**
   * Get all local documents in a database
   */
  async getLocalDocs(name: string, options: QueryOptions = {}): Promise<CouchViewResponse> {
    return this.request('GET', `/${name}/_local_docs`, undefined, options as any);
  }

  /**
   * Bulk get documents by ID and optional revision
   * @param dbName Database name
   * @param docs Array of {id, rev?} objects
   */
  async bulkGet(dbName: string, docs: Array<{ id: string; rev?: string }>): Promise<any> {
    return this.request('POST', `/${dbName}/_bulk_get`, { docs });
  }

  /**
   * Purge documents permanently from the database
   * @param dbName Database name
   * @param docRevs Object mapping document IDs to arrays of revisions to purge
   */
  async purgeDocuments(dbName: string, docRevs: Record<string, string[]>): Promise<any> {
    return this.request('POST', `/${dbName}/_purge`, docRevs);
  }

}
