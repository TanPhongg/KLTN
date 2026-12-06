import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const BRIDGE_PORT = Number(process.env.MONGO_BRIDGE_PORT || 4010);
const BRIDGE_HOST = "127.0.0.1";
const rootDir = process.cwd();
const bridgeScript = path.join(rootDir, "scripts", "mongo-bridge.mjs");

function isPortOpen(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(600);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

function resolveVinextEntry() {
  const pkgPath = path.join(rootDir, "node_modules", "vinext", "package.json");
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    const binField = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.vinext;
    if (binField) {
      const resolved = path.resolve(path.dirname(pkgPath), binField);
      if (fs.existsSync(resolved)) return resolved;
    }
  }
  const fallback = path.join(rootDir, "node_modules", "vinext", "dist", "cli.js");
  return fallback;
}

async function main() {
  const alreadyRunning = await isPortOpen(BRIDGE_HOST, BRIDGE_PORT);
  let bridgeProc = null;

  if (alreadyRunning) {
    console.log(`[dev] MongoDB bridge already running on http://${BRIDGE_HOST}:${BRIDGE_PORT}`);
  } else {
    console.log(`[dev] Starting MongoDB bridge on http://${BRIDGE_HOST}:${BRIDGE_PORT}...`);
    bridgeProc = spawn(process.execPath, [bridgeScript], {
      cwd: rootDir,
      stdio: "inherit",
      env: process.env,
    });
  }

  const vinextEntry = resolveVinextEntry();
  const webProc = spawn(process.execPath, [vinextEntry, "dev"], {
    cwd: rootDir,
    stdio: "inherit",
    env: process.env,
  });

  const cleanup = () => {
    if (webProc && !webProc.killed) {
      webProc.kill("SIGINT");
    }
    if (bridgeProc && !bridgeProc.killed) {
      bridgeProc.kill("SIGINT");
    }
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });

  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  webProc.on("exit", (code) => {
    if (bridgeProc && !bridgeProc.killed) {
      bridgeProc.kill();
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error("[dev] Failed to start:", err);
  process.exit(1);
});
