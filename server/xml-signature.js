/**
 * Drive Your Dreams (DYD) — W3C XML Digital Signature & X.509 Chain Verifier (Step 4C Hardened)
 *
 * Security invariants:
 * - Hardened XML parsing via @xmldom/xmldom with strict error rejection and zero external entity loading.
 * - Rejects DTD, ENTITY, ELEMENT, ATTLIST, NOTATION, and unsupported processing instructions.
 * - Enforces 5 MB max XML size, max 5,000 elements, max depth 32, and zero duplicate IDs.
 * - Defends against XML Signature Wrapping (XSW) by requiring exactly one ds:Signature as a direct
 *   child of the root element, strict ds:Signature child allowlist (SignedInfo, SignatureValue, KeyInfo
 *   only — rejecting Object, Manifest, nested signatures, and unknown children), and consuming the exact
 *   cryptographically verified XML returned by xml-crypto's getSignedReferences() (eliminating parser differentials).
 * - Enforces strict algorithm & key-strength allowlists: C14N 1.0 / Exc-C14N, SHA-256 digest only,
 *   RSA-SHA256 (RSA >= 2048 bits) and ECDSA-SHA256 (P-256 / prime256v1) only, with leaf key-type match.
 * - Validates full X.509 certificate chain via bounded DFS/backtracking (max depth 5, cycle detection)
 *   using Node.js built-in crypto.X509Certificate against explicitly configured CA trust anchors.
 * - Hardened trust-store file loader: requires regular file, rejects symlinks/directories, caps at 1 MB,
 *   and never exposes file paths or certificate contents in errors.
 * - Explicitly reports revocationChecked: false (no CRL/OCSP claimed unless implemented).
 * - Never auto-approves customer KYC.
 */
import crypto from "crypto";
import fs from "fs";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";

export const XMLDSIG_NS = "http://www.w3.org/2000/09/xmldsig#";
export const MAX_XML_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_XML_ELEMENTS = 5000;
export const MAX_XML_DEPTH = 32;
export const MAX_TRUST_STORE_BYTES = 1 * 1024 * 1024; // 1 MB
export const MIN_RSA_MODULUS_BITS = 2048;
export const ALLOWED_EC_CURVES = new Set(["prime256v1"]);
const MAX_CERT_CHAIN_DEPTH = 5;

export const ALLOWED_C14N_ALGORITHMS = new Set([
  "http://www.w3.org/2001/10/xml-exc-c14n#",
  "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
]);

export const ALLOWED_DIGEST_ALGORITHMS = new Set([
  "http://www.w3.org/2001/04/xmlenc#sha256",
]);

export const RSA_SHA256_URI = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
export const ECDSA_SHA256_URI = "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256";

export const ALLOWED_SIGNATURE_ALGORITHMS = new Set([
  RSA_SHA256_URI,
  ECDSA_SHA256_URI,
]);

export const ENVELOPED_SIGNATURE_TRANSFORM = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";
export const ALLOWED_TRANSFORMS = new Set([
  ENVELOPED_SIGNATURE_TRANSFORM,
  ...ALLOWED_C14N_ALGORITHMS,
]);

const ALLOWED_SIGNATURE_CHILDREN = new Set(["SignedInfo", "SignatureValue", "KeyInfo"]);

/**
 * RFC 4051 ECDSA-SHA256 algorithm implementation for xml-crypto (IEEE P1363 raw r||s encoding).
 */
export class EcdsaSha256SignatureAlgorithm {
  getSignature(signedInfo, signingKey) {
    const signer = crypto.createSign("SHA256");
    signer.update(signedInfo);
    return signer.sign({ key: signingKey, dsaEncoding: "ieee-p1363" }).toString("base64");
  }

  verifySignature(str, key, signatureValue) {
    const verifier = crypto.createVerify("SHA256");
    verifier.update(str);
    return verifier.verify(
      { key, dsaEncoding: "ieee-p1363" },
      Buffer.from(String(signatureValue || "").replace(/\s+/g, ""), "base64")
    );
  }

  getAlgorithmName() {
    return ECDSA_SHA256_URI;
  }
}

function fail(code, error) {
  return {
    ok: false,
    verified: false,
    code,
    error,
    revocationChecked: false,
  };
}

/**
 * Validates cryptographic key strength & curve for any certificate in the chain (H1).
 * - RSA keys must be >= 2048 bits.
 * - EC keys must use an approved curve (prime256v1 / P-256).
 * - Optionally enforces that the key type matches the XML SignatureMethod.
 */
export function validateCertificateKeyStrength(cert, expectedKeyType = null) {
  if (!(cert instanceof crypto.X509Certificate) || !cert.publicKey) {
    return fail("INVALID_CERTIFICATE_KEY", "Certificate does not contain a valid public key.");
  }
  const keyType = cert.publicKey.asymmetricKeyType;
  const details = cert.publicKey.asymmetricKeyDetails || {};

  if (expectedKeyType && keyType !== expectedKeyType) {
    return fail(
      "KEY_ALGORITHM_MISMATCH",
      `Signing certificate key type "${keyType}" does not match declared XML SignatureMethod.`
    );
  }

  if (keyType === "rsa") {
    const bits = Number(details.modulusLength || 0);
    if (bits < MIN_RSA_MODULUS_BITS) {
      return fail(
        "WEAK_RSA_KEY",
        `RSA public key strength (${bits} bits) is below the minimum required ${MIN_RSA_MODULUS_BITS} bits.`
      );
    }
    return { ok: true, keyType: "rsa", keyBits: bits };
  }

  if (keyType === "ec") {
    const curve = String(details.namedCurve || "");
    if (!ALLOWED_EC_CURVES.has(curve)) {
      return fail(
        "UNSUPPORTED_EC_CURVE",
        `ECDSA curve "${curve || "unknown"}" is not in the approved curve allowlist.`
      );
    }
    return { ok: true, keyType: "ec", namedCurve: curve };
  }

  return fail("UNSUPPORTED_KEY_TYPE", `Unsupported certificate public key type: "${keyType || "unknown"}".`);
}

/**
 * Parses one or more PEM-encoded CA certificates into Node.js X509Certificate objects.
 * Strictly rejects empty PEM, malformed PEM, non-CA leaf certificates, and weak CA keys.
 */
export function loadTrustAnchorsFromPem(pemString) {
  const raw = String(pemString || "").trim();
  if (!raw) {
    throw new Error("Trust store PEM content is empty.");
  }
  const blocks = raw.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  if (blocks.length === 0) {
    throw new Error("Trust store PEM does not contain any valid CERTIFICATE blocks.");
  }
  const anchors = [];
  for (const block of blocks) {
    const cert = new crypto.X509Certificate(block);
    if (!cert.ca) {
      throw new Error("Trust store contains a non-CA leaf certificate; only CA certificates may be trust anchors.");
    }
    const keyCheck = validateCertificateKeyStrength(cert);
    if (!keyCheck.ok) {
      throw new Error(`Trust store CA certificate rejected: ${keyCheck.error}`);
    }
    anchors.push(cert);
  }
  return anchors;
}

/**
 * Hardened trust-store file loader (L1):
 * - Rejects missing paths, symlinks, directories, non-regular files, empty files, and files > 1 MB.
 * - Never includes file paths or certificate contents in thrown error messages.
 */
export function loadTrustAnchorsFromFile(filePath) {
  const cleanPath = String(filePath || "").trim();
  if (!cleanPath) {
    throw new Error("Trust store file path is not configured.");
  }
  let stat;
  try {
    stat = fs.lstatSync(cleanPath);
  } catch {
    throw new Error("Configured trust store file is inaccessible or does not exist.");
  }
  if (stat.isSymbolicLink()) {
    throw new Error("Trust store file must not be a symbolic link.");
  }
  if (!stat.isFile()) {
    throw new Error("Trust store path must point to a regular file.");
  }
  if (stat.size === 0) {
    throw new Error("Trust store file is empty.");
  }
  if (stat.size > MAX_TRUST_STORE_BYTES) {
    throw new Error(`Trust store file exceeds the maximum allowed size of ${MAX_TRUST_STORE_BYTES} bytes.`);
  }
  const pem = fs.readFileSync(cleanPath, "utf8");
  return loadTrustAnchorsFromPem(pem);
}

function isCertValidAt(cert, nowMs) {
  const notBefore = Date.parse(cert.validFrom);
  const notAfter = Date.parse(cert.validTo);
  if (Number.isNaN(notBefore) || Number.isNaN(notAfter)) return false;
  return nowMs >= notBefore && nowMs <= notAfter;
}

function derBase64ToPem(base64Body) {
  const clean = String(base64Body || "").replace(/\s+/g, "");
  if (!clean || !/^[A-Za-z0-9+/=]+$/.test(clean)) {
    throw new Error("Invalid Base64 X509Certificate encoding.");
  }
  const lines = clean.match(/.{1,64}/g) || [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----`;
}

/**
 * Verifies a complete X.509 certificate chain via bounded DFS/backtracking (M3)
 * from leaf -> [intermediates...] -> pinned CA trust anchor (max depth 5).
 * Enforces validity dates, key strength on every link, CA basic constraints, cycle detection,
 * and cryptographic signature verification at every link.
 */
export function verifyCertificateChain({
  leafCert,
  intermediateCerts = [],
  trustAnchors = [],
  expectedLeafKeyType = null,
  now = new Date(),
}) {
  if (!Array.isArray(trustAnchors) || trustAnchors.length === 0) {
    return fail("EMPTY_TRUST_STORE", "Trusted CA certificate store is empty or not configured.");
  }
  if (!(leafCert instanceof crypto.X509Certificate)) {
    return fail("INVALID_CERTIFICATE", "Missing or invalid signing X.509 certificate.");
  }

  // Filter valid CA trust anchors (defense-in-depth)
  const validAnchors = trustAnchors.filter((a) => a instanceof crypto.X509Certificate && a.ca === true);
  if (validAnchors.length === 0) {
    return fail("INVALID_TRUST_STORE", "Trust store does not contain any valid CA trust anchors.");
  }

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (!isCertValidAt(leafCert, nowMs)) {
    return fail("CERTIFICATE_EXPIRED_OR_NOT_YET_VALID", "Signing certificate is expired or not yet valid.");
  }

  if (leafCert.ca) {
    return fail("INVALID_LEAF_CERTIFICATE", "Signing certificate must be an end-entity certificate, not a CA.");
  }

  // Enforce leaf key strength and match against XML SignatureMethod (H1)
  const leafKeyCheck = validateCertificateKeyStrength(leafCert, expectedLeafKeyType);
  if (!leafKeyCheck.ok) {
    return leafKeyCheck;
  }

  // If Extended Key Usage is present, reject certificates restricted exclusively to unrelated usages
  if (Array.isArray(leafCert.keyUsage) && leafCert.keyUsage.length > 0) {
    const blockedOnly = leafCert.keyUsage.every(
      (oid) => oid === "1.3.6.1.5.5.7.3.1" /* serverAuth only */ || oid === "1.3.6.1.5.5.7.3.8" /* timeStamping only */
    );
    if (blockedOnly) {
      return fail("INVALID_KEY_USAGE", "Signing certificate extended key usage does not permit document signing.");
    }
  }

  // Deduplicate embedded intermediate candidates by fingerprint256
  const uniqueIntermediates = [];
  const seenInterFp = new Set([leafCert.fingerprint256]);
  for (const c of intermediateCerts) {
    if (!(c instanceof crypto.X509Certificate)) continue;
    if (seenInterFp.has(c.fingerprint256)) continue;
    seenInterFp.add(c.fingerprint256);
    uniqueIntermediates.push(c);
  }

  let bestFailure = null;
  function recordFailure(candidateFail) {
    if (!bestFailure) bestFailure = candidateFail;
  }

  /**
   * Bounded DFS with backtracking so cross-signed/ambiguous intermediates resolve properly
   * while strictly preventing cycles and enforcing max chain depth.
   */
  function dfs(current, visited, depth) {
    if (depth >= MAX_CERT_CHAIN_DEPTH) {
      recordFailure(fail("CERTIFICATE_CHAIN_TOO_DEEP", "Certificate chain exceeds maximum allowed depth."));
      return null;
    }

    // 1. Check direct issuance by any pinned CA trust anchor
    for (const anchor of validAnchors) {
      if (!current.checkIssued(anchor)) continue;
      if (!isCertValidAt(anchor, nowMs)) {
        recordFailure(fail("TRUST_ANCHOR_EXPIRED", "Matched CA trust anchor is expired or not yet valid."));
        continue;
      }
      const anchorKeyCheck = validateCertificateKeyStrength(anchor);
      if (!anchorKeyCheck.ok) {
        recordFailure(anchorKeyCheck);
        continue;
      }
      if (current.verify(anchor.publicKey)) {
        return {
          chainLength: depth + 1,
          anchor,
        };
      }
    }

    // 2. Explore embedded CA intermediates via backtracking
    for (const candidate of uniqueIntermediates) {
      if (visited.has(candidate.fingerprint256)) continue;
      if (!candidate.ca) continue;
      if (!current.checkIssued(candidate)) continue;
      if (!isCertValidAt(candidate, nowMs)) {
        recordFailure(fail("INTERMEDIATE_CERTIFICATE_EXPIRED", "Intermediate CA certificate is expired or not yet valid."));
        continue;
      }
      const interKeyCheck = validateCertificateKeyStrength(candidate);
      if (!interKeyCheck.ok) {
        recordFailure(interKeyCheck);
        continue;
      }
      if (!current.verify(candidate.publicKey)) continue;

      visited.add(candidate.fingerprint256);
      const found = dfs(candidate, visited, depth + 1);
      visited.delete(candidate.fingerprint256);
      if (found) return found;
    }

    return null;
  }

  const visited = new Set([leafCert.fingerprint256]);
  const matched = dfs(leafCert, visited, 1);
  if (!matched) {
    return (
      bestFailure ||
      fail(
        "UNTRUSTED_OR_INCOMPLETE_CHAIN",
        "Signing certificate does not chain to any configured trusted CA certificate."
      )
    );
  }

  return {
    ok: true,
    verified: true,
    chainLength: matched.chainLength,
    leafSubject: leafCert.subject,
    leafIssuer: leafCert.issuer,
    leafFingerprint256: leafCert.fingerprint256,
    leafValidFrom: leafCert.validFrom,
    leafValidTo: leafCert.validTo,
    trustAnchorSubject: matched.anchor.subject,
    trustAnchorFingerprint256: matched.anchor.fingerprint256,
    revocationChecked: false,
  };
}

function getDirectChildElements(node, localName = null, namespaceUri = null) {
  const out = [];
  if (!node || !node.childNodes) return out;
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (child.nodeType !== 1) continue; // ELEMENT_NODE
    if (localName !== null && child.localName !== localName) continue;
    if (namespaceUri !== null && child.namespaceURI !== namespaceUri) continue;
    out.push(child);
  }
  return out;
}

function strictParseXml(xmlString) {
  const parser = new DOMParser({
    onError(level, msg) {
      throw new Error(`Malformed XML (${level}): ${msg}`);
    },
  });
  return parser.parseFromString(xmlString, "application/xml");
}

/**
 * Inspects DOM tree for element count, nesting depth, duplicate IDs, and all Signature elements.
 */
function inspectDomStructure(doc) {
  let elementCount = 0;
  let maxDepthObserved = 0;
  const seenIds = new Set();
  const duplicateIds = [];
  const allSignatures = [];

  function walk(node, depth) {
    if (!node) return;
    if (node.nodeType === 1) {
      elementCount += 1;
      if (elementCount > MAX_XML_ELEMENTS) {
        throw Object.assign(new Error(`XML exceeds maximum element count (${MAX_XML_ELEMENTS}).`), {
          code: "XML_ELEMENT_LIMIT_EXCEEDED",
        });
      }
      if (depth > MAX_XML_DEPTH) {
        throw Object.assign(new Error(`XML exceeds maximum nesting depth (${MAX_XML_DEPTH}).`), {
          code: "XML_DEPTH_LIMIT_EXCEEDED",
        });
      }
      if (depth > maxDepthObserved) maxDepthObserved = depth;

      if (node.attributes) {
        for (let i = 0; i < node.attributes.length; i++) {
          const attr = node.attributes[i];
          if (attr.name === "Id" || attr.name === "id" || attr.name === "ID" || attr.name === "xml:id") {
            const val = String(attr.value || "").trim();
            if (val) {
              if (seenIds.has(val)) duplicateIds.push(val);
              seenIds.add(val);
            }
          }
        }
      }

      if (node.localName === "Signature") {
        allSignatures.push(node);
      }
    }

    if (node.childNodes) {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i], node.nodeType === 1 ? depth + 1 : depth);
      }
    }
  }

  walk(doc.documentElement, 1);
  return { elementCount, maxDepthObserved, duplicateIds, allSignatures };
}

/**
 * Full W3C XML Digital Signature + X.509 Trust-Anchor Verification.
 *
 * @param {object} params
 * @param {Buffer|string} params.xmlInput - Raw XML document bytes or UTF-8 string
 * @param {crypto.X509Certificate[]} params.trustAnchors - Pinned trusted CA certificates (required)
 * @param {string} [params.profile="enveloped-root"] - Explicit accepted signature profile
 * @param {string|null} [params.expectedRootTagName=null] - Optional expected root localName
 * @param {Date} [params.now=new Date()] - Verification timestamp for certificate validity checks
 */
export function verifyXmlDigitalSignature({
  xmlInput,
  trustAnchors = [],
  profile = "enveloped-root",
  expectedRootTagName = null,
  now = new Date(),
}) {
  if (profile !== "enveloped-root") {
    return fail("UNSUPPORTED_SIGNATURE_PROFILE", `Unsupported XML signature profile: ${profile}`);
  }

  // 1. Trust store must be configured before accepting any document (fail closed)
  if (!Array.isArray(trustAnchors) || trustAnchors.length === 0) {
    return fail("EMPTY_TRUST_STORE", "Trusted CA certificate store is empty or not configured.");
  }

  // 2. Buffer & size limit (5 MB)
  const buf = Buffer.isBuffer(xmlInput) ? xmlInput : Buffer.from(String(xmlInput ?? ""), "utf8");
  if (buf.length === 0) {
    return fail("EMPTY_XML", "XML document is empty.");
  }
  if (buf.length > MAX_XML_BYTES) {
    return fail("XML_TOO_LARGE", "XML document exceeds the 5 MB size limit.");
  }

  const sha256Checksum = crypto.createHash("sha256").update(buf).digest("hex");
  let xmlText = buf.toString("utf8");
  if (xmlText.charCodeAt(0) === 0xfeff) {
    xmlText = xmlText.slice(1);
  }
  const trimmed = xmlText.trim();
  if (!trimmed.startsWith("<")) {
    return fail("MALFORMED_XML", "Document does not start with valid XML markup.");
  }

  // 3. Reject DTD, ENTITY, ELEMENT, ATTLIST, NOTATION (XXE / Billion Laughs defense)
  if (/<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)\b/i.test(trimmed)) {
    return fail("DTD_OR_XXE_REJECTED", "XML documents containing DTD or entity declarations are strictly rejected.");
  }

  // 4. Reject processing instructions other than a single leading <?xml ...?> declaration
  const withoutLeadingXmlDecl = trimmed.replace(/^<\?xml\s[^?]*\?>\s*/i, "");
  if (/<\?/.test(withoutLeadingXmlDecl)) {
    return fail("UNSUPPORTED_PROCESSING_INSTRUCTION", "XML processing instructions are not permitted.");
  }

  // 5. Hardened DOM parsing (strict error throwing, zero external entity resolution)
  let doc;
  try {
    doc = strictParseXml(trimmed);
  } catch (err) {
    return fail("MALFORMED_XML", err?.message || "Unable to parse XML document.");
  }

  if (!doc || !doc.documentElement) {
    return fail("MALFORMED_XML", "XML document lacks a valid root element.");
  }

  const root = doc.documentElement;
  if (expectedRootTagName && root.localName !== expectedRootTagName) {
    return fail(
      "UNEXPECTED_ROOT_ELEMENT",
      `Unexpected XML root element "${root.localName}"; expected "${expectedRootTagName}".`
    );
  }

  // 6. Structural complexity, duplicate IDs, and Signature location checks (anti-XSW)
  let structure;
  try {
    structure = inspectDomStructure(doc);
  } catch (err) {
    return fail(err?.code || "XML_COMPLEXITY_EXCEEDED", err?.message || "XML exceeds structural complexity limits.");
  }

  if (structure.duplicateIds.length > 0) {
    return fail("DUPLICATE_XML_IDS", "XML document contains duplicate ID attributes.");
  }

  if (structure.allSignatures.length === 0) {
    return fail("MISSING_SIGNATURE", "XML document does not contain a digital signature.");
  }
  if (structure.allSignatures.length > 1) {
    return fail("DUPLICATE_SIGNATURES", "XML document contains multiple Signature elements.");
  }

  const sigNode = structure.allSignatures[0];
  if (sigNode.namespaceURI !== XMLDSIG_NS) {
    return fail("INVALID_SIGNATURE_NAMESPACE", "Signature element is not in the W3C XMLDSig namespace.");
  }
  if (sigNode.parentNode !== root) {
    return fail(
      "MISPLACED_SIGNATURE_XSW",
      "Signature must be a direct child of the document root element (signature wrapping rejected)."
    );
  }

  // 7. Strict Signature child allowlist (M1): ONLY SignedInfo, SignatureValue, KeyInfo in XMLDSIG_NS
  const sigAllChildren = getDirectChildElements(sigNode);
  for (const child of sigAllChildren) {
    if (child.namespaceURI !== XMLDSIG_NS || !ALLOWED_SIGNATURE_CHILDREN.has(child.localName)) {
      return fail(
        "UNEXPECTED_SIGNATURE_CHILD",
        `Unsupported element "${child.localName}" inside Signature (Object, Manifest, and unknown elements are rejected).`
      );
    }
  }

  const signedInfos = getDirectChildElements(sigNode, "SignedInfo", XMLDSIG_NS);
  const sigValues = getDirectChildElements(sigNode, "SignatureValue", XMLDSIG_NS);
  const keyInfoNodes = getDirectChildElements(sigNode, "KeyInfo", XMLDSIG_NS);

  if (signedInfos.length !== 1) {
    return fail("INVALID_SIGNED_INFO", "Signature must contain exactly one SignedInfo element.");
  }
  if (sigValues.length !== 1 || !String(sigValues[0].textContent || "").trim()) {
    return fail("INVALID_SIGNATURE_VALUE", "Signature must contain exactly one non-empty SignatureValue element.");
  }
  if (keyInfoNodes.length !== 1) {
    return fail("MISSING_KEY_INFO", "Signature must contain exactly one KeyInfo element with X509Certificate.");
  }

  const signedInfo = signedInfos[0];
  const c14nNodes = getDirectChildElements(signedInfo, "CanonicalizationMethod", XMLDSIG_NS);
  const sigMethodNodes = getDirectChildElements(signedInfo, "SignatureMethod", XMLDSIG_NS);
  const referenceNodes = getDirectChildElements(signedInfo, "Reference", XMLDSIG_NS);

  if (c14nNodes.length !== 1 || sigMethodNodes.length !== 1 || referenceNodes.length !== 1) {
    return fail(
      "INVALID_SIGNED_INFO_STRUCTURE",
      "SignedInfo must contain exactly one CanonicalizationMethod, SignatureMethod, and Reference."
    );
  }

  const c14nAlg = String(c14nNodes[0].getAttribute("Algorithm") || "").trim();
  const sigAlg = String(sigMethodNodes[0].getAttribute("Algorithm") || "").trim();

  if (!ALLOWED_C14N_ALGORITHMS.has(c14nAlg)) {
    return fail("UNSUPPORTED_C14N_ALGORITHM", `Unsupported canonicalization algorithm: ${c14nAlg}`);
  }
  if (!ALLOWED_SIGNATURE_ALGORITHMS.has(sigAlg)) {
    return fail("UNSUPPORTED_SIGNATURE_ALGORITHM", `Unsupported signature algorithm: ${sigAlg}`);
  }

  const expectedLeafKeyType = sigAlg === ECDSA_SHA256_URI ? "ec" : "rsa";

  const refNode = referenceNodes[0];
  const refUri = refNode.getAttribute("URI");
  if (refUri === null || refUri === undefined) {
    return fail("MISSING_REFERENCE_URI", "Reference element must specify an explicit URI.");
  }
  const cleanRefUri = String(refUri).trim();

  // Reject external URIs and ensure Reference covers the exact root element (anti-XSW)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanRefUri) || cleanRefUri.startsWith("//")) {
    return fail("EXTERNAL_REFERENCE_REJECTED", "External XML Signature Reference URIs are strictly prohibited.");
  }
  const rootId =
    String(root.getAttribute("Id") || root.getAttribute("ID") || root.getAttribute("id") || "").trim();
  const coversRoot = cleanRefUri === "" || (rootId && cleanRefUri === `#${rootId}`);
  if (!coversRoot) {
    return fail(
      "INVALID_REFERENCE_TARGET_XSW",
      "Signature Reference URI must target the document root element (URI=\"\" or #rootId)."
    );
  }

  const transformsContainers = getDirectChildElements(refNode, "Transforms", XMLDSIG_NS);
  if (transformsContainers.length !== 1) {
    return fail("MISSING_TRANSFORMS", "Reference must contain a Transforms element with enveloped-signature.");
  }
  const transformNodes = getDirectChildElements(transformsContainers[0], "Transform", XMLDSIG_NS);
  const transformAlgs = transformNodes.map((n) => String(n.getAttribute("Algorithm") || "").trim());
  if (transformAlgs.length === 0 || !transformAlgs.includes(ENVELOPED_SIGNATURE_TRANSFORM)) {
    return fail("MISSING_ENVELOPED_TRANSFORM", "Reference transforms must include enveloped-signature.");
  }
  for (const tAlg of transformAlgs) {
    if (!ALLOWED_TRANSFORMS.has(tAlg)) {
      return fail("UNSUPPORTED_TRANSFORM", `Unsupported Reference transform algorithm: ${tAlg}`);
    }
  }

  const digestMethodNodes = getDirectChildElements(refNode, "DigestMethod", XMLDSIG_NS);
  if (digestMethodNodes.length !== 1) {
    return fail("INVALID_DIGEST_METHOD", "Reference must contain exactly one DigestMethod element.");
  }
  const digestAlg = String(digestMethodNodes[0].getAttribute("Algorithm") || "").trim();
  if (!ALLOWED_DIGEST_ALGORITHMS.has(digestAlg)) {
    return fail("UNSUPPORTED_DIGEST_ALGORITHM", `Unsupported digest algorithm: ${digestAlg}`);
  }

  // 8. Extract & verify X.509 certificates from KeyInfo -> X509Data -> X509Certificate
  const x509DataNodes = getDirectChildElements(keyInfoNodes[0], "X509Data", XMLDSIG_NS);
  const certTexts = [];
  for (const x509Data of x509DataNodes) {
    const certNodes = getDirectChildElements(x509Data, "X509Certificate", XMLDSIG_NS);
    for (const cn of certNodes) {
      const txt = String(cn.textContent || "").trim();
      if (txt) certTexts.push(txt);
    }
  }
  if (certTexts.length === 0) {
    return fail("MISSING_X509_CERTIFICATE", "Signature KeyInfo does not contain an X509Certificate.");
  }

  let parsedCerts;
  try {
    parsedCerts = certTexts.map((txt) => new crypto.X509Certificate(derBase64ToPem(txt)));
  } catch (err) {
    return fail("INVALID_X509_CERTIFICATE", err?.message || "Embedded X509Certificate is malformed.");
  }

  const leafCert = parsedCerts[0];
  const intermediateCerts = parsedCerts.slice(1);
  const chainResult = verifyCertificateChain({
    leafCert,
    intermediateCerts,
    trustAnchors,
    expectedLeafKeyType,
    now,
  });
  if (!chainResult.ok) {
    return chainResult;
  }

  // 9. Cryptographic XMLDSig verification & exact verified-XML extraction (M2 parser-differential defense)
  let verifiedSignedXml;
  let verifiedRootElement;
  try {
    const verifier = new SignedXml({
      publicCert: leafCert.toString(),
    });
    verifier.SignatureAlgorithms[ECDSA_SHA256_URI] = EcdsaSha256SignatureAlgorithm;

    verifier.loadSignature(sigNode);
    const isValid = verifier.checkSignature(trimmed);
    if (!isValid) {
      return fail("SIGNATURE_VERIFICATION_FAILED", "XML digital signature or reference digest verification failed.");
    }

    // Consume ONLY the exact canonical XML string verified by xml-crypto (eliminates parser differential)
    const signedRefs = typeof verifier.getSignedReferences === "function" ? verifier.getSignedReferences() : [];
    if (!Array.isArray(signedRefs) || signedRefs.length !== 1 || !String(signedRefs[0] || "").trim()) {
      return fail(
        "VERIFIED_REFERENCE_MISSING",
        "Unable to extract the single cryptographically verified XML reference."
      );
    }

    verifiedSignedXml = String(signedRefs[0]);
    const verifiedDoc = strictParseXml(verifiedSignedXml);
    if (!verifiedDoc || !verifiedDoc.documentElement) {
      return fail("VERIFIED_XML_PARSE_FAILED", "Verified XML reference could not be parsed strictly.");
    }
    if (verifiedDoc.documentElement.localName !== root.localName) {
      return fail(
        "VERIFIED_ROOT_MISMATCH",
        "Verified signed element root does not match the parsed document root."
      );
    }
    if (expectedRootTagName && verifiedDoc.documentElement.localName !== expectedRootTagName) {
      return fail("UNEXPECTED_ROOT_ELEMENT", "Verified signed root element does not match expected document type.");
    }
    verifiedRootElement = verifiedDoc.documentElement;
  } catch (err) {
    return fail(
      "SIGNATURE_VERIFICATION_ERROR",
      err?.message || "Cryptographic verification of XML digital signature failed."
    );
  }

  return {
    ok: true,
    verified: true,
    profile,
    rootTagName: verifiedRootElement.localName,
    verifiedSignedXml,
    verifiedRootElement,
    sha256Checksum,
    fileSizeBytes: buf.length,
    algorithms: {
      canonicalization: c14nAlg,
      digest: digestAlg,
      signature: sigAlg,
    },
    certificate: {
      subject: chainResult.leafSubject,
      issuer: chainResult.leafIssuer,
      fingerprint256: chainResult.leafFingerprint256,
      validFrom: chainResult.leafValidFrom,
      validTo: chainResult.leafValidTo,
      trustAnchorSubject: chainResult.trustAnchorSubject,
      trustAnchorFingerprint256: chainResult.trustAnchorFingerprint256,
      chainLength: chainResult.chainLength,
    },
    revocationChecked: false,
  };
}
