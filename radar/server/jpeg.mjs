import jpeg from 'jpeg-js'

export function validImage(value) {
  if (typeof value !== 'string' || !value.startsWith('/9j/')) return false
  try {
    const bytes = Buffer.from(value, 'base64')
    if (bytes.toString('base64') !== value || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false
    jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 32, maxMemoryUsageInMB: 192, tolerantDecoding: false })
    return true
  } catch {
    return false
  }
}
