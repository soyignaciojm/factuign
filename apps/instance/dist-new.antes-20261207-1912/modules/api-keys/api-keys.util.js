"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AVAILABLE_SCOPES = exports.API_KEY_PREFIX = void 0;
exports.generateApiKey = generateApiKey;
exports.hashApiKey = hashApiKey;
exports.normalizeScopes = normalizeScopes;
exports.hasScope = hasScope;
const crypto_1 = require("crypto");
exports.API_KEY_PREFIX = 'factuign_live_';
exports.AVAILABLE_SCOPES = [
    'contacts:read', 'contacts:write', 'conversations:read',
    'messages:read', 'messages:send',
];
function generateApiKey() {
    const raw = (0, crypto_1.randomBytes)(32).toString('base64url');
    const plaintext = `${exports.API_KEY_PREFIX}${raw}`;
    const hash = hashApiKey(plaintext);
    const prefix = plaintext.slice(0, exports.API_KEY_PREFIX.length + 8);
    return { plaintext, hash, prefix };
}
function hashApiKey(plaintext) {
    return (0, crypto_1.createHash)('sha256').update(plaintext).digest('hex');
}
function normalizeScopes(scopes) {
    return scopes.filter((s) => exports.AVAILABLE_SCOPES.includes(s));
}
function hasScope(granted, required) {
    return granted.includes(required);
}
//# sourceMappingURL=api-keys.util.js.map