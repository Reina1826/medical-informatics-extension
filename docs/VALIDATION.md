> 本文件保留既有原專題的驗證紀錄。2026/12/28 延伸報告專用公開快照未重新跑 Docker 端到端測試；新增離線合成操作原型的測試見 [EXTENSION.md](EXTENSION.md)。

# 驗證紀錄

本文件區分原課程版本的歷史結果與本次 Source-only 公開候選版的實際結果。歷史驗收不代表公開候選版已通過建置或回歸測試。

## 歷史基準（原課程版本）

先前課程版本的紀錄包括 ARM64 上四個服務健康、15 項自動化 API／DICOMweb 回歸通過、瀏覽器流程檢查及重啟後 DICOM 雜湊比對。該驗證使用合成資料。完整 Phase 1–5 工作報告留在 Private Repository，不複製到公開版。

這些結果只描述舊課程版本與其當時環境；不視為本候選版證據。

## 公開候選版（Phase 2C）

驗證日期：2026-11-30。所有流程使用此候選 Repository 建置的 ARM64 Images、獨立 Compose Project 及合成資料。沒有使用課程 Repository 的既有 Images 或資料卷。

| 檢查 | 狀態 | 候選版結果 |
| --- | --- | --- |
| 候選 Git 結構 | PASS | 本機 `main` 尚無 Commit、Tag 或 Remote，未匯入原 Repository 歷史。候選版的 Git History 密鑰掃描須待初始 Commit 後執行。 |
| Raccoon／BlueLight 固定 SHA | PASS | Raccoon `5bd8f08d42f56c33287ce9f4632548f36a03174b`；巢狀 BlueLight `dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273`。 |
| Build Manifest 與 Build Context | PASS | 22 項固定 SHA-256 驗證通過；暫存副本篡改測試會拒絕不符檔案。Context 共 356 個檔案，沒有 JPEG、DICOM、環境檔、私鑰副檔名或資料庫檔。 |
| 四個 ARM64 Images | PASS | 由此候選版原始碼新建四個 Linux/ARM64 Images，使用唯一本機 Tags；沒有推送或發布。 |
| Raccoon Image 內容檢查 | PASS | Image 與 353 項 Context 成品比對通過；10 個 Layers 完成檔案掃描，未發現 JPEG、DICOM、資料庫資料、環境檔或憑證內容。JWT 啟動與簽章測試通過。 |
| 四個 Compose 服務健康 | PASS | MongoDB、Raccoon、API、Frontend 均為 `healthy`；Frontend 與 BlueLight 頁面回應 HTTP 200。 |
| 自動化回歸 | PASS | `tests/validate_workflow.py` 的 15 項檢查全數通過，涵蓋三種 UID 分組、Study 查詢、QIDO-RS 與 WADO-RS。 |
| MongoDB 應用帳號範圍 | PASS | 應用帳號可在指定應用資料庫讀寫；`listDatabases` 只列出授權資料庫，不含 `admin`，讀取 `admin.system.users` 被拒絕。 |
| 瀏覽器上傳、查詢、Viewer | PASS | 以兩張合成 JPEG 實際上傳同一 Study/Series、查詢 Study 並開啟 BlueLight；影像在 Viewer 成功顯示。 |
| BlueLight 分頁器與方向鍵 | PASS | Viewer 顯示 `1 / 2`、`2 / 2`；下一張按鈕與左方向鍵可切換影像，首末張按鈕停用狀態正確。 |
| 重啟後 DICOM 持久化 | PASS | 自動化流程產生的 4 個物件在 Compose 重啟後仍可取回，SHA-256 全數相符。瀏覽器另加的兩個物件是在此比對後建立，未納入該次 Manifest。 |
| 雙語 README、連結與 Mermaid | PASS | 兩份 README 各有 3 段 Shell 指令；執行指令一致，差異僅有翻譯註解。10 份 Markdown 的本機連結檢查無失效項；Mermaid 圖的語法及流程已人工檢視，未使用獨立 Mermaid Parser。 |
| Gitleaks 工作樹掃描 | PASS* | Gitleaks 8.30.1 以全遮蔽模式掃描候選工作樹、Raccoon Submodule 與生成 Context。唯一候選檔命中是 Manifest 中 `jwt-secrets.js` 的 64 位 SHA-256 雜湊，已與檔案內容重新計算比對，確認為建置完整性雜湊而非憑證；Submodule 與 Context 無命中。 |
| Git History 密鑰掃描 | NOT VERIFIED | 初始 Commit 尚未建立，沒有候選 Commit History 可掃描；建立 Commit 後必須再掃描完整歷史。 |

## 公開候選版（Phase 2D-2 遠端 Clone）

驗證日期：2026-11-30。驗證來源為 Private staging Repository 的全新 Clone，根目錄 Commit 為 `56eff2d466408ef7552df1963b2ec17ec5603e69`。Clone 遞迴初始化固定版本的 Raccoon 與 BlueLight Submodule；部署使用獨立 Compose Project、Network、Named Volumes、loopback Ports 與 Image Tags，未使用課程 Repository 的 Image 或資料卷。此 Source-only Repository 未發布 Docker Images。

| 檢查 | 狀態 | 遠端 Clone 結果 |
| --- | --- | --- |
| 遠端 Git 結構與 Submodule | PASS | 根目錄只有一個無 Parent 的 Root Commit，Tree 有 71 項；沒有原課程 Git History。Raccoon 固定於 `5bd8f08d42f56c33287ce9f4632548f36a03174b`，巢狀 BlueLight 固定於 `dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273`。 |
| 遠端 Clone 部署與 ARM64 Images | PASS | 由全新 Clone 建置四個 Linux/ARM64 Images 並啟動四個服務；MongoDB、Raccoon、API、Frontend 均為 `healthy`。建置未使用既有課程或候選 Image 作為替代品，也未發布 Image。 |
| 自動化回歸 | PASS | `tests/validate_workflow.py` 15/15 通過，包含三種 UID 分組、JPEG 上傳、Study 搜尋、QIDO-RS 與 WADO-RS。測試使用合成資料。 |
| 瀏覽器流程與 Viewer | PASS | 以兩張合成 JPEG 實際完成上傳、Study 查詢並在 BlueLight 開啟影像。`1 / 2` 與 `2 / 2` 分頁器、上一張／下一張按鈕、左／右／上／下方向鍵及首末項邊界狀態均已操作驗證。 |
| MongoDB 應用帳號權限 | PASS | 應用帳號可讀寫指定應用資料庫；授權資料庫清單不含 `admin`，讀取 `admin.system.users` 被拒絕。 |
| 重啟後 DICOM 持久化 | PASS | Compose 重啟後仍可取回 4 個自動化流程 DICOM 物件，重啟前後 SHA-256 全數相符。 |
| 雙語 README 與文件連結 | PASS | 中英文 README 各 3 段部署 Shell 指令一致（差異僅翻譯註解）；10 份 Markdown 共 20 個本機連結均有效。 |
| Gitleaks Root History、Refs 與 Git Objects | PASS* | Gitleaks 8.30.1 掃描完整 Root Git History／Refs 及工作樹。唯一命中為 `deploy/raccoon/build-manifest.json:19` 的 SHA-256 完整性雜湊，與 `deploy/raccoon/overlay/raccoon/utils/jwt-secrets.js` 的實際 SHA-256 相符，判定為非憑證誤報；未發現其他密鑰命中。初始 Commit 完成後又掃描完整 Root History／Refs／Commit Metadata／Git Objects，結果相同。 |
| Root MIT 與第三方聲明 | PASS | 根目錄 MIT License 僅適用於有權授權的原創專案內容；Raccoon、BlueLight 的上游 MIT License 與 Copyright Notice 保留，Source-only 第三方聲明列出直接發布程式碼及資源界線。 |
| BlueLight 功能 PNG 單項來源 | NEEDS REVIEW | 使用者依 D12 接受維持固定上游引用與現有資源使用方式；上游 BlueLight 的 MIT 聲明已保留。但 65 個功能圖示沒有逐項來源／授權標註，亦未取得維護者對個別 PNG 的確認，故不宣稱每個圖示都已完成來源驗證。 |
| Docker Image 再散布授權 | NOT VERIFIED | 本專案維持 Source-only 發布，沒有散布 Images。完整 Runtime SBOM、所有映像層元件及對外散布 Image 的授權義務仍須另行審查。 |

`PASS*` 表示掃描工具命中一筆經內容與 SHA-256 核實為建置完整性雜湊的誤判，不代表掃描可證明絕對安全。D12 是使用者對現有上游引用與資源使用方式的決策，不是 BlueLight 維護者對個別 PNG 的授權確認。

## 範圍與限制

- 只使用本候選版建立的 Compose Project、Image Tags、Network、Ports 與 Named Volumes。
- 測試影像由回歸腳本自行產生，欄位為虛構值；不使用真實病患資料。
- 瀏覽器回歸另使用相同測試目錄中的合成 JPEG；測試環境使用獨立 Project，未連接課程展示服務或其資料卷。
- 驗證限 ARM64。AMD64、Python GDCM 路徑、完整登入授權、HTTPS、正式臨床流程及法規要求未驗證。
- STOW-RS 逐張寫入；批次中途失敗時可能已有部分 DICOM 持久化。
- 這些自動化及瀏覽器檢查不構成臨床安全、正式環境安全或完整供應鏈安全認證。

掃描結果不代表絕對安全。完整 Runtime SBOM、AMD64、Python GDCM 路徑、完整登入授權、HTTPS、正式臨床流程及法規要求仍未驗證。
