'use strict';
// Update signatures: the GitHub page gives the file and its SHA-256, but anyone holding the GitHub account could
// publish both. The .sig is made with a private key kept off GitHub; the app only knows the public key below.
const crypto = require('node:crypto');

/**
 * Ed25519 public key (PEM) of the maintainer. Generate the pair with:
 *   node scripts/sign-release.mjs --keygen <folder outside the repository>
 * and paste the printed public key here. Empty = signatures are not checked yet (the SHA-256 still is).
 */
const UPDATE_PUBLIC_KEY = '';

/**
 * Publisher name on the Authenticode certificate of the EXEs (as Windows shows it, e.g. "SignPath Foundation").
 * Empty = the EXEs are not code-signed yet, so the check is skipped.
 */
const EXPECTED_SIGNER = '';

const SIG_SUFFIX = '.sig';

/** What is signed: the release tag, the file name and its SHA-256 (a signature never fits another version). */
function signedMessage({ tag, name, sha256 }) {
  return Buffer.from(['guia-do-exilado-update/1', String(tag), String(name), String(sha256).toLowerCase()].join('\n'), 'utf8');
}

function signRelease({ tag, name, sha256 }, privateKeyPem) {
  return crypto.sign(null, signedMessage({ tag, name, sha256 }), crypto.createPrivateKey(privateKeyPem)).toString('base64');
}

/** true only for a valid signature by `publicKeyPem` over this tag, file name and hash. */
function verifyRelease({ tag, name, sha256, signature }, publicKeyPem) {
  try {
    const sig = Buffer.from(String(signature || '').trim(), 'base64');
    if (sig.length !== 64) return false;
    const key = crypto.createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    return crypto.verify(null, signedMessage({ tag, name, sha256 }), key, sig);
  } catch {
    return false;
  }
}

module.exports = { UPDATE_PUBLIC_KEY, EXPECTED_SIGNER, SIG_SUFFIX, signedMessage, signRelease, verifyRelease };
