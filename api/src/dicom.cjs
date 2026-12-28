// 使用 DCMTK 的 img2dcm 將 JPEG 封裝成 DICOM，並以 dcmdump 讀取產生的 UID。
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { randomUUID } = require("node:crypto");
const { img2dcmPath, dcmdumpPath } = require("./config.cjs");

const execFileAsync = promisify(execFile);

// 建立帶有 HTTP 狀態碼與錯誤代碼的錯誤，讓 server.cjs 統一回覆 API 錯誤。
function processingError(code, status, message) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

async function createDicomFromJpeg(jpegPath, dicomPath, metadata) {
  // -k 用來指定要寫入 DICOM 的欄位；ISO_IR 192 表示 UTF-8 字元集，
  // 讓 PatientName 等欄位可以正確儲存中文。
  const args = [
    "-vlp",
    "-k",
    "SpecificCharacterSet=ISO_IR 192",
    "-k",
    `PatientName=${metadata.patientName}`,
    "-k",
    `PatientID=${metadata.patientId}`,
    "-k",
    `StudyDate=${metadata.studyDate}`,
    "-k",
    `StudyInstanceUID=${metadata.studyInstanceUID}`,
    "-k",
    `SeriesInstanceUID=${metadata.seriesInstanceUID}`,
    "-k",
    `SeriesNumber=${metadata.seriesNumber}`,
    "-k",
    `InstanceNumber=${metadata.instanceNumber}`,
  ];

  if (metadata.accessionNumber) {
    // Accession Number 為選填欄位，對應 DICOM 標籤 (0008,0050)。
    args.push("-k", `AccessionNumber=${metadata.accessionNumber}`);
  }
  if (metadata.studyDescription) {
    // Study Description 為選填欄位，對應 DICOM 標籤 (0008,1030)。
    args.push("-k", `StudyDescription=${metadata.studyDescription}`);
  }
  // 最後兩個參數分別是來源 JPEG 與輸出的 DICOM 檔案路徑。
  args.push(jpegPath, dicomPath);

  try {
    // 使用 execFile 傳遞參數陣列，不經過 shell；並限制轉檔時間與輸出緩衝區。
    await execFileAsync(img2dcmPath, args, {
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    });
  } catch (error) {
    const stderr = String(error.stderr ?? "");
    // 將常見的 JPEG 格式錯誤和逾時轉成前端可辨識的 API 錯誤。
    if (/not a jpeg file|not a jpeg|cannot read jpeg/i.test(stderr)) {
      throw processingError("INVALID_JPEG", 400, "The uploaded file is not a valid JPEG image");
    }
    if (error.code === "ETIMEDOUT") {
      throw processingError("DICOM_TIMEOUT", 504, "DICOM conversion timed out");
    }
    throw processingError("DICOM_CONVERSION_FAILED", 500, "DICOM conversion failed");
  }
}

// 依 DICOM 的 UUID OID 規則產生合法且高機率唯一的 Study／Series UID。
function createDicomUid() {
  const uuidHex = randomUUID().replaceAll("-", "");
  return `2.25.${BigInt(`0x${uuidHex}`).toString(10)}`;
}

async function readSopInstanceUID(dicomPath) {
  let result;
  try {
    // (0008,0018) 是 SOP Instance UID；上傳後用它確認 PACS 收到的是同一張影像。
    result = await execFileAsync(
      dcmdumpPath,
      ["+P", "0008,0018", "+L", "-Un", dicomPath],
      { timeout: 10000, maxBuffer: 1024 * 1024 },
    );
  } catch {
    throw processingError("DICOM_UID_READ_FAILED", 500, "Could not read the generated DICOM UID");
  }

  const match = result.stdout.match(/\[([0-9.]+)\]/);
  if (!match) {
    throw processingError("DICOM_UID_READ_FAILED", 500, "Could not read the generated DICOM UID");
  }
  return match[1];
}

// 提供給 server.cjs 使用的轉檔與 UID 讀取功能。
module.exports = {
  createDicomUid,
  createDicomFromJpeg,
  readSopInstanceUID,
};
