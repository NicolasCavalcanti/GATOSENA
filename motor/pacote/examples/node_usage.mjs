/** Run from the package root: PYTHON=.venv/bin/python node examples/node_usage.mjs
 * Use the child-process API with argument arrays; never build shell commands
 * from HTTP request text. Python must have this package installed.
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export function calculate(request, { python = process.env.PYTHON || "python", assets = "assets" } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ["-m", "payday_engine", "predict", "--assets", assets, "--request", "-"],
      { shell: false, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { out += chunk; });
    child.stderr.on("data", chunk => { err += chunk; });
    child.on("error", reject);
    child.stdin.on("error", error => { if (error.code !== "EPIPE") reject(error); });
    child.on("close", code => {
      try {
        const result = JSON.parse(out);
        if (code !== 0) reject(new Error(result.error?.message || err || `Python exited ${code}`));
        else resolve(result);
      } catch (error) { reject(new Error(`Invalid calculation response: ${error.message}; ${err}`)); }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const request = JSON.parse(await readFile("examples/consensus20_replay.json", "utf8"));
  console.log(JSON.stringify(await calculate(request), null, 2));
}
