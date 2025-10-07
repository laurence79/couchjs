import { InMemoryDatabase } from './database.js';

export class DatabaseManager {
  private databases: Map<string, InMemoryDatabase> = new Map();

  /**
   * Get a database by name
   */
  getDatabase(name: string): InMemoryDatabase | undefined {
    return this.databases.get(name);
  }

  /**
   * Create a new database with the given name
   */
  createDatabase(name: string): InMemoryDatabase {
    const database = new InMemoryDatabase(name);
    this.databases.set(name, database);
    return database;
  }

  /**
   * Check if a database exists
   */
  hasDatabase(name: string): boolean {
    return this.databases.has(name);
  }

  /**
   * Delete a database by name
   */
  deleteDatabase(name: string): boolean {
    return this.databases.delete(name);
  }

  /**
   * Get all database names
   */
  getAllDatabaseNames(): string[] {
    return Array.from(this.databases.keys());
  }

  /**
   * Get all databases
   */
  getAllDatabases(): InMemoryDatabase[] {
    return Array.from(this.databases.values());
  }

  /**
   * Clear all databases and dispose of them properly
   */
  clearAllDatabases(): void {
    // Dispose of all databases
    for (const database of this.databases.values()) {
      if (typeof (database as any)[Symbol.asyncDispose] === 'function') {
        (database as any)[Symbol.asyncDispose]();
      }
    }
    this.databases.clear();
  }

  /**
   * Async disposal method that clears all databases
   * This implements Symbol.asyncDispose for automatic cleanup
   */
  async [Symbol.asyncDispose](): Promise<void> {
    // Dispose of all databases
    const disposePromises = Array.from(this.databases.values()).map(database => {
      if (typeof (database as any)[Symbol.asyncDispose] === 'function') {
        return (database as any)[Symbol.asyncDispose]();
      }
      return Promise.resolve();
    });
    
    await Promise.all(disposePromises);
    this.databases.clear();
  }

  /**
   * Get the number of databases
   */
  getDatabaseCount(): number {
    return this.databases.size;
  }

  /**
   * Create or get a database (useful for replication targets)
   */
  createOrGetDatabase(name: string): InMemoryDatabase {
    let database = this.databases.get(name);
    if (!database) {
      database = this.createDatabase(name);
    }
    return database;
  }
}
