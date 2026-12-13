// Vantum Vault core (BETA, unaudited).
//
// Sealing a secret:
//   1. A random 64-byte seed deterministically generates an ML-KEM-1024 key pair.
//   2. ML-KEM-1024 encapsulates a shared secret to that public key.
//   3. HKDF-SHA256 turns the shared secret (plus an optional passphrase,
//      stretched with PBKDF2-SHA256) into an AES-256-GCM key that encrypts the
//      secret on this device.
//   4. The 64-byte seed is split with Shamir secret sharing (default 2-of-3).
//      Only the sealed box and the shares leave this function; the seed, the
//      ML-KEM secret key and the AES key are never stored or sent anywhere.
//
// Opening needs the sealed box, enough shares and the passphrase (if one was set).

import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import { split, combine } from 'shamir-secret-sharing'

export const FORMAT = 'vantum-vault'
export const VERSION = 1
export const PBKDF2_ITERATIONS = 600000
const INFO = 'vantum-vault-v1'
const SHARE_RE = /^vantum1-([0-9a-f]{8})-([0-9a-f]+)$/

const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: true })
const subtle = globalThis.crypto.subtle

const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('')
const unhex = (s) => {
  if (s.length % 2) throw new Error('Bad share code')
  const out = new Uint8Array(s.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16)
  return out
}
const b64 = (u8) => {
  let s = ''
  for (const b of u8) s += String.fromCharCode(b)
  return btoa(s)
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const concat = (a, b) => {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

async function boxIdOf(kemCt) {
  const digest = new Uint8Array(await subtle.digest('SHA-256', kemCt))
  return hex(digest).slice(0, 8)
}

async function deriveKey(sharedSecret, passphrase, salt, iterations) {
  let ikm = sharedSecret
  if (passphrase) {
    const pw = await subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
    const stretched = new Uint8Array(
      await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, pw, 256)
    )
    ikm = concat(sharedSecret, stretched)
  }
  const base = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey'])
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(INFO) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** Normalizes a share typed or pasted by a person: drops spaces, dashes inside the hex, case. */
export function normalizeShare(code) {
  const compact = String(code || '').trim().toLowerCase().replace(/\s+/g, '')
  const m = /^vantum1-([0-9a-f]{8})-([0-9a-f-]+)$/.exec(compact)
  if (!m) return compact
  return 'vantum1-' + m[1] + '-' + m[2].replace(/-/g, '')
}

export function parseShare(code) {
  const m = SHARE_RE.exec(normalizeShare(code))
  if (!m) throw new Error('That does not look like a Vantum share code.')
  return { boxId: m[1], bytes: unhex(m[2]) }
}

/**
 * Seal `secret` (a string). Returns { box, shares } where `box` is a plain
 * object to save as JSON and `shares` are text codes to hand out separately.
 */
export async function seal(secret, { shares = 3, threshold = 2, passphrase = '' } = {}) {
  if (typeof secret !== 'string' || !secret.trim()) throw new Error('Enter something to seal.')
  if (!Number.isInteger(shares) || !Number.isInteger(threshold) || threshold < 2 || shares < threshold || shares > 10) {
    throw new Error('Choose between 2 and 10 shares, with at least 2 needed to open.')
  }

  const seed = rand(64)
  const { publicKey } = ml_kem1024.keygen(seed)
  const { cipherText: kemCt, sharedSecret } = ml_kem1024.encapsulate(publicKey)

  const salt = rand(16)
  const iv = rand(12)
  const iterations = passphrase ? PBKDF2_ITERATIONS : 0
  const id = await boxIdOf(kemCt)
  const key = await deriveKey(sharedSecret, passphrase, salt, iterations)
  const ct = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(INFO + ':' + id) }, key, enc.encode(secret))
  )

  const parts = await split(seed, shares, threshold)
  seed.fill(0)
  sharedSecret.fill(0)

  return {
    box: {
      format: FORMAT,
      version: VERSION,
      id,
      kem: 'ML-KEM-1024',
      cipher: 'AES-256-GCM',
      kdf: passphrase ? 'PBKDF2-SHA256 + HKDF-SHA256' : 'HKDF-SHA256',
      iterations,
      passphrase: Boolean(passphrase),
      threshold,
      shares,
      kemCiphertext: b64(kemCt),
      salt: b64(salt),
      iv: b64(iv),
      ciphertext: b64(ct),
      created: new Date().toISOString()
    },
    shares: parts.map((p) => 'vantum1-' + id + '-' + hex(p))
  }
}

export function parseBox(input) {
  let box = input
  if (typeof input === 'string') {
    try {
      box = JSON.parse(input)
    } catch (e) {
      throw new Error('The sealed box is not valid. Paste the whole file content.')
    }
  }
  if (!box || box.format !== FORMAT || box.version !== VERSION) throw new Error('This is not a Vantum sealed box.')
  for (const k of ['id', 'kemCiphertext', 'salt', 'iv', 'ciphertext']) {
    if (typeof box[k] !== 'string' || !box[k]) throw new Error('The sealed box is incomplete.')
  }
  return box
}

/** Open a sealed box with share codes (and passphrase, if one was used). Returns the secret. */
export async function open(boxInput, shareCodes, passphrase = '') {
  const box = parseBox(boxInput)
  const kemCt = unb64(box.kemCiphertext)
  if ((await boxIdOf(kemCt)) !== box.id) throw new Error('The sealed box has been changed or damaged.')

  const seen = new Set()
  const parts = []
  for (const code of shareCodes) {
    if (!String(code || '').trim()) continue
    const s = parseShare(code)
    if (s.boxId !== box.id) throw new Error('One of the shares belongs to a different sealed box.')
    const key = hex(s.bytes)
    if (seen.has(key)) continue
    seen.add(key)
    parts.push(s.bytes)
  }
  if (parts.length < (box.threshold || 2)) {
    throw new Error('You need at least ' + (box.threshold || 2) + ' different shares to open this box.')
  }
  if (box.passphrase && !passphrase) throw new Error('This box was sealed with a passphrase. Enter it to open.')

  const seed = await combine(parts)
  if (seed.length !== 64) throw new Error('These shares do not fit together.')
  const { secretKey } = ml_kem1024.keygen(seed)
  const sharedSecret = ml_kem1024.decapsulate(kemCt, secretKey)
  const key = await deriveKey(sharedSecret, box.passphrase ? passphrase : '', unb64(box.salt), box.iterations || 0)
  seed.fill(0)
  secretKey.fill(0)
  sharedSecret.fill(0)

  let plain
  try {
    plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode(INFO + ':' + box.id) },
      key,
      unb64(box.ciphertext)
    )
  } catch (e) {
    throw new Error('Could not open the box. Check the shares and the passphrase.')
  }
  return dec.decode(plain)
}
