# What the Apptochain scanner can and can't do

This file is for the team. It is not published on the website.

## Code scanner (contracts, websites and servers)

- Finds 65 known contract patterns and 30 known website and server patterns by reading source code. It does not run the code.
- It can miss problems that don't match a known pattern, such as business-logic mistakes, price manipulation or unfair rules.
- It can raise false alarms. Each result has an "Often fine" note where that is common, and can be marked "Not a problem" with a reason, which goes into the PDF.
- No dedicated outside Solidity analyser (such as Slither or Mythril) runs. They need native tools that Vercel's servers don't offer. A team member can run them separately and add the findings by hand in the report editor.

## Address and token checks

- Source comes from Sourcify (or Etherscan, if `ETHERSCAN_API_KEY` is set). Unverified contracts can't be read.
- Live tests are read-only calls at one block on public nodes. Nothing is sent or signed. Public nodes can be slow or refuse; when they do, the step is shown as skipped or failed, never as passed.
- Holder data comes from GoPlus and changes all the time. Who controls a wallet can't be seen on the blockchain; the reports never say two wallets share an owner without evidence.

## Live website check

- Runs only after the site's owner publishes a proof value (file or DNS). The value is tied to the site and the team password.
- Only GET requests: at most 30, 7 seconds and a size limit each. Private and reserved network addresses are refused before every request, and redirects to other sites are not followed.
- A name could in theory change its address between our check and the request (DNS rebinding). Vercel's servers run outside private networks, which limits the harm, but this is a known gap.
- Not checked: certificate and TLS settings, pages behind a login, forms, uploads, APIs, other pages and subdomains, and anything that changes data. No load or stress testing.

## Scores

- The score counts open problems by harm (critical 60, high 25, medium 8, low 2, note 0 points; 100 × e^(−points ÷ 60), capped at 39 with an open critical and 69 with an open high). Each report shows the sum.
- A high score means few open problems were found within the scope described. It is not proof of safety, a certification, or an independent audit.

## People and approval

- Reports never name an auditor, a qualification or an approval unless someone really gave it. The approval block stays blank until a real person signs.
- Automated checks are labelled as automated. Findings confirmed by reading or testing say so.

## Team history

- Kept in Upstash Redis when switched on: scan summaries, steps, findings and PDF fingerprints, not the full source code. The newest 1,000 scans are kept.
- Only signed-in team members can read or change it. There are no separate user accounts; everyone in the team shares one password and one history.

## Limits on use

- Rate limits are kept in memory on each server and are approximate.
- Only scan code and sites you are allowed to assess.
