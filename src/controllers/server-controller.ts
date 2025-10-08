import express, { Request, Response, Application } from 'express';
import { v4 as uuidv4 } from 'uuid';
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
    
    // UUID generation endpoint
    app.get('/_uuids', this.getUuids.bind(this));
    
    // Non-CouchDB utility endpoints (must come before parameterized routes) - use JSON parser
    app.post('/_reset', express.json(), this.resetServer.bind(this));
  }

  getServerInfo(req: Request, res: Response): void {
    const info: CouchServerInfo = {
      couchdb: 'Welcome',
      version: '3.2.2-couchjs',
      git_sha: 'c298091a4',
      uuid: this.serverUuid,
      features: ['scheduler'],
      vendor: {
        name: 'CouchJS'
      }
    };
    res.json(info);
  }

  healthCheck(req: Request, res: Response): void {
    res.status(200).json({ status: 'ok' });
  }

  getUuids(req: Request, res: Response): void {
    const MAX_UUID_COUNT = 1000;
    const countParam = parseInt(req.query.count as string);
    const count = isNaN(countParam) ? 1 : Math.min(countParam, MAX_UUID_COUNT);

    if (count < 1) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'count must be a positive integer'
      });
      return;
    }

    const uuids = Array.from({ length: count }, () => uuidv4());
    res.json({ uuids });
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
