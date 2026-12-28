// Run via verify.py --test-jwt in a temporary replay. No HTTP server or database.
"use strict";
const assert = require("assert").strict;
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Module = require("module");
const jwt = require("jsonwebtoken");
const root = process.argv[2];
const freshKey = () => crypto.randomBytes(32).toString("hex");
const { pluginsConfig } = require(path.join(root, "plugins/config.template.js"));
const configure = require(path.join(root, "utils/jwt-secrets.js"));

function loadWithMocks(file, mocks) {
    const filename = path.join(root, file);
    const target = new Module(filename, module);
    target.filename = filename;
    target.paths = Module._nodeModulePaths(path.dirname(filename));
    const load = target.require.bind(target);
    target.require = id => Object.prototype.hasOwnProperty.call(mocks, id) ? mocks[id] : load(id);
    target._compile(fs.readFileSync(filename, "utf8"), filename);
    return target.exports;
}

function routes() {
    const posts = new Map();
    return { posts, post: (url, fn) => posts.set(url, fn), get() {}, use() {},
        route: () => ({ get() {} }) };
}

async function main() {
    for (const name of ["JWT_SIGNING_SECRET", "LOGIN_JWT_SIGNING_SECRET"]) {
        delete process.env[name];
        delete process.env[name + "_FILE"];
    }
    process.env.SESSION_SECRET = freshKey();
    const sessionKey = process.env.SESSION_SECRET;
    const coreKey = freshKey();
    const pluginKey = freshKey();
    const login = pluginsConfig.login;
    const core = routes();
    const user = { status: 1, account: "course-test", save: done => done() };
    const mounts = { "./models/mongodb": { users: { find: () => ({ exec: done => done(null, [user]) }) } },
        bcrypt: { compareSync: () => true }, "./plugins/config": { pluginsConfig } };
    // Unrelated PACS route registrations do not participate in the unit test.
    for (const p of ["api/dicom", "api/FHIR/metadata", "api/FHIR/organization", "api/FHIR/patient",
        "api/FHIR/endpoint", "api/FHIR/ImagingStudy", "api/dicom-web", "./api/dicom-web/stow",
        "./api/dicom-xml", "web/dicom", "web/index", "plugins/login"]) mounts[p] = () => {};
    const register = loadWithMocks("routes.js", mounts);
    assert.throws(() => register(core), /JWT_SIGNING_SECRET is required/);
    process.env.JWT_SIGNING_SECRET = " ";
    assert.throws(() => register(core), /JWT_SIGNING_SECRET is required/);
    process.env.JWT_SIGNING_SECRET = sessionKey;
    assert.throws(() => register(core), /must differ from SESSION_SECRET/);

    delete process.env.JWT_SIGNING_SECRET;
    const secretFile = path.join(root, "temporary-test-secret");
    process.env.JWT_SIGNING_SECRET_FILE = secretFile;
    assert.throws(() => register(core), /ENOENT/);
    fs.writeFileSync(secretFile, coreKey + "\n", { mode: 0o600 });
    assert.equal(configure(login), coreKey); // Plugin disabled
    process.env.JWT_SIGNING_SECRET = coreKey;
    assert.throws(() => register(core), /Set only one/);
    delete process.env.JWT_SIGNING_SECRET;
    login.enable = true;
    assert.throws(() => register(core), /LOGIN_JWT_SIGNING_SECRET is required/);
    login.jwt.secretOrKey = pluginKey; // Existing runtime config remains supported
    assert.equal(configure(login), coreKey);
    process.env.LOGIN_JWT_SIGNING_SECRET = freshKey();
    assert.throws(() => register(core), /conflicts/);
    login.jwt.secretOrKey = "";
    process.env.LOGIN_JWT_SIGNING_SECRET = coreKey;
    assert.throws(() => register(core), /keys must differ/);
    process.env.LOGIN_JWT_SIGNING_SECRET = pluginKey;
    register(core);
    assert.equal(login.jwt.secretOrKey, pluginKey);

    let result;
    await core.posts.get("/loging/getAccessToken")({ query: { username: user.account } },
        { json: body => { result = body; } });
    const coreToken = result.token.slice("Bearer ".length);
    assert.equal(user.token, coreToken);
    assert.equal(jwt.verify(coreToken, coreKey).name, user.account);
    assert.throws(() => jwt.verify(coreToken, pluginKey), /invalid signature/);

    let stored;
    const mongoose = { model: () => ({
        findOneAndUpdate: async (_filter, update) => { stored = update.$set.token; },
        findOne: async filter => (filter.token === stored || filter.account === user.account) ? user : null,
    }) };
    const common = { mongoose, "../../config": { pluginsConfig } };
    const middleware = loadWithMocks("plugins/login/middleware/index.js", common);
    const plugin = routes();
    const principal = { user: user.account, userType: "user" };
    loadWithMocks("plugins/login/route/index.js", {
        ...common, "../middleware/index": middleware, express: { Router: () => plugin },
        passport: { authenticate: (_name, _options, done) => () => done(null, principal) },
    });
    const loginResult = await new Promise((resolve, reject) => plugin.posts.get("/login")(
        { user: principal, login: (_user, done) => done().catch(reject) }, { json: resolve }, reject));
    const token = loginResult.token;
    assert.equal(token, stored);
    const request = value => ({ headers: { authorization: "Bearer " + value } });
    assert.equal((await middleware.checkToken(request(token))).sub, user.account);
    assert.throws(() => jwt.verify(token, coreKey), /invalid signature/);

    let strategy;
    loadWithMocks("models/user/passport.js", {
        "../../plugins/config": { pluginsConfig }, mongoose, "models/mongodb": {},
        bcrypt: {}, "passport-local": { Strategy: class {} },
    })({ serializeUser() {}, deserializeUser() {},
        use(name, value) { if (name === "jwt") strategy = value; } });
    function authenticate(value) {
        return new Promise((resolve, reject) => {
            strategy.success = resolve;
            strategy.fail = () => resolve(false);
            strategy.error = reject;
            strategy.authenticate(request(value));
        });
    }
    assert.equal((await authenticate(token)).user, user.account);
    // Make the DB lookup succeed so rejection exercises signature verification.
    stored = jwt.sign({ sub: user.account, userType: principal.userType }, freshKey());
    await assert.rejects(middleware.checkToken(request(stored)), /invalid signature/);
    assert.equal(await authenticate(stored), false);
    assert.equal(await authenticate(coreToken), false);
    console.log("OK  Startup guards, file/env/config injection, core signing, plugin signing, middleware and Passport verification");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
