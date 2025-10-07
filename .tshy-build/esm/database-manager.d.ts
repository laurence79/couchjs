import { InMemoryDatabase } from './database.js';
export declare class DatabaseManager {
    private databases;
    /**
     * Get a database by name
     */
    getDatabase(name: string): InMemoryDatabase | undefined;
    /**
     * Create a new database with the given name
     */
    createDatabase(name: string): InMemoryDatabase;
    /**
     * Check if a database exists
     */
    hasDatabase(name: string): boolean;
    /**
     * Delete a database by name
     */
    deleteDatabase(name: string): boolean;
    /**
     * Get all database names
     */
    getAllDatabaseNames(): string[];
    /**
     * Get all databases
     */
    getAllDatabases(): InMemoryDatabase[];
    /**
     * Clear all databases and dispose of them properly
     */
    clearAllDatabases(): void;
    /**
     * Async disposal method that clears all databases
     * This implements Symbol.asyncDispose for automatic cleanup
     */
    [Symbol.asyncDispose](): Promise<void>;
    /**
     * Get the number of databases
     */
    getDatabaseCount(): number;
    /**
     * Create or get a database (useful for replication targets)
     */
    createOrGetDatabase(name: string): InMemoryDatabase;
}
//# sourceMappingURL=database-manager.d.ts.map