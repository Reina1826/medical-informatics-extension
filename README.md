# JPEG to PACS｜醫療資訊概論期末延伸報告

> 教育用途、合成資料。公開的是課程專題的來源碼及改善原型，不是公開運作中的 PACS。禁止輸入真實病患資料或臨床使用。

本專題希望讓初步影像採集更便利：使用手機等易取得的裝置先記錄 JPEG 影像，轉成 DICOM 並存入 PACS，供後續查詢及檢視。手機提供便利性，不取代專業相機或標準化拍攝。

## 本次報告與成果

原課程版已實作 JPEG→DICOM→STOW-RS→Raccoon PACS→BlueLight Viewer，且以合成影像驗證同一 Study 的多個 Series、同一 Series 的補傳及查詢。

2026/12/24 期末報告後，教師指出：第一線使用者不宜直接操作 Study／Series UID，需改善病人識別及補傳流程；另詢問如何驗證圖檔傳輸前後的完整性。本次延伸提出以患者、檢查、拍攝部位的直觀選擇取代 UID 手動輸入，並規劃手機健保卡 OCR 及原始 JPEG 雜湊比對。

- [延伸報告對照、改善設計與驗證方式](docs/EXTENSION.md)
- [改善原型（僅合成情境，不連線 PACS）](prototype/index.html)：下載後於 repo 根目錄執行 `python3 -m http.server 8000 --bind 127.0.0.1`，再開啟 `http://127.0.0.1:8000/prototype/`，操作模擬卡面掃描、確認、選取檢查與影像組別。
- [原課程版完整架構](docs/ARCHITECTURE.md)｜[操作手冊](docs/USER_GUIDE.md)｜[既有驗證紀錄](docs/VALIDATION.md)
- [本機部署方式（繁中）](README.zh-TW.md)｜[English](README.en.md)

## 系統流程

```mermaid
flowchart LR
A[手機 JPEG 影像] --> B[React Web UI]
B --> C[Nginx / Node API]
C --> D[DCMTK img2dcm]
D --> E[DICOMweb STOW-RS]
E --> F[Raccoon PACS]
F --> G[(MongoDB 索引及 DICOM 儲存)]
F --> H[BlueLight Viewer QIDO/WADO]
```

## 完成與未完成

| 項目 | 狀態 |
|---|---|
| JPEG 轉換、DICOM 分組、STOW/QIDO/WADO、Viewer | 原專題已驗證 |
| ARM64 四服務與 15 項回歸 | 既有 2026/11/30 驗證報告；本公開快照未重新跑完整 Docker |
| 直觀選擇病人、檢查、影像組別 | 本次另附離線合成互動原型 |
| 健保卡真實 OCR、HIS 串接、身分認證 | 未實作；原型僅模擬辨識回傳 |
| 前後端原始 JPEG SHA-256 比對 | 改善計畫，尚未端到端實作；既有 DICOM 重啟雜湊測試是另一項驗證 |
| 臨床有效性、生產環境安全、AMD64 | 未驗證 |

**沒有使用 LLM/RAG 進行醫療判讀、影像辨識或臨床決策。** AI 工具用於輔助開發、測試及撰寫文件；系統實際處理影像使用 DCMTK 與 DICOMweb。OCR 仍屬規劃中的功能。

## 運行與授權

完整四服務原型僅限 loopback、本機 ARM64 環境；詳見[部署說明](README.zh-TW.md)。重新部署須使用獨立資料卷與隨機執行期憑證。本 repo 不含實際患者資料、影像、資料庫、執行期憑證、原 private Git 歷史或建置映像。

原創且有權授權的程式碼適用 [MIT](LICENSE)。第三方 [Raccoon](https://github.com/cylab-tw/raccoon) 與 [BlueLight](https://github.com/cylab-tw/bluelight) 保留固定上游版本及授權，詳見 [Third-Party Notices](THIRD_PARTY_NOTICES.md)。此 repo 不提供醫療建議，也不聲稱符合臨床安全或法規要求。
