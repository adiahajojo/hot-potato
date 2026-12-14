# Hot Potato: Cursed Bomb

A confidential multiplayer pass-the-bomb game built on the Zama Protocol (FHEVM) and deployed on Ethereum Sepolia.

## Live Deployment

- **Live App:** https://hot-potato-theta.vercel.app

- **Network:** Ethereum Sepolia Testnet (`chainId: 11155111`)
- **Contract Address:** `0xDb725483bF4Ae5977b17ee69e4BfC80f552d7E34`

## Why Confidentiality Matters

On a transparent blockchain, a pass-the-bomb game is impossible because anyone can inspect contract storage on Etherscan, read the remaining fuse counter, and know the exact turn the bomb will detonate.

**Hot Potato: Cursed Bomb** solves this using Zama FHEVM:
1. **Encrypted Onchain Random Fuse (`euint8`):** When a room is created, the smart contract generates a secret fuse length between `2` and `9` passes using `FHE.randEuint8(8)`. Neither the room creator, players, nor block explorers can see the fuse value.
2. **Homomorphic Countdown:** Every time the current holder passes the bomb and adds their ETH stake to the prize pool, the contract decrements `encryptedFuse` inside FHE (`FHE.sub`) and evaluates `FHE.eq(nextFuse, 0)` without exposing the remaining turns.
3. **Verifiable Public Decryption:** After each pass, only the single boolean result (`exploded`) is marked publicly decryptable via `FHE.makePubliclyDecryptable`. The Zama KMS Relayer decrypts the boolean and returns a cryptographic signature proof verified onchain via `FHE.checkSignatures`.
4. **Automatic Pot Settlement & Anti-Stall Protection:** When the fuse reaches zero, the bomb detonates on the current holder and the contract splits the accumulated ETH pot equally among all surviving players. If a holder stalls past `TURN_TIMEOUT` (5 minutes), anyone can trigger `forceDetonate`.

## Project Structure

- `contracts/HotPotato.sol` - FHEVM smart contract managing encrypted fuses, turns, KMS signature checks, and payouts.
- `test/HotPotato.ts` - Hardhat FHEVM test suite simulating full multiplayer rounds until detonation.
- `deploy/deploy.ts` - Hardhat deployment script for Sepolia.
- `frontend/` - React + Vite + TypeScript web interface integrated with `@zama-fhe/relayer-sdk`.

## Local Setup & Testing

### 1. Smart Contracts
```bash
npm install
npm run compile
npm test
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

## Disclaimer

This project is not audited, endorsed or operated by Zama. Use at your own risk.
