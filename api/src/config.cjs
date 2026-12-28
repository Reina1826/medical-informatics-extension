// 集中讀取 API、DCMTK 與 Raccoon 的設定，讓各模組共用同一組環境變數。
function readCommand(name, fallback) {
    // 未設定時使用預設值；空字串通常代表部署設定有誤，因此直接停止啟動。
    const value = process.env[name] ?? fallback;
    if (!value.trim()) throw new Error(`${name} must not be empty`);
    return value;
}

function readPort() {
    // API_PORT 必須是 1 到 65535 之間的整數。
    const port = Number(process.env.API_PORT ?? "3000");
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("API_PORT must be between 1 and 65535");
    }
    return port;
}

function readRaccoonUrl() {
    // 此設定要填 DICOMweb 根路徑，例如 http://127.0.0.1:8081/dicom-web；
    // 上傳模組會再接上 /studies，因此這裡不要先填 /studies。
    const value =
        process.env.RACCOON_DICOMWEB_URL ?? "http://127.0.0.1:8081/dicom-web";
    let url;

    try {
        url = new URL(value);
    } catch {
        throw new Error("RACCOON_DICOMWEB_URL must be a valid URL");
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("RACCOON_DICOMWEB_URL must use HTTP or HTTPS");
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new Error(
            "RACCOON_DICOMWEB_URL must not contain credentials, query, or fragment",
        );
    }

    // 移除結尾斜線，避免組合 DICOMweb 路徑時出現雙斜線。
    url.pathname = url.pathname.replace(/\/+$/, "");
    if (!url.pathname || url.pathname.endsWith("/studies")) {
        throw new Error(
            "RACCOON_DICOMWEB_URL must be the DICOMweb base path, such as /dicom-web",
        );
    }
    return url.href.replace(/\/$/, "");
}

// 匯出經過基本格式檢查的設定，供 API 與 DICOM/PACS 模組使用。
module.exports = {
    host: process.env.API_HOST ?? "127.0.0.1",
    port: readPort(),
    img2dcmPath: readCommand("IMG2DCM_PATH", "img2dcm"),
    dcmdumpPath: readCommand("DCMDUMP_PATH", "dcmdump"),
    raccoonDicomwebUrl: readRaccoonUrl(),
    raccoonStudyQueryUrl: process.env.RACCOON_STUDY_QUERY_URL,
    bluelightViewerUrl: process.env.BLUELIGHT_VIEWER_URL,
};
