# 架構

virtual-map 把真實地理資料重建成可探索的 2.5D 風格化世界。整個專案分成兩半，**只透過 map package 溝通**：

```
OSM ──▶ tools/map-generator ──▶ maps/<id>/ ──▶ src/（引擎，瀏覽器執行）
線上照片 ─▶ tools/street-images ─▶ photo-library/<id>/（本地素材庫，人工審核）
照片 ─▶ tools/image-analysis ─▶ photo-analysis.json ─┘（生成器讀取）
人工 ─▶ overrides.json / events.json / quests.json ──┘（只讀，絕不覆寫）
maps/<id>/ ─▶ tools/quests ─▶ quests.generated.json ─┘（由地圖自動出題）
```

- 生成器是離線的 Python 工具，只用標準函式庫。它不知道畫面怎麼畫。
- 引擎是 TypeScript + Three.js。它不知道任何城市、經緯度、建築或劇情；`tests/engine-is-generic.test.ts` 會掃描 `src/` 保證這點。
- 執行時不呼叫 AI 或地圖 API，所有檔案都是靜態的。

## 座標與單位

公尺。`x` 向東、`z` 向南、`y` 向上，原點是地圖中心（切平面投影）。多邊形不重複首點，面積為正；邊 a→b 的外側法線是 `(dz, -dx)`。角度 `rot` 是繞 +y 旋轉，模型正面為 +z。

## Map package

| 檔案 | 產生者 | 內容 |
|---|---|---|
| `source.json` | 人工 | 生成參數：中心、半徑、seed、出生點 |
| `metadata.json` | 生成器 | schema 版本、`dataKind: real \| test`、授權、OSM 時間、統計 |
| `roads.geojson` | 生成器 | `kind`: road / path / wall / marking / area |
| `buildings.geojson` | 生成器 | 輪廓、樓層、高度、沿街面、騎樓內縮後的一樓輪廓 |
| `appearance.json` | 生成器 | 每棟建築合併後的外觀 |
| `objects.json` | 生成器 | 街道物件、碰撞半徑、車流路線 |
| `overrides.json` | 人工 | 地標外觀、物件增刪、補充地面區域 |
| `events.json` | 人工 | NPC、可互動點、地圖轉場；`quests` 列出要載入的任務檔 |
| `quests.json` | 人工 | 尋寶任務、紀念品、成就、地標（選用） |
| `quests.generated.json` | 任務生成器 | 自動產生的任務（選用） |
| `images.json` | 人工 | 照片搜尋詞、建築別名、磁偏角（選用，遊戲不讀取） |
| `photo-analysis.json` | 影像分析（選用） | 照片得到的外觀 |

GeoJSON 的座標是本地公尺，不是經緯度（`crs` 有註明），這樣引擎不需要投影。

### 資料來源標記

外觀、樓層與高度都存成 `{ value, source, note? }`，`source` 是 `osm | photo | manual | procedural`，優先序為 **manual > photo > osm > procedural**。重新生成會重算所有生成檔；`overrides.json` 與 `events.json` 只在不存在時建立空白檔，之後不再寫入。

### 決定性

亂數都由 `sha256(map seed | 物件 ID | 用途)` 產生，不依賴處理順序。同樣的輸入會得到逐位元相同的 package；引擎端的細節變化也只由建築 ID 推導。

## 生成流程（`tools/map-generator/`）

1. `fetch_osm.py`：多個 Overpass 端點 → OSM 官方 API，指數退避並快取。全部失敗就以代碼 2 結束，不會用假資料代替。
2. `buildings.py`：排除地下結構、以 `building:part` 取代外框、推算高度、判斷沿街面、產生騎樓。
3. `roads.py`：路寬、斑馬線、停止線、車道線、機車停等區、車流路線。標線在路口內會中斷。
4. `appearance.py`：建築類型、色彩、開窗、店面與合併順序。
5. `objects.py`：先放 OSM 已知物件，再程序化補齊；不可擋住建築、車道、步道與斑馬線。
6. `package.py`：組裝並驗證。以 flood fill 確認出生點能走到主要區域，且每個 NPC 與互動點都走得到。

## 影像分析（`tools/image-analysis/`）

照片 manifest（位置、方位角或 building ID）→ provider → 符合 `schema.json` 的結構化 JSON → matcher 對應建築 → `photo-analysis.json`。目前只有讀取現成 JSON 的 provider；之後的 AI provider 實作同一介面即可。

台北地圖的觀察紀錄與照片來源在 `observations/taipei-demo/`。每個欄位的 `note` 會寫入照片代號、作者與授權。

### 立面資料

外觀裡的 `facade` 描述整棟或單一面的開窗、壁柱、樓板線、樓層分段與架空柱列；`parts` 描述單一構件：`panel`、`canopy`、`tower`、`blade`。型別在 `src/world/facade.ts`，窗型畫在 `src/renderer/windows.ts`。位置一律從街上看、由左往右算。雨遮柱與柱列的位置由網格與碰撞共用同一個函式，因此看到的柱子一定擋得住人。

## 街景照片蒐集（`tools/street-images/`）

離線工具，不修改 map package，也不被引擎讀取。流程是 provider 搜尋 → `licenses.py` 判定授權 → `subjects.py` 判斷題材 → 下載 → `quality.py` 檢查品質與重複 → `match.py` 配對建築 → `library.py` 寫出素材庫 → `coverage.py` 報告。

- **新增來源**：繼承 `providers/base.py` 的 `ImageProvider`，實作 `near(area)` 與 `named(query)`，回傳 `photo()` 紀錄，登記到 `PROVIDERS`，並在 `licenses.py` 加入平台條款的依據。下載只允許 provider 宣告的 `hosts`。
- **授權**：`licenses.py` 是唯一的判定處，採白名單。名稱與網址不一致、標記有疑義或不認得時，五個旗標都是 `false`。
- **配對**：每個結果都有方法與信心值，0.5 以上才計入覆蓋率。地標名稱優先；有方向時沿視線找第一棟建築；只是距離近則列為候選，不計入。
- **工具結果與人工決定分開**：`library.json` 每次重寫，`corrections.json` 只由人工審核寫入，合併發生在讀取時。
- **交接**：`manifest.json` 就是 `tools/image-analysis` 的輸入格式，只含可用且允許 AI 分析的照片。
- **Photo Review**（`review.py`）：只監聽 127.0.0.1，檢查 Host 與 Origin；第三方文字一律以純文字顯示。

## 引擎（`src/`）

| 目錄 | 責任 |
|---|---|
| `core/` | 遊戲迴圈、輸入、畫質設定、決定性亂數 |
| `world/` | package 型別與載入、地面、建築、街道物件、chunk |
| `renderer/` | WebGL 設定、材質、atlas、後製 |
| `camera/` | 正交攝影機、跟隨、縮放、90° 旋轉、遮擋偵測 |
| `character/` | 玩家控制、8 方向 sprite |
| `collision/` | 網格索引、圓對多邊形、沿牆滑動 |
| `interaction/` | 互動點、對話、轉場 |
| `semantic/` | 語意世界模型與空間查詢 |
| `quest/` | 尋寶任務、線索驗證、自動出題、探索進度、存檔 |
| `environment/` | 日夜、光線、霧 |
| `entities/` | NPC、車流、寶箱動畫 |
| `ui/` | HUD、小地圖、搖桿、設定、筆記本 |
| `debug/` | 除錯面板，只有 `?debug=1` 才下載 |

### 語意世界（`semantic/`）

`understand(map)` 把 map package 裡的建築、店面、街道物件與道路轉成同一種 `Entity`：ID、類型、位置、旋轉、顏色、標籤、邊界框、可否互動、是否地標、所屬建築。它只讀資料，不碰畫面，因此單元測試、任務工具與遊戲用的是同一份結果。

`SpatialQuery` 回答空間問題：

| 方法 | 用途 |
|---|---|
| `near`、`nearest` | 附近的物件、最近的指定類型 |
| `relation` | 兩點的距離、方位角與八方位 |
| `between` | 兩個地標之間的物件 |
| `along` | 沿著一條路線的物件順序與左右側 |
| `reachable`、`approach` | 位置能否從出生點走到、物件旁可以站的位置 |

可行走區域從出生點以 flood fill 算出，使用與玩家相同的碰撞資料。

### 尋寶任務（`quest/`）

任務全部寫在 JSON，遊戲邏輯不含任何任務內容。每個任務有一到多個階段，階段分兩種：

```jsonc
{ // 搜尋：找到 target。where 把線索說的每件事寫成可檢查的條件
  "clue": "…", "hints": ["…"], "found": ["…"], "target": "<entity id>",
  "where": [{ "is": "nth", "along": "<road id>", "from": "<entity id>", "toward": "east", "n": 3, "width": 9 }]
}
{ // 照片：站在同一個位置，並轉到同一個視角
  "clue": "…", "hints": ["…"], "found": ["…"],
  "photo": { "x": 0, "z": 0, "quarter": 2, "hour": 15.5, "span": 11 }
}
```

- **條件**：`distance`、`direction`、`nearest`、`nth`、`between`、`beside`。
- **驗證**：`problemsOf` 檢查條件全部成立、答案只有一個、走得到且可以互動。單元測試會驗證 `quests.json` 與生成的任務，線索與場景不符就會失敗。
- **照片**不是圖檔，而是用當下的場景即時拍攝，因此不會拍到不存在的東西。
- **隱藏答案**：同類物件都能翻找，畫面不會標示哪一個才是答案。
- **自動出題**（`generate.ts`）：選走得到的目標 → 找周圍的參照物 → 組合條件直到答案唯一 → 驗證 → 寫成繁體中文線索。同一個 seed 得到相同結果。
- **改寫線索**：`polish` 接受實作 `ClueRewriter` 的物件，日後可接 LLM。改寫只影響文字，條件與答案不變；目前沒有任何實作，執行時也不呼叫 AI。
- **存檔**（`save.ts`）：每張地圖各存一份在 LocalStorage，包含任務、收藏、地標、探索區域、位置與時間。讀到損壞或舊版的資料時只保留合理的部分。

### 渲染重點

- **建築**：每 60 m chunk 合併成一個本體 mesh 與一個細節 mesh（遠處或低畫質時不畫細節），全部共用一套 shader 與一張執行時繪製的 atlas。
- **遮擋**：每棟建築的透明度存在一張小 DataTexture，中、高畫質用 alpha-to-coverage，低畫質沒有多重取樣而改用 dither。因此不必拆開 mesh，也沒有透明排序問題。
- **街道物件**：每種物件一個 InstancedMesh。
- **地面**：平面圖層依 `renderOrder` 疊放，不靠高度差避免閃爍。
- **陰影**：只在光源移動或畫面範圍改變時更新；角色使用 blob 陰影。
- **畫布不透明**：任何圖層都不可降低畫布的 alpha，否則網頁底色會透進畫面。自訂混合模式必須保留目的端 alpha，e2e 會檢查。
- **畫質**：低、中、高三段。桌機預設高，手機依 CPU 核心數預設中或低。

### 流暢度

- **三個材質、同一套 shader**：單一 mesh、instanced、帶個別顏色的 instanced 各用一個材質。共用一個材質時，three.js 每次切換種類都要重新查找 program。
- **頂點格式**：`MeshBuilder` 直接寫入 typed array，每個頂點 40 bytes。新增屬性時先考慮能否放進現有欄位。
- **shader 編譯**：載入畫面消失前以 `compileAsync` 完成，避免第一格卡住。
- **自動解析度**（`core/Governor.ts`）：GPU 跟不上時分段降到最低 60 %，穩定後試著調回。若降低沒有幫助（例如省電模式鎖 30 fps）或瓶頸在 JavaScript，就維持原解析度。

**為什麼沒有 WASM**：在 CPU 降速 4 倍的手機模擬中，每格 JavaScript 約 2 ms，其中最重的自有運算（點在多邊形內判定）約 0.14 ms，其餘大多是 three.js 與 WebGL 呼叫，WASM 一樣得經過 JavaScript 才能呼叫。等到有大量 NPC 尋路、物理模擬，或在執行時生成大範圍地圖時再評估，並先以 profiler 確認瓶頸在運算。

### 角色圖

`assets/characters/sheet.json` 描述每張 sprite sheet 的格子、方向與動作。換圖時只要遵守同一格式，不必改程式。

### 除錯

網址加上 `?debug=1` 會把遊戲物件放在 `window.game`，供 e2e（`tests/e2e.mjs`）與效能量測（`tests/perf.mjs`）讀取狀態。

畫面上方的「除錯」可以顯示物件 ID、藏寶位置、互動範圍、可行走區域與任務相關物件，也能重新生成任務或重置進度。重新生成只影響當次遊玩，不會改寫檔案。

### 新增地圖

寫一份 `maps/<id>/source.json`，執行 `python tools/map-generator/cli.py --config maps/<id>/source.json`，再用 `?map=<id>` 開啟。不需要改引擎。

### 新增任務

1. 手寫：在 `maps/<id>/quests.json` 加入任務。物件 ID 可用 `?debug=1` 的「物件 ID」查看。
2. 自動：執行 `node tools/quests/generate.mjs --map <id> --seed <n> --count <n>`，加上 `--dry` 只預覽。獎勵取自 `pool: true` 的紀念品。
3. 把檔名列在 `events.json` 的 `quests`，再執行 `npm test`。
