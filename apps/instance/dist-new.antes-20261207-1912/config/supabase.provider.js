"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SupabaseAdminProvider = exports.SupabaseClientProvider = exports.SUPABASE_ADMIN = exports.SUPABASE_CLIENT = void 0;
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
exports.SUPABASE_CLIENT = 'SUPABASE_CLIENT';
exports.SUPABASE_ADMIN = 'SUPABASE_ADMIN';
exports.SupabaseClientProvider = {
    provide: exports.SUPABASE_CLIENT,
    inject: [config_1.ConfigService],
    useFactory: (config) => (0, supabase_js_1.createClient)(config.get('SUPABASE_URL'), config.get('SUPABASE_ANON_KEY')),
};
exports.SupabaseAdminProvider = {
    provide: exports.SUPABASE_ADMIN,
    inject: [config_1.ConfigService],
    useFactory: (config) => (0, supabase_js_1.createClient)(config.get('SUPABASE_URL'), config.get('SUPABASE_SERVICE_KEY'), {
        auth: { autoRefreshToken: false, persistSession: false },
    }),
};
//# sourceMappingURL=supabase.provider.js.map