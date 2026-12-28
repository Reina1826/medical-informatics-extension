"use strict";

const fs = require("fs");

function sameKey(left, right) {
    return right != null && Buffer.from(left).equals(Buffer.from(right));
}

function readKey(name, configuredKey) {
    const value = process.env[name];
    const file = process.env[name + "_FILE"];
    if (value !== undefined && file !== undefined) {
        throw new Error("Set only one of " + name + " and " + name + "_FILE");
    }

    let key = value;
    if (file !== undefined) {
        key = fs.readFileSync(file, "utf8").replace(/\r?\n$/, "");
    }

    if (key === undefined) key = configuredKey;
    if (!(typeof key === "string" || Buffer.isBuffer(key)) || !key.toString().trim()) {
        throw new Error(name + " is required");
    }
    if (configuredKey && !sameKey(key, configuredKey)) {
        throw new Error(name + " conflicts with login.jwt.secretOrKey");
    }
    if (sameKey(key, process.env.SESSION_SECRET)) {
        throw new Error(name + " must differ from SESSION_SECRET");
    }
    return key;
}

// Configure the shared plugin object before its routes and Passport strategy load.
module.exports = function configureJwtSecrets(login) {
    const coreKey = readKey("JWT_SIGNING_SECRET");
    if (login && login.enable) {
        if (!login.jwt) throw new Error("login.jwt configuration is required");
        const pluginKey = readKey("LOGIN_JWT_SIGNING_SECRET", login.jwt.secretOrKey);
        if (sameKey(coreKey, pluginKey)) {
            throw new Error("Core and Login Plugin JWT keys must differ");
        }
        login.jwt.secretOrKey = pluginKey;
    }
    return coreKey;
};
