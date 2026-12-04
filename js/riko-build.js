/* Builds the modded .syx in the browser from the user's own official OS file and a patch
 * (site/patches/*.json, made by tools/gen_site_patch.py). Only the MAIN OS is changed; the result's
 * MAIN OS is checked against the SHA-256 of the build that was tested on the machine.
 * Uses window.MCBuilder (builder.js from model27, MIT). Nothing is uploaded anywhere. */
(function () {
"use strict";
const B = (typeof window !== "undefined" && window.MCBuilder) || require("./builder.js");
const BYTES_PER_MSG = 101;

function b64(s) {
  if (typeof atob === "function") return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return Uint8Array.from(Buffer.from(s, "base64"));
}

function buildRiko(raw, patch) {
  const { stream, product, start_seq } = B.unwrap(raw);
  if (product !== patch.product)
    throw new Error(patch.product === 0x11 ? "This is not a Model:Cycles OS file." : "This is not a Model:Samples OS file.");
  const c = B.parseContainer(stream);
  const s3 = c.sections.find((s) => s.id === 3);
  if (!s3) throw new Error("The file has no MAIN OS section.");
  const { data: stock, ops } = B.aplibDepack(c.blob.subarray(s3.off, s3.off + s3.size));
  if (B.hex(B.sha256(stock)) !== patch.stock_main_sha256)
    throw new Error("This is not the official OS 1.13. Download OS 1.13 from elektron.se and try again.");

  const tail = b64(patch.tail);
  const full = new Uint8Array(stock.length + tail.length);
  const dirty = new Uint8Array(full.length);
  full.set(stock);
  for (const [off, data] of patch.ranges) {
    const d = b64(data);
    full.set(d, off);
    dirty.fill(1, off, off + d.length);
  }
  full.set(tail, stock.length);
  dirty.fill(1, stock.length);
  const sha = B.hex(B.sha256(full));
  if (sha !== patch.main_sha256) throw new Error("The patched OS does not match the tested build. Nothing was made.");

  const newS3 = B.aplibRepack(full, ops, dirty, stock.length);
  if (B.hex(B.sha256(B.aplibDepack(newS3).data)) !== sha) throw new Error("Recompression check failed.");
  const blobNoDigest = c.blob.subarray(0, c.blob.length - 32);
  const expect = c.blob.subarray(c.blob.length - 32);
  const plain = [];
  for (const s of c.sections) {
    try { plain.push(B.aplibDepack(c.blob.subarray(s.off, s.off + s.size)).data); } catch (e) { /* stored raw */ }
  }
  const key = B.findKey(plain, blobNoDigest, expect);
  if (!key) throw new Error("Unexpected OS file (signature not found).");
  const blob = B.rebuildContainer(c, { 3: newS3 }, key);
  const out = B.wrap(B.buildStream(blob, BYTES_PER_MSG), product, start_seq);
  // read the result back in full: messages, container, MAIN OS
  const back = B.parseContainer(B.unwrap(out).stream);
  const b3 = back.sections.find((s) => s.id === 3);
  if (B.hex(B.sha256(B.aplibDepack(back.blob.subarray(b3.off, b3.off + b3.size)).data)) !== sha)
    throw new Error("Read-back of the new file failed. Nothing was made.");
  return { raw: out, sha, sameAsTested: B.hex(B.sha256(out)) === patch.syx_sha256 };
}

const API = { buildRiko };
if (typeof module !== "undefined" && module.exports) module.exports = API;
if (typeof window !== "undefined") window.RikoBuild = API;
})();
