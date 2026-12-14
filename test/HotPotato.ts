import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { HotPotato, HotPotato__factory } from "../types";
import { expect } from "chai";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
  charlie: HardhatEthersSigner;
};

describe("HotPotato", function () {
  let signers: Signers;
  let hotPotato: HotPotato;
  let contractAddress: string;
  const STAKE = ethers.parseEther("0.01");

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = {
      deployer: ethSigners[0],
      alice: ethSigners[1],
      bob: ethSigners[2],
      charlie: ethSigners[3],
    };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This test suite runs in the FHEVM mock environment");
      this.skip();
    }

    const factory = (await ethers.getContractFactory("HotPotato")) as HotPotato__factory;
    hotPotato = (await factory.deploy()) as HotPotato;
    contractAddress = await hotPotato.getAddress();
  });

  it("creates a room with an encrypted non-zero fuse handle", async function () {
    const tx = await hotPotato.connect(signers.alice).createRoom(STAKE, 3, { value: STAKE });
    await tx.wait();

    const meta = await hotPotato.getRoomMeta(1);
    expect(meta.id).to.eq(1n);
    expect(meta.stakePerTurn).to.eq(STAKE);
    expect(meta.pot).to.eq(STAKE);
    expect(meta.state).to.eq(0n); // Waiting

    const details = await hotPotato.getRoomStateDetails(1);
    expect(details.encryptedFuseHandle).to.not.eq(ethers.ZeroHash);
    expect(details.currentHolder).to.eq(signers.alice.address);
  });

  it("plays a full multiplayer match until the encrypted fuse detonates and pays survivors", async function () {
    // 1. Alice creates room for 3 players
    await (await hotPotato.connect(signers.alice).createRoom(STAKE, 3, { value: STAKE })).wait();

    // 2. Bob and Charlie join (auto-starts game at 3 players)
    await (await hotPotato.connect(signers.bob).joinRoom(1, { value: STAKE })).wait();
    await (await hotPotato.connect(signers.charlie).joinRoom(1, { value: STAKE })).wait();

    let meta = await hotPotato.getRoomMeta(1);
    expect(meta.state).to.eq(1n); // Active
    expect(meta.pot).to.eq(STAKE * 3n);

    const signerMap: Record<string, HardhatEthersSigner> = {
      [signers.alice.address]: signers.alice,
      [signers.bob.address]: signers.bob,
      [signers.charlie.address]: signers.charlie,
    };

    const balancesBeforeExplosion: Record<string, bigint> = {
      [signers.alice.address]: await ethers.provider.getBalance(signers.alice.address),
      [signers.bob.address]: await ethers.provider.getBalance(signers.bob.address),
      [signers.charlie.address]: await ethers.provider.getBalance(signers.charlie.address),
    };

    let exploded = false;
    let turns = 0;

    // Loop up to 12 passes (max possible fuse is 9)
    while (!exploded && turns < 12) {
      turns++;
      const details = await hotPotato.getRoomStateDetails(1);
      const holderAddress = details.currentHolder;
      const holderSigner = signerMap[holderAddress];

      // Holder passes the bomb
      await (await hotPotato.connect(holderSigner).passBomb(1, { value: STAKE })).wait();

      const pendingDetails = await hotPotato.getRoomStateDetails(1);
      const checkHandle = pendingDetails.pendingCheckHandle;

      // Decrypt publicly decryptable explosion check handle via Zama KMS mock
      const decryptRes = await fhevm.publicDecrypt([checkHandle]);
      const isExploded = Boolean(decryptRes.clearValues[checkHandle]);

      // Resolve the turn onchain with cryptographic proof
      await (await hotPotato.resolveTurn(1, isExploded, decryptRes.decryptionProof)).wait();

      if (isExploded) {
        exploded = true;
        const finalMeta = await hotPotato.getRoomMeta(1);
        const finalDetails = await hotPotato.getRoomStateDetails(1);

        expect(finalMeta.state).to.eq(3n); // Exploded
        expect(finalMeta.pot).to.eq(0n);
        expect(finalDetails.loser).to.eq(holderAddress);

        console.log(`      BOOM on pass #${turns}! Loser: ${holderAddress}`);

        // Verify survivors received payouts
        for (const addr of Object.keys(signerMap)) {
          if (addr !== holderAddress) {
            const balAfter = await ethers.provider.getBalance(addr);
            expect(balAfter).to.be.gt(balancesBeforeExplosion[addr]);
          }
        }
      }
    }

    expect(exploded).to.eq(true);
    expect(turns).to.be.gte(2);
    expect(turns).to.be.lte(9);
  });
});
