import { InMemoryDatabase } from '../database.js';
describe('InMemoryDatabase - Design Documents and Views', () => {
    let db;
    beforeEach(() => {
        db = new InMemoryDatabase('testdb');
    });
    describe('Design Documents', () => {
        test('should create design document', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
                    }
                }
            };
            const result = db.createDesignDocument(designDoc);
            expect(result.ok).toBe(true);
            expect(result.id).toBe('_design/test');
            expect(result.rev).toBeDefined();
        });
        test('should reject design document with invalid ID', () => {
            const designDoc = {
                _id: 'invalid',
                language: 'javascript',
                views: {}
            };
            const result = db.createDesignDocument(designDoc);
            expect(result.ok).toBe(false);
            expect(result.error).toBe('bad_request');
        });
        test('should get design document', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const retrieved = db.getDesignDocument('_design/test');
            expect(retrieved).toBeDefined();
            expect(retrieved?._id).toBe('_design/test');
            expect(retrieved?.views.by_name).toBeDefined();
        });
        test('should update design document', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
                    }
                }
            };
            const createResult = db.createDesignDocument(designDoc);
            const updatedDoc = {
                _id: '_design/test',
                _rev: createResult.rev,
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc); }'
                    },
                    by_age: {
                        map: 'function(doc) { if (doc.age) emit(doc.age, doc); }'
                    }
                }
            };
            const updateResult = db.updateDesignDocument('_design/test', updatedDoc, createResult.rev);
            expect(updateResult.ok).toBe(true);
            expect(updateResult.rev).not.toBe(createResult.rev);
        });
        test('should delete design document', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {}
            };
            const createResult = db.createDesignDocument(designDoc);
            const deleteResult = db.deleteDesignDocument('_design/test', createResult.rev);
            expect(deleteResult.ok).toBe(true);
            const retrieved = db.getDesignDocument('_design/test');
            expect(retrieved).toBeNull();
        });
    });
    describe('Views', () => {
        beforeEach(() => {
            // Create test documents
            db.createDocument({ name: 'Alice', age: 30, city: 'New York' }, 'alice');
            db.createDocument({ name: 'Bob', age: 25, city: 'Boston' }, 'bob');
            db.createDocument({ name: 'Charlie', age: 35, city: 'New York' }, 'charlie');
            db.createDocument({ name: 'Diana', age: 28, city: 'Chicago' }, 'diana');
        });
        test('should query view with simple map function', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name');
            expect(result.total_rows).toBe(4);
            expect(result.rows).toHaveLength(4);
            // Check that results are sorted by key (name)
            const names = result.rows.map((row) => row.key);
            expect(names).toEqual(['Alice', 'Bob', 'Charlie', 'Diana']);
        });
        test('should query view with key filtering', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name', { key: 'Bob' });
            expect(result.total_rows).toBe(1);
            expect(result.rows[0].key).toBe('Bob');
            expect(result.rows[0].value).toBe(25);
        });
        test('should query view with range filtering', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name', {
                startkey: 'Bob',
                endkey: 'Charlie'
            });
            expect(result.total_rows).toBe(2);
            expect(result.rows.map((row) => row.key)).toEqual(['Bob', 'Charlie']);
        });
        test('should query view with descending order', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name', { descending: true });
            expect(result.total_rows).toBe(4);
            const names = result.rows.map((row) => row.key);
            expect(names).toEqual(['Diana', 'Charlie', 'Bob', 'Alice']);
        });
        test('should query view with limit and skip', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name', {
                limit: 2,
                skip: 1
            });
            expect(result.total_rows).toBe(4);
            expect(result.rows).toHaveLength(2);
            expect(result.offset).toBe(1);
            expect(result.rows.map((row) => row.key)).toEqual(['Bob', 'Charlie']);
        });
        test('should query view with include_docs', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_name', {
                include_docs: true,
                key: 'Alice'
            });
            expect(result.total_rows).toBe(1);
            expect(result.rows[0].doc).toBeDefined();
            expect(result.rows[0].doc?.name).toBe('Alice');
            expect(result.rows[0].doc?.age).toBe(30);
        });
        test('should query view with reduce function', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_city: {
                        map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
                        reduce: 'function(keys, values) { return sum(values); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_city');
            expect(result.total_rows).toBe(1);
            expect(result.rows[0].value).toBe(4); // Total count
        });
        test('should handle view with complex map function', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_city_and_age: {
                        map: 'function(doc) { if (doc.city && doc.age) emit([doc.city, doc.age], doc.name); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            const result = db.queryView('_design/test', 'by_city_and_age');
            expect(result.total_rows).toBe(4);
            // Check that we have compound keys
            const firstRow = result.rows[0];
            expect(Array.isArray(firstRow.key)).toBe(true);
            expect(firstRow.key).toHaveLength(2);
        });
        test('should throw error for non-existent design document', () => {
            expect(() => {
                db.queryView('_design/nonexistent', 'by_name');
            }).toThrow('Design document not found');
        });
        test('should throw error for non-existent view', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { emit(doc.name, doc); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            expect(() => {
                db.queryView('_design/test', 'nonexistent');
            }).toThrow('View not found');
        });
        test('should apply sorting before filtering for correct range queries', () => {
            // Create documents with names that will test sorting order
            db.createDocument({ name: 'Charlie', age: 35 }, 'charlie');
            db.createDocument({ name: 'Alice', age: 30 }, 'alice');
            db.createDocument({ name: 'Bob', age: 25 }, 'bob');
            db.createDocument({ name: 'Diana', age: 28 }, 'diana');
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test range query - should get Bob and Charlie (sorted order)
            const result = db.queryView('_design/test', 'by_name', {
                startkey: 'Bob',
                endkey: 'Charlie'
            });
            expect(result.total_rows).toBe(2);
            // Should be in sorted order: Bob, Charlie
            expect(result.rows[0].key).toBe('Bob');
            expect(result.rows[1].key).toBe('Charlie');
        });
        test('should support group reduction', () => {
            // Clear existing data and create fresh documents with city data
            db.clear();
            db.createDocument({ name: 'Alice', city: 'New York', age: 30 }, 'alice');
            db.createDocument({ name: 'Bob', city: 'Boston', age: 25 }, 'bob');
            db.createDocument({ name: 'Charlie', city: 'New York', age: 35 }, 'charlie');
            db.createDocument({ name: 'Diana', city: 'Boston', age: 28 }, 'diana');
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    count_by_city: {
                        map: 'function(doc) { if (doc.city) emit(doc.city, 1); }',
                        reduce: 'function(keys, values) { return sum(values); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test group reduction
            const result = db.queryView('_design/test', 'count_by_city', {
                group: true
            });
            expect(result.total_rows).toBe(2);
            expect(result.rows).toHaveLength(2);
            // Should have one result per city
            const cityCounts = result.rows.reduce((acc, row) => {
                acc[row.key] = row.value;
                return acc;
            }, {});
            expect(cityCounts['New York']).toBe(2);
            expect(cityCounts['Boston']).toBe(2);
        });
        test('should support group_level reduction', () => {
            // Clear existing data and create fresh documents with hierarchical data
            db.clear();
            db.createDocument({ name: 'Alice', city: 'New York', state: 'NY', age: 30 }, 'alice');
            db.createDocument({ name: 'Bob', city: 'Boston', state: 'MA', age: 25 }, 'bob');
            db.createDocument({ name: 'Charlie', city: 'New York', state: 'NY', age: 35 }, 'charlie');
            db.createDocument({ name: 'Diana', city: 'Boston', state: 'MA', age: 28 }, 'diana');
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    count_by_location: {
                        map: 'function(doc) { if (doc.state && doc.city) emit([doc.state, doc.city], 1); }',
                        reduce: 'function(keys, values) { return sum(values); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test group_level 1 (group by state only)
            const result = db.queryView('_design/test', 'count_by_location', {
                group_level: 1
            });
            expect(result.total_rows).toBe(2);
            expect(result.rows).toHaveLength(2);
            // Should have one result per state
            const stateCounts = result.rows.reduce((acc, row) => {
                acc[row.key[0]] = row.value;
                return acc;
            }, {});
            expect(stateCounts['NY']).toBe(2);
            expect(stateCounts['MA']).toBe(2);
        });
        test('should support document ID range filtering', () => {
            // Clear existing data and create fresh documents with specific IDs
            db.clear();
            db.createDocument({ name: 'Alice', age: 30 }, 'alice');
            db.createDocument({ name: 'Bob', age: 25 }, 'bob');
            db.createDocument({ name: 'Charlie', age: 35 }, 'charlie');
            db.createDocument({ name: 'Diana', age: 28 }, 'diana');
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test document ID range filtering
            const result = db.queryView('_design/test', 'by_name', {
                startkey_docid: 'bob',
                endkey_docid: 'charlie'
            });
            expect(result.total_rows).toBe(2);
            expect(result.rows[0].id).toBe('bob');
            expect(result.rows[1].id).toBe('charlie');
        });
        test('should include update_seq when requested', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test without update_seq
            const result1 = db.queryView('_design/test', 'by_name');
            expect(result1.update_seq).toBeUndefined();
            // Test with update_seq
            const result2 = db.queryView('_design/test', 'by_name', {
                update_seq: true
            });
            expect(result2.update_seq).toBeDefined();
            expect(typeof result2.update_seq).toBe('number');
        });
        test('should handle stale parameter', () => {
            const designDoc = {
                _id: '_design/test',
                language: 'javascript',
                views: {
                    by_name: {
                        map: 'function(doc) { if (doc.name) emit(doc.name, doc.age); }'
                    }
                }
            };
            db.createDesignDocument(designDoc);
            // Test stale=ok
            const result1 = db.queryView('_design/test', 'by_name', {
                stale: 'ok'
            });
            expect(result1.total_rows).toBe(4);
            // Test stale=update_after
            const result2 = db.queryView('_design/test', 'by_name', {
                stale: 'update_after'
            });
            expect(result2.total_rows).toBe(4);
        });
    });
});
//# sourceMappingURL=database-views.test.js.map