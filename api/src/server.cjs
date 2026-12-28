// HTTP API 入口：接收 JPEG 與 metadata、呼叫 DCMTK 轉檔，再透過 DICOMweb 上傳 Raccoon。
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const config = require("./config.cjs");
const { createDicomUid, createDicomFromJpeg, readSopInstanceUID } = require("./dicom.cjs");
const { uploadDicomToRaccoon } = require("./raccoon.cjs");
const {
    queryRaccoonStudies,
    queryRaccoonSeries,
    queryRaccoonSeriesInstances,
} = require("./raccoon-query.cjs");
const { bluelightViewerUrl } = require("./config.cjs");

// 限制 JPEG 與整個 multipart 表單大小，避免單次請求占用過多記憶體。
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGES_PER_BATCH = 10;
const MAX_FORM_BYTES = 101 * 1024 * 1024;
const DICOM_UID_PATTERN = /^[0-9]+(?:\.[0-9]+)*$/;
// 同一時間只處理一批影像，並在批次內逐張轉檔和傳送。
let activeConversions = 0;

// API 輸入或流程錯誤，附上 HTTP 狀態碼與穩定的錯誤代碼。
class ApiError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function sendJson(res, status, value) {
    // 若連線已中止或回應已送出，就不再重複寫入 response。
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    res.end(`${JSON.stringify(value)}\n`);
}

async function readLimitedBody(req) {
    const chunks = [];
    let bytesRead = 0;
    let tooLarge = false;

    for await (const chunk of req) {
        if (tooLarge) continue;
        bytesRead += chunk.length;
        if (bytesRead > MAX_FORM_BYTES) {
            // 超出上限後仍讀完 request stream，避免留下未讀資料；不再保留後續內容。
            tooLarge = true;
            chunks.length = 0;
            continue;
        }
        chunks.push(chunk);
    }

    if (tooLarge) {
        throw new ApiError(
            413,
            "UPLOAD_TOO_LARGE",
            "The upload exceeds the 100 MiB batch limit",
        );
    }
    return Buffer.concat(chunks);
}

async function parseMultipart(req) {
    // /convert 只接受 multipart/form-data，影像欄位名稱固定為 image。
    const contentType = req.headers["content-type"] ?? "";
    if (!/^multipart\/form-data\s*;/i.test(contentType)) {
        req.resume();
        throw new ApiError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Use multipart/form-data with an image field",
        );
    }

    const body = await readLimitedBody(req);
    try {
        // 使用 Node.js 內建 Request/FormData 解析 multipart，避免額外引入套件。
        const request = new Request("http://localhost/convert", {
            method: "POST",
            headers: { "Content-Type": contentType },
            body,
        });
        return await request.formData();
    } catch {
        throw new ApiError(
            400,
            "INVALID_MULTIPART",
            "The multipart form could not be read",
        );
    }
}

function getTextField(form, name, { required = false, maxLength = 64 } = {}) {
    // 防止同名欄位重複提交，並確認值是文字、長度符合限制且沒有控制字元。
    const values = form.getAll(name);
    if (values.length > 1) {
        throw new ApiError(400, "DUPLICATE_FIELD", `Send ${name} only once`);
    }
    if (values.length === 0) {
        if (required)
            throw new ApiError(400, "MISSING_FIELD", `${name} is required`);
        return "";
    }
    if (typeof values[0] !== "string") {
        throw new ApiError(400, "INVALID_FIELD", `${name} must be text`);
    }

    const value = values[0].trim();
    if (
        [...value].length > maxLength ||
        /[\u0000-\u001f\u007f\\]/u.test(value)
    ) {
        throw new ApiError(
            400,
            "INVALID_FIELD",
            `${name} contains unsupported characters or is too long`,
        );
    }
    if (required && !value)
        throw new ApiError(400, "MISSING_FIELD", `${name} is required`);
    return value;
}

function readMetadata(form) {
    // API 目前只接受列出的欄位；未知欄位視為請求格式錯誤。
    const allowedFields = new Set([
        "image",
        "patientId",
        "patientName",
        "studyDate",
        "accessionNumber",
        "studyDescription",
        "uploadMode",
        "seriesMode",
        "studyInstanceUID",
        "seriesInstanceUID",
    ]);
    for (const [name] of form.entries()) {
        if (!allowedFields.has(name)) {
            throw new ApiError(
                400,
                "UNKNOWN_FIELD",
                `Unsupported form field: ${name}`,
            );
        }
    }

    const patientId = getTextField(form, "patientId", { required: true });
    const patientName = getTextField(form, "patientName", { required: true });
    // 前端以 YYYY-MM-DD 傳送日期，DICOM StudyDate 則使用 YYYYMMDD。
    const studyDateInput = getTextField(form, "studyDate", {
        required: true,
        maxLength: 10,
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(studyDateInput)) {
        throw new ApiError(
            400,
            "INVALID_STUDY_DATE",
            "studyDate must use YYYY-MM-DD format",
        );
    }
    const date = new Date(`${studyDateInput}T00:00:00.000Z`);
    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== studyDateInput
    ) {
        throw new ApiError(
            400,
            "INVALID_STUDY_DATE",
            "studyDate is not a valid calendar date",
        );
    }

    const uploadMode = getTextField(form, "uploadMode", { maxLength: 16 }) || "new";
    const seriesMode = getTextField(form, "seriesMode", { maxLength: 16 }) || "new";
    const studyInstanceUID = getTextField(form, "studyInstanceUID", { maxLength: 64 });
    const seriesInstanceUID = getTextField(form, "seriesInstanceUID", { maxLength: 64 });
    if (!["new", "existing"].includes(uploadMode) || !["new", "existing"].includes(seriesMode)) {
        throw new ApiError(400, "INVALID_UPLOAD_MODE", "The selected upload mode is invalid");
    }
    if (uploadMode === "existing" && !DICOM_UID_PATTERN.test(studyInstanceUID)) {
        throw new ApiError(400, "INVALID_STUDY_UID", "A valid Study Instance UID is required");
    }
    if (uploadMode === "existing" && seriesMode === "existing" && !DICOM_UID_PATTERN.test(seriesInstanceUID)) {
        throw new ApiError(400, "INVALID_SERIES_UID", "A valid Series Instance UID is required");
    }

    return {
        patientId,
        patientName,
        studyDate: studyDateInput.replaceAll("-", ""),
        accessionNumber: getTextField(form, "accessionNumber", {
            maxLength: 16,
        }),
        studyDescription: getTextField(form, "studyDescription", {
            maxLength: 64,
        }),
        uploadMode,
        seriesMode,
        studyInstanceUID,
        seriesInstanceUID,
    };
}

async function readImages(form) {
    // 一批最多十張 JPEG，每張仍套用原本的 20 MiB 上限。
    const images = form.getAll("image");
    if (images.length < 1 || images.length > MAX_IMAGES_PER_BATCH || images.some((image) => typeof image?.arrayBuffer !== "function")) {
        throw new ApiError(
            400,
            "INVALID_IMAGE_COUNT",
            `Upload between 1 and ${MAX_IMAGES_PER_BATCH} JPEG files`,
        );
    }

    const result = [];
    let totalBytes = 0;
    for (const image of images) {
        if (image.size === 0) throw new ApiError(400, "EMPTY_IMAGE", "A JPEG file is empty");
        if (image.size > MAX_IMAGE_BYTES) {
            throw new ApiError(413, "IMAGE_TOO_LARGE", "Each JPEG file must be 20 MiB or smaller");
        }
        totalBytes += image.size;
        const bytes = Buffer.from(await image.arrayBuffer());
        // JPEG 檔案開頭應為 FF D8 FF；避免只靠副檔名或瀏覽器提供的 MIME type 判斷。
        if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
            throw new ApiError(400, "INVALID_JPEG", `${image.name || "An uploaded file"} is not a valid JPEG image`);
        }
        result.push({ name: image.name || `image-${result.length + 1}.jpg`, bytes });
    }
    if (totalBytes > MAX_FORM_BYTES - 64 * 1024) {
        throw new ApiError(413, "BATCH_TOO_LARGE", "The total JPEG batch must be 100 MiB or smaller");
    }
    return result;
}

async function handleConvert(req, res) {
    // 轉檔、寫暫存檔和 PACS 上傳都會消耗資源；忙碌時回 503，請用戶稍後重試。
    if (activeConversions >= 1) {
        req.resume();
        res.setHeader("Retry-After", "2");
        sendJson(res, 503, {
            error: "Server busy; retry in a moment",
            code: "SERVER_BUSY",
        });
        return;
    }

    activeConversions += 1;
    let tempDir;
    let studyInstanceUID = "";
    let seriesInstanceUID = "";
    const storedInstances = [];

    try {
        // 依序解析表單、驗證 metadata 與 JPEG，再建立暫存檔供 DCMTK 使用。
        const form = await parseMultipart(req);
        const metadata = readMetadata(form);
        const images = await readImages(form);

        studyInstanceUID = metadata.uploadMode === "existing"
            ? metadata.studyInstanceUID
            : createDicomUid();
        seriesInstanceUID = metadata.uploadMode === "existing" && metadata.seriesMode === "existing"
            ? metadata.seriesInstanceUID
            : createDicomUid();

        let firstInstanceNumber = 1;
        let seriesNumber = 1;
        if (metadata.uploadMode === "existing") {
            let series;
            try {
                series = await queryRaccoonSeries(studyInstanceUID);
            } catch (error) {
                const timedOut = error?.name === "TimeoutError";
                throw new ApiError(timedOut ? 504 : 502, timedOut ? "RACCOON_QUERY_TIMEOUT" : "RACCOON_QUERY_FAILED", timedOut ? "Raccoon Series query timed out" : "Raccoon Series query failed");
            }
            const selectedSeries = series.find(
                (item) => item["0020000E"]?.Value?.[0] === seriesInstanceUID,
            );
            if (series.length === 0) {
                throw new ApiError(404, "STUDY_NOT_FOUND", "The selected Study does not exist in PACS");
            }
            if (metadata.seriesMode === "existing" && !selectedSeries) {
                throw new ApiError(400, "SERIES_NOT_IN_STUDY", "The selected Series does not belong to the selected Study");
            }
            if (metadata.seriesMode === "new" && series.length >= 1000) {
                throw new ApiError(409, "SERIES_LIMIT_REACHED", "A new Series cannot be added because the Study already has too many Series");
            }
            if (metadata.seriesMode === "new") {
                seriesNumber = series.reduce((highest, item) => {
                    const value = Number(item["00200011"]?.Value?.[0]);
                    return Number.isInteger(value) && value > highest ? value : highest;
                }, 0) + 1;
            }
            if (metadata.seriesMode === "existing") {
                seriesNumber = Number(selectedSeries["00200011"]?.Value?.[0]) || 1;
                let existingInstances;
                try {
                    existingInstances = await queryRaccoonSeriesInstances(studyInstanceUID, seriesInstanceUID);
                } catch (error) {
                    const timedOut = error?.name === "TimeoutError";
                    throw new ApiError(timedOut ? 504 : 502, timedOut ? "RACCOON_QUERY_TIMEOUT" : "RACCOON_QUERY_FAILED", timedOut ? "Raccoon Series instance query timed out" : "Raccoon Series instance query failed");
                }
                const highestNumber = existingInstances.reduce((highest, item) => {
                    const value = Number(item["00200013"]?.Value?.[0]);
                    return Number.isInteger(value) && value > highest ? value : highest;
                }, 0);
                firstInstanceNumber = highestNumber + 1;
            }
        }

        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "jpeg-dicom-"));
        for (const [index, image] of images.entries()) {
            const jpegPath = path.join(tempDir, `input-${index + 1}.jpg`);
            const dicomPath = path.join(tempDir, `output-${index + 1}.dcm`);
            await fs.writeFile(jpegPath, image.bytes, { mode: 0o600 });

            await createDicomFromJpeg(jpegPath, dicomPath, {
                ...metadata,
                studyInstanceUID,
                seriesInstanceUID,
                seriesNumber,
                instanceNumber: firstInstanceNumber + index,
            });
            const sopInstanceUID = await readSopInstanceUID(dicomPath);
            const dicomBytes = await fs.readFile(dicomPath);
            // 只有 Raccoon 確認本張影像的 SOP Instance UID 已儲存才記錄成功。
            await uploadDicomToRaccoon(dicomBytes, sopInstanceUID);
            storedInstances.push({ fileName: image.name, sopInstanceUID });
        }

        sendJson(res, 201, {
            status: "stored",
            studyInstanceUID,
            seriesInstanceUID,
            storedInstances,
            receivedFiles: images.length,
            // 保留單張上傳時舊 API 使用的欄位。
            sopInstanceUID: storedInstances[0]?.sopInstanceUID,
        });
    } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 500;
        const message =
            status === 500 ? "Image processing failed" : error.message;
        console.error(`[jpeg-dicom-api] ${error.code ?? "UNEXPECTED_ERROR"}`);
        sendJson(res, status, {
            error: message,
            code: error.code ?? "UNEXPECTED_ERROR",
            storedInstances,
            studyInstanceUID,
            seriesInstanceUID,
        });
    } finally {
        // 無論成功或失敗，都刪除 JPEG/DICOM 暫存檔並釋放轉檔名額。
        if (tempDir) {
            try {
                await fs.rm(tempDir, { recursive: true, force: true });
            } catch {
                console.error("[jpeg-dicom-api] TEMP_CLEANUP_FAILED");
            }
        }
        activeConversions -= 1;
    }
}

// 把查詢條件轉成 Raccoon ImageMS 使用的欄位，再回傳檢查清單。

async function handleStudySearch(req, res, requestUrl) {
    const search = requestUrl.searchParams;

    // Raccoon 收到的是 StudyDate 起訖字串，例如 20260101-20261231。
    const fromDate = search.get("fromDate")?.replaceAll("-", "") ?? "";
    const endDate = search.get("endDate")?.replaceAll("-", "") ?? "";
    const studyDate = fromDate || endDate ? `${fromDate}-${endDate}` : "";
    const parameters = {
        PatientID: search.get("PatientID") ?? "",
        PatientName: search.get("PatientName") ?? "",
        StudyDate: studyDate,
        ModalitiesInStudy: search.get("Modality") ?? "",
        StudyInstanceUID: search.get("StudyInstanceUID") ?? "",
        limit: search.get("limit") || "10",
        offset: search.get("offset") || "0",
    };

    try {
        const result = await queryRaccoonStudies(parameters);

        // Raccoon 回傳 [檢查清單, 符合條件的總筆數]。
        if (!Array.isArray(result) || !Array.isArray(result[0])) {
            throw new Error("Raccoon returned an invalid query response");
        }

        const studies = result[0].map((study) => {
            // Raccoon ImageMS 回傳 FHIR ImagingStudy，Study Instance UID 放在 id。
            const studyInstanceUID =
                study.StudyInstanceUID ??
                study.id ??
                study.dicomJson?.["0020000D"]?.Value?.[0];
            if (!studyInstanceUID) {
                throw new Error("Raccoon study is missing its StudyInstanceUID");
            }

            const viewerUrl = new URL(bluelightViewerUrl);
            viewerUrl.searchParams.set(
                "StudyInstanceUID",
                String(studyInstanceUID),
            );

            return {
                ...study,
                viewerUrl: viewerUrl.toString(),
            };
        });

        sendJson(res, 200, {
            studies,
            total: result[1],
            limit: Number(parameters.limit),
            offset: Number(parameters.offset),
        });
    } catch (error) {
        const timedOut = error?.name === "TimeoutError";
        const code = timedOut
            ? "RACCOON_QUERY_TIMEOUT"
            : "RACCOON_QUERY_FAILED";

        console.error(
            `[jpeg-dicom-api] ${code}: ${error?.message ?? String(error)}`,
        );
        sendJson(res, timedOut ? 504 : 502, {
            error: timedOut
                ? "Raccoon study query timed out"
                : "Raccoon study query failed",
            code,
        });
    }
}

async function handleSeriesSearch(req, res, requestUrl) {
    const studyInstanceUID = requestUrl.searchParams.get("studyInstanceUID") ?? "";
    if (!DICOM_UID_PATTERN.test(studyInstanceUID)) {
        sendJson(res, 400, { error: "A valid Study Instance UID is required", code: "INVALID_STUDY_UID" });
        return;
    }

    try {
        const result = await queryRaccoonSeries(studyInstanceUID);
        const series = result.map((item) => {
            const seriesInstanceUID = item["0020000E"]?.Value?.[0];
            if (!seriesInstanceUID) throw new Error("Raccoon Series is missing its SeriesInstanceUID");
            return {
                seriesInstanceUID,
                seriesNumber: item["00200011"]?.Value?.[0] ?? "",
                seriesDescription: item["0008103E"]?.Value?.[0] ?? "",
                modality: item["00080060"]?.Value?.[0] ?? "",
                numberOfInstances: item["00201209"]?.Value?.[0] ?? "",
            };
        });
        sendJson(res, 200, { series });
    } catch (error) {
        const timedOut = error?.name === "TimeoutError";
        const code = timedOut ? "RACCOON_QUERY_TIMEOUT" : "RACCOON_QUERY_FAILED";
        console.error(`[jpeg-dicom-api] ${code}: ${error?.message ?? String(error)}`);
        sendJson(res, timedOut ? 504 : 502, {
            error: timedOut ? "Raccoon Series query timed out" : "Raccoon Series query failed",
            code,
        });
    }
}

const server = http.createServer(
    { requestTimeout: 60000, headersTimeout: 10000 },
    (req, res) => {
        const requestUrl = new URL(req.url, "http://localhost");

        // 簡單存活檢查，供 Docker 或其他服務確認 API 是否已啟動。
        if (req.method === "GET" && req.url === "/health") {
            sendJson(res, 200, { status: "ok" });
            return;
        }
        if (req.method === "POST" && req.url === "/convert") {
            void handleConvert(req, res);
            return;
        }

        if (req.method === "GET" && requestUrl.pathname === "/studies") {
            void handleStudySearch(req, res, requestUrl);
            return;
        }

        if (req.method === "GET" && requestUrl.pathname === "/study-series") {
            void handleSeriesSearch(req, res, requestUrl);
            return;
        }

        req.resume();
        // 其他方法或路徑皆回傳 404。
        sendJson(res, 404, { error: "Not found", code: "NOT_FOUND" });
    },
);

server.listen(config.port, config.host, () => {
    console.log(`JPEG-to-DICOM API listening on ${config.host}:${config.port}`);
});
