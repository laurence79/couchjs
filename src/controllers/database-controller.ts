import { Request, Response, Application } from 'express';
import { InMemoryDatabase } from '../database.js';

export class DatabaseController {
  constructor(
    private databases: Map<string, InMemoryDatabase>
  ) {}

  apply(app: Application): void {
    // Database operations
    app.get('/_all_dbs', this.getAllDatabases.bind(this));
    app.put('/:db', this.createDatabase.bind(this));
    app.get('/:db', this.getDatabaseInfo.bind(this));
    app.delete('/:db', this.deleteDatabase.bind(this));
  }

  getAllDatabases(req: Request, res: Response): void {
    const dbNames = Array.from(this.databases.keys());
    res.json(dbNames);
  }

  createDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    if (this.databases.has(dbName)) {
      res.status(412).json({
        error: 'file_exists',
        reason: 'The database could not be created, the file already exists.'
      });
      return;
    }

    this.databases.set(dbName, new InMemoryDatabase(dbName));
    res.status(201).json({ ok: true });
  }

  getDatabaseInfo(req: Request, res: Response): void {
    const dbName = req.params.db;
    const database = this.databases.get(dbName);
    
    if (!database) {
      res.status(404).json({
        error: 'not_found',
        reason: 'no_db_file'
      });
      return;
    }

    res.json(database.getInfo());
  }

  deleteDatabase(req: Request, res: Response): void {
    const dbName = req.params.db;
    
    if (!this.databases.has(dbName)) {
      res.status(404).json({
        error: 'not_found',
        reason: 'missing'
      });
      return;
    }

    this.databases.delete(dbName);
    res.json({ ok: true });
  }
}
