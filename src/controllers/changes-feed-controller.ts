import { Request, Response, Application } from 'express';
import { DatabaseManager } from '../database-manager.js';
import { Database } from '../database.js';
import { ChangesOptions } from '../types.js';
import { AuthMiddleware } from '../auth-middleware.js';

export class ChangesFeedController {
  private activeConnections: Set<{ req: Request; res: Response; timers: NodeJS.Timeout[] }> = new Set();

  constructor(
    private databaseManager: DatabaseManager,
    private authMiddleware?: AuthMiddleware
  ) {}

  apply(app: Application): void {
    // Changes feed operations
    app.get('/:db/_changes', this.getChanges.bind(this));
  }

  private cleanupConnection(connection: { req: Request; res: Response; timers: NodeJS.Timeout[]; subscription?: any }): void {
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
  async [Symbol.asyncDispose](): Promise<void> {
    // Clear all active connections
    for (const connection of this.activeConnections) {
      this.cleanupConnection(connection);
    }
  }

  getChanges(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databaseManager.getDatabase(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    const options: ChangesOptions = {
      include_docs: req.query.include_docs === 'true',
      descending: req.query.descending === 'true',
      since: req.query.since as string,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
      feed: (req.query.feed as any) || 'normal',
      timeout: req.query.timeout ? parseInt(req.query.timeout as string) : undefined,
      heartbeat: req.query.heartbeat ? parseInt(req.query.heartbeat as string) : undefined,
      filter: req.query.filter as string,
      doc_ids: req.query.doc_ids ? JSON.parse(req.query.doc_ids as string) : undefined,
      conflicts: req.query.conflicts === 'true',
      style: (req.query.style as any) || 'main_only'
    };

    // Handle different feed types
    if (options.feed === 'longpoll') {
      this.handleLongPollChanges(database, options, req, res);
    } else if (options.feed === 'continuous') {
      this.handleContinuousChanges(database, options, req, res);
    } else if (options.feed === 'eventsource') {
      this.handleEventSourceChanges(database, options, req, res);
    } else {
      // Normal feed - immediate response
      res.json(database.changes(options));
    }
  }

  private handleLongPollChanges(database: Database, options: ChangesOptions, req: Request, res: Response): void {
    const timeout = options.timeout || 60000; // Default 60 seconds
    const startTime = Date.now();
    const timers: NodeJS.Timeout[] = [];
    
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

  private handleContinuousChanges(database: Database, options: ChangesOptions, req: Request, res: Response): void {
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
    subscription.emitter.on('change', (change: any) => {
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

  private handleEventSourceChanges(database: Database, options: ChangesOptions, req: Request, res: Response): void {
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
    subscription.emitter.on('change', (change: any) => {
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
