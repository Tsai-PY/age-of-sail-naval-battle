# 風帆海戰模擬器 — Blocksail Duel

帆船時代 3D 海戰模擬對戰遊戲（WebGL / Three.js + React + TypeScript + iPhone/iPad 原生風格 PWA）。

## 核心特色

1. **Blocksail 風格方塊戰艦與船體破壞（`src/game/voxelShip.ts`）**
   - 雙艦採用 3D 木製方塊（Voxel InstancedMesh）建構：船身、龍骨、砲門、火砲、艦尾燈窗、三桅帆柱、可依風向自動旋轉的桁架與鼓起船帆、桅頂風向旗。
   - **逐塊船體破壞與進水系統**：砲彈命中船體時會擊碎鄰近方塊並噴出旋轉木塊碎片；水線下破損會造成進水（Flooding）、船體傾斜並最終沉沒。

2. **Ocean Community Next Gen 海洋著色器與四點浮力（`src/game/ocean.ts`, `src/game/physics.ts`）**
   - 參考 `Ocean_Community_Next_Gen-master` 的 `Ocean.shader` 與 `Buoyancy.cs`：
     - 6 層方向性 Gerstner 波浪（GPU 頂點著色器與 CPU 浮力取樣完全同步）。
     - 雙層動態波紋法線、波峰白浪泡沫（`_FoamFactor`）、次表面透光（`_Translucency`）、菲涅爾天空反射與太陽高光。
     - 船艏／船艉／左舷／右舷四點海浪浮力取樣，呈現逼真的縱搖、橫搖、受風側傾與進水下沉。
     - 海面洋流漂流粒子，讓玩家能直覺觀察洋流方向與流速。

3. **風力與洋流航海物理（`src/game/physics.ts`）**
   - 真實受風角極線（頂風失速、搶風航行、正橫受風、側順風、正順風）。
   - 4 段船帆配平（收帆 0% / 戰帆 33% / 半帆 66% / 滿帆 100%），戰帆轉向更靈活。
   - 持續性洋流漂移向量疊加，影響船隻對地航速、漂移與接敵路線。

4. **舷側火砲對決與 AI 船長（`src/game/engine.ts`, `src/game/ai.ts`）**
   - 左右舷獨立 5 門火砲依序齊射（含砲口閃光、隨風飄散硝煙、彈道重力與風偏、水柱濺花、Web Audio 合成音效）。
   - 兩種彈藥：**實心鐵彈**（重創船體方塊與進水）與**雙球鏈彈**（撕裂敵艦風帆降速）。
   - 三段 AI 難度（見習水手／資深船長／傳奇提督），AI 遵守相同風力與洋流物理並會主動搶風與搶佔舷側射界。

5. **iPhone / iPad 原生風格 PWA**
   - 完整 `manifest.webmanifest`、iOS `apple-touch-icon`（180×180 不透明 PNG）、`192/512/maskable` 圖示、`sw.js` 離線快取、`100dvh` 與 `env(safe-area-inset-*)` 安全區域適配。

## 啟動方式

```bash
npm install
npm run dev
```

## 操作說明

- **W / S**（或觸控按鈕）：升帆／收帆（0% / 33% / 66% / 100%）
- **A / D**（或觸控左右舵）：左舵／右舵
- **Q / E / 空白鍵**（或觸控齊射鈕）：左舷齊射／右舷齊射／自動齊射
- **1 / 2**：切換實心鐵彈／雙球鏈彈
- **C**：切換視角（跟隨視角／戰術俯視／艦長甲板）
- **滑鼠拖曳／觸控滑動**：旋轉 3D 鏡頭，滾輪縮放
