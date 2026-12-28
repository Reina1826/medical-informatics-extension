# 系統架構與資料流

本文件描述 JPEG to PACS 的教育技術展示架構。正式 Compose 使用根目錄的 <code>compose.yaml</code> 與 <code>deploy/phase4/compose.yaml</code>；部署步驟見[雙語 README](../README.zh-TW.md)。所有示範都應使用合成影像及虛構資料。

## 1. 四服務架構

~~~mermaid
flowchart LR
  Browser["Browser<br/>React UI + BlueLight Viewer"]
  Frontend["Nginx Frontend"]
  API["Node.js API"]
  DCMTK["DCMTK<br/>img2dcm / dcmdump"]
  Raccoon["Raccoon PACS<br/>DICOMweb + Study API"]
  Mongo[("MongoDB")]
  Store[("DICOM Named Volume")]

  Browser -->|"Upload and Study query"| Frontend
  Frontend -->|"/convert /studies /study-series"| API
  API --> DCMTK
  API -->|"STOW-RS"| Raccoon
  API -->|"Custom Study query"| Raccoon
  Raccoon --> Mongo
  Raccoon --> Store
  Browser -->|"Viewer HTML / JS / CSS"| Raccoon
  Browser -->|"QIDO-RS / WADO-RS"| Raccoon
~~~

| Component | Responsibility |
| --- | --- |
| Browser | React upload/search UI and BlueLight image viewer. |
| Frontend / Nginx | Serves the React bundle and proxies <code>/convert</code>, <code>/studies</code>, and <code>/study-series</code> to <code>api:3000</code>. |
| Node.js API | Validates multipart fields and image limits, creates UIDs, invokes DCMTK, stores DICOM via STOW-RS, and supplies Study/Series query data. |
| DCMTK | <code>img2dcm</code> creates DICOM from JPEG; <code>dcmdump</code> reads generated identifiers. |
| Raccoon | Stores Study metadata and DICOM instances; serves DICOMweb endpoints, a custom Study query API, and BlueLight static assets. |
| MongoDB | Stores Raccoon metadata/indexes. Raccoon connects using a dedicated account with <code>readWrite</code> on the configured application database. |
| DICOM storage | Raccoon writes instances under <code>/dicomFiles</code>, backed by a named volume. |

## 2. Network paths

- Browser → <code>http://127.0.0.1:&lt;FRONTEND_PORT&gt;</code> → Nginx → API <code>http://api:3000</code>. The API port is not published to the host.
- API → Raccoon DICOMweb <code>http://raccoon:8081/dicom-web</code> for storage and query operations.
- Raccoon → MongoDB <code>mongodb:27017</code> on the Compose network. MongoDB has no host-published port.
- Browser → <code>http://127.0.0.1:&lt;RACCOON_PORT&gt;</code> for Viewer assets, QIDO-RS queries, and WADO-RS retrieval. Viewer image requests go directly to Raccoon and do not pass through the Node API.
- Raccoon's FHIR callback is configured as container-local <code>http://127.0.0.1:8081/api/fhir</code>. That loopback address refers to the Raccoon container; it is not the browser host port.

The default Compose configuration binds the browser-facing ports to loopback. Container service names and browser-reachable host ports are different addresses and must not be interchanged.

## 3. JPEG → DCMTK → DICOM → STOW-RS → PACS

1. Nginx forwards the browser's multipart <code>POST /convert</code> request to the Node API.
2. The API validates required metadata, dates, UID formats, image count, and payload size. Temporary files use restricted permissions.
3. The API calls <code>img2dcm</code> to create DICOM tags for Patient, Study, Series, Instance, date, and optional accession/description fields. <code>dcmdump</code> reads the resulting SOP Instance UID.
4. Each DICOM instance is sent separately to Raccoon's <code>POST /dicom-web/studies</code> endpoint using STOW-RS. An instance is reported stored only when the STOW response confirms the same SOP UID.
5. The API returns the Study UID, Series UID, and per-instance result. Temporary JPEG and DICOM files are removed after the request.

## 4. Study / Series / SOP Instance UIDs

The API creates Study and Series UIDs from Node's <code>crypto.randomUUID()</code> using the DICOM <code>2.25</code> OID form. DCMTK generates each SOP Instance UID. UIDs identify objects; Series Number and Instance Number are numeric DICOM attributes.

| Upload case | Study Instance UID | Series Instance UID | Series Number | Instance Number |
| --- | --- | --- | --- | --- |
| New Study with 1–10 images | New | New and shared by the batch | <code>1</code> | Increments from <code>1</code> |
| New Series in an existing Study | Existing Study retained | New | Current maximum + 1 | Increments from <code>1</code> |
| Append to an existing Series | Existing Study retained | Existing Series retained | Existing value | Starts at current maximum + 1 |

Every DICOM object has a distinct SOP Instance UID. Before appending to an existing Series, the API checks that the Series belongs to the selected Study.

## 5. Study query, QIDO-RS, WADO-RS, and BlueLight

- **Custom Study API:** Node <code>GET /studies</code> forwards Patient ID/Name, date range, Modality, Study UID, and pagination to Raccoon's <code>/api/dicom/qido/studies</code>. This endpoint returns Raccoon ImageMS/FHIR-shaped Study results; it is not the DICOMweb QIDO-RS endpoint. The API supplies a browser-reachable Viewer URL containing the Study UID.
- **QIDO-RS:** BlueLight queries Study, Series, and Instance metadata. The Node API also queries existing Series and Instances to select an append target and calculate numbering.
- **WADO-RS:** BlueLight retrieves DICOM instances in the browser and passes them to Cornerstone. The Node API does not proxy image bytes.
- **Viewer display order:** A BlueLight Series panel's screen order is not guaranteed to match Series Number. The project pager orders instances within the selected Series by Instance Number. Previous/next controls and arrow keys do not wrap or cross into another Series.

**Series Instance UID**, **Series Number**, and **Viewer display order** are separate concepts: the UID identifies the Series, Series Number is a DICOM numeric attribute, and the viewer's screen ordering is a presentation choice.

## 6. Compose isolation, volumes, and secrets

The root Compose file and Phase 4 overlay use one Project name. That name scopes its network and three named volumes:

| Volume | Container path | Data |
| --- | --- | --- |
| <code>&lt;project&gt;_mongo-data</code> | <code>/data/db</code> | MongoDB data |
| <code>&lt;project&gt;_mongo-config-data</code> | <code>/data/configdb</code> | MongoDB config database |
| <code>&lt;project&gt;_dicom-data</code> | <code>/dicomFiles</code> | DICOM instances |

The environment initializer creates independent random MongoDB root/app credentials, <code>SESSION_SECRET</code>, and <code>JWT_SIGNING_SECRET</code>. It writes the environment file outside the repository with mode <code>0600</code>. Raccoon uses the app account during normal operation. The Login Plugin remains disabled and the application does not provide complete login authorization.

<code>docker compose down</code> removes this Project's containers and network but retains its volumes. <code>down -v</code> deletes its database and DICOM files. A new Project name creates another isolated set of resources.

## 7. Partial STOW-RS writes

The API stores instances one at a time. If a later conversion or STOW request fails, earlier successful instances remain stored; the batch is not rolled back. The error response includes the successful instance list and UIDs. Check that list and retry only the missing files.

## 8. Source and license boundaries

Raccoon and nested BlueLight are public Submodules pinned to fixed commits. Project changes are in <code>deploy/raccoon/patches/</code> and <code>deploy/raccoon/overlay/</code>; the baseline and manifest record source hashes. Raccoon and BlueLight retain their own MIT notices. Font Awesome assets in the Raccoon source have separate MIT, SIL OFL 1.1, and CC BY 4.0 terms. See [SOURCES.md](../deploy/raccoon/SOURCES.md) and [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

Recursive Submodule initialization may retrieve public upstream files named <code>xray.jpg</code> and <code>xhand.jpg</code>. They are not referenced by this project and the context exporter excludes JPEG files; they do not enter the generated context or the project-built Raccoon Image.

## 9. Known limitations

- Only ARM64 is validated; AMD64 is not.
- The Python GDCM path is disabled in the ARM64 build and is not validated.
- The Raccoon dependency set includes OpenCV 4.5.5.62, marked yanked/deprecated upstream; no replacement was validated for this legacy toolchain.
- API DCMTK is installed from Debian Bookworm APT without a snapshot pin.
- Login Plugin, full application authorization, HTTPS, clinical validation, regulatory review, production monitoring, and backup/recovery are not provided.
- A batch can partially persist after an error; automatic rollback is not implemented.

This system is for education and technical demonstration, not diagnosis, treatment, or clinical deployment.
