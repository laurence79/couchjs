import { ReplicationTargetFactory } from './replication-target.js';
import { ReplicationCoordinator } from './replication-coordinator.js';
export class ReplicationEngine {
    constructor(abortControllerManager) {
        this.tasks = new Map();
        this.activeTasks = new Map();
        this.taskCounter = 0;
        this.abortControllerManager = abortControllerManager;
        this.coordinator = new ReplicationCoordinator(abortControllerManager);
    }
    /**
     * Start a replication task
     */
    async startReplication(source, target, options = {}) {
        const taskId = `repl_${++this.taskCounter}`;
        const sessionId = this.generateSessionId();
        const task = {
            id: taskId,
            sessionId: sessionId,
            source,
            target,
            continuous: options.continuous || false,
            filter: options.filter,
            query_params: options.query_params,
            doc_ids: options.doc_ids,
            since: options.since || '0',
            create_target: options.create_target || false,
            checkpoint_interval: options.checkpoint_interval || 5000, // Default 5 seconds
            batch_size: options.batch_size || 100, // Default 100 documents
            status: 'running',
            startTime: new Date(),
            docs_read: 0,
            docs_written: 0,
            doc_write_failures: 0,
            missing_checked: 0,
            missing_found: 0,
        };
        this.tasks.set(taskId, task);
        if (task.continuous) {
            // For continuous replication, start the process but don't wait
            this.performReplication(task, sessionId);
        }
        else {
            // For one-time replication, wait for completion
            await this.performReplication(task, sessionId);
        }
        return {
            ok: true,
            session_id: sessionId,
            source_last_seq: task.since,
        };
    }
    /**
     * Stop a replication task
     */
    stopReplication(taskId) {
        const task = this.tasks.get(taskId);
        if (task) {
            task.status = 'cancelled';
            const timer = this.activeTasks.get(taskId);
            if (timer) {
                clearTimeout(timer);
                this.activeTasks.delete(taskId);
            }
        }
    }
    /**
     * Get all replication tasks
     */
    getTasks() {
        return Array.from(this.tasks.values());
    }
    /**
     * Get a specific replication task
     */
    getTask(taskId) {
        return this.tasks.get(taskId) || null;
    }
    /**
     * Set database access functions for local database operations
     */
    setDatabaseAccess(getDatabaseFn, createDatabaseFn, currentServerUuid) {
        this.getDatabaseFn = getDatabaseFn;
        this.createDatabaseFn = createDatabaseFn;
        this.currentServerUuid = currentServerUuid;
    }
    /**
     * Clear all replication tasks
     */
    clear() {
        // Stop all replication tasks
        for (const taskId of this.tasks.keys()) {
            this.stopReplication(taskId);
        }
        // Clear all active tasks (timers)
        for (const timer of this.activeTasks.values()) {
            clearTimeout(timer);
        }
        this.activeTasks.clear();
        // Clear all tasks
        this.tasks.clear();
    }
    async performReplication(task, sessionId) {
        await this.abortControllerManager.track(`replication_${task.id}`, async (controller) => {
            return await this.performReplicationInternal(task, sessionId, controller);
        });
    }
    async performReplicationInternal(task, sessionId, abortController) {
        try {
            console.log(`Starting replication: ${task.source} -> ${task.target}`);
            // Create replication targets using the factory (without abort controller for target creation)
            const sourceTarget = await ReplicationTargetFactory.create(task.source, this.getDatabaseFn, this.currentServerUuid);
            const targetTarget = await ReplicationTargetFactory.create(task.target, this.getDatabaseFn, this.currentServerUuid);
            // Perform the actual replication using the coordinator
            const result = await this.coordinator.replicate(sourceTarget, targetTarget, {
                since: task.since,
                batchSize: task.batch_size,
                createTarget: task.create_target,
                sessionId: task.sessionId,
                sourceUrl: task.source,
                targetUrl: task.target,
                abortController: abortController
            });
            console.log(`Replication completed: ${result.docsRead} read, ${result.docsWritten} written, ${result.docWriteFailures} failures`);
            // Update task statistics
            task.docs_read = (task.docs_read || 0) + result.docsRead;
            task.docs_written = (task.docs_written || 0) + result.docsWritten;
            task.doc_write_failures = (task.doc_write_failures || 0) + result.docWriteFailures;
            task.lastCheckpoint = new Date();
            // Update the since parameter to the latest sequence from the changes feed
            // For continuous replication, we need to track the last processed sequence
            if (result.lastSeq) {
                task.since = result.lastSeq;
            }
            if (task.continuous) {
                // For continuous replication, schedule the next replication
                const timer = setTimeout(() => {
                    // Check if the task is still active before starting a new replication cycle
                    if (this.tasks.has(task.id) && task.status === 'running') {
                        this.performReplication(task, sessionId);
                    }
                }, task.checkpoint_interval);
                // Don't keep the process alive if this is the only timer
                timer.unref();
                this.activeTasks.set(task.id, timer);
                task.status = 'running';
            }
            else {
                // For one-time replication, mark as completed
                task.status = 'completed';
            }
        }
        catch (error) {
            // Check if this is an expected abort (when server is stopping)
            if (error instanceof Error && error.message.includes('aborted')) {
                console.log(`Replication aborted (expected): ${error.message}`);
                task.status = 'cancelled';
                task.error = 'Replication cancelled';
                // Clear any pending timer for continuous replication
                const timer = this.activeTasks.get(task.id);
                if (timer) {
                    clearTimeout(timer);
                    this.activeTasks.delete(task.id);
                }
                // Don't throw for aborts - they're expected when server stops
                return;
            }
            console.error(`Replication failed: ${error}`);
            task.status = 'failed';
            task.error = error instanceof Error ? error.message : 'Unknown error';
            throw error; // Re-throw the error so it can be caught by the caller
        }
    }
    generateSessionId() {
        return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
    /**
     * Async disposal method that clears all replication tasks
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    async [Symbol.asyncDispose]() {
        this.clear();
    }
}
//# sourceMappingURL=replication-engine.js.map