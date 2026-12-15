export function approvedPng(value, kind) {
  if (typeof value !== 'string' || value.length > 10 * 1024 * 1024) return null
  const bytes = Buffer.from(value, 'base64')
  if (
    bytes.length < 57 ||
    bytes.toString('base64') !== value ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) !== (kind === 'three-view' ? 1536 : 1080) ||
    bytes.readUInt32BE(20) !== (kind === 'three-view' ? 1024 : kind === 'ad' ? 1350 : 1080) ||
    bytes.toString('ascii', bytes.length - 8, bytes.length - 4) !== 'IEND'
  )
    return null
  return bytes
}
