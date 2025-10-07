import { ReplicationEngine } from '../replication-engine.js';
import { AbortControllerManager } from '../abort-controller-manager.js';
export class ReplicationController {
    constructor(databaseManager, serverUuid) {
        this.databaseManager = databaseManager;
        this.serverUuid = serverUuid;
        // Own and manage the abort controller manager and replication engine
        this.abortControllerManager = new AbortControllerManager();
        this.replicationEngine = new ReplicationEngine(this.abortControllerManager);
    }
    apply(app) {
        // Replication endpoint
        app.post('/_replicate', this.handleReplication.bind(this));
        // Active tasks endpoint
        app.get('/_active_tasks', this.getActiveTasks.bind(this));
        // Stop replication endpoint
        app.post('/_replicate/:taskId/stop', this.stopReplication.bind(this));
        // Replicator database endpoints
        app.get('/_replicator', this.getReplicatorDocs.bind(this));
        app.post('/_replicator', this.createReplicatorDoc.bind(this));
        app.get('/_replicator/:docid', this.getReplicatorDoc.bind(this));
        app.put('/_replicator/:docid', this.updateReplicatorDoc.bind(this));
        app.delete('/_replicator/:docid', this.deleteReplicatorDoc.bind(this));
        // Scheduler endpoints
        app.get('/_scheduler/jobs', this.getSchedulerJobs.bind(this));
        app.get('/_scheduler/docs', this.getSchedulerDocs.bind(this));
    }
    async handleReplication(req, res) {
        try {
            const { source, target, continuous, filter, query_params, doc_ids, since, create_target, checkpoint_interval, batch_size } = req.body;
            if (!source || !target) {
                res.status(400).json({
                    error: 'bad_request',
                    reason: 'source and target are required'
                });
                return;
            }
            // Set up database access for replication engine
            this.replicationEngine.setDatabaseAccess((host, port, database) => this.databaseManager.getDatabase(database) || null, (host, port, database) => this.databaseManager.createOrGetDatabase(database), this.serverUuid);
            // Start replication
            const result = await this.replicationEngine.startReplication(source, target, {
                continuous,
                filter,
                query_params,
                doc_ids,
                since,
                create_target,
                checkpoint_interval,
                batch_size
            });
            res.json(result);
        }
        catch (error) {
            res.status(500).json({
                error: 'internal_server_error',
                reason: error instanceof Error ? error.message : 'Unknown error'
            });
        }
    }
    getActiveTasks(req, res) {
        try {
            const tasks = this.replicationEngine.getTasks();
            const activeTasks = tasks
                .filter(task => task.status === 'running')
                .map(task => ({
                type: 'replication',
                task_id: task.id,
                source: task.source,
                target: task.target,
                continuous: task.continuous,
                start_time: task.startTime.toISOString(),
                last_checkpoint: task.lastCheckpoint?.toISOString(),
                status: task.status,
                error: task.error
            }));
            res.json(activeTasks);
        }
        catch (error) {
            res.status(500).json({
                error: 'internal_server_error',
                reason: error instanceof Error ? error.message : 'Unknown error'
            });
        }
    }
    stopReplication(req, res) {
        try {
            const taskId = req.params.taskId;
            if (!taskId) {
                res.status(400).json({
                    error: 'bad_request',
                    reason: 'taskId is required'
                });
                return;
            }
            this.replicationEngine.stopReplication(taskId);
            res.json({
                ok: true,
                task_id: taskId,
                status: 'stopped'
            });
        }
        catch (error) {
            res.status(500).json({
                error: 'internal_server_error',
                reason: error instanceof Error ? error.message : 'Unknown error'
            });
        }
    }
    initializeReplicatorDatabase() {
        // Create the _replicator database if it doesn't exist
        if (!this.databaseManager.hasDatabase('_replicator')) {
            this.databaseManager.createDatabase('_replicator');
        }
    }
    getReplicatorDocs(req, res) {
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const docs = replicatorDb.getAllDocuments();
        res.json({
            total_rows: docs.length,
            offset: 0,
            rows: docs.map(doc => ({
                id: doc._id,
                key: doc._id,
                value: { rev: doc._rev }
            }))
        });
    }
    createReplicatorDoc(req, res) {
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const doc = req.body;
        // Validate required fields
        if (!doc.source || !doc.target) {
            res.status(400).json({
                error: 'bad_request',
                reason: 'source and target are required'
            });
            return;
        }
        // Generate ID if not provided
        if (!doc._id) {
            doc._id = `repl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        }
        const result = replicatorDb.createDocument(doc, doc._id);
        if (result.ok) {
            // Start replication based on the document
            this.startReplicationFromDoc(doc);
            res.status(201).json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    getReplicatorDoc(req, res) {
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const docId = req.params.docid;
        const doc = replicatorDb.getDocument(docId);
        if (!doc) {
            res.status(404).json({
                error: 'not_found',
                reason: 'missing'
            });
            return;
        }
        res.json(doc);
    }
    updateReplicatorDoc(req, res) {
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const docId = req.params.docid;
        const doc = req.body;
        const rev = req.query.rev;
        // Check if this is a cancellation
        if (doc.cancel === true) {
            // Stop any running replication for this document
            this.stopReplicationByDocId(docId);
            // Update the document to mark it as cancelled
            const result = replicatorDb.updateDocument(docId, { ...doc, _id: docId }, rev);
            if (result.ok) {
                res.json(result);
            }
            else {
                res.status(400).json(result);
            }
            return;
        }
        // Validate required fields
        if (!doc.source || !doc.target) {
            res.status(400).json({
                error: 'bad_request',
                reason: 'source and target are required'
            });
            return;
        }
        const result = replicatorDb.updateDocument(docId, { ...doc, _id: docId }, rev);
        if (result.ok) {
            // Restart replication with updated configuration
            this.stopReplicationByDocId(docId);
            this.startReplicationFromDoc(doc);
            res.json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    deleteReplicatorDoc(req, res) {
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const docId = req.params.docid;
        const rev = req.query.rev;
        // Stop any running replication for this document
        this.stopReplicationByDocId(docId);
        const result = replicatorDb.deleteDocument(docId, rev);
        if (result.ok) {
            res.json(result);
        }
        else {
            res.status(400).json(result);
        }
    }
    startReplicationFromDoc(doc) {
        // Set up database access for replication engine
        this.replicationEngine.setDatabaseAccess((host, port, database) => this.databaseManager.getDatabase(database) || null, (host, port, database) => this.databaseManager.createOrGetDatabase(database), this.serverUuid);
        // Start replication using the existing replication engine
        this.replicationEngine.startReplication(doc.source, doc.target, {
            continuous: doc.continuous || false,
            filter: doc.filter,
            query_params: doc.query_params,
            doc_ids: doc.doc_ids,
            since: doc.since,
            create_target: doc.create_target,
            checkpoint_interval: doc.checkpoint_interval,
            batch_size: doc.batch_size
        }).catch(error => {
            console.error(`Failed to start replication from document ${doc._id}:`, error);
        });
    }
    stopReplicationByDocId(docId) {
        // Find and stop replication tasks that match this document ID
        const tasks = this.replicationEngine.getTasks();
        for (const task of tasks) {
            if (task.id === docId || task.id.includes(docId)) {
                this.replicationEngine.stopReplication(task.id);
            }
        }
    }
    getSchedulerJobs(req, res) {
        // Return information about scheduled replication jobs
        const tasks = this.replicationEngine.getTasks();
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        const jobs = tasks.map(task => {
            // Try to find the corresponding replicator document
            let docId = task.id;
            if (replicatorDb) {
                const docs = replicatorDb.getAllDocuments();
                const matchingDoc = docs.find(doc => doc.source === task.source && doc.target === task.target);
                if (matchingDoc && matchingDoc._id) {
                    docId = matchingDoc._id;
                }
            }
            return {
                database: '_replicator',
                doc_id: docId,
                id: task.id,
                node: 'couchjs@localhost',
                pid: process.pid,
                source: task.source,
                target: task.target,
                continuous: task.continuous,
                status: task.status,
                start_time: task.startTime.toISOString(),
                last_updated: task.lastCheckpoint?.toISOString() || task.startTime.toISOString(),
                info: {
                    docs_read: task.docs_read || 0,
                    docs_written: task.docs_written || 0,
                    doc_write_failures: task.doc_write_failures || 0,
                    missing_checked: task.missing_checked || 0,
                    missing_found: task.missing_found || 0,
                    checkpoint_interval: task.checkpoint_interval,
                    batch_size: task.batch_size
                }
            };
        });
        res.json({
            total_rows: jobs.length,
            jobs: jobs
        });
    }
    getSchedulerDocs(req, res) {
        // Return information about replication documents and their states
        const replicatorDb = this.databaseManager.getDatabase('_replicator');
        if (!replicatorDb) {
            res.status(404).json({
                error: 'not_found',
                reason: 'Database _replicator does not exist'
            });
            return;
        }
        const tasks = this.replicationEngine.getTasks();
        const docs = replicatorDb.getAllDocuments();
        const schedulerDocs = docs.map(doc => {
            const task = tasks.find(t => t.id === doc._id || (doc._id && t.id.includes(doc._id)));
            return {
                database: '_replicator',
                doc_id: doc._id,
                id: doc._id,
                node: 'couchjs@localhost',
                pid: process.pid,
                source: doc.source,
                target: doc.target,
                continuous: doc.continuous || false,
                status: task ? task.status : 'not_running',
                start_time: task ? task.startTime.toISOString() : null,
                last_updated: task ? (task.lastCheckpoint?.toISOString() || task.startTime.toISOString()) : null,
                info: task ? {
                    docs_read: task.docs_read || 0,
                    docs_written: task.docs_written || 0,
                    doc_write_failures: task.doc_write_failures || 0,
                    missing_checked: task.missing_checked || 0,
                    missing_found: task.missing_found || 0,
                    checkpoint_interval: task.checkpoint_interval,
                    batch_size: task.batch_size
                } : null,
                error: task?.error || null
            };
        });
        res.json({
            total_rows: schedulerDocs.length,
            docs: schedulerDocs
        });
    }
    /**
     * Async disposal method that cleans up the abort controller manager and replication engine
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    async [Symbol.asyncDispose]() {
        await Promise.all([
            this.abortControllerManager[Symbol.asyncDispose](),
            this.replicationEngine[Symbol.asyncDispose]()
        ]);
    }
}
//# sourceMappingURL=replication-controller.js.map