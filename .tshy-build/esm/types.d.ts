export interface CouchAttachment {
    content_type: string;
    data: string;
    digest?: string;
    length?: number;
    stub?: boolean;
}
export interface CouchDocument {
    _id?: string;
    _rev?: string;
    _deleted?: boolean;
    _conflicts?: string[];
    _attachments?: Record<string, CouchAttachment>;
    [key: string]: any;
}
export interface CouchResponse {
    ok: boolean;
    id?: string;
    rev?: string;
    error?: string;
    reason?: string;
}
export interface CouchBulkResponse {
    results: Array<{
        id: string;
        rev?: string;
        error?: string;
        reason?: string;
    }>;
}
export interface CouchViewResponse<T = any> {
    total_rows: number;
    offset: number;
    rows: Array<{
        id: string;
        key: any;
        value: T;
        doc?: CouchDocument;
    }>;
}
export interface CouchDatabaseInfo {
    db_name: string;
    doc_count: number;
    doc_del_count: number;
    update_seq: number;
    purge_seq: number;
    compact_running: boolean;
    disk_size: number;
    data_size: number;
    instance_start_time: string;
    disk_format_version: number;
    committed_update_seq: number;
}
export interface CouchServerInfo {
    couchdb: string;
    version: string;
    git_sha: string;
    uuid: string;
    features: string[];
    vendor: {
        name: string;
    };
}
export interface CouchError extends Error {
    status?: number;
    error?: string;
    reason?: string;
}
export interface DatabaseOptions {
    name: string;
    partitioned?: boolean;
    q?: number;
    n?: number;
}
export interface QueryOptions {
    include_docs?: boolean;
    descending?: boolean;
    startkey?: any;
    endkey?: any;
    limit?: number;
    skip?: number;
    key?: any;
    keys?: any[];
}
export interface ChangeEvent {
    seq: string;
    id: string;
    changes: Array<{
        rev: string;
    }>;
    deleted?: boolean;
    doc?: CouchDocument;
}
export interface ChangesResponse {
    results: ChangeEvent[];
    last_seq: string;
    pending?: number;
}
export interface ChangesOptions {
    include_docs?: boolean;
    descending?: boolean;
    since?: string;
    limit?: number;
    feed?: 'normal' | 'longpoll' | 'continuous' | 'eventsource';
    timeout?: number;
    heartbeat?: number;
    filter?: string;
    doc_ids?: string[];
    conflicts?: boolean;
    style?: 'main_only' | 'all_docs';
}
export interface ViewDefinition {
    map: string;
    reduce?: string;
}
export interface DesignDocument extends CouchDocument {
    _id: string;
    language: string;
    views: Record<string, ViewDefinition>;
    filters?: Record<string, string>;
    shows?: Record<string, string>;
    lists?: Record<string, string>;
    updates?: Record<string, string>;
    validate_doc_update?: string;
    rewrites?: any[];
    options?: {
        partitioned?: boolean;
    };
}
export interface ViewRow<T = any> {
    id: string;
    key: any;
    value: T;
    doc?: CouchDocument;
}
export interface ViewResponse<T = any> {
    total_rows: number;
    offset: number;
    rows: ViewRow<T>[];
    update_seq?: number;
}
export interface ViewOptions {
    key?: any;
    keys?: any[];
    startkey?: any;
    endkey?: any;
    startkey_docid?: string;
    endkey_docid?: string;
    limit?: number;
    skip?: number;
    descending?: boolean;
    include_docs?: boolean;
    reduce?: boolean;
    group?: boolean;
    group_level?: number;
    stale?: 'ok' | 'update_after';
    update_seq?: boolean;
}
//# sourceMappingURL=types.d.ts.map