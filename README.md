# 狗勾ㄅㄧㄤˋㄅㄧㄤˋ

手機橫向玩的 3D 第一人稱網頁小遊戲。你是狗的主人，在房子和院子裡找狗，比出手指槍、把準心對著狗，對著手機喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」，牠就會昏迷。一局 20 隻狗、3 分鐘，其中 5 隻會裝昏迷。

- 線上版：推到 `main` 之後會發佈在 <https://rainboltz.github.io/dog-biang/>（設定方式見[發佈](#發佈)）
- 技術：Three.js + TypeScript + Vite，純靜態網站，沒有後端
- 完整規則和目前狀態：[design/SPEC.md](design/SPEC.md)

## 怎麼玩

| 操作 | 手機 | 電腦 |
|---|---|---|
| 移動 | 左半邊按住滑動（浮動搖桿） | W A S D／方向鍵 |
| 瞄準 | 右半邊滑動 | Q／E 轉身 |
| 開槍 | 喊兩聲「ㄅㄧㄤˋㄅㄧㄤˋ」，或按右下角的按鈕 | 空白鍵 |

- 要對準：畫面中央有準心，一槍只打準心對到的那一隻。距離 12 m 內、看得到牠的肚子或頭才算；牆和家具會擋住，窗戶和門口看得穿。準心對到狗會變色。
- 有一點瞄準輔助：準心離狗 0.42 m 以內，或偏不到 3 度，都算對到（手機上用拇指瞄準不用那麼準）。
- 每隻真昏迷 +100，沒打中 −5，20 隻全倒提早結束，剩下每秒 +2。
- 看到同伴倒下的狗會嚇得亂跑 5 秒。
- 裝昏迷的狗每隔幾秒會睜眼偷看。你一轉身或走遠，牠就溜了。要再喊一次才算。
- 躲貓貓的狗縮在簾子後面時打不到，要等牠探頭，或繞到簾子後面。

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
- `tests/smoke.mjs`：照驗收清單在無頭瀏覽器裡實際玩一遍（準心命中規則、裝昏迷、目擊逃竄、狗會不會繞牆走門、計分、觸控、直向暫停、場景碰撞、狗的模型和表情、draw call）。

## 調整數值

所有可調的數值都在 [`public/params.json`](public/params.json)，改完重新整理就生效，不用重新建置。型別和預設值在 [`src/config.ts`](src/config.ts)。常用的：

| 參數 | 預設 | 說明 |
|---|---|---|
| `match_length_s` | 180 | 一局幾秒 |
| `dog_count`／`fake_count` | 20／5 | 狗的數量／會裝昏迷的數量（活動點一共 26 個） |
| `max_same_role_per_match` | 3 | 同一種角色（活動）最多幾隻 |
| `hit_distance_m` | 12 | 命中距離 |
| `aim_radius_m` | 0.42 | 準心離狗多近算對到（公尺） |
| `aim_assist_deg` | 3 | 遠距離的瞄準輔助：準心偏幾度以內算對到 |
| `shout_double_min_gap_s`／`max` | 0.15／0.8 | 兩聲的間隔 |
| `shout_cooldown_s` | 0.6 | 開槍冷卻（喊聲、按鈕、空白鍵共用） |
| `panic_duration_s` | 5 | 目擊同伴倒下後逃竄幾秒 |
| `fake_peek_interval_s` | [3, 6] | 裝昏迷的狗多久偷看一次 |
| `fake_min_down_s` | 1.2 | 裝昏迷至少躺多久才會爬走（0＝條件成立立刻爬走） |
| `dog_flee_on_sight` | false | 狗看到玩家就逃。還沒決定要不要用，預設關 |
| `hand` | true | 畫面右下的手指槍 |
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
index.html            畫面、準心、開始、校正、結算、直向提示
gallery.html          狗狗展示間：看所有角色和動作
public/
  params.json         可調數值
  sfx/                音效
src/
  main.ts             輸入、回合、準心命中、分數、HUD、聲音和畫面提示、直向暫停
  world.ts            燈光、碰撞、視線判定
  house.ts            房子和院子的配置：牆、門窗、家具擺哪裡、活動點、躲藏點
  scene_items.ts      每一件家具和院子裡的東西怎麼畫（含碰撞盒）
  scene_kit.ts        畫場景用的工具：方塊、圓柱、球，收集成一個網格
  nav.ts              狗的尋路（繞牆、走門）
  dog.ts              狗的狀態、移動、目擊同伴倒下、裝昏迷
  dog_view.ts         把狗的模型接進遊戲，依狀態切換動作和表情
  dog_model.ts        用程式產生的低面數狗：身體、毛色、打扮、道具
  dog_clips.ts        用程式產生的所有狗動作（姿勢函式取樣成 clip）
  hand.ts             第一人稱的手指槍和開槍動畫
  lowpoly.ts          低面數幾何的共用工具
  gallery.ts          狗狗展示間
  fx.ts               狗頭上的符號和對話泡泡
  shout_detector.js   麥克風喊聲偵測
  sounds.ts           音效播放
  config.ts           參數型別和預設值
tests/                自動測試
design/SPEC.md        規則、驗收清單、還沒做完的事
```

場景、狗、手全部是程式產生的低面數幾何，不下載任何模型或貼圖。

### 除錯

在瀏覽器的 console：

```js
__game.dogs                      // 每隻狗的狀態
__game.fire()                    // 開一槍
__game.aimed                     // 現在開槍會打中哪一隻（id 或 null）
__game.setView(x, z, yaw, pitch) // 把玩家放到某個位置
__game.aimAt(__game.dogObjs[0], x, z) // 站在 (x, z) 把準心對準一隻狗
__game.viewFrom([0, 46, 0.01], [0, 0, 0], 40, false) // 掀開屋頂從正上方看；不給參數就回到玩家的眼睛
__game.pause(); __game.advance(2)// 停住時鐘，手動往前走 2 秒
__game.world.colliders           // 場景的碰撞盒
__artClips()                     // 每隻狗正在播的動作、毛色、打扮、倒下的樣子
```
