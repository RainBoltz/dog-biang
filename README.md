# 狗勾ㄅㄧㄤˋㄅㄧㄤˋ

手機橫向玩的 3D 第一人稱網頁小遊戲。你是狗的主人，在房子和院子裡找狗，對著手機喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」，畫面裡、12 m 內的狗就會昏迷。一局 8 隻狗、3 分鐘，其中 2 隻會裝昏迷。

- 線上版：推到 `main` 之後會發佈在 <https://rainboltz.github.io/dog-biang/>（設定方式見[發佈](#發佈)）
- 技術：Three.js + TypeScript + Vite，純靜態網站，沒有後端
- 完整規則和目前狀態：[design/SPEC.md](design/SPEC.md)

## 怎麼玩

| 操作 | 手機 | 電腦 |
|---|---|---|
| 移動 | 左半邊按住滑動（浮動搖桿） | W A S D／方向鍵 |
| 瞄準 | 右半邊滑動 | Q／E 轉身 |
| 開槍 | 喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」，或按右下角的按鈕 | 空白鍵 |

- 不用對準：狗的身體在畫面內、12 m 內、中間沒有牆就算命中，一次可以喊倒好幾隻。
- 每隻真昏迷 +100，一隻都沒喊中 −5，8 隻全倒提早結束，剩下每秒 +2。
- 看到同伴倒下的狗會嚇得亂跑 5 秒。
- 裝昏迷的狗每隔幾秒會睜眼偷看。你一轉身或走遠，牠就溜了。要再喊一次才算。

網址參數：

| 參數 | 效果 |
|---|---|
| （不加） | 美術版場景和狗，13 個活動點隨機抽 8 個 |
| `?art=1` | 這一局一定有曬太陽、聽音樂、躲貓貓的狗，檢查美術用 |
| `?art=0` | 退回方塊場景和方塊狗 |

另外有一頁「狗狗展示間」：開 `gallery.html` 可以一次看所有角色的造型和每一個動作（活動、走路、逃跑、昏迷、裝昏迷偷看、偷溜…），拖曳旋轉、滾輪縮放。調整狗的造型或動作時用這一頁看最快。

## 開發

需要 Node.js 22 以上。

```bash
npm install
npm run dev        # 開發伺服器，手機同網段可以連
npm run build      # 型別檢查 + 建置到 dist/
npm run preview    # 預覽 dist/
```

麥克風只能在 `https://` 或 `localhost` 使用。用手機連開發伺服器測麥克風時，要走 HTTPS（例如 `vite --host` 再用支援 HTTPS 的通道轉出去），不然只能用按鈕玩。

### 測試

```bash
npm run test:detector   # 喊聲偵測，不需要瀏覽器
npm run build && npm test   # 再加上瀏覽器驗收測試
```

瀏覽器測試需要一個 Chromium：

```bash
CHROME_PATH=/path/to/chrome npm test      # 用現成的 Chrome
npx playwright-core install chromium      # 或是裝一個
```

- `tests/detector.mjs`：用合成的音量曲線測喊聲偵測（兩聲間隔 0.135–0.8 秒才開槍、單一段聲音不開槍、冷卻、校正三次）。
- `tests/smoke.mjs`：照驗收清單在無頭瀏覽器裡實際玩一遍（命中規則、裝昏迷、目擊逃竄、計分、觸控、直向暫停、碰撞、`?art=0`／`?art=1`、狗的模型和表情）。

## 調整數值

所有可調的數值都在 [`public/params.json`](public/params.json)，改完重新整理就生效，不用重新建置。型別和預設值在 [`src/config.ts`](src/config.ts)。常用的：

| 參數 | 預設 | 說明 |
|---|---|---|
| `match_length_s` | 180 | 一局幾秒 |
| `dog_count`／`fake_count` | 8／2 | 狗的數量／會裝昏迷的數量 |
| `max_same_role_per_match` | 2 | 同一種角色（活動）最多幾隻 |
| `hit_distance_m` | 12 | 命中距離 |
| `shout_double_min_gap_s`／`max` | 0.15／0.8 | 兩聲的間隔 |
| `shout_cooldown_s` | 0.6 | 開槍冷卻（喊聲、按鈕、空白鍵共用） |
| `panic_duration_s` | 5 | 目擊同伴倒下後逃竄幾秒 |
| `fake_peek_interval_s` | [3, 6] | 裝昏迷的狗多久偷看一次 |
| `fake_min_down_s` | 1.2 | 裝昏迷至少躺多久才會爬走（0＝條件成立立刻爬走） |
| `dog_flee_on_sight` | false | 狗看到玩家就逃。還沒決定要不要用，預設關 |
| `art_light_scale` | 1.6 | 美術場景的燈光倍率（1＝先前線上版的亮度） |
| `merge_scene_meshes` | true | 合併場景網格，減少手機的 draw call |
| `emotes` | true | 狗頭上的提示符號和對話泡泡 |
| `hit_effects` | true | 喊出去的衝擊波 |

## 發佈

`.github/workflows/pages.yml` 會在每次推到 `main` 時建置並發佈到 GitHub Pages。

第一次要先開啟（只需要做一次）：

1. 到 repo 的 **Settings → Pages**。
2. **Build and deployment → Source** 選 **GitHub Actions**。
3. 推到 `main`，或到 **Actions → Deploy to GitHub Pages → Run workflow** 手動跑一次。

`vite.config.ts` 的 `base` 是 `./`，所以放在任何子路徑都能跑。

## 程式結構

```
index.html            畫面、開始、校正、結算、直向提示
gallery.html          狗狗展示間：看所有角色和動作
public/
  params.json         可調數值
  models/             場景 house_scene.glb（狗不用模型檔，是程式產生的）
  sfx/                音效
src/
  main.ts             輸入、回合、命中、分數、HUD、聲音和畫面提示、直向暫停
  world.ts            方塊場景（?art=0）、活動點、躲藏點、碰撞
  dog.ts              狗的狀態、移動、目擊同伴倒下、裝昏迷
  art_preview.ts      載入美術場景、重建碰撞、把狗接進遊戲、依狀態切換動作和表情
  dog_model.ts        用程式產生的低面數狗：身體、毛色、打扮、道具
  dog_clips.ts        用程式產生的所有狗動作（姿勢函式取樣成 clip）
  gallery.ts          狗狗展示間
  fx.ts               狗頭上的符號和對話泡泡
  shout_detector.js   麥克風喊聲偵測
  sounds.ts           音效播放
  config.ts           參數型別和預設值
tests/                自動測試
design/SPEC.md        規則、驗收清單、還沒做完的事
```

### 除錯

在瀏覽器的 console：

```js
__game.dogs                      // 每隻狗的狀態
__game.fire()                    // 開一槍
__game.setView(x, z, yaw, pitch) // 把玩家放到某個位置
__game.pause(); __game.advance(2)// 停住時鐘，手動往前走 2 秒
__artClips()                     // 每隻狗正在播的動作、毛色、打扮、倒下的樣子
__artColliders                   // 美術場景的碰撞盒
```
