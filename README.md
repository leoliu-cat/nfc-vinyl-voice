# Memori NFC 錄音

同一個 NFC 網址可播放、上傳、刪除錄音與更改 Spotify 曲目。Angular 前端使用 `audio.sharememori.com`，Worker API 使用 `api.sharememori.com`。Worker 以每張卡登記的 SHA-256 雜湊驗證網址中的 `sig`，錄音與曲目仍依 `card_id` 分開儲存。

## 首次部署

1. 在原本存放曲目資料的 Neon 資料庫，依序執行 `db/001-nfc-cards.sql`、`db/002-import-legacy-cards.sql`。匯入檔涵蓋原 Excel 中的 1,000 張卡。重跑時會核對原有登記，遇到不同憑證會中止。
2. 在 Cloudflare 確認 `api.sharememori.com` 綁定的 Worker 名稱、原有的私有 R2 bucket 及 `NEON_DATABASE_URL` secret。讓 `wrangler.api.toml` 與該 Worker 的既有設定一致，再將這版發佈至同一個 Worker。
3. 使用 Node.js 22 執行 `npm ci`、`npm run build`，前端部署仍使用既有 Git 流程。協調前端與 API 同時切換。舊前端沒有傳送憑證，因此在新版 API 生效後需要重新載入頁面。
4. 驗證正式網域上的 NFC 連結與 API。確認舊的音檔 API 位址也都已套用驗證。

## 第 1001 張起

在專案目錄執行 `node scripts/provision-cards.mjs 1001 100 private-batch-1001`，即可準備 100 張卡。

- 先在 Neon 執行輸出的 `register.sql`。若卡號已存在，這批 INSERT 會失敗。請先確認該批是否已登記，再使用配對的網址。
- 用同一次產生的 `nfc-urls.csv` 寫入 NFC。CSV 含有完整操作憑證，請私下保管並與寫卡供應商安全交換。
- 驗收時，用兩支手機測試同一卡的錄音與曲目，並確認 Worker 拒絕缺少憑證、憑證錯誤或使用另一張卡憑證的 API 請求。

既有 1,000 張卡的簽名由舊前端曾公開的金鑰產生，仍可被推算。新卡的簽名由密碼學安全亂數產生。持有任一張卡完整連結的人，都能使用該張卡。
