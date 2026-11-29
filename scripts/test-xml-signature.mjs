/**
 * Drive Your Dreams (DYD) — Step 4B, Step 2 Synthetic XML Digital Signature Security Tests.
 * Uses ONLY ephemeral in-memory synthetic keys, X.509 certificates, and synthetic XML documents.
 * Zero real Aadhaar, driving licence, passport, customer data, or DigiLocker endpoints.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SignedXml } from "xml-crypto";
import {
  EcdsaSha256SignatureAlgorithm,
  loadTrustAnchorsFromFile,
  loadTrustAnchorsFromPem,
  verifyCertificateChain,
  verifyXmlDigitalSignature,
} from "../server/xml-signature.js";
import { getDigiLockerReadiness } from "../server/digilocker.js";

// ============================================================================
// Pure-Node Minimal ASN.1 DER X.509 v3 Certificate Generator (Synthetic Tests Only)
// ============================================================================
function derLen(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}
function derSeq(items) {
  return derTag(0x30, items);
}
function derSet(items) {
  return derTag(0x31, items);
}
function derInt(numOrBuf) {
  let buf = Buffer.isBuffer(numOrBuf)
    ? numOrBuf
    : (() => {
        let hex = numOrBuf.toString(16);
        if (hex.length % 2) hex = "0" + hex;
        return Buffer.from(hex, "hex");
      })();
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return derTag(0x02, buf);
}
function derBitString(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}
function derOctetString(buf) {
  return derTag(0x04, buf);
}
function derNull() {
  return Buffer.from([0x05, 0x00]);
}
function derOid(oidStr) {
  const parts = oidStr.split(".").map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const enc = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      enc.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}
function derUtf8(str) {
  return derTag(0x0c, Buffer.from(str, "utf8"));
}
function derGeneralizedTime(date) {
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const s =
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x18, Buffer.from(s, "ascii"));
}
function derName(commonName) {
  return derSeq([derSet([derSeq([derOid("2.5.4.3"), derUtf8(commonName)])])]);
}
function derAlgId(keyType) {
  if (keyType === "ec") {
    return derSeq([derOid("1.2.840.10045.4.3.2")]); // ecdsa-with-SHA256
  }
  return derSeq([derOid("1.2.840.113549.1.1.11"), derNull()]); // sha256WithRSAEncryption
}

function createSyntheticCert({
  subjectCn,
  issuerCn,
  subjectPublicKey,
  issuerPrivateKey,
  issuerKeyType = "rsa",
  isCa = false,
  notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000),
  notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
}) {
  const serial = crypto.randomBytes(8);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const spkiDer = subjectPublicKey.export({ type: "spki", format: "der" });
  const algId = derAlgId(issuerKeyType);

  // BasicConstraints extension (OID 2.5.29.19), critical = true
  const basicConstraintsVal = isCa ? derSeq([derTag(0x01, Buffer.from([0xff]))]) : derSeq([]);
  const basicConstraintsExt = derSeq([
    derOid("2.5.29.19"),
    derTag(0x01, Buffer.from([0xff])), // critical
    derOctetString(basicConstraintsVal),
  ]);

  const extensions = derTag(0xa3, derSeq([basicConstraintsExt]));
  const tbs = derSeq([
    derTag(0xa0, derInt(2)), // v3
    derInt(serial),
    algId,
    derName(issuerCn),
    derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]),
    derName(subjectCn),
    spkiDer,
    extensions,
  ]);

  const sig = crypto.sign("sha256", tbs, issuerPrivateKey);
  const certDer = derSeq([tbs, algId, derBitString(sig)]);
  const b64 = certDer.toString("base64");
  const pem = `-----BEGIN CERTIFICATE-----\n${(b64.match(/.{1,64}/g) || []).join("\n")}\n-----END CERTIFICATE-----\n`;
  return { pem, base64: b64, x509: new crypto.X509Certificate(pem) };
}

function signSyntheticXml({
  xml,
  privateKeyPem,
  certChainBase64,
  signatureAlgorithm = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
  digestAlgorithm = "http://www.w3.org/2001/04/xmlenc#sha256",
  c14nAlgorithm = "http://www.w3.org/2001/10/xml-exc-c14n#",
}) {
  const sig = new SignedXml({
    privateKey: privateKeyPem,
    signatureAlgorithm,
    canonicalizationAlgorithm: c14nAlgorithm,
    getKeyInfoContent: () =>
      `<X509Data>${certChainBase64.map((b) => `<X509Certificate>${b}</X509Certificate>`).join("")}</X509Data>`,
  });
  sig.SignatureAlgorithms["http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"] =
    EcdsaSha256SignatureAlgorithm;

  sig.addReference({
    xpath: "/*",
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", c14nAlgorithm],
    digestAlgorithm,
    isEmptyUri: true,
  });
  sig.computeSignature(xml, { location: { reference: "/*", action: "append" } });
  return sig.getSignedXml();
}

// ============================================================================
// Build Ephemeral Synthetic PKI Hierarchy
// ============================================================================
const rootKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const rootCa = createSyntheticCert({
  subjectCn: "DYD Synthetic Test Root CA",
  issuerCn: "DYD Synthetic Test Root CA",
  subjectPublicKey: rootKeys.publicKey,
  issuerPrivateKey: rootKeys.privateKey,
  isCa: true,
});

const interKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const interCa = createSyntheticCert({
  subjectCn: "DYD Synthetic Test Intermediate CA",
  issuerCn: "DYD Synthetic Test Root CA",
  subjectPublicKey: interKeys.publicKey,
  issuerPrivateKey: rootKeys.privateKey,
  isCa: true,
});

const rsaLeafKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const rsaLeaf = createSyntheticCert({
  subjectCn: "DYD Synthetic RSA Signer",
  issuerCn: "DYD Synthetic Test Intermediate CA",
  subjectPublicKey: rsaLeafKeys.publicKey,
  issuerPrivateKey: interKeys.privateKey,
  isCa: false,
});

const ecLeafKeys = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const ecLeaf = createSyntheticCert({
  subjectCn: "DYD Synthetic ECDSA Signer",
  issuerCn: "DYD Synthetic Test Root CA",
  subjectPublicKey: ecLeafKeys.publicKey,
  issuerPrivateKey: rootKeys.privateKey,
  isCa: false,
});

const expiredLeaf = createSyntheticCert({
  subjectCn: "DYD Synthetic Expired Signer",
  issuerCn: "DYD Synthetic Test Root CA",
  subjectPublicKey: rsaLeafKeys.publicKey,
  issuerPrivateKey: rootKeys.privateKey,
  isCa: false,
  notBefore: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000),
  notAfter: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
});

const rogueRootKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const rogueLeaf = createSyntheticCert({
  subjectCn: "DYD Untrusted Self-Signed Signer",
  issuerCn: "DYD Untrusted Self-Signed Signer",
  subjectPublicKey: rogueRootKeys.publicKey,
  issuerPrivateKey: rogueRootKeys.privateKey,
  isCa: false,
});

const otherLeafKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherLeaf = createSyntheticCert({
  subjectCn: "DYD Mismatched Signer",
  issuerCn: "DYD Synthetic Test Root CA",
  subjectPublicKey: otherLeafKeys.publicKey,
  issuerPrivateKey: rootKeys.privateKey,
  isCa: false,
});

const trustAnchors = loadTrustAnchorsFromPem(rootCa.pem);
const sampleXml = `<SyntheticKycDoc><Holder name="Synthetic Test User" dob="1990-01-15" status="synthetic"/></SyntheticKycDoc>`;

const validRsaSignedXml = signSyntheticXml({
  xml: sampleXml,
  privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
  certChainBase64: [rsaLeaf.base64, interCa.base64],
});

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Valid RSA-SHA256 signed XML (full 3-level chain: leaf -> intermediate -> root CA)
test("1. Valid RSA-SHA256 signed XML verifies cleanly with full CA chain", () => {
  const res = verifyXmlDigitalSignature({
    xmlInput: validRsaSignedXml,
    trustAnchors,
    expectedRootTagName: "SyntheticKycDoc",
  });
  assert.equal(res.ok, true);
  assert.equal(res.verified, true);
  assert.equal(res.rootTagName, "SyntheticKycDoc");
  assert.equal(res.certificate.chainLength, 3);
  assert.equal(res.revocationChecked, false);
});

// 2. Valid ECDSA-SHA256 signed XML
test("2. Valid ECDSA-SHA256 signed XML verifies cleanly", () => {
  const ecSignedXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: ecLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [ecLeaf.base64],
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256",
  });
  const res = verifyXmlDigitalSignature({ xmlInput: ecSignedXml, trustAnchors });
  assert.equal(res.ok, true);
  assert.equal(res.algorithms.signature, "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256");
});

// 3. Modified document content
test("3. Modified document content is rejected (digest mismatch)", () => {
  const tampered = validRsaSignedXml.replace("Synthetic Test User", "Tampered Attacker Name");
  const res = verifyXmlDigitalSignature({ xmlInput: tampered, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.verified, false);
});

// 4. Invalid signature value
test("4. Corrupted SignatureValue is rejected", () => {
  const badSig = validRsaSignedXml.replace(
    /<SignatureValue>([^<]+)<\/SignatureValue>/,
    (_, val) => `<SignatureValue>AAAA${val.slice(4)}</SignatureValue>`
  );
  const res = verifyXmlDigitalSignature({ xmlInput: badSig, trustAnchors });
  assert.equal(res.ok, false);
});

// 5. Mismatched signing certificate
test("5. Mismatched signing certificate in KeyInfo is rejected", () => {
  const mismatched = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [otherLeaf.base64],
  });
  const res = verifyXmlDigitalSignature({ xmlInput: mismatched, trustAnchors });
  assert.equal(res.ok, false);
});

// 6. Expired certificate
test("6. Expired signing certificate is rejected", () => {
  const expXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [expiredLeaf.base64],
  });
  const res = verifyXmlDigitalSignature({ xmlInput: expXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "CERTIFICATE_EXPIRED_OR_NOT_YET_VALID");
});

// 7. Untrusted self-signed certificate
test("7. Untrusted self-signed certificate is rejected", () => {
  const untrustedXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rogueRootKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [rogueLeaf.base64],
  });
  const res = verifyXmlDigitalSignature({ xmlInput: untrustedXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "UNTRUSTED_OR_INCOMPLETE_CHAIN");
});

// 8. Missing signature
test("8. Missing Signature element is rejected", () => {
  const res = verifyXmlDigitalSignature({ xmlInput: sampleXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "MISSING_SIGNATURE");
});

// 9. Duplicate signature
test("9. Duplicate Signature elements are rejected", () => {
  const sigMatch = validRsaSignedXml.match(/<Signature[\s\S]*<\/Signature>/);
  const dupXml = validRsaSignedXml.replace("</SyntheticKycDoc>", `${sigMatch[0]}</SyntheticKycDoc>`);
  const res = verifyXmlDigitalSignature({ xmlInput: dupXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "DUPLICATE_SIGNATURES");
});

// 10. XML Signature Wrapping (XSW) attack
test("10. XML Signature Wrapping (wrapped root) attack is rejected", () => {
  const wrapped = `<DecoyRoot><FakeHolder name="Attacker"/>${validRsaSignedXml}</DecoyRoot>`;
  const res = verifyXmlDigitalSignature({ xmlInput: wrapped, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "MISPLACED_SIGNATURE_XSW");
});

// 11. DTD and XXE attempts
test("11. DTD and XXE payloads are rejected", () => {
  const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>${validRsaSignedXml}`;
  const res = verifyXmlDigitalSignature({ xmlInput: xxe, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "DTD_OR_XXE_REJECTED");
});

// 12. Unsupported algorithms (SHA-1 / RSA-SHA1)
test("12. Unsupported algorithms (RSA-SHA1 / SHA-1) are rejected", () => {
  const sha1Xml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [rsaLeaf.base64, interCa.base64],
    signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
  });
  const res = verifyXmlDigitalSignature({ xmlInput: sha1Xml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "UNSUPPORTED_SIGNATURE_ALGORITHM");
});

// 13. External reference URI
test("13. External Reference URI is rejected", () => {
  const extRefXml = validRsaSignedXml.replace('URI=""', 'URI="https://evil.invalid/payload.xml"');
  const res = verifyXmlDigitalSignature({ xmlInput: extRefXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "EXTERNAL_REFERENCE_REJECTED");
});

// 14. Malformed XML
test("14. Malformed XML is rejected", () => {
  const res = verifyXmlDigitalSignature({ xmlInput: "<SyntheticKycDoc><Unclosed></SyntheticKycDoc>", trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "MALFORMED_XML");
});

// 15. Oversized XML (> 5 MB)
test("15. Oversized XML (> 5 MB) is rejected", () => {
  const big = `<SyntheticKycDoc>${"A".repeat(5 * 1024 * 1024 + 64)}</SyntheticKycDoc>`;
  const res = verifyXmlDigitalSignature({ xmlInput: big, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "XML_TOO_LARGE");
});

// 16. Excessive nesting (> 32) and element count (> 5000)
test("16. Excessive nesting depth (> 32) and element count (> 5000) are rejected", () => {
  const deep = `${"<a>".repeat(35)}x${"</a>".repeat(35)}`;
  const resDeep = verifyXmlDigitalSignature({ xmlInput: deep, trustAnchors });
  assert.equal(resDeep.ok, false);
  assert.equal(resDeep.code, "XML_DEPTH_LIMIT_EXCEEDED");

  const wide = `<Root>${"<i/>".repeat(5005)}</Root>`;
  const resWide = verifyXmlDigitalSignature({ xmlInput: wide, trustAnchors });
  assert.equal(resWide.ok, false);
  assert.equal(resWide.code, "XML_ELEMENT_LIMIT_EXCEEDED");
});

// 17. Empty trust store & leaf-as-trust-anchor rejection
test("17. Empty trust store fails closed and leaf cert cannot be loaded as a trust anchor", () => {
  const resEmpty = verifyXmlDigitalSignature({ xmlInput: validRsaSignedXml, trustAnchors: [] });
  assert.equal(resEmpty.ok, false);
  assert.equal(resEmpty.code, "EMPTY_TRUST_STORE");

  assert.throws(() => loadTrustAnchorsFromPem(rsaLeaf.pem), /non-CA leaf certificate/i);
});

// 18. Incomplete certificate chain (missing intermediate CA)
test("18. Incomplete certificate chain (missing intermediate CA) is rejected", () => {
  const incompleteXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [rsaLeaf.base64], // omits interCa
  });
  const res = verifyXmlDigitalSignature({ xmlInput: incompleteXml, trustAnchors });
  assert.equal(res.ok, false);
  assert.equal(res.code, "UNTRUSTED_OR_INCOMPLETE_CHAIN");
});

// 19. Readiness reports missing trust store safely without exposing paths
test("19. DigiLocker readiness fails closed on missing trust store and never exposes paths", () => {
  const secretPath = "/private/secret-certs/digilocker-ca.pem";
  const r = getDigiLockerReadiness({
    DIGILOCKER_TRUSTED_CERTS_PATH: secretPath,
  });
  assert.equal(r.configured, false);
  assert.equal(r.trustStoreConfigured, false);
  assert.ok(!JSON.stringify(r).includes(secretPath));
});

// 20. H1 — Weak RSA-1024 key and unsupported ECDSA curve (P-384) rejected
test("20. H1: Weak RSA-1024 key and unsupported ECDSA curve (secp384r1) are rejected", () => {
  const weakRsaKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 1024 });
  const weakRsaLeaf = createSyntheticCert({
    subjectCn: "DYD Weak RSA-1024 Signer",
    issuerCn: "DYD Synthetic Test Root CA",
    subjectPublicKey: weakRsaKeys.publicKey,
    issuerPrivateKey: rootKeys.privateKey,
    isCa: false,
  });
  const weakXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: weakRsaKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [weakRsaLeaf.base64],
  });
  const resWeak = verifyXmlDigitalSignature({ xmlInput: weakXml, trustAnchors });
  assert.equal(resWeak.ok, false);
  assert.equal(resWeak.code, "WEAK_RSA_KEY");

  const p384Keys = crypto.generateKeyPairSync("ec", { namedCurve: "secp384r1" });
  const p384Leaf = createSyntheticCert({
    subjectCn: "DYD Unsupported P-384 Signer",
    issuerCn: "DYD Synthetic Test Root CA",
    subjectPublicKey: p384Keys.publicKey,
    issuerPrivateKey: rootKeys.privateKey,
    isCa: false,
  });
  const p384Xml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: p384Keys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [p384Leaf.base64],
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256",
  });
  const resCurve = verifyXmlDigitalSignature({ xmlInput: p384Xml, trustAnchors });
  assert.equal(resCurve.ok, false);
  assert.equal(resCurve.code, "UNSUPPORTED_EC_CURVE");
});

// 21. M1 — Injected Object, Manifest, duplicate SignatureValue, and nested Signature rejected
test("21. M1: Injected Object, Manifest, and nested Signature inside Signature are rejected", () => {
  const withObject = validRsaSignedXml.replace(
    "</Signature>",
    '<Object xmlns="http://www.w3.org/2000/09/xmldsig#"><Manifest><Reference URI="#fake"/></Manifest></Object></Signature>'
  );
  const resObj = verifyXmlDigitalSignature({ xmlInput: withObject, trustAnchors });
  assert.equal(resObj.ok, false);
  assert.equal(resObj.code, "UNEXPECTED_SIGNATURE_CHILD");

  const withNested = validRsaSignedXml.replace(
    "</Signature>",
    '<Object xmlns="http://www.w3.org/2000/09/xmldsig#"><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></Object></Signature>'
  );
  const resNested = verifyXmlDigitalSignature({ xmlInput: withNested, trustAnchors });
  assert.equal(resNested.ok, false);
  assert.equal(resNested.code, "DUPLICATE_SIGNATURES");
});

// 22. M2 — Verified XML returned from getSignedReferences() preserves content & rejects namespace tampering
test("22. M2: Verified output comes from xml-crypto getSignedReferences() and rejects namespace tampering", () => {
  const okRes = verifyXmlDigitalSignature({ xmlInput: validRsaSignedXml, trustAnchors });
  assert.equal(okRes.ok, true);
  assert.ok(typeof okRes.verifiedSignedXml === "string" && okRes.verifiedSignedXml.includes("Synthetic Test User"));
  assert.ok(!okRes.verifiedSignedXml.includes("<Signature"), "Verified signed XML must not include enveloped Signature");
  assert.equal(okRes.verifiedRootElement.localName, "SyntheticKycDoc");

  const badNs = validRsaSignedXml.replace('xmlns="http://www.w3.org/2000/09/xmldsig#"', 'xmlns="http://evil.invalid/xmldsig#"');
  const resNs = verifyXmlDigitalSignature({ xmlInput: badNs, trustAnchors });
  assert.equal(resNs.ok, false);
  assert.equal(resNs.code, "INVALID_SIGNATURE_NAMESPACE");
});

// 23. M3 — Bounded DFS resolves cross-signed / ambiguous intermediates and blocks cycles
test("23. M3: Bounded DFS backtracks across cross-signed intermediates and safely handles cycles", () => {
  // Dead-end intermediate with same subject CN signed by an untrusted CA
  const untrustedRootKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const deadEndInter = createSyntheticCert({
    subjectCn: "DYD Synthetic Test Intermediate CA",
    issuerCn: "DYD Untrusted Alt Root CA",
    subjectPublicKey: interKeys.publicKey,
    issuerPrivateKey: untrustedRootKeys.privateKey,
    isCa: true,
  });

  // Put dead-end cross-signed intermediate FIRST, valid intermediate SECOND -> DFS must backtrack & succeed!
  const crossSignedXml = signSyntheticXml({
    xml: sampleXml,
    privateKeyPem: rsaLeafKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    certChainBase64: [rsaLeaf.base64, deadEndInter.base64, interCa.base64],
  });
  const resCross = verifyXmlDigitalSignature({ xmlInput: crossSignedXml, trustAnchors });
  assert.equal(resCross.ok, true);
  assert.equal(resCross.certificate.chainLength, 3);

  // Cycle test: CA-A signed by CA-B and CA-B signed by CA-A (neither in trustAnchors) -> must fail cleanly without infinite recursion
  const cycAKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cycBKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cycA = createSyntheticCert({
    subjectCn: "Cycle CA A",
    issuerCn: "Cycle CA B",
    subjectPublicKey: cycAKeys.publicKey,
    issuerPrivateKey: cycBKeys.privateKey,
    isCa: true,
  });
  const cycB = createSyntheticCert({
    subjectCn: "Cycle CA B",
    issuerCn: "Cycle CA A",
    subjectPublicKey: cycBKeys.publicKey,
    issuerPrivateKey: cycAKeys.privateKey,
    isCa: true,
  });
  const cycLeaf = createSyntheticCert({
    subjectCn: "Cycle Leaf",
    issuerCn: "Cycle CA A",
    subjectPublicKey: rsaLeafKeys.publicKey,
    issuerPrivateKey: cycAKeys.privateKey,
    isCa: false,
  });
  const resCycle = verifyCertificateChain({
    leafCert: cycLeaf.x509,
    intermediateCerts: [cycA.x509, cycB.x509],
    trustAnchors,
  });
  assert.equal(resCycle.ok, false);
  assert.equal(resCycle.code, "UNTRUSTED_OR_INCOMPLETE_CHAIN");
});

// 24. L1 — Trust-store file hardening (directories, empty, oversized > 1 MB, malformed PEM, valid file)
test("24. L1: Trust-store file loader rejects directories, empty files, oversized files, and malformed PEM", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dyd-trust-test-"));
  try {
    // Directory rejected (without exposing path)
    assert.throws(
      () => loadTrustAnchorsFromFile(tmpDir),
      (err) => /regular file/i.test(err.message) && !err.message.includes(tmpDir)
    );

    // Empty file rejected
    const emptyFile = path.join(tmpDir, "empty.pem");
    fs.writeFileSync(emptyFile, "", "utf8");
    assert.throws(() => loadTrustAnchorsFromFile(emptyFile), /empty/i);

    // Oversized file (> 1 MB) rejected
    const bigFile = path.join(tmpDir, "big.pem");
    fs.writeFileSync(bigFile, "A".repeat(1024 * 1024 + 64), "utf8");
    assert.throws(() => loadTrustAnchorsFromFile(bigFile), /maximum allowed size/i);

    // Malformed PEM rejected
    const badFile = path.join(tmpDir, "bad.pem");
    fs.writeFileSync(badFile, "-----BEGIN CERTIFICATE-----\nNOT_VALID\n-----END CERTIFICATE-----\n", "utf8");
    assert.throws(() => loadTrustAnchorsFromFile(badFile));

    // Valid CA PEM file accepted
    const goodFile = path.join(tmpDir, "good.pem");
    fs.writeFileSync(goodFile, rootCa.pem, "utf8");
    const loaded = loadTrustAnchorsFromFile(goodFile);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].fingerprint256, rootCa.x509.fingerprint256);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

console.log(`\nALL ${passed}/24 XML DIGITAL SIGNATURE SECURITY TESTS PASSED.`);
