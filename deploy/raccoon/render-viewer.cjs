"use strict";
const fs = require("fs");
const path = require("path");

const url = new URL(process.env.VIEWER_ORIGIN);
if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
    url.pathname !== "/" || url.search || url.hash || !Number(url.port || 1)) {
    throw new Error("VIEWER_ORIGIN must be a public HTTP(S) origin without credentials or path");
}
const config = JSON.parse(fs.readFileSync(path.join(__dirname, "viewer-config.json.in"), "utf8"));
const secure = url.protocol === "https:";
Object.assign(config.DICOMWebServersConfig[0], {
    enableHTTPS: secure, hostname: url.hostname, PORT: Number(url.port || (secure ? 443 : 80)),
});
const target = path.join(__dirname, "public/html/BL/bluelight/data/config.json");
fs.writeFileSync(target + ".tmp", JSON.stringify(config, null, 4) + "\n");
fs.renameSync(target + ".tmp", target);
