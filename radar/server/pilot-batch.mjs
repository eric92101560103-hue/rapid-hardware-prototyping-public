// Fictional examples for exercising the initial review without calling any provider.
const examples = [
  ['clip', '示例紙張定位夾', '讓紙張在描圖時維持對齊。'],
  ['tray', '示例拼圖托盤', '分隔不同形狀的拼圖零件。'],
  ['stand', '示例書籤架', '收納並展示書籤。'],
  ['dial', '示例刻度環', '用旋轉刻度記下目前的進度。'],
  ['holder', '示例印章座', '將印章直立固定於工作台。'],
]

function source(name, query, note, url = null) {
  return {
    name, query, note, url,
    state: url ? 'found' : 'unsearched',
    checkedAt: '2025-03-31T08:00:00.000Z',
  }
}

export const pilotBatch = {
  id: 'sample-campaigns',
  window: ['2025-01-01', '2025-03-31'],
  exclusions: [],
  items: examples.map(([id, name, use]) => ({
    id, name, use,
    category: '桌面工具',
    why: '假設小桌面使用者願意為節省操作時間付費。',
    opportunity: '邀請使用者比較現有工具的操作時間與所需空間。',
    making: '先量測最大零件，再評估列印配置。',
    gap: '示例資料。待補實際交易證據及核心零件尺寸。',
    sources: [
      source('Kickstarter', name, '虛構的示例募資頁。', 'https://example.org/projects/demo/' + id),
      source('海外零售', name, '待查驗證買家或交易紀錄。'),
      source('台灣通路', name, '待查本地替代方案。'),
    ],
  })),
}
