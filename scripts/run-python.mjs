import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const args = process.argv.slice(2);

if (args.length === 0) {
  console.error("Usage: node scripts/run-python.mjs <python-args...>");
  process.exit(2);
}

const venvPython =
  process.platform === "win32"
    ? resolve(".venv", "Scripts", "python.exe")
    : resolve(".venv", "bin", "python");
const python = process.env.QRART_PYTHON ?? (existsSync(venvPython) ? venvPython : "python");
const preferredHfHome = resolve(".models", "huggingface");
const legacyHfHome = resolve(".hf-cache");
const defaultHfHome = existsSync(preferredHfHome) || !existsSync(legacyHfHome) ? preferredHfHome : legacyHfHome;
const env = {
  ...process.env,
  HF_HOME: process.env.HF_HOME ?? defaultHfHome
};

const child = spawn(python, args, {
  cwd: process.cwd(),
  env,
  stdio: "inherit",
  shell: false
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Python process stopped by ${signal}.`);
    process.exit(1);
  }

  process.exit(code ?? 0);
});
