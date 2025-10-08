import express, { Request, Response, Application } from 'express';
import { CouchServerInfo } from '../types.js';
import { DatabaseManager } from '../database-manager.js';

export class ServerController {
  constructor(
    private databaseManager: DatabaseManager,
    private serverUuid: string
  ) {}

  apply(app: Application): void {
    // Server info
    app.get('/', this.getServerInfo.bind(this));
    
    // Health check endpoint
    app.get('/_up', this.healthCheck.bind(this));
    
    // Non-CouchDB utility endpoints (must come before parameterized routes) - use JSON parser
    app.post('/_reset', express.json(), this.resetServer.bind(this));
  }

  getServerInfo(req: Request, res: Response): void {
    const info: CouchServerInfo = {
      couchdb: 'Welcome',
      version: '3.2.2',
      git_sha: 'c298091a4',
      uuid: this.serverUuid,
      features: ['access-ready', 'partitioned', 'pluggable-storage-engines', 'reshard', 'scheduler'],
      vendor: {
        name: 'The Apache Software Foundation'
      }
    };
    res.json(info);
  }

  healthCheck(req: Request, res: Response): void {
    res.status(200).json({ status: 'ok' });
  }

  resetServer(req: Request, res: Response): void {
    this.databaseManager.clearAllDatabases();
    res.json({ 
      ok: true, 
      message: 'Server reset successfully',
      timestamp: new Date().toISOString()
    });
  }
}
