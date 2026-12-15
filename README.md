# Vantum

Landing page for Vantum ($VANTUM), a post-quantum self-custody vault on Robinhood Chain.

It is a single static page with no build step: `home.html` (served at /home; / redirects there), `token.html`, `vault.html` and the `assets/` folder.

## Run locally

Live at https://vantum.fun. Open `home.html` in a browser, or serve the folder:

```bash
npx serve .
```

## Deploy

Works on any static host: GitHub Pages, Vercel, Netlify or Cloudflare Pages. Point the host at the repository root.

## Site settings

Edit `site-config.js` to set the contract address, buy link, launchpad and total supply. Empty values show "Announced at launch" and a disabled "BUY $VANTUM · SOON" button. Commit and Vercel redeploys.

## Still to fill in

- `[LAUNCHPAD]`, `[TOTAL SUPPLY]` and `[CONTRACT ADDRESS]` in the Token section, once the token is live on Robinhood Chain
- Link for Buy $VANTUM (it currently points to `#access`)

## Brand files

`brand/` holds the token logo, profile picture, X banner and the logo in SVG and transparent PNG.

## Wallet connect

Connect Wallet uses Reown AppKit on Robinhood Chain mainnet (chain ID 4663, gas in ETH, explorer robinhoodchain.blockscout.com). The source is `src/wallet.js`; the built files in `assets/wallet/` come from it:

```bash
npm i @reown/appkit @reown/appkit-adapter-wagmi wagmi viem @tanstack/query-core esbuild
npx esbuild src/wallet.js --bundle --format=esm --splitting --minify --target=es2020 --outdir=assets/wallet --chunk-names=c-[hash]
```

Add `vantum.fun` to the allowed domains of the project in the Reown dashboard.

## Stake to Guard prototype (paused)

The `/stake` page is switched off. The prototype code stays here for later: contracts in `contracts/`, page logic in `src/stake.js`. To bring the page back, restore `stake.html` from git history and rebuild `assets/stake/`.

- `contracts/` holds the Solidity: `GuardianStaking.sol` and `TestVNTM.sol` (test token with a daily faucet). Unaudited prototype, testnet only.
- `GuardianStaking` has no owner. Its settings are fixed at deployment, nobody can move or freeze a stake, and guardians withdraw on their own after the unbonding period. The only penalty is automatic: a guardian that guards a vault and misses its heartbeat window can be reported by anyone and loses 5% of its bond, half to the reporter and half burned. The deployer only receives the 10% protocol share of vault fees.
- Tests: `cd contracts && npm i && forge test`
- Deploy: either press Deploy on `/stake` with a connected wallet, or `forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.chain.robinhood.com --broadcast --interactives 1`
- After deploying, put the two addresses in `src/stake-config.js` and rebuild `assets/stake/`:

```bash
npx esbuild src/stake.js --bundle --format=esm --splitting --minify --target=es2020 --outdir=assets/stake --chunk-names=c-[hash]
```

## Vault Beta

`/vault` seals a secret (for example a seed phrase) entirely in the browser:

1. A random 64-byte seed generates an ML-KEM-1024 key pair; ML-KEM-1024 encapsulates a shared secret to it.
2. HKDF-SHA256 (plus an optional passphrase stretched with PBKDF2-SHA256, 600,000 rounds) turns that into an AES-256-GCM key that encrypts the secret.
3. The seed is split with Shamir secret sharing (`shamir-secret-sharing`, 2 of 3 by default). The page outputs a sealed box (JSON) and share codes; nothing else is kept.

The page has a Content-Security-Policy with `connect-src 'none'`, so it cannot send anything over the network. Beta, unaudited: don't seal the seed of a wallet holding real funds until it is audited.

Source: `src/vault-core.js` (crypto), `src/vault.js` (page). Tests: `node --test src/vault-core.test.mjs`. Build:

```bash
npm i @noble/post-quantum shamir-secret-sharing qrcode esbuild
npx esbuild src/vault.js --bundle --format=esm --splitting --minify --target=es2020 --outdir=assets/vault --chunk-names=c-[hash]
```
