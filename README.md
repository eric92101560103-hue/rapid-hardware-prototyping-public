# 海外產品雷達

用本機工作區管理小型硬體選品、研究證據、關卡審核與廣告素材。狀態中心追蹤 G0 至 G4，後續需求測試、打樣與小量上市的決策依據見流程文件。

公開版內附虛構的首批線索。G4 的金額與數量上限是示例值，使用前請依資源調整 [關卡設定](radar/server/gates.mjs)。

## 從示例開始

安裝 Node.js 24 或更新版本與 pnpm，從專案根目錄執行以下指令。

```powershell
cd radar
pnpm install --frozen-lockfile
pnpm dev
```

開啟 <http://127.0.0.1:4173/>。示例選品使用模擬資料。正式研究使用獨立的本機資料庫，啟動方式與測試指令見 [Radar 操作說明](radar/README.md)。

## 選品與維護

- [漏斗與各關卡判準](02-海外選品漏斗與流程圖-v0.1.md)
- [選品用語、列印範圍與預購判準](GLOSSARY.md)
- [台灣上市審核規則](01-台灣上市審核規則-v0.1.md)
- [本機資料與安全回報](SECURITY.md)

介面沿用 Shadcn Admin 的元件，授權聲明見 [radar/LICENSE](radar/LICENSE)。
