/* Apptochain report list.

   type 'Practice'  a contract written for this site. It is scanned live in the page.
   type 'Audit'     a finished client audit. Add one only with the client's permission:
     { id: 'A-001', type: 'Audit', name: 'Project name', date: '2027-01-20', intro: 'What was reviewed',
       fingerprint: 'the code fingerprint shown after a scan', link: 'https://…the full report',
       reading: [{ sev: 'high', title: '…', why: '…', fix: '…', state: 'Fixed' }] }
*/
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ApptoReports = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return [
    {
      id: 'P-001', type: 'Practice', name: 'Piggy Vault', date: '2026-12-18',
      intro: 'A small savings contract. People deposit coins, wait until a date, then withdraw. We wrote it with mistakes left in on purpose.',
      reading: [{ sev: 'high', title: 'Anyone can lock another saver’s money', line: 14, why: 'addTime lets the caller name any saver. A stranger can push someone’s date a hundred years ahead. The scanner did not flag it, because nothing about the code looks unusual. Only the rule is wrong.', fix: 'Use msg.sender in place of the "who" input, and set the longest wait allowed.', state: 'Open' }],
      files: [{ name: 'PiggyVault.sol', text: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PiggyVault {
  address owner = msg.sender;
  mapping(address => uint) saved;
  mapping(address => uint) openAt;

  function deposit(uint waitDays) external payable {
    saved[msg.sender] += msg.value;
    openAt[msg.sender] = block.timestamp + waitDays * 1 days;
  }

  function addTime(address who, uint extraDays) external {
    openAt[who] += extraDays * 1 days;
  }

  function withdraw() external {
    require(block.timestamp >= openAt[msg.sender], "Too early");
    uint due = saved[msg.sender];
    (bool ok, ) = msg.sender.call{value: due}("");
    require(ok);
    saved[msg.sender] = 0;
  }

  function rescue(address payable to) external {
    require(tx.origin == owner);
    to.transfer(address(this).balance);
  }
}
` }]
    },
    {
      id: 'P-002', type: 'Practice', name: 'Taxed Token', date: '2026-12-18',
      intro: 'A launch token with fees, trading limits and a block list, in the style many small projects use. We wrote it to show how much power an owner can keep.',
      reading: [{ sev: 'high', title: 'Together, the powers let the owner stop everyone selling', line: 52, why: 'Each power looks ordinary alone. Combined, the owner can close trading, set the sell fee to 100% or block any wallet, while the owner’s own transfers skip every rule. Holders could be trapped.', fix: 'Fix the highest fee in the code, make the trading switch one-way, remove the block list, and give up ownership after launch.', state: 'Open' }],
      files: [{ name: 'TaxedToken.sol', text: `// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

contract TaxedToken {
  string public name = "Taxed Token";
  string public symbol = "TAXD";
  uint8 public decimals = 18;
  uint public totalSupply = 1e27;
  address public owner;
  address public feeWallet;
  uint public buyFee = 3;
  uint public sellFee = 3;
  uint public maxTxAmount = 1e25;
  bool public tradingOpen;
  mapping(address => uint) balances;
  mapping(address => bool) public blacklist;
  mapping(address => bool) public isPool;

  event Transfer(address indexed from, address indexed to, uint value);

  modifier onlyOwner() {
    require(msg.sender == owner, "Owner only");
    _;
  }

  constructor(address wallet) {
    owner = msg.sender;
    feeWallet = wallet;
    balances[msg.sender] = totalSupply;
  }

  function balanceOf(address who) external view returns (uint) { return balances[who]; }

  function mint(address to, uint amount) external onlyOwner {
    totalSupply += amount;
    balances[to] += amount;
    emit Transfer(address(0), to, amount);
  }

  function setFees(uint buy, uint sell) external onlyOwner {
    buyFee = buy;
    sellFee = sell;
  }

  function setTrading(bool open) external onlyOwner { tradingOpen = open; }
  function setMaxTx(uint amount) external onlyOwner { maxTxAmount = amount; }
  function setBlacklist(address who, bool on) external onlyOwner { blacklist[who] = on; }
  function setPool(address who, bool on) external onlyOwner { isPool[who] = on; }

  function transferOwnership(address next) external onlyOwner { owner = next; }

  function transfer(address to, uint amount) external returns (bool) {
    require(!blacklist[msg.sender] && !blacklist[to], "Blocked");
    uint fee;
    if (msg.sender != owner && to != owner) {
      require(tradingOpen, "Trading closed");
      require(amount <= maxTxAmount, "Over the limit");
      if (isPool[to]) fee = amount * sellFee / 100;
      else if (isPool[msg.sender]) fee = amount * buyFee / 100;
    }
    balances[msg.sender] -= amount;
    balances[feeWallet] += fee;
    balances[to] += amount - fee;
    emit Transfer(msg.sender, to, amount - fee);
    return true;
  }
}
` }]
    },
    {
      id: 'P-003', type: 'Practice', name: 'Steady Token', date: '2026-12-18',
      intro: 'A plain fixed-supply token with no owner. We wrote it to show what a quiet scan looks like.',
      reading: [],
      files: [{ name: 'SteadyToken.sol', text: `// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

contract SteadyToken {
  string public constant name = "Steady Token";
  string public constant symbol = "STDY";
  uint8 public constant decimals = 18;
  uint public constant totalSupply = 1e27;

  mapping(address => uint) public balanceOf;
  mapping(address => mapping(address => uint)) public allowance;

  event Transfer(address indexed from, address indexed to, uint value);
  event Approval(address indexed holder, address indexed spender, uint value);

  constructor(address vesting, address pool) {
    require(vesting != address(0) && pool != address(0), "Missing address");
    balanceOf[vesting] = 4e26;
    balanceOf[pool] = 6e26;
    emit Transfer(address(0), vesting, 4e26);
    emit Transfer(address(0), pool, 6e26);
  }

  function transfer(address to, uint value) external returns (bool) {
    _move(msg.sender, to, value);
    return true;
  }

  function approve(address spender, uint value) external returns (bool) {
    allowance[msg.sender][spender] = value;
    emit Approval(msg.sender, spender, value);
    return true;
  }

  function transferFrom(address from, address to, uint value) external returns (bool) {
    allowance[from][msg.sender] -= value;
    _move(from, to, value);
    return true;
  }

  function _move(address from, address to, uint value) private {
    require(to != address(0), "Missing address");
    balanceOf[from] -= value;
    balanceOf[to] += value;
    emit Transfer(from, to, value);
  }
}
` }]
    }
  ];
});
