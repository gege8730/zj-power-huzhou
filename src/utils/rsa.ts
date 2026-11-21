/**
 * 纯 JS RSA 公钥加密（PKCS#1 v1.5 填充），与后端 Java `RSA/ECB/PKCS1Padding` 一致。
 *
 * 为什么不用 Web Crypto：`crypto.subtle` 只支持 RSA-OAEP，不支持 PKCS#1 v1.5，
 * 且只在安全上下文（HTTPS / localhost）可用 —— 局域网 IP 走 http 时直接不可用。
 * 这里用 BigInt 自己实现，零依赖、无环境要求。
 *
 * 公钥格式：后端 /auth/public-key 返回的通常是 X.509 SubjectPublicKeyInfo（PEM 或裸 Base64）。
 */

interface DerNode {
  tag: number
  /** 值区起始下标 */
  start: number
  /** 值区结束下标（不含） */
  end: number
  /** 整个节点之后的下标 */
  next: number
}

function base64ToBytes(input: string): Uint8Array {
  const bin = atob(input.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function derNode(bytes: Uint8Array, offset: number): DerNode {
  let pos = offset
  const tag = bytes[pos++]
  let len = bytes[pos++]
  if (len & 0x80) {
    const count = len & 0x7f
    len = 0
    for (let i = 0; i < count; i++) len = len * 256 + bytes[pos++]
  }
  const start = pos
  const end = pos + len
  return { tag, start, end, next: end }
}

/** INTEGER 内容 → BigInt（跳过可能的符号位 0x00） */
function integerToBigInt(bytes: Uint8Array, node: DerNode): bigint {
  let from = node.start
  while (from < node.end - 1 && bytes[from] === 0) from++
  let value = 0n
  for (let i = from; i < node.end; i++) value = (value << 8n) | BigInt(bytes[i])
  return value
}

/** 解析 SubjectPublicKeyInfo，取出模数 n 与指数 e */
function parsePublicKey(publicKey: string): { n: bigint; e: bigint } {
  const bytes = base64ToBytes(publicKey)

  // SPKI: SEQUENCE { AlgorithmIdentifier, BIT STRING { RSAPublicKey } }
  const root = derNode(bytes, 0)
  if (root.tag !== 0x30) throw new Error('公钥格式错误：不是 SEQUENCE')

  const algorithm = derNode(bytes, root.start)
  const bitString = derNode(bytes, algorithm.next)
  if (bitString.tag !== 0x03) throw new Error('公钥格式错误：缺少 BIT STRING')

  // BIT STRING 第一个字节是「未使用位数」，跳过它才是内层 SEQUENCE
  const rsaKey = derNode(bytes, bitString.start + 1)
  if (rsaKey.tag !== 0x30) throw new Error('公钥格式错误：缺少 RSAPublicKey')

  const modulusNode = derNode(bytes, rsaKey.start)
  const exponentNode = derNode(bytes, modulusNode.next)

  return {
    n: integerToBigInt(bytes, modulusNode),
    e: integerToBigInt(bytes, exponentNode),
  }
}

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n
  let value = base % modulus
  let exp = exponent
  while (exp > 0n) {
    if (exp & 1n) result = (result * value) % modulus
    value = (value * value) % modulus
    exp >>= 1n
  }
  return result
}

function bigIntToBytes(value: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length)
  let rest = value
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(rest & 0xffn)
    rest >>= 8n
  }
  return out
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

/**
 * 用 RSA 公钥加密明文，返回 Base64 密文。
 * @param plaintext 明文（密码）
 * @param publicKey PEM 或裸 Base64 的 X.509 公钥
 */
export function rsaEncryptPKCS1(plaintext: string, publicKey: string): string {
  const { n, e } = parsePublicKey(publicKey)
  const k = Math.ceil(n.toString(16).length / 2)

  const message = new TextEncoder().encode(plaintext)
  if (message.length > k - 11) throw new Error('密码过长，超出 RSA 单块加密长度')

  // EM = 0x00 || 0x02 || PS(非零随机) || 0x00 || M
  const paddingLength = k - 3 - message.length
  const em = new Uint8Array(k)
  em[0] = 0x00
  em[1] = 0x02
  for (let i = 0; i < paddingLength; i++) {
    let byte = 0
    while (byte === 0) byte = Math.floor(Math.random() * 256)
    em[2 + i] = byte
  }
  em[2 + paddingLength] = 0x00
  em.set(message, 3 + paddingLength)

  let block = 0n
  for (let i = 0; i < em.length; i++) block = (block << 8n) | BigInt(em[i])

  const cipher = modPow(block, e, n)
  return bytesToBase64(bigIntToBytes(cipher, k))
}
