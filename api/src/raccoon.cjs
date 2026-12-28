// 透過 DICOMweb 的 STOW-RS 服務，將 DICOM instance 傳送至 Raccoon PACS。
const { randomBytes } = require("node:crypto");
const { raccoonDicomwebUrl } = require("./config.cjs");

// 建立可由 API 層辨識的 PACS 錯誤。
function pacsError(code, status, message) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

async function uploadDicomToRaccoon(dicomBytes, sopInstanceUID) {
  // multipart/related 用 boundary 分隔 DICOM 本體；每次使用隨機值避免內容衝突。
  const boundary = `dicom-${randomBytes(18).toString("hex")}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/dicom\r\n\r\n`),
    dicomBytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  let response;
  try {
    // STOW-RS 使用 POST /studies；body 內直接放 application/dicom 位元組。
    response = await fetch(`${raccoonDicomwebUrl}/studies`, {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; type=application/dicom; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw pacsError("PACS_TIMEOUT", 504, "Raccoon did not respond in time");
    }
    throw pacsError("PACS_UNAVAILABLE", 502, "Could not connect to the configured Raccoon DICOMweb endpoint");
  }

  if (!response.ok) {
    throw pacsError("PACS_REJECTED", 502, `Raccoon rejected the DICOM upload (HTTP ${response.status})`);
  }

  let result;
  try {
    // STOW-RS 成功時應回傳 DICOM JSON，後續會檢查成功與失敗 instance 清單。
    result = await response.json();
  } catch {
    throw pacsError("PACS_INVALID_RESPONSE", 502, "Raccoon returned an unreadable STOW-RS response");
  }

  // (0008,1198) Failed SOP Sequence：Raccoon 明確回報無法儲存的影像。
  const failedInstances = result["00081198"]?.Value;
  if (failedInstances !== undefined && !Array.isArray(failedInstances)) {
    throw pacsError("PACS_INVALID_RESPONSE", 502, "Raccoon returned an invalid STOW-RS response");
  }
  if (failedInstances?.length) {
    throw pacsError("PACS_STORE_FAILED", 502, "Raccoon reported that it could not store the DICOM instance");
  }

  // (0008,1199) Referenced SOP Sequence 中的 (0008,1155) 是已儲存影像的 UID；
  // 必須找到本次送出的 UID，才回報整個流程成功。
  const storedInstances = result["00081199"]?.Value;
  const confirmed = Array.isArray(storedInstances) && storedInstances.some(
    (item) => item["00081155"]?.Value?.[0] === sopInstanceUID,
  );
  if (!confirmed) {
    throw pacsError("PACS_STORE_UNCONFIRMED", 502, "Raccoon did not confirm storage of this DICOM instance");
  }
}

// 提供 server.cjs 呼叫的 Raccoon 上傳功能。
module.exports = { uploadDicomToRaccoon };
