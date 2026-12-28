# 使用者指南

本指南說明上傳、查詢與 BlueLight 操作。請先依[根目錄 README](../README.zh-TW.md)啟動隔離的 Compose Project。只使用合成或明確允許使用的測試影像與虛構欄位，禁止輸入真實病患資料。

## 1. 開啟系統

瀏覽器開啟 README 中設定的 Web UI，例如 <code>http://127.0.0.1:18482</code>。頁面包含 JPEG 上傳表單及 Study 查詢。上傳必填 Patient Name、Patient ID 和 Study Date；Accession Number 與 Study Description 為選填。

每批最多 10 張 JPEG；單張上限 20 MiB，整批上限 100 MiB。送出前確認測試檔為 JPEG。

## 2. 建立 Study 並上傳

1. 在 Study 歸屬選擇「建立新檢查」。
2. 輸入虛構的 Patient Name、Patient ID 與 Study Date。
3. 選擇一張或多張 JPEG；同一批影像會放入同一個 Series。
4. 按「轉換並傳送至 PACS」，等待結果。
5. 成功結果會列出 Study Instance UID、Series Instance UID 及每張影像的 SOP Instance UID。

## 3. 在既有 Study 下建立 Series

1. 將 Study 歸屬改成「補傳至既有檢查」。
2. 搜尋 Study，或輸入 Study Instance UID 後載入 Series。
3. 確認選中的 Study 及其欄位。
4. 在 Series 下拉選單選「在此檢查下建立新 Series」。
5. 上傳 JPEG。Study UID 保留，Series UID 新建；Series Number 為該 Study 現有最大值加 1。

直接輸入 UID 時，請確認它屬於預期的合成 Study。API 會檢查 Study 是否存在。

## 4. 補傳至既有 Series

1. 載入既有 Study 的 Series。
2. 選擇目標 Series，確認 Series Number 與描述。
3. 上傳 JPEG。Study UID 與 Series UID 保留；新 Instance Number 從該 Series 現有最大值加 1 開始。

系統逐張透過 STOW-RS 儲存。若批次中途失敗，已成功寫入的 Instance 不會自動回滾。請依錯誤訊息中的成功清單，只重試未成功的影像。

## 5. 搜尋 Study

在「查詢影像」至少輸入一個條件：Patient ID、Patient Name、開始日期或結束日期。也可用日期區間搜尋；開始日期不可晚於結束日期。確認結果的虛構欄位及 Study Instance UID，再按「開啟影像」。Viewer 會在新分頁開啟。

若查不到 Study，先確認搜尋值與上傳時相同，並確認瀏覽器使用正確的 Compose Project 與 Port。

## 6. BlueLight Viewer 與影像導覽

- 在 Study 結果按「開啟影像」，或從 README 的 BlueLight 入口搭配 Study UID 開啟。
- 影像導覽範圍是目前選取的 Series。使用上一張／下一張按鈕，或鍵盤方向鍵（←／↑上一張、→／↓下一張）。
- 到首張時上一張會停用；到末張時下一張會停用。按鈕不循環，也不會跨 Series。
- 分頁器依 Instance Number 排序並顯示位置，例如 <code>2 / 3</code>。

**Series UID、Series Number 與畫面順序不同：** Series Instance UID 是唯一識別值；Series Number 是 DICOM 數字欄位；BlueLight Series 區塊的畫面順序不保證等同 Series Number。

## 7. 查看 DICOM Tags

1. 在 Viewer 選取一張影像。
2. 點擊工具列的 Markup（標記／報告）圖示。
3. 在 Table 選單選擇 <code>DICOMTags</code>。
4. 查看 <code>StudyInstanceUID</code>、<code>SeriesInstanceUID</code>、<code>SeriesNumber</code>、<code>SOPInstanceUID</code>、<code>InstanceNumber</code> 等欄位。

若表格未顯示，先確認影像已載入、Markup 已開啟，且 Table 選單不是 <code>None</code>。

## 8. 常見問題

| 狀況 | 處理方式 |
| --- | --- |
| 頁面無法開啟或 Port 已使用 | 查看環境檔中的 <code>FRONTEND_PORT</code>、<code>RACCOON_PORT</code>，改用未占用 Port；以相同 Project 和環境檔重建服務。 |
| 服務未變成 healthy | 使用相同 Project、環境檔和兩個 Compose 檔執行 <code>docker compose ... ps</code>，再查看 <code>logs --tail=100 mongodb raccoon api frontend</code>。 |
| 上傳部分成功 | 查看回應中的成功清單，不要重傳成功影像；確認服務正常後只選取失敗影像。 |
| Study 搜尋失敗 | 確認 Patient ID／姓名／日期；容器內 API 到 Raccoon 使用 <code>http://raccoon:8081</code>，不要改成瀏覽器 Port 或 <code>host.docker.internal</code>。 |
| Viewer 靜態頁開啟但影像未載入 | Viewer 在瀏覽器直接向 Raccoon 查 QIDO-RS 並取 WADO-RS；確認瀏覽器可連線到設定的 Raccoon loopback Port，且沒有與容器內 <code>raccoon:8081</code> 混用。 |
| JPEG 被拒絕 | 確認檔案格式、單張 20 MiB 上限、每批 10 張上限及每批 100 MiB 上限。 |

## 9. 停止與資料保留

<code>docker compose stop</code> 暫停服務；<code>docker compose down</code> 移除此 Project 的容器與 Network，但不刪除 Named Volumes。<code>down -v</code> 會永久刪除此 Project 的 MongoDB 與 DICOM Volumes。執行前請再次確認 Compose Project 名稱及資料保留需求。
