import { useEffect, useState } from "react";
import "./App.css";

function formatStudyDate(value) {
    if (!value) return "—";
    const dateValue = String(value);
    if (/^\d{8}$/.test(dateValue)) {
        return `${dateValue.slice(0, 4)}-${dateValue.slice(4, 6)}-${dateValue.slice(6, 8)}`;
    }
    const isoDate = dateValue.match(/^(\d{4}-\d{2}-\d{2})/);
    return isoDate?.[1] ?? dateValue;
}

function dicomValue(study, tag) {
    return study?.dicomJson?.[tag]?.Value?.[0] ?? study?.[tag]?.Value?.[0] ?? "";
}

function studyMetadata(study) {
    const patientNameValue = dicomValue(study, "00100010");
    const patientName = typeof patientNameValue === "string"
        ? patientNameValue
        : patientNameValue?.Alphabetic ?? study.patient?.name?.[0]?.text ?? study.subject?.display ?? "";
    const studyDate = study.StudyDate ?? dicomValue(study, "00080020") ?? study.started ?? "";
    return {
        patientName,
        patientId: study.PatientID ?? study.patientId ?? study.subject?.identifier?.value ?? dicomValue(study, "00100020"),
        studyDate: studyDate ? formatStudyDate(studyDate) : "",
        accessionNumber: study.accessionNumber ?? study.identifier?.find((item) => item.use === "usual")?.value ?? dicomValue(study, "00080050"),
        studyDescription: study.StudyDescription ?? study.description ?? dicomValue(study, "00081030"),
    };
}

function App() {
    const [selectedImages, setSelectedImages] = useState([]);
    const [uploadMode, setUploadMode] = useState("new");
    const [selectedStudy, setSelectedStudy] = useState(null);
    const [studyUidInput, setStudyUidInput] = useState("");
    const [seriesOptions, setSeriesOptions] = useState([]);
    const [seriesLoading, setSeriesLoading] = useState(false);
    const [seriesMode, setSeriesMode] = useState("");
    const [selectedSeriesUID, setSelectedSeriesUID] = useState("");
    const [uploadMetadata, setUploadMetadata] = useState({
        patientName: "",
        patientId: "",
        studyDate: "",
        accessionNumber: "",
        studyDescription: "",
    });
    const [searchPatientId, setSearchPatientId] = useState("");
    const [theme, setTheme] = useState(() => {
        try {
            return localStorage.getItem("medical-image-theme") === "dark"
                ? "dark"
                : "light";
        } catch {
            return "light";
        }
    });
    const [uploadMessage, setUploadMessage] = useState("");
    const [uploadStatus, setUploadStatus] = useState("idle");
    const [searchState, setSearchState] = useState({
        loading: false,
        submitted: false,
        status: "idle",
        message: "",
        studies: [],
        total: 0,
    });

    useEffect(() => {
        try {
            localStorage.setItem("medical-image-theme", theme);
        } catch {
            // 若瀏覽器停用本機儲存，主題仍可在本次瀏覽期間切換。
        }
    }, [theme]);

    async function handleUpload(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        for (const [name, value] of Object.entries(uploadMetadata)) formData.set(name, value);
        formData.set("uploadMode", uploadMode);
        formData.set("seriesMode", uploadMode === "new" ? "new" : seriesMode);
        if (uploadMode === "existing") {
            formData.set("studyInstanceUID", studyUidInput);
            formData.set("seriesInstanceUID", selectedSeriesUID);
        }
        const requiredValues = ["patientId", "patientName", "studyDate"];
        if (requiredValues.some((name) => !String(formData.get(name) || "").trim())) {
            setUploadStatus("error");
            setUploadMessage("請填妥 Patient ID、Patient Name 和 Study Date。");
            return;
        }
        const images = Array.from(form.elements.image.files ?? []);
        if (images.length === 0) {
            setUploadStatus("error");
            setUploadMessage("請至少選擇一張 JPEG 影像。");
            return;
        }
        if (images.length > 10) {
            setUploadStatus("error");
            setUploadMessage("一次最多選擇 10 張 JPEG 影像。");
            return;
        }
        if (images.some((image) => image.size > 20 * 1024 * 1024)) {
            setUploadStatus("error");
            setUploadMessage("單張影像不可超過 20 MiB，請移除較大的檔案。");
            return;
        }
        if (images.reduce((total, image) => total + image.size, 0) > 100 * 1024 * 1024) {
            setUploadStatus("error");
            setUploadMessage("這批影像總容量不可超過 100 MiB。");
            return;
        }
        if (uploadMode === "existing" && (!studyUidInput.trim() || !seriesMode || (seriesMode === "existing" && !selectedSeriesUID))) {
            setUploadStatus("error");
            setUploadMessage("請先選擇既有檢查，並指定要補傳的 Series。");
            return;
        }

        setUploadStatus("loading");
        setUploadMessage("正在逐張轉換並傳送；影像較多時會需要一些時間…");

        try {
            const response = await fetch("/convert", {
                method: "POST",
                body: formData,
            });
            const result = await response.json();

            if (!response.ok) {
                const messages = {
                    INVALID_JPEG: "檔案內容不是有效的 JPEG，請重新選擇影像。",
                    IMAGE_TOO_LARGE: "影像超過 20 MiB，請選擇較小的檔案。",
                    INVALID_STUDY_DATE: "檢查日期無效，請重新選擇日期。",
                    MISSING_FIELD: "必填資料不可空白，請檢查 Patient ID、姓名和檢查日期。",
                    INVALID_FIELD: "資料格式不符，請檢查欄位長度或特殊字元。",
                    SERVER_BUSY: "系統正在處理另一批影像，請稍候再試。",
                    SERIES_NOT_IN_STUDY: "所選 Series 不屬於這筆檢查，請重新選擇。",
                    STUDY_NOT_FOUND: "PACS 中找不到所選檢查，請重新查詢並選擇。",
                    RACCOON_QUERY_FAILED: "Could not query the selected Study and Series from PACS.",
                    RACCOON_QUERY_TIMEOUT: "The PACS query timed out. Please try again.",
                };
                if (result.storedInstances?.length) {
                    const storedNames = result.storedInstances.map((item) => item.fileName).join("、");
                    throw new Error(`部分傳送成功：${storedNames} 已存入 PACS。Study UID：${result.studyInstanceUID}；Series UID：${result.seriesInstanceUID}。請只重新選擇未成功的影像。`);
                }
                throw new Error(messages[result.code] || result.error || "上傳失敗，請檢查資料後重試。");
            }

            setUploadStatus("success");
            const sopUIDs = result.storedInstances.map((item) => item.sopInstanceUID).join("、");
            setUploadMessage(`已儲存 ${result.receivedFiles} 張影像。Study UID：${result.studyInstanceUID}；Series UID：${result.seriesInstanceUID}；SOP Instance UID：${sopUIDs}。`);
            form.elements.image.value = "";
            setSelectedImages([]);
        } catch (error) {
            setUploadStatus("error");
            setUploadMessage(error.message || "無法連線到 API，請確認服務已啟動。");
        }
    }

    async function loadStudySeries(studyUIDValue, studyRecord = null) {
        const studyUID = String(studyUIDValue ?? "").trim();
        if (!studyUID) {
            setUploadStatus("error");
            setUploadMessage("請輸入 Study Instance UID，或從下方查詢結果選擇檢查。");
            return;
        }
        setUploadMode("existing");
        setStudyUidInput(studyUID);
        setSelectedStudy(studyRecord ?? { id: studyUID, manual: true });
        setSeriesOptions([]);
        setSeriesMode("");
        setSelectedSeriesUID("");
        if (studyRecord) setUploadMetadata(studyMetadata(studyRecord));
        setSeriesLoading(true);
        setUploadStatus("idle");
        setUploadMessage("");
        try {
            const response = await fetch(`/study-series?studyInstanceUID=${encodeURIComponent(studyUID)}`);
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "無法讀取這筆檢查的 Series。");
            setSeriesOptions(result.series ?? []);
        } catch (error) {
            setUploadStatus("error");
            setUploadMessage(error.message || "無法讀取 Series 清單。");
        } finally {
            setSeriesLoading(false);
        }
    }

    async function chooseStudyForUpload(study) {
        const studyUID = study.StudyInstanceUID ?? study.id ?? study.dicomJson?.["0020000D"]?.Value?.[0];
        if (studyUID) await loadStudySeries(studyUID, study);
    }

    function changeUploadMode(mode) {
        setUploadMode(mode);
        setUploadStatus("idle");
        setUploadMessage("");
        if (mode === "new") {
            setSelectedStudy(null);
            setStudyUidInput("");
            setSeriesOptions([]);
            setSeriesMode("new");
            setSelectedSeriesUID("");
        }
    }

    function updateUploadMetadata(event) {
        const { name, value } = event.target;
        setUploadMetadata((current) => ({ ...current, [name]: value }));
    }

    async function handleSearch(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        const fromDate = values.get("fromDate");
        const endDate = values.get("endDate");
        const hasCriteria = ["PatientID", "PatientName", "fromDate", "endDate"]
            .some((name) => String(values.get(name) || "").trim());
        if (!hasCriteria) {
            setSearchState((current) => ({
                ...current,
                loading: false,
                submitted: true,
                status: "error",
                message: "請至少輸入 Patient ID、姓名或選擇日期，再開始查詢。",
                studies: [],
                total: 0,
            }));
            return;
        }
        if (fromDate && endDate && fromDate > endDate) {
            setSearchState((current) => ({
                ...current,
                loading: false,
                submitted: true,
                status: "error",
                message: "開始日期不能晚於結束日期，請調整日期範圍。",
                studies: [],
                total: 0,
            }));
            return;
        }

        const params = new URLSearchParams(values);
        for (const [name, value] of params.entries()) {
            if (!value) params.delete(name);
        }

        setSearchState((current) => ({
            ...current,
            loading: true,
            submitted: true,
            status: "loading",
            message: "正在查詢 PACS…",
        }));

        try {
            const response = await fetch(`/studies?${params.toString()}`);
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || "查詢失敗，請確認 PACS 連線。");
            }
            setSearchState({
                loading: false,
                submitted: true,
                status: result.studies?.length ? "success" : "empty",
                message: result.studies?.length ? "" : "沒有符合條件的檢查。",
                studies: result.studies ?? [],
                total: result.total ?? result.studies?.length ?? 0,
            });
        } catch (error) {
            setSearchState((current) => ({
                ...current,
                loading: false,
                status: "error",
                message: error.message || "無法連線到 API。",
            }));
        }
    }

    return (
        <main data-theme={theme}>
            <header>
                <button
                    className="theme-toggle"
                    type="button"
                    onClick={() =>
                        setTheme((current) =>
                            current === "light" ? "dark" : "light",
                        )
                    }
                    aria-label={`切換為${theme === "light" ? "暗色" : "淺色"}模式`}
                >
                    {theme === "light" ? "☾ 暗色模式" : "☀ 淺色模式"}
                </button>
                <p>MEDICAL IMAGE WORKFLOW</p>
                <h1>JPEG 醫療影像轉換與查詢</h1>
            </header>

            <section>
                <form onSubmit={handleUpload}>
                <label>
                    Study 歸屬
                    <select
                        name="uploadMode"
                        value={uploadMode}
                        onChange={(event) => changeUploadMode(event.target.value)}
                    >
                        <option value="new">建立新檢查</option>
                        <option value="existing">補傳至既有檢查</option>
                    </select>
                </label>
                {uploadMode === "existing" && (
                    <>
                        <div className="study-picker">
                            <label>
                                Study Instance UID
                                <input
                                    type="text"
                                    value={studyUidInput}
                                    placeholder="輸入既有 Study UID"
                                    maxLength={64}
                                    onChange={(event) => {
                                        const value = event.target.value;
                                        const hadLoadedStudy = Boolean(selectedStudy);
                                        setStudyUidInput(value);
                                        setSelectedStudy(null);
                                        setSeriesOptions([]);
                                        if (hadLoadedStudy) {
                                            setSeriesMode("");
                                            setSelectedSeriesUID("");
                                        }
                                    }}
                                />
                            </label>
                            <button
                                type="button"
                                onClick={() => loadStudySeries(studyUidInput)}
                                disabled={seriesLoading || !studyUidInput.trim()}
                            >
                                {seriesLoading ? "載入中…" : "載入 Series"}
                            </button>
                        </div>
                        <div className="selected-study" aria-live="polite">
                            {selectedStudy ? (
                                <>
                                    <strong>補傳目標</strong>
                                    {!selectedStudy.manual && <span>{uploadMetadata.patientName || uploadMetadata.patientId || "病患資料"}</span>}
                                    <code>{studyUidInput}</code>
                                    {!selectedStudy.manual && <button type="button" className="text-button" onClick={() => changeUploadMode("new")}>取消選擇</button>}
                                </>
                            ) : studyUidInput ? (
                                <span>Study UID 已填入；可載入 Series 清單，或直接貼上 Series UID。</span>
                            ) : (
                                <span>輸入 Study UID 後載入 Series，或從下方查詢結果選擇檢查。</span>
                            )}
                        </div>
                    </>
                )}
                <label>
                    Patient Name <span className="required-mark">必填</span>
                    <input
                        type="text"
                        name="patientName"
                        placeholder="輸入姓名"
                        required
                        maxLength={64}
                        value={uploadMetadata.patientName}
                        readOnly={Boolean(selectedStudy && !selectedStudy.manual && uploadMetadata.patientName)}
                        onChange={updateUploadMetadata}
                    />
                </label>
                <label>
                    Patient ID <span className="required-mark">必填</span>
                    <input
                        type="text"
                        name="patientId"
                        placeholder="輸入病患 ID"
                        required
                        maxLength={64}
                        value={uploadMetadata.patientId}
                        readOnly={Boolean(selectedStudy && !selectedStudy.manual && uploadMetadata.patientId)}
                        onChange={updateUploadMetadata}
                    />
                </label>
                <label>
                    Study Date <span className="required-mark">必填</span>
                    <input
                        type="date"
                        name="studyDate"
                        required
                        value={uploadMetadata.studyDate === "—" ? "" : uploadMetadata.studyDate}
                        disabled={Boolean(selectedStudy && !selectedStudy.manual && uploadMetadata.studyDate && uploadMetadata.studyDate !== "—")}
                        onChange={updateUploadMetadata}
                    />
                </label>
                <label>
                    Accession Number
                    <input
                        type="text"
                        name="accessionNumber"
                        placeholder="輸入檢查編號"
                        maxLength={16}
                        value={uploadMetadata.accessionNumber}
                        readOnly={Boolean(selectedStudy && !selectedStudy.manual && uploadMetadata.accessionNumber)}
                        onChange={updateUploadMetadata}
                    />
                </label>
                <label>
                    Study Description
                    <input
                        type="text"
                        name="studyDescription"
                        placeholder="簡述檢查內容"
                        maxLength={64}
                        value={uploadMetadata.studyDescription}
                        readOnly={Boolean(selectedStudy && !selectedStudy.manual && uploadMetadata.studyDescription)}
                        onChange={updateUploadMetadata}
                    />
                </label>
                {uploadMode === "existing" && (
                    <>
                        <label>
                            Series
                            <select
                                value={seriesMode === "new" ? "new" : seriesOptions.some((series) => series.seriesInstanceUID === selectedSeriesUID) ? selectedSeriesUID : ""}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    if (value === "new") {
                                        setSeriesMode("new");
                                        setSelectedSeriesUID("");
                                    } else {
                                        setSeriesMode(value ? "existing" : "");
                                        setSelectedSeriesUID(value);
                                    }
                                }}
                                disabled={seriesLoading || !selectedStudy}
                            >
                                <option value="">{seriesLoading ? "載入 Series…" : "選擇目標 Series"}</option>
                                <option value="new">在此檢查下建立新 Series</option>
                                {seriesOptions.map((series) => (
                                    <option key={series.seriesInstanceUID} value={series.seriesInstanceUID}>
                                        {series.seriesNumber ? `Series ${series.seriesNumber}` : "Series"}{series.seriesDescription ? ` · ${series.seriesDescription}` : ""}{series.modality ? ` · ${series.modality}` : ""}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Series Instance UID
                            <input
                                type="text"
                                value={selectedSeriesUID}
                                placeholder={seriesMode === "new" ? "系統會建立新的 Series UID" : "可選清單或貼上 Series UID"}
                                maxLength={64}
                                disabled={seriesMode === "new"}
                                onChange={(event) => {
                                    const value = event.target.value.trim();
                                    setSelectedSeriesUID(value);
                                    setSeriesMode(value ? "existing" : "");
                                }}
                            />
                        </label>
                    </>
                )}
                <div className="upload-file-row">
                <label htmlFor="jpeg-images">
                    JPEG 影像 <span className="required-mark">必填</span>
                </label>
                    <input
                        id="jpeg-images"
                        type="file"
                        name="image"
                        accept="image/jpeg,.jpg,.jpeg"
                        multiple
                        required
                        onChange={(event) =>
                            setSelectedImages(Array.from(event.target.files ?? []))
                        }
                    />
                    <small className="file-hint">同一批影像會放在同一個 Series。可選最多 10 張 JPG／JPEG；每張 20 MiB，整批上限 100 MiB。</small>
                    {selectedImages.length > 0 && (
                        <small className="selected-file">已選擇 {selectedImages.length} 張：{selectedImages.map((image) => image.name).join("、")}</small>
                    )}
                <p className={`feedback ${uploadStatus}`} role={uploadStatus === "error" ? "alert" : "status"} aria-live="polite">{uploadMessage}</p>
                <button
                    className="upload-submit"
                    type="submit"
                    disabled={uploadStatus === "loading"}
                >
                    {uploadStatus === "loading" ? "轉換與傳送中…" : "轉換並傳送至 PACS"}
                </button>
                </div>
                </form>
            </section>

            <section>
                <h2>查詢影像</h2>
                <form onSubmit={handleSearch}>
                <label>
                    Patient ID
                    <input
                        type="text"
                        name="PatientID"
                        placeholder="輸入病患 ID"
                        value={searchPatientId}
                        onChange={(event) =>
                            setSearchPatientId(event.target.value)
                        }
                    />
                </label>

                <label>
                    Patient Name
                    <input
                        type="text"
                        name="PatientName"
                        placeholder="輸入姓名"
                    />
                </label>

                <label>
                    開始日期
                    <input type="date" name="fromDate" />
                </label>

                <label>
                    結束日期
                    <input type="date" name="endDate" />
                </label>

                <button type="submit" disabled={searchState.loading}>
                    {searchState.loading ? "查詢中…" : "查詢"}
                </button>
                </form>
                {searchState.message && (
                    <p className={`query-feedback ${searchState.status}`} role={searchState.status === "error" ? "alert" : "status"}>
                        {searchState.message}
                    </p>
                )}
                {searchState.studies.length > 0 && (
                    <div className="search-results">
                        <div className="results-heading">
                            <strong>檢查結果</strong>
                            <span>共 {searchState.total} 筆</span>
                        </div>
                        <div className="result-list">
                            {searchState.studies.map((study, index) => {
                                const studyUid =
                                    study.StudyInstanceUID ?? study.id ??
                                    study.dicomJson?.["0020000D"]?.Value?.[0];
                                const patient =
                                    study.PatientName ?? study.patientName ??
                                    study.subject?.display ??
                                    study.subject?.reference ?? "—";
                                const date = formatStudyDate(
                                    study.StudyDate ?? study.started ?? study.date,
                                );
                                const description =
                                    study.StudyDescription ?? study.description ?? "—";

                                return (
                                    <article className="result-row" key={studyUid ?? index}>
                                        <div>
                                            <span className="result-label">病患</span>
                                            <strong>{patient}</strong>
                                        </div>
                                        <div>
                                            <span className="result-label">檢查日期</span>
                                            <span>{date}</span>
                                        </div>
                                        <div>
                                            <span className="result-label">檢查描述</span>
                                            <span>{description}</span>
                                        </div>
                                        <div className="result-uid">
                                            <span className="result-label">Study Instance UID</span>
                                            <code>{studyUid ?? "—"}</code>
                                        </div>
                                        {study.viewerUrl && (
                                            <a href={study.viewerUrl} target="_blank" rel="noreferrer">
                                                開啟影像 ↗
                                            </a>
                                        )}
                                        <button type="button" className="select-study-button" onClick={() => chooseStudyForUpload(study)}>
                                            選為補傳目標
                                        </button>
                                    </article>
                                );
                            })}
                        </div>
                    </div>
                )}
            </section>
            <details className="manual" open>
                <summary>
                    <span className="manual-heading">操作手冊</span>
                    <span className="manual-subheading">上傳流程、查詢方式與常見問題</span>
                </summary>
                <div className="manual-content">
                    <section className="manual-section">
                        <h2>操作步驟</h2>
                        <ol>
                            <li>
                                <strong>填寫檢查資料</strong>
                                <p>建立新檢查時輸入 Patient Name、Patient ID 和 Study Date。補傳時先在下方查詢結果選擇既有檢查，再指定 Series。</p>
                            </li>
                            <li>
                                <strong>選擇 JPEG 影像</strong>
                                <p>可一次選擇最多 10 張 JPG／JPEG；單張上限 20 MiB，整批上限 100 MiB。</p>
                            </li>
                            <li>
                                <strong>補傳至既有檢查</strong>
                                <p>先查詢並選擇一筆檢查，再選擇既有 Series 或建立新的 Series。同一批影像會放在同一個 Series。</p>
                            </li>
                            <li>
                                <strong>傳送至 PACS</strong>
                                <p>按下「轉換並傳送至 PACS」，等待完成訊息與 Study、Series、Instance UID。</p>
                            </li>
                            <li>
                                <strong>查詢並開啟影像</strong>
                                <p>輸入 Patient ID、姓名或日期條件查詢，再從結果點選「開啟影像」。</p>
                            </li>
                        </ol>
                    </section>

                    <section className="manual-section manual-troubleshooting">
                        <h2>常見問題</h2>
                        <details className="faq-item">
                            <summary>找不到上傳的檢查</summary>
                            <p>確認查詢使用的 Patient ID、姓名或日期和上傳資料相符，再重新查詢。</p>
                        </details>
                        <details className="faq-item">
                            <summary>影像上傳失敗</summary>
                            <p>確認必填欄位已填寫，檔案是有效的 JPG／JPEG，且符合每張 20 MiB、整批 100 MiB 的限制。</p>
                        </details>
                        <details className="faq-item">
                            <summary>出現連線或逾時錯誤</summary>
                            <p>確認 API 與 Raccoon PACS 服務已啟動，再稍候重試。連線與逾時錯誤可能以英文顯示。</p>
                        </details>
                        <details className="faq-item">
                            <summary>SOP Instance UID 是什麼？</summary>
                            <p>這是 DICOM 影像的唯一識別碼；成功訊息會顯示 PACS 確認儲存的 UID。</p>
                        </details>
                    </section>
                </div>
            </details>
        </main>
    );
}

export default App;
