export function demoProducts(category) {
  const stall = category === '小店／市集工具'
  return [
    {
      key: 'primary',
      name: stall ? '薄桌沿可換牌夾' : '窄版理線座',
      use: stall ? '半桌攤商 · 換促銷牌時保留桌面' : '小桌面工作者 · 一手取放線材',
      taiwan: '既有替代品需要多佔一段桌面，狹窄空間仍有待驗證的切入點。',
      making: '現成機構夾與小量委外外殼。',
    },
    {
      key: 'secondary',
      name: stall ? '低位防倒樣品架' : '可拆桌邊收納盒',
      use: stall ? '飾品攤商 · 翻看樣品時維持穩定' : '桌面工作者 · 收納經常取用的小物',
      taiwan: '示例回饋中，既有開放式擺放有碰倒的問題。',
      making: '委外裁切及使用現成止滑墊。',
    },
    {
      key: 'similar',
      name: stall ? '門邊可換營業牌夾' : '床邊理線座',
      use: stall ? '小店店員 · 隨班別切換營業牌' : '臥室使用者 · 夜間取用充電線',
      taiwan: '安裝位置及使用者與相近的題目可能有差異。',
      making: '可沿用現成夾具，安裝位置待確認。',
      pending: '補同一用途的海外購買紀錄。',
      similarTo: 'primary',
    },
    {
      key: 'app-sign',
      name: '需連手機的展示燈',
      use: '短期展示 · 切換文字',
      taiwan: '使用情境與替代品待補。',
      making: '示例產品須使用手機 App。',
      pending: '查找可以獨立操作的實體配置。',
      exclusion: 'requires-phone-app',
    },
  ]
}
