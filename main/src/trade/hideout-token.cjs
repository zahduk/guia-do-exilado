'use strict';

// Time the hideout token ends (ms); 0 when it cannot be read.
function tokenExp(token) {
  try {
    return Number(JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')).exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

module.exports = { tokenExp };
