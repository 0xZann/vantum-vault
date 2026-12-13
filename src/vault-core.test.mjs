import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seal, open, parseShare, normalizeShare } from './vault-core.js'

const SEED_PHRASE = 'abandon ability able about above absent absorb abstract absurd abuse access accident'

test('seal then open with every pair of 2-of-3 shares', async () => {
  const { box, shares } = await seal(SEED_PHRASE)
  assert.equal(shares.length, 3)
  assert.equal(box.kem, 'ML-KEM-1024')
  assert.ok(!JSON.stringify(box).includes('abandon'))
  for (const pair of [[0, 1], [0, 2], [1, 2]]) {
    assert.equal(await open(box, pair.map((i) => shares[i])), SEED_PHRASE)
  }
  assert.equal(await open(JSON.stringify(box), shares), SEED_PHRASE)
})

test('one share is not enough', async () => {
  const { box, shares } = await seal(SEED_PHRASE)
  await assert.rejects(open(box, [shares[0]]), /at least 2/)
  await assert.rejects(open(box, [shares[0], shares[0]]), /at least 2/) // duplicates do not count
})

test('passphrase is required and must be right', async () => {
  const { box, shares } = await seal(SEED_PHRASE, { passphrase: 'correct horse' })
  assert.equal(box.passphrase, true)
  await assert.rejects(open(box, shares.slice(0, 2)), /passphrase/)
  await assert.rejects(open(box, shares.slice(0, 2), 'wrong horse'), /Could not open/)
  assert.equal(await open(box, shares.slice(0, 2), 'correct horse'), SEED_PHRASE)
})

test('shares from another box are refused', async () => {
  const a = await seal(SEED_PHRASE)
  const b = await seal(SEED_PHRASE)
  await assert.rejects(open(a.box, [a.shares[0], b.shares[1]]), /different sealed box/)
})

test('tampering is detected', async () => {
  const { box, shares } = await seal(SEED_PHRASE)
  const ct = Buffer.from(box.ciphertext, 'base64')
  ct[0] ^= 1
  await assert.rejects(open({ ...box, ciphertext: ct.toString('base64') }, shares), /Could not open/)
  const kem = Buffer.from(box.kemCiphertext, 'base64')
  kem[5] ^= 1
  await assert.rejects(open({ ...box, kemCiphertext: kem.toString('base64') }, shares), /changed or damaged/)
  await assert.rejects(open({ ...box, format: 'x' }, shares), /not a Vantum/)
})

test('3-of-5 and unicode secrets', async () => {
  const secret = 'kata sandi rahasia 🔐 ñ'
  const { box, shares } = await seal(secret, { shares: 5, threshold: 3 })
  await assert.rejects(open(box, shares.slice(0, 2)), /at least 3/)
  assert.equal(await open(box, [shares[4], shares[1], shares[2]]), secret)
})

test('share codes survive copy and paste noise', async () => {
  const { box, shares } = await seal(SEED_PHRASE)
  const noisy = '  ' + shares[0].toUpperCase().replace(/(.{20})/g, '$1 ') + '\n'
  assert.equal(normalizeShare(noisy), shares[0])
  assert.equal(await open(box, [noisy, shares[2]]), SEED_PHRASE)
  assert.throws(() => parseShare('hello'), /does not look like/)
})

test('bad inputs are refused', async () => {
  await assert.rejects(seal('   '), /Enter something/)
  await assert.rejects(seal('x', { shares: 3, threshold: 1 }), /at least 2/)
  await assert.rejects(seal('x', { shares: 2, threshold: 3 }), /at least 2/)
})
