import { InMemoryDatabase } from './database.js';
export class DatabaseManager {
    constructor() {
        this.databases = new Map();
    }
    /**
     * Get a database by name
     */
    getDatabase(name) {
        return this.databases.get(name);
    }
    /**
     * Create a new database with the given name
     */
    createDatabase(name) {
        const database = new InMemoryDatabase(name);
        this.databases.set(name, database);
        return database;
    }
    /**
     * Check if a database exists
     */
    hasDatabase(name) {
        return this.databases.has(name);
    }
    /**
     * Delete a database by name
     */
    deleteDatabase(name) {
        return this.databases.delete(name);
    }
    /**
     * Get all database names
     */
    getAllDatabaseNames() {
        return Array.from(this.databases.keys());
    }
    /**
     * Get all databases
     */
    getAllDatabases() {
        return Array.from(this.databases.values());
    }
    /**
     * Clear all databases and dispose of them properly
     */
    clearAllDatabases() {
        // Dispose of all databases
        for (const database of this.databases.values()) {
            if (typeof database[Symbol.asyncDispose] === 'function') {
                database[Symbol.asyncDispose]();
            }
        }
        this.databases.clear();
    }
    /**
     * Async disposal method that clears all databases
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    async [Symbol.asyncDispose]() {
        // Dispose of all databases
        const disposePromises = Array.from(this.databases.values()).map(database => {
            if (typeof database[Symbol.asyncDispose] === 'function') {
                return database[Symbol.asyncDispose]();
            }
            return Promise.resolve();
        });
        await Promise.all(disposePromises);
        this.databases.clear();
    }
    /**
     * Get the number of databases
     */
    getDatabaseCount() {
        return this.databases.size;
    }
    /**
     * Create or get a database (useful for replication targets)
     */
    createOrGetDatabase(name) {
        let database = this.databases.get(name);
        if (!database) {
            database = this.createDatabase(name);
        }
        return database;
    }
}
//# sourceMappingURL=database-manager.js.map