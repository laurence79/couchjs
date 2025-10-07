export class ChangesFeedController {
    constructor(databaseManager) {
        this.databaseManager = databaseManager;
        this.activeConnections = new Set();
    }
    apply(app) {
        // Changes feed operations
        app.get('/:db/_changes', this.getChanges.bind(this));
    }
    cleanupConnection(connection) {
        // Clear all timers for this connection
        connection.timers.forEach(timer => {
            clearTimeout(timer);
            clearInterval(timer);
        });
        connection.timers.length = 0;
        // Unsubscribe from changes feed if this connection has a subscription
        if (connection.subscription) {
            // Get the database to unsubscribe from changes feed
            const dbName = connection.req.params.db;
            const database = this.databaseManager.getDatabase(dbName);
            if (database) {
                database.getChangesFeed().unsubscribe(connection.subscription.id);
            }
        }
        // Gracefully close the response if it's still open
        if (!connection.res.headersSent && !connection.res.destroyed) {
            connection.res.end();
        }
        // Remove from active connections
        this.activeConnections.delete(connection);
    }
    /**
     * Async disposal method that cleans up all active connections
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    async [Symbol.asyncDispose]() {
        // Clear all active connections
        for (const connection of this.activeConnections) {
            this.cleanupConnection(connection);
        }
    }
    getChanges(req, res) {
        const dbName = req.params.db;
        const database = this.databaseManager.getDatabase(dbName);
        if (!database) {
            res.status(404).json({
                error: 'not_found',
                reason: 'no_db_file'
            });
            return;
        }
        const options = {
            include_docs: req.query.include_docs === 'true',
            descending: req.query.descending === 'true',
            since: req.query.since,
            limit: req.query.limit ? parseInt(req.query.limit) : undefined,
            feed: req.query.feed || 'normal',
            timeout: req.query.timeout ? parseInt(req.query.timeout) : undefined,
            heartbeat: req.query.heartbeat ? parseInt(req.query.heartbeat) : undefined,
            filter: req.query.filter,
            doc_ids: req.query.doc_ids ? JSON.parse(req.query.doc_ids) : undefined,
            conflicts: req.query.conflicts === 'true',
            style: req.query.style || 'main_only'
        };
        // Handle different feed types
        if (options.feed === 'longpoll') {
            this.handleLongPollChanges(database, options, req, res);
        }
        else if (options.feed === 'continuous') {
            this.handleContinuousChanges(database, options, req, res);
        }
        else if (options.feed === 'eventsource') {
            this.handleEventSourceChanges(database, options, req, res);
        }
        else {
            // Normal feed - immediate response
            res.json(database.changes(options));
        }
    }
    handleLongPollChanges(database, options, req, res) {
        const timeout = options.timeout || 60000; // Default 60 seconds
        const startTime = Date.now();
        const timers = [];
        const connection = { req, res, timers };
        this.activeConnections.add(connection);
        const checkForChanges = () => {
            // Check if response is still writable (not closed/destroyed)
            if (res.destroyed || res.headersSent) {
                this.cleanupConnection(connection);
                return;
            }
            const result = database.changes(options);
            // If we have changes or timeout reached, return immediately
            if (result.results.length > 0 || (Date.now() - startTime) >= timeout) {
                if (!res.destroyed && !res.headersSent) {
                    res.json(result);
                }
                this.cleanupConnection(connection);
                return;
            }
            // No changes yet, check again in 100ms
            const timer = setTimeout(checkForChanges, 100);
            timer.unref(); // Don't keep process alive
            timers.push(timer);
        };
        // Clean up on connection close
        req.on('close', () => {
            this.cleanupConnection(connection);
        });
        // Start checking for changes
        checkForChanges();
    }
    handleContinuousChanges(database, options, req, res) {
        // Set headers for streaming
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        const changesFeed = database.getChangesFeed();
        const subscription = changesFeed.subscribe({
            ...options,
            heartbeat: options.heartbeat || 30000,
            timeout: options.timeout || 0 // No timeout for continuous
        });
        const connection = { req, res, timers: [], subscription };
        this.activeConnections.add(connection);
        // Handle heartbeat events
        subscription.emitter.on('heartbeat', () => {
            if (!res.destroyed && !res.headersSent) {
                res.write('\n');
            }
        });
        // Handle change events
        subscription.emitter.on('change', (change) => {
            if (!res.destroyed && !res.headersSent) {
                const result = {
                    results: [change],
                    last_seq: change.seq
                };
                res.write(JSON.stringify(result) + '\n');
            }
        });
        // Handle timeout events
        subscription.emitter.on('timeout', () => {
            if (!res.destroyed && !res.headersSent) {
                res.end();
            }
        });
        // Clean up on connection close
        req.on('close', () => {
            this.cleanupConnection(connection);
        });
    }
    handleEventSourceChanges(database, options, req, res) {
        // Set headers for Server-Sent Events
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Cache-Control');
        const changesFeed = database.getChangesFeed();
        const subscription = changesFeed.subscribe({
            ...options,
            heartbeat: options.heartbeat || 30000,
            timeout: options.timeout || 0 // No timeout for eventsource
        });
        const connection = { req, res, timers: [], subscription };
        this.activeConnections.add(connection);
        // Handle heartbeat events
        subscription.emitter.on('heartbeat', () => {
            if (!res.destroyed && !res.headersSent) {
                res.write('data: {"heartbeat": true}\n\n');
            }
        });
        // Handle change events
        subscription.emitter.on('change', (change) => {
            if (!res.destroyed && !res.headersSent) {
                const result = {
                    results: [change],
                    last_seq: change.seq
                };
                res.write(`data: ${JSON.stringify(result)}\n\n`);
            }
        });
        // Handle timeout events
        subscription.emitter.on('timeout', () => {
            if (!res.destroyed && !res.headersSent) {
                res.end();
            }
        });
        // Clean up on connection close
        req.on('close', () => {
            this.cleanupConnection(connection);
        });
    }
}
//# sourceMappingURL=changes-feed-controller.js.map