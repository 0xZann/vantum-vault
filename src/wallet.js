import { createAppKit } from '@reown/appkit'
import { defineChain } from '@reown/appkit/networks'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'

const projectId = 'cd37bd6b86ac229c8cab7c3b8530d576'

const elysium = defineChain({
  id: 99901,
  caipNetworkId: 'eip155:99901',
  chainNamespace: 'eip155',
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.elysium.kinetiq.xyz'] } },
  blockExplorers: { default: { name: 'Elysium Explorer', url: 'https://elysium.kinetiq.xyz/explorer' } }
})

const networks = [elysium]
const wagmiAdapter = new WagmiAdapter({ projectId, networks })

const modal = createAppKit({
  adapters: [wagmiAdapter],
  networks,
  defaultNetwork: elysium,
  projectId,
  metadata: {
    name: 'Vantum',
    description: 'A vault the quantum era can\'t open.',
    url: 'https://vantum.fun',
    icons: ['https://vantum.fun/assets/vantum-icon.png']
  },
  features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, history: false },
  themeMode: 'dark',
  themeVariables: {
    '--apkt-accent': '#FF6B2C',
    '--apkt-border-radius-master': '0px',
    '--apkt-font-family': '"JetBrains Mono", ui-monospace, monospace',
    '--apkt-z-index': 200,
    '--w3m-accent': '#FF6B2C',
    '--w3m-border-radius-master': '0px',
    '--w3m-font-family': '"JetBrains Mono", ui-monospace, monospace',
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
