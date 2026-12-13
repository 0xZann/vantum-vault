# Vantum

Landing page for Vantum ($VNTM), a post-quantum self-custody vault on Robinhood Chain, fair launched on Pons V2.

It is a single static page with no build step: `index.html` plus the `assets/` folder.

## Run locally

Live at https://vantum.fun. Open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

## Deploy

Works on any static host: GitHub Pages, Vercel, Netlify or Cloudflare Pages. Point the host at the repository root.

## Still to fill in

- `[TOTAL SUPPLY]` and `[CONTRACT ADDRESS]` in the Token section, once the token is live on Pons V2
- Link for Buy $VNTM (it currently points to `#access`)

## Brand files

`brand/` holds the token logo, profile picture, X banner and the logo in SVG and transparent PNG.

## Wallet connect

Connect Wallet uses Reown AppKit on Robinhood Chain (chain ID 4663). The source is `src/wallet.js`; the built files in `assets/wallet/` come from it:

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
