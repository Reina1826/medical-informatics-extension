const { raccoonDicomwebUrl, raccoonStudyQueryUrl } = require("./config.cjs");

// 將查詢參數送到 Raccoon 現有的查詢 API。
async function queryRaccoonStudies(parameters) {
    const url = new URL(raccoonStudyQueryUrl);

    for (const [name, value] of Object.entries(parameters)) {
        if (value !== undefined && value !== "") {
            url.searchParams.set(name, String(value));
        }
    }

    const response = await fetch(url, {
        signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
        throw new Error(`Raccoon study query failed (HTTP ${response.status})`);
    }

    return response.json();
}

async function readDicomJson(response) {
    if (response.status === 204) return [];
    if (!response.ok) {
        throw new Error(`Raccoon DICOMweb query failed (HTTP ${response.status})`);
    }
    const result = await response.json();
    if (!Array.isArray(result)) {
        throw new Error("Raccoon returned an invalid DICOM JSON query response");
    }
    return result;
}

async function queryRaccoonSeries(studyInstanceUID) {
    const response = await fetch(
        `${raccoonDicomwebUrl}/studies/${encodeURIComponent(studyInstanceUID)}/series?limit=1000`,
        {
            headers: { Accept: "application/dicom+json" },
            signal: AbortSignal.timeout(15000),
        },
    );
    return readDicomJson(response);
}

async function queryRaccoonSeriesInstances(studyInstanceUID, seriesInstanceUID) {
    const response = await fetch(
        `${raccoonDicomwebUrl}/studies/${encodeURIComponent(studyInstanceUID)}/series/${encodeURIComponent(seriesInstanceUID)}/instances?limit=10000`,
        {
            headers: { Accept: "application/dicom+json" },
            signal: AbortSignal.timeout(15000),
        },
    );
    return readDicomJson(response);
}

module.exports = {
    queryRaccoonStudies,
    queryRaccoonSeries,
    queryRaccoonSeriesInstances,
};
