import { createAppKit } from '@reown/appkit'
import { defineChain } from '@reown/appkit/networks'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'
import {
  readContract,
  writeContract,
  deployContract,
  waitForTransactionReceipt,
  getConnection,
  switchChain
} from '@wagmi/core'
import { formatUnits, parseUnits, isAddress, bytesToHex } from 'viem'
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import { GuardianStaking, TestVNTM } from './artifacts.js'
import { STAKING_ADDRESS, TOKEN_ADDRESS } from './stake-config.js'

const projectId = 'cd37bd6b86ac229c8cab7c3b8530d576'
const EXPLORER = 'https://explorer.testnet.chain.robinhood.com'

const testnet = defineChain({
  id: 46630,
  caipNetworkId: 'eip155:46630',
  chainNamespace: 'eip155',
  name: 'Robinhood Chain Testnet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.chain.robinhood.com'] } },
  blockExplorers: { default: { name: 'Explorer', url: EXPLORER } },
  testnet: true
})

const networks = [testnet]
const wagmiAdapter = new WagmiAdapter({ projectId, networks })
const config = wagmiAdapter.wagmiConfig

const modal = createAppKit({
  adapters: [wagmiAdapter],
  networks,
  defaultNetwork: testnet,
  projectId,
  metadata: {
    name: 'Vantum',
    description: 'Stake to Guard, testnet prototype',
    url: 'https://vantum.fun',
    icons: ['https://vantum.fun/assets/vantum-icon.png']
  },
  features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, history: false },
  themeMode: 'dark',
  themeVariables: {
    '--apkt-accent': '#FF6B2C',
    '--apkt-border-radius-master': '0px',
    '--apkt-font-family': '"JetBrains Mono", ui-monospace, monospace',
    '--w3m-accent': '#FF6B2C',
    '--w3m-border-radius-master': '0px',
    '--w3m-font-family': '"JetBrains Mono", ui-monospace, monospace'
  }
})

// ---------------------------------------------------------------- helpers

const $ = (id) => document.getElementById(id)
const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '—')
const fmt = (v) => Number(formatUnits(v ?? 0n, 18)).toLocaleString('en-US', { maximumFractionDigits: 2 })
const STATUS = ['Not a guardian', 'Active', 'Unbonding']
const ZERO = '0x0000000000000000000000000000000000000000'

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key)
    localStorage.setItem(key, value)
  } catch (e) {
    return null
  }
}

function pickAddresses() {
  const q = new URLSearchParams(location.search)
  let staking = q.get('staking') || STAKING_ADDRESS
  let token = q.get('token') || TOKEN_ADDRESS
  if (!staking || !token) {
    try {
      const saved = JSON.parse(store('vantum.stake.addresses') || 'null')
      if (saved) {
        staking = staking || saved.staking
        token = token || saved.token
      }
    } catch (e) {}
  }
  return isAddress(staking || '') && isAddress(token || '') ? { staking, token } : null
}

let addrs = pickAddresses()
let account = null

function log(msg, hash) {
  const li = document.createElement('li')
  const time = new Date().toLocaleTimeString()
  li.textContent = time + '  ' + msg
  if (hash) {
    const a = document.createElement('a')
    a.href = EXPLORER + '/tx/' + hash
    a.target = '_blank'
    a.rel = 'noopener'
    a.textContent = ' view tx ↗'
    li.appendChild(a)
  }
  $('log').prepend(li)
}

function errText(e) {
  const m = (e && (e.shortMessage || e.message)) || String(e)
  return m.split('\n')[0]
}

async function ensureChain() {
  const c = getConnection(config)
  if (c.chainId !== testnet.id) await switchChain(config, { chainId: testnet.id })
}

async function send(label, params) {
  await ensureChain()
  log(label + ': confirm in your wallet…')
  const hash = await writeContract(config, params)
  log(label + ': sent', hash)
  await waitForTransactionReceipt(config, { hash })
  log(label + ': confirmed', hash)
  return hash
}

const staking = () => ({ address: addrs.staking, abi: GuardianStaking.abi })
const token = () => ({ address: addrs.token, abi: TestVNTM.abi })
const read = (c, functionName, args = []) => readContract(config, { ...c, functionName, args })

async function ensureAllowance(amount) {
  const allowance = await read(token(), 'allowance', [account, addrs.staking])
  if (allowance >= amount) return
  await send('Approve tVNTM', { ...token(), functionName: 'approve', args: [addrs.staking, amount] })
}

function amountFrom(id) {
  const raw = ($(id).value || '').trim()
  if (!raw || Number(raw) <= 0) throw new Error('Enter an amount first')
  return parseUnits(raw, 18)
}

function busy(button, fn) {
  return async () => {
    if (!account) return modal.open()
    button.disabled = true
    try {
      await fn()
    } catch (e) {
      log('Error: ' + errText(e))
    } finally {
      button.disabled = false
      refresh()
    }
  }
}

// ---------------------------------------------------------------- views

function show(view) {
  for (const v of ['view-connect', 'view-deploy', 'view-app']) $(v).hidden = v !== view
}

async function refresh() {
  if (!account) return show('view-connect')
  if (!addrs) return show('view-deploy')
  show('view-app')
  $('addr-staking').textContent = addrs.staking
  $('addr-token').textContent = addrs.token
  $('link-staking').href = EXPLORER + '/address/' + addrs.staking
  try {
    const [minStake, count, balance, g, eligible, mine, unbondingPeriod, windowS, penaltyBps, late] = await Promise.all([
      read(staking(), 'minStake'),
      read(staking(), 'guardianCount'),
      read(token(), 'balanceOf', [account]),
      read(staking(), 'getGuardian', [account]),
      read(staking(), 'isEligible', [account]),
      read(staking(), 'guardianOf', [account]),
      read(staking(), 'unbondingPeriod'),
      read(staking(), 'heartbeatWindow'),
      read(staking(), 'penaltyBps'),
      read(staking(), 'penalizableGuardians', [0n, 200n])
    ])
    $('s-min').textContent = fmt(minStake) + ' tVNTM'
    $('s-count').textContent = count.toString()
    $('s-balance').textContent = fmt(balance) + ' tVNTM'
    $('s-unbond').textContent = Number(unbondingPeriod) / 86400 + ' days'
    $('s-window').textContent = Number(windowS) / 3600 + ' hours'
    $('s-penalty').textContent = Number(penaltyBps) / 100 + '% per missed window'
    $('r-late').textContent = late.length ? late.length + ' late guardian' + (late.length > 1 ? 's' : '') : 'None right now'
    $('btn-report').disabled = !late.length
    $('g-status').textContent = STATUS[g.status] + (g.status === 1 ? (eligible ? ' · eligible' : ' · not eligible') : '')
    $('g-stake').textContent = fmt(g.stake) + ' tVNTM'
    $('g-unbonding').textContent = fmt(g.unbonding) + ' tVNTM'
    $('g-unlock').textContent = g.unlockAt ? new Date(Number(g.unlockAt) * 1000).toLocaleString() : '—'
    $('g-heartbeat').textContent = g.lastHeartbeat ? new Date(Number(g.lastHeartbeat) * 1000).toLocaleString() : '—'
    $('g-assigned').textContent = g.assigned.toString()
    $('register-box').hidden = g.status !== 0
    $('active-box').hidden = g.status !== 1
    $('btn-withdraw').disabled = !(g.unbonding > 0n && Date.now() / 1000 >= Number(g.unlockAt))
    $('v-guardian').textContent = mine === ZERO ? 'None yet' : mine
    $('btn-assign').hidden = mine !== ZERO
    $('btn-release').hidden = mine === ZERO
    $('fee-box').hidden = mine === ZERO
  } catch (e) {
    log('Could not read the contracts: ' + errText(e))
  }
}

// ---------------------------------------------------------------- actions

function downloadKey(publicKey, secretKey) {
  const data = {
    note: 'Vantum guardian ML-KEM-1024 key. TESTNET PROTOTYPE. Keep secretKey private.',
    guardian: account,
    publicKey: bytesToHex(publicKey),
    secretKey: bytesToHex(secretKey),
    createdAt: new Date().toISOString()
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'vantum-guardian-key-' + account.slice(2, 8) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function wire() {
  document.querySelectorAll('[data-wallet]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      modal.open()
    })
  )

  $('btn-deploy').onclick = busy($('btn-deploy'), async () => {
    await ensureChain()
    log('Deploy TestVNTM: confirm in your wallet…')
    const h1 = await deployContract(config, { abi: TestVNTM.abi, bytecode: TestVNTM.bytecode })
    log('Deploy TestVNTM: sent', h1)
    const r1 = await waitForTransactionReceipt(config, { hash: h1 })
    log('Deploy GuardianStaking: confirm in your wallet…')
    const h2 = await deployContract(config, {
      abi: GuardianStaking.abi,
      bytecode: GuardianStaking.bytecode,
      args: [r1.contractAddress, parseUnits('1000', 18), 3n * 86400n, 86400n, 1000, 500, 5000, account]
    })
    log('Deploy GuardianStaking: sent', h2)
    const r2 = await waitForTransactionReceipt(config, { hash: h2 })
    addrs = { staking: r2.contractAddress, token: r1.contractAddress }
    store('vantum.stake.addresses', JSON.stringify(addrs))
    log('Deployed. Staking ' + addrs.staking + ' · Token ' + addrs.token)
  })

  $('btn-faucet').onclick = busy($('btn-faucet'), () => send('Faucet', { ...token(), functionName: 'faucet' }))

  $('btn-register').onclick = busy($('btn-register'), async () => {
    const amount = amountFrom('in-register')
    const { publicKey, secretKey } = ml_kem1024.keygen()
    downloadKey(publicKey, secretKey)
    log('Generated an ML-KEM-1024 key and downloaded it. Keep that file safe.')
    await ensureAllowance(amount)
    await send('Register as guardian', { ...staking(), functionName: 'register', args: [amount, bytesToHex(publicKey)] })
  })

  $('btn-add').onclick = busy($('btn-add'), async () => {
    const amount = amountFrom('in-add')
    await ensureAllowance(amount)
    await send('Add stake', { ...staking(), functionName: 'addStake', args: [amount] })
  })

  $('btn-heartbeat').onclick = busy($('btn-heartbeat'), () =>
    send('Heartbeat', { ...staking(), functionName: 'heartbeat' })
  )

  $('btn-unbond').onclick = busy($('btn-unbond'), () =>
    send('Request unbond', { ...staking(), functionName: 'requestUnbond', args: [amountFrom('in-unbond')] })
  )

  $('btn-withdraw').onclick = busy($('btn-withdraw'), () => send('Withdraw', { ...staking(), functionName: 'withdraw' }))

  $('btn-assign').onclick = busy($('btn-assign'), async () => {
    const list = (await read(staking(), 'eligibleGuardians', [0n, 200n])).filter(
      (a) => a.toLowerCase() !== account.toLowerCase()
    )
    if (!list.length) throw new Error('No eligible guardian yet')
    const pick = list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length]
    log('Picked guardian ' + short(pick) + ' at random from ' + list.length)
    await send('Assign guardian', { ...staking(), functionName: 'assignGuardian', args: [pick] })
  })

  $('btn-release').onclick = busy($('btn-release'), () =>
    send('Release guardian', { ...staking(), functionName: 'releaseGuardian' })
  )

  $('btn-fee').onclick = busy($('btn-fee'), async () => {
    const amount = amountFrom('in-fee')
    await ensureAllowance(amount)
    await send('Pay guardian fee', { ...staking(), functionName: 'payFee', args: [amount] })
  })

  $('btn-report').onclick = busy($('btn-report'), async () => {
    const late = (await read(staking(), 'penalizableGuardians', [0n, 200n])).filter(
      (a) => a.toLowerCase() !== account.toLowerCase()
    )
    if (!late.length) throw new Error('No late guardian to report')
    log('Reporting ' + short(late[0]))
    await send('Report missed heartbeat', { ...staking(), functionName: 'reportMissedHeartbeat', args: [late[0]] })
  })

  $('btn-forget').onclick = () => {
    store('vantum.stake.addresses', '')
    addrs = pickAddresses()
    refresh()
  }
}

wire()
modal.subscribeAccount((s) => {
  account = s && s.isConnected && s.address ? s.address : null
  document.querySelectorAll('[data-wallet-label]').forEach((l) => (l.textContent = account ? short(account) : 'CONNECT WALLET'))
  refresh()
})
refresh()
