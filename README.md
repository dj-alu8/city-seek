# virtual-map

把真實地理資料重建成可以自由探索的 2.5D 風格化世界。第一張地圖是台北捷運**忠孝新生站四號出口**周邊約 150 公尺，裡面藏著一些等人發現的寶藏。

## 開始

需要 Node 24 與 Python 3.12（只有重新生成地圖時才用到 Python，不需安裝套件）。

```
npm install
npm run dev
```

| 操作 | 電腦 | 手機 |
|---|---|---|
| 移動 | WASD 或方向鍵 | 在畫面左下方拖曳搖桿 |
| 旋轉視角 90° | Q、E | 旋轉鈕 |
| 縮放 | 滾輪 | 雙指 |
| 互動、對話、翻找 | F、空白鍵、Enter | 點提示或對話框 |
| 尋寶筆記本 | N | 點左上角的筆記本 |

時間與畫質在右上角的設定裡。網址參數：`?map=<id>` 選地圖、`?quality=low|medium|high` 選畫質、`?debug=1` 開啟除錯面板，並在 console 提供 `game`。

## 尋寶

在筆記本挑一個任務，照線索走到現場，翻找你認為對的東西。遊戲不會標出答案；卡住時可以逐步打開提示。

- **文字謎題**：依方向、距離、數量與順序推理。
- **照片尋寶**：找出拍照的位置，再轉到相同的視角。
- **連鎖尋寶**：每個地點都藏著下一條線索。

筆記本也收著紀念品、成就與探索地圖。進度自動存在瀏覽器裡，重新整理後會接著玩；清除瀏覽器資料就會消失。

## 指令

| 指令 | 用途 |
|---|---|
| `npm run build` | 型別檢查並輸出 `dist/`，可放在任何子路徑 |
| `npm test` | 引擎單元測試 |
| `npm run test:tools` | Python 工具測試 |
| `npm run test:e2e` | 用本機 Chrome 實際遊玩 production build（先執行 build），截圖存到 `test-results/` |
| `npm run perf` | 量測各畫質的每格時間與 draw calls（先執行 build，量測時不要跑其他工作） |
| `npm run map:taipei` | 重新生成台北地圖；加上 `-- --refresh` 會重新下載 OSM |
| `npm run map:test` | 重新生成測試街區 |
| `npm run quests:taipei` | 由地圖重新產生台北的自動任務，同一個 seed 結果相同 |
| `npm run images:taipei` | 蒐集台北地圖範圍內授權明確的街景照片並輸出覆蓋率報告（約 10 分鐘；加上 `-- --offline` 只用現有資料重新判定） |
| `npm run images:review` | 開啟本機的 Photo Review 頁面，檢查並修正照片 |
| `npm run assets:characters` | 重新產生角色 sprite |

架構見 [ARCHITECTURE.md](ARCHITECTURE.md)，後續規劃見 [ROADMAP.md](ROADMAP.md)。

## 哪些是真的

- **來自 OpenStreetMap**：道路、建築輪廓、已登錄的樓層數、出入口、斑馬線、號誌、已登錄的樹與店家位置。
- **參考照片**：15 棟建築的外牆、開窗、入口與招牌位置，依 Wikimedia Commons 的照片整理並重新繪製。沒拍到的面沿用看得到的面，部分照片年代較早，可能與現況不同。[照片與作者](tools/image-analysis/observations/taipei-demo/README.md)。
- **人工設定**：其他地標的外觀，依據寫在 `maps/taipei-demo/overrides.json` 的 `note`。
- **程序化推測**：其餘建築的立面、顏色、招牌，以及大部分街道物件。這些不代表現場實況。
- **虛構**：店名、招牌文字、NPC、對話、寶藏與任務故事。路名、車站、學校與大樓使用真名。
- **測試資料**：`maps/test-block` 整張都是虛構的，畫面上會標示。

每個外觀欄位都記錄來源（`osm`、`photo`、`manual`、`procedural`）。遊戲只採用照片裡觀察到的外觀，不使用照片畫面，也沒有照片貼圖。

## 街景照片素材庫

`npm run images:taipei` 依地圖範圍與地標名稱搜尋照片，檢查授權與品質，配對 OSM 建築，結果放在 `photo-library/taipei-demo/`。這是離線工具，遊戲不會讀取。最新結果見 [coverage.md](photo-library/taipei-demo/coverage.md)。

| 來源 | 照片授權 | 需要 |
|---|---|---|
| [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) | 每張不同，逐張判定 | 無 |
| [Mapillary](https://www.mapillary.com/terms) | CC BY-SA，另有平台條款 | 環境變數 `MAPILLARY_TOKEN`，沒有就略過並寫進報告 |
| [KartaView](https://kartaview.org/terms) | CC BY-SA 4.0 | 無 |

- 每張照片分別記錄 `allowLocalStorage`、`allowRedistribution`、`allowModification`、`allowAIAnalysis`、`allowGameAsset`，並附依據與義務。授權不明時全部為 `false`，也不會下載。
- 授權允許不等於已核准。只有在 Photo Review 按下「核准為遊戲素材」的照片才會進入 `game-assets.json`。
- CC BY-SA 的照片改作後（例如貼圖或衍生模型）必須以相同授權分享，且都要標示作者。
- 授權只處理著作權，不含照片中人物的肖像權、商標或藝術品的權利。這裡的判定不是法律意見。
- 人工修正存在 `corrections.json`，重新蒐集不會覆寫。照片檔不進 git。

## 部署

`.github/workflows/deploy.yml` 會在 push 到 `main` 時執行測試、建置並發布到 GitHub Pages。使用前需在 GitHub 儲存庫的 Settings → Pages 把來源設為 GitHub Actions。瀏覽器測試需要 GPU，因此只在本機執行。

## 授權

地圖資料 © OpenStreetMap contributors，以 [ODbL](https://www.openstreetmap.org/copyright) 授權。`maps/taipei-demo` 內的生成檔是衍生資料庫，同樣適用 ODbL。
