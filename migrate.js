'use strict';
// Usage: node migrate.js   (migrations also run automatically whenever the server or any script opens the database)
console.log('Schema version: ' + require('./db').schemaVersion);
