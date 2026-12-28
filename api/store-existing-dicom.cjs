// 將已存在的 DICOM 檔案直接存入 .env 設定的 Raccoon PACS。
const fs = require("node:fs/promises");
const path = require("node:path");
const { readSopInstanceUID } = require("./src/dicom.cjs");
const { uploadDicomToRaccoon } = require("./src/raccoon.cjs");

async function main() {
    // 從命令列取得 DICOM 檔案路徑，不在程式內寫死電腦上的絕對路徑。
    const inputPath = process.argv[2];
    if (!inputPath) {
        throw new Error(
            "請提供 DICOM 檔案路徑，例如：node store-existing-dicom.cjs ./demo.dcm",
        );
    }

    const dicomPath = path.resolve(inputPath);
    const dicomBytes = await fs.readFile(dicomPath);
    const sopInstanceUID = await readSopInstanceUID(dicomPath);

    // 上傳模組會使用 .env 的 RACCOON_DICOMWEB_URL，並確認 Raccoon 已儲存此 UID。
    await uploadDicomToRaccoon(dicomBytes, sopInstanceUID);
    console.log(`DICOM 已存入 Raccoon，SOP Instance UID: ${sopInstanceUID}`);
}

main().catch((error) => {
    console.error(`DICOM 上傳失敗：${error.message}`);
    process.exitCode = 1;
});
