import { createHash } from "node:crypto";
import { open, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const output = "public/workspace-demo.html";
const fingerprintComment = (fingerprint) => `<!-- deer-demo:${fingerprint} -->\n`;

export async function demoFingerprint() {
  const hash = createHash("sha256");

  async function hashPath(path) {
    if ((await stat(path)).isDirectory()) {
      for (const name of (await readdir(path)).sort()) {
        if (join(path, name) !== output) await hashPath(join(path, name));
      }
      return;
    }
    hash.update(JSON.stringify(path));
    hash.update(createHash("sha256").update(await readFile(path)).digest());
  }

  // Tailwind scans src. Demo imports from mirror, src, messages, and public.
  for (const path of ["mirror", "src", "messages", "public", "tsconfig.json", "package-lock.json"]) {
    await hashPath(path);
  }
  return hash.digest("hex");
}

export async function isDemoCurrent(fingerprint) {
  try {
    const file = await open(output);
    try {
      const expected = fingerprintComment(fingerprint);
      const header = Buffer.alloc(expected.length);
      await file.read(header, 0, header.length, 0);
      return header.toString() === expected;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function writeDemo(html, fingerprint) {
  const temporaryOutput = `.workspace-demo-${process.pid}.tmp`;
  await writeFile(temporaryOutput, fingerprintComment(fingerprint) + html);
  await rename(temporaryOutput, output);
}
