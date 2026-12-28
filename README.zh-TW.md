# JPEG to PACS

繁體中文 | [English](README.en.md)

**作者：** Reina1826
**目的：** 源自大學醫療資訊相關課程的教育技術展示專案。

JPEG to PACS 示範瀏覽器上傳 JPEG、轉換為 DICOM、儲存至 Raccoon PACS、搜尋檢查，並在 BlueLight Viewer 開啟影像的流程。

> **僅供教育與技術展示。** 僅使用合成或明確允許公開的去識別測試影像及虛構欄位。禁止使用真實病患資料。本專案未經臨床驗證，不適用臨床部署或公開網際網路服務。

## 功能

- 每次上傳 1–10 張 JPEG；單張上限 20 MiB、每批上限 100 MiB。
- 使用 DCMTK <code>img2dcm</code> 轉換 JPEG 為 DICOM，並透過 DICOMweb STOW-RS 逐張儲存。
- 建立新 Study／Series、在既有 Study 下建立 Series，或補傳至既有 Series。
- 依 Patient ID、Patient Name、日期區間、Modality 或 Study Instance UID 搜尋 Study。
- 在 BlueLight 開啟 Study。瀏覽器透過 QIDO-RS 查詢影像資料，並透過 WADO-RS 取得 DICOM。
- 使用上一張／下一張控制項與鍵盤方向鍵瀏覽目前 Series。

## 架構

四個 Compose 服務為 MongoDB、Raccoon PACS、Node.js API 與由 Nginx 提供的 React 前端。瀏覽器透過 Nginx 將上傳與 Study 查詢送至 API。API 使用 DCMTK 轉換影像，再以 STOW-RS 將 DICOM 送至 Raccoon。BlueLight 在瀏覽器執行，直接以 QIDO-RS 與 WADO-RS 向 Raccoon 讀取資料。詳見[架構文件](docs/ARCHITECTURE.md)。

## 環境需求與平台

- Docker Engine、Compose、Buildx、支援 Submodule 的 Git，以及 Python 3.9 以上。
- 可用的 <code>linux/arm64</code> Buildx builder。本專案只驗證 ARM64，不宣稱支援 AMD64。
- 可連線至公開 Raccoon／BlueLight Submodule、基底 Image 與建置相依套件。
- 執行合成流程測試需安裝 Python Pillow。

API Image 由 Debian Bookworm APT 安裝 DCMTK，因此套件解析版本會隨時間改變。Raccoon Image 使用固定的舊版 toolchain 和 Python 相依版本。建置成功不代表位元級可重現或通過安全認證。

## 建置與啟動

以下指令會建立新的 Compose Project、隨機執行期密鑰、獨立 Image Tags、只綁定 loopback 的 Host Ports 及 Project 專屬 Named Volumes。環境檔應放在 Repository 外。若 Port 已使用，請改用兩個未占用的 Port。

~~~sh
git clone --recurse-submodules https://github.com/Reina1826/medical-informatics-extension.git
cd medical-informatics-extension

# 若既有 Clone 尚未初始化 Submodule：
if [ ! -e vendor/raccoon/.git ]; then
  git submodule update --init --recursive -- vendor/raccoon
fi
git submodule status --recursive

PROJECT_NAME=jpeg-to-pacs-demo
IMAGE_TAG="local-$(date +%Y%m%d%H%M%S)"
FRONTEND_PORT=18482
RACCOON_PORT=18483
CONFIG_DIR="$HOME/.config/$PROJECT_NAME"
ENV_FILE="$CONFIG_DIR/runtime.env"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

sh deploy/phase4/init-env.sh "$ENV_FILE" \
  --project-name "$PROJECT_NAME" \
  --image-tag "$IMAGE_TAG" \
  --frontend-port "$FRONTEND_PORT" \
  --raccoon-port "$RACCOON_PORT"

python3 -B deploy/raccoon/verify.py --source vendor/raccoon
BUILD_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-build.XXXXXX")"
BUILD_CONTEXT="$BUILD_ROOT/raccoon-context"
python3 -B deploy/raccoon/prepare_context.py "$BUILD_CONTEXT" > "$BUILD_ROOT/inventory.txt"
sh deploy/phase4/build-images.sh \
  --tag-suffix "$IMAGE_TAG" \
  --context-dir "$BUILD_CONTEXT"
rm -rf "$BUILD_ROOT"

docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml config --quiet
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml up -d --no-build
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml ps
~~~

四個服務都應變成 healthy：<code>mongodb</code>、<code>raccoon</code>、<code>api</code>、<code>frontend</code>。

- Web UI：<http://127.0.0.1:18482>
- BlueLight 入口：<http://127.0.0.1:18483/html/BL/bluelight/html/start.html>

若有更改 Port，瀏覽器網址及測試指令也要使用新值。API 和資料庫 Port 不會發布至 Host。Raccoon Viewer Port 僅綁定 loopback，因為 BlueLight 由瀏覽器直接向 Raccoon 發送 QIDO-RS 和 WADO-RS 請求。

## 使用流程

1. 開啟 Web UI，輸入虛構的 Patient Name、Patient ID 與 Study Date。
2. 選擇一張或多張合成或明確允許使用的 JPEG，送出上傳。
3. 選擇建立 Study、在既有 Study 新增 Series，或補傳至既有 Series。
4. 搜尋 Study 並在 BlueLight 開啟。
5. 使用 Series 清單和分頁控制項瀏覽。詳細操作見[使用者指南](docs/USER_GUIDE.md)。

每個 DICOM Instance 會分開傳送。批次中途失敗時，部分 Instance 可能已儲存；請檢查成功清單，只重試尚未儲存的影像。

## 測試

只對此隔離 Compose Project 執行測試，且只使用合成資料。回歸腳本會自行產生合成 JPEG：

~~~sh
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-test.XXXXXX")"
python3 -m venv "$TEST_ROOT/venv"
"$TEST_ROOT/venv/bin/python" -m pip install Pillow
"$TEST_ROOT/venv/bin/python" tests/validate_workflow.py \
  --base-url "http://127.0.0.1:$FRONTEND_PORT" \
  --viewer-origin "http://127.0.0.1:$RACCOON_PORT" \
  --workdir "$TEST_ROOT/results"
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml restart
python3 -B deploy/phase4/verify_persistence.py \
  --base-url "http://127.0.0.1:$RACCOON_PORT" \
  --manifest "$TEST_ROOT/results/phase3-results.json"
~~~

自動流程涵蓋上傳、三種 UID 分組、Study 搜尋、QIDO-RS 與 WADO-RS。持久性檢查會在重啟此 Project 前後比對 DICOM SHA-256。結果與限制列於[驗證文件](docs/VALIDATION.md)。

## 停止 Project

~~~sh
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml down
~~~

<code>down</code> 會移除此 Project 的容器與 Network，但保留 Named Volumes。<code>down -v</code> 會刪除此 Project 的 MongoDB 與 DICOM Volumes；只有確定要永久移除此 Project 的測試資料時才使用。請勿執行全域 Docker 清理指令。

## 來源與授權

- [Raccoon](https://github.com/cylab-tw/raccoon)，固定於 <code>5bd8f08d42f56c33287ce9f4632548f36a03174b</code>（MIT）。
- [BlueLight](https://github.com/cylab-tw/bluelight)，固定於 <code>dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273</code>（MIT）。
- Raccoon 內含 Font Awesome Free 5.15.1，分別適用 MIT、SIL OFL 1.1 與 CC BY 4.0。
- 根目錄 [LICENSE](LICENSE) 僅適用於 Reina1826 有權授權的原創專案內容。來源、建置相依元件與授權範圍見[第三方聲明](THIRD_PARTY_NOTICES.md)。

## 已知限制

- 只驗證 ARM64；AMD64 與 Python GDCM 路徑未驗證。
- Raccoon 相依 OpenCV 4.5.5.62，上游已標示 yanked/deprecated；尚未在舊版 ARM64 toolchain 驗證替代版本。
- API 的 DCMTK 由 Debian Bookworm APT 安裝，沒有 snapshot pin。
- Login Plugin 及完整應用程式登入、授權、稽核和 HTTPS 未啟用。
- 批次上傳失敗時，已成功儲存的 DICOM 不會自動回滾。
- 未宣稱通過臨床流程、法規、正式環境安全、備援復原或對外網際網路部署驗證。

本專案是技術學習參考，不是醫療軟體，不可用於診斷、治療或病患照護。
