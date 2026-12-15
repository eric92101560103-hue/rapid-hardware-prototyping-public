import { validImage } from './jpeg.mjs'
import { RadarError } from './domain.mjs'

export function createAdBackgrounds({
  apiKey = process.env.OPENAI_API_KEY,
  model = process.env.RADAR_IMAGE_MODEL || 'gpt-image-2.5-flare',
  fetchImage = fetch,
} = {}) {
  return {
    enabled: Boolean(apiKey),
    async generate(input) {
      const scene = typeof input?.scene === 'string' ? input.scene.trim() : ''
      if (!scene || scene.length > 300) throw new RadarError(400, '請輸入 1 至 300 字的背景描述。')
      if (!apiKey) throw new RadarError(503, '尚未設定 OpenAI 圖片生成。')

      try {
        const response = await fetchImage('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model, size: '1536x1024', quality: 'medium', output_format: 'jpeg',
            prompt: [
              'Create a photorealistic landscape background plate for compositing an existing product.',
              'Leave the center clear and reserve a neutral surface or empty visual space for the cutout.',
              'Show the surroundings only. No featured product, people, hands, text, logos, or labels.',
              `Surroundings description: ${scene}`,
            ].join('\n'),
          }),
          signal: AbortSignal.timeout(120_000),
        })
        if (response.status === 429) throw new RadarError(429, '圖片生成目前受速率或額度限制，請確認 API 帳戶後再試。')
        if (!response.ok) throw new RadarError(502, '圖片服務拒絕請求，請確認模型存取權與 API 設定。')
        const result = await response.json()
        const image = result.data?.[0]?.b64_json
        if (!validImage(image)) throw new Error('Missing JPEG')
        return { image, model: result.model || model }
      } catch (error) {
        if (error instanceof RadarError) throw error
        if (error.name === 'TimeoutError') throw new RadarError(504, '背景生成逾時，請稍後再試。')
        throw new RadarError(502, '沒有收到可用背景，請稍後再試。')
      }
    },
  }
}
