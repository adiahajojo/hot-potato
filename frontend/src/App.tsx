import React, { useEffect, useState, useCallback } from "react";
import { BrowserProvider, Contract, formatEther, parseEther } from "ethers";
import { initSDK, createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/web";
import { CONTRACT_ADDRESS, HOT_POTATO_ABI, SEPOLIA_CHAIN_ID } from "./contract";
import "./styles.css";

const h = React.createElement;

type RoomData = {
  id: bigint;
  stakePerTurn: bigint;
  pot: bigint;
  maxPlayers: bigint;
  passCount: bigint;
  lastActionTime: bigint;
  state: number;
  creator: string;
  players: string[];
  currentHolder: string;
  loser: string;
  pendingCheckHandle: string;
  encryptedFuseHandle: string;
};

const STATE_LABELS = [
  "Lobby Open",
  "Active Round",
  "Verifying KMS Proof",
  "Detonated",
];

function shortAddr(addr: string) {
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return "None";
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

function playTone(type: "tick" | "boom", muted: boolean) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "tick") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(620, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } else {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.65);
      gain.gain.setValueAtTime(0.35, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.68);
      osc.start();
      osc.stop(ctx.currentTime + 0.7);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

function renderBombGraphic(state: number, passCount: bigint) {
  if (state === 3) {
    return h(
      "svg",
      { width: 112, height: 112, viewBox: "0 0 120 120" },
      h("polygon", {
        points:
          "60,6 74,34 106,24 88,52 114,72 82,80 90,112 60,92 30,112 38,80 6,72 32,52 14,24 46,34",
        fill: "#ef4444",
      }),
      h("polygon", {
        points:
          "60,22 70,42 92,36 78,56 96,70 74,76 80,98 60,84 40,98 46,76 24,70 42,56 28,36 50,42",
        fill: "#facc15",
      }),
      h(
        "text",
        {
          x: "60",
          y: "66",
          textAnchor: "middle",
          fill: "#090d16",
          fontSize: "16",
          fontWeight: "900",
        },
        "BOOM"
      )
    );
  }

  const animClass =
    state === 1 || state === 2
      ? passCount >= 4n
        ? "bomb-fast"
        : "bomb-active"
      : "";

  return h(
    "svg",
    { width: 112, height: 112, viewBox: "0 0 120 120", className: animClass },
    h("defs", null,
      h("radialGradient", { id: "bombGrad", cx: "35%", cy: "35%", r: "65%" },
        h("stop", { offset: "0%", stopColor: "#334155" }),
        h("stop", { offset: "70%", stopColor: "#0f172a" }),
        h("stop", { offset: "100%", stopColor: "#020617" })
      )
    ),
    h("rect", { x: "50", y: "26", width: "20", height: "12", rx: "3", fill: "#475569" }),
    h("path", {
      d: "M60 26 C60 14, 76 12, 84 18",
      stroke: "#94a3b8",
      strokeWidth: "4",
      fill: "none",
      strokeLinecap: "round",
    }),
    h("circle", { cx: "60", cy: "72", r: "38", fill: "url(#bombGrad)", stroke: "#1e293b", strokeWidth: "2" }),
    h("circle", { cx: "46", cy: "56", r: "8", fill: "rgba(255,255,255,0.08)" }),
    (state === 1 || state === 2) &&
      h("circle", {
        cx: "86",
        cy: "18",
        r: "7",
        fill: "#facc15",
        className: "spark-anim",
      }),
    h(
      "text",
      {
        x: "60",
        y: "77",
        textAnchor: "middle",
        fill: "#facc15",
        fontSize: "13",
        fontWeight: "800",
        className: "mono",
      },
      "FHE"
    )
  );
}

export default function App() {
  const [account, setAccount] = useState<string>("");
  const [fheInstance, setFheInstance] = useState<any>(null);
  const [fheReady, setFheReady] = useState<boolean>(false);
  const [roomIdInput, setRoomIdInput] = useState<string>("1");
  const [activeRoomId, setActiveRoomId] = useState<bigint>(1n);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [nextRoomId, setNextRoomId] = useState<bigint>(1n);

  const [stakeInput, setStakeInput] = useState<string>("0.001");
  const [maxPlayersInput, setMaxPlayersInput] = useState<string>("2");
  const [statusMsg, setStatusMsg] = useState<string>(
    "Connect MetaMask on Sepolia to create or join an encrypted room."
  );
  const [busy, setBusy] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);

  const explorerBase = "https://sepolia." + "etherscan.io/address/" + CONTRACT_ADDRESS;

  const initZama = useCallback(async () => {
    try {
      await initSDK();
      const instance = await createInstance({
        ...SepoliaConfig,
        network: (window as any).ethereum,
      });
      setFheInstance(instance);
      setFheReady(true);
    } catch (err: any) {
      console.error("FHE init error:", err);
      setStatusMsg("FHE SDK init warning: " + (err?.message || String(err)));
    }
  }, []);

  const connectWallet = async () => {
    const eth = (window as any).ethereum;
    if (!eth) {
      setStatusMsg("MetaMask not detected. Please install a Web3 wallet.");
      return;
    }
    try {
      const provider = new BrowserProvider(eth);
      const accounts = await provider.send("eth_requestAccounts", []);
      const network = await provider.getNetwork();
      if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
        try {
          await eth.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0xaa36a7" }],
          });
        } catch {
          setStatusMsg("Please switch your wallet network to Ethereum Sepolia.");
          return;
        }
      }
      setAccount(accounts[0]);
      setStatusMsg("Wallet connected. Initializing Zama FHEVM Relayer...");
      await initZama();
      setStatusMsg("Relayer online. Create a room or load an active match.");
    } catch (err: any) {
      setStatusMsg("Connection error: " + (err?.message || String(err)));
    }
  };

  const fetchRoom = useCallback(async (idToLoad: bigint) => {
    const eth = (window as any).ethereum;
    if (!eth) return;
    try {
      const provider = new BrowserProvider(eth);
      const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, provider);
      const latestId: bigint = await contract.nextRoomId();
      setNextRoomId(latestId);

      if (idToLoad < 1n || idToLoad >= latestId) {
        setRoom(null);
        return;
      }

      const [meta, details] = await Promise.all([
        contract.getRoomMeta(idToLoad),
        contract.getRoomStateDetails(idToLoad),
      ]);

      setRoom({
        id: meta[0],
        stakePerTurn: meta[1],
        pot: meta[2],
        maxPlayers: meta[3],
        passCount: meta[4],
        lastActionTime: meta[5],
        state: Number(meta[6]),
        creator: details[0],
        players: details[1],
        currentHolder: details[2],
        loser: details[3],
        pendingCheckHandle: details[4],
        encryptedFuseHandle: details[5],
      });
    } catch (err) {
      console.error("Fetch room error:", err);
    }
  }, []);

  useEffect(() => {
    fetchRoom(activeRoomId);
    const timer = setInterval(() => fetchRoom(activeRoomId), 5000);
    return () => clearInterval(timer);
  }, [activeRoomId, fetchRoom]);

  const handleCreateRoom = async () => {
    if (!account) return;
    setBusy(true);
    try {
      const provider = new BrowserProvider((window as any).ethereum);
      const signer = await provider.getSigner();
      const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);
      const stakeWei = parseEther(stakeInput);
      const maxP = BigInt(maxPlayersInput);

      setStatusMsg("Generating encrypted random fuse onchain...");
      const expectedRoomId: bigint = await contract.nextRoomId();
      const tx = await contract.createRoom(stakeWei, maxP, { value: stakeWei });
      await tx.wait();

      playTone("tick", muted);
      setActiveRoomId(expectedRoomId);
      setRoomIdInput(expectedRoomId.toString());
      await fetchRoom(expectedRoomId);
      setStatusMsg(
        "Room #" + expectedRoomId.toString() + " live. Fuse length is encrypted onchain."
      );
    } catch (err: any) {
      setStatusMsg("Create failed: " + (err?.reason || err?.message || String(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async () => {
    if (!account || !room) return;
    setBusy(true);
    try {
      const provider = new BrowserProvider((window as any).ethereum);
      const signer = await provider.getSigner();
      const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);

      setStatusMsg("Joining room and matching pot stake...");
      const tx = await contract.joinRoom(room.id, { value: room.stakePerTurn });
      await tx.wait();
      playTone("tick", muted);
      await fetchRoom(room.id);
      setStatusMsg("Joined Room #" + room.id.toString() + ".");
    } catch (err: any) {
      setStatusMsg("Join failed: " + (err?.reason || err?.message || String(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleStartEarly = async () => {
    if (!account || !room) return;
    setBusy(true);
    try {

const provider = new BrowserProvider((window as any).ethereum);
const signer = await provider.getSigner();
const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);
setStatusMsg("Starting round...");
const tx = await contract.startGame(room.id);
await tx.wait();
playTone("tick", muted);
await fetchRoom(room.id);
setStatusMsg("Round active. Holder must pass the bomb before the fuse expires.");
} catch (err: any) {
setStatusMsg("Start failed: " + (err?.reason || err?.message || String(err)));
} finally {
setBusy(false);
}
};
const decryptAndResolve = async (targetRoomId: bigint, handle: string) => {
if (!fheInstance) {
setStatusMsg("Zama FHE Relayer not ready. Click Connect Wallet first.");
return;
}
setStatusMsg("Requesting public decryption from Zama KMS Relayer...");
const decryptRes = await fheInstance.publicDecrypt([handle]);
const isExploded = Boolean(decryptRes.clearValues[handle]);
setStatusMsg(
isExploded
? "KMS verified: Fuse hit zero. Submitting detonation proof..."
: "KMS verified: Safe. Submitting turn proof..."
);
const provider = new BrowserProvider((window as any).ethereum);
const signer = await provider.getSigner();
const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);
const resolveTx = await contract.resolveTurn(
targetRoomId,
isExploded,
decryptRes.decryptionProof
);
await resolveTx.wait();
await fetchRoom(targetRoomId);
if (isExploded) {
playTone("boom", muted);
setStatusMsg("Detonated! Survivors automatically split the ETH pot.");
} else {
playTone("tick", muted);
setStatusMsg("Safe pass! Bomb moved to the next player.");
}
};
const handlePassBomb = async () => {
if (!account || !room) return;
setBusy(true);
try {
const provider = new BrowserProvider((window as any).ethereum);
const signer = await provider.getSigner();
const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);
setStatusMsg("Decrementing encrypted fuse onchain...");
const tx = await contract.passBomb(room.id, { value: room.stakePerTurn });
await tx.wait();
const updatedDetails = await contract.getRoomStateDetails(room.id);
const checkHandle = updatedDetails[4];
await fetchRoom(room.id);

await decryptAndResolve(room.id, checkHandle);
} catch (err: any) {
setStatusMsg("Turn error: " + (err?.reason || err?.message || String(err)));
} finally {
setBusy(false);
}
};

const handleRetryResolve = async () => {
if (!account || !room) return;
setBusy(true);
try {
await decryptAndResolve(room.id, room.pendingCheckHandle);
} catch (err: any) {
setStatusMsg("Verification failed: " + (err?.reason || err?.message || String(err)));
} finally {
setBusy(false);
}
};

const isHolder = Boolean(
room && account && room.currentHolder.toLowerCase() === account.toLowerCase()
);
const isJoined = Boolean(
room && account && room.players.some((p) => p.toLowerCase() === account.toLowerCase())
);
const totalRooms = nextRoomId > 1n ? Number(nextRoomId - 1n) : 0;

return h(
"div",
{ className: "shell" },
h(
"header",
{ className: "topbar" },
h(
"div",
null,
h(
"h1",
{ className: "brand-title" },
"HOT POTATO",
h("span", { className: "brand-tag" }, "Zama FHEVM")
),
h(
"p",
{ className: "brand-sub" },
"Pass-the-bomb onchain game with an encrypted random fuse."
)
),
h(
"div",
{ className: "pill-group" },
h(
"button",
{
className: "btn btn-secondary",
style: { padding: "7px 12px", fontSize: 12 },
onClick: () => setMuted(!muted),
},
muted ? "Audio: Off" : "Audio: On"
),
h(
"span",
{ className: "status-pill" },
h("span", { className: fheReady ? "dot dot-green" : "dot dot-amber" }),
fheReady ? "Relayer Ready" : "Relayer Idle"
),
h(
"button",
{ className: "btn", onClick: connectWallet },
account ? shortAddr(account) : "Connect Wallet"
)
)
),
h(
"div",
{ className: "ticker-bar" },
h(
"div",
null,
h("strong", { style: { color: "#facc15", marginRight: 8 } }, "LIVE FEED"),
h("span", { style: { color: "#e2e8f0" } }, statusMsg)
),
h(
"a",
{
href: explorerBase,
target: "_blank",
rel: "noreferrer",
className: "mono",
style: { color: "#38bdf8", fontSize: 12, textDecoration: "none" },
},
shortAddr(CONTRACT_ADDRESS) + " ↗"
)
),
h(
"div",
{ className: "lobby-grid" },
h(
"section",
{ className: "panel" },
h("h2", { className: "panel-title" }, "Create Encrypted Room"),
h(
"div",
{ className: "field-row" },
h(
"div",
null,
h("label", { className: "field-label" }, "Stake Per Pass (ETH)"),
h("input", {
className: "input mono",
value: stakeInput,
onChange: (e: any) => setStakeInput(e.target.value),
})
),
h(
"div",
null,
h("label", { className: "field-label" }, "Max Players (2 to 6)"),
h("input", {
className: "input mono",
type: "number",
min: 2,
max: 6,
value: maxPlayersInput,
onChange: (e: any) => setMaxPlayersInput(e.target.value),
})
)
),
h(
"button",
{
className: "btn btn-full",
disabled: !account || busy,
onClick: handleCreateRoom,
},
"Create Room & Generate Encrypted Fuse"
)
),
h(
"section",
{ className: "panel" },
h(
"h2",
{ className: "panel-title" },
"Join or Spectate (" + totalRooms + " Rooms Created)"
),
h(
"div",
{ style: { display: "flex", gap: 10, marginBottom: 12 } },
h("input", {
className: "input mono",
type: "number",
min: 1,
value: roomIdInput,
onChange: (e: any) => setRoomIdInput(e.target.value),
placeholder: "Room ID",
}),
h(
"button",
{
className: "btn btn-secondary",
onClick: () => setActiveRoomId(BigInt(roomIdInput || "1")),
},
"Load"
),
totalRooms > 0 &&
h(
"button",
{
className: "btn btn-secondary",
onClick: () => {
const latest = BigInt(totalRooms);
setRoomIdInput(latest.toString());
setActiveRoomId(latest);
},
},
"Latest"
)
),
room &&
room.state === 0 &&
!isJoined &&
h(
"button",
{
className: "btn btn-full",
disabled: !account || busy,
onClick: handleJoinRoom,
},
"Join Room #" +
room.id.toString() +
" (" +
formatEther(room.stakePerTurn) +
" ETH)"
),
room &&
room.state === 0 &&
isJoined &&
room.players.length >= 2 &&
h(
"button",
{
className: "btn btn-full",
disabled: !account || busy,
onClick: handleStartEarly,
},
"Start Round Now (" +
room.players.length +
"/" +
room.maxPlayers.toString() +
" Players)"
)
)
),
room
? h(
"main",
{
className: "panel",
style: {
borderColor: room.state === 3 ? "rgba(239, 68, 68, 0.55)" : undefined,
},
},
h(
"div",
{ className: "arena-header" },
h(
"div",
null,
h(
"div",
{ className: "mono", style: { fontSize: 12, color: "#94a3b8" } },
"ROOM #" + room.id.toString() + " • " + STATE_LABELS[room.state].toUpperCase()
),
h(
"h2",
{
style: {
margin: "4px 0 0",
fontSize: 22,
fontWeight: 800,
color: room.state === 3 ? "#ef4444" : "#f8fafc",
},
},
room.state === 3
? "Bomb Detonated on " + shortAddr(room.loser)
: room.state === 0
? "Waiting for Players to Join"
: "Hot Seat: " + shortAddr(room.currentHolder)
)
),
h(
"div",
{ className: "pot-box" },
h(
"div",
{ style: { fontSize: 11, fontWeight: 700, color: "#6ee7b7", letterSpacing: "0.06em" } },
"PRIZE POOL"
),
h(
"div",
{ className: "mono", style: { fontSize: 24, fontWeight: 800, color: "#10b981" } },
formatEther(room.pot) + " ETH"
)
)
),
h(
"div",
{ className: "stage" },
renderBombGraphic(room.state, room.passCount),
h(
"div",
null,
h(
"div",
{ className: "stat-strip" },
h(
"span",
null,
"Passes Survived: ",
h("strong", { className: "mono", style: { color: "#fff" } }, room.passCount.toString())
),
h("span", { style: { color: "#334155" } }, "|"),
h(
"span",
null,
"Fuse Remaining: ",
h(
"strong",
{ className: "mono", style: { color: room.state === 3 ? "#ef4444" : "#facc15" } },
room.state === 3 ? "0 (DETONATED)" : "ENCRYPTED [2..9]"
)
)
)
),
room.state === 1 &&
isHolder &&
h(
"div",
{ style: { marginTop: 22 } },
h(
"button",
{
className: "btn btn-danger",
disabled: busy,
onClick: handlePassBomb,
},
"Pass the Bomb (+" + formatEther(room.stakePerTurn) + " ETH)"
)
),
room.state === 2 &&
h(
"div",
{ style: { marginTop: 22 } },
h(
"button",
{
className: "btn",
disabled: busy,
onClick: handleRetryResolve,
},
"Verify KMS Decryption Proof"
)
)
),
h(
"div",
null,
h(
"h3",
{ className: "panel-title" },
"Players (" + room.players.length + " / " + room.maxPlayers.toString() + ")"
),
h(
"div",
{ className: "player-grid" },
room.players.map((p, idx) => {
const active =
room.state !== 3 &&
p.toLowerCase() === room.currentHolder.toLowerCase();
const isLoser =
room.state === 3 && p.toLowerCase() === room.loser.toLowerCase();
const seatClass =
"player-seat" +
(isLoser ? " seat-loser" : active ? " seat-holder" : "");

return h(
"div",
{ key: p, className: seatClass },
h("span", { className: "mono" }, "#" + (idx + 1) + " " + shortAddr(p)),
h(
"span",
{
style: {
fontSize: 11,
fontWeight: 700,
color: isLoser ? "#ef4444" : active ? "#facc15" : "#64748b",
},
},
isLoser ? "ELIMINATED" : active ? "HOLDING" : "SAFE"
)
);
})
)
),
h(
"div",
{ className: "proof-box" },
h(
"div",
{
style: {
display: "flex",
justifyContent: "space-between",
alignItems: "center",
marginBottom: 8,
},
},
h(
"strong",
{ style: { color: "#e2e8f0", letterSpacing: "0.04em" } },
"CIPHERTEXT STORAGE HANDLES (SEPOLIA)"
),
h(
"a",
{
href: explorerBase,
target: "_blank",
rel: "noreferrer",
style: { color: "#38bdf8", textDecoration: "none", fontWeight: 600 },
},
"Inspect on Etherscan ↗"
)
),
h(
"div",
{ className: "handle-row" },
h("span", null, "Encrypted Fuse (euint8)"),
h("span", { className: "mono", style: { color: "#cbd5e1", wordBreak: "break-all" } }, room.encryptedFuseHandle)
),
h(
"div",
{ className: "handle-row", style: { borderBottom: "none" } },
h("span", null, "Last Explosion Check (ebool)"),
h("span", { className: "mono", style: { color: "#cbd5e1", wordBreak: "break-all" } }, room.pendingCheckHandle)
)
)
)
: h(
"div",
{ className: "panel", style: { textAlign: "center", color: "#94a3b8", padding: "40px 20px" } },
"No room loaded. Create a new room above or load an existing Room ID to start."
)
);
}
