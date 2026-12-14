import React, { useEffect, useState, useCallback } from "react";
import { BrowserProvider, Contract, formatEther, parseEther } from "ethers";
import { initSDK, createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/web";
import { CONTRACT_ADDRESS, HOT_POTATO_ABI, SEPOLIA_CHAIN_ID } from "./contract";
import { soundEngine } from "./sound";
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

type LeaderEntry = {
  address: string;
  wins: number;
  losses: number;
  ethWon: bigint;
};

const STATE_LABELS = [
  "Lobby Open",
  "Active Round",
  "Verifying KMS Proof",
  "Detonated",
];

const ADJECTIVES = ["Shadow", "Turbo", "Cipher", "Neon", "Iron", "Solar", "Frost", "Viper"];
const NOUNS = ["Fox", "Falcon", "Ghost", "Knight", "Spark", "Wolf", "Titan", "Pilot"];
const AVATAR_COLORS = ["#facc15", "#38bdf8", "#a855f7", "#10b981", "#f97316", "#ec4899"];

function shortAddr(addr: string) {
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return "None";
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

function getPersona(addr: string) {
  if (!addr || addr.length < 10) {
    return { name: "Unknown", bg: "#334155", fg: "#facc15", pattern: 0 };
  }
  const b1 = parseInt(addr.slice(2, 4), 16) || 0;
  const b2 = parseInt(addr.slice(4, 6), 16) || 0;
  const b3 = parseInt(addr.slice(6, 8), 16) || 0;
  return {
    name: ADJECTIVES[b1 % ADJECTIVES.length] + " " + NOUNS[b2 % NOUNS.length],
    bg: AVATAR_COLORS[b1 % AVATAR_COLORS.length],
    fg: AVATAR_COLORS[(b2 + 2) % AVATAR_COLORS.length],
    pattern: b3 % 3,
  };
}

function renderAvatar(addr: string, size: number) {
  const p = getPersona(addr);
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 36 36",
      style: {
        borderRadius: "50%",
        flexShrink: 0,
        background: "#0f172a",
        border: "1px solid rgba(255,255,255,0.14)",
      },
    },
    h("circle", { cx: "18", cy: "18", r: "16", fill: p.bg, opacity: "0.22" }),
    h("circle", { cx: "18", cy: "13", r: "5.5", fill: p.bg }),
    h("path", { d: "M8 30 C8 23, 28 23, 28 30", fill: p.fg }),
    p.pattern === 1 &&
      h("rect", { x: "11", y: "11", width: "14", height: "3", rx: "1.5", fill: "#090d16" })
  );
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
    h(
      "defs",
      null,
      h(
        "radialGradient",
        { id: "bombGrad", cx: "35%", cy: "35%", r: "65%" },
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
    h("circle", {
      cx: "60",
      cy: "72",
      r: "38",
      fill: "url(#bombGrad)",
      stroke: "#1e293b",
      strokeWidth: "2",
    }),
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
  const [leaderboard, setLeaderboard] = useState<LeaderEntry[]>([]);

  const [stakeInput, setStakeInput] = useState<string>("0.001");
  const [maxPlayersInput, setMaxPlayersInput] = useState<string>("2");
  const [statusMsg, setStatusMsg] = useState<string>(
    "Connect MetaMask on Sepolia to create or join an encrypted room."
  );
  const [busy, setBusy] = useState<boolean>(false);
  const [sfxMuted, setSfxMuted] = useState<boolean>(false);
  const [bgmOn, setBgmOn] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(50);
  const [viewTab, setViewTab] = useState<"arena" | "leaderboard">("arena");
  const [nickMap, setNickMap] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("hp_nicks") || "{}");
    } catch {
      return {};
    }
  });


const explorerBase = "https://sepolia." + "etherscan.io/address/" + CONTRACT_ADDRESS;
const faucetUrl = "https://cloud.google." + "com/application/web3/faucet/ethereum/sepolia";
const displayName = (addr: string) => {
if (!addr) return "Unknown";
const saved = nickMap[addr.toLowerCase()];
return saved && saved.trim() ? saved.trim() : getPersona(addr).name;
};
const handleToggleSfx = () => {
const next = !sfxMuted;
soundEngine.sfxMuted = next;
setSfxMuted(next);
};
const handleToggleBgm = () => {
const active = soundEngine.toggleBgm();
setBgmOn(active);
};
const handleVolumeChange = (val: number) => {
setVolume(val);
soundEngine.volume = val / 100;
};
const handleEditNick = async () => {
if (!account) return;
const current = displayName(account);
const next = window.prompt(
"Set your onchain player name (max 20 chars, visible to everyone):",
current
);
if (next !== null && next.trim()) {
const cleanName = next.trim().slice(0, 20);
setBusy(true);
try {
const provider = new BrowserProvider((window as any).ethereum);
const signer = await provider.getSigner();
const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, signer);
setStatusMsg("Saving onchain username " + cleanName + "...");
const tx = await contract.setUsername(cleanName);
await tx.wait();
const updated = { ...nickMap, [account.toLowerCase()]: cleanName };
setNickMap(updated);
try {
localStorage.setItem("hp_nicks", JSON.stringify(updated));
} catch {}
setStatusMsg("Username updated onchain to " + cleanName + "!");
} catch (err: any) {
setStatusMsg("Name update failed: " + (err?.reason || err?.message || String(err)));
} finally {
setBusy(false);
}
}
};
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
const fetchRoomAndStats = useCallback(
async (idToLoad: bigint) => {
const eth = (window as any).ethereum;
if (!eth) return;
try {
const provider = new BrowserProvider(eth);
const contract = new Contract(CONTRACT_ADDRESS, HOT_POTATO_ABI, provider);
const latestId: bigint = await contract.nextRoomId();
setNextRoomId(latestId);
const total = Number(latestId > 1n ? latestId - 1n : 0n);
const startRoom = Math.max(1, total - 15);
const statsMap: Record<string, LeaderEntry> = {};
for (let r = startRoom; r <= total; r++) {
try {
const [m, d] = await Promise.all([
contract.getRoomMeta(BigInt(r)),
contract.getRoomStateDetails(BigInt(r)),
]);
const rState = Number(m[6]);
if (rState === 3) {
const players: string[] = d[1];
const loserAddr: string = d[3].toLowerCase();
const survivorCount = BigInt(Math.max(1, players.length - 1));
const totalStaked = m[1] * (BigInt(players.length) + m[4]);
const share = totalStaked / survivorCount;
for (const p of players) {
const key = p.toLowerCase();
if (!statsMap[key]) {
statsMap[key] = { address: p, wins: 0, losses: 0, ethWon: 0n };
}
if (key === loserAddr) {
statsMap[key].losses += 1;
} else {
statsMap[key].wins += 1;
statsMap[key].ethWon += share;
}
}
}
} catch {}
}
const allAddresses = new Set(Object.keys(statsMap));
if (account) allAddresses.add(account.toLowerCase());
let currentRoomMeta: any = null;
let currentRoomDetails: any = null;
if (idToLoad >= 1n && idToLoad < latestId) {
[currentRoomMeta, currentRoomDetails] = await Promise.all([
contract.getRoomMeta(idToLoad),
contract.getRoomStateDetails(idToLoad),
]);
for (const p of currentRoomDetails[1]) {
allAddresses.add(p.toLowerCase());
}
}
const fetchedNames: Record<string, string> = {};
await Promise.all(
Array.from(allAddresses).map(async (addr) => {
try {
const onchainName: string = await contract.usernames(addr);
if (onchainName && onchainName.trim()) {
fetchedNames[addr] = onchainName.trim();
}
} catch {}
})
);
if (Object.keys(fetchedNames).length > 0) {
setNickMap((prev) => ({ ...prev, ...fetchedNames }));
}
const sortedLeaders = Object.values(statsMap).sort(
(a, b) => b.wins - a.wins || Number(b.ethWon - a.ethWon)
);
setLeaderboard(sortedLeaders);
if (!currentRoomMeta || !currentRoomDetails) {
setRoom(null);
return;
}
setRoom({
      id: currentRoomMeta[0],
      stakePerTurn: currentRoomMeta[1],
      pot: currentRoomMeta[2],
      maxPlayers: currentRoomMeta[3],
      passCount: currentRoomMeta[4],
      lastActionTime: currentRoomMeta[5],
      state: Number(currentRoomMeta[6]),
      creator: currentRoomDetails[0],
      players: currentRoomDetails[1],
      currentHolder: currentRoomDetails[2],
      loser: currentRoomDetails[3],
      pendingCheckHandle: currentRoomDetails[4],
      encryptedFuseHandle: currentRoomDetails[5],
    });
} catch (err) {
console.error("Fetch room error:", err);
}
},
[account]
);
useEffect(() => {
fetchRoomAndStats(activeRoomId);
const timer = setInterval(() => fetchRoomAndStats(activeRoomId), 6000);
return () => clearInterval(timer);
}, [activeRoomId, fetchRoomAndStats]);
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
soundEngine.playTick();
if (!soundEngine.bgmPlaying) {
const started = soundEngine.toggleBgm();
setBgmOn(started);
}
setActiveRoomId(expectedRoomId);
setRoomIdInput(expectedRoomId.toString());
await fetchRoomAndStats(expectedRoomId);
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
soundEngine.playTick();
if (!soundEngine.bgmPlaying) {
const started = soundEngine.toggleBgm();
setBgmOn(started);
}
await fetchRoomAndStats(room.id);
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
soundEngine.playTick();
await fetchRoomAndStats(room.id);
setStatusMsg("Round active. Holder must pass the bomb before the fuse expires.");
} catch (err: any) {
setStatusMsg("Start failed: " + (err?.reason || err?.message || String(err)));
} finally {
setBusy(false);
}
};
const decryptAndResolve = async (targetRoomId: bigint, handle: string) => {
let sdk = fheInstance;
if (!sdk) {
await initSDK();
sdk = await createInstance({
...SepoliaConfig,
network: (window as any).ethereum,
});
setFheInstance(sdk);
setFheReady(true);
}
setStatusMsg("Requesting public decryption from Zama KMS Relayer...");
const decryptRes = await sdk.publicDecrypt([handle]);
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
await fetchRoomAndStats(targetRoomId);
if (isExploded) {
soundEngine.playBoom();
setStatusMsg("Detonated! Survivors automatically split the ETH pot.");
} else {
soundEngine.playTick();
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
await fetchRoomAndStats(room.id);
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
"Pass-the-bomb onchain game with an encrypted random fuse (up to 10 players)."
)
),
h(
"div",
{ className: "pill-group" },
h(
"div",
{ className: "nav-tabs" },
h(
"button",
{
className: viewTab === "arena" ? "nav-tab nav-tab-active" : "nav-tab",
onClick: () => setViewTab("arena"),
},
"Arena"
),
h(
"button",
{
className:
viewTab === "leaderboard" ? "nav-tab nav-tab-active" : "nav-tab",
onClick: () => setViewTab("leaderboard"),
},
"Leaderboard (" + leaderboard.length + ")"
)
),
h(
"a",
{
href: faucetUrl,
target: "_blank",
rel: "noreferrer",
className: "faucet-link",
},
"Get Sepolia ETH ↗"
),
h(
"button",
{
className: "btn btn-secondary",
style: { padding: "7px 11px", fontSize: 12 },
onClick: handleToggleBgm,
},
bgmOn ? "Music: On" : "Music: Off"
),
h(
"button",
{
className: "btn btn-secondary",
style: { padding: "7px 11px", fontSize: 12 },
onClick: handleToggleSfx,
},
sfxMuted ? "SFX: Off" : "SFX: On"
),
h(
"div",
{
style: {
display: "inline-flex",
alignItems: "center",
gap: 6,
background: "#0f131c",
border: "1px solid rgba(255,255,255,0.08)",
borderRadius: 8,
padding: "5px 9px",
fontSize: 11,
color: "#94a3b8",
},
},
h("span", null, "Vol"),
h("input", {
type: "range",
min: 0,
max: 100,
value: volume,
onChange: (e: any) => handleVolumeChange(Number(e.target.value)),
style: { width: 58, accentColor: "#facc15", cursor: "pointer" },
})
),
h(
"span",
{ className: "status-pill" },
h("span", { className: fheReady ? "dot dot-green" : "dot dot-amber" }),
fheReady ? "Relayer Ready" : "Relayer Idle"
),
account &&
h(
"button",
{
className: "btn btn-secondary",
style: { padding: "7px 11px", fontSize: 12 },
disabled: busy,
onClick: handleEditNick,
},
"Edit Name"
),
h(
"button",
{ className: "btn", onClick: connectWallet },
account ? displayName(account) + " (" + shortAddr(account) + ")" : "Connect Wallet"
)
)
),
h(
"div",
{ className: "rules-strip" },
h(
"div",
{ className: "rule-card" },
h("span", { className: "rule-num" }, "STEP 1"),
h("div", { style: { fontWeight: 700, fontSize: 13 } }, "Encrypted Fuse RNG"),
h(
"div",
{ style: { fontSize: 12, color: "#94a3b8", marginTop: 4 } },
"Need gas? Grab free Sepolia ETH from the faucet above. Contract encrypts a secret fuse onchain."
)
),
h(
"div",
{ className: "rule-card" },
h("span", { className: "rule-num" }, "STEP 2"),
h("div", { style: { fontWeight: 700, fontSize: 13 } }, "Pass & Grow the Pot"),
h(
"div",
{ style: { fontSize: 12, color: "#94a3b8", marginTop: 4 } },
"Each pass adds ETH to the prize pool and counts down the hidden fuse."
)
),
h(
"div",
{ className: "rule-card" },
h("span", { className: "rule-num" }, "STEP 3"),
h("div", { style: { fontWeight: 700, fontSize: 13 } }, "Survive the Blast"),
h(
"div",
{ style: { fontSize: 12, color: "#94a3b8", marginTop: 4 } },
"When the fuse hits 0, the holder blows up and all survivors split the pot."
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
viewTab === "arena" &&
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
h("label", { className: "field-label" }, "Max Players (2 to 10)"),
h("input", {
className: "input mono",
type: "number",
min: 2,
max: 10,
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
viewTab === "arena" &&
(room
? h(
"main",
{
className: room.state === 3 ? "panel shake-once" : "panel",
style: {
borderColor: room.state === 3 ? "rgba(239, 68, 68, 0.55)" : undefined,
marginBottom: 22,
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
"ROOM #" +
room.id.toString() +
" • " +
STATE_LABELS[room.state].toUpperCase()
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
? "Detonated on " +
displayName(room.loser) +
" (" +
shortAddr(room.loser) +
")"
: room.state === 0
? "Waiting for Players to Join"
: "Hot Seat: " +
displayName(room.currentHolder) +
" (" +
shortAddr(room.currentHolder) +
")"
)
),
h(
"div",
{ className: "pot-box" },
h(
"div",
{
style: {
fontSize: 11,
fontWeight: 700,
color: "#6ee7b7",
letterSpacing: "0.06em",
},
},
"PRIZE POOL"
),
h(
"div",
{
className: "mono",
style: { fontSize: 24, fontWeight: 800, color: "#10b981" },
},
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
h(
"strong",
{ className: "mono", style: { color: "#fff" } },
room.passCount.toString()
)
),
h("span", { style: { color: "#334155" } }, "|"),
h(
"span",
null,
"Fuse Remaining: ",
h(
"strong",
{
className: "mono",
style: { color: room.state === 3 ? "#ef4444" : "#facc15" },
},
room.state === 3 ? "0 (DETONATED)" : "ENCRYPTED"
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
"Players in Circle (" +
room.players.length +
" / " +
room.maxPlayers.toString() +
")"
),
h(
"div",
{ className: "player-grid" },
room.players.map((p) => {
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
h(
"div",
{ style: { display: "flex", alignItems: "center", gap: 10 } },
renderAvatar(p, 32),
h(
"div",
null,
h("div", { style: { fontSize: 13, fontWeight: 700 } }, displayName(p)),
h(
"div",
{ className: "mono", style: { fontSize: 11, color: "#94a3b8" } },
shortAddr(p)
)
)
),
h(
"span",
{
style: {
fontSize: 11,
fontWeight: 800,
color: isLoser ? "#ef4444" : active ? "#facc15" : "#64748b",
},
},
isLoser ? "BLASTED" : active ? "HOLDING" : "SAFE"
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
h(
"span",
{ className: "mono", style: { color: "#cbd5e1", wordBreak: "break-all" } },
room.encryptedFuseHandle
)
),
h(
"div",
{ className: "handle-row", style: { borderBottom: "none" } },
h("span", null, "Last Explosion Check (ebool)"),
h(
"span",
{ className: "mono", style: { color: "#cbd5e1", wordBreak: "break-all" } },
room.pendingCheckHandle
)
)
)
)
: h(
"div",
{
className: "panel",
style: {
textAlign: "center",
color: "#94a3b8",
padding: "36px 20px",
marginBottom: 22,
},
},
"No room loaded. Create a new room above or load an existing Room ID to start."
)),
viewTab === "leaderboard" &&
      h(
        "section",
        { className: "panel" },
        h(
          "div",
          {
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 14,
            },
          },
          h("h2", { className: "panel-title", style: { margin: 0 } }, "Onchain Survivor Leaderboard (Sepolia)"),
          h(
            "button",
            {
              className: "btn btn-secondary",
              style: { padding: "6px 12px", fontSize: 12 },
              onClick: () => setViewTab("arena"),
            },
            "Back to Arena"
          )
        ),
        leaderboard.length > 0
          ? h(
              "table",
              { className: "leader-table" },
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  h("th", null, "Rank"),
                  h("th", null, "Player & Callsign"),
                  h("th", null, "Rounds Survived"),
                  h("th", null, "Blasted"),
                  h("th", null, "Est. ETH Won")
                )
              ),
              h(
                "tbody",
                null,
                leaderboard.map((entry, i) =>
                  h(
                    "tr",
                    { key: entry.address },
                    h("td", { className: "mono", style: { fontWeight: 700 } }, "#" + (i + 1)),
                    h(
                      "td",
                      null,
                      h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: 10 } },
                        renderAvatar(entry.address, 28),
                        h(
                          "div",
                          null,
                          h("div", { style: { fontWeight: 700 } }, displayName(entry.address)),
                          h(
                            "div",
                            { className: "mono", style: { fontSize: 11, color: "#94a3b8" } },
                            shortAddr(entry.address)
                          )
                        )
                      )
                    ),
                    h(
                      "td",
                      { className: "mono", style: { color: "#10b981", fontWeight: 700 } },
                      entry.wins
                    ),
                    h("td", { className: "mono", style: { color: "#ef4444" } }, entry.losses),
                    h("td", { className: "mono" }, formatEther(entry.ethWon) + " ETH")
                  )
                )
              )
            )
          : h(
              "p",
              { style: { margin: 0, fontSize: 13, color: "#94a3b8" } },
              "No completed detonations yet. Finish a round on Sepolia to claim the #1 survivor spot!"
            )
      ),
    h(
      "footer",
      {
        style: {
          marginTop: 32,
          paddingTop: 16,
          borderTop: "1px solid rgba(255,255,255,0.08)",
          textAlign: "center",
          fontSize: 12,
          color: "#64748b",
        },
      },
      "This project is not audited, endorsed or operated by Zama. Use at your own risk."
    )
  );
}
