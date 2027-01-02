/* Apptochain problem library. One entry per check in the scan engine.
   "bad" must trigger its own check and "good" must not: tests/engine.test.js proves both.
   swc is the matching number in the public SWC registry, where there is one. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoLibrary = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const C = { money: 'Losing funds', access: 'Who can call', owner: 'Owner powers', sign: 'Signatures', price: 'Prices and trades', maths: 'Maths', stuck: 'Getting stuck', tidy: 'Compiler and upkeep', nft: 'NFT collections' };
  const L = [];
  const add = (id, sev, cat, title, why, fix, bad, good, swc) => L.push({ id, sev, cat: C[cat], title, why, fix, bad: bad.trim(), good: good.trim(), swc: swc || 0 });

  /* Losing funds */
  add('reentrancy', 'critical', 'money', 'Money is sent before the record changes',
    'The wallet being paid can be a contract that calls straight back in. The old balance is still on record, so it gets paid again and again.',
    'Change your records first and send the money last. Add a nonReentrant guard as a second layer.',
    `contract Vault {
  mapping(address => uint) saved;
  function deposit() external payable { saved[msg.sender] += msg.value; }
  function withdraw() external {
    uint owed = saved[msg.sender];
    (bool ok, ) = msg.sender.call{value: owed}("");
    require(ok);
    saved[msg.sender] = 0;
  }
}`, `contract Vault {
  mapping(address => uint) saved;
  function deposit() external payable { saved[msg.sender] += msg.value; }
  function withdraw() external {
    uint owed = saved[msg.sender];
    saved[msg.sender] = 0;
    (bool ok, ) = msg.sender.call{value: owed}("");
    require(ok);
  }
}`, 107);
  add('token-reentrancy', 'medium', 'money', 'A token moves before the record changes',
    'Some tokens call the receiver during a transfer. That call can come back in while your records are still out of date.',
    'Update your records before moving the token, or use a nonReentrant guard.',
    `contract Staking {
  IERC20 token; mapping(address => uint) staked;
  function leave(uint amount) external {
    require(staked[msg.sender] >= amount);
    token.safeTransfer(msg.sender, amount);
    staked[msg.sender] -= amount;
  }
}`, `contract Staking {
  IERC20 token; mapping(address => uint) staked;
  function leave(uint amount) external {
    staked[msg.sender] -= amount;
    token.safeTransfer(msg.sender, amount);
  }
}`, 107);
  add('open-withdraw', 'critical', 'money', 'Anyone can withdraw the contract’s money',
    'The function pays whoever calls it and never checks who that is.',
    'Limit the function to the owner, or pay out only what the caller is owed.',
    `contract Till {
  receive() external payable {}
  function collect() external {
    payable(msg.sender).transfer(address(this).balance);
  }
}`, `contract Till {
  address owner = msg.sender;
  receive() external payable {}
  function collect() external {
    require(msg.sender == owner);
    payable(msg.sender).transfer(address(this).balance);
  }
}`, 105);
  add('never-cleared', 'critical', 'money', 'People are paid but the record is never cleared',
    'The function pays what the caller is owed and leaves the amount on record. They can ask again until the money is gone.',
    'Set the record to zero before you pay.',
    `contract Refunds {
  mapping(address => uint) owed;
  function pay() external payable { owed[msg.sender] += msg.value; }
  function refund() external {
    payable(msg.sender).transfer(owed[msg.sender]);
  }
}`, `contract Refunds {
  mapping(address => uint) owed;
  function pay() external payable { owed[msg.sender] += msg.value; }
  function refund() external {
    uint due = owed[msg.sender];
    owed[msg.sender] = 0;
    payable(msg.sender).transfer(due);
  }
}`);
  add('arbitrary-from', 'high', 'money', 'The caller picks whose tokens are moved',
    'Anyone who has approved this contract can have their tokens taken, because the caller names the wallet to take from.',
    'Take tokens from msg.sender only, or check that the named wallet agreed.',
    `contract Pay {
  IERC20 token; address shop;
  function pay(address from, uint amount) external {
    require(token.transferFrom(from, shop, amount));
  }
}`, `contract Pay {
  IERC20 token; address shop;
  function pay(uint amount) external {
    require(token.transferFrom(msg.sender, shop, amount));
  }
}`);
  add('loop-value', 'high', 'money', 'One payment is counted many times',
    'msg.value stays the same on every pass of a loop, so a single payment can be credited once per pass.',
    'Work out the total first and compare it with msg.value once, outside the loop.',
    `contract Tickets {
  mapping(address => uint) paid;
  function buyFor(address[] calldata people) external payable {
    for (uint i = 0; i < people.length; i++) {
      paid[people[i]] += msg.value;
    }
  }
  function out() external { uint v = paid[msg.sender]; paid[msg.sender] = 0; payable(msg.sender).transfer(v); }
}`, `contract Tickets {
  mapping(address => uint) paid;
  function buyFor(address[] calldata people) external payable {
    uint share = msg.value / people.length;
    for (uint i = 0; i < people.length; i++) {
      paid[people[i]] += share;
    }
  }
  function out() external { uint v = paid[msg.sender]; paid[msg.sender] = 0; payable(msg.sender).transfer(v); }
}`);

  /* Who can call */
  add('open-owner', 'critical', 'access', 'Anyone can make themselves the owner',
    'The owner is replaced without checking who is asking. Every owner-only function then belongs to the attacker.',
    'Allow only the current owner to call it.',
    `contract Club {
  address public owner;
  function setOwner(address next) external { owner = next; }
}`, `contract Club {
  address public owner = msg.sender;
  function setOwner(address next) external {
    require(msg.sender == owner);
    require(next != address(0));
    owner = next;
  }
}`, 105);
  add('open-selfdestruct', 'critical', 'access', 'Anyone can destroy the contract',
    'selfdestruct sends all native coins to a chosen wallet, and on some networks removes the code too. Nothing limits who can trigger it.',
    'Remove it. If you truly need it, limit it to the owner.',
    `contract Old {
  function close() external { selfdestruct(payable(msg.sender)); }
}`, `contract Old {
  address owner = msg.sender;
  function close() external {
    require(msg.sender == owner);
    selfdestruct(payable(owner));
  }
}`, 106);
  add('open-mint', 'critical', 'access', 'Anyone can create new tokens',
    'Free tokens make every existing token worth less, and can be sold into your liquidity pool.',
    'Limit minting to a trusted role, and set a maximum supply.',
    `contract Coin is ERC20 {
  constructor() ERC20("Coin", "C") {}
  function mint(address to, uint amount) external { _mint(to, amount); }
}`, `contract Coin is ERC20, Ownable2Step {
  uint constant MAX_SUPPLY = 1e27;
  constructor() ERC20("Coin", "C") Ownable(msg.sender) {}
  function mint(address to, uint amount) external onlyOwner {
    require(totalSupply() + amount <= MAX_SUPPLY);
    _mint(to, amount);
  }
}`, 105);
  add('open-setting', 'high', 'access', 'Anyone can change an important setting',
    'The function changes a value the whole contract relies on, with no check on the caller.',
    'Add an owner or role check.',
    `contract Shop {
  uint public price = 1 ether;
  function setPrice(uint next) external { price = next; }
}`, `contract Shop {
  address owner = msg.sender; uint public price = 1 ether;
  event PriceSet(uint next);
  function setPrice(uint next) external {
    require(msg.sender == owner);
    price = next;
    emit PriceSet(next);
  }
}`, 105);
  add('open-initializer', 'high', 'access', 'Set-up can be run by anyone, more than once',
    'Contracts behind a proxy are set up by an ordinary function. Without a lock, a stranger can run it and become the owner.',
    'Add the initializer modifier, and run set-up in the same transaction as deployment.',
    `contract Wallet {
  address owner;
  function initialize(address first) external { owner = first; }
}`, `contract Wallet is Initializable {
  address owner;
  constructor() { _disableInitializers(); }
  function initialize(address first) external initializer {
    require(first != address(0));
    owner = first;
  }
}`);
  add('open-upgrade', 'critical', 'access', 'Anyone can replace the contract’s code',
    '_authorizeUpgrade is the only thing that decides who may upgrade. Left empty, everyone may.',
    'Add onlyOwner or a role check to _authorizeUpgrade.',
    `contract App is UUPSUpgradeable {
  function _authorizeUpgrade(address next) internal override {}
}`, `contract App is UUPSUpgradeable, Ownable2StepUpgradeable {
  function _authorizeUpgrade(address next) internal override onlyOwner {}
}`);
  add('wrong-constructor', 'critical', 'access', 'The constructor is really an ordinary function',
    'A misspelled or old-style constructor does not run at deployment. It stays open for anyone to call later.',
    'Use the constructor keyword.',
    `pragma solidity 0.4.24;
contract Savings {
  address owner;
  function savings() public { owner = msg.sender; }
}`, `pragma solidity 0.8.24;
contract Savings {
  address owner;
  constructor() { owner = msg.sender; }
}`, 118);
  add('default-visibility', 'high', 'access', 'A function is public because nothing says otherwise',
    'Old compilers make a function public when its visibility is missing. Internal helpers can then be called by anyone.',
    'Mark every function external, public, internal or private.',
    `pragma solidity 0.4.24;
contract Prize {
  address winner;
  function record(address who) { winner = who; }
}`, `pragma solidity 0.4.24;
contract Prize {
  address winner;
  function record(address who) internal { winner = who; }
}`, 100);
  add('tx-origin', 'high', 'access', 'Permission is checked with tx.origin',
    'tx.origin is the person who started the transaction. If the owner uses a hostile contract, that contract can act with the owner’s permission.',
    'Compare msg.sender instead.',
    `contract Purse {
  address owner = msg.sender;
  function send(address payable to, uint amount) external {
    require(tx.origin == owner);
    to.transfer(amount);
  }
}`, `contract Purse {
  address owner = msg.sender;
  function send(address payable to, uint amount) external {
    require(msg.sender == owner);
    to.transfer(amount);
  }
}`, 115);
  add('arbitrary-call', 'critical', 'access', 'The caller can make this contract do anything',
    'Both the target and the instructions come from the caller. They can spend tokens the contract holds, or tokens people have approved to it.',
    'Allow a fixed list of targets, and never send instructions you did not build.',
    `contract Router {
  function run(address target, bytes calldata data) external {
    (bool ok, ) = target.call(data);
    require(ok);
  }
}`, `contract Router {
  address owner = msg.sender;
  function run(address target, bytes calldata data) external {
    require(msg.sender == owner);
    (bool ok, ) = target.call(data);
    require(ok);
  }
}`);
  add('delegatecall', 'high', 'access', 'Outside code runs with this contract’s storage',
    'delegatecall gives the other contract full control of your storage and funds. If it can be swapped or chosen, so can the owner.',
    'Call only a fixed address you control, stored as immutable.',
    `contract Plugin {
  function run(address target, bytes calldata data) external {
    (bool ok, ) = target.delegatecall(data);
    require(ok);
  }
}`, `contract Plugin {
  address immutable target;
  constructor(address t) { require(t != address(0)); target = t; }
  function run(bytes calldata data) external {
    (bool ok, ) = target.delegatecall(data);
    require(ok);
  }
}`, 112);
  add('open-callback', 'high', 'access', 'A pool callback does not check who is calling',
    'Swap and flash-loan callbacks should run only when the real pool calls them. Otherwise anyone can trigger them with made-up numbers.',
    'Check that msg.sender is the pool you expect before doing anything.',
    `contract Arb {
  IERC20 token;
  function uniswapV3SwapCallback(int a, int b, bytes calldata d) external {
    require(token.transfer(msg.sender, uint(a)));
  }
}`, `contract Arb {
  IERC20 token; address immutable pool;
  constructor(address p) { require(p != address(0)); pool = p; }
  function uniswapV3SwapCallback(int a, int b, bytes calldata d) external {
    require(msg.sender == pool);
    require(token.transfer(msg.sender, uint(a)));
  }
}`);
  add('implementation-open', 'medium', 'access', 'The code behind the proxy can be set up by a stranger',
    'The proxy is set up, but the contract holding the code is not. Someone can claim it and, in some designs, break every proxy that uses it.',
    'Call _disableInitializers() in the constructor.',
    `contract App is Initializable {
  address owner;
  function initialize(address first) external initializer { require(first != address(0)); owner = first; }
}`, `contract App is Initializable {
  address owner;
  constructor() { _disableInitializers(); }
  function initialize(address first) external initializer { require(first != address(0)); owner = first; }
}`);

  /* Owner powers */
  add('owner-mint', 'medium', 'owner', 'The owner can create tokens without a limit',
    'One wallet can shrink everyone else’s share at any time. If that wallet is stolen, so can the thief.',
    'Set a maximum supply in the code, or hand the power to a group wallet with a delay.',
    `contract Coin is ERC20, Ownable2Step {
  constructor() ERC20("Coin", "C") Ownable(msg.sender) {}
  function mint(address to, uint amount) external onlyOwner { _mint(to, amount); }
}`, `contract Coin is ERC20, Ownable2Step {
  uint constant MAX_SUPPLY = 1e27;
  constructor() ERC20("Coin", "C") Ownable(msg.sender) {}
  function mint(address to, uint amount) external onlyOwner {
    require(totalSupply() + amount <= MAX_SUPPLY);
    _mint(to, amount);
  }
}`);
  add('owner-drain', 'medium', 'owner', 'The owner can take money that users deposited',
    'The contract keeps a record of what each user is owed, but the owner can still withdraw the lot.',
    'Let the owner withdraw only fees, and track those separately.',
    `contract Pool {
  address owner = msg.sender; mapping(address => uint) deposits;
  function deposit() external payable { deposits[msg.sender] += msg.value; }
  function rescue() external {
    require(msg.sender == owner);
    payable(owner).transfer(address(this).balance);
  }
}`, `contract Pool {
  address owner = msg.sender; mapping(address => uint) deposits;
  function deposit() external payable { deposits[msg.sender] += msg.value; }
  function withdraw() external {
    uint due = deposits[msg.sender]; deposits[msg.sender] = 0;
    payable(msg.sender).transfer(due);
  }
}`);
  add('owner-fees', 'high', 'owner', 'The owner can raise fees without a limit',
    'A fee of 100% stops people selling. With no limit in the code, holders have to trust the owner’s word.',
    'Add a maximum in the function that sets the fee.',
    `contract Taxed {
  address owner = msg.sender; uint public sellFee;
  function setSellFee(uint next) external {
    require(msg.sender == owner);
    sellFee = next;
  }
}`, `contract Taxed {
  address owner = msg.sender; uint public sellFee;
  function setSellFee(uint next) external {
    require(msg.sender == owner);
    require(next <= 500, "5% at most");
    sellFee = next;
  }
}`);
  add('owner-blocklist', 'medium', 'owner', 'The owner can block chosen wallets',
    'A blocked holder may be unable to sell or move their tokens. The same list can be used against anyone.',
    'Remove the list, or limit it to a short period after launch and say so publicly.',
    `contract Coin {
  address owner = msg.sender; mapping(address => bool) blacklist;
  function block_(address who, bool on) external {
    require(msg.sender == owner);
    blacklist[who] = on;
  }
}`, `contract Coin {
  mapping(address => uint) balances;
  function transfer(address to, uint amount) external returns (bool) {
    balances[msg.sender] -= amount; balances[to] += amount; return true;
  }
}`);
  add('owner-trading', 'high', 'owner', 'The owner can switch trading off again',
    'Holders can be locked in after they buy. A launch switch should only ever turn on.',
    'Make the switch one-way: once trading is on, it stays on.',
    `contract Coin {
  address owner = msg.sender; bool tradingOpen;
  function setTrading(bool on) external {
    require(msg.sender == owner);
    tradingOpen = on;
  }
}`, `contract Coin {
  address owner = msg.sender; bool tradingOpen;
  function openTrading() external {
    require(msg.sender == owner);
    tradingOpen = true;
  }
}`);
  add('owner-balances', 'critical', 'owner', 'The owner can rewrite anyone’s balance',
    'A function sets wallet balances directly. Holdings can be wiped out or invented with one transaction.',
    'Remove it. Balances should change only through transfers, minting and burning.',
    `contract Coin {
  address owner = msg.sender; mapping(address => uint) balances;
  function fix(address who, uint amount) external {
    require(msg.sender == owner);
    balances[who] = amount;
  }
}`, `contract Coin {
  mapping(address => uint) balances;
  function transfer(address to, uint amount) external {
    balances[msg.sender] -= amount; balances[to] += amount;
  }
}`);
  add('owner-limits', 'low', 'owner', 'The owner can shrink trading limits to nothing',
    'Setting the largest allowed trade or wallet to almost zero has the same effect as stopping sales.',
    'Set a minimum in the code, such as 0.5% of supply.',
    `contract Coin {
  address owner = msg.sender; uint maxTxAmount;
  function setMaxTx(uint next) external { require(msg.sender == owner); maxTxAmount = next; }
}`, `contract Coin {
  address owner = msg.sender; uint maxTxAmount; uint constant SUPPLY = 1e24;
  function setMaxTx(uint next) external {
    require(msg.sender == owner);
    require(next >= SUPPLY / 200);
    maxTxAmount = next;
  }
}`);
  add('self-send-lost', 'low', 'stuck', 'Tokens sent to the token’s own address are lost',
    'Transfers refuse the zero address but accept the token contract’s own address, and nothing can move tokens out of it again. People who paste the token’s address as the receiver lose those tokens for good.',
    'Refuse transfers to address(this), or add a way to return tokens sent there by mistake.',
    `contract Token {
  mapping(address => uint) public balanceOf;
  function transfer(address to, uint n) external returns (bool) {
    require(to != address(0));
    balanceOf[msg.sender] -= n; balanceOf[to] += n; return true;
  }
}`, `contract Token {
  mapping(address => uint) public balanceOf;
  function transfer(address to, uint n) external returns (bool) {
    require(to != address(0) && to != address(this));
    balanceOf[msg.sender] -= n; balanceOf[to] += n; return true;
  }
}`);
  add('approve-race', 'info', 'tidy', 'Changing an approval can be raced',
    'approve replaces the old amount in one step, and the token has no increaseAllowance or decreaseAllowance. A spender who sees a change coming can use the old amount first and then the new one.',
    'Ask wallets to set the approval to zero, wait for that to confirm, check what was spent, and only then set the new amount. Adding increaseAllowance and decreaseAllowance makes changes safer, but does not remove the ordering risk completely.',
    `contract Token {
  mapping(address => mapping(address => uint)) public allowance;
  function approve(address s, uint n) external returns (bool) { allowance[msg.sender][s] = n; return true; }
}`, `contract Token {
  mapping(address => mapping(address => uint)) public allowance;
  function approve(address s, uint n) external returns (bool) { allowance[msg.sender][s] = n; return true; }
  function increaseAllowance(address s, uint n) external returns (bool) { allowance[msg.sender][s] += n; return true; }
  function decreaseAllowance(address s, uint n) external returns (bool) { allowance[msg.sender][s] -= n; return true; }
}`);
  add('owner-pause', 'medium', 'owner', 'The admin can stop all transfers',
    'A pause switch stops every holder from moving tokens until the admin turns it off. It can help in an emergency, but holders depend on that key.',
    'Put the pause behind several keys, give it a time limit, or let holders withdraw while it is on. Say in public who holds it.',
    `contract Token is ERC20, Pausable {
  address owner = msg.sender;
  function pause() external { require(msg.sender == owner); _pause(); }
  function _update(address from, address to, uint n) internal override whenNotPaused { super._update(from, to, n); }
}`, `contract Token is ERC20 {
  address owner = msg.sender;
  function rename() external { require(msg.sender == owner); }
}`);
  add('owner-sweep', 'high', 'owner', 'The admin can take tokens that belong to users',
    'The contract holds tokens that users paid in, but a rescue function lets the admin send any token, in any amount, to any address. Nothing stops it from taking the users’ tokens too.',
    'Let the rescue function refuse the token the contract holds for users, or allow only the amount above what is owed to them.',
    `interface IERC20 { function transfer(address, uint) external returns (bool); function transferFrom(address, address, uint) external returns (bool); }
contract Escrow {
  address owner = msg.sender; IERC20 usdc; mapping(address => uint) held;
  function pay(uint n) external { usdc.transferFrom(msg.sender, address(this), n); held[msg.sender] += n; }
  function rescue(address token, address to, uint n) external {
    require(msg.sender == owner);
    IERC20(token).transfer(to, n);
  }
}`, `interface IERC20 { function transfer(address, uint) external returns (bool); function transferFrom(address, address, uint) external returns (bool); }
contract Escrow {
  address owner = msg.sender; IERC20 usdc; mapping(address => uint) held;
  function pay(uint n) external { usdc.transferFrom(msg.sender, address(this), n); held[msg.sender] += n; }
  function rescue(address token, address to, uint n) external {
    require(msg.sender == owner);
    require(token != address(usdc));
    IERC20(token).transfer(to, n);
  }
}`);
  add('owner-upgrade', 'medium', 'owner', 'The admin can replace the code at once',
    'The contract can be upgraded, and one admin key decides when. New code could change any rule or balance, and users get no time to leave first.',
    'Put upgrades behind a timelock, so changes are announced days before they happen, or behind several keys.',
    `contract Vault is UUPSUpgradeable, OwnableUpgradeable {
  function _authorizeUpgrade(address) internal override onlyOwner {}
}`, `contract Vault is UUPSUpgradeable {
  address immutable timelock;
  constructor(address t) { timelock = t; }
  function _authorizeUpgrade(address) internal override { require(msg.sender == timelock); }
}`);
  add('timelock-bypass', 'medium', 'owner', 'The admin can replace the timelock, then act at once',
    'Upgrades must come from the timelock address, but an admin can change that address in one call. Naming themselves as the timelock removes the waiting time.',
    'Let only the timelock itself change the timelock address.',
    `contract Token is UUPSUpgradeable {
  address admin = msg.sender; address timelock;
  function setTimelock(address t) external { require(msg.sender == admin); timelock = t; }
  function _authorizeUpgrade(address) internal override { require(msg.sender == timelock); }
}`, `contract Token is UUPSUpgradeable {
  address timelock;
  function setTimelock(address t) external { require(msg.sender == timelock); timelock = t; }
  function _authorizeUpgrade(address) internal override { require(msg.sender == timelock); }
}`);
  add('owner-burn-any', 'medium', 'owner', 'The admin can burn tokens from any wallet',
    'A burn function takes tokens from an address the admin chooses, without that holder’s approval.',
    'Burn only the caller’s own tokens, or spend the holder’s approval first.',
    `contract Token is ERC20 {
  address burner;
  function burn(address from, uint n) external { require(msg.sender == burner); _burn(from, n); }
}`, `contract Token is ERC20 {
  function burnFrom(address from, uint n) external { _spendAllowance(from, msg.sender, n); _burn(from, n); }
}`);
  add('sig-chain', 'low', 'sign', 'A signature could work on two networks after a split',
    'The signing domain, which includes the network number, is worked out once when the contract is made and kept. If the network ever splits, a signature made on one copy also works on the other.',
    'Work the domain out again when the network number differs from the one it was made with, as OpenZeppelin’s EIP712 does.',
    `contract Token {
  bytes32 public DOMAIN_SEPARATOR;
  constructor() { DOMAIN_SEPARATOR = keccak256(abi.encode(block.chainid, address(this))); }
  function permit(address o, bytes32 h, uint8 v, bytes32 r, bytes32 s) external { require(ecrecover(keccak256(abi.encodePacked(DOMAIN_SEPARATOR, h)), v, r, s) == o); }
}`, `contract Token {
  bytes32 immutable CACHED; uint immutable CHAIN = block.chainid;
  constructor() { CACHED = keccak256(abi.encode(block.chainid, address(this))); }
  function domain() public view returns (bytes32) { return block.chainid == CHAIN ? CACHED : keccak256(abi.encode(block.chainid, address(this))); }
  function permit(address o, bytes32 h, uint8 v, bytes32 r, bytes32 s) external { require(ecrecover(keccak256(abi.encodePacked(domain(), h)), v, r, s) == o); }
}`);
  add('owner-single-step', 'info', 'owner', 'Ownership moves in one step',
    'A typing mistake in the new address loses the contract for good.',
    'Use a two-step transfer, such as Ownable2Step, where the new owner must accept.',
    `contract App is Ownable {
  constructor() Ownable(msg.sender) {}
}`, `contract App is Ownable2Step {
  constructor() Ownable(msg.sender) {}
}`);
  add('supply-one-wallet', 'info', 'owner', 'The whole first supply goes to one wallet',
    'This is common, but buyers should know. Whoever holds that wallet can sell into the market.',
    'Publish how the supply is shared, and lock team and liquidity tokens.',
    `contract Coin is ERC20 {
  constructor() ERC20("Coin", "C") { _mint(msg.sender, 1e27); }
}`, `contract Coin is ERC20 {
  constructor(address vesting, address pool) ERC20("Coin", "C") {
    _mint(vesting, 4e26); _mint(pool, 6e26);
  }
}`);

  /* Signatures */
  add('sig-zero', 'medium', 'sign', 'A bad signature can pass as address zero',
    'ecrecover returns address(0) when a signature is broken. If the expected signer was never set, the two match.',
    'Reject address(0), or use a tested library such as OpenZeppelin’s ECDSA.',
    `contract Gate {
  address signer;
  function check(bytes32 h, uint8 v, bytes32 r, bytes32 s) public view returns (bool) {
    address who = ecrecover(h, v, r, s);
    return who == signer;
  }
}`, `contract Gate {
  address signer;
  function check(bytes32 h, uint8 v, bytes32 r, bytes32 s) public view returns (bool) {
    address who = ecrecover(h, v, r, s);
    require(who != address(0));
    return who == signer;
  }
}`, 122);
  add('sig-replay', 'high', 'sign', 'The same signature can be used twice',
    'Nothing marks the signature as used, so one approval can be repeated until the money runs out.',
    'Include a nonce, a deadline and the chain in the signed message, and record each nonce.',
    `contract Cheque {
  address signer; IERC20 token;
  function cash(uint amount, bytes calldata sig) external {
    bytes32 h = keccak256(abi.encode(msg.sender, amount));
    require(ECDSA.recover(h, sig) == signer);
    require(token.transfer(msg.sender, amount));
  }
}`, `contract Cheque {
  address signer; IERC20 token; mapping(bytes32 => bool) used;
  function cash(uint amount, uint nonce, bytes calldata sig) external {
    bytes32 h = keccak256(abi.encode(block.chainid, address(this), msg.sender, amount, nonce));
    require(!used[h]);
    used[h] = true;
    require(ECDSA.recover(h, sig) == signer);
    require(token.transfer(msg.sender, amount));
  }
}`, 121);
  add('packed-collision', 'medium', 'sign', 'Two different inputs can give the same hash',
    'encodePacked joins text with no gap, so "ab" and "c" look the same as "a" and "bc".',
    'Use abi.encode, which keeps each value separate.',
    `contract Names {
  function key(string memory a, string memory b) public pure returns (bytes32) {
    return keccak256(abi.encodePacked(a, b));
  }
}`, `contract Names {
  function key(string memory a, string memory b) public pure returns (bytes32) {
    return keccak256(abi.encode(a, b));
  }
}`, 133);

  /* Prices and trades */
  add('spot-price', 'high', 'price', 'A price is read straight from a trading pool',
    'Someone can borrow a large amount, push the pool price, use your contract at the false price and pay the loan back, all in one transaction.',
    'Use a price feed such as Chainlink, or a time-weighted average price.',
    `contract Lend {
  IPair pair;
  function price() public view returns (uint) {
    (uint a, uint b, ) = pair.getReserves();
    return b * 1e18 / a;
  }
}`, `contract Lend {
  IFeed feed;
  function price() public view returns (uint) {
    (, int answer, , uint updatedAt, ) = feed.latestRoundData();
    require(answer > 0 && block.timestamp - updatedAt < 1 hours);
    return uint(answer);
  }
}`);
  add('stale-price', 'medium', 'price', 'An old price would be accepted',
    'Price feeds can stop updating. The contract never checks how old the price is.',
    'Read updatedAt and reject prices older than you can accept.',
    `contract Lend {
  IFeed feed;
  function price() public view returns (uint) {
    (, int answer, , , ) = feed.latestRoundData();
    return uint(answer);
  }
}`, `contract Lend {
  IFeed feed;
  function price() public view returns (uint) {
    (, int answer, , uint updatedAt, ) = feed.latestRoundData();
    require(block.timestamp - updatedAt < 1 hours);
    return uint(answer);
  }
}`);
  add('no-slippage', 'medium', 'price', 'A swap accepts any price',
    'The smallest accepted amount is zero. Trading bots can move the price just before the swap and keep the difference.',
    'Work out a fair minimum and pass it in.',
    `contract Seller {
  IRouter router; address[] path;
  function sell(uint amount) external {
    router.swapExactTokensForETH(amount, 0, path, msg.sender, block.timestamp);
  }
}`, `contract Seller {
  IRouter router; address[] path;
  function sell(uint amount, uint least, uint deadline) external {
    router.swapExactTokensForETH(amount, least, path, msg.sender, deadline);
  }
}`);
  add('weak-random', 'high', 'price', 'Random numbers can be predicted',
    'Block values are known to the block producer and to any contract in the same transaction. A draw based on them can be won on purpose.',
    'Use a verified random source such as Chainlink VRF.',
    `contract Lottery {
  address[] players;
  function draw() external view returns (address) {
    uint n = uint(keccak256(abi.encode(block.timestamp, block.prevrandao)));
    return players[n % players.length];
  }
}`, `contract Lottery {
  address[] players; address immutable source;
  constructor(address s) { require(s != address(0)); source = s; }
  function fulfil(uint word) external view returns (address) {
    require(msg.sender == source);
    return players[word % players.length];
  }
}`, 120);
  add('first-deposit', 'medium', 'price', 'The first deposit can distort everyone’s share',
    'A tiny first deposit followed by a direct transfer can push the share price so high that the next person’s shares round down to nothing.',
    'Fund the vault yourself at launch, or use virtual shares as OpenZeppelin’s ERC4626 does.',
    `contract Vault is ERC20 {
  IERC20 asset;
  constructor() ERC20("V", "V") {}
  function deposit(uint amount) external {
    uint shares = totalSupply() == 0 ? amount : amount * totalSupply() / asset.balanceOf(address(this));
    _mint(msg.sender, shares);
    asset.safeTransferFrom(msg.sender, address(this), amount);
  }
}`, `contract Vault is ERC20 {
  IERC20 asset; uint constant virtualShares = 1e3;
  constructor() ERC20("V", "V") {}
  function deposit(uint amount) external {
    uint shares = amount * (totalSupply() + virtualShares) / (asset.balanceOf(address(this)) + 1);
    _mint(msg.sender, shares);
    asset.safeTransferFrom(msg.sender, address(this), amount);
  }
}`);

  /* Maths */
  add('old-overflow', 'high', 'maths', 'Numbers can wrap around',
    'Before Solidity 0.8, going below zero gives an enormous number instead of an error. A balance of 0 minus 1 becomes a fortune.',
    'Move to Solidity 0.8 or later, or use a checked maths library.',
    `pragma solidity 0.6.12;
contract Coin {
  mapping(address => uint) balances;
  function transfer(address to, uint amount) public {
    require(balances[msg.sender] - amount >= 0);
    balances[msg.sender] -= amount;
    balances[to] += amount;
  }
}`, `pragma solidity 0.8.24;
contract Coin {
  mapping(address => uint) balances;
  function transfer(address to, uint amount) public {
    balances[msg.sender] -= amount;
    balances[to] += amount;
  }
}`, 101);
  add('unchecked-maths', 'low', 'maths', 'Overflow protection is switched off',
    'Inside an unchecked block, numbers can wrap around without an error.',
    'Keep unchecked for counters, and check the limits first everywhere else.',
    `contract Points {
  mapping(address => uint) points;
  function spend(uint n) external {
    unchecked { points[msg.sender] -= n; }
  }
}`, `contract Points {
  mapping(address => uint) points;
  function spend(uint n) external {
    points[msg.sender] -= n;
  }
}`, 101);
  add('array-length', 'high', 'maths', 'The size of a list is set by hand',
    'In old Solidity a list’s length can be pushed below zero or far beyond its data. That can open the contract’s whole storage to writing.',
    'Use push and pop, and move to Solidity 0.6 or later.',
    `pragma solidity 0.4.24;
contract List {
  uint[] items;
  function drop() public { items.length--; }
}`, `pragma solidity 0.8.24;
contract List {
  uint[] items;
  function drop() public { items.pop(); }
}`, 124);
  add('divide-first', 'low', 'maths', 'Dividing before multiplying loses value',
    'Solidity drops the remainder when it divides. Multiplying afterwards makes the lost part bigger.',
    'Multiply first and divide last.',
    `contract Reward {
  function due(uint stake, uint total, uint pot) public pure returns (uint) {
    return stake / total * pot;
  }
}`, `contract Reward {
  function due(uint stake, uint total, uint pot) public pure returns (uint) {
    return stake * pot / total;
  }
}`);

  /* Getting stuck */
  add('unchecked-call', 'medium', 'stuck', 'A failed payment goes unnoticed',
    'Low-level calls return false when they fail instead of stopping. The contract carries on as if the money arrived.',
    'Check the result with require.',
    `contract Payout {
  address payable winner;
  function pay() external {
    winner.send(1 ether);
  }
}`, `contract Payout {
  address payable winner;
  function pay() external {
    (bool ok, ) = winner.call{value: 1 ether}("");
    require(ok);
  }
}`, 104);
  add('unchecked-token', 'medium', 'stuck', 'A failed token transfer goes unnoticed',
    'Some tokens return false instead of stopping. Your records then say paid when nothing moved.',
    'Use SafeERC20, or check the returned value.',
    `contract Shop {
  IERC20 token;
  function buy(uint amount) external {
    token.transferFrom(msg.sender, address(this), amount);
  }
}`, `contract Shop {
  IERC20 token;
  function buy(uint amount) external {
    require(token.transferFrom(msg.sender, address(this), amount));
  }
}`, 104);
  add('loop-payment', 'medium', 'stuck', 'One bad wallet can block everyone’s payment',
    'Payments are sent in a loop. If a single one fails, the whole transaction is undone and nobody is paid.',
    'Record what each person is owed and let them collect it themselves.',
    `contract Split {
  address payable[] team;
  function payAll(uint share) external {
    for (uint i = 0; i < team.length; i++) { team[i].transfer(share); }
  }
}`, `contract Split {
  mapping(address => uint) owed;
  function collect() external {
    uint due = owed[msg.sender];
    owed[msg.sender] = 0;
    payable(msg.sender).transfer(due);
  }
}`, 113);
  add('growing-loop', 'low', 'stuck', 'A loop grows with a stored list',
    'Each new entry makes the function cost more gas. One day it may cost more than a block allows and stop working.',
    'Work through the list in parts, or change the design so no loop is needed.',
    `contract Members {
  address[] members; mapping(address => uint) points;
  function join() external { members.push(msg.sender); }
  function award() external {
    for (uint i = 0; i < members.length; i++) { points[members[i]] += 1; }
  }
}`, `contract Members {
  address[] members; mapping(address => uint) points;
  function join() external { members.push(msg.sender); }
  function award(uint from, uint to) external {
    require(to <= members.length && to - from <= 100);
    for (uint i = from; i < to; i++) { points[members[i]] += 1; }
  }
}`, 128);
  add('balance-equality', 'medium', 'stuck', 'An exact balance can be broken by a stranger',
    'Coins can be forced into any contract. If the code waits for an exact balance, one extra coin can block it forever.',
    'Keep your own total, or compare with >= instead of ==.',
    `contract Game {
  bool done;
  function play() external payable {
    if (address(this).balance == 10 ether) { done = true; }
  }
  function out() external { require(done); payable(msg.sender).transfer(1); }
}`, `contract Game {
  bool done; uint total;
  function play() external payable {
    total += msg.value;
    if (total >= 10 ether) { done = true; }
  }
  function out() external { require(done); payable(msg.sender).transfer(1); }
}`, 132);
  add('locked-ether', 'medium', 'stuck', 'Money can go in but never come out',
    'The contract accepts coins and has no function that sends them on.',
    'Add a guarded way to withdraw, or stop accepting payments.',
    `contract Jar {
  uint total;
  function give() external payable { total += msg.value; }
}`, `contract Jar {
  uint total; address payable immutable charity;
  constructor(address payable c) { require(c != address(0)); charity = c; }
  function give() external payable { total += msg.value; }
  function pass() external { charity.transfer(address(this).balance); }
}`);
  add('fixed-gas', 'low', 'stuck', 'The payment carries very little gas',
    'transfer and send pass on only 2,300 gas. Wallets that are contracts may need more, so the payment fails.',
    'Use call with a checked result, and update your records first.',
    `contract Refund {
  mapping(address => uint) owed;
  function claim() external {
    uint due = owed[msg.sender]; owed[msg.sender] = 0;
    payable(msg.sender).transfer(due);
  }
}`, `contract Refund {
  mapping(address => uint) owed;
  function claim() external {
    uint due = owed[msg.sender]; owed[msg.sender] = 0;
    (bool ok, ) = msg.sender.call{value: due}("");
    require(ok);
  }
}`, 134);

  /* Compiler and upkeep */
  add('floating-pragma', 'low', 'tidy', 'The compiler version is not fixed',
    'The build you tested and the build you deploy can come from different compilers.',
    'Name one exact version, such as pragma solidity 0.8.24;',
    `pragma solidity ^0.8.0;
contract A {}`, `pragma solidity 0.8.24;
contract A {}`, 103);
  add('old-compiler', 'low', 'tidy', 'The compiler is out of date',
    'Versions before 0.8 miss built-in overflow checks and years of fixes.',
    'Move to a recent 0.8 release and run your tests again.',
    `pragma solidity 0.5.17;
contract A {}`, `pragma solidity 0.8.24;
contract A {}`, 102);
  add('deprecated', 'low', 'tidy', 'The code uses words Solidity has retired',
    'Old names such as throw, sha3 and suicide stop newer compilers from building the contract.',
    'Use the current names: revert, keccak256 and selfdestruct.',
    `pragma solidity 0.4.24;
contract A {
  function f(uint x) public pure { if (x == 0) throw; }
}`, `pragma solidity 0.4.24;
contract A {
  function f(uint x) public pure { require(x != 0); }
}`, 111);
  add('zero-address', 'low', 'tidy', 'An important address could be set to zero',
    'One missing value at set-up can leave the contract with no owner or send fees nowhere.',
    'Reject address(0).',
    `contract Fees {
  address public collector;
  constructor(address c) { collector = c; }
}`, `contract Fees {
  address public collector;
  constructor(address c) { require(c != address(0)); collector = c; }
}`);
  add('no-event', 'info', 'tidy', 'Owner changes leave no public record',
    'Without an event, holders and monitoring tools cannot easily see that a setting changed.',
    'Emit an event whenever the owner changes something.',
    `contract Shop {
  address owner = msg.sender; uint price;
  function setPrice(uint next) external { require(msg.sender == owner); price = next; }
}`, `contract Shop {
  address owner = msg.sender; uint price; event PriceSet(uint next);
  function setPrice(uint next) external { require(msg.sender == owner); price = next; emit PriceSet(next); }
}`);
  add('assembly', 'info', 'tidy', 'Assembly here writes storage, calls out or creates contracts',
    'The compiler’s usual safety checks do not apply inside assembly. This block does more than read values: it writes storage, calls another contract or creates one, so a mistake can change balances or settings. Assembly that only reads, such as the network number or a code size, is not listed.',
    'Have a person read it closely, and explain each block in a comment.',
    `contract Store {
  function put(bytes32 slot, address a) public { assembly { sstore(slot, a) } }
}`, `contract Size {
  function size(address a) public view returns (uint n) { assembly { n := extcodesize(a) } }
}`);
  add('unlimited-approval', 'low', 'tidy', 'The contract approves unlimited spending',
    'If the approved contract is ever broken, every token held here can be taken.',
    'Approve only the amount needed for each action.',
    `contract Swapper {
  IERC20 token; address router;
  function prepare() external { require(token.approve(router, type(uint256).max)); }
}`, `contract Swapper {
  IERC20 token; address router;
  function prepare(uint amount) external { require(token.approve(router, amount)); }
}`);
  add('public-secret', 'medium', 'tidy', 'A secret is stored where everyone can read it',
    'Private only hides a value from other contracts. Anyone can read it from the blockchain.',
    'Keep secrets off the chain, or store only a hash made with a long random value.',
    `contract Box {
  string private password;
  constructor(string memory p) { password = p; }
}`, `contract Box {
  bytes32 private lockHash;
  constructor(bytes32 h) { lockHash = h; }
}`, 136);
  add('hidden-character', 'high', 'tidy', 'Invisible characters change how the code reads',
    'Special text-direction characters can make code look different from what the compiler sees.',
    'Delete the characters and treat the file’s source with suspicion.',
    'contract A {\n  /* \u202E } \u2066 only the owner */\n  uint x;\n}', `contract A {
  uint x;
}`, 130);
  add('todo-left', 'info', 'tidy', 'An unfinished note was left in the code',
    'A TODO or FIXME often marks something the author knew was not ready.',
    'Finish it or remove it before review.',
    `contract A {
  // TODO add a limit here
  uint x;
}`, `contract A {
  // Limited to 100 by the caller
  uint x;
}`);
  /* When a result is usually fine, and reasons a reviewer can pick when marking it "not a problem".
     Taken from how these results were judged in Apptochain's published reviews. "often" marks the checks that were
     right less than a quarter of the time there, so they are shown as worth a quick look rather than a warning. */

  /* ---------- NFT collections (ERC-721 and ERC-1155) ---------- */
  add('nft-metadata-change', 'medium', 'nft', 'The owner can change the artwork and metadata after sale',
    'The owner can point the collection at a new metadata address at any time. Buyers paid for one set of images and traits, and the owner can swap them, or point them at a dead link.',
    'Let the owner freeze the metadata for good once the collection is revealed, and store it on IPFS or Arweave.',
    `contract Art is ERC721, Ownable {
  string baseURI;
  function setBaseURI(string calldata next) external onlyOwner { baseURI = next; }
}`, `contract Art is ERC721, Ownable {
  string baseURI; bool frozen;
  function setBaseURI(string calldata next) external onlyOwner { require(!frozen); baseURI = next; }
  function freeze() external onlyOwner { frozen = true; }
}`);
  add('nft-royalty-change', 'low', 'nft', 'The owner can set any royalty',
    'The owner can change the royalty on resales with no upper limit, up to taking the whole sale price on marketplaces that honour ERC-2981.',
    'Limit the royalty in the code, for example to 10%, and say so publicly.',
    `contract Art is ERC721, ERC2981, Ownable {
  function setRoyalty(address to, uint96 bps) external onlyOwner { _setDefaultRoyalty(to, bps); }
}`, `contract Art is ERC721, ERC2981, Ownable {
  function setRoyalty(address to, uint96 bps) external onlyOwner { require(bps <= 1000); _setDefaultRoyalty(to, bps); }
}`);
  add('nft-owner-transfer', 'high', 'nft', 'The owner can move anyone’s NFT',
    'An owner-only function moves an NFT from any holder to any address, without the holder’s approval. Whoever controls the owner key can take every NFT in the collection.',
    'Remove the function, or only allow moves that the holder approved.',
    `contract Art is ERC721, Ownable {
  function recover(address from, address to, uint256 id) external onlyOwner { _transfer(from, to, id); }
}`, `contract Art is ERC721, Ownable {
  function recover(address from, address to, uint256 id) external onlyOwner { require(_isApprovedOrOwner(msg.sender, id)); _transfer(from, to, id); }
}`);
  add('nft-owner-burn', 'medium', 'nft', 'The owner can destroy anyone’s NFT',
    'An owner-only function burns any NFT by its number, whoever holds it.',
    'Only let holders, or those they approved, burn their own NFTs.',
    `contract Art is ERC721, Ownable {
  function remove(uint256 id) external onlyOwner { _burn(id); }
}`, `contract Art is ERC721, Ownable {
  function remove(uint256 id) external { require(ownerOf(id) == msg.sender); _burn(id); }
}`);
  add('nft-no-max-supply', 'medium', 'nft', 'There is no limit on how many NFTs can be made',
    'Minting has no maximum. More NFTs can always be created, which can make existing ones worth less, and buyers can’t rely on the collection size they were promised.',
    'Set a fixed maximum supply in the code and check it in every mint function.',
    `contract Art is ERC721 {
  uint256 next;
  function mint() external payable { require(msg.value >= 0.05 ether); _mint(msg.sender, next); next++; }
}`, `contract Art is ERC721 {
  uint256 next; uint256 constant MAX_SUPPLY = 10000;
  function mint() external payable { require(msg.value >= 0.05 ether); require(next < MAX_SUPPLY); _mint(msg.sender, next); next++; }
}`);
  add('nft-safemint-reentry', 'high', 'nft', '_safeMint lets the buyer run code before the mint is recorded',
    '_safeMint calls the receiving contract (onERC721Received) before this function finishes. Counts written after it, such as how many a wallet has minted, are still old during that call, so a contract can mint again and get past the limit.',
    'Update every count before calling _safeMint, or add a nonReentrant guard.',
    `contract Art is ERC721 {
  mapping(address => uint256) minted; uint256 next; uint256 constant MAX_SUPPLY = 5000;
  function mint(uint256 n) external {
    require(minted[msg.sender] + n <= 2 && next + n <= MAX_SUPPLY);
    for (uint256 i; i < n; i++) _safeMint(msg.sender, next + i);
    minted[msg.sender] += n; next += n;
  }
}`, `contract Art is ERC721 {
  mapping(address => uint256) minted; uint256 next; uint256 constant MAX_SUPPLY = 5000;
  function mint(uint256 n) external {
    require(minted[msg.sender] + n <= 2 && next + n <= MAX_SUPPLY);
    uint256 first = next; minted[msg.sender] += n; next += n;
    for (uint256 i; i < n; i++) _safeMint(msg.sender, first + i);
  }
}`);
  add('nft-mint-unpaid', 'high', 'nft', 'A paid mint never checks the payment',
    'The contract has a price, and the mint function accepts money, but it never checks msg.value. Anyone can mint for free.',
    'Check msg.value against the price times the number minted.',
    `contract Art is ERC721 {
  uint256 price = 0.05 ether; uint256 next; uint256 constant MAX_SUPPLY = 5000;
  function mint() external payable { require(next < MAX_SUPPLY); _mint(msg.sender, next++); }
}`, `contract Art is ERC721 {
  uint256 price = 0.05 ether; uint256 next; uint256 constant MAX_SUPPLY = 5000;
  function mint() external payable { require(msg.value >= price); require(next < MAX_SUPPLY); _mint(msg.sender, next++); }
}`);
  add('nft-owner-operator', 'high', 'nft', 'The owner can approve an address to move every holder’s NFTs',
    'isApprovedForAll says yes for an address the owner can change. Whoever the owner names there can move any NFT from any holder.',
    'Don’t approve anyone automatically, or fix the address in the code so it can’t be changed.',
    `contract Art is ERC721, Ownable {
  address operator;
  function setOperator(address o) external onlyOwner { operator = o; }
  function isApprovedForAll(address holder, address op) public view override returns (bool) {
    if (op == operator) return true;
    return super.isApprovedForAll(holder, op);
  }
}`, `contract Art is ERC721, Ownable {
  function isApprovedForAll(address holder, address op) public view override returns (bool) {
    return super.isApprovedForAll(holder, op);
  }
}`);

  const HINTS = {
    'nft-metadata-change': [0, 'Often normal before the reveal, as long as the project freezes the metadata afterwards.', ['The collection is not revealed yet; the project has said it will freeze the metadata after the reveal.', 'The metadata is already frozen on chain, so this function can no longer be used.']],
    'nft-no-max-supply': [0, 'Fine for open editions, where an unlimited supply is the plan and buyers are told so.', ['This is an open edition: an unlimited supply is the stated plan.', 'Minting ended, and the function that mints can no longer be called.']],
    'nft-royalty-change': [1, 'Usually fine when the project publishes its royalty and marketplaces cap it anyway.', ['The royalty is published, and the owner key is held by a multisig.', 'Marketplaces in use cap royalties, so the owner can’t take more in practice.']],
    'floating-pragma': [1, 'Usually fine when the project’s build settings fix one compiler version, or the tests used one fixed version.', ['The project’s build settings fix one compiler version.', 'We tested with one fixed version, which this report names.']],
    'old-compiler': [1, 'Usually fine for code written when that version was normal, as long as it was tested with it.', ['This version was usual when the code was written, and the tests passed with it.', 'The project fixes this version on purpose, so that everyone gets the same code.']],
    'zero-address': [1, 'Usually fine when only the deployer or an admin sets this address, because a mistake would be noticed at once.', ['Only the person who sets up the contract, or its admin, can choose this address.', 'A wrong address would be noticed at once, and it can be set again.']],
    'old-overflow': [1, 'Usually fine when the code checks the sum itself, or the numbers can’t get that large.', ['The code checks these sums itself, or the numbers can’t get that large.', 'Each subtraction comes after a check of the same balance.']],
    'unchecked-maths': [1, 'Usually fine when a check just before, or the total supply, keeps the numbers in range.', ['A check just before, or the total supply, keeps these numbers in range.']],
    assembly: [1, 'Fine when a person has read the block and the tests use it.', ['We read these lines by hand, and the tests used them.']],
    'no-event': [1, 'Fine when the change already leaves another record, such as a Transfer event, or is made only once at set-up.', ['This change already leaves a record, such as a Transfer event.', 'This setting is chosen once, when the contract is set up.']],
    'unchecked-token': [1, 'Fine when the token always stops the transaction if a transfer fails.', ['This token stops the transaction if a transfer fails, so a failure can’t go unnoticed.']],
    'default-visibility': [1, 'Fine when the function is meant to be open to everyone.', ['This function is meant to be open to everyone, as in any token.']],
    'todo-left': [1, 'Fine when the note is only a comment and the code is finished.', ['This is a comment, and it does not change what the code does.']],
    'supply-one-wallet': [1, 'Fine when the first holder shares the supply out as planned. Check on the blockchain where it went.', ['The first holder shares the supply out. Check on the blockchain where it went.']],
    'growing-loop': [0, 'Fine when only an admin can add to the list and it stays short.', ['Only an admin can add to this list, so it stays short.']],
    'sig-zero': [0, 'Fine when a later step refuses the empty address.', ['A later step refuses the empty address, so such a signature can’t be used.']],
    'owner-single-step': [0, 'Fine when the owner is a wallet that needs several keys, or ownership is meant to be handed over only once.', ['The owner is a wallet that needs several keys.', 'Ownership was given up, so it can’t be handed over by mistake.']],
    'owner-mint': [0, 'Less serious when a limit in the code caps how much can be created, or only a trusted contract can create tokens.', ['A limit in the code caps how much can be created, which the tests confirmed.', 'Only a trusted contract of the project can create tokens.']],
    'open-setting': [0, 'Fine when anyone is meant to call it, for example to bring rewards up to date.', ['Anyone may call this on purpose. It only brings values up to date.']],
    'locked-ether': [0, 'Fine when all ether that comes in goes straight out again.', ['All ether that comes in goes straight out again.']],
    'owner-burn-any': [0, 'Expected for bridged tokens, where the bridge burns tokens that leave this network, and for penalties (slashing).', ['This is the bridge burning tokens that leave this network.', 'This is a penalty the project announces: slashing a stake.']],
    'owner-upgrade': [0, 'Less serious when the admin is a timelock or a wallet that needs several keys. Check on the blockchain who holds the role.', ['The admin is a timelock, so upgrades are announced first.', 'The admin is a wallet that needs several keys.']],
    'owner-pause': [0, 'Less serious when the pause is held by several keys and is meant for emergencies only.', ['The pause is held by a wallet that needs several keys.']]
  };
  L.forEach(x => { const h = HINTS[x.id]; x.often = !!(h && h[0]); x.fine = h ? h[1] : ''; x.reasons = h ? h[2] : []; });

  return L;
});
