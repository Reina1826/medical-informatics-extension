# JPEG-to-DICOM PACS API

Node.js API 接收 JPEG 與檢查 metadata，使用 DCMTK 轉成 DICOM，透過 STOW-RS 儲存至既有 Raccoon PACS，並代理檢查查詢。

需求：Node.js 24+、DCMTK（`img2dcm`、`dcmdump`）以及可連線的 Raccoon。

```bash
cp .env.example .env
npm start
```

`.env` 中的 Raccoon URL 須符合你的環境設定。`RACCOON_DICOMWEB_URL` 要填 DICOMweb base URL（例如 `/dicom-web`），不要加 `/studies`。`.env` 不應加入版控。

## Routes

- `GET /health`：確認 API 程序存活；不代表 Raccoon/PACS 可用。
- `POST /convert`：multipart 欄位 `image` 可重複（1–10 張 JPEG，每張最多 20 MiB、整批最多 100 MiB）、`patientId`、`patientName`、`studyDate`（`YYYY-MM-DD`）；`accessionNumber`、`studyDescription` 選填。新檢查的一批影像共用新建的 Study／Series UID；補傳時可指定既有 Study 與 Series，或在既有 Study 下新建 Series。每張影像有獨立 SOP Instance UID，並逐張向 STOW-RS 確認儲存。若批次中途失敗，錯誤回應會附上已成功儲存的影像清單。
- `GET /studies`：接受 `PatientID`、`PatientName`、`fromDate`、`endDate`、`Modality`、`StudyInstanceUID`、`limit`、`offset`，回傳 `studies`、`total` 和供 viewer 使用的 `viewerUrl`。
- `GET /study-series?studyInstanceUID=...`：查詢指定 Study 下的 Series，供補傳時選擇目標。

轉檔暫存檔會在請求結束後清除。詳見 [`../README.md`](../README.md) 的本機啟動和 Docker Compose 部署方式。
