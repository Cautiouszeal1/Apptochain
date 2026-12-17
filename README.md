# Apptochain

Website for Apptochain's smart contract review service: code reviews, whitepaper help and launch preparation for Web3 teams.

## What's in this repo

- `index.html`: the whole website in one file
  - Eight service pages
  - Quick check: looks for twelve warning signs in Solidity code, in the visitor's browser
  - Sample report on a practice contract
  - Pricing, guides and a project brief form
- `Whitepaper.pdf` and `Apptochain Whitepaper.pdf`: the October 2026 whitepaper for the Apptochain token management platform

## Put it online with Vercel

1. In Vercel, add a new project and import this repository.
2. Choose "Other" as the framework. Leave the build command and output folder empty.
3. Deploy. Vercel serves `index.html` as the home page.

## Settings

Near the start of the main script in `index.html` there is one line of owner settings:

```js
const SET={email:'',whatsapp:'',telegram:'',scanner:''};
```

Fill one in and its button appears on the site.

- `email`, `whatsapp`, `telegram`: where clients send their project brief
- `scanner`: address of your own ChainAudit server, which turns on the "Run full scan" button

## Notes

- The quick check matches patterns only. A clean result does not mean a contract is safe.
- The site never asks for a seed phrase, a private key or a wallet connection.
- Briefs are not stored or sent by the site itself.

## Community

- X: https://x.com/apptochain
- Telegram: https://t.me/apptochain
