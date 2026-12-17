# Apptochain

A smart contract audit platform: an automatic Solidity scanner, live token checks, a saved workspace, reports, a problem library and audit requests.

## What it does

- **Scanner.** Paste code, upload `.sol` files or enter a contract address. It looks for 57 known problems, gives a score, lists what the owner can do and shows who can call each function. Pasted and uploaded code stays in the visitor's browser.
- **Token check.** Reads a token on BNB Chain, Ethereum or Base: owner, upgradeability, powers found in the code, and liquidity.
- **Workspace.** Saved scans and notes on what is fixed, kept in the visitor's browser.
- **Reports.** Practice reports now, client audits when you add them, and a fingerprint check for any contract.
- **Library.** Every check explained, with risky and safer code.
- **Requests.** Visitors ask for an audit and attach their scan.

## Put it online with Vercel

1. In Vercel, add a new project and import this repository.
2. Choose "Other" as the framework. Leave the build command and output folder empty.
3. Deploy.

The scanner, token check, workspace, reports and library work straight away.

## Optional settings

Add these in Vercel under Project, Settings, Environment Variables, then redeploy.

### Receive audit requests on Telegram

| Name | Value |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | The token you get from @BotFather when you create a bot |
| `TELEGRAM_CHAT_ID` | The chat where requests should arrive |

To find the chat ID, send your new bot any message, then open `https://api.telegram.org/bot<your token>/getUpdates` and copy the number after `"chat":{"id":`.

Until these are set, visitors get a ready-made message to copy and send on Telegram themselves.

### AI second look

| Name | Value |
| --- | --- |
| `ANTHROPIC_API_KEY` | Your own key. Every review is charged to it |
| `AI_REVIEW` | `on` |
| `AI_PER_HOUR` | Optional. Reviews allowed for each visitor per hour. Default 5 |
| `AI_PER_DAY` | Optional. Reviews allowed in total per day. Default 100 |
| `AI_MODEL` | Optional. Default `claude-sonnet-5-5` |

The limits are kept in memory, so treat them as approximate. Set a spending limit on the key as well.

### More contract source code

`ETHERSCAN_API_KEY` is optional. When Sourcify has no source code for a contract, Etherscan is tried next.

Never put a key or token in the code. This repository is public.

## Add a client report

Edit `js/reports.js`. The comment at the top shows the format. Publish a client's report only with their permission.

## Files

- `index.html`, `styles.css`: the pages and their look
- `js/engine.js`: the scanner
- `js/library.js`: the 57 checks, with examples
- `js/reports.js`: the report list
- `js/app.js`: the screens
- `api/`: the server functions Vercel runs
- `vercel.json`: security headers
- `tests/`: run `node tests/engine.test.js` and `node tests/api.test.js`

`Whitepaper.pdf` and `Apptochain Whitepaper.pdf` describe the earlier Apptochain token management platform.

## Limits

A scan finds known patterns. It is not an audit, it can't prove that a contract is safe, and it is not investment advice.

## Community

- X: https://x.com/apptochain
- Telegram: https://t.me/apptochain
