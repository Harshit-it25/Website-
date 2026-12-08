'use strict';
// Usage: node backup.js   (also runs automatically every 24 h while the server is up)
require('./db').backup().then(f => console.log('Backup written: ' + f));
