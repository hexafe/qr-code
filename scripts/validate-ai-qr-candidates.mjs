import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = process.argv[2] ?? "outputs/ai-qr-candidates";
const expected = process.argv[3] ?? "ARCHIWUM";
const files = readdirSync(dir)
  .filter((file) => file.toLowerCase().endsWith(".png"))
  .map((file) => join(dir, file))
  .filter((file) => statSync(file).isFile());

const results = files.map((file) => {
  const decoded = spawnSync(process.execPath, ["scripts/check-zxing.mjs", file], {
    cwd: process.cwd(),
    encoding: "utf8"
  });
  const text = decoded.status === 0 ? decoded.stdout.trim() : null;
  return {
    file,
    ok: text === expected,
    decoded: text,
    error: decoded.status === 0 ? null : decoded.stderr.trim()
  };
});

writeFileSync(join(dir, "validation.json"), JSON.stringify({ expected, results }, null, 2));

for (const result of results) {
  const status = result.ok ? "PASS" : "FAIL";
  console.log(`${status} ${result.file}${result.decoded ? ` -> ${result.decoded}` : result.error ? ` -> ${result.error}` : ""}`);
}

const passed = results.filter((result) => result.ok);
if (passed.length === 0) {
  process.exitCode = 1;
}
