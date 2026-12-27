# Apptochain

This project holds two things:

- **The public website.** About us, what an audit covers, published audits and Telegram contact. Visitors see no scanner.
- **The private team area.** A dashboard for uploading audits, and a tool that scans code, checks live tokens and makes audit reports as PDFs. It has no public address: it opens only at the secret address the owner was given, behind a password. Every other address shows the normal “page not found”.

## Put it online

1. In Vercel, add a new project and import this repository.
2. Choose "Other" as the framework. Leave the build command and output folder empty.
3. Add the setting `TEAM_PASSWORD` under Environment Variables. Use at least 10 characters.
4. Deploy.

Your website is at the address Vercel gives you. The team area is at the secret address the owner was given. Nothing on the website links to it, and the address is not written in this project. To change it, add a setting named `TEAM_PATH` with 20 to 40 letters and numbers; the old address then stops working.

If you change a setting later, redeploy. A new password signs everyone out.

## Make an audit report

1. Open the team area at its secret address and sign in.
2. Paste code, choose files, enter a public GitHub project, or enter a contract address.
3. Read the results. Mark what is fixed and what is not a problem.
4. Press **Full AI reading**, if it is set up (see below). It adds the problems that the scanner can't see.
5. Open **Your review**. Add the client and the independence statement. Remove any AI finding that you disagree with.
6. Press **Token audit (PDF)** or **Full audit (PDF)**.

The cover says how the work was done: "Checked by the Apptochain scanner", "Read by the Apptochain security team", or "Reviewed by" and a name. Enter a reviewer only when that person has really read the code. Record only tests that you really ran.

## The full AI reading

The scanner finds known patterns. The AI reading goes further. Claude reads every file, reports problems with the exact line, and then reads the code a second time to try to prove each finding wrong. A finding that quotes code that isn't in the project is thrown away. The reasons for dismissed scanner results go into the PDF.

It does not run the code and does not try attacks. The report says so.

To switch it on, add this in Vercel under Environment Variables, then redeploy:

| Name | Value |
| --- | --- |
| `ANTHROPIC_API_KEY` | Your own key from the Claude Console (platform.claude.com). Every reading is charged to it, so set a monthly spending limit there |

The page shows a cost estimate before it starts. Optional settings: `AI_MODEL` (default `claude-opus-5-5`; `claude-sonnet-5-5` costs about half), `AI_PER_HOUR` (requests for each person, default 60), `AI_PER_DAY` (default 300), and `AI_REVIEW` set to `off` to switch it off. A project of 16 files uses about 8 requests.

## Publish an audit

Publish only with the client's permission. The website shows the project's name, the type of audit, the date, the network and the contract address. The results stay inside the PDF. There are two ways.

**On GitHub.** Open the `audits` folder, choose Add file, then Upload files, and upload the PDF. It appears on the website after Vercel finishes updating. Name it like `Project-Name-2026-12-18.pdf`, because the name and date are taken from the file name.

**From the team area.** This also adds the network and the contract address. Add two settings in Vercel first:

| Name | Value |
| --- | --- |
| `GITHUB_REPO` | your GitHub name, a slash, then `Apptochain` |
| `GITHUB_TOKEN` | A GitHub key that can change this project only |

To make the key, open GitHub, then Settings, Developer settings, Personal access tokens, Fine-grained tokens. Choose "Only select repositories", pick this project, and set Contents to "Read and write". Paste the key into Vercel and nowhere else.

## Fix a published audit

Open **Edit a PDF** in the team area, or press **Edit** beside an audit on the dashboard. Every report made by Apptochain carries an edit copy inside the PDF, so you can change its text, its findings, their severity or status, and the website listing, then save. The corrected PDF goes in place of the old one, at the same address. A PDF without an edit copy can still be replaced by uploading a corrected file.

The edit copy keeps the source code that Appendix A prints, and only the lines around each finding from other files, which the report already shows. Code that a report does not print is never put inside it.

## Scan a private GitHub project

Public projects need nothing. For a private one, add `GITHUB_SCAN_TOKEN` in Vercel: a fine-grained GitHub token with read-only Contents access to the projects you want to scan. To scan a branch, tag or commit, use a link such as `github.com/owner/project/tree/main` or `owner/project@v1.2`.

## Change the Telegram link

Edit the line `const TELEGRAM = 'apptochain';` at the top of `js/site.js`. If it names a channel, turn on direct messages in the channel's settings, or visitors can't write to you.

## Use your own domain

The site’s address is `www.apptochain.online`. If it changes, replace it near the top of `index.html`, so shared links show the right preview.

## Optional settings

| Name | What it does |
| --- | --- |
| `ETHERSCAN_API_KEY` | Tries Etherscan when Sourcify has no source code for a contract |
| `ANTHROPIC_API_KEY` | Adds the full AI reading, explained above |

Limits are kept in memory, so treat them as approximate. Set a spending limit on the AI key as well.

Never put a password or key in the code.

## What the tool uses

| Service | Used for |
| --- | --- |
| Public blockchain nodes | Token facts and read-only tests. Nothing is sent or signed |
| Sourcify | Published source code, and whether it matches the blockchain |
| DexScreener | Trading pairs and liquidity |
| GoPlus | The largest holders of a token, and whether they are marked as locked |
| Anthropic | The full AI reading, only when you start it |
| GitHub | Downloading a public project to scan |
| OSV.dev | Known problems in exact package versions |

Code that you paste or upload stays in your browser, unless you start the AI reading.

## Files

- `index.html`, `styles.css`, `js/site.js`, `img/`: the public website
- `audits/`: published audits. `list.json` holds their details
- `api/`: the server functions. `api/_tool/` is the team tool
- `vercel.json`: addresses and security settings
- `tests/`: run `node tests/engine.test.js` and `node tests/api.test.js`. This folder is not on the website
- `tests/samples/`: two practice reports, hidden from visitors. Run `node tests/make-samples.js` to make them again

`Whitepaper.pdf` and `Apptochain Whitepaper.pdf` describe the earlier Apptochain token platform. The website doesn't link to them.

## Limits

The scanner finds known patterns. It can't judge whether a project's rules are fair, and it can't prove that code is safe. A person must read the code before a report is presented as reviewed.

## Community

- X: https://x.com/apptochain
- Telegram: https://t.me/apptochain
