import { createAppKit } from '@reown/appkit'
import { defineChain } from '@reown/appkit/networks'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'

const projectId = 'cd37bd6b86ac229c8cab7c3b8530d576'

// Robinhood Chain mainnet (Arbitrum Orbit L2, gas in ETH)
const robinhood = defineChain({
  id: 4663,
  caipNetworkId: 'eip155:4663',
  chainNamespace: 'eip155',
  name: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.mainnet.chain.robinhood.com'] } },
  blockExplorers: { default: { name: 'Blockscout', url: 'https://robinhoodchain.blockscout.com' } }
})

const networks = [robinhood]
const wagmiAdapter = new WagmiAdapter({ projectId, networks })

const modal = createAppKit({
  adapters: [wagmiAdapter],
  networks,
  defaultNetwork: robinhood,
  chainImages: { 4663: 'https://vantum.fun/assets/robinhood-chain-96.png' },
  projectId,
  metadata: {
    name: 'Vantum',
    description: 'A vault the quantum era can\'t open.',
    url: 'https://vantum.fun',
    icons: ['https://vantum.fun/assets/vantum-icon.png']
  },
  // MetaMask, OKX Wallet, Bitget Wallet, Trust Wallet, Coinbase Wallet, shown first
  featuredWalletIds: [
    'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96',
    '971e689d0a5be527bac79629b4ee9b925e82208e5168b733496a09c0faed0709',
    '38f5d18bd8522c244bdd70cb4a68e0e718865155811c043f052fb9f1c51de662',
    '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0',
    'fd20dc426fb37566d803205b19bbc1d4096b248ac04548e3cfb6b3a38bd033aa'
  ],
  features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, history: false },
  themeMode: 'dark',
  themeVariables: {
    '--apkt-accent': '#0052FF',
    '--apkt-border-radius-master': '4px',
    '--apkt-font-family': '"Inter Tight", system-ui, sans-serif',
    '--apkt-z-index': 200,
    '--w3m-accent': '#0052FF',
    '--w3m-border-radius-master': '4px',
    '--w3m-font-family': '"Inter Tight", system-ui, sans-serif',
    '--w3m-z-index': 200
  }
})

const short = (a) => a.slice(0, 6) + '…' + a.slice(-4)
const buttons = document.querySelectorAll('[data-wallet]')

buttons.forEach((b) => {
  b.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    modal.open()
  })
})

modal.subscribeAccount((s) => {
  const on = Boolean(s && s.isConnected && s.address)
  buttons.forEach((b) => {
    const label = b.querySelector('[data-wallet-label]')
    if (label) label.textContent = on ? short(s.address) : 'CONNECT WALLET'
    b.setAttribute('aria-label', on ? 'Wallet connected: ' + s.address : 'Connect wallet')
  })
})
